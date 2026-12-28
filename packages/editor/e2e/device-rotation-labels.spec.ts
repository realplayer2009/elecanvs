import { expect, test } from '@playwright/test'

test('keeps port and device label text upright when the component rotates', async ({ page }) => {
  await page.goto('/')
  const device = page.locator('.canvas-host .x6-node[data-cell-id="km1"]').first()
  await device.click()
  await page.locator('button[title="顺时针旋转 90°"]').click()
  await expect(device).toHaveAttribute('transform', /rotate\(90,/)

  const portMatrix = await device
    .locator('.x6-port-label')
    .first()
    .evaluate((label) => {
      const matrix = new DOMMatrixReadOnly(getComputedStyle(label).transform)
      return { a: matrix.a, b: matrix.b, c: matrix.c, d: matrix.d }
    })
  expect(portMatrix.a).toBeCloseTo(0, 2)
  expect(portMatrix.b).toBeCloseTo(-1, 2)
  expect(portMatrix.c).toBeCloseTo(1, 2)
  expect(portMatrix.d).toBeCloseTo(0, 2)

  const deviceLabelMatrix = await page
    .locator('.canvas-host .x6-node[data-cell-id*="km1__label_"]')
    .first()
    .evaluate((label) => {
      const matrix = new DOMMatrixReadOnly(getComputedStyle(label).transform)
      return { a: matrix.a, b: matrix.b, c: matrix.c, d: matrix.d }
    })
  expect(deviceLabelMatrix.a).toBeCloseTo(1, 2)
  expect(deviceLabelMatrix.b).toBeCloseTo(0, 2)
  expect(deviceLabelMatrix.c).toBeCloseTo(0, 2)
  expect(deviceLabelMatrix.d).toBeCloseTo(1, 2)
})
