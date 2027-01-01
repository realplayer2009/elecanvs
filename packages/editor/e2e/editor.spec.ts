import { readFile } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { expect, test, type Page } from '@playwright/test'
import ExcelJS from 'exceljs'

const execFileAsync = promisify(execFile)

interface ErrorCollectors {
  consoleErrors: string[]
  consoleWarnings: string[]
  pageErrors: string[]
}

function attachCollectors(page: Page): ErrorCollectors {
  const collectors: ErrorCollectors = {
    consoleErrors: [],
    consoleWarnings: [],
    pageErrors: [],
  }
  page.on('console', (msg) => {
    const locUrl = msg.location()?.url ?? ''
    if (msg.type() === 'error') {
      if (locUrl.endsWith('/favicon.ico') && msg.text().includes('404')) return
      collectors.consoleErrors.push(locUrl ? `${msg.text()} (${locUrl})` : msg.text())
    } else if (msg.type() === 'warning') {
      collectors.consoleWarnings.push(locUrl ? `${msg.text()} (${locUrl})` : msg.text())
    }
  })
  page.on('pageerror', (err) => {
    collectors.pageErrors.push(err.message || String(err))
  })
  return collectors
}

async function openApp(page: Page): Promise<void> {
  await page.goto('/')
  await expect(page.locator('.symbol-card').first()).toBeVisible()
  await expect(page.locator('.canvas-host .x6-node').first()).toBeVisible()
}

async function switchSample(page: Page, value: '10kv' | 'cabinet' | 'robotics'): Promise<void> {
  const select = page.locator('.toolbar-select').first()
  await select.selectOption(value)
  await expect(select).toHaveValue(value)
}

async function setTerminalField(page: Page, label: string, value: string): Promise<void> {
  const field = page.locator('.term-config-box .field').filter({
    has: page.locator('label', { hasText: new RegExp(`^${label}$`) }),
  })
  const input = field.locator('input')
  if ((await input.count()) > 0) {
    await input.fill(value)
    return
  }
  await field.locator('select').selectOption(value)
}

async function clickCanvasNode(page: Page, id: string): Promise<void> {
  const node = page.locator(`.canvas-host .x6-node[data-cell-id="${id}"]`).first()
  await expect(node).toBeVisible()
  // Click the node's own image body rather than the outer <g> box, which
  // expands to include outside port labels (leaving empty transparent corners).
  const target = node.locator('image').first()
  if ((await target.count()) > 0) {
    await target.click()
    return
  }
  await node.click({ position: { x: 24, y: 24 } })
}

