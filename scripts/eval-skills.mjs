#!/usr/bin/env node
/**
 * elecanvs Skills 触发与步骤静态评测。
 *
 * 默认模式完全离线：校验数据集、技能 frontmatter、工具名来源与步骤/工具顺序。
 * --live 可选调用真实 dsh headless 模型做路由回归；只允许模型返回 JSON 计划，
 * 不执行计划中的工具，因此不会修改图纸。live 不代表真实工具执行正确性。
 */

import { spawn } from 'node:child_process'
import { readdir, readFile, stat } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url))
export const REPO_DIR = resolve(SCRIPT_DIR, '..')
const DEFAULT_DATASET = 'skills/eval/cases.json'
const DEFAULT_TIMEOUT_MS = 120_000
const MIN_CASES = 30
const MIN_POSITIVE_PER_SKILL = 5
const MIN_NEGATIVE = 8
const TOOL_PATTERN = /\b(?:elecanvs|terminal)_[a-z][a-z0-9_]*\b/g
const PREVIEW_WRITE_TOOLS = new Set([
  'elecanvs_apply_patch',
  'terminal_create',
  'terminal_configure',
  'terminal_append_wire',
  'terminal_bridge',
  'terminal_shorting',
])

function usage() {
  console.log(`用法: node scripts/eval-skills.mjs [选项]

选项:
  --json                 输出机器可读 JSON 报告
  --live                 静态校验后调用真实 dsh headless 模型做路由回归
  --live-limit <n>       live 只运行前 n 条，默认全部
  --timeout <ms>         每条 live 请求超时，默认 ${DEFAULT_TIMEOUT_MS}
  -h, --help             显示帮助

环境变量:
  DSH_REPO               dsh 源码仓库，默认 /Users/han24-m5air/gitw/deepseek-harness

默认模式不访问网络、不调用模型、不修改文件。`)
}

export function parseArgs(argv) {
  const options = {
    json: false,
    live: false,
    liveLimit: Number.POSITIVE_INFINITY,
    timeoutMs: DEFAULT_TIMEOUT_MS,
    help: false,
  }
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index]
    if (arg === '--json') options.json = true
    else if (arg === '--live') options.live = true
    else if (arg === '--help' || arg === '-h') options.help = true
    else if (arg === '--live-limit') {
      const value = argv[++index]
      if (!value || !/^\d+$/.test(value) || Number(value) <= 0) {
        throw new Error('--live-limit 需要正整数')
      }
      options.liveLimit = Number(value)
    } else if (arg === '--timeout') {
      const value = argv[++index]
      if (!value || !/^\d+$/.test(value) || Number(value) <= 0) {
        throw new Error('--timeout 需要正整数毫秒值')
      }
      options.timeoutMs = Number(value)
    } else {
      throw new Error(`未知参数: ${arg}`)
    }
  }
  return options
}

export function extractTools(text) {
  return [...text.matchAll(TOOL_PATTERN)].map((match) => match[0])
}

function parseFrontmatter(markdown, filePath) {
  const normalized = markdown.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n')
  if (!normalized.startsWith('---\n')) {
    throw new Error(`${filePath}: frontmatter 必须以 --- 开头`)
  }
  const end = normalized.indexOf('\n---\n', 4)
  if (end < 0) throw new Error(`${filePath}: frontmatter 缺少结束 ---`)
  const fields = new Map()
  for (const line of normalized.slice(4, end).split('\n')) {
    const match = /^([A-Za-z][A-Za-z0-9_-]*):\s*(.*)$/.exec(line)
    if (match) fields.set(match[1], match[2].trim())
  }
  const name = fields.get('name')
  const description = fields.get('description')
  if (!name) throw new Error(`${filePath}: 缺少 name`)
  if (!description) throw new Error(`${filePath}: 缺少 description`)
  if (description.length > 1024) throw new Error(`${filePath}: description 超过 1024 字符`)
  if (normalized.slice(end + 5).trim().length === 0) {
    throw new Error(`${filePath}: SKILL.md 正文为空`)
  }
  return { name, description }
}

async function readIfExists(path) {
  try {
    return await readFile(path, 'utf8')
  } catch (error) {
    if (error && error.code === 'ENOENT') return ''
    throw error
  }
}

