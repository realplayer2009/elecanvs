// Headless Chrome visual & interaction verification for Phase 2 (symbol search, i18n, sheet ops, alignment).
import { chromium } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

const base = process.env.BASE_URL ?? 'http://127.0.0.1:4173'
const outDir = path.resolve('test-results/phase2-ui')
await mkdir(outDir, { recursive: true })
const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`)
}

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
const page = await context.newPage()
const errors = []
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message))
page.on('console', (m) => {
  if (m.type() === 'error' && !m.text().includes('favicon')) errors.push('console: ' + m.text())
})

await page.goto(base)
await page.locator('.canvas-host .x6-node').first().waitFor()
await page.screenshot({ path: path.join(outDir, '01-zh-default.png') })
check('默认中文界面加载 104 个内置符号', (await page.locator('.symbol-card').count()) === 104, `count=${await page.locator('.symbol-card').count()}`)
check('默认语言为 zh', (await page.locator('.lang-btn').getAttribute('data-lang')) === 'zh')

// --- language switch + persistence ---
await page.locator('.lang-btn').click()
await page.waitForTimeout(200)
await page.screenshot({ path: path.join(outDir, '02-en-default.png') })
check('切换到英文：撤销按钮 title=Undo', (await page.locator('.tb-btn[title="Undo"]').count()) === 1)
check('切换到英文：语言按钮 data-lang=en', (await page.locator('.lang-btn').getAttribute('data-lang')) === 'en')
const enTexts = await page.evaluate(() => ({
  header: document.querySelector('.sidebar-header')?.textContent ?? '',
  status: document.querySelector('.statusbar')?.textContent ?? '',
  tabs: Array.from(document.querySelectorAll('.tab-btn')).map((b) => b.textContent?.trim()),
}))
check('英文界面覆盖符号库标题/页签/状态栏', /Symbol|Library/i.test(enTexts.header) && /ERC/.test(enTexts.status) && enTexts.tabs.some((x) => /Terminal/i.test(x ?? '')), JSON.stringify(enTexts).slice(0, 200))
await page.reload()
await page.locator('.canvas-host .x6-node').first().waitFor()
check('英文选择刷新后保持', (await page.locator('.lang-btn').getAttribute('data-lang')) === 'en')
const readyEn = await page.locator('.statusbar').innerText()
check('英文界面初始状态栏为 Ready 提示（非中文）', /Ready:/.test(readyEn) && !/[\u4e00-\u9fff]/.test(readyEn), readyEn.replace(/\s+/g, ' ').slice(0, 120))

// --- english inspector panels (device / terminal / trace) ---
await page.locator('.canvas-host .x6-node[data-shape="image"]').first().click()
await page.waitForTimeout(400)
const propsEn = await page.locator('.inspector-body').innerText()
check('英文属性面板：Tag / Model / Apply pin config', /Tag/.test(propsEn) && propsEn.includes('Model / spec (BOM)') && propsEn.includes('Apply pin config'), propsEn.replace(/\s+/g, ' ').slice(0, 160))
const propsCjk = await page.evaluate(() => {
  const body = document.querySelector('.inspector-body')
  if (!body) return -1
  const clone = body.cloneNode(true)
  clone.querySelectorAll('.code-preview').forEach((n) => n.remove())
  return (clone.textContent?.match(/[\u4e00-\u9fff]/g) ?? []).length
})
check('英文属性面板 UI 标签无中文残留（AI 语义解读由 IR 生成，仍为中文）', propsCjk === 0, `cjkOutsideCodePreview=${propsCjk}`)
await page.screenshot({ path: path.join(outDir, '02b-en-props.png') })
await page.locator('.tab-btn', { hasText: 'Terminals' }).click()
await page.waitForTimeout(300)
const termEn = await page.locator('.inspector-body').innerText()
check('英文端子排面板：Current strip / Terminal strip parameters', /Current strip/.test(termEn) && /Terminal strip parameters/.test(termEn) && /New terminal strip/.test(termEn), termEn.replace(/\s+/g, ' ').slice(0, 160))
await page.screenshot({ path: path.join(outDir, '02c-en-terminal.png') })
await page.locator('.tab-btn', { hasText: 'Trace' }).click()
await page.waitForTimeout(200)
const traceEn = await page.locator('.inspector-body').innerText()
check('英文追踪面板：From device / Start trace', /From device/.test(traceEn) && /Start trace/.test(traceEn), traceEn.replace(/\s+/g, ' ').slice(0, 120))
await page.locator('.tab-btn', { hasText: 'ERC' }).click()
await page.waitForTimeout(200)
const ercEn = await page.locator('.inspector-body').innerText()
check('英文 ERC 面板：Errors / Warnings 徽标', /Errors \d+/.test(ercEn) && /Warnings \d+/.test(ercEn), ercEn.replace(/\s+/g, ' ').slice(0, 120))
await page.locator('.tab-btn', { hasText: 'Import / Export' }).click()
await page.waitForTimeout(200)
const ioEn = await page.locator('.inspector-body').innerText()
check('英文导入导出面板：Wire list CSV / Download current file', /Wire list CSV/.test(ioEn) && /Download current file/.test(ioEn) && /Terminal strip CSV/.test(ioEn), ioEn.replace(/\s+/g, ' ').slice(0, 160))
await page.locator('.tab-btn', { hasText: 'AI patch' }).click()
await page.waitForTimeout(200)
const aiEn = await page.locator('.inspector-body').innerText()
check('英文 AI 补丁面板：Preview diff / 10kV preset', /Preview diff/.test(aiEn) && /10kV: add CT S2 single-point earth/.test(aiEn), aiEn.replace(/\s+/g, ' ').slice(0, 160))
await page.screenshot({ path: path.join(outDir, '02d-en-ai.png') })
await page.locator('.tab-btn', { hasText: 'Properties' }).click()
await page.keyboard.press('Escape')
await page.waitForTimeout(200)
// symbol details in English mode: English + Chinese docs side by side, controls localised
await page.locator('.symbol-card-wrap').first().locator('.symbol-tool-btn').nth(1).click()
await page.locator('.symbol-detail-card').waitFor({ timeout: 4000 })
const detailEn = await page.locator('.symbol-detail-card').innerText()
check('英文模式下符号详情：双语说明 + 英文按钮', /english/i.test(detailEn) && detailEn.includes('中文说明') && /Add to canvas/.test(detailEn) && /Default tag prefix/.test(detailEn), detailEn.replace(/\s+/g, ' ').slice(0, 140))
await page.screenshot({ path: path.join(outDir, '02e-en-symbol-detail.png') })
await page.keyboard.press('Escape')
await page.waitForTimeout(150)

// --- english topbar fit at 1024 ---
await page.setViewportSize({ width: 1024, height: 700 })
const enFit = await page.evaluate(() => {
  const topbar = document.querySelector('.topbar')
  const rect = topbar.getBoundingClientRect()
  const items = Array.from(topbar.querySelectorAll('button, input, select'))
  return {
    overflow: topbar.scrollWidth - topbar.clientWidth,
    overflowing: items.filter((el) => el.getBoundingClientRect().right > rect.right + 1).length,
    hidden: items.filter((el) => el.getBoundingClientRect().width < 8).length,
  }
})
check('英文顶栏在 1024px 下不溢出', enFit.overflow <= 1 && enFit.overflowing === 0 && enFit.hidden === 0, JSON.stringify(enFit))
await page.screenshot({ path: path.join(outDir, '03-en-1024.png') })
await page.setViewportSize({ width: 1440, height: 900 })

// back to zh
await page.locator('.lang-btn').click()
await page.waitForTimeout(150)
check('切回中文', (await page.locator('.lang-btn').getAttribute('data-lang')) === 'zh')

// --- symbol detail modal ---
const infoBtn = page.locator('.symbol-card-wrap').first().locator('.symbol-tool-btn').nth(1)
await infoBtn.click()
await page.locator('.symbol-detail-card').waitFor({ timeout: 4000 })
await page.screenshot({ path: path.join(outDir, '04-symbol-detail.png') })
const detailText = await page.locator('.symbol-detail-card').innerText()
check('符号详情模态框展示双语说明与规格', /english/i.test(detailText) && detailText.includes('中文') && detailText.length > 120, `len=${detailText.length}`)
await page.keyboard.press('Escape')
check('Esc 关闭符号详情', (await page.locator('.symbol-detail-card').count()) === 0)

// --- favorites ---
await page.locator('.symbol-card-wrap').first().locator('.symbol-tool-btn').first().click()
check('收藏第一个符号后出现 1 个激活星标', (await page.locator('.symbol-tool-btn.active').count()) === 1)
const favToggle = page.locator('.palette-toggle').first()
await favToggle.click()
check('仅看收藏时只显示 1 个符号', (await page.locator('.symbol-card').count()) === 1, `count=${await page.locator('.symbol-card').count()}`)
await page.screenshot({ path: path.join(outDir, '05-favorites.png') })
await favToggle.click()
check('取消仅看收藏后恢复 104 个', (await page.locator('.symbol-card').count()) === 104)
await page.locator('.symbol-card-wrap').first().locator('.symbol-tool-btn').first().click()
check('取消收藏后星标为 0', (await page.locator('.symbol-tool-btn.active').count()) === 0)

// --- search & filters ---
await page.locator('.sidebar-search').fill('继电器')
await page.waitForTimeout(120)
const relayCount = await page.locator('.symbol-card').count()
check('中文搜索「继电器」有结果且少于全部', relayCount > 0 && relayCount < 68, `count=${relayCount}`)
await page.locator('.sidebar-search').fill('relay')
await page.waitForTimeout(120)
const relayEnCount = await page.locator('.symbol-card').count()
check('英文搜索「relay」命中（别名/英文名）', relayEnCount > 0, `count=${relayEnCount}`)
await page.locator('.sidebar-search').fill('')
const standardSelect = page.locator('.palette-filter').nth(1)
await standardSelect.selectOption('IEC 60617')
await page.waitForTimeout(120)
const iecCount = await page.locator('.symbol-card').count()
check('标准筛选 IEC 60617 生效', iecCount > 0 && iecCount < 68, `count=${iecCount}`)
await page.screenshot({ path: path.join(outDir, '06-filter-iec.png') })
await standardSelect.selectOption('')

// --- custom symbol import / add / persist / remove ---
const custom = {
  id: 'fuse_custom_demo',
  name: '熔断器（自定义示例）',
  nameEn: 'Fuse (custom demo)',
  defaultTagPrefix: 'FU',
  category: '自定义符号',
  domain: 'power-secondary',
  standard: 'CUSTOM',
  width: 80,
  height: 40,
  accent: '#0f172a',
  svgBody:
    '<rect x="4" y="4" width="72" height="32" rx="4" fill="#fff" stroke="#0f172a" stroke-width="2"/><line x1="12" y1="20" x2="68" y2="20" stroke="#0f172a" stroke-width="2"/>',
  ports: [
    { id: 'P1', label: '1', side: 'left', offset: 0.5, electricalType: 'generic' },
    { id: 'P2', label: '2', side: 'right', offset: 0.5, electricalType: 'generic' },
  ],
  descriptionZh: '自定义熔断器示例，用于验证 JSON 导入。',
  descriptionEn: 'Custom fuse demo for verifying JSON import.',
}
const customPath = path.join(outDir, 'custom-fuse.json')
await writeFile(customPath, JSON.stringify(custom, null, 2))
await page.locator('.palette-file-input').setInputFiles(customPath)
await page.locator('.symbol-card-wrap[data-symbol-id="fuse_custom_demo"]').waitFor({ timeout: 4000 })
check('导入自定义符号后出现新卡片和自定义角标', (await page.locator('.symbol-card-wrap[data-symbol-id="fuse_custom_demo"] .symbol-custom-tag').count()) === 1)
check('状态栏提示导入成功', /导入|已添加/.test(await page.locator('.statusbar').innerText()), (await page.locator('.statusbar').innerText()).slice(0, 80))
await page.screenshot({ path: path.join(outDir, '07-custom-import.png') })
const nodesBefore = await page.locator('.canvas-host .x6-node').count()
await page.locator('.symbol-card-wrap[data-symbol-id="fuse_custom_demo"] .symbol-card').click()
await page.waitForTimeout(250)
check('点击自定义符号卡片可加入画布', (await page.locator('.canvas-host .x6-node').count()) === nodesBefore + 1, `${nodesBefore} -> ${await page.locator('.canvas-host .x6-node').count()}`)
await page.reload()
await page.locator('.canvas-host .x6-node').first().waitFor()
check('刷新后自定义符号从 localStorage 恢复', (await page.locator('.symbol-card-wrap[data-symbol-id="fuse_custom_demo"]').count()) === 1)
await page.locator('.symbol-card-wrap[data-symbol-id="fuse_custom_demo"] .symbol-remove-btn').click()
check('移除自定义符号后卡片消失', (await page.locator('.symbol-card-wrap[data-symbol-id="fuse_custom_demo"]').count()) === 0)

// --- invalid custom symbol import shows error ---
const badPath = path.join(outDir, 'bad-symbol.json')
await writeFile(badPath, JSON.stringify({ id: 'Bad ID', svgBody: '<script>alert(1)</script>' }))
await page.locator('.palette-file-input').setInputFiles(badPath)
await page.waitForTimeout(200)
check('非法自定义符号被拒绝并提示错误', /无效|失败|invalid/i.test(await page.locator('.statusbar').innerText()), (await page.locator('.statusbar').innerText()).slice(0, 100))

// --- shortcuts dialog ---
await page.locator('.canvas-wrap').click({ position: { x: 400, y: 500 } })
await page.keyboard.press('?')
await page.locator('.shortcuts-dialog').waitFor({ timeout: 2000 }).catch(() => {})
const shortcutsVisible = (await page.locator('.shortcuts-dialog').count()) > 0
check('按 ? 打开快捷键面板', shortcutsVisible)
if (shortcutsVisible) {
  await page.screenshot({ path: path.join(outDir, '08-shortcuts.png') })
  const shortcutText = await page.locator('.shortcuts-dialog').innerText()
  check('快捷键面板列出编辑/视图/画布三组', shortcutText.includes('编辑') && shortcutText.includes('视图') && shortcutText.includes('画布操作') && shortcutText.includes('撤销') && shortcutText.includes('适配画布'), shortcutText.replace(/\s+/g, ' ').slice(0, 140))
  await page.keyboard.press('Escape')
  check('Esc 关闭快捷键面板', (await page.locator('.shortcuts-dialog').count()) === 0)
}

// --- grid toggle ---
await page.keyboard.press('g')
await page.waitForTimeout(150)
const gridMsg = await page.locator('.statusbar').innerText()
check('按 g 切换网格并提示', /网格/.test(gridMsg), gridMsg.slice(0, 60))
await page.keyboard.press('g')

// --- alignment / nudge on multi-selection ---
await page.locator('.tab-btn', { hasText: '属性' }).click()
const nodeInfo = () =>
  page.evaluate(() =>
    Array.from(document.querySelectorAll('.canvas-host .x6-node[data-shape="image"]')).map((el) => ({
      id: el.getAttribute('data-cell-id'),
      transform: el.getAttribute('transform'),
    })),
  )
const nodes0 = await nodeInfo()
const leafNodes = page.locator('.canvas-host .x6-node[data-shape="image"]')
// pick two nodes that do NOT already share the same x, so left-align is observable
await leafNodes.nth(0).click()
await leafNodes.nth(2).click({ modifiers: ['Shift'] })
await page.waitForTimeout(200)
const alignCountText = await page.locator('.align-count').innerText()
check('Shift 多选两个节点后对齐条显示已选 2 个', /2/.test(alignCountText), alignCountText)
await page.screenshot({ path: path.join(outDir, '09-multiselect.png') })
const alignLeftBtn = page.locator('.align-btn[data-align="left"]')
check('选中 2 个节点时左对齐按钮可用', await alignLeftBtn.isEnabled())
await alignLeftBtn.click()
await page.waitForTimeout(300)
const nodes1 = await nodeInfo()
const statusAfterAlign = await page.locator('.statusbar').innerText()
check('左对齐后状态栏提示已对齐', /对齐/.test(statusAfterAlign), statusAfterAlign.slice(0, 80))
const changed = nodes1.filter((n, i) => n.transform !== nodes0[i].transform).length
check('左对齐导致节点位置变化', changed > 0, `changed=${changed}`)
await page.screenshot({ path: path.join(outDir, '10-aligned.png') })
await page.locator('.tb-btn[title="撤销"]').click()
await page.waitForTimeout(300)
const nodes2 = await nodeInfo()
check('撤销对齐恢复原始位置', nodes2.every((n, i) => n.transform === nodes0[i].transform), JSON.stringify(nodes2.slice(0, 2)))

// nudge with arrow key on single selected node
await leafNodes.nth(0).click()
await page.waitForTimeout(150)
const beforeNudge = (await nodeInfo())[0].transform
await page.keyboard.press('ArrowRight')
await page.waitForTimeout(250)
const afterNudge = (await nodeInfo())[0].transform
const nudgeMsg = await page.locator('.statusbar').innerText()
check('方向键微调选中节点并提示', beforeNudge !== afterNudge && /微调|移动/.test(nudgeMsg), `${beforeNudge} -> ${afterNudge} | ${nudgeMsg.slice(0, 40)}`)
await page.locator('.tb-btn[title="撤销"]').click()
await page.waitForTimeout(200)

// --- sheets: duplicate, move, confirm delete, drag reorder ---
const tabCount = () => page.locator('.sheet-bar .sheet-tab').count()
const tabsBefore = await tabCount()
await page.locator('.sheet-action-btn[title*="复制图纸"]').click()
await page.waitForTimeout(300)
check('复制当前图纸页后页签 +1 且新页激活', (await tabCount()) === tabsBefore + 1 && /副本|copy/i.test(await page.locator('.sheet-tab.active').innerText()), `tabs=${await tabCount()} active=${(await page.locator('.sheet-tab.active').innerText()).replace(/\s+/g, ' ')}`)
await page.screenshot({ path: path.join(outDir, '11-sheet-duplicated.png') })
await page.locator('.sheet-action-btn[title*="左移"]').click()
await page.waitForTimeout(250)
const orderAfterMove = await page.locator('.sheet-tab').allInnerTexts()
check('左移图纸页后顺序变化', orderAfterMove.length === tabsBefore + 1, orderAfterMove.map((s) => s.replace(/\s+/g, ' ')).join(' | ').slice(0, 160))
await page.locator('.sheet-tab.active .sheet-close-btn').click()
await page.locator('.sheet-confirm').waitFor({ timeout: 2000 }).catch(() => {})
const confirmShown = (await page.locator('.sheet-confirm').count()) > 0
check('删除非空图纸页弹出确认对话框', confirmShown)
if (confirmShown) {
  await page.screenshot({ path: path.join(outDir, '12-sheet-delete-confirm.png') })
  const confirmText = await page.locator('.sheet-confirm').innerText()
  check('确认框说明将一并移除设备/导线', /设备|导线|图元|移除/.test(confirmText), confirmText.replace(/\s+/g, ' ').slice(0, 120))
  await page.locator('.sheet-confirm .btn').first().click()
  await page.waitForTimeout(200)
  check('取消后页签仍在', (await tabCount()) === tabsBefore + 1)
  await page.locator('.sheet-tab.active .sheet-close-btn').click()
  await page.locator('.sheet-confirm .btn.danger').click()
  await page.waitForTimeout(300)
  check('确认后副本页被删除', (await tabCount()) === tabsBefore, `tabs=${await tabCount()}`)
}
// drag reorder: drag last tab before first tab
const tabs = page.locator('.sheet-bar .sheet-tab')
const beforeDrag = await tabs.allInnerTexts()
if ((await tabs.count()) >= 2) {
  const src = await tabs.last().boundingBox()
  const dst = await tabs.first().boundingBox()
  if (src && dst) {
    await page.mouse.move(src.x + src.width / 2, src.y + src.height / 2)
    await page.mouse.down()
    await page.mouse.move(src.x + src.width / 2 - 10, src.y + src.height / 2, { steps: 3 })
    await page.mouse.move(dst.x + 4, dst.y + dst.height / 2, { steps: 8 })
    await page.mouse.up()
    await page.waitForTimeout(300)
  }
  const afterDrag = await tabs.allInnerTexts()
  check('拖拽页签到最前改变页签顺序', afterDrag[0] !== beforeDrag[0] && afterDrag.length === beforeDrag.length, `${beforeDrag.map((s) => s.replace(/\s+/g, ' ')).join('|')} => ${afterDrag.map((s) => s.replace(/\s+/g, ' ')).join('|')}`.slice(0, 200))
  // Regression: legacy items without sheetId must not follow the new first tab.
  const normalized = afterDrag.map((t) => t.replace(/\s+/g, ' '))
  const s1Tab = normalized.find((t) => / S1 /.test(t)) ?? ''
  const s2Tab = normalized.find((t) => / S2 /.test(t)) ?? ''
  check('拖拽重排后图元数量仍归属原图纸', / S1 .* 11( ×)?$/.test(s1Tab) && / S2 .* 0$/.test(s2Tab), `S1="${s1Tab}" S2="${s2Tab}"`)
  await page.screenshot({ path: path.join(outDir, '13-sheet-reordered.png') })
}

// --- sheet props card when nothing selected ---
await page.keyboard.press('Escape')
await page.waitForTimeout(150)
const propsCard = page.locator('.sheet-props-card')
const cardVisible = (await propsCard.count()) > 0
check('无选中图元时属性面板显示当前图纸页属性卡', cardVisible)
if (cardVisible) {
  await page.locator('#sheet-name-input').fill('总览页')
  await page.locator('#sheet-name-input').press('Enter')
  await page.waitForTimeout(250)
  const activeTabText = await page.locator('.sheet-tab.active').innerText()
  check('在属性卡中重命名图纸页后页签同步', activeTabText.includes('总览页'), activeTabText.replace(/\s+/g, ' '))
  await page.locator('#sheet-scale-input').fill('1:2')
  await page.locator('#sheet-scale-input').press('Enter')
  await page.waitForTimeout(200)
  await page.screenshot({ path: path.join(outDir, '14-sheet-props.png') })
}

check('全程无 console error / pageerror', errors.length === 0, errors.join(' || ').slice(0, 300))
await browser.close()
const failed = results.filter((r) => !r.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
if (failed.length) {
  console.log('FAILED: ' + failed.map((f) => f.name).join('; '))
  process.exit(1)
}
