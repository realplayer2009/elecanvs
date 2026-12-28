import { expect, test } from '@playwright/test'

function translationOf(transform: string | null): [number, number] {
  const match = /matrix\(([^)]+)\)/.exec(transform ?? '')
  expect(match, `unexpected viewport transform: ${transform}`).not.toBeNull()
  const values = match![1].split(',').map(Number)
  return [values[4], values[5]]
}

test('middle mouse button drag pans the canvas without moving the node under the cursor', async ({
  page,
}) => {
  const pageErrors: Error[] = []
  page.on('pageerror', (error) => pageErrors.push(error))
  await page.goto('/')

  const canvas = page.locator('.canvas-host')
  const node = canvas.locator('.x6-node[data-cell-id="wb1"]')
  await expect(node).toBeVisible()
  const viewport = canvas.locator('.x6-graph-svg-viewport')
  // 首屏 zoomToFit 是异步定时器触发的；先等 viewport 拿到 transform 再读基准值。
  await expect(viewport).toHaveAttribute('transform', /matrix/)
  const before = translationOf(await viewport.getAttribute('transform'))
  const nodeBefore = await node.getAttribute('transform')
  const nodeBox = await node.boundingBox()
  expect(nodeBox).not.toBeNull()

  // 直接按在元件上拖动：中键应平移视图，而不是拖动元件。
  const startX = nodeBox!.x + nodeBox!.width / 2
  const startY = nodeBox!.y + nodeBox!.height / 2
  await page.mouse.move(startX, startY)
  await page.mouse.down({ button: 'middle' })
  await expect(canvas).toHaveClass(/is-middle-panning/)
  await page.mouse.move(startX + 90, startY + 60, { steps: 5 })

  const after = translationOf(await viewport.getAttribute('transform'))
  expect(after[0] - before[0]).toBeCloseTo(90, 0)
  expect(after[1] - before[1]).toBeCloseTo(60, 0)
  // 元件自身坐标不变（没有被拖走），屏幕位置随视图整体平移。
  await expect(node).toHaveAttribute('transform', nodeBefore!)
  const movedBox = await node.boundingBox()
  expect(movedBox).not.toBeNull()
  expect(movedBox!.x - nodeBox!.x).toBeCloseTo(90, 0)
  expect(movedBox!.y - nodeBox!.y).toBeCloseTo(60, 0)

  await page.mouse.up({ button: 'middle' })
  await expect(canvas).not.toHaveClass(/is-middle-panning/)

  // 松开后移动鼠标不再平移。
  const panned = await viewport.getAttribute('transform')
  await page.mouse.move(startX + 240, startY + 160, { steps: 3 })
  await expect(viewport).toHaveAttribute('transform', panned!)

  // 左键在空白处拖动仍是框选，不会平移画布。
  const box = await canvas.boundingBox()
  expect(box).not.toBeNull()
  await page.mouse.move(box!.x + 24, box!.y + 24)
  await page.mouse.down()
  await page.mouse.move(box!.x + 124, box!.y + 84, { steps: 3 })
  await page.mouse.up()
  await expect(viewport).toHaveAttribute('transform', panned!)

  expect(pageErrors).toEqual([])
})

test('shortcut help lists the middle-button pan gesture', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.canvas-host .x6-node').first()).toBeVisible()
  await page.keyboard.press('?')
  const dialog = page.locator('.shortcuts-dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText('Middle')
  await expect(dialog).toContainText(/鼠标中键|middle mouse button/i)
})