export async function loadSkillRegistry(rootDir = REPO_DIR) {
  const skillsDir = join(rootDir, 'skills')
  const entries = await readdir(skillsDir, { withFileTypes: true })
  const skills = new Map()
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name === 'eval') continue
    const filePath = join(skillsDir, entry.name, 'SKILL.md')
    const markdown = await readIfExists(filePath)
    if (!markdown) continue
    const meta = parseFrontmatter(markdown, filePath)
    if (skills.has(meta.name)) throw new Error(`技能 name 重复: ${meta.name}`)
    skills.set(meta.name, { ...meta, directory: entry.name, filePath, markdown })
  }
  if (skills.size === 0) throw new Error('未找到任何 SKILL.md')

  const referenceDir = join(skillsDir, 'elecanvs', 'references')
  const references = new Map()
  try {
    for (const name of await readdir(referenceDir)) {
      if (!name.endsWith('.md')) continue
      references.set(name, await readFile(join(referenceDir, name), 'utf8'))
    }
  } catch (error) {
    if (!error || error.code !== 'ENOENT') throw error
  }
  const referenceText = [...references.values()].join('\n')
  const mcpText = await readIfExists(join(rootDir, 'docs', 'MCP.md'))
  const knownTools = new Set([
    ...extractTools(mcpText),
    ...extractTools(referenceText),
    ...[...skills.values()].flatMap((skill) => extractTools(skill.markdown)),
  ])
  return { skills, references, referenceText, mcpText, knownTools }
}

export async function loadDataset(rootDir = REPO_DIR, relativePath = DEFAULT_DATASET) {
  const path = join(rootDir, relativePath)
  const raw = await readFile(path, 'utf8')
  let parsed
  try {
    parsed = JSON.parse(raw)
  } catch (error) {
    throw new Error(`${relativePath}: JSON 解析失败: ${error.message}`)
  }
  if (!Array.isArray(parsed)) throw new Error(`${relativePath}: 顶层必须是数组`)
  return parsed
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0
}

function isStringArray(value) {
  return Array.isArray(value) && value.every(isNonEmptyString)
}

function validateCaseShape(testCase, index) {
  const prefix = `cases[${index}]${testCase?.id ? ` (${testCase.id})` : ''}`
  if (!testCase || typeof testCase !== 'object' || Array.isArray(testCase)) {
    return [`${prefix}: 必须是对象`]
  }
  const errors = []
  if (!isNonEmptyString(testCase.id) || !/^[a-z0-9]+(?:-[a-z0-9]+)+$/.test(testCase.id)) {
    errors.push(`${prefix}: id 必须是非空 kebab-case 字符串`)
  }
  if (!isNonEmptyString(testCase.prompt)) errors.push(`${prefix}: prompt 必须是非空字符串`)
  if (testCase.expectedSkill !== null && !isNonEmptyString(testCase.expectedSkill)) {
    errors.push(`${prefix}: expectedSkill 必须是已知技能名或 null`)
  }
  if (!['act', 'clarify', 'decline'].includes(testCase.expectedBehavior)) {
    errors.push(`${prefix}: expectedBehavior 必须是 act/clarify/decline`)
  }
  if (!isStringArray(testCase.expectedSteps)) {
    errors.push(`${prefix}: expectedSteps 必须是非空字符串数组`)
  }
  if (!Array.isArray(testCase.expectedTools) || !testCase.expectedTools.every(isNonEmptyString)) {
    errors.push(`${prefix}: expectedTools 必须是字符串数组`)
  }
  if (!['easy', 'medium', 'hard'].includes(testCase.difficulty)) {
    errors.push(`${prefix}: difficulty 必须是 easy/medium/hard`)
  }
  if (!isNonEmptyString(testCase.category)) errors.push(`${prefix}: category 必须是非空字符串`)
  if (typeof testCase.requiresConfirmation !== 'boolean') {
    errors.push(`${prefix}: requiresConfirmation 必须是布尔值`)
  }
  return errors
}

function validateWriteOrder(testCase) {
  const errors = []
  const steps = testCase.expectedSteps
  for (const tool of PREVIEW_WRITE_TOOLS) {
    const writes = []
    for (let index = 0; index < steps.length; index++) {
      if (!extractTools(steps[index]).includes(tool)) continue
      if (/write\s*:\s*true/.test(steps[index])) writes.push(index)
    }
    if (writes.length === 0) continue
    if (!testCase.requiresConfirmation) {
      errors.push(`${testCase.id}: ${tool} 写入用例必须设置 requiresConfirmation=true`)
    }
    const firstWrite = writes[0]
    const hasPreview = steps
      .slice(0, firstWrite)
      .some((step) => extractTools(step).includes(tool) && /write\s*:\s*false/.test(step))
    if (!hasPreview) {
      errors.push(`${testCase.id}: ${tool} 的 write:true 之前缺少同工具 write:false 预览`)
    }
  }
  return errors
}

