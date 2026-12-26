import assert from 'node:assert/strict'
import test from 'node:test'

import {
  extractResultJson,
  extractTools,
  loadDataset,
  loadSkillRegistry,
  parseArgs,
  runStaticEvaluation,
  validateCases,
} from './eval-skills.mjs'

const registryPromise = loadSkillRegistry()
const datasetPromise = loadDataset()

test('仓库评测集通过静态评测，并满足 48/36/12 覆盖', async () => {
  const report = await runStaticEvaluation()
  assert.equal(report.passed, true, report.errors.join('\n'))
  assert.equal(report.stats.total, 48)
  assert.equal(report.stats.positive, 36)
  assert.equal(report.stats.negative, 12)
  assert.equal(report.skills.length, 6)
  for (const count of Object.values(report.stats.bySkill)) assert.equal(count, 6)
})

test('技能注册表包含 6 个具名技能与真实工具名', async () => {
  const registry = await registryPromise
  assert.deepEqual([...registry.skills.keys()].sort(), [
    'elecanvs',
    'elecanvs-bom',
    'elecanvs-erc',
    'elecanvs-interchange',
    'elecanvs-review',
    'elecanvs-terminals',
  ])
  assert.ok(registry.knownTools.has('elecanvs_summary'))
  assert.ok(registry.knownTools.has('elecanvs_export_bom'))
  assert.ok(registry.knownTools.has('terminal_shorting'))
})

test('拒绝重复 id', async () => {
  const [cases, registry] = await Promise.all([datasetPromise, registryPromise])
  const broken = structuredClone(cases)
  broken[1].id = broken[0].id
  const errors = validateCases(broken, registry)
  assert.ok(errors.some((error) => error.includes('id 重复')))
})

test('拒绝未知 expectedSkill', async () => {
  const [cases, registry] = await Promise.all([datasetPromise, registryPromise])
  const broken = structuredClone(cases)
  broken[0].expectedSkill = 'elecanvs-does-not-exist'
  const errors = validateCases(broken, registry)
  assert.ok(errors.some((error) => error.includes('expectedSkill 未知')))
})

test('拒绝负例声明工具', async () => {
  const [cases, registry] = await Promise.all([datasetPromise, registryPromise])
  const broken = structuredClone(cases)
  const negative = broken.find((testCase) => testCase.expectedSkill === null)
  negative.expectedTools = ['elecanvs_summary']
  const errors = validateCases(broken, registry)
  assert.ok(errors.some((error) => error.includes('负例 expectedTools 必须为空')))
})

test('拒绝不存在的工具名', async () => {
  const [cases, registry] = await Promise.all([datasetPromise, registryPromise])
  const broken = structuredClone(cases)
  broken[0].expectedTools = ['elecanvs_invented_tool']
  broken[0].expectedSteps = ['调用 elecanvs_invented_tool。']
  const errors = validateCases(broken, registry)
  assert.ok(errors.some((error) => error.includes('工具名不存在')))
})

test('拒绝步骤工具顺序与 expectedTools 不一致', async () => {
  const [cases, registry] = await Promise.all([datasetPromise, registryPromise])
  const broken = structuredClone(cases)
  const target = broken.find((testCase) => testCase.id === 'core-02-explain-en')
  target.expectedTools.reverse()
  const errors = validateCases(broken, registry)
  assert.ok(errors.some((error) => error.includes('工具顺序与 expectedTools 不一致')))
})

test('拒绝 write:true 前缺少同工具预览', async () => {
  const [cases, registry] = await Promise.all([datasetPromise, registryPromise])
  const broken = structuredClone(cases)
  const target = broken.find((testCase) => testCase.id === 'erc-05-duplicate-label-fix')
  target.expectedSteps = target.expectedSteps.filter((step) => !step.includes('write:false'))
  target.expectedTools = target.expectedTools.filter(
    (tool, index, all) => tool !== 'elecanvs_apply_patch' || all.indexOf(tool) === index,
  )
  const errors = validateCases(broken, registry)
  assert.ok(errors.some((error) => error.includes('write:true 之前缺少同工具 write:false 预览')))
})

test('拒绝单技能正例少于 5 条', async () => {
  const [cases, registry] = await Promise.all([datasetPromise, registryPromise])
  const broken = structuredClone(cases).filter(
    (testCase) =>
      testCase.expectedSkill !== 'elecanvs-bom' || testCase.id === 'bom-01-export-procurement',
  )
  const errors = validateCases(broken, registry)
  assert.ok(errors.some((error) => error.includes('技能 elecanvs-bom 正例至少需要 5 条')))
})

test('拒绝负例少于 8 条', async () => {
  const [cases, registry] = await Promise.all([datasetPromise, registryPromise])
  const broken = structuredClone(cases).filter((testCase) => testCase.expectedSkill !== null)
  const errors = validateCases(broken, registry)
  assert.ok(errors.some((error) => error.includes('负例至少需要 8 条')))
})

test('工具名提取与模型 JSON 解析', () => {
  assert.deepEqual(extractTools('elecanvs_summary → terminal_check；elecanvs_summary'), [
    'elecanvs_summary',
    'terminal_check',
    'elecanvs_summary',
  ])
  const parsed = extractResultJson(
    '日志\n```json\n{"selectedSkill":"elecanvs","toolSequence":["elecanvs_summary"]}\n```\n',
  )
  assert.equal(parsed.selectedSkill, 'elecanvs')
  assert.deepEqual(parsed.toolSequence, ['elecanvs_summary'])
  assert.equal(extractResultJson('not json'), undefined)
})

test('命令行参数解析', () => {
  const options = parseArgs(['--json', '--live', '--live-limit', '3', '--timeout', '1000'])
  assert.equal(options.json, true)
  assert.equal(options.live, true)
  assert.equal(options.liveLimit, 3)
  assert.equal(options.timeoutMs, 1000)
  assert.throws(() => parseArgs(['--live-limit', '0']), /正整数/)
  assert.throws(() => parseArgs(['--unknown']), /未知参数/)
})
