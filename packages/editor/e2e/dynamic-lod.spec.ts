import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'

/**
 * Dynamic viewport LOD (v0.4.2): a large diagram (> 120 devices) renders the
 * cheap overview LOD while zoomed far out and restores full port labels once
 * the user zooms past the scale threshold. A zoom-driven LOD swap must keep
 * the current selection.
 */
async function buildLargeDoc(): Promise<Record<string, unknown>> {
  const sample = JSON.parse(
    await readFile(
      new URL('../../../examples/cabinet-wiring.elecanvs.json', import.meta.url),
      'utf8',
    ),
  ) as Record<string, unknown> & {
    devices: Array<Record<string, unknown>>
  }
  const base = sample.devices.find((device) => device.id === 'km1') ?? sample.devices[0]
  const columns = 16
  const rows = 9
  const devices = Array.from({ length: columns * rows }, (_, index) => ({
    ...base,
    id: `lod_d${index}`,
    tag: `D${index}`,
    x: 40 + (index % columns) * 180,
    y: 40 + Math.floor(index / columns) * 140,
    meta: { ...(base.meta as Record<string, unknown> | undefined) },
  }))
  return {
    ...sample,
    id: 'dynamic-lod-test',
    title: 'Dynamic LOD test',
    devices,
    wires: [],
    nets: [],
    harnesses: [],
    groups: [],
    powerBuses: [],
    references: [],
  }
}

async function importJsonDoc(page: Page, doc: Record<string, unknown>): Promise<void> {
  await page.locator('.tab-btn', { hasText: '导入导出' }).click()
  const input = page.locator('.io-file-button input[type="file"]')
  await input.setInputFiles({
    name: 'dynamic-lod-test.elecanvs.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(doc), 'utf8'),
  })
  const discard = page.getByRole('button', { name: /放弃并继续|Discard/ })
  if ((await discard.count()) > 0 && (await discard.isVisible())) {
    await discard.click()
  }
  await expect(page.locator('.canvas-host .x6-node[data-cell-id="lod_d0"]')).toBeVisible()
}

test('large diagram switches overview → full detail with zoom and keeps the selection', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/')
  await expect(page.locator('.symbol-card').first()).toBeVisible()

  await importJsonDoc(page, await buildLargeDoc())

  const zoomLevel = page.locator('.zoom-level')
  // The imported 144-device grid is fitted far below the 45% overview threshold.
  await expect
    .poll(async () => parseInt((await zoomLevel.textContent()) ?? '0', 10))
    .toBeLessThan(45)

  const node = page.locator('.canvas-host .x6-node[data-cell-id="lod_d0"]')
  await expect(node).toBeVisible()
  // Overview LOD drops the per-port label markup entirely.
  await expect(node.locator('.x6-port-label')).toHaveCount(0)
  await expect(page.locator('.canvas-host .x6-port-label')).toHaveCount(0)

  // Select the device while still in overview LOD.
  await node.click()
  await expect(page.getByRole('button', { name: '未锁定 · 点击锁定' })).toBeVisible()

  // Zoom in until the scale crosses the 50% return-to-full threshold (the
  // 45%–50% band is hysteresis: overview stays until 50%).
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const percent = parseInt((await zoomLevel.textContent()) ?? '0', 10)
    if (percent >= 50) break
    await page.getByTitle('放大', { exact: true }).click()
    await expect
      .poll(async () => parseInt((await zoomLevel.textContent()) ?? '0', 10))
      .toBeGreaterThan(percent)
  }
  expect(parseInt((await zoomLevel.textContent()) ?? '0', 10)).toBeGreaterThanOrEqual(50)
  await expect(node.locator('.x6-port-label').first()).toBeVisible()
  // The LOD swap re-renders cells in place; the selection must survive it.
  await expect(page.getByRole('button', { name: '未锁定 · 点击锁定' })).toBeVisible()

  // Zooming back out restores the overview LOD (no port label markup).
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const percent = parseInt((await zoomLevel.textContent()) ?? '0', 10)
    if (percent < 45) break
    await page.getByTitle('缩小', { exact: true }).click()
    await expect
      .poll(async () => parseInt((await zoomLevel.textContent()) ?? '0', 10))
      .toBeLessThan(percent)
  }
  await expect(page.locator('.canvas-host .x6-port-label')).toHaveCount(0)
  expect(errors).toEqual([])
})
