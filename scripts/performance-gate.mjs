// Performance regression gate for elecanvs.
// Usage:
//   node scripts/performance-gate.mjs                 # fresh core benchmark + checked-in X6 baseline
//   node scripts/performance-gate.mjs --core-json /tmp/core.json
//   node scripts/performance-gate.mjs --x6 /tmp/benchmark-x6.json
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
const X6_BUDGETS = { 500: 6000, 1000: 11000, 2000: 10000 }

function parseArgs(argv) {
  const options = {
    coreJson: null,
    x6: path.join(ROOT, 'docs', 'benchmark-x6.json'),
    out: path.join(ROOT, 'docs', 'performance-gate-report.md'),
    runCore: true,
    maxX6AgeDays: 45,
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
    else if (arg === '--out') options.out = path.resolve(value())
    else if (arg === '--max-x6-age-days') options.maxX6AgeDays = Number(value())
    else if (arg === '--help' || arg === '-h') {
      console.log(
        'Usage: node scripts/performance-gate.mjs [--core-json PATH] [--x6 PATH] [--out PATH]',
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
      x6Lines.push(
        `| ${target} | ${row.items ?? '-'} | ${s.renderMedianMs ?? '-'} | ${s.domNodesMedian ?? '-'} | ${s.longestLongTaskMedianMs ?? '-'} | ${s.usedJSHeapMedianMB ?? '-'} | ${X6_BUDGETS[target]} |`,
      )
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
    `- X6 首屏导入渲染中位：${TARGETS.map((t) => `${t} ≤ ${X6_BUDGETS[t]}ms`).join('、')}。`,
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
    '| 目标 | 图元 | 渲染中位 | DOM 节点 | 最长长任务中位 | JS 堆 MB | 预算 |',
    '| ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
    ...x6Lines,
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
    '- 普通编辑、preview、undo、切页由 `packages/editor/e2e/interaction-performance.spec.ts` 做宽松墙钟预算断言（R-15B），随 `pnpm run test:e2e` 执行。',
    '- 本脚本只覆盖核心算法与首屏导入渲染；交互耗时需在有稳定 Chrome 的专用 runner 上采集，避免与并行测试共享内存。',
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
