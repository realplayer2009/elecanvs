import { expect, test } from '@playwright/test'
import { EXTENSION_SYMBOL_PACKS } from '@elecanvs/symbols'

test('shows default symbols without extension pack install controls', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.sidebar-header .badge')).toHaveText('167')
  await expect(page.locator('.symbol-card')).toHaveCount(167)
  await expect(page.getByTestId('symbol-packs')).toHaveCount(0)
  await expect(page.locator('.palette-pack-btn')).toHaveCount(0)

  const extension = EXTENSION_SYMBOL_PACKS[0].symbols[0]
  const card = page.locator(`[data-symbol-id="${extension.id}"] .symbol-card`)
  await expect(card).toBeVisible()
  await expect(
    page.locator(`[data-palette-group="custom"] [data-symbol-id="${extension.id}"]`),
  ).toHaveCount(0)
})

test('moves favorite symbols ahead of other symbols in their category', async ({ page }) => {
  await page.goto('/')
  const section = page.locator('[data-palette-group="power"] .palette-group-section').first()
  const cards = section.locator('.symbol-card-wrap')
  await expect(cards.first()).toBeVisible()
  expect(await cards.count()).toBeGreaterThan(1)
  const favoriteId = await cards.nth(1).getAttribute('data-symbol-id')
  expect(favoriteId).toBeTruthy()

  // Click by id, not by index: favoriting moves the card to the front of its
  // category, so an index-based locator that Playwright retries could hit the
  // next card and favorite that one instead.
  await section
    .locator(`.symbol-card-wrap[data-symbol-id="${favoriteId}"] .symbol-tool-btn`)
    .first()
    .click()
  await expect(cards.nth(0)).toHaveAttribute('data-symbol-id', favoriteId!)
  await expect(cards.nth(0).locator('.symbol-tool-btn').first()).toHaveAttribute(
    'aria-pressed',
    'true',
  )
})

test('moves deleted built-in and extension symbols into a dedicated restorable group', async ({
  page,
}) => {
  await page.goto('/')
  const builtIn = page.locator('[data-symbol-id="generic_component"]')
  await builtIn.locator('.symbol-remove-btn').click()
  await expect(
    page.locator('[data-palette-group="deleted"] [data-symbol-id="generic_component"]'),
  ).toBeVisible()
  await expect(builtIn).toHaveCount(1)

  const extension = EXTENSION_SYMBOL_PACKS[0].symbols[0]
  const extensionCard = page.locator(`[data-symbol-id="${extension.id}"]`)
  await extensionCard.locator('.symbol-remove-btn').click()
  await expect(
    page.locator(`[data-palette-group="deleted"] [data-symbol-id="${extension.id}"]`),
  ).toBeVisible()

  await page.reload()
  await expect(
    page.locator('[data-palette-group="deleted"] [data-symbol-id="generic_component"]'),
  ).toBeVisible()
  await expect(
    page.locator(`[data-palette-group="deleted"] [data-symbol-id="${extension.id}"]`),
  ).toBeVisible()

  await page
    .locator(
      '[data-palette-group="deleted"] [data-symbol-id="generic_component"] .symbol-restore-btn',
    )
    .click()
  await expect(
    page.locator('[data-palette-group="deleted"] [data-symbol-id="generic_component"]'),
  ).toHaveCount(0)
  await expect(page.locator('[data-symbol-id="generic_component"] .symbol-card')).toBeVisible()

  await page
    .locator(
      `[data-palette-group="deleted"] [data-symbol-id="${extension.id}"] .symbol-restore-btn`,
    )
    .click()
  await expect(
    page.locator(`[data-palette-group="deleted"] [data-symbol-id="${extension.id}"]`),
  ).toHaveCount(0)
  await expect(extensionCard.locator('.symbol-card')).toBeVisible()
})
