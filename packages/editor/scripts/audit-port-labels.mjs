import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { chromium } from '@playwright/test'

const baseURL = process.env.BASE_URL || 'http://127.0.0.1:4176'
const outDir = path.resolve('test-results/port-label-audit')
const channel = process.env.CHROME_CHANNEL || 'chrome'

const browser = await chromium.launch({ channel, headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const pageErrors = []
page.on('pageerror', (error) => pageErrors.push(error.message))

await page.goto(baseURL)
await page.locator('[data-symbol-id]:has(.symbol-card)').first().waitFor()
const symbolIds = await page
  .locator('[data-symbol-id]:has(.symbol-card)')
  .evaluateAll((cards) => cards.map((card) => card.getAttribute('data-symbol-id')).filter(Boolean))

await mkdir(outDir, { recursive: true })
const results = []

for (const symbolId of symbolIds) {
  if (['group_box', 'cross_sheet_reference', 'text_annotation'].includes(symbolId)) {
    results.push({ symbolId, severity: 'skipped', reason: 'annotation without ports' })
    continue
  }
  await page.goto(baseURL)
  await page.locator(`[data-symbol-id="${symbolId}"] .symbol-card`).click()
  const graph = page.locator('.x6-graph').first()
  const cellPrefix = symbolId === 'power_bus' ? 'bus_' : `dev_${symbolId}_`
  const device = graph
    .locator(`.x6-node[data-cell-id^="${cellPrefix}"]:not([data-cell-id*="__label_"])`)
    .first()
  await device.waitFor({ state: 'visible' })

  const raw = await device.evaluate((node) => {
    const image = node.querySelector('image')
    const imageBox = (image ?? node).getBoundingClientRect()
    const href = image ? image.getAttribute('xlink:href') || image.getAttribute('href') || '' : ''
    const labels = [...node.querySelectorAll('.x6-port')]
      .map((port) => {
        const circle = port.querySelector('[port]')
        const label = port.querySelector('.x6-port-label')
        if (!circle || !label) return null
        const circleBox = circle.getBoundingClientRect()
        const labelBox = label.getBoundingClientRect()
        const background = label.querySelector('rect')
        const backgroundBox = background?.getBoundingClientRect()
        return {
          portId: circle.getAttribute('port') || '',
          side: circle.getAttribute('port-group') || '',
          text: label.textContent || '',
          circle: {
            x: circleBox.x,
            y: circleBox.y,
            width: circleBox.width,
            height: circleBox.height,
          },
          label: { x: labelBox.x, y: labelBox.y, width: labelBox.width, height: labelBox.height },
          background: backgroundBox
            ? {
                x: backgroundBox.x,
                y: backgroundBox.y,
                width: backgroundBox.width,
                height: backgroundBox.height,
              }
            : null,
        }
      })
      .filter(Boolean)
    return {
      href,
      image: { x: imageBox.x, y: imageBox.y, width: imageBox.width, height: imageBox.height },
      labels,
    }
  })

  const analysis = await page.evaluate(({ href, image, labels }) => {
    let svgWidth = image.width
    let svgHeight = image.height
    let clone = null
    if (href) {
      const comma = href.indexOf(',')
      const svgText = decodeURIComponent(href.slice(comma + 1))
      const parsed = new DOMParser().parseFromString(svgText, 'image/svg+xml')
      const source = parsed.documentElement
      svgWidth = Number(source.getAttribute('width')) || image.width
      svgHeight = Number(source.getAttribute('height')) || image.height
      clone = source.cloneNode(true)
      clone.setAttribute('width', String(svgWidth))
      clone.setAttribute('height', String(svgHeight))
      clone.setAttribute('viewBox', `0 0 ${svgWidth} ${svgHeight}`)
      clone.style.position = 'absolute'
      clone.style.left = '-10000px'
      clone.style.top = '-10000px'
      clone.style.visibility = 'hidden'
      document.body.appendChild(clone)
    }

    const toSvgRect = (box) => ({
      x: ((box.x - image.x) / image.width) * svgWidth,
      y: ((box.y - image.y) / image.height) * svgHeight,
      width: (box.width / image.width) * svgWidth,
      height: (box.height / image.height) * svgHeight,
    })
    const intersects = (a, b, tolerance = 0) =>
      a.x < b.x + b.width - tolerance &&
      a.x + a.width > b.x + tolerance &&
      a.y < b.y + b.height - tolerance &&
      a.y + a.height > b.y + tolerance
    const intersectionArea = (a, b) => {
      const width = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x))
      const height = Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y))
      return width * height
    }
    const contains = (outer, inner) =>
      outer.x <= inner.x + 0.5 &&
      outer.y <= inner.y + 0.5 &&
      outer.x + outer.width >= inner.x + inner.width - 0.5 &&
      outer.y + outer.height >= inner.y + inner.height - 0.5

    const textBoxes = [...(clone?.querySelectorAll('text') ?? [])].map((text) => {
      const box = text.getBBox()
      return {
        text: text.textContent || '',
        x: box.x,
        y: box.y,
        width: box.width,
        height: box.height,
      }
    })
    const geometry = [
      ...(clone?.querySelectorAll('rect,line,path,circle,ellipse,polyline,polygon') ?? []),
    ]

    const labelReports = labels.map((item) => {
      const rect = toSvgRect(item.label)
      const textCollisions = textBoxes
        .filter((box) => intersectionArea(rect, box) > 0.5)
        .map((box) => box.text)
      const strokeCollisions = []
      for (const element of geometry) {
        const style = getComputedStyle(element)
        if (style.stroke === 'none' || Number.parseFloat(style.strokeWidth || '0') <= 0) continue
        let hit = false
        const insetX = Math.min(1, rect.width / 4)
        const insetY = Math.min(1, rect.height / 4)
        for (let xi = 1; xi <= 5 && !hit; xi += 1) {
          for (let yi = 1; yi <= 5 && !hit; yi += 1) {
            const point = clone.createSVGPoint()
            point.x = rect.x + insetX + ((rect.width - insetX * 2) * xi) / 6
            point.y = rect.y + insetY + ((rect.height - insetY * 2) * yi) / 6
            if (element.isPointInStroke(point)) {
              hit = true
            }
          }
        }
        if (hit) {
          strokeCollisions.push({
            tag: element.tagName,
            id: element.id || '',
            className: typeof element.className === 'string' ? element.className : '',
          })
        }
      }
      const outside =
        rect.x < -0.5 ||
        rect.y < -0.5 ||
        rect.x + rect.width > svgWidth + 0.5 ||
        rect.y + rect.height > svgHeight + 0.5
      const edgeClearance = Math.min(
        rect.x,
        rect.y,
        svgWidth - rect.x - rect.width,
        svgHeight - rect.y - rect.height,
      )
      const portCircle = toSvgRect(item.circle)
      const portOverlap = intersectionArea(rect, portCircle) > 0.5
      const backgroundRect = item.background ? toSvgRect(item.background) : null
      const backgroundCoversLabel = Boolean(
        backgroundRect &&
        backgroundRect.width > 0 &&
        backgroundRect.height > 0 &&
        contains(backgroundRect, rect),
      )
      const backgroundOutside = Boolean(
        backgroundRect &&
        (backgroundRect.x < -0.5 ||
          backgroundRect.y < -0.5 ||
          backgroundRect.x + backgroundRect.width > svgWidth + 0.5 ||
          backgroundRect.y + backgroundRect.height > svgHeight + 0.5),
      )
      const backgroundPortOverlap = Boolean(
        backgroundRect && intersectionArea(backgroundRect, portCircle) > 0.5,
      )
      return {
        portId: item.portId,
        side: item.side,
        text: item.text,
        rect,
        outside,
        edgeClearance,
        portOverlap,
        backgroundRect,
        backgroundCoversLabel,
        backgroundOutside,
        backgroundPortOverlap,
        textCollisions,
        strokeCollisions,
        unmaskedTextCollisions: backgroundCoversLabel ? [] : textCollisions,
        unmaskedStrokeCollisions: backgroundCoversLabel ? [] : strokeCollisions,
      }
    })

    const labelOverlaps = []
    for (let i = 0; i < labelReports.length; i += 1) {
      for (let j = i + 1; j < labelReports.length; j += 1) {
        const a = labelReports[i].backgroundRect ?? labelReports[i].rect
        const b = labelReports[j].backgroundRect ?? labelReports[j].rect
        if (intersectionArea(a, b) > 0.5) {
          labelOverlaps.push([labelReports[i].portId, labelReports[j].portId])
        }
      }
    }

    clone?.remove()
    return { svgWidth, svgHeight, labelReports, labelOverlaps }
  }, raw)

  const severity = analysis.labelReports.some(
    (label) =>
      label.outside ||
      label.backgroundOutside ||
      label.unmaskedTextCollisions.length ||
      label.unmaskedStrokeCollisions.length,
  )
    ? 'high'
    : analysis.labelReports.some(
          (label) => label.portOverlap || label.backgroundPortOverlap || label.edgeClearance < 1,
        ) || analysis.labelOverlaps.length
      ? 'medium'
      : 'low'

  results.push({ symbolId, severity, ...analysis })
  if (severity === 'high') {
    await device.screenshot({ path: path.join(outDir, `${symbolId}.png`) })
  }
}

const summary = {
  total: results.length,
  high: results.filter((result) => result.severity === 'high').map((result) => result.symbolId),
  medium: results.filter((result) => result.severity === 'medium').map((result) => result.symbolId),
  low: results.filter((result) => result.severity === 'low').map((result) => result.symbolId),
  errors: results.filter((result) => result.error),
  pageErrors,
}

await writeFile(path.join(outDir, 'report.json'), JSON.stringify({ summary, results }, null, 2))
console.log(JSON.stringify(summary, null, 2))
await browser.close()