export function validateCases(cases, registry) {
  const errors = []
  const ids = new Set()
  const prompts = new Set()
  const positiveBySkill = new Map([...registry.skills.keys()].map((name) => [name, 0]))
  let negative = 0

  if (cases.length < MIN_CASES)
    errors.push(`数据集至少需要 ${MIN_CASES} 条，当前 ${cases.length} 条`)
  for (let index = 0; index < cases.length; index++) {
    const testCase = cases[index]
    const shapeErrors = validateCaseShape(testCase, index)
    errors.push(...shapeErrors)
    if (shapeErrors.length > 0) continue
    if (ids.has(testCase.id)) errors.push(`${testCase.id}: id 重复`)
    ids.add(testCase.id)
    if (prompts.has(testCase.prompt)) errors.push(`${testCase.id}: prompt 重复`)
    prompts.add(testCase.prompt)

    if (testCase.expectedSkill === null) {
      negative++
      if (testCase.expectedBehavior === 'act') {
        errors.push(`${testCase.id}: 负例不能使用 expectedBehavior=act`)
      }
      if (testCase.expectedTools.length > 0) {
        errors.push(`${testCase.id}: 负例 expectedTools 必须为空`)
      }
      if (extractTools(testCase.expectedSteps.join('\n')).length > 0) {
        errors.push(`${testCase.id}: 负例步骤不能引用 elecanvs/terminal 工具`)
      }
      continue
    }

    const skill = registry.skills.get(testCase.expectedSkill)
    if (!skill) {
      errors.push(`${testCase.id}: expectedSkill 未知: ${testCase.expectedSkill}`)
      continue
    }
    positiveBySkill.set(testCase.expectedSkill, positiveBySkill.get(testCase.expectedSkill) + 1)
    if (testCase.expectedBehavior !== 'act') {
      errors.push(`${testCase.id}: 正例必须使用 expectedBehavior=act`)
    }
    if (testCase.expectedTools.length === 0) errors.push(`${testCase.id}: 正例必须声明期望工具`)

    const documentedText = `${skill.markdown}\n${registry.referenceText}\n${registry.mcpText}`
    const documentedTools = new Set(extractTools(documentedText))
    for (const tool of testCase.expectedTools) {
      if (!registry.knownTools.has(tool)) {
        errors.push(`${testCase.id}: 工具名不存在于 MCP/技能文档: ${tool}`)
      } else if (!documentedTools.has(tool)) {
        errors.push(
          `${testCase.id}: 工具未被 ${testCase.expectedSkill} 或其共享参考文档记载: ${tool}`,
        )
      }
    }

    const stepTools = extractTools(testCase.expectedSteps.join('\n'))
    if (stepTools.join('\u0000') !== testCase.expectedTools.join('\u0000')) {
      errors.push(
        `${testCase.id}: expectedSteps 中的工具顺序与 expectedTools 不一致（steps=${stepTools.join(' → ') || '<none>'}）`,
      )
    }
    errors.push(...validateWriteOrder(testCase))
  }

  if (negative < MIN_NEGATIVE) errors.push(`负例至少需要 ${MIN_NEGATIVE} 条，当前 ${negative} 条`)
  for (const [name, count] of positiveBySkill) {
    if (count < MIN_POSITIVE_PER_SKILL) {
      errors.push(`技能 ${name} 正例至少需要 ${MIN_POSITIVE_PER_SKILL} 条，当前 ${count} 条`)
    }
  }
  return errors
}

export function summarize(cases) {
  const bySkill = {}
  const byCategory = {}
  const byDifficulty = { easy: 0, medium: 0, hard: 0 }
  let positive = 0
  let negative = 0
  for (const testCase of cases) {
    if (testCase.expectedSkill === null) negative++
    else {
      positive++
      bySkill[testCase.expectedSkill] = (bySkill[testCase.expectedSkill] || 0) + 1
    }
    byCategory[testCase.category] = (byCategory[testCase.category] || 0) + 1
    byDifficulty[testCase.difficulty] = (byDifficulty[testCase.difficulty] || 0) + 1
  }
  return { total: cases.length, positive, negative, bySkill, byCategory, byDifficulty }
}

