import { expect, test, type Page } from '@playwright/test'

/** True when every point and Bézier control point of a wire path shares one x (vertical) or y (horizontal) coordinate. */
function isStraightPath(d: string | null, axis: 'x' | 'y'): boolean {
  if (!d) return false
  const tokens = d.match(/[MLC]|-?(?:\d+\.?\d*|\.\d+)/g) ?? []
  const xs: number[] = []
  const ys: number[] = []
  let index = 0
  while (index < tokens.length) {
    const command = tokens[index++]
    if (command === 'M' || command === 'L') {
      xs.push(Number(tokens[index++]))
      ys.push(Number(tokens[index++]))
    } else if (command === 'C') {
      for (let pair = 0; pair < 3; pair += 1) {
        xs.push(Number(tokens[index++]))
        ys.push(Number(tokens[index++]))
      }
    } else {
      return false
    }
  }
  const values = axis === 'x' ? xs : ys
  return values.length >= 2 && values.every((value) => Math.abs(value - values[0]) < 0.02)
}

async function wirePath(page: Page, wireId: string): Promise<string | null> {
  return page
    .locator(`.canvas-host g.x6-edge[data-cell-id="${wireId}"]`)
    .first()
    .locator('path')
    .nth(1)
    .getAttribute('d')
}

async function dragNodeCenter(page: Page, cellId: string, dx: number, dy: number): Promise<void> {
  const node = page.locator(`.canvas-host g.x6-node[data-cell-id="${cellId}"]`).first()
  const box = await node.boundingBox()
  expect(box).not.toBeNull()
  const sx = box!.x + box!.width / 2
  const sy = box!.y + box!.height / 2
  await page.mouse.move(sx, sy)
  await page.mouse.down()
  await page.mouse.move(sx + dx, sy + dy, { steps: 6 })
  await page.mouse.up()
}

test.describe('magnetic port snapping', () => {
  test('keeps a horizontal wire straight after a small off-grid drop', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.goto('/')
    const device = page.locator('.canvas-host g.x6-node[data-cell-id="m1"]').first()
    await expect(device).toBeVisible()
    await expect(page.locator('.canvas-host g.x6-node[data-cell-id="fr1"]').first()).toBeVisible()
    expect(isStraightPath(await wirePath(page, 'w15'), 'y')).toBe(true)

    // +10 px in x and -4 px in y: the 10 px grid alone would leave the U port
    // 5 px above FR1's T1 port and bend w15. Magnetic snap must restore y=305.
    await dragNodeCenter(page, 'm1', 10, -4)

    await expect(page.locator('.statusbar')).toContainText('已吸附对齐端口，连线保持平直')
    await expect(device).toHaveAttribute('transform', /translate\(910,\s*305\)/)
    await expect.poll(async () => isStraightPath(await wirePath(page, 'w15'), 'y')).toBe(true)
    expect(errors).toEqual([])
  })

  test('keeps a vertical wire straight after a small off-grid drop', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.goto('/')
    await expect(page.locator('.symbol-card').first()).toBeVisible()
    await page.locator('.toolbar-select').first().selectOption('10kv')
    const device = page.locator('.canvas-host g.x6-node[data-cell-id="dev_hg"]').first()
    await expect(device).toBeVisible()
    expect(isStraightPath(await wirePath(page, 'w3'), 'x')).toBe(true)

    // +4 px in x and +20 px in y: x must snap back from the 200 px grid line
    // to 196 px so w3 stays a perfectly vertical wire.
    await dragNodeCenter(page, 'dev_hg', 4, 20)

    await expect(page.locator('.statusbar')).toContainText('已吸附对齐端口，连线保持平直')
    await expect(device).toHaveAttribute('transform', /translate\(196,\s*\d+\)/)
    await expect.poll(async () => isStraightPath(await wirePath(page, 'w3'), 'x')).toBe(true)
    expect(errors).toEqual([])
  })

  test('double-click inserts a vertex on the wire without bending it', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.goto('/')
    await expect(page.locator('.canvas-host g.x6-node[data-cell-id="m1"]').first()).toBeVisible()
    expect(isStraightPath(await wirePath(page, 'w15'), 'y')).toBe(true)

    // Click the rendered wire at graph x=820 (left of the L111 label) via its
    // SVG screen matrix, so the point is exactly on the 10 px hit stroke.
    const point = await page.evaluate(() => {
      const path = document
        .querySelector('.canvas-host g.x6-edge[data-cell-id="w15"]')
        ?.querySelectorAll('path')[1] as SVGPathElement | undefined
      if (!path?.ownerSVGElement) return null
      const svg = path.ownerSVGElement
      const local = svg.createSVGPoint()
      local.x = 820
      local.y = 328
      const screen = local.matrixTransform(path.getScreenCTM())
      return { x: screen.x, y: screen.y }
    })
    expect(point).not.toBeNull()
    await page.mouse.dblclick(point!.x, point!.y)

    await expect(page.locator('.statusbar')).toContainText('已新增折点（共 1 个）')
    // Rounding the vertex's y to the 10 px grid (330) used to produce a 16 px
    // detour; the vertex must stay on the wire at y=328.
    await expect.poll(async () => isStraightPath(await wirePath(page, 'w15'), 'y')).toBe(true)
    expect(errors).toEqual([])
  })
})
