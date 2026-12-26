import { expect, test } from '@playwright/test'

test('minimap stops dragging when the window loses focus before mouseup', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.canvas-host .x6-node').first()).toBeVisible()
  await page.locator('.minimap-toggle').click()

  const viewport = page.locator('.minimap-box .x6-widget-minimap-viewport')
  await expect(viewport).toBeVisible()
  const box = await viewport.boundingBox()
  expect(box).not.toBeNull()

  const graphViewport = page.locator('.canvas-host .x6-graph-svg-viewport')
  const before = await graphViewport.getAttribute('transform')

  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2)
  await page.mouse.down()
  await page.mouse.move(box!.x + box!.width / 2 + 20, box!.y + box!.height / 2 + 10, {
    steps: 3,
  })
  const duringDrag = await graphViewport.getAttribute('transform')
  expect(duringDrag).not.toBe(before)

  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  const afterBlur = await graphViewport.getAttribute('transform')

  await page.mouse.move(720, 500, { steps: 3 })
  await expect(graphViewport).toHaveAttribute('transform', afterBlur ?? '')
  await page.mouse.up()
})

test('minimap drag pans the canvas without hijacking later device drags', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.canvas-host .x6-node').first()).toBeVisible()
  await page.locator('.minimap-toggle').click()

  const graphViewport = page.locator('.canvas-host .x6-graph-svg-viewport')
  const beforePan = await graphViewport.getAttribute('transform')
  const viewport = page.locator('.minimap-box .x6-widget-minimap-viewport')
  const box = await viewport.boundingBox()
  expect(box).not.toBeNull()

  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2)
  await page.mouse.down()
  await page.mouse.move(box!.x + box!.width / 2 + 20, box!.y + box!.height / 2 + 10, {
    steps: 3,
  })
  await page.mouse.up()
  const afterPan = await graphViewport.getAttribute('transform')
  expect(afterPan).not.toBe(beforePan)

  const device = page.locator('.canvas-host .x6-node[data-cell-id="wb1"]')
  const beforeDrag = await device.getAttribute('transform')
  const deviceBox = await device.boundingBox()
  expect(deviceBox).not.toBeNull()
  await page.mouse.move(deviceBox!.x + deviceBox!.width / 2, deviceBox!.y + deviceBox!.height / 2)
  await page.mouse.down()
  await page.mouse.move(
    deviceBox!.x + deviceBox!.width / 2 + 60,
    deviceBox!.y + deviceBox!.height / 2 + 30,
    { steps: 5 },
  )
  await page.mouse.up()

  await expect(device).not.toHaveAttribute('transform', beforeDrag ?? '')
  await expect(graphViewport).toHaveAttribute('transform', afterPan ?? '')
})