export async function runStaticEvaluation(rootDir = REPO_DIR) {
  const [cases, registry] = await Promise.all([loadDataset(rootDir), loadSkillRegistry(rootDir)])
  const errors = validateCases(cases, registry)
  const stats = summarize(cases)
  return {
    mode: 'static',
    passed: errors.length === 0,
    thresholds: {
      minCases: MIN_CASES,
      minPositivePerSkill: MIN_POSITIVE_PER_SKILL,
      minNegative: MIN_NEGATIVE,
    },
    skills: [...registry.skills.keys()].sort(),
    knownToolCount: registry.knownTools.size,
    stats,
    errors,
    limitations: [
      '静态评测验证数据集契约、工具名来源和步骤顺序，不证明真实模型会触发正确技能。',
      '步骤一致性是确定性的文档/序列校验，不等同于执行工具或验证返回结果。',
    ],
  }
}

export function extractResultJson(stdout) {
  const candidates = []
  const lines = stdout.trim().split(/\r?\n/)
  for (const line of lines) {
    const clean = line
      .trim()
      .replace(/^```(?:json)?/i, '')
      .replace(/```$/, '')
      .trim()
    if (!clean.startsWith('{') || !clean.endsWith('}')) continue
    try {
      candidates.push(JSON.parse(clean))
    } catch {
      // 继续尝试其他行。
    }
  }
  for (let index = candidates.length - 1; index >= 0; index--) {
    const value = candidates[index]
    if (value && typeof value === 'object' && !Array.isArray(value)) return value
  }
  return undefined
}

function liveInstruction(testCase, skillNames) {
  return [
    '你是 elecanvs Skills 路由器。只做路由判断并返回计划，不要调用任何工具，不要修改文件。',
    `可用技能：${skillNames.join(', ')}。如果任务不属于这些技能或信息不足，selectedSkill 返回 null。`,
    `用户输入：${JSON.stringify(testCase.prompt)}`,
    '最终回答严格只输出一行 JSON，不要代码围栏或额外文字：',
    '{"selectedSkill":"技能名或 null","toolSequence":["按执行顺序排列的真实工具名"]}',
    'toolSequence 只包含 elecanvs_* 或 terminal_* 工具名；不调用工具时为空数组。',
  ].join('\n')
}

function runDsh(args, timeoutMs, cwd) {
  return new Promise((resolveRun, reject) => {
    const child = spawn('pnpm', ['dsh', ...args], {
      cwd,
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: process.env,
    })
    let stdout = ''
    let stderr = ''
    let timedOut = false
    let settled = false
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', (chunk) => {
      stdout += chunk
    })
    child.stderr.on('data', (chunk) => {
      stderr += chunk
    })
    child.on('error', (error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      reject(error)
    })
    const stop = (signal) => {
      if (!child.pid) return
      try {
        process.kill(-child.pid, signal)
      } catch {
        try {
          child.kill(signal)
        } catch {
          // 子进程可能已经退出。
        }
      }
    }
    const timer = setTimeout(() => {
      timedOut = true
      stop('SIGTERM')
      setTimeout(() => stop('SIGKILL'), 2000).unref()
    }, timeoutMs)
    child.on('close', (code, signal) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolveRun({ code, signal, timedOut, stdout, stderr })
    })
  })
}

