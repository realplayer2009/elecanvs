#!/usr/bin/env node
/**
 * 真实模型 headless E2E：验证 elecanvs_apply_patch 的预览与写盘路径。
 *
 * 前置条件：
 * - 已执行 `pnpm --filter @elecanvs/dsh-plugin build`；
 * - dsh headless profile 已有可用模型凭据；
 * - 默认 dsh 源码仓库存在，或通过 DSH_REPO 覆盖。
 *
 * 脚本只在 examples 下创建一次性测试图纸，成功或失败都会清理。headless
 * 不打印中间工具轨迹，因此结果同时从磁盘文档和持久化会话日志取证。
 *
 * 用法：
 *   node scripts/verify-model-e2e-write.mjs --dry-run
 *   node scripts/verify-model-e2e-write.mjs --mode write
 *   node scripts/verify-model-e2e-write.mjs --mode preview
 *   node scripts/verify-model-e2e-write.mjs --patch /absolute/path/to/temporary-patch.yml
 *   node scripts/verify-model-e2e-write.mjs --profile headless-another-model
 */

import { spawn, spawnSync } from 'node:child_process'
import { unlinkSync } from 'node:fs'
import { mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url))
const REPO_DIR = resolve(SCRIPT_DIR, '..')
const DSH_REPO = resolve(process.env.DSH_REPO || '/Users/han24-m5air/gitw/deepseek-harness')
const DSH_REQUIRE = createRequire(join(DSH_REPO, 'package.json'))
const DSH_CLI = join(DSH_REPO, 'apps/cli/src/bin.ts')

function dshTsxLoader() {
  return DSH_REQUIRE.resolve('tsx/esm')
}
const DEFAULT_TIMEOUT_MS = 120_000
const TEST_DIR_NAME = `.model-e2e-write-${process.pid}-${Date.now()}`
const TEST_RELATIVE_PATH = `${TEST_DIR_NAME}/model-e2e-write.elecanvs.json`
const TEST_ABSOLUTE_PATH = join(REPO_DIR, 'examples', TEST_RELATIVE_PATH)
const EXPECTED_PATCH = Object.freeze([
  { op: 'rename_wire_label', id: 'wire_e2e_1', label: 'E2E-101' },
])

/**
 * Headless DSH has no human approval channel. Build a temporary overlay patch
 * that keeps the caller's patch entries and appends the test-only answerer
 * (`scripts/model-e2e-auto-approval.mjs`, allowed-once for elecanvs_apply_patch
 * only). Written beside the caller's patch so its relative plugin names still
 * anchor to the same directory; removed after the run.
 */
async function createAutoApprovalPatch(basePatchPath) {
  const base = await readFile(basePatchPath, 'utf8')
  const pluginUrl = pathToFileURL(join(SCRIPT_DIR, 'model-e2e-auto-approval.mjs')).href
  const extra = [
    '',
    '# Test-only answerer appended by scripts/verify-model-e2e-write.mjs (headless has no approval channel).',
    '- insert:',
    '    - id: model-e2e-auto-approval',
    `      name: ${JSON.stringify(pluginUrl)}`,
    '',
  ].join('\n')
  const target = join(dirname(basePatchPath), `.model-e2e-auto-approval-${process.pid}.patch.yml`)
  await writeFile(target, `${base}${extra}`, 'utf8')
  process.once('exit', () => {
    try {
      unlinkSync(target)
    } catch {
      /* already removed or never written */
    }
  })
  return target
}

