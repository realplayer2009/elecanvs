import { expect, test, type Page } from '@playwright/test'

async function open10kv(page: Page): Promise<void> {
  await page.goto('/')
  const sample = page.locator('.toolbar-select').first()
  await sample.selectOption('10kv')
  await expect(sample).toHaveValue('10kv')
  await expect(page.locator('.canvas-host .x6-node').first()).toBeVisible()
}

async function openPatchTabAndPreview(page: Page): Promise<void> {
  await page.locator('.tab-btn', { hasText: 'AI 补丁' }).click()
  await page.getByRole('button', { name: '预览 Diff' }).click()
  await expect(page.locator('.pill.diff')).toBeVisible()
  await expect(page.getByTestId('preview-readonly-notice')).toBeVisible()
  await expect(page.getByTestId('preview-readonly-status')).toBeVisible()
}

test.describe('AI patch preview read-only contract', () => {
  test('blocks properties, symbols and undo while preview is open; apply clears selection and is undoable', async ({
    page,
  }) => {
    await open10kv(page)

    // Create one history entry so an undo attempt during preview is meaningful.
    const baseNodeCount = await page.locator('.canvas-host .x6-node').count()
    await page.locator('.symbol-card').first().click()
    await expect
      .poll(async () => page.locator('.canvas-host .x6-node').count())
      .toBeGreaterThan(baseNodeCount)
    const nodeCountAfterAdd = await page.locator('.canvas-host .x6-node').count()

    await page.locator('.x6-node[data-cell-id="dev_pkm"]').first().click()
    const tagField = page
      .locator('.inspector-body .field')
      .filter({ has: page.locator('label', { hasText: '位号 (Tag)' }) })
      .locator('input')
      .first()
    await expect(tagField).toBeVisible()
    const originalTag = await tagField.inputValue()

    await openPatchTabAndPreview(page)
    const nodeCountInPreview = await page.locator('.canvas-host .x6-node').count()
    await expect(page.locator('.x6-node[data-cell-id="dev_pe_ct"]:visible')).toBeVisible()

    // Undo must not silently mutate the base document or drop the preview.
    await page.locator('.tb-btn[title="撤销"]').click()
    await expect(page.locator('.pill.diff')).toBeVisible()
    await expect(page.locator('.statusbar')).toContainText(
      'Diff 预览中，请先应用或取消补丁后再编辑。',
    )
    await expect
      .poll(async () => page.locator('.canvas-host .x6-node').count())
      .toBe(nodeCountInPreview)

    // Adding a symbol is blocked while the preview is active.
    await page.locator('.symbol-card').first().click()
    await expect(page.locator('.statusbar')).toContainText(
      'Diff 预览中，请先应用或取消补丁后再编辑。',
    )
    await expect
      .poll(async () => page.locator('.canvas-host .x6-node').count())
      .toBe(nodeCountInPreview)

    // Property and terminal controls are disabled while the preview is active.
    await page.locator('.tab-btn', { hasText: '属性' }).click()
    await expect(tagField).toHaveValue(originalTag)
    await expect(tagField).toBeDisabled()

    await page.locator('.tab-btn', { hasText: '端子排' }).click()
    await expect(page.getByRole('button', { name: '新建端子排' })).toBeDisabled()

    await page.locator('.tab-btn', { hasText: 'AI 补丁' }).click()
    await page.getByRole('button', { name: '确认应用' }).click()
    await expect(page.locator('.pill.diff')).toBeHidden()
    await expect(page.getByTestId('preview-readonly-notice')).toBeHidden()
    await expect(page.getByTestId('preview-readonly-status')).toBeHidden()
    await expect(page.locator('.x6-node[data-cell-id="dev_pe_ct"]:visible')).toBeVisible()

    // Apply clears the selection so the properties panel no longer edits a device.
    await page.locator('.tab-btn', { hasText: '属性' }).click()
    await expect(
      page
        .locator('.inspector-body .field')
        .filter({ has: page.locator('label', { hasText: '位号 (Tag)' }) }),
    ).toHaveCount(0)

    // The applied preview is a normal history entry.
    await page.locator('.tb-btn[title="撤销"]').click()
    await expect(page.locator('.x6-node[data-cell-id="dev_pe_ct"]:visible')).toHaveCount(0)
    await expect
      .poll(async () => page.locator('.canvas-host .x6-node').count())
      .toBe(nodeCountAfterAdd)
  })

  test('discarding preview restores the base document, clears selection and unlocks editing', async ({
    page,
  }) => {
    await open10kv(page)
    const baseNodeCount = await page.locator('.canvas-host .x6-node').count()

    await page.locator('.x6-node[data-cell-id="dev_pkm"]').first().click()
    await expect(
      page
        .locator('.inspector-body .field')
        .filter({ has: page.locator('label', { hasText: '位号 (Tag)' }) })
        .locator('input'),
    ).toBeVisible()

    await openPatchTabAndPreview(page)
    await expect(page.locator('.x6-node[data-cell-id="dev_pe_ct"]:visible')).toBeVisible()
    await page.getByRole('button', { name: '放弃' }).click()

    await expect(page.locator('.pill.diff')).toBeHidden()
    await expect(page.getByTestId('preview-readonly-notice')).toBeHidden()
    await expect(page.getByTestId('preview-readonly-status')).toBeHidden()
    await expect(page.locator('.x6-node[data-cell-id="dev_pe_ct"]:visible')).toHaveCount(0)
    await expect.poll(async () => page.locator('.canvas-host .x6-node').count()).toBe(baseNodeCount)

    await page.locator('.tab-btn', { hasText: '属性' }).click()
    await expect(
      page
        .locator('.inspector-body .field')
        .filter({ has: page.locator('label', { hasText: '位号 (Tag)' }) }),
    ).toHaveCount(0)

    // Editing is available again after an explicit discard.
    await page.locator('.symbol-card').first().click()
    await expect
      .poll(async () => page.locator('.canvas-host .x6-node').count())
      .toBeGreaterThan(baseNodeCount)
  })
})
