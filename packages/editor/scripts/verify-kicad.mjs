// Headless Chrome verification for Sprint 9: domain templates, 94-symbol library,
// KiCad schematic import (.kicad_sch) and KiCad netlist export (.net).
// Requires a preview server at BASE_URL (default http://127.0.0.1:4173).
import { chromium } from '@playwright/test'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

const base = process.env.BASE_URL ?? 'http://127.0.0.1:4173'
const outDir = path.resolve('test-results/kicad-ui')
await mkdir(outDir, { recursive: true })
const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`)
}

// A tiny, self-contained KiCad 6+ schematic: R1 -> label SERIES -> C1 -> GND.
const KICAD_SCH = `(kicad_sch (version 20250114) (generator elecanvs_verify)
  (lib_symbols
    (symbol "Device:R"
      (rectangle (start -2 -1) (end 2 1))
      (pin passive line (at 0 0 0) (length 2) (name "~") (number "1"))
      (pin passive line (at 5 0 180) (length 2) (name "~") (number "2"))
    )
    (symbol "Device:C"
      (polyline (pts (xy -1 -2) (xy 1 -2) (xy 1 2) (xy -1 2)))
      (pin passive line (at 0 2 90) (length 2) (name "~") (number "1"))
      (pin passive line (at 0 -2 270) (length 2) (name "~") (number "2"))
    )
    (symbol "power:GND" (power)
      (polyline (pts (xy 0 0) (xy -1 1) (xy 1 1)))
      (pin power_in line (at 0 0 270) (length 0) (name "GND") (number "1"))
    )
  )
  (symbol (lib_id "Device:R") (at 10 10 0) (unit 1) (property "Reference" "R1") (property "Value" "10k"))
  (symbol (lib_id "Device:C") (at 30 12 0) (unit 1) (property "Reference" "C1") (property "Value" "100n"))
  (symbol (lib_id "power:GND") (at 40 20 0) (unit 1) (property "Reference" "#PWR01") (property "Value" "GND"))
  (wire (pts (xy 15 10) (xy 25 10) (xy 30 10)))
  (wire (pts (xy 30 14) (xy 40 20)))
  (label "SERIES" (at 25 10 0))
)`
const fixture = path.join(os.tmpdir(), 'elecanvs-verify-kicad.kicad_sch')
await writeFile(fixture, KICAD_SCH, 'utf8')

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  acceptDownloads: true,
})
const page = await context.newPage()
const errors = []
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message))
page.on('console', (m) => {
  if (m.type() === 'error' && !m.text().includes('favicon')) errors.push('console: ' + m.text())
})

await page.goto(base)
await page.locator('.canvas-host .x6-node').first().waitFor()

// --- 1. 104 built-in symbols (78 existing + 26 expansion) ---
const symbolCount = await page.locator('.symbol-card').count()
check('符号库展示 104 个内置符号（78 + 26）', symbolCount === 104, `count=${symbolCount}`)
for (const id of ['power_transformer', 'safety_relay', 'opamp', 'teach_pendant']) {
  check(`新符号 ${id} 出现在符号库`, (await page.locator(`[data-symbol-id="${id}"]`).count()) >= 1)
}
const searchInput = page.locator('.sidebar-search')
await searchInput.fill('安全继电器')
await page.waitForTimeout(400)
const searchCards = await page.locator('.symbol-card').allInnerTexts()
check(
  '中文搜索“安全继电器”命中新符号',
  searchCards.length === 1 && searchCards[0].includes('安全继电器'),
  searchCards.join(' | ').replace(/\s+/g, ' ').slice(0, 80),
)
await searchInput.fill('')
await page.waitForTimeout(200)

// --- 2. new-canvas dialog lists 11 templates, 7 domain templates present ---
await page.locator('.btn-open-templates').click()
await page.locator('[data-template-key]').first().waitFor()
const templateKeys = await page
  .locator('[data-template-key]')
  .evaluateAll((els) => els.map((el) => el.getAttribute('data-template-key')))
check(
  '新建图纸对话框列出 11 个模板（4 既有 + 7 领域）',
  templateKeys.length === 11 &&
    [
      '10kv-feeder',
      'vfd-cabinet',
      'robot-cell',
      'protection-device',
      'inverter-drive',
      'servo-drive',
      'connector-harness',
    ].every((k) => templateKeys.includes(k)),
  templateKeys.join(','),
)
await page.screenshot({ path: path.join(outDir, '01-templates-dialog.png') })

// --- 3. create a drawing from the 10kV feeder template ---
const nameInput = page.getByRole('dialog').locator('input[type="text"], input:not([type])').first()
await nameInput.fill('10kV 馈线核验')
await page.locator('[data-template-key="10kv-feeder"]').click()
await page
  .getByRole('dialog')
  .getByRole('button', { name: /创建图纸|Create drawing/ })
  .click()
await page
  .locator('[data-template-key]')
  .first()
  .waitFor({ state: 'detached' })
  .catch(() => {})
await page.waitForTimeout(700)
const statusAfterTemplate = (await page.locator('.statusbar').innerText()).replace(/\s+/g, ' ')
check(
  '从 10kV 馈线模板创建：状态栏显示 17 设备 / 18 导线',
  /设备\s*17/.test(statusAfterTemplate) && /导线\s*18/.test(statusAfterTemplate),
  statusAfterTemplate.slice(0, 140),
)
const sheetTabs = await page
  .locator('.sheet-tab, [role="tab"]')
  .allInnerTexts()
  .catch(() => [])
check(
  '10kV 模板生成 2 页图纸',
  sheetTabs.filter((t) => /S1|S2/.test(t)).length >= 2,
  JSON.stringify(sheetTabs).slice(0, 120),
)
await page.screenshot({ path: path.join(outDir, '02-10kv-feeder-template.png') })

// --- 4. export KiCad netlist from the 导入导出 panel ---
await page.locator('.tab-btn', { hasText: '导入' }).click()
await page.waitForTimeout(300)
// The format button row is `.io-format-row` in the redesigned shell and the first
// `.btn-row` in the classic shell; support both so the check works on either build.
const formatRow =
  (await page.locator('.io-format-row').count()) > 0
    ? page.locator('.io-format-row')
    : page.locator('.btn-row').first()
const formatLabels = await formatRow.locator('.btn').allInnerTexts()
check(
  '导入导出面板出现 KiCad 网表格式按钮',
  formatLabels.some((t) => /KiCad/.test(t)),
  formatLabels.join(' | ').slice(0, 160),
)
await formatRow.locator('.btn', { hasText: 'KiCad' }).click()
await page.waitForTimeout(300)
const netPreview = await page.locator('.io-code-preview, .code-preview').first().innerText()
check(
  'KiCad 网表预览为 version E S-expression',
  netPreview.includes('(export (version "E")') &&
    netPreview.includes('(components') &&
    netPreview.includes('(nets'),
  netPreview.split('\n').slice(0, 3).join(' / ').slice(0, 120),
)
const [download] = await Promise.all([
  page.waitForEvent('download', { timeout: 15000 }),
  page.locator('.btn.primary', { hasText: /下载当前文件|Download current file/ }).click(),
])
const dlName = download.suggestedFilename()
const dlPath = await download.path()
const dlText = await readFile(dlPath, 'utf8')
check('下载 KiCad 网表文件扩展名为 .net', dlName.endsWith('.net'), dlName)
check(
  '下载内容与预览一致且包含元件/网络节点',
  dlText === netPreview && dlText.includes('(node (ref ') && dlText.includes('(net (code "1")'),
  `bytes=${dlText.length}`,
)
await page.screenshot({ path: path.join(outDir, '03-kicad-netlist.png') })

// --- 5. import the .kicad_sch fixture through the real file input ---
const fileInput = page.locator('input[type="file"][accept*=".kicad_sch"]').first()
check('导入 input 接受 .kicad_sch', (await fileInput.count()) === 1)
await fileInput.setInputFiles(fixture)
await page.waitForFunction(
  () => /已导入 KiCad 原理图/.test(document.querySelector('.statusbar')?.textContent ?? ''),
  null,
  { timeout: 15000 },
)
const statusAfterImport = (await page.locator('.statusbar').innerText()).replace(/\s+/g, ' ')
check(
  '导入 KiCad 原理图：状态栏报告 3 个符号（含 GND 电源）/ 2 段导线 / 1 个网络',
  /已导入 KiCad 原理图/.test(statusAfterImport) &&
    /3 个符号/.test(statusAfterImport) &&
    /2 根导线/.test(statusAfterImport) &&
    /1 个网络/.test(statusAfterImport),
  statusAfterImport.slice(0, 150),
)
check(
  '导入后画布统计为 2 设备 / 1 导线',
  /设备\s*2/.test(statusAfterImport) && /导线\s*1/.test(statusAfterImport),
  statusAfterImport.slice(0, 150),
)
await page.waitForTimeout(500)
const importedNodes = await page.locator('.canvas-host .x6-node').count()
check('导入后画布渲染 R1/C1 节点（>=2）', importedNodes >= 2, `nodes=${importedNodes}`)
await page.screenshot({ path: path.join(outDir, '04-kicad-import.png') })

// --- 6. English labels for the new UI ---
await page.locator('.lang-btn').click()
await page.waitForTimeout(300)
const enLabels = await formatRow.locator('.btn').allInnerTexts()
check(
  '英文界面：KiCad netlist (.net) 已本地化',
  enLabels.some((t) => t.trim() === 'KiCad netlist (.net)'),
  enLabels.join(' | ').slice(0, 180),
)
const enHint = await page.locator('.io-import-hint').innerText()
check(
  '英文界面：导入提示包含 .kicad_sch',
  enHint.includes('.kicad_sch') && /Import/.test(enHint),
  enHint,
)
const enButton = await page
  .locator('label:has(input[type="file"][accept*=".kicad_sch"])')
  .first()
  .innerText()
check(
  '英文界面：导入按钮含 KiCad 文案',
  /KiCad/.test(enButton),
  enButton.replace(/\s+/g, ' ').slice(0, 80),
)

// --- 7. create the other two domain templates and check their stats ---
await page.locator('.lang-btn').click() // back to Chinese for the template titles
await page.waitForTimeout(200)
for (const [key, title, devices, wires] of [
  ['vfd-cabinet', '变频柜核验', 19, 23],
  ['robot-cell', '机器人工作站核验', 18, 38],
]) {
  await page.locator('.btn-open-templates').click()
  await page.locator('[data-template-key]').first().waitFor()
  await page
    .getByRole('dialog')
    .locator('input[type="text"], input:not([type])')
    .first()
    .fill(title)
  await page.locator(`[data-template-key="${key}"]`).click()
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /创建图纸|Create drawing/ })
    .click()
  await page
    .locator('[data-template-key]')
    .first()
    .waitFor({ state: 'detached' })
    .catch(() => {})
  await page.waitForTimeout(700)
  const status = (await page.locator('.statusbar').innerText()).replace(/\s+/g, ' ')
  check(
    `${key} 模板创建：${devices} 设备 / ${wires} 导线`,
    new RegExp(`设备\\s*${devices}`).test(status) && new RegExp(`导线\\s*${wires}`).test(status),
    status.slice(0, 140),
  )
  await page.screenshot({ path: path.join(outDir, `05-${key}-template.png`) })
}

check(
  '全程无页面错误 / console error',
  errors.length === 0,
  errors.slice(0, 3).join(' || ').slice(0, 300),
)

await writeFile(path.join(outDir, 'results.json'), JSON.stringify({ results, errors }, null, 2))
const failed = results.filter((r) => !r.ok)
console.log(
  `\n${results.length - failed.length}/${results.length} checks passed; ${failed.length} failed`,
)
await browser.close()
process.exit(failed.length ? 1 : 0)
