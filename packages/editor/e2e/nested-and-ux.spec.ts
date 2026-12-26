import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'

test.describe('Phase B & C: templates, UX, ERC filter, and nested wiring', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/')
    await expect(page.locator('.canvas-host .x6-node')).not.toHaveCount(0)
  })

  test('3-layer nested cabinet drill-down, SheetTree, breadcrumb, and booklet PDF export', async ({
    page,
  }) => {
    const errors: string[] = []
    page.on('pageerror', (err) => errors.push(err.message))

    await page.locator('.sample-select').selectOption('nested-cabinet')
    await expect(page.locator('.tab-btn', { hasText: 'ERC' })).toHaveText('ERC')

    // Open SheetTree drawer and verify 3-level hierarchy
    await page.getByRole('button', { name: /目录|Tree/ }).click()
    await expect(page.locator('[role="tree"] [role="treeitem"]')).toHaveCount(3)

    // Double-click CAB1 block to drill into S2
    const cabNode = page.locator('.canvas-host .x6-node[data-cell-id="cab1"]')
    await expect(cabNode).toBeVisible()
    await cabNode.dblclick()
    await expect(page.locator('[aria-label="图纸层级面包屑"]')).toContainText('1#控制柜')

    // Double-click MOD_TEMP block to drill into S3
    const modNode = page.locator('.canvas-host .x6-node[data-cell-id="mod_temp"]')
    await expect(modNode).toBeVisible()
    await modNode.dblclick()
    const breadcrumb = page.locator('[aria-label="图纸层级面包屑"]')
    await expect(breadcrumb).toContainText('温控子模块')

    // Jump back to parent block via breadcrumb chip
    await breadcrumb.getByRole('button', { name: /返回父模块/ }).click()
    await expect(breadcrumb).toContainText('1#控制柜')
    await expect(breadcrumb).not.toContainText('温控子模块')

    // Export hierarchical booklet PDF from IoPanel
    await page.locator('.tab-btn', { hasText: '导入导出' }).click()
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: '整本 PDF' }).click(),
    ])
    const downloadPath = await download.path()
    expect(downloadPath).toBeTruthy()
    const buf = await readFile(downloadPath!)
    expect(buf.subarray(0, 5).toString('ascii')).toBe('%PDF-')
    expect(buf.length).toBeGreaterThan(5000)

    expect(errors).toEqual([])
  })

  test('starter templates dialog creates 2-layer nested block diagram', async ({ page }) => {
    await page.locator('.btn-open-templates').click()
    const dialog = page.getByRole('dialog', { name: '新建图纸' })
    await expect(dialog).toBeVisible()
    await expect(dialog.locator('[data-template-key]')).toHaveCount(11)

    await dialog.locator('[data-template-key="device-block"]').click()
    await dialog.getByRole('button', { name: '创建图纸' }).click()

    await expect(dialog).toBeHidden()
    await expect(page.locator('.sheet-tab')).toHaveCount(2)
    await expect(page.locator('.tab-btn', { hasText: 'ERC' })).toHaveText('ERC')
    await expect(page.locator('.canvas-host .x6-node[data-cell-id="u2"]')).toBeVisible()
  })

  test('duplicate shortcut (Ctrl+D) copies selected device with undo support', async ({ page }) => {
    await page.locator('.tb-btn[title="新建空白画布"]').click()
    await page.getByRole('button', { name: '创建图纸' }).click()
    await expect(page.locator('.canvas-host .x6-node')).toHaveCount(0)

    const symbolCard = page
      .locator('.symbol-card')
      .filter({ hasText: /接触器|断路器|线圈/ })
      .first()
    await symbolCard.scrollIntoViewIfNeeded()
    await symbolCard.click()

    const nodes = page.locator('.canvas-host .x6-node[data-shape="image"]')
    await expect(nodes).toHaveCount(1)
    await nodes.first().click()
    await page.keyboard.press('ControlOrMeta+d')
    await expect(nodes).toHaveCount(2)

    await page.keyboard.press('ControlOrMeta+z')
    await expect(nodes).toHaveCount(1)
  })

  test('terminal shorting accepts hyphen-chained 1-2-3 with live parse preview', async ({
    page,
  }) => {
    await page.locator('.sample-select').selectOption('10kv')
    await page.locator('.tab-btn', { hasText: '端子排' }).click()
    await page.locator('.canvas-host .x6-node[data-cell-id="dev_x1"]').click()
    await page.locator('.term-shorting-add').click()
    const input = page.locator('.term-shorting-input').first()
    await input.fill('1-2-3')
    await expect(page.locator('.term-shorting-preview').first()).toContainText('1, 2, 3')
    await page.locator('.term-shorting-apply').click()
    await expect(page.locator('.term-shorting-error')).toBeHidden()
    await expect(page.locator('.term-shorting-chip')).toContainText(['1-2-3'])
  })

  test('ERC tab badge hides info noise on LD-B10 sample with filter toggle', async ({ page }) => {
    // LD-B10 (45 devices / 137 wires) runs one manhattan routing pass per wire on
    // load: ~11-13 s locally, ~29 s on the CI runner — over the 30 s default.
    test.setTimeout(120_000)
    await page.locator('.sample-select').selectOption('ld-b10-field')
    // 157 total = 20 warnings + 137 INFO_UNASSIGNED_NET
    await expect(page.locator('.tab-btn', { hasText: 'ERC' })).toHaveText('ERC (20)')
    await page.locator('.tab-btn', { hasText: 'ERC' }).click()
    await expect(page.locator('.erc-hidden-note')).toContainText('137')
    await page.getByRole('button', { name: '显示全部' }).click()
    await expect(page.locator('.erc-hidden-note')).toBeHidden()
  })

  test('IndexedDB draft autosave prompts restore after reload', async ({ page }) => {
    await page.locator('.tb-btn[title="新建空白画布"]').click()
    await page.getByRole('button', { name: '创建图纸' }).click()
    const symbolCard = page
      .locator('.symbol-card')
      .filter({ hasText: /接触器|断路器|线圈/ })
      .first()
    await symbolCard.scrollIntoViewIfNeeded()
    await symbolCard.click()
    await expect(page.locator('.canvas-host .x6-node[data-shape="image"]')).toHaveCount(1)

    // Wait for debounced autosave (1.2s + margin under parallel workers)
    await page.waitForTimeout(3000)
    await page.reload()

    const banner = page.locator('.canvas-overlay .pill', { hasText: '发现上次未保存草稿' })
    await expect(banner).toBeVisible({ timeout: 10000 })
    await banner.getByRole('button', { name: '恢复草稿' }).click()
    await expect(page.locator('.topbar-title-input')).toHaveValue('未命名电气图')
    await expect(page.locator('.canvas-host .x6-node[data-shape="image"]')).toHaveCount(1)
  })
})
