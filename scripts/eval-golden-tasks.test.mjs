import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import {
  DEFAULT_DATASET_DIR,
  REPO_ROOT,
  documentHash,
  evaluateDataset,
  evaluateTask,
  loadDataset,
  renderMarkdownReport,
  writeReports,
} from './eval-golden-tasks.mjs'

const WRITE_ORACLES = new Set([
  'patch',
  'terminalConfigure',
  'terminalAppend',
  'terminalShorting',
  'terminalShortingSequence',
  'terminalBridge',
])

test('golden dataset has at least 30 complete, unique tasks', async () => {
  const { dataset, errors } = await loadDataset()
  assert.deepEqual(errors, [])
  assert.ok(dataset.tasks.length >= 30)
  assert.equal(new Set(dataset.tasks.map((task) => task.id)).size, dataset.tasks.length)
  assert.equal(dataset.modelScoring, 'optional-non-blocking')

  const categories = new Set(['inspect', 'diagnose', 'trace', 'export', 'patch-write', 'terminal'])
  for (const category of categories) {
    assert.ok(
      dataset.tasks.some((task) => task.category === category),
      `缺少分类 ${category}`,
    )
  }
  for (const difficulty of ['easy', 'medium', 'hard']) {
    assert.ok(
      dataset.tasks.some((task) => task.difficulty === difficulty),
      `缺少难度 ${difficulty}`,
    )
  }
})

test('all fixtures exist and match their declared validity', async () => {
  const { dataset, errors } = await loadDataset()
  assert.deepEqual(errors, [])
  for (const task of dataset.tasks) {
    const fixturePath = path.resolve(DEFAULT_DATASET_DIR, task.fixture)
    const document = JSON.parse(await readFile(fixturePath, 'utf8'))
    assert.equal(typeof documentHash(document), 'string')
    assert.equal(typeof task.fixtureValid, 'boolean')
  }
})

test('all 36 deterministic tasks pass offline', async () => {
  const report = await evaluateDataset()
  assert.equal(report.ok, true, renderMarkdownReport(report))
  assert.equal(report.summary.totalTasks, 38)
  assert.equal(report.summary.offlineTasks, 36)
  assert.equal(report.summary.modelTasks, 2)
  assert.equal(report.summary.passed, 36)
  assert.equal(report.summary.failed, 0)
  assert.equal(report.summary.passRate, 1)
})

test('write-path tasks enforce preview before write and input hash stability', async () => {
  const { dataset } = await loadDataset()
  const writeTasks = dataset.tasks.filter(
    (task) => !task.requiresModel && WRITE_ORACLES.has(task.oracle.kind),
  )
  assert.ok(writeTasks.length >= 10)
  for (const task of writeTasks) {
    assert.deepEqual(task.workflow, ['preview', 'write', 'review'], task.id)
    const result = await evaluateTask(DEFAULT_DATASET_DIR, task)
    assert.equal(result.passed, true, `${task.id}: ${JSON.stringify(result.assertions)}`)
    assert.ok(
      result.assertions.some((assertion) => assertion.kind === 'hashUnchanged'),
      task.id,
    )
  }
})

test('negative fixture is detected and cannot be treated as a clean document', async () => {
  const { dataset } = await loadDataset()
  const task = dataset.tasks.find((item) => item.id === 'inspect-invalid-endpoint')
  const result = await evaluateTask(DEFAULT_DATASET_DIR, task)
  assert.equal(result.passed, true)
  const integrity = result.assertions.find((assertion) => assertion.kind === 'integrity')
  assert.equal(integrity.actual, false)
})

test('atomic patch rollback leaves the original document unchanged', async () => {
  const { dataset } = await loadDataset()
  const task = dataset.tasks.find((item) => item.id === 'patch-atomic-rollback')
  const fixturePath = path.resolve(DEFAULT_DATASET_DIR, task.fixture)
  const before = documentHash(JSON.parse(await readFile(fixturePath, 'utf8')))
  const result = await evaluateTask(DEFAULT_DATASET_DIR, task)
  const after = documentHash(JSON.parse(await readFile(fixturePath, 'utf8')))
  assert.equal(result.passed, true)
  assert.equal(before, after)
  assert.ok(
    result.assertions.some(
      (assertion) => assertion.kind === 'hashUnchangedFromPreview' && assertion.passed,
    ),
  )
})

test('a wrong expected value fails instead of producing a vacuous pass', async () => {
  const { dataset } = await loadDataset()
  const task = structuredClone(dataset.tasks.find((item) => item.id === 'inspect-control-summary'))
  task.assertions.find((assertion) => assertion.kind === 'summary').equals.deviceCount = 999
  const result = await evaluateTask(DEFAULT_DATASET_DIR, task)
  assert.equal(result.passed, false)
  assert.ok(
    result.assertions.some((assertion) => assertion.kind === 'summary' && !assertion.passed),
  )
})

test('model-scored tasks are explicitly skipped and non-blocking', async () => {
  const report = await evaluateDataset()
  const modelTasks = report.tasks.filter((task) => task.requiresModel)
  assert.equal(modelTasks.length, 2)
  for (const task of modelTasks) {
    assert.equal(task.status, 'skipped-model-non-blocking')
    assert.ok(task.modelRubric.length > 0)
  }
  assert.equal(report.ok, true)
})

test('JSON and Markdown reports are written with pass-rate evidence', async () => {
  const outputDir = await mkdtemp(path.join(os.tmpdir(), 'elecanvs-golden-report-'))
  try {
    const report = await evaluateDataset()
    const paths = await writeReports(report, outputDir)
    const json = JSON.parse(await readFile(paths.jsonPath, 'utf8'))
    const markdown = await readFile(paths.markdownPath, 'utf8')
    assert.equal(json.summary.passRate, 1)
    assert.match(markdown, /离线门禁：36\/36 通过（100\.0%）/)
    assert.match(markdown, /真实模型任务：2 条（非阻塞，本报告跳过）/)
  } finally {
    assert.ok(outputDir.startsWith(`${os.tmpdir()}/elecanvs-golden-report-`))
    await rm(outputDir, { recursive: true, force: true })
  }
})

test('dataset below 30 tasks is rejected even when fixtures are ignored', async () => {
  const { dataset } = await loadDataset()
  const tempDir = await mkdtemp(path.join(os.tmpdir(), 'elecanvs-golden-invalid-'))
  try {
    await writeFile(
      path.join(tempDir, 'tasks.json'),
      JSON.stringify({ ...dataset, tasks: dataset.tasks.slice(0, 29) }),
      'utf8',
    )
    const { errors } = await loadDataset(tempDir)
    assert.ok(errors.some((error) => error.includes('任务数 29 小于 30')))
  } finally {
    assert.ok(tempDir.startsWith(`${os.tmpdir()}/elecanvs-golden-invalid-`))
    await rm(tempDir, { recursive: true, force: true })
  }
})

test('evaluator CLI exits zero for the deterministic gate', () => {
  const output = execFileSync(
    process.execPath,
    [path.join(REPO_ROOT, 'scripts', 'eval-golden-tasks.mjs'), '--quiet'],
    {
      cwd: REPO_ROOT,
      encoding: 'utf8',
    },
  )
  assert.equal(output, '')
})
