import { expect, test } from '@playwright/test'

test('groups the library into six clear groups and folds legacy categories', async ({ page }) => {
  await page.goto('/')
  const palette = page.getByTestId('symbol-palette')
  await expect(palette.locator('[data-palette-group="power"]')).toContainText('电源与配电')
  await expect(palette.locator('[data-palette-group="control"]')).toContainText('控制与保护')
  await expect(palette.locator('[data-palette-group="electronics"]')).toContainText('电子与机器人')
  await expect(palette.locator('[data-palette-group="cabinet"]')).toContainText('柜体与接线')
  await expect(palette.locator('[data-palette-group="basic"]')).toHaveCount(0)
  await expect(palette.locator('[data-palette-group="equipment"]')).toHaveCount(0)

  // Legacy 10 kV / robotics categories are folded into canonical sections.
  const text = await palette.innerText()
  expect(text).not.toContain('10kV 信号指示')
  expect(text).not.toContain('10kV 电源与母线')
  expect(text).not.toContain('机器人执行器')
  await expect(palette.locator('[data-palette-group="electronics"]')).toContainText('机器人系统')
  await expect(palette.locator('[data-palette-group="control"]')).toContainText('传感与测量')
})

test('keeps default extension symbols after reload without install controls', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByTestId('symbol-packs')).toHaveCount(0)
  await expect(page.locator('.palette-pack-btn')).toHaveCount(0)

  await expect(page.locator('[data-symbol-id="rcd_breaker"]')).toBeVisible()
  await expect(page.locator('[data-symbol-id="plc_cpu"]')).toBeVisible()
  await expect(page.locator('[data-symbol-id="safety_light_curtain"]')).toBeVisible()
  await expect(
    page.locator('[data-palette-group="custom"] [data-symbol-id="plc_cpu"]'),
  ).toHaveCount(0)

  // New symbols are usable: click one to place it on the canvas.
  await page.locator('[data-symbol-id="plc_cpu"] .symbol-card').click()
  const graph = page.locator('.x6-graph').first()
  await expect(
    graph.locator('.x6-node[data-cell-id^="dev_plc_cpu_"]:not([data-cell-id*="__label_"])').first(),
  ).toBeVisible()

  await expect
    .poll(async () =>
      page.evaluate(
        () =>
          new Promise<number>((resolve) => {
            const req = indexedDB.open('elecanvs-symbols', 1)
            req.onsuccess = () => {
              const db = req.result
              const tx = db.transaction('customSymbols', 'readonly')
              const get = tx.objectStore('customSymbols').get('custom')
              get.onsuccess = () => resolve(Array.isArray(get.result) ? get.result.length : 0)
              get.onerror = () => resolve(0)
            }
            req.onerror = () => resolve(0)
          }),
      ),
    )
    .toBe(50)

  await page.reload()
  await expect(page.locator('[data-symbol-id="rcd_breaker"]')).toBeVisible()
  await expect(page.locator('[data-symbol-id="plc_cpu"]')).toBeVisible()
})

test('indicator lamp is compact and has no decorative outer frame', async ({ page }) => {
  await page.goto('/')
  const palette = page.getByTestId('symbol-palette')
  const lamp = palette.locator('[data-symbol-id="indicator_lamp"]')
  await expect(lamp).toBeVisible()
  const src = await lamp.locator('img').getAttribute('src')
  const svg = decodeURIComponent(src ?? '')
  expect(svg).toContain('viewBox="0 0 40 48"')
  expect(svg).not.toMatch(/<rect[^>]*width="7[0-9]"/)
})
