import { expect, test } from '@playwright/test'

test('keeps every built-in and extension port label readable outside its component', async ({
  page,
}) => {
  test.setTimeout(180_000)
  const pageErrors: string[] = []
  page.on('pageerror', (error) => pageErrors.push(error.message))
  await page.goto('/')
  await page.locator('[data-symbol-id]:has(.symbol-card)').first().waitFor()
  for (const packId of ['general-electrical', 'industrial-control']) {
    const install = page.locator(`[data-pack-id="${packId}"] .palette-pack-btn`)
    if (await install.isEnabled()) {
      await install.click()
      await expect(install).toBeDisabled()
    }
  }
  const symbolIds = await page
    .locator('[data-symbol-id]:has(.symbol-card)')
    .evaluateAll((cards) =>
      cards.map((card) => card.getAttribute('data-symbol-id')).filter(Boolean),
    )
  expect(symbolIds.length).toBeGreaterThanOrEqual(152)
  const failures: string[] = []

  for (const symbolId of symbolIds) {
    if (symbolId === 'group_box' || symbolId === 'cross_sheet_reference') continue
    await page.goto('/')
    await page.locator(`[data-symbol-id="${symbolId}"] .symbol-card`).click()
    const graph = page.locator('.x6-graph').first()
    const prefix = symbolId === 'power_bus' ? 'bus_' : `dev_${symbolId}_`
    const device = graph
      .locator(`.x6-node[data-cell-id^="${prefix}"]:not([data-cell-id*="__label_"])`)
      .first()
    await device.waitFor({ state: 'visible' })

    const result = await device.evaluate((node) => {
      const image = node.querySelector('image') ?? node.querySelector('rect')
      const deviceBox = (image ?? node).getBoundingClientRect()
      const labels = [...node.querySelectorAll('.x6-port')]
        .map((port) => {
          const circle = port.querySelector('[port]')
          const label = port.querySelector('.x6-port-label')
          const background = label?.querySelector('rect')
          if (!circle || !label || !background) return null
          const circleBox = circle.getBoundingClientRect()
          const labelBox = label.getBoundingClientRect()
          const backgroundBox = background.getBoundingClientRect()
          return {
            id: circle.getAttribute('port') || '',
            circle: {
              x: circleBox.x,
              y: circleBox.y,
              width: circleBox.width,
              height: circleBox.height,
            },
            label: { x: labelBox.x, y: labelBox.y, width: labelBox.width, height: labelBox.height },
            background: {
              x: backgroundBox.x,
              y: backgroundBox.y,
              width: backgroundBox.width,
              height: backgroundBox.height,
              fill: getComputedStyle(background).fill,
              stroke: getComputedStyle(background).stroke,
            },
          }
        })
        .filter(Boolean)
      return {
        device: {
          x: deviceBox.x,
          y: deviceBox.y,
          width: deviceBox.width,
          height: deviceBox.height,
        },
        labels,
      }
    })

    const contains = (outer: typeof result.device, inner: typeof result.device) =>
      outer.x <= inner.x + 1 &&
      outer.y <= inner.y + 1 &&
      outer.x + outer.width >= inner.x + inner.width - 1 &&
      outer.y + outer.height >= inner.y + inner.height - 1
    const overlaps = (a: typeof result.device, b: typeof result.device) =>
      a.x < b.x + b.width - 1 &&
      a.x + a.width > b.x + 1 &&
      a.y < b.y + b.height - 1 &&
      a.y + a.height > b.y + 1

    for (const label of result.labels) {
      if (overlaps(result.device, label.label))
        failures.push(
          `${symbolId}/${label.id}: label overlaps image ${JSON.stringify({ device: result.device, label: label.label })}`,
        )
      if (overlaps(result.device, label.background))
        failures.push(
          `${symbolId}/${label.id}: background overlaps image ${JSON.stringify({ device: result.device, background: label.background })}`,
        )
      if (label.background.fill !== 'none' || label.background.stroke !== 'none')
        failures.push(`${symbolId}/${label.id}: label background is still visible`)
      if (!contains(label.background, label.label))
        failures.push(
          `${symbolId}/${label.id}: background too small ${JSON.stringify({ background: label.background, label: label.label })}`,
        )
      if (overlaps(label.background, label.circle))
        failures.push(`${symbolId}/${label.id}: background covers port`)
    }
    for (let i = 0; i < result.labels.length; i += 1) {
      for (let j = i + 1; j < result.labels.length; j += 1) {
        if (overlaps(result.labels[i].background, result.labels[j].background)) {
          failures.push(`${symbolId}: ${result.labels[i].id} overlaps ${result.labels[j].id}`)
        }
      }
    }
  }

  expect(failures).toEqual([])
  expect(pageErrors).toEqual([])
})
