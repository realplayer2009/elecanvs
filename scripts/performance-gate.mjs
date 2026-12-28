// Performance regression gate for elecanvs.
// Usage:
//   node scripts/performance-gate.mjs                 # fresh core benchmark + checked-in X6 baseline
//   node scripts/performance-gate.mjs --core-json /tmp/core.json
//   node scripts/performance-gate.mjs --x6 /tmp/benchmark-x6.json
//   node scripts/performance-gate.mjs --edit /tmp/benchmark-edit.json
//   node scripts/performance-gate.mjs --out docs/performance-gate-report.md
// Exit code 1 when a budget is exceeded or the report is missing/failed.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const TARGETS = [500, 1000, 2000]
// Budgets are deliberately generous: this is a regression gate, not a hardware
// ranking. Values are milliseconds and apply to the 500/1000/2000 fixture set.
const CORE_BUDGETS = { validateMs: 150, summarizeMs: 100, ercMs: 250, elkMs: 1200 }
// Tightened 2026-12-28 after the X6 load optimisations (was 6000/11000/10000):
// current medians are 352 / 513 / 770 ms, so ~3x leaves headroom for slower CI
// runners while still catching a regression towards the old 3–5 s loads.
const X6_BUDGETS = { 500: 1000, 1000: 1600, 2000: 2500 }
// Longest long-task (median across runs, ms) allowed during the first render.
// Chunked rendering (v1.4) brought the medians to 70 / 72 / 0 ms, so these
// budgets keep a small headroom while catching a return to the old 148–332 ms.
const X6_LONG_TASK_BUDGETS = { 500: 80, 1000: 80, 2000: 100 }
// Incremental editing budgets (median wall clock, ms) measured by
// packages/editor/scripts/benchmark-edit.mjs. Roughly 2x the 2026-12-28
// medians after the v1.4 chunked-render / sheet-switch work (was 2x 2026-12-26).
const EDIT_METRICS = [
  ['moveDeviceMs', '移动设备'],
  ['propertyEditMs', '属性编辑'],
  ['undoMs', 'undo'],
  ['redoMs', 'redo'],
  ['previewMs', 'preview'],
  ['cancelPreviewMs', '取消 preview'],
  ['applyPreviewMs', '应用 preview'],
  ['sheetSwitchToEmptyMs', '切到空页'],
  ['sheetSwitchBackMs', '切回'],
]
const EDIT_BUDGETS = {
  500: {
    moveDeviceMs: 80,
    propertyEditMs: 150,
    undoMs: 130,
    redoMs: 150,
    previewMs: 190,
    cancelPreviewMs: 170,
    applyPreviewMs: 140,
    sheetSwitchToEmptyMs: 130,
    sheetSwitchBackMs: 430,
  },
  1000: {
    moveDeviceMs: 120,
    propertyEditMs: 300,
    undoMs: 160,
    redoMs: 180,
    previewMs: 260,
    cancelPreviewMs: 240,
    applyPreviewMs: 210,
    sheetSwitchToEmptyMs: 150,
    sheetSwitchBackMs: 580,
  },
  2000: {
    moveDeviceMs: 180,
    propertyEditMs: 520,
    undoMs: 240,
    redoMs: 250,
    previewMs: 410,
    cancelPreviewMs: 400,
    applyPreviewMs: 290,
    sheetSwitchToEmptyMs: 200,
    sheetSwitchBackMs: 1000,
  },
}

