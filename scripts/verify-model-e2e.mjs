#!/usr/bin/env node
/**
 * 真实模型 headless E2E：让 dsh 调用 elecanvs_summary 读取一次性测试图纸。
 *
 * 前置条件：
 * - 已在本仓库执行 `pnpm run build`，使 packages/dsh-plugin/dist 可用；
 * - dsh 的 headless profile 已配置可用的模型凭据（环境变量或 dsh 凭据库）；
 * - 本机 pnpm 可执行，且默认 dsh 源码仓库存在（可用 DSH_REPO 覆盖）。
 *
 * headless 只把推理写到 stderr、把最终回答写到 stdout，不直接打印工具轨迹。
 * 因此本脚本要求模型最终输出严格的单行 JSON，并用其中的工具名与真实统计值
 * 作为结果证据；任何退出码非零、超时、格式错误或数量不符都会失败。
 *
 * 用法：
 *   node scripts/verify-model-e2e.mjs --dry-run
 *   node scripts/verify-model-e2e.mjs
 *   node scripts/verify-model-e2e.mjs --timeout 180000
 *   node scripts/verify-model-e2e.mjs --profile headless-another-model
 *   node scripts/verify-model-e2e.mjs --instruction "自定义指令"
 */

import { spawn } from 'node:child_process'
import { mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url))
const REPO_DIR = resolve(SCRIPT_DIR, '..')
const DSH_REPO = resolve(process.env.DSH_REPO || '/Users/han24-m5air/gitw/deepseek-harness')
const DSH_REQUIRE = createRequire(join(DSH_REPO, 'package.json'))
const DSH_CLI = join(DSH_REPO, 'apps/cli/src/bin.ts')

function dshTsxLoader() {
  return DSH_REQUIRE.resolve('tsx/esm')
}
const DEFAULT_TIMEOUT_MS = 180_000
const EXPECTED = Object.freeze({ deviceCount: 3, wireCount: 2, netCount: 1 })
const TEST_DIR_NAME = `.model-e2e-${process.pid}`
const TEST_RELATIVE_PATH = `${TEST_DIR_NAME}/model-e2e.elecanvs.json`
const TEST_ABSOLUTE_PATH = join(REPO_DIR, 'examples', TEST_RELATIVE_PATH)

function usage() {
  console.log(`用法: node scripts/verify-model-e2e.mjs [选项]

选项:
  --dry-run              只打印命令与测试文件，不启动模型
  --instruction <text>   覆盖默认只读指令（仍须返回规定的 JSON 结果）
  --timeout <ms>         子进程超时，默认 ${DEFAULT_TIMEOUT_MS}
  --profile <name>       dsh headless profile，默认 headless（也可用 DSH_PROFILE）
  -h, --help             显示帮助

环境变量:
  DSH_REPO                dsh 源码仓库，默认 ${DSH_REPO}
  DSH_PROFILE             dsh headless profile，默认 headless`)
}

