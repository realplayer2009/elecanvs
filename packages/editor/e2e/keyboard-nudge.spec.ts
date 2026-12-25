import { expect, test } from '@playwright/test'

test('moves a selected component exactly one pixel per arrow press with grid enabled', async ({
  page,
}) => {
  await page.goto('/')
  const device = page.locator('.canvas-host .x6-node[data-cell-id="km1"]').first()
  await expect(device).toBeVisible()
  await device.click()

  const position = async () => {
    const transform = await device.getAttribute('transform')
    const match = transform?.match(/translate\(([-\d.]+),([-\d.]+)\)/)
    expect(match).not.toBeNull()
    return { x: Number(match![1]), y: Number(match![2]) }
  }

  const before = await position()
  await page.keyboard.press('ArrowRight')
  await expect.poll(async () => (await position()).x).toBe(before.x + 1)
  await page.keyboard.press('ArrowDown')
  await expect.poll(async () => (await position()).y).toBe(before.y + 1)
})

test('snaps mouse dragging to a one pixel grid', async ({ page }) => {
  await page.goto('/')
  await page.locator('[data-symbol-id="dcdc_converter"] .symbol-card').click()
  const device = page
    .locator('.x6-node[data-cell-id^="dev_dcdc_converter_"]:not([data-cell-id*="__label_"])')
    .first()
  await device.waitFor({ state: 'visible' })
  const position = async () =>
    device.evaluate((node) => {
      const match = node.getAttribute('transform')?.match(/translate\(([-\d.]+),\s*([-\d.]+)\)/)
      return match ? { x: Number(match[1]), y: Number(match[2]) } : null
    })
  const box = await device.boundingBox()
  expect(box).not.toBeNull()
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2)
  await page.mouse.down()
  await page.mouse.move(box!.x + box!.width / 2 + 400, box!.y + box!.height / 2 + 300, {
    steps: 1,
  })
  await page.mouse.up()
  const start = await position()
  expect(start).not.toBeNull()
  const moved = await device.boundingBox()
  expect(moved).not.toBeNull()
  // A 2 px drag is far below the old 10 px grid step: with a 10 px grid the
  // node would round back to where it started, while a 1 px grid lets it move.
  // Keep the step tiny so the magnetic port alignment (8 px threshold) cannot
  // pull the node onto a neighbour port and mask the grid result.
  await page.mouse.move(moved!.x + moved!.width / 2, moved!.y + moved!.height / 2)
  await page.mouse.down()
  await page.mouse.move(moved!.x + moved!.width / 2 + 2, moved!.y + moved!.height / 2 + 2)
  await page.mouse.up()
  await expect
    .poll(async () => {
      const after = await position()
      return (
        after !== null &&
        (after.x !== start!.x || after.y !== start!.y) &&
        (after.x % 10 !== 0 || after.y % 10 !== 0)
      )
    })
    .toBe(true)
})