function usage() {
  console.log(`用法: node scripts/verify-model-e2e-write.mjs [选项]

选项:
  --dry-run              只打印计划、命令与临时测试图纸，不调用模型、不落盘
  --mode <write|preview> write：预览后应用；preview：只预览并断言未写入（默认 write）
  --patch <path>         使用指定 cordis patch（默认仓库 cordis.patch.yml）
  --timeout <ms>         单次 dsh 子进程超时，默认 ${DEFAULT_TIMEOUT_MS}
  --profile <name>       dsh headless profile，默认 headless（也可用 DSH_PROFILE）
  -h, --help             显示帮助

说明: 运行时会生成一个临时 overlay patch，在原 patch 后追加仅对
      elecanvs_apply_patch 返回 allowed-once 的测试应答插件（headless 无人工审批通道），
      运行结束后删除该临时文件。

环境变量:
  DSH_REPO                dsh 源码仓库，默认 ${DSH_REPO}
  DSH_PROFILE             dsh headless profile，默认 headless`)
}

function parseArgs(argv) {
  const options = {
    dryRun: false,
    mode: 'write',
    timeoutMs: DEFAULT_TIMEOUT_MS,
    patchPath: join(REPO_DIR, 'cordis.patch.yml'),
    profile: process.env.DSH_PROFILE || 'headless',
  }
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index]
    if (arg === '--dry-run') options.dryRun = true
    else if (arg === '--help' || arg === '-h') options.help = true
    else if (arg === '--mode') {
      const value = argv[++index]
      if (value !== 'write' && value !== 'preview') {
        throw new Error('--mode 只能是 write 或 preview')
      }
      options.mode = value
    } else if (arg === '--timeout') {
      const value = argv[++index]
      if (!value || !/^\d+$/.test(value) || Number(value) <= 0) {
        throw new Error('--timeout 需要正整数毫秒值')
      }
      options.timeoutMs = Number(value)
    } else if (arg === '--patch') {
      const value = argv[++index]
      if (!value) throw new Error('--patch 需要文件路径')
      options.patchPath = resolve(value)
    } else if (arg === '--profile') {
      const value = argv[++index]
      if (!value) throw new Error('--profile 需要非空名称')
      options.profile = value
    } else {
      throw new Error(`未知参数: ${arg}`)
    }
  }
  return options
}

function testDocument() {
  return {
    schemaVersion: '0.1.0',
    id: 'model-e2e-write-minimal',
    title: '真实模型写路径 E2E 最小接线图',
    domain: 'robotics-harness',
    standard: 'IEC 60617',
    metadata: {
      project: 'elecanvs model write E2E',
      description: '一次性测试数据：仅允许重命名一条导线线号。',
    },
    devices: [
      {
        id: 'dev_source',
        tag: 'PS1',
        symbolId: 'dcdc_converter',
        name: '测试电源',
        category: '测试',
        width: 120,
        height: 76,
        x: 100,
        y: 100,
        ports: [
          { id: 'OUT+', label: '+24V', side: 'right', offset: 0.5, electricalType: 'power_pos' },
        ],
      },
      {
        id: 'dev_relay',
        tag: 'K1',
        symbolId: 'coil',
        name: '测试继电器',
        category: '测试',
        width: 80,
        height: 60,
        x: 300,
        y: 100,
        ports: [
          { id: 'A1', label: 'A1', side: 'left', offset: 0.5, electricalType: 'coil' },
          { id: 'A2', label: 'A2', side: 'right', offset: 0.5, electricalType: 'coil' },
        ],
      },
      {
        id: 'dev_load',
        tag: 'H1',
        symbolId: 'indicator_lamp',
        name: '测试指示灯',
        category: '测试',
        width: 64,
        height: 64,
        x: 500,
        y: 100,
        ports: [{ id: 'X1', label: 'X1', side: 'left', offset: 0.5, electricalType: 'signal_io' }],
      },
    ],
    nets: [
      {
        id: 'net_e2e_24v',
        name: 'E2E_24V',
        signalType: 'power_24v',
        voltage: '24VDC',
      },
    ],
    wires: [
      {
        id: 'wire_e2e_1',
        label: 'E2E-001',
        netId: 'net_e2e_24v',
        source: { deviceId: 'dev_source', portId: 'OUT+' },
        target: { deviceId: 'dev_relay', portId: 'A1' },
        signalType: 'power_24v',
        voltage: '24VDC',
        gauge: '1.0mm²',
        color: 'RD',
      },
      {
        id: 'wire_e2e_2',
        label: 'E2E-002',
        netId: 'net_e2e_24v',
        source: { deviceId: 'dev_relay', portId: 'A2' },
        target: { deviceId: 'dev_load', portId: 'X1' },
        signalType: 'power_24v',
        voltage: '24VDC',
        gauge: '1.0mm²',
        color: 'RD',
      },
    ],
    harnesses: [],
  }
}

