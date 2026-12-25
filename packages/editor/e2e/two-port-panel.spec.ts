import { expect, test } from '@playwright/test'

test('hides the raw port editor for two-terminal components', async ({ page }) => {
  await page.goto('/')

  for (const symbolId of ['contact_no', 'indicator_lamp', 'buzzer']) {
    await page.locator(`[data-symbol-id="${symbolId}"] .symbol-card`).click()
    const device = page
      .locator(`.x6-node[data-cell-id^="dev_${symbolId}_"]:not([data-cell-id*="__label_"])`)
      .first()
    await expect(device.locator('.x6-port')).toHaveCount(2)
    await expect(page.locator('.inspector-body .port-editor')).toHaveCount(0)
  }

  await page.locator('[data-symbol-id="terminal_strip"] .symbol-card').click()
  const strip = page
    .locator(
      '.canvas-host .x6-node[data-cell-id^="dev_terminal_strip_"]:not([data-cell-id*="__label_"])',
    )
    .first()
  await expect(strip).toBeVisible()
  await expect(page.locator('.inspector-body .port-editor')).toBeVisible()
})