test.describe('elecanvs editor E2E', () => {
  let collectors: ErrorCollectors

  test.beforeEach(async ({ page }) => {
    collectors = attachCollectors(page)
    await openApp(page)
  })

  test.afterEach(() => {
    if (!collectors) return
    expect(
      collectors.consoleErrors,
      `console errors: ${collectors.consoleErrors.join('\n')}`,
    ).toEqual([])
    expect(collectors.pageErrors, `page errors: ${collectors.pageErrors.join('\n')}`).toEqual([])
  })

  test('loads cabinet sample by default with 168 symbols, S1/S2 sheets, and X1 strip', async ({
    page,
  }) => {
    await expect(page.locator('.toolbar-select').first()).toHaveValue('cabinet')
    await expect(page.locator('.sidebar-header .badge')).toHaveText('168')
    await expect(page.locator('.symbol-card')).toHaveCount(168)

    const sheetTabs = page.locator('.sheet-bar .sheet-tab')
    await expect(sheetTabs).toHaveCount(2)
    await expect(sheetTabs.nth(0).locator('.sheet-id')).toHaveText('S1')
    await expect(sheetTabs.nth(0)).toHaveClass(/active/)
    await expect(sheetTabs.nth(1).locator('.sheet-id')).toHaveText('S2')

    // Opening the tab without selecting a strip shows a prompt, not the first strip's data.
    await page.locator('.tab-btn', { hasText: '端子排' }).click()
    await expect(page.getByTestId('terminal-select-hint')).toBeVisible()
    await clickCanvasNode(page, 'x1')
    const stripSelect = page.locator('.inspector-body select').filter({
      has: page.locator('option', { hasText: /X1/ }),
    })
    await expect(stripSelect).toBeVisible()
    await expect(stripSelect).toHaveValue('X1')
  })

  test('10kv AI patch preview, apply (ERC 1->0), and undo (ERC 0->1)', async ({ page }) => {
    await switchSample(page, '10kv')

    const ercTab = page.locator('.tab-btn', { hasText: /^ERC/ })
    await expect(ercTab).toContainText('ERC (1)')

    await page.locator('.tab-btn', { hasText: 'AI 补丁' }).click()
    await page.getByRole('button', { name: '预览 Diff' }).click()
    await expect(page.locator('.pill.diff')).toBeVisible()

    await page.getByRole('button', { name: '确认应用' }).click()
    await expect(page.locator('.pill.diff')).toBeHidden()
    await expect(ercTab).toHaveText('ERC')

    await page.locator('.tb-btn[title="撤销"]').click()
    await expect(ercTab).toContainText('ERC (1)')
  })

  test('switches to robotics sample without console warnings or errors', async ({ page }) => {
    collectors.consoleWarnings.length = 0
    await switchSample(page, 'robotics')

    await expect
      .poll(async () => page.locator('.canvas-host .x6-node').count())
      .toBeGreaterThanOrEqual(8)
    await expect(page.locator('.statusbar')).toContainText('机器人')
    expect(
      collectors.consoleWarnings,
      `console warnings: ${collectors.consoleWarnings.join('\n')}`,
    ).toEqual([])
  })

  test('multi-sheet navigation via ref1, adding symbol to S2, cascade delete with undo, and returning to S1', async ({
    page,
  }) => {
    const ref1 = page.locator('.canvas-host .x6-node[data-cell-id="ref1"]')
    await expect(ref1).toBeVisible()
    await ref1.click()

    await expect(page.locator('.tab-btn.active')).toContainText('属性')
    await page
      .locator('.inspector')
      .getByRole('button', { name: /跳转到目标图纸/ })
      .click()

    const s2Tab = page.locator('.sheet-bar .sheet-tab').filter({
      has: page.locator('.sheet-id', { hasText: /^S2$/ }),
    })
    await expect(s2Tab).toHaveClass(/active/)
    await expect(page.locator('.empty-sheet-hint')).toBeVisible()

    const incomingPill = page.locator('.pill.ref-incoming').filter({ hasText: '↪ 来自 S1' })
    await expect(incomingPill).toBeVisible()

    const symbolCard = page
      .locator('.symbol-card')
      .filter({ hasText: /接触器|断路器|线圈/ })
      .first()
    await symbolCard.scrollIntoViewIfNeeded()
    await symbolCard.click()

    await expect(s2Tab.locator('.sheet-count')).toHaveText('1')
    await expect(page.locator('.empty-sheet-hint')).toBeHidden()

    await s2Tab.locator('.sheet-close-btn').click()
    const confirm = page.locator('.sheet-confirm')
    await expect(confirm).toBeVisible()
    await expect(confirm.locator('.sheet-confirm-warn')).toBeVisible()
    await confirm.locator('.btn.danger').click()
    await expect(confirm).toBeHidden()
    // Non-empty sheets are deleted together with their items (and restored by Undo).
    await expect(page.locator('.statusbar')).toContainText('已删除图纸页')
    await expect(s2Tab).toHaveCount(0)
    const s1Tab = page.locator('.sheet-bar .sheet-tab').filter({
      has: page.locator('.sheet-id', { hasText: /^S1$/ }),
    })
    await expect(s1Tab).toHaveClass(/active/)
    await expect(page.locator('.statusbar')).toContainText('设备 8')

    await page.keyboard.press('Control+z')
    await expect(s2Tab).toBeVisible()
    await expect(s2Tab.locator('.sheet-count')).toHaveText('1')
    await s2Tab.click()
    await expect(s2Tab).toHaveClass(/active/)
    await expect(page.locator('.empty-sheet-hint')).toBeHidden()
  })

  test('English UI, bilingual symbol docs, recent symbols, and Ctrl+F / Ctrl+S / worker layout shortcuts', async ({
    page,
  }) => {
    await page.locator('.lang-btn').click()
    await expect(page.locator('.lang-btn')).toHaveAttribute('data-lang', 'en')
    await expect(page.locator('.sidebar-header')).toContainText('Symbol library')

    await page.keyboard.press('Control+f')
    const search = page.locator('.sidebar-search')
    await expect(search).toBeFocused()
    await search.fill('circuit breaker')
    await expect(page.locator('.symbol-card').first()).toBeVisible()
    expect(await page.locator('.symbol-card').count()).toBeGreaterThan(0)

    const firstCard = page.locator('.symbol-card-wrap').first()
    await firstCard.locator('.symbol-tool-btn').nth(1).click()
    const detail = page.locator('.symbol-detail-card')
    await expect(detail).toBeVisible()
    const docsText = await detail.locator('.symbol-detail-doc').innerText()
    // Both Chinese and English component descriptions are shown in the details dialog.
    expect(docsText).toMatch(/[A-Za-z]{4,}/)
    expect(docsText).toMatch(/[\u4e00-\u9fff]/)
    await detail.locator('.symbol-detail-actions .btn.primary').click()
    await expect(detail).toBeHidden()

    await search.fill('')
    const recentToggle = page.getByRole('button', { name: 'Recent (1)', exact: true })
    await expect(recentToggle).toBeVisible()
    await recentToggle.click()
    await expect(page.locator('.symbol-card')).toHaveCount(1)

    // Ctrl+S still works while the search box owns the focus.
    await search.focus()
    const downloadPromise = page.waitForEvent('download')
    await page.keyboard.press('Control+s')
    const download = await downloadPromise
    expect(download.suggestedFilename()).toMatch(/\.elecanvs\.json$/)
    await expect(page.locator('.statusbar')).toContainText('saved')

    // ELK layout runs inside a Web Worker and writes positions back.
    await page.getByRole('button', { name: 'More actions', exact: true }).click()
    await page.getByRole('menuitem', { name: 'ELK automatic orthogonal layout' }).click()
    await expect(page.locator('.statusbar')).toContainText(
      'ELK automatic orthogonal layout complete',
      { timeout: 15000 },
    )

    // Track assignment is a separate, undoable wire-only cleanup pass.
    await page.getByRole('button', { name: 'More actions', exact: true }).click()
    const tidyWires = page.getByTestId('topbar-tidy-wires')
    await expect(tidyWires).toBeEnabled()
    await tidyWires.click()
    await expect(page.locator('.statusbar')).toContainText(
      /Tidied \d+ wire segments|No overlapping wire segments/,
      { timeout: 15000 },
    )

    // Layout preferences persist before the guarded re-layout starts.
    await page.getByRole('button', { name: 'More actions', exact: true }).click()
    await page.getByTestId('topbar-layout-settings').click()
    const layoutSettings = page.getByRole('dialog', { name: 'ELK layout settings' })
    await expect(layoutSettings).toBeVisible()
    await layoutSettings.locator('input[name="elk-layout-preset"][value="clear"]').check()
    await expect(layoutSettings.getByTestId('layout-settings-preset')).toContainText('Clear')
    await layoutSettings.getByRole('button', { name: 'Apply and re-layout' }).click()
    await expect(layoutSettings).toBeHidden()
    await expect(page.locator('.statusbar')).toContainText(
      /Tidied \d+ wire segments|No overlapping wire segments|ELK automatic orthogonal layout complete/,
      { timeout: 25000 },
    )
    await page.getByRole('button', { name: 'More actions', exact: true }).click()
    await expect(page.getByTestId('topbar-layout')).toBeEnabled()
    await page.getByTestId('topbar-layout-settings').click()
    await expect(
      page
        .getByRole('dialog', { name: 'ELK layout settings' })
        .locator('input[name="elk-layout-preset"][value="clear"]'),
    ).toBeChecked()
    await expect(page.locator('#elk-layout-node-spacing')).toHaveValue('96')
    await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  })

  test('terminal strip config blocks shrinking to 1 and expands to 5x(2in2out) X10+2 (20 ports)', async ({
    page,
  }) => {
    await switchSample(page, '10kv')
    await clickCanvasNode(page, 'dev_x1')
    await expect(page.locator('.term-config-box')).toBeVisible()

    await setTerminalField(page, '数量', '1')
    await page.locator('.term-config-box').getByRole('button', { name: '应用参数' }).click()
    await expect(page.locator('.term-config-error')).toBeVisible()
    await expect(page.locator('.term-config-error li').first()).toBeVisible()

    await setTerminalField(page, '数量', '5')
    await setTerminalField(page, '进线孔', '2')
    await setTerminalField(page, '出线孔', '2')
    await setTerminalField(page, '编号前缀', 'X')
    await setTerminalField(page, '起始号', '10')
    await setTerminalField(page, '步长', '2')
    await setTerminalField(page, '类型', 'test')
    await setTerminalField(page, '方向', 'vertical')
    await page.locator('.term-config-box').getByRole('button', { name: '应用参数' }).click()

    await expect(page.locator('.term-config-error')).toBeHidden()
    await expect(page.locator('.term-config-ok')).toBeVisible()
    await expect(page.locator('.canvas-host .x6-node[data-cell-id="dev_x1"] .x6-port')).toHaveCount(
      20,
    )
  })

  test('terminal shorting groups can be parameterized, rejected, and cancelled', async ({
    page,
  }) => {
    await switchSample(page, '10kv')
    await clickCanvasNode(page, 'dev_x1')
    const rows = page.locator('.term-shorting-row')
    const chips = page.locator('.term-shorting-chip')
    await expect(page.locator('.term-shorting-add')).toBeVisible()
    await expect(page.locator('.term-shorting-hint')).toContainText('内部插片短接')
    await expect(rows).toHaveCount(0)
    // Shorting here is always an internal shorting bar: no side / kind pickers.
    await expect(page.locator('.term-shorting-box select')).toHaveCount(0)

    // Grow the strip to 6 units so several disjoint groups fit.
    await setTerminalField(page, '数量', '6')
    await page.locator('.term-config-box').getByRole('button', { name: '应用参数' }).click()
    await expect(page.locator('.term-config-ok')).toBeVisible()

    // One row = one internal shorting bar: "1 2 3" shorts internal 1, 2 and 3 together.
    await page.locator('.term-shorting-add').click()
    await expect(rows).toHaveCount(1)
    await rows.nth(0).locator('.term-shorting-input').fill('1 2 3')
    await page.locator('.term-shorting-apply').click()
    await expect(page.locator('.term-shorting-error')).toBeHidden()
    await expect(page.locator('.term-shorting-ok')).toBeVisible()
    // The shorting overlay is real drawing data: selecting another device must not hide it.
    const stripNode = page.locator('.canvas-host .x6-node[data-cell-id="dev_x1"]').first()
    expect(await stripNode.evaluate((el) => el.innerHTML)).toContain('term-short-group')
    await clickCanvasNode(page, 'dev_pkm')
    expect(await stripNode.evaluate((el) => el.innerHTML)).toContain('term-short-group')
    // The inspector still follows the clicked device.
    await expect(page.locator('.tab-btn.active')).toContainText('属性')
    await clickCanvasNode(page, 'dev_x1')
    expect(await stripNode.evaluate((el) => el.innerHTML)).toContain('term-short-group')
    await expect(chips).toHaveCount(1)
    await expect(chips.first()).toContainText('1-2-3')
    await expect(chips.first()).toContainText('内部插片短接')
    await expect(chips.first()).toHaveAttribute('data-side', 'internal')

    // One row is one group: a semicolon inside a row is rejected instead of silently splitting.
    await rows.nth(0).locator('.term-shorting-input').fill('1 2; 4 5')
    await page.locator('.term-shorting-apply').click()
    await expect(page.locator('.term-shorting-error')).toContainText('每行只能写一组端子')
    await expect(chips).toHaveCount(1)

    // Out-of-range units are rejected by the IR engine with a readable message; existing groups stay.
    await rows.nth(0).locator('.term-shorting-input').fill('1 2 3 8 9')
    await page.locator('.term-shorting-apply').click()
    await expect(page.locator('.term-shorting-error')).toBeVisible()
    await expect(page.locator('.term-shorting-error')).toContainText('不存在')
    await expect(chips).toHaveCount(1)

    // Cancel one applied group via its × button.
    await page.locator('.term-shorting-chip-remove').first().click()
    await expect(chips).toHaveCount(0)
    await expect(page.locator('.term-shorting-ok')).toContainText('已取消短接组 1-2-3')
    await expect(rows).toHaveCount(0)

    // Several internal shorting bars coexist: 1-2 and 4-5-6.
    await page.locator('.term-shorting-add').click()
    await page.locator('.term-shorting-add').click()
    await expect(rows).toHaveCount(2)
    await rows.nth(0).locator('.term-shorting-input').fill('1-2')
    await rows.nth(1).locator('.term-shorting-input').fill('4-6')
    await page.locator('.term-shorting-apply').click()
    await expect(page.locator('.term-shorting-error')).toBeHidden()
    await expect(chips).toHaveCount(2)
    await expect(chips.nth(0)).toContainText('1-2')
    await expect(chips.nth(0)).toContainText('内部插片短接')
    await expect(chips.nth(1)).toContainText('4-5-6')
    await expect(chips.nth(1)).toContainText('内部插片短接')
    await expect(rows).toHaveCount(2)

    // Overlap between two shorting bars is a conflict; the previous groups stay.
    await page.locator('.term-shorting-add').click()
    await rows.nth(2).locator('.term-shorting-input').fill('2 3')
    await page.locator('.term-shorting-apply').click()
    await expect(page.locator('.term-shorting-error')).toContainText('已在同侧其他短接组中')
    await expect(chips).toHaveCount(2)
    await rows.nth(2).locator('.term-shorting-row-remove').click()
    await expect(rows).toHaveCount(2)

    // Switching to English localizes the shorting editor.
    await page.locator('.lang-btn').click()
    await expect(page.locator('.lang-btn')).toHaveAttribute('data-lang', 'en')
    await expect(page.locator('.term-shorting-box summary')).toContainText('Shorting groups')
    await expect(page.locator('.term-shorting-hint')).toContainText('Internal shorting bar')
    await expect(chips.nth(0)).toContainText('Internal shorting bar')
    await expect(chips.nth(1)).toContainText('Internal shorting bar')
    await expect(page.locator('.term-shorting-add')).toContainText('Add group')
    await page.locator('.lang-btn').click()
    await expect(page.locator('.lang-btn')).toHaveAttribute('data-lang', 'zh')

    // Clear all shorting groups.
    await page.locator('.term-shorting-clear').click()
    await expect(chips).toHaveCount(0)
    await expect(rows).toHaveCount(0)
    await expect(page.locator('.term-shorting-ok')).toContainText('已取消 1D 的全部短接')
    await expect(page.locator('.term-shorting-clear')).toBeDisabled()
  })

  test('sidebar search shows empty state when no symbols match', async ({ page }) => {
    const query = '不存在的符号xyz123'
    await page.locator('.sidebar-search').fill(query)

    await expect(page.locator('.symbol-card')).toHaveCount(0)
    await expect(page.locator('.palette-empty')).toContainText(`未找到与「${query}」匹配的符号`)
  })

  test('creates a new blank canvas and allows adding symbols from palette', async ({ page }) => {
    await page.locator('.tb-btn[title="新建空白画布"]').click()
    await page.getByRole('button', { name: '创建图纸' }).click()

    await expect(page.locator('.canvas-host .x6-node')).toHaveCount(0)
    await expect(page.locator('.empty-sheet-hint')).toBeVisible()
    await expect(page.locator('.topbar-title-input')).toHaveValue('未命名电气图')
    await expect(page.locator('.sample-select')).toHaveValue('custom')
    await expect(page.locator('.sample-select option[value="custom"]')).toHaveText(
      '当前：未命名电气图',
    )
    await expect(page).toHaveTitle('未命名电气图 — elecanvs')

    const symbolCard = page
      .locator('.symbol-card')
      .filter({ hasText: /接触器|断路器|线圈/ })
      .first()
    await symbolCard.scrollIntoViewIfNeeded()
    await symbolCard.click()

    await expect(page.locator('.canvas-host .x6-node[data-shape="image"]')).toHaveCount(1)
    await expect(page.locator('.empty-sheet-hint')).toBeHidden()
  })

  test('renames canvas title in topbar and props panel with undo/redo sync', async ({ page }) => {
    const topTitleInput = page.locator('.topbar-title-input')
    await topTitleInput.fill('10kV 配电柜测试图')
    await topTitleInput.press('Enter')

    await expect(page).toHaveTitle('10kV 配电柜测试图 — elecanvs')
    await page.locator('.tab-btn', { hasText: '导入导出' }).click()
    await page.getByRole('button', { name: 'IR JSON' }).click()
    await expect(page.locator('.inspector .code-preview')).toContainText(
      '"title": "10kV 配电柜测试图"',
    )

    await page.locator('.tb-btn[title="撤销"]').click()
    await expect(topTitleInput).not.toHaveValue('10kV 配电柜测试图')
    await expect(page.locator('.inspector .code-preview')).not.toContainText(
      '"title": "10kV 配电柜测试图"',
    )

    await page.locator('.tb-btn[title="重做"]').click()
    await expect(topTitleInput).toHaveValue('10kV 配电柜测试图')
    await expect(page).toHaveTitle('10kV 配电柜测试图 — elecanvs')

    await page.locator('.tab-btn', { hasText: '属性' }).click()
    await page.locator('button[aria-controls="props-document-settings"]').click()
    const propsTitleInput = page.locator('#doc-title-input')
    await expect(propsTitleInput).toHaveValue('10kV 配电柜测试图')
    await propsTitleInput.fill('属性面板改名图')

    await expect(topTitleInput).toHaveValue('属性面板改名图')
    await expect(page).toHaveTitle('属性面板改名图 — elecanvs')
    await page.locator('.tab-btn', { hasText: '导入导出' }).click()
    await page.getByRole('button', { name: 'IR JSON' }).click()
    await expect(page.locator('.inspector .code-preview')).toContainText(
      '"title": "属性面板改名图"',
    )
  })

  test('exports compact SVG, valid PNG and vector PDF files', async ({ page }) => {
    let pdftotextAvailable = true
    try {
      await execFileAsync('pdftotext', ['-v'])
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
      pdftotextAvailable = false
    }
    test.skip(!pdftotextAvailable, 'pdftotext is required to verify embedded PDF text')

    const fontWarnings: string[] = []
    page.on('console', (message) => {
      if (message.text().includes('Unable to look up font')) fontWarnings.push(message.text())
    })
    const svgDownloadPromise = page.waitForEvent('download')
    await page.getByTestId('export-menu-btn').click()
    await page.locator('[role="menuitem"][title="导出 SVG"]').click()
    const svgDownload = await svgDownloadPromise
    expect(svgDownload.suggestedFilename()).toMatch(/\.svg$/)
    const svgPath = await svgDownload.path()
    expect(svgPath).toBeTruthy()
    const svgBuffer = await readFile(svgPath!)
    const svgText = svgBuffer.toString('utf8')

    expect(svgBuffer.byteLength).toBeGreaterThan(500)
    expect(svgBuffer.byteLength).toBeLessThan(300 * 1024)
    expect(svgText).not.toContain('style="accent-color')
    expect(svgText).toContain('fill="#ffffff"')
    expect(svgText).not.toMatch(/#[0-9a-fA-F]{8}\b/)
    expect(svgText).toContain('fill="#2563eb"')
    expect(svgText).toContain('fill-opacity="0.05"')
    const widthMatch = svgText.match(/\bwidth="(\d+(?:\.\d+)?)"/)
    const heightMatch = svgText.match(/\bheight="(\d+(?:\.\d+)?)"/)
    expect(Number(widthMatch?.[1] ?? 0)).toBeGreaterThan(0)
    expect(Number(heightMatch?.[1] ?? 0)).toBeGreaterThan(0)

    const pngDownloadPromise = page.waitForEvent('download')
    await page.getByTestId('export-menu-btn').click()
    await page.locator('[role="menuitem"][title="导出 PNG"]').click()
    const pngDownload = await pngDownloadPromise
    expect(pngDownload.suggestedFilename()).toMatch(/\.png$/)
    const pngPath = await pngDownload.path()
    expect(pngPath).toBeTruthy()
    const pngBuffer = await readFile(pngPath!)

    expect(pngBuffer.byteLength).toBeGreaterThan(100)
    expect(pngBuffer.subarray(0, 8)).toEqual(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    )
    const pngWidth = pngBuffer.readUInt32BE(16)
    const pngHeight = pngBuffer.readUInt32BE(20)
    expect(pngWidth).toBeGreaterThan(0)
    expect(pngHeight).toBeGreaterThan(0)

    await page.getByRole('button', { name: '展开高级筛选' }).click()
    await page.getByRole('button', { name: '文字注释', exact: true }).click()
    const annotationText = page
      .locator('.inspector .field')
      .filter({ hasText: '文字内容' })
      .locator('textarea')
    await annotationText.fill('120Ω → ≥ ≤ − ∞ √ ℃ 中文')

    const pdfDownloadPromise = page.waitForEvent('download')
    await page.getByTestId('export-menu-btn').click()
    await page.locator('[role="menuitem"][title="导出 PDF"]').click()
    const pdfDownload = await pdfDownloadPromise
    expect(pdfDownload.suggestedFilename()).toMatch(/\.pdf$/)
    const pdfPath = await pdfDownload.path()
    expect(pdfPath).toBeTruthy()
    const pdfBuffer = await readFile(pdfPath!)
    expect(pdfBuffer.subarray(0, 5).toString('ascii')).toBe('%PDF-')
    expect(pdfBuffer.byteLength).toBeGreaterThan(20 * 1024)
    expect(pdfBuffer.includes(Buffer.from('/FontFile2'))).toBe(true)
    expect(fontWarnings).toEqual([])
    const { stdout } = await execFileAsync('pdftotext', [pdfPath!, '-'], {
      encoding: 'utf8',
    })
    expect(stdout).toContain('120Ω')
    expect(stdout).toContain('→')
    expect(stdout).toContain('≥')
    expect(stdout).toContain('中文')
    expect(stdout).not.toContain('\ufffd')

    await page.locator('.tab-btn', { hasText: '导入导出' }).click()
    const xlsxDownloadPromise = page.waitForEvent('download')
    await page.getByRole('button', { name: '导出 XLSX' }).click()
    const xlsxDownload = await xlsxDownloadPromise
    expect(xlsxDownload.suggestedFilename()).toMatch(/\.xlsx$/)
    const xlsxPath = await xlsxDownload.path()
    expect(xlsxPath).toBeTruthy()
    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.load(await readFile(xlsxPath!))
    expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual([
      '文档信息',
      'BOM',
      '接线表',
      '端子排',
    ])
    expect(workbook.getWorksheet('BOM')?.rowCount).toBeGreaterThan(1)
    expect(workbook.getWorksheet('接线表')?.rowCount).toBeGreaterThan(1)
    expect(workbook.getWorksheet('端子排')?.rowCount).toBeGreaterThan(1)
  })

  test('blank canvas export shows empty hint in statusbar without errors', async ({ page }) => {
    await page.locator('.tb-btn[title="新建空白画布"]').click()
    await page.getByRole('button', { name: '创建图纸' }).click()
    await expect(page.locator('.empty-sheet-hint')).toBeVisible()

    await page.getByTestId('export-menu-btn').click()
    await page.locator('[role="menuitem"][title="导出 SVG"]').click()
    await expect(page.locator('.statusbar')).toContainText('当前画布为空')

    await page.getByTestId('export-menu-btn').click()
    await page.locator('[role="menuitem"][title="导出 PNG"]').click()
    await expect(page.locator('.statusbar')).toContainText('当前画布为空')

    await page.getByTestId('export-menu-btn').click()
    await page.locator('[role="menuitem"][title="导出 PDF"]').click()
    await expect(page.locator('.statusbar')).toContainText('当前画布为空')
  })

  test('English export controls and status messages are localized', async ({ page }) => {
    await page.goto('/')
    await page.getByRole('button', { name: 'Switch to English' }).click()
    await page.locator('.tab-btn', { hasText: 'Import / Export' }).click()
    const exportButton = page.getByRole('button', { name: 'Export XLSX' })
    await expect(exportButton).toBeVisible()
    const downloadPromise = page.waitForEvent('download')
    await exportButton.click()
    const download = await downloadPromise
    expect(download.suggestedFilename()).toMatch(/\.xlsx$/)
    await expect(page.locator('.statusbar')).toContainText('Exported')

    await page.getByTestId('export-menu-btn').click()
    const pdfButton = page.locator('[role="menuitem"][title="Export PDF"]')
    await expect(pdfButton).toBeVisible()
    await expect(page.locator('[role="menuitem"][title="Export page PDF"]')).toBeVisible()
    const pdfDownloadPromise = page.waitForEvent('download')
    await pdfButton.click()
    const pdfDownload = await pdfDownloadPromise
    expect(pdfDownload.suggestedFilename()).toMatch(/\.pdf$/)
    await expect(page.locator('.statusbar')).toContainText('Exported')
  })

  test('topbar fits without horizontal overflow or wrapping across desktop viewports', async ({
    page,
  }) => {
    for (const viewport of [
      { width: 1440, height: 900 },
      { width: 1280, height: 720 },
      { width: 1024, height: 700 },
    ]) {
      await page.setViewportSize(viewport)
      const metrics = await page.evaluate(() => {
        const topbar = document.querySelector('.topbar') as HTMLElement
        const rect = topbar.getBoundingClientRect()
        const items = Array.from(topbar.querySelectorAll('button, input, select'))
        const overflowing = items.filter(
          (el) => el.getBoundingClientRect().right > rect.right + 1,
        ).length
        const wrapped = items.filter((el) => el.getBoundingClientRect().height > 34).length
        return {
          scrollWidth: topbar.scrollWidth,
          clientWidth: topbar.clientWidth,
          overflowing,
          wrapped,
        }
      })
      expect(
        metrics.scrollWidth,
        `viewport ${viewport.width}x${viewport.height}`,
      ).toBeLessThanOrEqual(metrics.clientWidth + 1)
      expect(metrics.overflowing, `overflowing items at ${viewport.width}`).toBe(0)
      expect(metrics.wrapped, `wrapped items at ${viewport.width}`).toBe(0)
    }
  })
})