function parseArgs(argv) {
  const options = {
    coreJson: null,
    x6: path.join(ROOT, 'docs', 'benchmark-x6.json'),
    edit: path.join(ROOT, 'docs', 'benchmark-edit.json'),
    out: path.join(ROOT, 'docs', 'performance-gate-report.md'),
    runCore: true,
    maxX6AgeDays: 45,
    maxEditAgeDays: 45,
  }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    const value = () => {
      const next = argv[++i]
      if (next === undefined || next.startsWith('--')) throw new Error(`Missing value for ${arg}`)
      return next
    }
    if (arg === '--core-json') {
      options.coreJson = path.resolve(value())
      options.runCore = false
    } else if (arg === '--x6') options.x6 = path.resolve(value())
    else if (arg === '--edit') options.edit = path.resolve(value())
    else if (arg === '--out') options.out = path.resolve(value())
    else if (arg === '--max-x6-age-days') options.maxX6AgeDays = Number(value())
    else if (arg === '--max-edit-age-days') options.maxEditAgeDays = Number(value())
    else if (arg === '--help' || arg === '-h') {
      console.log(
        'Usage: node scripts/performance-gate.mjs [--core-json PATH] [--x6 PATH] [--edit PATH] [--out PATH]',
      )
      process.exit(0)
    } else throw new Error(`Unknown option: ${arg}`)
  }
  return options
}

function readJson(file, label) {
  if (!existsSync(file)) throw new Error(`${label} report not found: ${file}`)
  return JSON.parse(readFileSync(file, 'utf8'))
}

function checkRows(rows, label, fields) {
  const issues = []
  if (!Array.isArray(rows)) return { issues: [`${label}: rows missing`], byTarget: new Map() }
  const byTarget = new Map(rows.map((row) => [row.target, row]))
  for (const target of TARGETS) {
    const row = byTarget.get(target)
    if (!row) {
      issues.push(`${label}: missing target ${target}`)
      continue
    }
    for (const field of fields) {
      const value = row[field]
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
        issues.push(`${label} ${target}: ${field} is not a finite number`)
      }
    }
  }
  return { issues, byTarget }
}

