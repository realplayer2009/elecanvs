import { expect, test } from '@playwright/test'
import { EXTENSION_SYMBOL_PACKS } from '@elecanvs/symbols'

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

test('keeps left and right port labels inside a block symbol image', async ({ page }) => {
  const { device } = await addSymbol(page, 'dcdc_converter')
  const deviceBox = await device.locator('image').first().boundingBox()
  expect(deviceBox).not.toBeNull()
  if (!deviceBox) return

  for (const portId of ['VIN+', 'VIN-', 'VOUT+', 'VOUT-']) {
    const port = device.locator(`.x6-port:has([port="${portId}"])`)
    const label = port.locator('.x6-port-label text')
    await expect(label).toBeVisible()
    const portBox = await port.locator(`[port="${portId}"]`).boundingBox()
    const labelBox = await label.boundingBox()
    expect(portBox).not.toBeNull()
    expect(labelBox).not.toBeNull()
    if (!portBox || !labelBox) continue

    if (portId.startsWith('VIN')) {
      expect(labelBox.x).toBeGreaterThanOrEqual(deviceBox.x - 1)
    } else {
      expect(labelBox.x + labelBox.width).toBeLessThanOrEqual(deviceBox.x + deviceBox.width + 1)
    }
  }
})

test('keeps top and bottom port labels outside the symbol image', async ({ page }) => {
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

    if (portId === '1') {
      expect(labelBox.y + labelBox.height).toBeLessThanOrEqual(deviceBox.y - 1)
    } else {
      expect(labelBox.y).toBeGreaterThanOrEqual(deviceBox.y + deviceBox.height + 1)
    }
  }
})

test('keeps industrial control port labels inside IO-Link and PLC module images', async ({
  page,
}) => {
  const symbols = EXTENSION_SYMBOL_PACKS.find(
    (pack) => pack.id === 'industrial-control',
  )!.symbols.filter((symbol) => symbol.id === 'io_link_master' || symbol.id === 'plc_comm')
  await page.addInitScript((customSymbols) => {
    window.localStorage.setItem('elecanvs.customSymbols', JSON.stringify(customSymbols))
  }, symbols)

  for (const symbolId of ['io_link_master', 'plc_comm']) {
    const { device } = await addSymbol(page, symbolId)
    const deviceBox = await device.locator('image').first().boundingBox()
    expect(deviceBox).not.toBeNull()
    if (!deviceBox) continue

    const labels = device.locator('.x6-port-label text')
    expect(await labels.count()).toBeGreaterThan(0)
    for (let index = 0; index < (await labels.count()); index += 1) {
      const labelBox = await labels.nth(index).boundingBox()
      expect(labelBox).not.toBeNull()
      if (!labelBox) continue
      expect(labelBox.x).toBeGreaterThanOrEqual(deviceBox.x - 1)
      expect(labelBox.y).toBeGreaterThanOrEqual(deviceBox.y - 1)
      expect(labelBox.x + labelBox.width).toBeLessThanOrEqual(deviceBox.x + deviceBox.width + 1)
      expect(labelBox.y + labelBox.height).toBeLessThanOrEqual(deviceBox.y + deviceBox.height + 1)
    }
  }
})
