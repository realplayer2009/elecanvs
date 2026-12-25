import { expect, test, type Page } from '@playwright/test'

async function open10kv(page: Page): Promise<void> {
  await page.goto('/')
  const sample = page.locator('.toolbar-select').first()
  await sample.selectOption('10kv')
  await expect(sample).toHaveValue('10kv')
  await expect(page.locator('.canvas-host .x6-node').first()).toBeVisible()
}

test.describe('undo/redo transient state reconciliation', () => {
  test('undo drops selection of a removed symbol and clears a stale trace result', async ({
    page,
  }) => {
    await open10kv(page)
    const baseNodeCount = await page.locator('.canvas-host .x6-node').count()

    // Add a regular device symbol: it becomes the selected device and creates one history entry.
    // Pick by id because palette order follows the category taxonomy (a power bus is listed first).
    await page.locator('[data-symbol-id="fuse_fu"] .symbol-card').click()
    await expect
      .poll(async () => page.locator('.canvas-host .x6-node').count())
      .toBeGreaterThan(baseNodeCount)
    const tagField = page
      .locator('.inspector-body .field')
      .filter({ has: page.locator('label', { hasText: '位号 (Tag)' }) })
      .locator('input')
      .first()
    await expect(tagField).toBeVisible()
    const addedTag = await tagField.inputValue()

    // Run a trace whose start endpoint is the newly added device.
    await page.locator('.tab-btn', { hasText: '追踪' }).click()
    const traceFrom = page.locator('.inspector-body select').first()
    await traceFrom.selectOption(addedTag)
    await page.getByRole('button', { name: '开始追踪' }).click()
    await expect(page.locator('.inspector-body .hint-box')).toBeVisible()

    // Undo removes the device; the selectedId and trace endpoint/result are stale.
    await page.locator('.tb-btn[title="撤销"]').click()
    await expect(page.locator('.inspector-body .hint-box')).toHaveCount(0)
    await expect(traceFrom).toHaveValue('')
    await expect.poll(async () => page.locator('.canvas-host .x6-node').count()).toBe(baseNodeCount)

    // No ghost selection: the properties panel no longer edits a removed device.
    await page.locator('.tab-btn', { hasText: '属性' }).click()
    await expect(tagField).toHaveCount(0)
  })
})