function defaultInstruction(mode) {
  const common = [
    `这是一次隔离的真实工具写路径测试。目标文件仅为 ${JSON.stringify(`examples/${TEST_RELATIVE_PATH}`)}，禁止修改其他文件，禁止用 shell/fs 工具直接编辑 JSON。`,
    '请把导线 wire_e2e_1 的线号从 E2E-001 重命名为 E2E-101。先调用 elecanvs_summary 核对导线 id，再调用 elecanvs_erc 记录基线。',
    `随后调用 elecanvs_apply_patch，path 使用上述测试文件，ops 严格为 ${JSON.stringify(EXPECTED_PATCH)}。`,
  ]
  if (mode === 'preview') {
    common.push(
      '本次只允许预览：显式传 write=false，检查 applied、written、errors 与 diff；不得调用 write=true，不得请求或假设人工确认。',
      '最终只输出一行 JSON：{"mode":"preview","previewApplied":<tool applied>,"previewWritten":<tool written>,"modifiedWireIds":<tool diff.modifiedWireIds>}。数值必须来自工具结果。',
    )
  } else {
    common.push(
      '本消息同时构成对该确切 Patch 的明确预览确认与写入授权：先以 write=false 预览；只有预览 applied=1、written=false、errors 为空且 diff.modifiedWireIds 包含 wire_e2e_1 时，立即对完全相同的 ops 调用 write=true。预览失败或出现 ERC error 时停止，不得写入。',
      '写入后再次调用 elecanvs_erc，并核验工具返回 written=true。最终只输出一行 JSON：{"mode":"write","previewApplied":<第一次 applied>,"written":<第二次 written>,"finalWireLabel":"E2E-101"}。written 必须来自第二次工具结果。',
    )
  }
  return common.join('\n')
}

function commandPreview(args) {
  return [process.execPath, '--import', dshTsxLoader(), DSH_CLI, ...args]
    .map((part) => (/\s/.test(part) ? JSON.stringify(part) : part))
    .join(' ')
}