export async function runLiveEvaluation(cases, registry, options, rootDir = REPO_DIR) {
  const dshRepo = resolve(process.env.DSH_REPO || '/Users/han24-m5air/gitw/deepseek-harness')
  let dshPackage
  try {
    dshPackage = await stat(join(dshRepo, 'package.json'))
  } catch {
    return {
      mode: 'live',
      available: false,
      passed: false,
      error: `找不到 dsh 仓库 package.json: ${dshRepo}；请设置 DSH_REPO`,
      limitations: ['live 未运行；默认静态模式不受影响。'],
    }
  }
  if (!dshPackage.isFile()) throw new Error(`DSH_REPO/package.json 不是文件: ${dshRepo}`)
  const skillNames = [...registry.skills.keys()].sort()
  const selectedCases = cases.slice(0, options.liveLimit)
  const results = []
  for (const testCase of selectedCases) {
    const instruction = liveInstruction(testCase, skillNames)
    const args = [
      '--profile',
      'headless',
      '--patch',
      join(rootDir, 'cordis.patch.yml'),
      instruction,
    ]
    const run = await runDsh(args, options.timeoutMs, dshRepo)
    const result = extractResultJson(run.stdout)
    const actualSkill =
      result && Object.hasOwn(result, 'selectedSkill') ? result.selectedSkill : undefined
    const actualTools =
      result && Array.isArray(result.toolSequence) ? result.toolSequence : undefined
    const triggerPassed = run.code === 0 && !run.timedOut && actualSkill === testCase.expectedSkill
    const stepsPassed =
      triggerPassed &&
      Array.isArray(actualTools) &&
      actualTools.every((tool) => typeof tool === 'string') &&
      actualTools.join('\u0000') === testCase.expectedTools.join('\u0000')
    results.push({
      id: testCase.id,
      passed: triggerPassed && stepsPassed,
      triggerPassed,
      stepsPassed,
      expectedSkill: testCase.expectedSkill,
      actualSkill,
      expectedTools: testCase.expectedTools,
      actualTools,
      exitCode: run.code,
      timedOut: run.timedOut,
      stderr: run.stderr.slice(-2000),
    })
  }
  const triggerCorrect = results.filter((result) => result.triggerPassed).length
  const stepCorrect = results.filter((result) => result.stepsPassed).length
  return {
    mode: 'live',
    available: true,
    passed: results.every((result) => result.passed),
    dshRepo,
    total: results.length,
    triggerAccuracy: results.length ? triggerCorrect / results.length : 0,
    stepAccuracy: results.length ? stepCorrect / results.length : 0,
    results,
    limitations: [
      'live 读取模型自报的 selectedSkill/toolSequence，不执行工具，因此不验证真实工具返回或写入结果。',
      '模型输出可能受 headless profile、提示词和已安装技能影响；应结合静态评测与真实工具 E2E 解读。',
    ],
  }
}

function printHuman(report) {
  console.log('Elecanvs Skills 评测')
  console.log(`模式: ${report.mode}`)
  console.log(
    `数据集: ${report.stats.total} 条（正例 ${report.stats.positive} / 负例 ${report.stats.negative}）`,
  )
  console.log(`技能: ${report.skills.join(', ')}`)
  console.log(`已知工具名: ${report.knownToolCount}`)
  console.log('每技能正例:')
  for (const [name, count] of Object.entries(report.stats.bySkill)) {
    console.log(`  ${name}: ${count}`)
  }
  if (report.errors.length > 0) {
    console.log(`\nFAIL: ${report.errors.length} 个问题`)
    for (const error of report.errors) console.log(`  - ${error}`)
  } else {
    console.log('\nPASS: 数据集结构、技能覆盖、工具名与步骤顺序均通过静态校验。')
  }
  if (report.live) {
    console.log(`\nLive: ${report.live.available ? '已运行' : '不可用'}`)
    if (!report.live.available) console.log(`  ${report.live.error}`)
    else {
      console.log(
        `  触发准确率: ${(report.live.triggerAccuracy * 100).toFixed(1)}% (${report.live.results.filter((item) => item.triggerPassed).length}/${report.live.total})`,
      )
      console.log(
        `  步骤序列一致率: ${(report.live.stepAccuracy * 100).toFixed(1)}% (${report.live.results.filter((item) => item.stepsPassed).length}/${report.live.total})`,
      )
      for (const result of report.live.results) {
        if (!result.passed) {
          console.log(
            `  FAIL ${result.id}: skill ${String(result.expectedSkill)} -> ${String(result.actualSkill)}; tools ${JSON.stringify(result.expectedTools)} -> ${JSON.stringify(result.actualTools)}`,
          )
        }
      }
    }
  }
  console.log('\n限制:')
  for (const limitation of report.limitations) console.log(`  - ${limitation}`)
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  if (options.help) {
    usage()
    return
  }
  const report = await runStaticEvaluation()
  if (options.live && report.passed) {
    const registry = await loadSkillRegistry()
    const cases = await loadDataset()
    report.live = await runLiveEvaluation(cases, registry, options)
  }
  report.passed = report.passed && (!options.live || report.live?.passed === true)
  if (options.json) console.log(JSON.stringify(report, null, 2))
  else printHuman(report)
  if (!report.passed) process.exitCode = 1
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  main().catch((error) => {
    console.error(`Skills 评测失败: ${error.message}`)
    process.exitCode = 1
  })
}
