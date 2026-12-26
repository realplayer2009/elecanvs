#!/usr/bin/env node
/**
 * Deterministic, offline evaluator for the Elecanvs golden task set.
 *
 * The dataset and fixtures are intentionally plain JSON. Model-scored tasks are
 * reported but skipped; they never participate in the CI gate.
 */
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as ir from '../packages/ir/dist/index.js'
import * as terminal from '../packages/terminal-plugin/dist/index.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
export const REPO_ROOT = path.resolve(HERE, '..')
export const DEFAULT_DATASET_DIR = path.join(REPO_ROOT, 'eval', 'golden-tasks')

const CATEGORIES = new Set(['inspect', 'diagnose', 'trace', 'export', 'patch-write', 'terminal'])
const DIFFICULTIES = new Set(['easy', 'medium', 'hard'])
const OFFLINE_ORACLES = new Set([
  'read',
  'sheetFilter',
  'patch',
  'terminalConfigure',
  'terminalAppend',
  'terminalShorting',
  'terminalShortingSequence',
  'terminalBridge',
])
const OFFLINE_ASSERTIONS = new Set([
  'validate',
  'integrity',
  'summary',
  'device',
  'wire',
  'document',
  'text',
  'erc',
  'terminalCheck',
  'terminalView',
  'terminalSchedule',
  'terminalHasPort',
  'trace',
  'sheets',
  'sheet',
  'harness',
  'netlistSummary',
  'hashUnchanged',
  'hashUnchangedFromPreview',
  'patchResult',
  'terminalResult',
])

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`
  if (isRecord(value)) {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`)
      .join(',')}}`
  }
  return JSON.stringify(value)
}

export function documentHash(document) {
  return createHash('sha256').update(stableStringify(document)).digest('hex')
}

function resolveFixture(datasetDir, fixture) {
  if (typeof fixture !== 'string' || fixture.length === 0) throw new Error('fixture 必须是非空路径')
  if (path.isAbsolute(fixture)) throw new Error(`fixture 必须是数据集内相对路径: ${fixture}`)
  const resolved = path.resolve(datasetDir, fixture)
  const relative = path.relative(datasetDir, resolved)
  if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error(`fixture 越界: ${fixture}`)
  }
  return resolved
}

export async function loadDataset(datasetDir = DEFAULT_DATASET_DIR) {
  const datasetPath = path.join(datasetDir, 'tasks.json')
  const dataset = JSON.parse(await readFile(datasetPath, 'utf8'))
  const errors = []
  if (!isRecord(dataset) || !Array.isArray(dataset.tasks))
    throw new Error('tasks.json 必须包含 tasks 数组')
  if (dataset.minimumTasks !== 30) errors.push('minimumTasks 必须为 30')
  if (dataset.modelScoring !== 'optional-non-blocking')
    errors.push('modelScoring 必须为 optional-non-blocking')
  if (dataset.tasks.length < Math.max(30, dataset.minimumTasks ?? 0)) {
    errors.push(`任务数 ${dataset.tasks.length} 小于 30`)
  }

  const ids = new Set()
  for (const [index, task] of dataset.tasks.entries()) {
    const label = task?.id ? String(task.id) : `tasks[${index}]`
    if (!isRecord(task)) {
      errors.push(`${label}: 必须是对象`)
      continue
    }
    for (const field of [
      'id',
      'category',
      'difficulty',
      'prompt',
      'fixture',
      'workflow',
      'oracle',
      'assertions',
    ]) {
      if (task[field] === undefined) errors.push(`${label}: 缺少 ${field}`)
    }
    if (typeof task.id !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(task.id)) {
      errors.push(`${label}: id 必须为小写 kebab-case`)
    } else if (ids.has(task.id)) {
      errors.push(`${label}: id 重复`)
    } else {
      ids.add(task.id)
    }
    if (!CATEGORIES.has(task.category)) errors.push(`${label}: 非法 category ${task.category}`)
    if (!DIFFICULTIES.has(task.difficulty))
      errors.push(`${label}: 非法 difficulty ${task.difficulty}`)
    if (typeof task.prompt !== 'string' || task.prompt.trim().length < 10)
      errors.push(`${label}: prompt 过短`)
    if (typeof task.requiresModel !== 'boolean') errors.push(`${label}: requiresModel 必须为布尔值`)
    if (!Array.isArray(task.workflow) || task.workflow.length === 0)
      errors.push(`${label}: workflow 不能为空`)
    if (!Array.isArray(task.assertions) || task.assertions.length === 0)
      errors.push(`${label}: assertions 不能为空`)
    if (!isRecord(task.oracle)) {
      errors.push(`${label}: oracle 必须是对象`)
    } else if (task.requiresModel) {
      if (task.oracle.kind !== 'model') errors.push(`${label}: 模型任务 oracle.kind 必须为 model`)
      if (task.modelScoring !== 'non-blocking')
        errors.push(`${label}: 模型任务必须标记 non-blocking`)
      if (!Array.isArray(task.modelRubric) || task.modelRubric.length === 0)
        errors.push(`${label}: 模型任务缺少 modelRubric`)
    } else if (!OFFLINE_ORACLES.has(task.oracle.kind)) {
      errors.push(`${label}: 不支持的离线 oracle ${task.oracle.kind}`)
    }

    try {
      const fixturePath = resolveFixture(datasetDir, task.fixture)
      const document = JSON.parse(await readFile(fixturePath, 'utf8'))
      const actualValid = ir.validateDocumentIntegrity(document).valid
      if (task.fixtureValid !== actualValid) {
        errors.push(`${label}: fixtureValid=${task.fixtureValid}，实际完整性=${actualValid}`)
      }
    } catch (error) {
      errors.push(`${label}: fixture 无法读取 (${error.message})`)
    }

    if (Array.isArray(task.assertions)) {
      for (const assertion of task.assertions) {
        if (!isRecord(assertion) || typeof assertion.kind !== 'string') {
          errors.push(`${label}: 存在非法 assertion`)
        } else if (task.requiresModel) {
          if (assertion.kind !== 'modelReview')
            errors.push(`${label}: 模型任务只能使用 modelReview 断言`)
        } else if (!OFFLINE_ASSERTIONS.has(assertion.kind)) {
          errors.push(`${label}: 不支持的离线断言 ${assertion.kind}`)
        }
      }
    }
  }

  return { dataset, datasetPath, errors }
}

function subsetMatches(actual, expected) {
  if (!isRecord(expected)) return JSON.stringify(actual) === JSON.stringify(expected)
  if (!isRecord(actual)) return false
  return Object.entries(expected).every(([key, value]) => subsetMatches(actual[key], value))
}

function csvDataRows(text) {
  return text.split(/\r?\n/).filter((line) => line.trim().length > 0).length - 1
}

function severityCounts(issues) {
  return issues.reduce(
    (counts, issue) => {
      if (issue.severity === 'error') counts.errors++
      else if (issue.severity === 'warning') counts.warnings++
      else counts.info++
      return counts
    },
    { errors: 0, warnings: 0, info: 0 },
  )
}

function exportedText(source, document, selector) {
  switch (source) {
    case 'bomCsv':
      return ir.exportBomCsv(document)
    case 'wireListCsv':
      return ir.exportWireListCsv(document)
    case 'wireVizYaml':
      return ir.exportWireVizYaml(document)
    case 'terminalScheduleCsv':
      return terminal.renderTerminalScheduleCsv(terminal.buildTerminalSchedule(document))
    case 'deviceExplanation':
      return ir.explainDevice(document, selector)
    case 'netlistText':
      return JSON.stringify(ir.buildNetlist(document), null, 2)
    default:
      throw new Error(`未知文本源: ${source}`)
  }
}

function evaluateAssertion(assertion, context) {
  const { document, originalDocument, originalHash, previewHash, patchResult, terminalResult } =
    context
  const fail = (expected, actual) => ({ passed: false, expected, actual })
  const pass = (actual) => ({ passed: true, expected: actual, actual })

  switch (assertion.kind) {
    case 'validate':
      return ir.validateDocument(document).valid === assertion.expected
        ? pass(assertion.expected)
        : fail(assertion.expected, ir.validateDocument(document).valid)
    case 'integrity': {
      const result = ir.validateDocumentIntegrity(document)
      return result.valid === assertion.expected
        ? pass(assertion.expected)
        : fail(assertion.expected, { valid: result.valid, issues: result.issues })
    }
    case 'summary': {
      const actual = ir.summarizeDocument(document)
      return subsetMatches(actual, assertion.equals)
        ? pass(assertion.equals)
        : fail(assertion.equals, actual)
    }
    case 'device': {
      const actual =
        document.devices.find(
          (item) => item.id === assertion.selector || item.tag === assertion.selector,
        ) ?? null
      return subsetMatches(actual, assertion.equals)
        ? pass(assertion.equals)
        : fail(assertion.equals, actual)
    }
    case 'wire': {
      const actual = document.wires.find((item) => item.id === assertion.selector) ?? null
      return subsetMatches(actual, assertion.equals)
        ? pass(assertion.equals)
        : fail(assertion.equals, actual)
    }
    case 'document': {
      const actual = { title: document.title, revision: document.metadata?.revision }
      return subsetMatches(actual, assertion.equals)
        ? pass(assertion.equals)
        : fail(assertion.equals, actual)
    }
    case 'text': {
      const actual = exportedText(assertion.source, document, assertion.selector)
      const missing = (assertion.contains ?? []).filter((needle) => !actual.includes(needle))
      const forbidden = (assertion.notContains ?? []).filter((needle) => actual.includes(needle))
      const rows = assertion.rows === undefined ? undefined : csvDataRows(actual)
      const passed =
        missing.length === 0 &&
        forbidden.length === 0 &&
        (rows === undefined || rows === assertion.rows)
      return passed
        ? pass({ contains: assertion.contains ?? [], rows })
        : fail(
            {
              contains: assertion.contains ?? [],
              notContains: assertion.notContains ?? [],
              rows: assertion.rows,
            },
            { missing, forbidden, rows },
          )
    }
    case 'erc': {
      const issues = ir.runErc(document)
      const counts = severityCounts(issues)
      const codes = issues.map((issue) => issue.code)
      const passed =
        (assertion.errors === undefined || counts.errors === assertion.errors) &&
        (assertion.warnings === undefined || counts.warnings === assertion.warnings) &&
        (assertion.info === undefined || counts.info === assertion.info) &&
        (assertion.includesCodes ?? []).every((code) => codes.includes(code)) &&
        (assertion.excludesCodes ?? []).every((code) => !codes.includes(code))
      return passed ? pass({ ...counts, codes }) : fail(assertion, { ...counts, codes })
    }
    case 'terminalCheck': {
      const issues = terminal.checkTerminalStrips(document)
      const counts = severityCounts(issues)
      const codes = issues.map((issue) => issue.code)
      const unitNumbers = issues.map((issue) => issue.terminalNumber).sort()
      const expectedUnits = [...(assertion.unitNumbers ?? [])].sort()
      const passed =
        (assertion.errors === undefined || counts.errors === assertion.errors) &&
        (assertion.warnings === undefined || counts.warnings === assertion.warnings) &&
        (assertion.info === undefined || counts.info === assertion.info) &&
        (assertion.includesCodes ?? []).every((code) => codes.includes(code)) &&
        JSON.stringify(unitNumbers) === JSON.stringify(expectedUnits)
      return passed
        ? pass({ ...counts, codes, unitNumbers })
        : fail(assertion, { ...counts, codes, unitNumbers })
    }
    case 'terminalView': {
      const actual = terminal.inspectTerminalStrip(document, assertion.selector)
      return subsetMatches(actual, assertion.equals)
        ? pass(assertion.equals)
        : fail(assertion.equals, actual)
    }
    case 'terminalSchedule': {
      const actual = terminal.buildTerminalSchedule(document)
      return subsetMatches(actual, assertion.equals)
        ? pass(assertion.equals)
        : fail(assertion.equals, actual)
    }
    case 'terminalHasPort': {
      const strip = document.devices.find(
        (item) => item.id === assertion.selector || item.tag === assertion.selector,
      )
      const portIds = new Set(strip?.ports.map((port) => port.id) ?? [])
      const missing = assertion.portIds.filter((portId) => !portIds.has(portId))
      return missing.length === 0 ? pass(assertion.portIds) : fail(assertion.portIds, { missing })
    }
    case 'trace': {
      const actual = ir.traceConnectedComponent(document, assertion.start, assertion.port)
      const passed =
        (assertion.deviceCount === undefined ||
          actual.deviceIds.length === assertion.deviceCount) &&
        (assertion.wireCount === undefined || actual.wireIds.length === assertion.wireCount) &&
        (assertion.includesDeviceIds ?? []).every((id) => actual.deviceIds.includes(id)) &&
        (assertion.excludesDeviceIds ?? []).every((id) => !actual.deviceIds.includes(id)) &&
        (assertion.includesWireIds ?? []).every((id) => actual.wireIds.includes(id)) &&
        (assertion.includesNetIds ?? []).every((id) => actual.netIds.includes(id))
      return passed
        ? pass({
            ...actual,
            deviceCount: actual.deviceIds.length,
            wireCount: actual.wireIds.length,
          })
        : fail(assertion, actual)
    }
    case 'sheets': {
      const sheets = ir.getDocumentSheets(document)
      const names = sheets.map((sheet) => sheet.name)
      const folios = sheets.map((sheet) => sheet.folioNumber)
      const passed =
        sheets.length === assertion.count &&
        JSON.stringify(names) === JSON.stringify(assertion.names) &&
        JSON.stringify(folios) === JSON.stringify(assertion.folios)
      return passed
        ? pass({ count: sheets.length, names, folios })
        : fail(assertion, { count: sheets.length, names, folios })
    }
    case 'sheet': {
      const actual =
        ir.getDocumentSheets(document).find((sheet) => sheet.id === assertion.selector) ?? null
      return subsetMatches(actual, assertion.equals)
        ? pass(assertion.equals)
        : fail(assertion.equals, actual)
    }
    case 'harness': {
      const harness = document.harnesses.find(
        (item) => item.id === assertion.selector || item.tag === assertion.selector,
      )
      const actual = harness ? { ...harness, wireIdCount: harness.wireIds.length } : null
      return subsetMatches(actual, assertion.equals)
        ? pass(assertion.equals)
        : fail(assertion.equals, actual)
    }
    case 'netlistSummary': {
      const actual = ir.buildNetlist(document).summary
      return subsetMatches(actual, assertion.equals)
        ? pass(assertion.equals)
        : fail(assertion.equals, actual)
    }
    case 'hashUnchanged': {
      const actual = { originalHash, previewHash, sourceHash: documentHash(originalDocument) }
      const passed = originalHash === previewHash && originalHash === actual.sourceHash
      return passed ? pass(actual) : fail('预览不得修改输入文档', actual)
    }
    case 'hashUnchangedFromPreview': {
      const actual = documentHash(document)
      return actual === previewHash ? pass(actual) : fail(previewHash, actual)
    }
    case 'patchResult': {
      const actual = { applied: patchResult?.applied, errors: patchResult?.errors.length }
      const passed =
        (assertion.applied === undefined || actual.applied === assertion.applied) &&
        (assertion.errors === undefined || actual.errors === assertion.errors)
      return passed ? pass(actual) : fail(assertion, actual)
    }
    case 'terminalResult': {
      const actual = {
        ok: terminalResult?.ok,
        blockedPortCount: terminalResult?.blockedPorts?.length ?? 0,
      }
      const passed =
        (assertion.ok === undefined || actual.ok === assertion.ok) &&
        (assertion.blockedPortCount === undefined ||
          actual.blockedPortCount === assertion.blockedPortCount)
      return passed ? pass(actual) : fail(assertion, actual)
    }
    default:
      return fail(`支持的断言 ${[...OFFLINE_ASSERTIONS].join(', ')}`, assertion.kind)
  }
}

export async function evaluateTask(datasetDir, task) {
  const fixturePath = resolveFixture(datasetDir, task.fixture)
  const originalDocument = JSON.parse(await readFile(fixturePath, 'utf8'))
  const originalHash = documentHash(originalDocument)
  let document = structuredClone(originalDocument)
  let previewHash = originalHash
  let patchResult
  let terminalResult
  const oracleErrors = []

  try {
    switch (task.oracle.kind) {
      case 'read':
        break
      case 'sheetFilter':
        document = ir.filterDocumentBySheet(document, task.oracle.sheetId)
        break
      case 'patch':
        patchResult = ir.applyPatchAtomic(document, task.oracle.operations)
        previewHash = documentHash(document)
        document = patchResult.document
        break
      case 'terminalConfigure':
        terminalResult = terminal.configureTerminalStrip(
          document,
          task.oracle.selector,
          task.oracle.patch,
        )
        previewHash = documentHash(document)
        document = terminalResult.document
        break
      case 'terminalAppend':
        previewHash = documentHash(document)
        document = terminal.appendTerminals(
          structuredClone(document),
          task.oracle.selector,
          task.oracle.count,
        )
        break
      case 'terminalShorting':
        terminalResult = terminal.setTerminalShortings(
          document,
          task.oracle.selector,
          task.oracle.groups,
        )
        previewHash = documentHash(document)
        document = terminalResult.document
        break
      case 'terminalShortingSequence': {
        const set = terminal.setTerminalShortings(
          document,
          task.oracle.selector,
          task.oracle.groups,
        )
        if (!set.ok) {
          terminalResult = set
          document = set.document
          break
        }
        const clear = terminal.setTerminalShortings(set.document, task.oracle.selector, [])
        terminalResult = { ...clear, ok: clear.ok, blockedPorts: set.blockedPorts ?? [] }
        previewHash = documentHash(document)
        document = clear.document
        break
      }
      case 'terminalBridge':
        previewHash = documentHash(document)
        document = terminal.addTerminalBridge(
          structuredClone(document),
          task.oracle.selector,
          task.oracle.fromPortId,
          task.oracle.toPortId,
          task.oracle.bridgeKind,
          task.oracle.label,
        )
        break
      default:
        throw new Error(`未知离线 oracle: ${task.oracle.kind}`)
    }
  } catch (error) {
    oracleErrors.push(error.stack ?? error.message)
  }

  const context = {
    document,
    originalDocument,
    originalHash,
    previewHash,
    patchResult,
    terminalResult,
  }
  const assertions = oracleErrors.length
    ? [
        {
          kind: 'oracle',
          passed: false,
          expected: 'oracle 无异常',
          actual: oracleErrors.join('\n'),
        },
      ]
    : task.assertions.map((assertion) => ({
        kind: assertion.kind,
        ...evaluateAssertion(assertion, context),
      }))
  const passed = assertions.length > 0 && assertions.every((assertion) => assertion.passed)
  return {
    id: task.id,
    category: task.category,
    difficulty: task.difficulty,
    requiresModel: false,
    passed,
    assertions,
  }
}

function summarize(tasks) {
  const offline = tasks.filter((task) => !task.requiresModel)
  const model = tasks.filter((task) => task.requiresModel)
  const passed = offline.filter((task) => task.passed).length
  const byCategory = {}
  const byDifficulty = {}
  for (const task of offline) {
    byCategory[task.category] ??= { total: 0, passed: 0 }
    byCategory[task.category].total++
    if (task.passed) byCategory[task.category].passed++
    byDifficulty[task.difficulty] ??= { total: 0, passed: 0 }
    byDifficulty[task.difficulty].total++
    if (task.passed) byDifficulty[task.difficulty].passed++
  }
  return {
    totalTasks: tasks.length,
    offlineTasks: offline.length,
    modelTasks: model.length,
    passed,
    failed: offline.length - passed,
    passRate: offline.length === 0 ? 0 : passed / offline.length,
    byCategory,
    byDifficulty,
  }
}

export async function evaluateDataset(datasetDir = DEFAULT_DATASET_DIR) {
  const { dataset, errors } = await loadDataset(datasetDir)
  if (errors.length > 0) {
    return {
      ok: false,
      generatedAt: new Date().toISOString(),
      suite: dataset.suite,
      structuralErrors: errors,
      summary: {
        totalTasks: dataset.tasks.length,
        offlineTasks: 0,
        modelTasks: 0,
        passed: 0,
        failed: 0,
        passRate: 0,
      },
      tasks: [],
    }
  }

  const results = []
  for (const task of dataset.tasks) {
    if (task.requiresModel) {
      results.push({
        id: task.id,
        category: task.category,
        difficulty: task.difficulty,
        requiresModel: true,
        status: 'skipped-model-non-blocking',
        modelRubric: task.modelRubric,
      })
    } else {
      results.push(await evaluateTask(datasetDir, task))
    }
  }
  const summary = summarize(results)
  return {
    ok: summary.failed === 0,
    generatedAt: new Date().toISOString(),
    suite: dataset.suite,
    structuralErrors: [],
    summary,
    tasks: results,
  }
}

export function renderMarkdownReport(report) {
  const lines = [
    '# Elecanvs 黄金任务集评测报告',
    '',
    `- 套件：\`${report.suite}\``,
    `- 生成时间：${report.generatedAt}`,
    `- 任务总数：${report.summary.totalTasks}`,
    `- 离线门禁：${report.summary.passed}/${report.summary.offlineTasks} 通过（${(report.summary.passRate * 100).toFixed(1)}%）`,
    `- 真实模型任务：${report.summary.modelTasks} 条（非阻塞，本报告跳过）`,
    '',
    '## 分类统计',
    '',
    '| 分类 | 通过 / 总数 |',
    '| --- | ---: |',
  ]
  for (const [category, counts] of Object.entries(report.summary.byCategory ?? {})) {
    lines.push(`| ${category} | ${counts.passed} / ${counts.total} |`)
  }
  lines.push('', '## 难度统计', '', '| 难度 | 通过 / 总数 |', '| --- | ---: |')
  for (const [difficulty, counts] of Object.entries(report.summary.byDifficulty ?? {})) {
    lines.push(`| ${difficulty} | ${counts.passed} / ${counts.total} |`)
  }
  lines.push('', '## 任务明细', '', '| 任务 | 分类 | 难度 | 状态 |', '| --- | --- | --- | --- |')
  for (const task of report.tasks) {
    const status = task.requiresModel ? '模型任务（非阻塞）' : task.passed ? '通过' : '失败'
    lines.push(`| ${task.id} | ${task.category} | ${task.difficulty} | ${status} |`)
  }
  if (report.structuralErrors.length > 0) {
    lines.push('', '## 结构错误', '')
    for (const error of report.structuralErrors) lines.push(`- ${error}`)
  }
  const failed = report.tasks.filter((task) => !task.requiresModel && !task.passed)
  if (failed.length > 0) {
    lines.push('', '## 失败断言', '')
    for (const task of failed) {
      lines.push(`### ${task.id}`)
      for (const assertion of task.assertions.filter((item) => !item.passed)) {
        lines.push(
          `- \`${assertion.kind}\`：期望 \`${JSON.stringify(assertion.expected)}\`，实际 \`${JSON.stringify(assertion.actual)}\``,
        )
      }
    }
  }
  return `${lines.join('\n')}\n`
}

