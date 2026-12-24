import { expect, test, type Page } from '@playwright/test'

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

test.describe('elecanvs editor E2E', () => {
  let collectors: ErrorCollectors

  test.beforeEach(async ({ page }) => {
    collectors = attachCollectors(page)
    await openApp(page)
  })

  test.afterEach(() => {
    if (!collectors) return
    expect(collectors.consoleErrors, `console errors: ${collectors.consoleErrors.join('\n')}`).toEqual([])
    expect(collectors.pageErrors, `page errors: ${collectors.pageErrors.join('\n')}`).toEqual([])
  })

  test('loads cabinet sample by default with 59 symbols, S1/S2 sheets, and X1 strip', async ({ page }) => {
    await expect(page.locator('.toolbar-select').first()).toHaveValue('cabinet')
    await expect(page.locator('.sidebar-header .badge')).toHaveText('59')
    await expect(page.locator('.symbol-card')).toHaveCount(59)

    const sheetTabs = page.locator('.sheet-bar .sheet-tab')
    await expect(sheetTabs).toHaveCount(2)
    await expect(sheetTabs.nth(0).locator('.sheet-id')).toHaveText('S1')
    await expect(sheetTabs.nth(0)).toHaveClass(/active/)
    await expect(sheetTabs.nth(1).locator('.sheet-id')).toHaveText('S2')

    await page.locator('.tab-btn', { hasText: '端子排' }).click()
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

    await expect.poll(async () => page.locator('.canvas-host .x6-node').count()).toBeGreaterThanOrEqual(8)
    await expect(page.locator('.statusbar')).toContainText('机器人')
    expect(collectors.consoleWarnings, `console warnings: ${collectors.consoleWarnings.join('\n')}`).toEqual([])
  })

  test('multi-sheet navigation via ref1, adding symbol to S2, blocking delete, and returning to S1', async ({ page }) => {
    const ref1 = page.locator('.canvas-host .x6-node[data-cell-id="ref1"]')
    await expect(ref1).toBeVisible()
    await ref1.click()

    await expect(page.locator('.tab-btn.active')).toContainText('属性')
    await page.locator('.inspector').getByRole('button', { name: /跳转到目标图纸/ }).click()

    const s2Tab = page.locator('.sheet-bar .sheet-tab').filter({
      has: page.locator('.sheet-id', { hasText: /^S2$/ }),
    })
    await expect(s2Tab).toHaveClass(/active/)
    await expect(page.locator('.empty-sheet-hint')).toBeVisible()

    const incomingPill = page.locator('.pill.ref-incoming').filter({ hasText: '↪ 来自 S1' })
    await expect(incomingPill).toBeVisible()

    const symbolCard = page.locator('.symbol-card').filter({ hasText: /接触器|断路器|线圈/ }).first()
    await symbolCard.scrollIntoViewIfNeeded()
    await symbolCard.click()

    await expect(s2Tab.locator('.sheet-count')).toHaveText('1')
    await expect(page.locator('.empty-sheet-hint')).toBeHidden()

    await s2Tab.locator('.sheet-close-btn').click()
    await expect(page.locator('.statusbar')).toContainText('无法删除')
    await expect(s2Tab).toBeVisible()

    await incomingPill.locator('button').click()
    const s1Tab = page.locator('.sheet-bar .sheet-tab').filter({
      has: page.locator('.sheet-id', { hasText: /^S1$/ }),
    })
    await expect(s1Tab).toHaveClass(/active/)
  })

  test('terminal strip config blocks shrinking to 1 and expands to 5x(2in2out) X10+2 (20 ports)', async ({ page }) => {
    await switchSample(page, '10kv')
    await page.locator('.tab-btn', { hasText: '端子排' }).click()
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
    await expect(page.locator('.canvas-host .x6-node[data-cell-id="dev_x1"] .x6-port')).toHaveCount(20)
  })

  test('sidebar search shows empty state when no symbols match', async ({ page }) => {
    const query = '不存在的符号xyz123'
    await page.locator('.sidebar-search').fill(query)

    await expect(page.locator('.symbol-card')).toHaveCount(0)
    await expect(page.locator('.palette-empty')).toContainText(`未找到与「${query}」匹配的符号`)
  })
})
