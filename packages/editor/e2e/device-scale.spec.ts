import { expect, test } from '@playwright/test'

test('scales a component proportionally and restores its original size', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/')
  const graph = page.locator('.x6-graph').first()
  const device = graph.locator('[data-cell-id="km1"]').first()
  await expect(device).toBeVisible()
  await device.click()

  const geometry = () =>
    device.evaluate((node) => {
      const image = node.querySelector('image')
      const box = node.getBoundingClientRect()
      return {
        width: Number(image?.getAttribute('width')),
        height: Number(image?.getAttribute('height')),
        centerX: box.x + box.width / 2,
        centerY: box.y + box.height / 2,
      }
    })

  const original = await geometry()
  await page.getByTitle('等比例放大').click()
  await expect(page.getByTestId('device-scale-input')).toHaveValue('120')
  await expect.poll(async () => (await geometry()).width).toBeGreaterThan(original.width)
  const enlarged = await geometry()
  expect(enlarged.width / enlarged.height).toBeCloseTo(original.width / original.height, 1)
  expect(enlarged.centerX).toBeCloseTo(original.centerX, 0)
  expect(enlarged.centerY).toBeCloseTo(original.centerY, 0)

  await page.getByTitle('复原到缩放前的尺寸').click()
  await expect(page.getByTestId('device-scale-input')).toHaveValue('100')
  await expect.poll(async () => (await geometry()).width).toBe(original.width)
  expect((await geometry()).height).toBe(original.height)

  await device.click()
  const handle = graph.locator('.x6-widget-transform-cursor-se').first()
  await expect(handle).toBeVisible()
  const handleBox = await handle.boundingBox()
  expect(handleBox).not.toBeNull()
  if (!handleBox) return
  await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2)
  await page.mouse.down()
  await page.mouse.move(
    handleBox.x + handleBox.width / 2 + 30,
    handleBox.y + handleBox.height / 2 + 24,
    { steps: 8 },
  )
  await page.mouse.up()
  await expect.poll(async () => (await geometry()).width).toBeGreaterThan(original.width)
  const resized = await geometry()
  expect(resized.width / resized.height).toBeCloseTo(original.width / original.height, 1)
  expect(errors).toEqual([])
})