export async function writeReports(report, outputDir) {
  await mkdir(outputDir, { recursive: true })
  const jsonPath = path.join(outputDir, 'golden-tasks-report.json')
  const markdownPath = path.join(outputDir, 'golden-tasks-report.md')
  await writeFile(jsonPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8')
  await writeFile(markdownPath, renderMarkdownReport(report), 'utf8')
  return { jsonPath, markdownPath }
}

function parseArgs(argv) {
  const args = { outputDir: null, quiet: false }
  for (let index = 0; index < argv.length; index++) {
    if (argv[index] === '--output-dir') args.outputDir = argv[++index]
    else if (argv[index] === '--quiet') args.quiet = true
    else throw new Error(`未知参数: ${argv[index]}`)
  }
  return args
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const report = await evaluateDataset()
  if (args.outputDir) {
    const paths = await writeReports(report, path.resolve(args.outputDir))
    if (!args.quiet) console.log(`JSON: ${paths.jsonPath}\nMarkdown: ${paths.markdownPath}`)
  }
  if (!args.quiet) {
    if (!report.ok) process.stderr.write(renderMarkdownReport(report))
    else console.log(renderMarkdownReport(report))
  }
  if (!report.ok) process.exitCode = 1
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.stack ?? error.message)
    process.exitCode = 1
  })
}