function parseArgs(argv) {
  const options = {
    dryRun: false,
    instruction: undefined,
    timeoutMs: DEFAULT_TIMEOUT_MS,
    profile: process.env.DSH_PROFILE || 'headless',
  }
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index]
    if (arg === '--dry-run') options.dryRun = true
    else if (arg === '--help' || arg === '-h') options.help = true
    else if (arg === '--instruction') {
      const value = argv[++index]
      if (!value) throw new Error('--instruction 需要非空文本')
      options.instruction = value
    } else if (arg === '--timeout') {
      const value = argv[++index]
      if (!value || !/^\d+$/.test(value) || Number(value) <= 0) {
        throw new Error('--timeout 需要正整数毫秒值')
      }
      options.timeoutMs = Number(value)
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
    id: 'model-e2e-minimal',
    title: '真实模型 E2E 最小接线图',
    domain: 'robotics-harness',
    standard: 'IEC 60617',
    metadata: {
      project: 'elecanvs model E2E',
      description: '一次性测试数据：3 个设备、2 条导线、1 个网络。',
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
        symbolId: 'relay_coil',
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

function defaultInstruction() {
  return [
    `请只调用 elecanvs_summary 一次，path 使用 ${JSON.stringify(`examples/${TEST_RELATIVE_PATH}`)}。`,
    '不要修改文件，也不要调用其他 elecanvs 工具。',
    `读取工具真实返回值后，最终回答必须严格只输出一行 JSON，不要代码围栏或额外文字：`,
    `{"tool":"elecanvs_summary","deviceCount":${EXPECTED.deviceCount},"wireCount":${EXPECTED.wireCount},"netCount":${EXPECTED.netCount}}`,
    'JSON 中的数值必须来自工具返回值，不要自行猜测。',
  ].join('\n')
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

function excerpt(text, maxChars = 6000) {
  const clean = redact(text).trim()
  if (clean.length <= maxChars) return clean || '<empty>'
  return `<truncated ${clean.length - maxChars} chars>\n${clean.slice(-maxChars)}`
}

function classifyFailure({ code, signal, timedOut, stdout, stderr, checks }) {
  const output = `${stdout}\n${stderr}`
  if (timedOut) return 'timeout'
  if (!checks.exitZero.passed) {
    if (
      /\b(?:401|403)\b|unauthori[sz]ed|forbidden|invalid.*(?:key|credential)|missing.*(?:key|credential)|credential.*not.*found|api key/i.test(
        output,
      )
    ) {
      return 'credentials_or_auth'
    }
    if (signal) return 'terminated_by_signal'
    return 'dsh_process_error'
  }
  if (!checks.toolName.passed) return 'missing_tool_evidence'
  if (!checks.counts.passed) return 'incorrect_summary_counts'
  if (!checks.resultJson.passed) return 'invalid_result_json'
  return 'unknown'
}

function extractResultJson(stdout) {
  const lines = stdout
    .trim()
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
  for (let index = lines.length - 1; index >= 0; index--) {
    const line = lines[index]
    const candidate =
      line.startsWith('```') && line.endsWith('```')
        ? line.replace(/^```(?:json)?|```$/g, '')
        : line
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

async function sessionEvidence(startedAt, elapsedMs) {
  // headless 不打印工具轨迹；会话日志只作为附加证据，不作为 PASS 的必要条件。
  // 仅扫描 dsh 按 cwd 命名的会话根目录，避免读取其他项目日志。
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
  const before = startedAt - 2000
  const after = startedAt + elapsedMs + 5000
  const recent = []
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
        recent.push({ sessionId, path: logPath })
      } catch {
        // 并发会话可能已被清理。
      }
    }
  }
  return { available: true, recentSessions: recent }
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  if (options.help) {
    usage()
    return
  }

  const instruction = options.instruction || defaultInstruction()
  const args = [
    '--profile',
    options.profile,
    '--patch',
    join(REPO_DIR, 'cordis.patch.yml'),
    instruction,
  ]
  const documentJson = JSON.stringify(testDocument(), null, 2)

  console.log('Elecanvs 真实模型 E2E')
  console.log(`dsh 仓库: ${DSH_REPO}`)
  console.log(`测试文件: ${TEST_ABSOLUTE_PATH}`)
  console.log(`指令:\n${instruction}`)
  console.log(`命令: ${commandPreview(args)}`)
  console.log(`超时: ${options.timeoutMs}ms`)

  if (options.dryRun) {
    console.log('测试文件内容（dry-run 不落盘）:')
    console.log(documentJson)
    console.log('\nPASS dry-run：命令与测试文件已就绪，未调用模型。')
    return
  }

  let run
  let evidence
  try {
    await mkdir(dirname(TEST_ABSOLUTE_PATH), { recursive: true })
    await writeFile(TEST_ABSOLUTE_PATH, `${documentJson}\n`, { encoding: 'utf8', flag: 'wx' })
    const startedAt = Date.now()
    run = await runDsh(args, options.timeoutMs)
    evidence = await sessionEvidence(startedAt, run.elapsedMs)
  } finally {
    await rm(dirname(TEST_ABSOLUTE_PATH), { recursive: true, force: true })
  }

  const result = extractResultJson(run.stdout)
  const outputHasToolName =
    run.stdout.includes('elecanvs_summary') || run.stderr.includes('elecanvs_summary')
  const checks = {
    exitZero: {
      passed: run.code === 0 && !run.timedOut,
      expected: 'exit 0，无超时',
      actual: run.timedOut ? 'timeout' : `exit ${run.code}`,
    },
    resultJson: {
      passed: result !== undefined,
      expected: '最终 stdout 含单行 JSON 对象',
      actual: result ? 'found' : 'missing',
    },
    toolName: {
      passed: outputHasToolName || result?.tool === 'elecanvs_summary',
      expected: '工具名 elecanvs_summary',
      actual: result?.tool || (outputHasToolName ? 'visible in output' : 'missing'),
    },
    counts: {
      passed:
        Boolean(result) && Object.entries(EXPECTED).every(([key, value]) => result[key] === value),
      expected: JSON.stringify(EXPECTED),
      actual: result
        ? JSON.stringify({
            deviceCount: result.deviceCount,
            wireCount: result.wireCount,
            netCount: result.netCount,
          })
        : 'missing',
    },
  }

  const passed = Object.values(checks).every((check) => check.passed)
  const classification = passed ? 'success' : classifyFailure({ ...run, checks })
  console.log('\n--- stdout ---')
  console.log(excerpt(run.stdout))
  console.log('\n--- stderr ---')
  console.log(excerpt(run.stderr))
  console.log('\n--- 验证 ---')
  for (const [name, check] of Object.entries(checks)) {
    console.log(
      `${check.passed ? 'PASS' : 'FAIL'} ${name}: expected=${check.expected}; actual=${check.actual}`,
    )
  }
  console.log(`耗时: ${(run.elapsedMs / 1000).toFixed(2)}s`)
  console.log(`退出码: ${run.code ?? 'null'}; signal: ${run.signal || 'none'}`)
  console.log(`失败分类: ${classification}`)
  if (evidence?.available && evidence.recentSessions?.length) {
    console.log(
      `新增会话日志（附加证据，压缩格式未解析）: ${evidence.recentSessions.map((item) => item.sessionId).join(', ')}`,
    )
  } else {
    console.log('新增会话日志: 未检测到；不影响基于最终 JSON 的判定。')
  }
  console.log(`\n${passed ? 'PASS' : 'FAIL'} 真实模型 E2E（${classification}）`)
  if (!passed) process.exitCode = 1
}

main().catch((error) => {
  console.error(`\nFAIL 真实模型 E2E: ${error instanceof Error ? error.message : String(error)}`)
  process.exitCode = 1
})