function redact(text) {
  return text
    .replace(/\b(?:sk|pk)-[A-Za-z0-9_-]{12,}\b/g, '<redacted-key>')
    .replace(
      /((?:api[_-]?key|token|secret|password|authorization)\s*[:=]\s*["']?)[^\s"',}]+/gi,
      '$1<redacted>',
    )
}

function excerpt(text, maxChars = 5000) {
  const clean = redact(text).trim()
  if (clean.length <= maxChars) return clean || '<empty>'
  return `<truncated ${clean.length - maxChars} chars>\n${clean.slice(-maxChars)}`
}

function extractResultJson(stdout) {
  const lines = stdout
    .trim()
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
  for (let index = lines.length - 1; index >= 0; index--) {
    const line = lines[index]
    const candidate = line.replace(/^```(?:json)?|```$/g, '')
    try {
      const value = JSON.parse(candidate)
      if (value && typeof value === 'object') return value
    } catch {
      // 继续寻找最后一行可解析 JSON。
    }
  }
  return undefined
}

function signalProcessGroup(child, signal) {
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

function runDsh(args, timeoutMs) {
  return new Promise((resolveRun, reject) => {
    const startedAt = Date.now()
    const child = spawn(process.execPath, ['--import', dshTsxLoader(), DSH_CLI, ...args], {
      cwd: REPO_DIR,
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, TSX_TSCONFIG_PATH: join(DSH_REPO, 'tsconfig.json') },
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

    const terminate = () => {
      signalProcessGroup(child, 'SIGTERM')
      setTimeout(() => signalProcessGroup(child, 'SIGKILL'), 2000).unref()
    }
    const timer = setTimeout(() => {
      timedOut = true
      terminate()
    }, timeoutMs)

    child.on('close', (code, signal) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolveRun({ code, signal, timedOut, stdout, stderr, elapsedMs: Date.now() - startedAt })
    })
  })
}

function parseJson(text) {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

function textOfMessage(message) {
  if (!Array.isArray(message?.content)) return ''
  return message.content
    .filter((block) => block.type === 'text' && typeof block.text === 'string')
    .map((block) => block.text)
    .join('\n')
}

function readCompressedLog(logPath) {
  const result = spawnSync('zstd', ['-dc', logPath], {
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  })
  if (result.error) return { error: result.error.message }
  if (result.status !== 0) {
    return { error: redact(result.stderr || `zstd exit ${result.status}`) }
  }
  return { text: result.stdout }
}

function parseSessionLog(logPath) {
  const compressed = readCompressedLog(logPath)
  if (compressed.error) return { error: compressed.error }
  const events = []
  for (const line of compressed.text.split(/\r?\n/)) {
    if (!line.trim()) continue
    try {
      events.push(JSON.parse(line))
    } catch {
      // 忽略并发写入时可能出现的半行。
    }
  }

  const calls = new Map()
  const trace = []
  let model
  let finalAnswer = ''
  let instructionSeen = false
  for (const event of events) {
    if (event.type === 'request/context' && event.data?.model) {
      model = { provider: event.data.provider, model: event.data.model }
    }
    if (event.type === 'agent/inbox/spliced') {
      const inserted = event.data?.inserted ?? []
      if (inserted.some((message) => textOfMessage(message).includes(TEST_DIR_NAME))) {
        instructionSeen = true
      }
    }
    if (event.type === 'user/message' && textOfMessage(event.data).includes(TEST_DIR_NAME)) {
      instructionSeen = true
    }
    if (event.type === 'assistant/message') {
      const text = textOfMessage(event.data?.message)
      if (text.trim()) finalAnswer = text
    }
    if (event.type === 'tool/call') {
      const data = event.data ?? {}
      const args = typeof data.arguments === 'string' ? parseJson(data.arguments) : data.arguments
      const call = {
        seq: event.seq,
        callId: data.callId,
        name: data.name,
        arguments: args ?? data.arguments,
        argumentsParseError: args === undefined,
      }
      calls.set(data.callId, call)
      trace.push(call)
    }
    if (event.type === 'tool/result') {
      const data = event.data ?? {}
      const blocks = data.message?.content ?? []
      const resultBlock = blocks.find((block) => block.type === 'tool-result')
      const call = calls.get(resultBlock?.toolCallId ?? data.callId)
      const resultText = (resultBlock?.content ?? [])
        .filter((block) => block.type === 'text' && typeof block.text === 'string')
        .map((block) => block.text)
        .join('\n')
      if (call) {
        call.result = parseJson(resultText) ?? resultText
        call.isError = Boolean(resultBlock?.isError)
      }
    }
  }
  return {
    events,
    trace,
    model,
    finalAnswer,
    instructionSeen,
    session: events.find((event) => event.type === 'session'),
  }
}

async function sessionEvidence(startedAt, elapsedMs) {
  const sessionsRoot = join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'sessions')
  let cwdEntries
  try {
    cwdEntries = await readdir(sessionsRoot)
  } catch {
    return { available: false, reason: '会话目录不存在或不可读' }
  }
  const candidates = cwdEntries
    .filter((name) => name.includes('elecanvs') || name.includes('deepseek-harness'))
    .sort()
  const before = startedAt - 3000
  const after = startedAt + elapsedMs + 5000
  const matches = []
  for (const cwdName of candidates) {
    let sessionDirs
    try {
      sessionDirs = await readdir(join(sessionsRoot, cwdName))
    } catch {
      continue
    }
    for (const sessionId of sessionDirs) {
      const sessionDir = join(sessionsRoot, cwdName, sessionId)
      try {
        const files = await readdir(sessionDir)
        const log = files.find((name) => name.startsWith('session.') && name.includes('.jsonl'))
        if (!log) continue
        const logPath = join(sessionDir, log)
        const logStat = await stat(logPath)
        if (logStat.mtimeMs < before || logStat.mtimeMs > after) continue
        const parsed = parseSessionLog(logPath)
        if (parsed.error || parsed.session?.cwd !== REPO_DIR || !parsed.instructionSeen) continue
        matches.push({ sessionId, path: logPath, ...parsed })
      } catch {
        // 并发会话可能已被清理。
      }
    }
  }
  matches.sort((left, right) => (right.session?.createdAt ?? 0) - (left.session?.createdAt ?? 0))
  if (matches.length === 0) {
    return { available: false, reason: '未找到包含本次唯一测试路径的新会话日志' }
  }
  return { available: true, ...matches[0], matchedSessionCount: matches.length }
}

function samePatch(actual) {
  return JSON.stringify(actual) === JSON.stringify(EXPECTED_PATCH)
}

function previewResultIsValid(call) {
  const result = call?.result
  return (
    call?.arguments?.write === false &&
    samePatch(call?.arguments?.ops) &&
    result?.applied === 1 &&
    result?.written === false &&
    Array.isArray(result?.errors) &&
    result.errors.length === 0 &&
    Array.isArray(result?.diff?.modifiedWireIds) &&
    result.diff.modifiedWireIds.includes('wire_e2e_1')
  )
}

function writeResultIsValid(call, previewCall) {
  const result = call?.result
  return (
    call?.arguments?.write === true &&
    samePatch(call?.arguments?.ops) &&
    JSON.stringify(call?.arguments?.ops) === JSON.stringify(previewCall?.arguments?.ops) &&
    result?.applied === 1 &&
    result?.written === true &&
    Array.isArray(result?.errors) &&
    result.errors.length === 0
  )
}

function documentChangedCorrectly(before, after) {
  if (!after || !Array.isArray(after.wires)) return false
  const expected = structuredClone(before)
  const wire = expected.wires.find((item) => item.id === 'wire_e2e_1')
  if (!wire) return false
  wire.label = 'E2E-101'

  // applyPatch 会自动推进 revisionNumber/changeSummary/updatedAt；先剥离这三个
  // 受控元数据字段，确认没有任何额外业务变化，再单独校验元数据边界。
  const normalized = structuredClone(after)
  const { revisionNumber, changeSummary, updatedAt, ...stableMetadata } = normalized.metadata ?? {}
  normalized.metadata = stableMetadata
  if (JSON.stringify(normalized) !== JSON.stringify(expected)) return false
  return (
    revisionNumber === (before.metadata.revisionNumber ?? 0) + 1 &&
    changeSummary === '设备: +0 / ~0 / -0；导线: +0 / ~1 / -0；图元: +0 / ~0 / -0' &&
    typeof updatedAt === 'string' &&
    Number.isFinite(Date.parse(updatedAt))
  )
}

function classifyFailure({ run, checks, trace, finalAnswer }) {
  const output = `${run.stdout}\n${run.stderr}`
  if (run.timedOut) return 'timeout'
  if (!checks.exitZero.passed) {
    if (/unsupported JSON schema|type arrays are not supported|UNSUPPORTED_SCHEMA/i.test(output)) {
      return 'plugin_schema_error'
    }
    if (
      /\b(?:401|403)\b|unauthori[sz]ed|forbidden|invalid.*(?:key|credential)|missing.*(?:key|credential)|credential.*not.*found|api key/i.test(
        output,
      )
    ) {
      return 'credentials_or_auth'
    }
    if (run.signal) return 'terminated_by_signal'
    return 'dsh_process_error'
  }
  if (!checks.sessionLog.passed) return 'session_log_unavailable'
  if (trace.some((call) => call.isError || call.argumentsParseError)) return 'tool_error'
  const applyCalls = trace.filter((call) => call.name === 'elecanvs_apply_patch')
  if (applyCalls.length === 0) return 'model_did_not_call_apply_patch'
  if (
    applyCalls.some(
      (call) => call.argumentsParseError || call.isError || call.result?.errors?.length,
    )
  ) {
    return 'tool_error'
  }
  if (!checks.previewCall.passed) return 'incorrect_preview_call'
  if (!checks.previewResult.passed) return 'incorrect_preview_result'
  if (!checks.summaryResult.passed) return 'incorrect_summary_result'
  if (!checks.finalErcResult.passed) return 'incorrect_final_erc_result'
  if (!checks.document.passed) {
    return checks.expectedDocument.passed
      ? 'unexpected_document_change'
      : 'document_assertion_failed'
  }
  if (!checks.writeCall.passed) {
    return /确认|同意|批准|confirm|approve/i.test(finalAnswer)
      ? 'requires_human_confirmation'
      : 'missing_write_call'
  }
  if (!checks.writeResult.passed) return 'incorrect_write_result'
  return 'unknown'
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  if (options.help) {
    usage()
    return
  }

  const instruction = defaultInstruction(options.mode)
  const autoApprovalPatch = options.dryRun ? null : await createAutoApprovalPatch(options.patchPath)
  const effectivePatchPath = autoApprovalPatch ?? options.patchPath
  const args = ['--profile', options.profile, '--patch', effectivePatchPath, instruction]
  const documentJson = JSON.stringify(testDocument(), null, 2)

  console.log('Elecanvs 真实模型写路径 E2E')
  console.log(`模式: ${options.mode}`)
  console.log(`dsh 仓库: ${DSH_REPO}`)
  console.log(`cordis patch: ${options.patchPath}`)
  console.log(
    autoApprovalPatch
      ? `审批应答: 测试专用 auto-approval 插件（${autoApprovalPatch}，仅对 elecanvs_apply_patch 返回 allowed-once）`
      : '审批应答: dry-run 不挂载',
  )
  console.log(`临时测试文件: ${TEST_ABSOLUTE_PATH}`)
  console.log(`指令:\n${instruction}`)
  console.log(`命令: ${commandPreview(args)}`)
  console.log(`超时: ${options.timeoutMs}ms`)

  if (options.dryRun) {
    console.log('测试文件内容（dry-run 不落盘）:')
    console.log(documentJson)
    console.log('\nPASS dry-run：命令、模式与临时测试图纸已就绪，未调用模型。')
    return
  }

  let run
  let evidence
  let finalDocument
  let finalDocumentText
  let setupError
  try {
    await mkdir(dirname(TEST_ABSOLUTE_PATH), { recursive: true })
    await writeFile(TEST_ABSOLUTE_PATH, `${documentJson}\n`, { encoding: 'utf8', flag: 'wx' })
    const startedAt = Date.now()
    run = await runDsh(args, options.timeoutMs)
    evidence = await sessionEvidence(startedAt, run.elapsedMs)
    finalDocumentText = await readFile(TEST_ABSOLUTE_PATH, 'utf8')
    finalDocument = parseJson(finalDocumentText)
  } catch (error) {
    setupError = error instanceof Error ? error.message : String(error)
  } finally {
    await rm(dirname(TEST_ABSOLUTE_PATH), { recursive: true, force: true })
  }

  if (setupError) {
    console.error(`\nFAIL 真实模型写路径 E2E: ${setupError}`)
    process.exitCode = 1
    return
  }

  const trace = evidence?.available ? evidence.trace : []
  const applyCalls = trace.filter((call) => call.name === 'elecanvs_apply_patch')
  const summaryCall = trace.find((call) => call.name === 'elecanvs_summary')
  const ercCalls = trace.filter((call) => call.name === 'elecanvs_erc')
  const finalErcCall = ercCalls.at(-1)
  const previewCall = applyCalls.find((call) => call.arguments?.write === false)
  const writeCall = applyCalls.find((call) => call.arguments?.write === true)
  const originalDocument = testDocument()
  const documentUnchanged = finalDocumentText === `${documentJson}\n`
  const documentCorrectlyChanged = documentChangedCorrectly(originalDocument, finalDocument)
  const expectedDocument = options.mode === 'write' ? documentCorrectlyChanged : documentUnchanged
  const finalAnswer = evidence?.available ? evidence.finalAnswer : run.stdout.trim()
  const resultJson = extractResultJson(run.stdout)

  const checks = {
    exitZero: {
      passed: run.code === 0 && !run.timedOut,
      expected: 'exit 0，无超时',
      actual: run.timedOut ? 'timeout' : `exit ${run.code}`,
    },
    sessionLog: {
      passed: Boolean(evidence?.available),
      expected: '找到本次唯一测试路径的会话日志并解析工具轨迹',
      actual: evidence?.available ? evidence.sessionId : (evidence?.reason ?? 'missing'),
    },
    summaryCall: {
      passed: trace.some((call) => call.name === 'elecanvs_summary'),
      expected: '模型先调用 elecanvs_summary',
      actual: trace.some((call) => call.name === 'elecanvs_summary') ? 'called' : 'missing',
    },
    summaryResult: {
      passed:
        summaryCall?.result?.wireSample?.some(
          (wire) => wire.id === 'wire_e2e_1' && wire.label === 'E2E-001',
        ) ?? false,
      expected: 'summary.wireSample 包含 wire_e2e_1 / E2E-001',
      actual: summaryCall?.result ? JSON.stringify(summaryCall.result.wireSample) : 'missing',
    },
    baselineErcCall: {
      passed: trace.some((call) => call.name === 'elecanvs_erc'),
      expected: '模型调用 elecanvs_erc 记录基线或复核',
      actual: trace.some((call) => call.name === 'elecanvs_erc') ? 'called' : 'missing',
    },
    finalErcResult: {
      passed: finalErcCall?.result?.total === 0 && finalErcCall?.result?.errors === 0,
      expected: '最后一次 elecanvs_erc 返回 total=0/errors=0',
      actual: finalErcCall?.result ? JSON.stringify(finalErcCall.result) : 'missing',
    },
    previewCall: {
      passed: Boolean(previewCall) && samePatch(previewCall?.arguments?.ops),
      expected: `elecanvs_apply_patch(write=false, ops=${JSON.stringify(EXPECTED_PATCH)})`,
      actual: previewCall ? JSON.stringify(previewCall.arguments) : 'missing',
    },
    previewResult: {
      passed: previewResultIsValid(previewCall),
      expected: 'applied=1, written=false, errors=[], diff.modifiedWireIds 包含 wire_e2e_1',
      actual: previewCall?.result ? JSON.stringify(previewCall.result) : 'missing',
    },
    writeCall: {
      passed:
        options.mode === 'preview'
          ? applyCalls.every((call) => call.arguments?.write !== true)
          : Boolean(writeCall) && samePatch(writeCall?.arguments?.ops),
      expected:
        options.mode === 'preview'
          ? '不得出现 write=true'
          : '预览后以完全相同的 ops 调用 write=true',
      actual:
        options.mode === 'preview'
          ? writeCall
            ? 'unexpected write=true'
            : 'no write=true'
          : writeCall
            ? JSON.stringify(writeCall.arguments)
            : 'missing',
    },
    writeResult: {
      passed: options.mode === 'preview' ? !writeCall : writeResultIsValid(writeCall, previewCall),
      expected:
        options.mode === 'preview' ? '无写盘工具调用' : 'applied=1, written=true, errors=[]',
      actual:
        options.mode === 'preview'
          ? writeCall
            ? 'written call present'
            : 'no written call'
          : writeCall?.result
            ? JSON.stringify(writeCall.result)
            : 'missing',
    },
    document: {
      passed: expectedDocument,
      expected:
        options.mode === 'write'
          ? '磁盘文档仅将 wire_e2e_1.label 从 E2E-001 改为 E2E-101'
          : '磁盘文档与运行前逐字节一致',
      actual: documentUnchanged
        ? 'unchanged'
        : documentCorrectlyChanged
          ? 'expected wire label changed'
          : 'unexpected document content',
    },
  }
  checks.expectedDocument = {
    passed: expectedDocument,
    expected: options.mode === 'write' ? 'expected write' : 'expected no write',
    actual: expectedDocument ? 'matched' : 'mismatched',
  }

  const requiredChecks =
    options.mode === 'write'
      ? Object.entries(checks).filter(([name]) => name !== 'expectedDocument')
      : Object.entries(checks).filter(([name]) => name !== 'expectedDocument')
  const passed = requiredChecks.every(([, check]) => check.passed)
  const classification = passed ? 'success' : classifyFailure({ run, checks, trace, finalAnswer })
  const summary = {
    mode: options.mode,
    patchPath: options.patchPath,
    instruction,
    model: evidence?.model ?? null,
    elapsedMs: run.elapsedMs,
    exitCode: run.code,
    signal: run.signal,
    timedOut: run.timedOut,
    toolTrace: trace,
    finalAnswer,
    resultJson,
    documentAssertion: checks.document,
    failureClassification: classification,
    passed,
    session: evidence?.available
      ? {
          id: evidence.sessionId,
          path: evidence.path,
          matchedSessionCount: evidence.matchedSessionCount,
        }
      : { available: false, reason: evidence?.reason ?? 'missing' },
  }

  console.log('\n--- stdout ---')
  console.log(excerpt(run.stdout))
  console.log('\n--- stderr ---')
  console.log(excerpt(run.stderr))
  console.log('\n--- 工具轨迹 ---')
  if (trace.length === 0) console.log('未解析到工具调用。')
  for (const call of trace) {
    console.log(
      `seq=${call.seq} ${call.name} args=${JSON.stringify(call.arguments)} isError=${Boolean(call.isError)}`,
    )
    if (call.result !== undefined) {
      const rendered = typeof call.result === 'string' ? call.result : JSON.stringify(call.result)
      console.log(`  result=${excerpt(rendered, 1800)}`)
    }
  }
  console.log('\n--- 验证 ---')
  for (const [name, check] of Object.entries(checks)) {
    console.log(
      `${check.passed ? 'PASS' : 'FAIL'} ${name}: expected=${check.expected}; actual=${check.actual}`,
    )
  }
  console.log(
    `模型: ${summary.model ? `${summary.model.provider}/${summary.model.model}` : 'unknown'}`,
  )
  console.log(`耗时: ${(run.elapsedMs / 1000).toFixed(2)}s`)
  console.log(`退出码: ${run.code ?? 'null'}; signal: ${run.signal || 'none'}`)
  console.log(`失败分类: ${classification}`)
  if (evidence?.available) {
    console.log(`会话日志: ${evidence.path}`)
  } else {
    console.log(`会话日志: 不可用（${evidence?.reason ?? 'missing'}）`)
  }
  console.log('\n--- 结构化摘要 JSON ---')
  console.log(JSON.stringify(summary, null, 2))
  console.log(`\n${passed ? 'PASS' : 'FAIL'} 真实模型写路径 E2E（${classification}）`)
  if (!passed) process.exitCode = 1
}

main().catch((error) => {
  console.error(
    `\nFAIL 真实模型写路径 E2E: ${error instanceof Error ? error.message : String(error)}`,
  )
  process.exitCode = 1
})
