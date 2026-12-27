import { expect, test } from '@playwright/test'

test('sidebar search matches full pinyin and pinyin initials', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.symbol-card').first()).toBeVisible()

  const search = page.locator('.sidebar-search')

  // Full pinyin and initials for a symbol without a hand-written pinyin alias.
  await search.fill('bianpinqi')
  await expect(page.locator('[data-symbol-id="inverter"] .symbol-card')).toBeVisible()
  await search.fill('bpq')
  await expect(page.locator('[data-symbol-id="inverter"] .symbol-card')).toBeVisible()

  // A poly-syllable name that has no legacy pinyin alias at all.
  await search.fill('wdcgq')
  await expect(page.locator('[data-symbol-id="pt100_sensor"] .symbol-card')).toBeVisible()

  // Chinese, English and symbol ids keep working alongside pinyin.
  await search.fill('断路器')
  await expect(page.locator('[data-symbol-id="breaker_qf"] .symbol-card')).toBeVisible()
  await search.fill('dlq')
  await expect(page.locator('[data-symbol-id="breaker_qf"] .symbol-card')).toBeVisible()

  // Gibberish still yields the empty state.
  await search.fill('zzzzqqqqxxxx')
  await expect(page.locator('.symbol-card')).toHaveCount(0)
  await expect(page.locator('.palette-empty')).toBeVisible()
})
