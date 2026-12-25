import { expect, test } from '@playwright/test'

async function addSymbol(page: import('@playwright/test').Page, symbolId: string) {
  await page.goto('/')
  await page.locator(`[data-symbol-id="${symbolId}"] .symbol-card`).click()
  const graph = page.locator('.x6-graph').first()
  const device = graph
    .locator(`.x6-node[data-cell-id^="dev_${symbolId}_"]:not([data-cell-id*="__label_"])`)
    .first()
  await expect(device).toBeVisible()
  return { graph, device }
}

test('keeps left and right port labels inside and offset toward the centre', async ({ page }) => {
  const { device } = await addSymbol(page, 'dcdc_converter')
  const deviceBox = await device.locator('image').first().boundingBox()
  expect(deviceBox).not.toBeNull()
  if (!deviceBox) return

  for (const portId of ['VIN+', 'VIN-', 'VOUT+', 'VOUT-']) {
    const port = device.locator(`.x6-port:has([port="${portId}"])`)
    const label = port.locator('.x6-port-label')
    await expect(label).toBeVisible()
    const portBox = await port.locator(`[port="${portId}"]`).boundingBox()
    const labelBox = await label.boundingBox()
    expect(portBox).not.toBeNull()
    expect(labelBox).not.toBeNull()
    if (!portBox || !labelBox) continue

    expect(labelBox.x).toBeGreaterThanOrEqual(deviceBox.x - 1)
    expect(labelBox.x + labelBox.width).toBeLessThanOrEqual(deviceBox.x + deviceBox.width + 1)
    expect(labelBox.y).toBeGreaterThanOrEqual(deviceBox.y - 1)
    expect(labelBox.y + labelBox.height).toBeLessThanOrEqual(deviceBox.y + deviceBox.height + 1)

    if (portId.startsWith('VIN')) {
      expect(labelBox.x).toBeGreaterThan(portBox.x + portBox.width / 2)
    } else {
      expect(labelBox.x + labelBox.width).toBeLessThan(portBox.x + portBox.width / 2)
    }
  }
})

test('keeps top and bottom port labels inside and offset toward the centre', async ({ page }) => {
  const { device } = await addSymbol(page, 'electric_lock')
  const deviceBox = await device.locator('image').first().boundingBox()
  expect(deviceBox).not.toBeNull()
  if (!deviceBox) return

  for (const portId of ['1', '2']) {
    const port = device.locator(`.x6-port:has([port="${portId}"])`)
    const label = port.locator('.x6-port-label')
    await expect(label).toBeVisible()
    const portBox = await port.locator(`[port="${portId}"]`).boundingBox()
    const labelBox = await label.boundingBox()
    expect(portBox).not.toBeNull()
    expect(labelBox).not.toBeNull()
    if (!portBox || !labelBox) continue

    expect(labelBox.x).toBeGreaterThanOrEqual(deviceBox.x - 1)
    expect(labelBox.x + labelBox.width).toBeLessThanOrEqual(deviceBox.x + deviceBox.width + 1)
    expect(labelBox.y).toBeGreaterThanOrEqual(deviceBox.y - 1)
    expect(labelBox.y + labelBox.height).toBeLessThanOrEqual(deviceBox.y + deviceBox.height + 1)

    if (portId === '1') {
      expect(labelBox.y).toBeGreaterThan(portBox.y + portBox.height / 2)
    } else {
      expect(labelBox.y + labelBox.height).toBeLessThan(portBox.y + portBox.height / 2)
    }
  }
})