function main() {
  const options = parseArgs(process.argv.slice(2))
  const issues = []
  const warnings = []

  let coreFile = options.coreJson
  if (options.runCore) {
    coreFile = path.join(os.tmpdir(), `elecanvs-perf-core-${process.pid}.json`)
    const result = spawnSync(
      process.execPath,
      [path.join(ROOT, 'packages/editor/scripts/benchmark.mjs'), '--json', coreFile],
      { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' },
    )
    if (result.status !== 0) {
      throw new Error(`core benchmark failed: ${result.stderr || result.stdout}`)
    }
  }
  const core = readJson(coreFile, 'Core benchmark')
  const coreCheck = checkRows(core.rows, 'core', ['items', ...Object.keys(CORE_BUDGETS)])
  issues.push(...coreCheck.issues)
  const coreLines = []
  for (const target of TARGETS) {
    const row = coreCheck.byTarget.get(target)
    if (!row) continue
    for (const [field, budget] of Object.entries(CORE_BUDGETS)) {
      if (typeof row[field] === 'number' && row[field] > budget) {
        issues.push(`core ${target}: ${field} ${row[field]}ms exceeds budget ${budget}ms`)
      }
    }
    coreLines.push(
      `| ${target} | ${row.items} | ${row.validateMs} | ${row.summarizeMs} | ${row.ercMs} | ${row.elkMs} | ${row.jsonKB} |`,
    )
  }

  const x6 = readJson(options.x6, 'X6 benchmark')
  if (x6.success === false) issues.push('X6 benchmark report has success=false')
  const generatedAt = Date.parse(x6.generatedAt ?? '')
  const ageDays = Number.isFinite(generatedAt) ? (Date.now() - generatedAt) / 86400000 : Infinity
  if (!Number.isFinite(ageDays) || ageDays > options.maxX6AgeDays) {
    warnings.push(
      `X6 report is older than ${options.maxX6AgeDays} days (or has no valid generatedAt); refresh with benchmark-x6.mjs`,
    )
  }
  const x6Lines = []
  if (!Array.isArray(x6.rows)) {
    issues.push('X6: rows missing')
  } else {
    for (const target of TARGETS) {
      const row = x6.rows.find((candidate) => candidate.target === target)
      if (!row) {
        issues.push(`X6: missing target ${target}`)
        continue
      }
      const s = row.summary ?? {}
      if (s.failedRuns !== 0 || !(s.successfulRuns > 0)) {
        issues.push(`X6 ${target}: failedRuns=${s.failedRuns} successfulRuns=${s.successfulRuns}`)
      }
      if (typeof s.renderMedianMs !== 'number') {
        issues.push(`X6 ${target}: renderMedianMs missing`)
      } else if (s.renderMedianMs > X6_BUDGETS[target]) {
        issues.push(
          `X6 ${target}: renderMedianMs ${s.renderMedianMs}ms exceeds budget ${X6_BUDGETS[target]}ms`,
        )
      }
      if (typeof s.longestLongTaskMedianMs !== 'number') {
        issues.push(`X6 ${target}: longestLongTaskMedianMs missing`)
      } else if (s.longestLongTaskMedianMs > X6_LONG_TASK_BUDGETS[target]) {
        issues.push(
          `X6 ${target}: longestLongTaskMedianMs ${s.longestLongTaskMedianMs}ms exceeds budget ${X6_LONG_TASK_BUDGETS[target]}ms`,
        )
      }
      x6Lines.push(
        `| ${target} | ${row.items ?? '-'} | ${s.renderMedianMs ?? '-'} | ${s.domNodesMedian ?? '-'} | ${s.longestLongTaskMedianMs ?? '-'} | ${s.usedJSHeapMedianMB ?? '-'} | ${X6_BUDGETS[target]} | ${X6_LONG_TASK_BUDGETS[target]} |`,
      )
    }
  }

  const edit = readJson(options.edit, 'Incremental edit benchmark')
  if (edit.success === false) issues.push('Incremental edit benchmark report has success=false')
  const editGeneratedAt = Date.parse(edit.generatedAt ?? '')
  const editAgeDays = Number.isFinite(editGeneratedAt)
    ? (Date.now() - editGeneratedAt) / 86400000
    : Infinity
  if (!Number.isFinite(editAgeDays) || editAgeDays > options.maxEditAgeDays) {
    warnings.push(
      `Incremental edit report is older than ${options.maxEditAgeDays} days (or has no valid generatedAt); refresh with packages/editor/scripts/benchmark-edit.mjs`,
    )
  }
  const editLines = []
  if (!Array.isArray(edit.rows)) {
    issues.push('Incremental edit: rows missing')
  } else {
    for (const target of TARGETS) {
      const row = edit.rows.find((candidate) => candidate.target === target)
      if (!row) {
        issues.push(`Incremental edit: missing target ${target}`)
        continue
      }
      const s = row.summary ?? {}
      if (s.failedRuns !== 0 || !(s.successfulRuns > 0)) {
        issues.push(
          `Incremental edit ${target}: failedRuns=${s.failedRuns} successfulRuns=${s.successfulRuns}`,
        )
      }
      const cells = []
      for (const [metric] of EDIT_METRICS) {
        const stats = s.metrics?.[metric]
        const value = stats?.medianMs
        const budget = EDIT_BUDGETS[target][metric]
        if (typeof value !== 'number' || !Number.isFinite(value)) {
          issues.push(`Incremental edit ${target}: ${metric} medianMs missing`)
          cells.push('-')
        } else if (value > budget) {
          issues.push(`Incremental edit ${target}: ${metric} ${value}ms exceeds budget ${budget}ms`)
          cells.push(`${value} FAIL`)
        } else {
          cells.push(String(value))
        }
      }
      editLines.push(`| ${target} | ${cells.join(' | ')} |`)
    }
  }

  const verdict = issues.length === 0 ? 'PASS' : 'FAIL'
  const report = [
    '# 性能门禁报告',
    '',
    `- 生成时间：${new Date().toISOString()}`,
    `- 结论：**${verdict}**`,
    `- 运行环境：Node ${process.version} · ${os.platform()} ${os.release()} · ${os.cpus()[0]?.model ?? 'unknown CPU'} · ${os.cpus().length} 核 · ${Math.round(os.totalmem() / 1024 / 1024 / 1024)}GB`,
    `- 核心指标来源：${options.runCore ? '本次新跑 `packages/editor/scripts/benchmark.mjs`' : `已有报告 \`${path.relative(ROOT, coreFile)}\``}`,
    `- X6 指标来源：\`${path.relative(ROOT, options.x6)}\`（生成于 ${x6.generatedAt ?? '未知'}，约 ${Number.isFinite(ageDays) ? ageDays.toFixed(1) : '未知'} 天前）`,
    '',
    '## 预算',
    '',
    `- 核心（500/1000/2000 目标档）：validate ≤ ${CORE_BUDGETS.validateMs}ms、summarize ≤ ${CORE_BUDGETS.summarizeMs}ms、ERC ≤ ${CORE_BUDGETS.ercMs}ms、ELK 布局 ≤ ${CORE_BUDGETS.elkMs}ms。`,
    `- X6 首屏导入渲染中位：${TARGETS.map((t) => `${t} ≤ ${X6_BUDGETS[t]}ms`).join('、')}；最长 long task 中位：${TARGETS.map((t) => `${t} ≤ ${X6_LONG_TASK_BUDGETS[t]}ms`).join('、')}。`,
    '- 阈值有意留出机器差异余量；这是回归门禁，不用于跨机器性能排名。',
    '',
    '## 核心算法（本次实测，ms）',
    '',
    '| 目标 | 图元 | validate | summarize | ERC | ELK | JSON KB |',
    '| ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
    ...coreLines,
    '',
    '## X6 首屏渲染（基线报告，ms）',
    '',
    '| 目标 | 图元 | 渲染中位 | DOM 节点 | 最长长任务中位 | JS 堆 MB | 渲染预算 | 长任务预算 |',
    '| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
    ...x6Lines,
    '',
    '## 增量编辑（基线报告，中位数 ms）',
    '',
    `| 目标 | ${EDIT_METRICS.map(([, label]) => label).join(' | ')} |`,
    `| ---: | ${EDIT_METRICS.map(() => '---:').join(' | ')} |`,
    ...editLines,
    '',
    `- 指标来源：\`${path.relative(ROOT, options.edit)}\`（生成于 ${edit.generatedAt ?? '未知'}，约 ${Number.isFinite(editAgeDays) ? editAgeDays.toFixed(1) : '未知'} 天前）；p95 与逐次样本见原始 JSON。`,
    '- 场景：真实编辑器 UI 的 500/1000/2000 图元文档 —— 方向键微调设备、属性面板缩放、undo / redo、AI 补丁预览 / 取消 / 应用、切换到空页并切回。',
    `- 预算（中位，ms）：${TARGETS.map((t) => `${t} 档 ${Object.keys(EDIT_BUDGETS[t]).length} 项 ≤ ${Math.max(...Object.values(EDIT_BUDGETS[t]))}ms`).join('；')}；阈值约为 2026-12-28 实测中位数的 2 倍（v1.4 收紧），仅用于回归提示。`,
    '',
    '## 回归项',
    '',
    ...(issues.length === 0 ? ['无。'] : issues.map((issue) => `- FAIL：${issue}`)),
    ...(warnings.length === 0
      ? []
      : ['', '## 提醒', '', ...warnings.map((warning) => `- ${warning}`)]),
    '',
    '## 交互性能（另见 E2E）',
    '',
    '- 增量编辑墙钟中位数由 `packages/editor/scripts/benchmark-edit.mjs` 采集并纳入本门禁（`docs/benchmark-edit.json`）。',
    '- 普通编辑、preview、undo、切页的宽松墙钟断言仍由 `packages/editor/e2e/interaction-performance.spec.ts`（R-15B）随 `pnpm run test:e2e` 执行。',
    '',
  ].join('\n')
  writeFileSync(options.out, report)
  console.log(report)
  console.log(`\nGate ${verdict}; report written to ${options.out}`)
  process.exitCode = verdict === 'PASS' ? 0 : 1
}

try {
  main()
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
}
