import { expect, test, type Page } from '@playwright/test'

/**
 * Interaction-level regression guard (R-15B).
 *
 * The values are wall-clock round trips from the Playwright driver, so they
 * include CDP + a frame; budgets are deliberately generous and only catch
 * order-of-magnitude regressions (e.g. rebuilding the whole graph on preview).
 */
const BUDGETS = {
  editMs: 1500,
  undoMs: 1500,
  previewMs: 2500,
  cancelPreviewMs: 1500,
  sheetSwitchMs: 1500,
}

async function now(page: Page): Promise<number> {
  return page.evaluate(() => performance.now())
}

test('ordinary edit, undo, preview, cancel and sheet switch stay within interaction budgets', async ({
  page,
}, testInfo) => {
  await page.goto('/')
  await expect(page.locator('.x6-node[data-cell-id="km1"]').first()).toBeVisible()

  // 1) Ordinary edit: select a device and scale it by one step.
  await page.locator('.x6-node[data-cell-id="km1"]').first().click()
  await expect(page.getByTitle('等比例放大')).toBeVisible()
  let started = await now(page)
  await page.getByTitle('等比例放大').click()
  await expect(page.getByTestId('device-scale-input')).toHaveValue('120')
  const editMs = Math.round((await now(page)) - started)

  // 2) Undo the same edit.
  started = await now(page)
  await page.locator('.tb-btn[title="撤销"]').click()
  await expect(page.getByTestId('device-scale-input')).toHaveValue('100')
  const undoMs = Math.round((await now(page)) - started)

  // 3) Preview an AI patch on the 10 kV sample.
  const sample = page.locator('.toolbar-select').first()
  await sample.selectOption('10kv')
  await expect(sample).toHaveValue('10kv')
  await expect(page.locator('.canvas-host .x6-node').first()).toBeVisible()
  await page.locator('.tab-btn', { hasText: 'AI 补丁' }).click()
  await page.getByRole('button', { name: '预览 Diff' }).click()
  await expect(page.locator('.pill.diff')).toBeVisible()
  await expect(page.getByTestId('preview-readonly-notice')).toBeVisible()

  // Reset by cancelling, then measure a fresh preview round trip.
  await page.getByRole('button', { name: '放弃' }).click()
  await expect(page.locator('.pill.diff')).toBeHidden()
  started = await now(page)
  await page.getByRole('button', { name: '预览 Diff' }).click()
  await expect(page.locator('.pill.diff')).toBeVisible()
  const previewMs = Math.round((await now(page)) - started)

  started = await now(page)
  await page.getByRole('button', { name: '放弃' }).click()
  await expect(page.locator('.pill.diff')).toBeHidden()
  await expect(page.getByTestId('preview-readonly-notice')).toBeHidden()
  const cancelPreviewMs = Math.round((await now(page)) - started)

  // 4) Sheet switch: cabinet sample has two sheets; switch S1 → S2 → S1.
  await sample.selectOption('cabinet')
  await expect(sample).toHaveValue('cabinet')
  const sheetTabs = page.locator('.sheet-bar .sheet-tab')
  await expect(sheetTabs).toHaveCount(2)
  const s2 = sheetTabs.filter({ has: page.locator('.sheet-id', { hasText: /^S2$/ }) })
  const s1 = sheetTabs.filter({ has: page.locator('.sheet-id', { hasText: /^S1$/ }) })
  started = await now(page)
  await s2.click()
  await expect(s2).toHaveClass(/active/)
  await expect(page.locator('.empty-sheet-hint')).toBeVisible()
  await s1.click()
  await expect(s1).toHaveClass(/active/)
  await expect(page.locator('.canvas-host .x6-node').first()).toBeVisible()
  const sheetSwitchMs = Math.round((await now(page)) - started)

  const metrics = { editMs, undoMs, previewMs, cancelPreviewMs, sheetSwitchMs }
  await testInfo.attach('interaction-metrics', {
    body: JSON.stringify({ metrics, budgets: BUDGETS }, null, 2),
    contentType: 'application/json',
  })
  console.log(`INTERACTION_METRICS ${JSON.stringify(metrics)}`)

  for (const [name, value] of Object.entries(metrics)) {
    expect(value, `${name} budget`).toBeLessThanOrEqual(BUDGETS[name as keyof typeof BUDGETS])
  }
})
