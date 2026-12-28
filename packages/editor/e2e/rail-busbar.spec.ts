import { expect, test, type Locator, type Page } from '@playwright/test'

const BUSBAR_NODE =
  '.canvas-host .x6-node[data-cell-id^="dev_bus_ln_vertical_"]:not([data-cell-id*="__label_"])'
const HEATER_NODE =
  '.canvas-host .x6-node[data-cell-id^="dev_heater_"]:not([data-cell-id*="__label_"])'

async function imageSvg(node: Locator): Promise<string> {
  const image = node.locator('image').first()
  await expect(image).toBeVisible()
  const href = await image.evaluate(
    (el) => el.getAttribute('xlink:href') ?? el.getAttribute('href') ?? '',
  )
  return decodeURIComponent(href)
}

async function dragNodeCenterTo(
  page: Page,
  node: Locator,
  target: { x: number; y: number },
): Promise<void> {
  const box = await node.boundingBox()
  expect(box).not.toBeNull()
  if (!box) return
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(target.x, target.y, { steps: 12 })
  await page.mouse.up()
}

async function wirePorts(page: Page, from: Locator, to: Locator): Promise<void> {
  const fromBox = await from.boundingBox()
  const toBox = await to.boundingBox()
  expect(fromBox).not.toBeNull()
  expect(toBox).not.toBeNull()
  if (!fromBox || !toBox) return
  await page.mouse.move(fromBox.x + fromBox.width / 2, fromBox.y + fromBox.height / 2)
  await page.mouse.down()
  await page.mouse.move(toBox.x + toBox.width / 2, toBox.y + toBox.height / 2, { steps: 20 })
  await page.mouse.up()
}

test.describe('vertical L/N rail busbar', () => {
  test('adds the busbar from the palette with two continuous rails and paired taps', async ({
    page,
  }) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.goto('/')
    await page.locator('.symbol-card').first().waitFor()
    await page.locator('.tb-btn[title="新建空白画布"]').click()
    await page.getByRole('button', { name: '创建图纸' }).click()
    await expect(page.locator('.sidebar-header .badge')).toHaveText('168')
    await expect(page.locator('.symbol-card')).toHaveCount(168)

    // Discoverable by its Chinese name, with a compact card preview of the same rails.
    await page.locator('.sidebar-search').fill('竖直母线')
    const wrap = page.locator('[data-symbol-id="bus_ln_vertical"]')
    const card = wrap.locator('.symbol-card')
    await expect(card).toBeVisible()
    const cardSvg = decodeURIComponent((await card.locator('img').getAttribute('src')) ?? '')
    expect(cardSvg).toContain('>N</text>')
    expect(cardSvg).toContain('>L1</text>')

    await card.click()
    const node = page.locator(BUSBAR_NODE).first()
    await expect(node).toBeVisible()
    await expect(node.locator('[port]')).toHaveCount(12)

    // Tall and narrow body image (104×300): two full-height rails plus four paired taps.
    // Measure the rendered image itself — the node bounding box also includes port labels,
    // whose font metrics differ slightly between macOS and Linux runners.
    const imageBox = await node.locator('image').first().boundingBox()
    expect(imageBox).not.toBeNull()
    if (imageBox) expect(imageBox.height / imageBox.width).toBeGreaterThan(2.8)
    const svg = await imageSvg(node)
    expect(svg).toContain('<line x1="24" y1="0" x2="24" y2="300"/>')
    expect(svg).toContain('<line x1="56" y1="0" x2="56" y2="300"/>')
    expect(svg).toContain('<line x1="56" y1="62" x2="104" y2="62"/>')
    expect(svg).toContain('<line x1="24" y1="82" x2="104" y2="82"/>')
    expect(svg).toContain('<line x1="24" y1="262" x2="104" y2="262"/>')
    expect((svg.match(/<circle /g) ?? []).length).toBe(8)

    // Port labels: N / L1 feeds at top and bottom, taps on the right edge.
    const labels = (await node.locator('.x6-port-label').allTextContents()).map((text) =>
      text.trim(),
    )
    expect(labels).toContain('L1')
    expect(labels).toContain('N')
    expect(labels).toContain('L4')
    expect(labels).toContain('N4')
    expect(errors).toEqual([])
  })

  test('wires two loads to different taps of the same rail into one connected component', async ({
    page,
  }) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.goto('/')
    await page.locator('.symbol-card').first().waitFor()
    await page.locator('.tb-btn[title="新建空白画布"]').click()
    await page.getByRole('button', { name: '创建图纸' }).click()

    await page.locator('.sidebar-search').fill('竖直母线')
    await page.locator('[data-symbol-id="bus_ln_vertical"] .symbol-card').click()
    const busbar = page.locator(BUSBAR_NODE).first()
    await expect(busbar).toBeVisible()

    await page.locator('.sidebar-search').fill('电加热器')
    const heaterCard = page.locator('[data-symbol-id="heater"] .symbol-card')
    await expect(heaterCard).toBeVisible()
    await heaterCard.click()
    await heaterCard.click()
    const heaters = page.locator(HEATER_NODE)
    await expect(heaters).toHaveCount(2)

    // Lay out the three devices so every port is reachable on screen.
    await dragNodeCenterTo(page, busbar, { x: 300, y: 450 })
    await dragNodeCenterTo(page, heaters.nth(0), { x: 620, y: 380 })
    await dragNodeCenterTo(page, heaters.nth(1), { x: 620, y: 540 })

    const graph = page.locator('.x6-graph').first()
    const edgeCount = await graph.locator('.x6-edge').count()
    await wirePorts(page, busbar.locator('[port="L1"]'), heaters.nth(0).locator('[port="1"]'))
    await expect.poll(() => graph.locator('.x6-edge').count()).toBe(edgeCount + 1)
    await wirePorts(page, busbar.locator('[port="L3"]'), heaters.nth(1).locator('[port="1"]'))
    await expect.poll(() => graph.locator('.x6-edge').count()).toBe(edgeCount + 2)

    // Tracing from the busbar reaches both loads wired to its taps. (Tracing from a load
    // stops at the busbar, matching the existing power_bus traversal-boundary semantics.)
    await page.locator('.tab-btn', { hasText: '追踪' }).click()
    await page.locator('.inspector-body select').first().selectOption('BUS1')
    await page.getByRole('button', { name: '开始追踪' }).click()
    const result = page.locator('.hint-box').first()
    await expect(result).toContainText('BUS1')
    await expect(result).toContainText('EH1')
    await expect(result).toContainText('EH2')
    await expect(result).toContainText('3 个设备')
    await expect(result).toContainText('2 根导线')
    expect(errors).toEqual([])
  })
})
