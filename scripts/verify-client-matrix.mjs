import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { access, copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const prettier = createRequire(import.meta.url)('prettier')

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(scriptDir, '..')
const requireFromMcp = createRequire(path.join(repoRoot, 'packages/mcp-server/package.json'))
const { Client } = requireFromMcp('@modelcontextprotocol/sdk/client/index.js')
const { StdioClientTransport } = requireFromMcp('@modelcontextprotocol/sdk/client/stdio.js')
const { StreamableHTTPClientTransport } = requireFromMcp(
  '@modelcontextprotocol/sdk/client/streamableHttp.js',
)

export const STEPS = ['read', 'diagnose', 'trace', 'preview', 'write', 'review', 'export']

export const STEP_LABELS = {
  read: '读图',
  diagnose: '诊断（ERC）',
  trace: '追踪',
  preview: '预览（write:false）',
  write: '写入（write:true）',
  review: '复核（重读/哈希/ERC）',
  export: '导出（BOM/接线表/KiCad 网表）',
}

export const CLIENTS = [
  { id: 'claude-code', name: 'Claude Code', configFormat: 'JSON', guiTested: false },
  { id: 'codex-cli', name: 'Codex CLI', configFormat: 'TOML', guiTested: false },
  { id: 'cursor', name: 'Cursor', configFormat: 'JSON', guiTested: false },
  { id: 'deepseek-harness', name: 'DeepSeek Harness', configFormat: 'YAML', guiTested: false },
  {
    id: 'gemini-cli',
    name: 'Gemini CLI（通用 JSON 客户端）',
    configFormat: 'JSON',
    guiTested: false,
  },
]

const MARKDOWN_START = '<!-- CLIENT_MATRIX_RESULTS_START -->'
const MARKDOWN_END = '<!-- CLIENT_MATRIX_RESULTS_END -->'
const DOCUMENT_NAME = 'matrix.elecanvs.json'
const PATCHED_TITLE = '10kV 客户端矩阵复核示例'
const FIXED_NETLIST_DATE = '2026-01-01'

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

async function fileHash(file) {
  return sha256(await readFile(file))
}

function jsonResult(result) {
  assert.notEqual(result.isError, true, `MCP 工具错误：${JSON.stringify(result)}`)
  assert.ok(Array.isArray(result.content) && result.content[0]?.type === 'text')
  return JSON.parse(result.content[0].text)
}

async function callTool(client, name, args) {
  return jsonResult(await client.callTool({ name, arguments: args }))
}

function elapsedMs(startedAt) {
  return Math.round((performance.now() - startedAt) * 10) / 10
}

async function withTimeout(promise, label, timeoutMs = 30_000) {
  let timer
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} 超时（${timeoutMs}ms）`)), timeoutMs)
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}

function cliExists() {
  const cli = path.join(repoRoot, 'packages/mcp-server/dist/cli.js')
  try {
    access(cli)
    return Promise.resolve(cli)
  } catch {
    return Promise.reject(
      new Error(`缺少 ${path.relative(repoRoot, cli)}；请先运行 pnpm run build`),
    )
  }
}

async function prepareFixture(root) {
  await mkdir(root, { recursive: true })
  const target = path.join(root, DOCUMENT_NAME)
  await copyFile(path.join(repoRoot, 'examples/10kv-secondary.elecanvs.json'), target)
  return target
}

function isolatedEnv(root, extra = {}) {
  return {
    ...process.env,
    ELECANVS_MCP_ROOT: root,
    ELECANVS_MCP_APPROVAL_MODE: 'off',
    ELECANVS_MCP_AUDIT_LOG: path.join(root, 'audit.jsonl'),
    ELECANVS_MCP_APPROVALS_FILE: '',
    ELECANVS_MCP_APPROVAL_HOOK: '',
    ...extra,
  }
}

async function runSteps(client, context) {
  const { fixture, root } = context
  const steps = []
  const run = async (id, action) => {
    const startedAt = performance.now()
    try {
      const evidence = await withTimeout(action(), STEP_LABELS[id])
      steps.push({
        id,
        label: STEP_LABELS[id],
        status: 'passed',
        evidence,
        durationMs: elapsedMs(startedAt),
      })
      console.log(`  ✓ ${STEP_LABELS[id]}：${evidence}`)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      steps.push({
        id,
        label: STEP_LABELS[id],
        status: 'failed',
        error: message,
        durationMs: elapsedMs(startedAt),
      })
      console.error(`  ✗ ${STEP_LABELS[id]}：${message}`)
    }
  }

  let initialHash
  let writtenHash
  let initialErc

  await run('read', async () => {
    const summary = await callTool(client, 'elecanvs_summary', { path: DOCUMENT_NAME })
    const validation = await callTool(client, 'elecanvs_validate', { path: DOCUMENT_NAME })
    initialHash = summary.hash
    assert.equal(validation.valid, true)
    assert.ok(summary.deviceCount >= 10)
    assert.ok(summary.wireCount >= 10)
    assert.equal(summary.hash, await fileHash(fixture))
    return `schema 有效；${summary.deviceCount} 设备 / ${summary.wireCount} 导线 / ${summary.netCount} 网络；SHA-256 ${summary.hash.slice(0, 12)}…`
  })

  await run('diagnose', async () => {
    const erc = await callTool(client, 'elecanvs_erc', { path: DOCUMENT_NAME })
    initialErc = erc
    assert.equal(erc.errors.length, 0, `预置示例存在 ERC error：${JSON.stringify(erc.errors)}`)
    assert.ok(erc.total > 0, '示例应保留预置 CT 接地告警，以证明诊断不是空跑')
    return `${erc.errors.length} error / ${erc.warnings.length} warning / ${erc.infos.length} info`
  })

  await run('trace', async () => {
    const trace = await callTool(client, 'elecanvs_trace', {
      path: DOCUMENT_NAME,
      from: '+KM',
      to: 'S1',
    })
    assert.equal(trace.found, true)
    assert.ok(trace.wireIds.length > 0)
    return `+KM → S1 通路成立；${trace.wireIds.length} 根导线；端点 ${trace.endpointIds.join(', ')}`
  })

  await run('preview', async () => {
    const before = await fileHash(fixture)
    const args = {
      path: DOCUMENT_NAME,
      ops: [{ op: 'update_document', changes: { title: PATCHED_TITLE } }],
      write: false,
      expectedHash: before,
      expectedRevision: 'v0.1',
    }
    const preview = await callTool(client, 'elecanvs_apply_patch', args)
    assert.equal(preview.written, false)
    assert.equal(preview.applied, 1)
    assert.equal(typeof preview.diff?.summary, 'string')
    assert.ok(preview.diff.summary.length > 0)
    assert.equal(preview.erc.errors, 0)
    assert.equal(await fileHash(fixture), before, '预览不得改变源文件')
    return `应用 ${preview.applied} 项变更；源文件哈希保持不变`
  })

  await run('write', async () => {
    const before = await fileHash(fixture)
    const written = await callTool(client, 'elecanvs_apply_patch', {
      path: DOCUMENT_NAME,
      ops: [{ op: 'update_document', changes: { title: PATCHED_TITLE } }],
      write: true,
      expectedHash: before,
      expectedRevision: 'v0.1',
    })
    writtenHash = written.hash
    assert.equal(written.written, true)
    assert.equal(written.applied, 1)
    assert.equal(written.erc.errors, 0)
    assert.notEqual(written.hash, before)
    assert.equal(written.hash, await fileHash(fixture))
    return `原子写入成功；新 SHA-256 ${written.hash.slice(0, 12)}…`
  })

  await run('review', async () => {
    assert.ok(writtenHash)
    const summary = await callTool(client, 'elecanvs_summary', { path: DOCUMENT_NAME })
    const erc = await callTool(client, 'elecanvs_erc', { path: DOCUMENT_NAME })
    const persisted = JSON.parse(await readFile(fixture, 'utf8'))
    assert.equal(summary.hash, writtenHash)
    assert.equal(summary.hash, await fileHash(fixture))
    assert.equal(persisted.title, PATCHED_TITLE)
    assert.deepEqual(erc.errors, initialErc.errors)
    assert.deepEqual(erc.warnings, initialErc.warnings)
    return `MCP 重读与落盘 SHA-256 一致；标题已更新；ERC 计数未变化`
  })

  await run('export', async () => {
    assert.ok(writtenHash)
    const artifacts = []
    for (const [format, filename, marker] of [
      ['bom', 'matrix-bom.csv', '位号'],
      ['wirelist', 'matrix-wirelist.csv', '线号'],
      ['kicad-netlist', 'matrix.net', '(export'],
    ]) {
      const result = await callTool(client, 'elecanvs_export', {
        path: DOCUMENT_NAME,
        format,
        outPath: filename,
        ...(format === 'kicad-netlist' ? { date: FIXED_NETLIST_DATE } : {}),
      })
      const artifact = path.join(root, filename)
      const bytes = await readFile(artifact)
      assert.equal(result.outPath, filename)
      assert.equal(result.bytes, bytes.length)
      assert.equal(result.hash, sha256(bytes))
      assert.ok(bytes.toString('utf8').includes(marker), `${format} 缺少关键内容 ${marker}`)
      artifacts.push(`${format} (${bytes.length} B)`)
    }
    return artifacts.join('；')
  })

  return steps
}

async function verifyHttpAuth(baseUrl, token) {
  const health = await fetch(`${baseUrl}/healthz`)
  assert.equal(health.status, 200)
  const healthBody = await health.json()
  assert.equal(healthBody.ok, true)
  assert.equal(healthBody.transport, 'http')

  const rejected = await fetch(`${baseUrl}/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }),
  })
  assert.equal(rejected.status, 401, '无 Bearer token 必须返回 401')
  const wrong = await fetch(`${baseUrl}/mcp`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      Authorization: `Bearer ${randomBytes(16).toString('hex')}`,
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'initialize', params: {} }),
  })
  assert.equal(wrong.status, 401, '错误 Bearer token 必须返回 401')
  assert.ok(token.length >= 32)
  return 'healthz 200；缺失/错误 Bearer token 均 401'
}

async function runStdio(root, cli) {
  const client = new Client({ name: 'elecanvs-client-matrix', version: '0.8.0' })
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [cli, 'stdio', '--root', root],
    env: Object.fromEntries(
      Object.entries(isolatedEnv(root)).filter(([, value]) => typeof value === 'string'),
    ),
    stderr: 'pipe',
  })
  try {
    await withTimeout(client.connect(transport), 'stdio initialize')
    const tools = await client.listTools()
    const resources = await client.listResources()
    const prompts = await client.listPrompts()
    assert.equal(tools.tools.length, 22)
    assert.equal(resources.resources.length, 15)
    assert.equal(prompts.prompts.length, 3)
    return { steps: await runSteps(client, { fixture: path.join(root, DOCUMENT_NAME), root }) }
  } finally {
    await client.close()
  }
}

async function startHttp(root, cli) {
  const token = randomBytes(32).toString('hex')
  const child = spawn(
    process.execPath,
    [cli, 'http', '--host', '127.0.0.1', '--port', '0', '--root', root, '--token', token],
    {
      cwd: repoRoot,
      env: isolatedEnv(root),
      stdio: ['ignore', 'ignore', 'pipe'],
    },
  )
  let stderr = ''
  child.stderr.on('data', (chunk) => {
    stderr = (stderr + chunk.toString()).slice(-8192)
  })
  const startedAt = performance.now()
  try {
    const url = await withTimeout(
      new Promise((resolve, reject) => {
        const onData = (chunk) => {
          const match = stderr.match(/listening on (http:\/\/[^\s]+)/)
          if (match) {
            cleanup()
            resolve(match[1])
          }
        }
        const onExit = (code) => {
          cleanup()
          reject(new Error(`HTTP 服务器提前退出（${code}）：${stderr}`))
        }
        const onError = (error) => {
          cleanup()
          reject(error)
        }
        const cleanup = () => {
          child.stderr.off('data', onData)
          child.off('exit', onExit)
          child.off('error', onError)
        }
        child.stderr.on('data', onData)
        child.once('exit', onExit)
        child.once('error', onError)
      }),
      'HTTP 启动',
      15_000,
    )
    return { child, token, baseUrl: url, startupMs: elapsedMs(startedAt) }
  } catch (error) {
    child.kill('SIGTERM')
    throw error
  }
}

async function stopHttp(child) {
  if (child.exitCode !== null || child.signalCode !== null) return
  await new Promise((resolve) => {
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      resolve()
    }, 3000)
    child.once('exit', () => {
      clearTimeout(timer)
      resolve()
    })
    child.kill('SIGTERM')
  })
}

async function runHttp(root, cli) {
  const running = await startHttp(root, cli)
  const client = new Client({ name: 'elecanvs-client-matrix', version: '0.8.0' })
  try {
    const origin = new URL(running.baseUrl).origin
    const auth = await verifyHttpAuth(origin, running.token)
    console.log(`  ✓ HTTP 鉴权：${auth}`)
    const transport = new StreamableHTTPClientTransport(new URL(`${origin}/mcp`), {
      requestInit: { headers: { Authorization: `Bearer ${running.token}` } },
    })
    await withTimeout(client.connect(transport), 'HTTP initialize')
    const tools = await client.listTools()
    const resources = await client.listResources()
    const prompts = await client.listPrompts()
    assert.equal(tools.tools.length, 22)
    assert.equal(resources.resources.length, 15)
    assert.equal(prompts.prompts.length, 3)
    const steps = await runSteps(client, { fixture: path.join(root, DOCUMENT_NAME), root })
    return { auth, startupMs: running.startupMs, steps }
  } finally {
    await client.close().catch(() => undefined)
    await stopHttp(running.child)
  }
}

async function runTransport(id, root, cli) {
  const startedAt = performance.now()
  try {
    const fixture = await prepareFixture(root)
    const result = id === 'stdio' ? await runStdio(root, cli) : await runHttp(root, cli)
    return {
      id,
      label: id === 'stdio' ? 'stdio' : 'Streamable HTTP',
      status: result.steps.every((step) => step.status === 'passed') ? 'passed' : 'failed',
      durationMs: elapsedMs(startedAt),
      ...result,
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.error(`  ✗ ${id} 连接/初始化：${message}`)
    return {
      id,
      label: id === 'stdio' ? 'stdio' : 'Streamable HTTP',
      status: 'failed',
      durationMs: elapsedMs(startedAt),
      steps: [],
      error: message,
    }
  }
}

export function renderResultsSection(report) {
  const pass = report.summary.passedSteps
  const lines = [
    MARKDOWN_START,
    '',
    `> 最近一次自动验证：${report.generatedAt}；${report.summary.verdict}（${pass}/${report.summary.totalSteps} 步通过）。`,
    '> 证据由 `node scripts/verify-client-matrix.mjs` 通过官方 MCP SDK 实际调用生成；不是五个客户端 GUI 的实测结果。',
    '',
    '### 协议层：2 种传输 × 7 步',
    '',
    '| 传输 | 读图 | 诊断 | 追踪 | 预览 | 写入 | 复核 | 导出 |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
  ]
  for (const transport of report.transports) {
    const cells = STEPS.map((id) => {
      const step = transport.steps.find((candidate) => candidate.id === id)
      return step?.status === 'passed' ? '✅' : '❌'
    })
    lines.push(`| ${transport.label} | ${cells.join(' | ')} |`)
  }
  lines.push(
    '',
    '### 客户端层：5 客户端 × 7 步',
    '',
    '「协议 ✓」表示该客户端配置所依赖的 stdio / HTTP 协议路径已自动验证；「GUI —」表示该客户端未在本机安装并启动，不能宣称客户端集成已通过。',
    '',
    '| 客户端 | 读图 | 诊断 | 追踪 | 预览 | 写入 | 复核 | 导出 |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
  )
  for (const client of report.clients) {
    const cells = STEPS.map((id) => {
      const passed = report.transports.every((transport) =>
        transport.steps.some((step) => step.id === id && step.status === 'passed'),
      )
      return `${passed ? '协议 ✓' : '协议 ✗'} / GUI —`
    })
    lines.push(`| ${client.name} | ${cells.join(' | ')} |`)
  }
  lines.push('', '### 每次运行的断言证据', '')
  for (const transport of report.transports) {
    lines.push(`#### ${transport.label}`, '')
    if (transport.auth) lines.push(`- 鉴权：${transport.auth}`)
    if (transport.error) lines.push(`- 连接失败：${transport.error}`)
    for (const step of transport.steps) {
      lines.push(
        `- ${step.status === 'passed' ? '✅' : '❌'} **${step.label}**（${step.durationMs}ms）：${step.evidence ?? step.error}`,
      )
    }
    lines.push('')
  }
  lines.push(
    '完整机器可读证据（含逐步状态、耗时、错误）见 [CLIENT_MATRIX.json](CLIENT_MATRIX.json)。',
    '',
    MARKDOWN_END,
  )
  return lines.join('\n')
}

async function writeReports(report, jsonPath, markdownPath) {
  await mkdir(path.dirname(jsonPath), { recursive: true })
  await mkdir(path.dirname(markdownPath), { recursive: true })
  const section = renderResultsSection(report)
  let markdown = ''
  try {
    markdown = await readFile(markdownPath, 'utf8')
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  const start = markdown.indexOf(MARKDOWN_START)
  const end = markdown.indexOf(MARKDOWN_END)
  if (start >= 0 && end > start) {
    markdown = `${markdown.slice(0, start)}${section}${markdown.slice(end + MARKDOWN_END.length)}`
  } else {
    markdown = `${markdown.trimEnd()}\n\n${section}\n`
  }
  const json = await prettier.format(`${JSON.stringify(report, null, 2)}\n`, {
    ...(await prettier.resolveConfig(jsonPath)),
    filepath: jsonPath,
  })
  markdown = await prettier.format(markdown, {
    ...(await prettier.resolveConfig(markdownPath)),
    filepath: markdownPath,
  })
  await writeFile(jsonPath, json, 'utf8')
  await writeFile(markdownPath, markdown, 'utf8')
}

export async function runMatrix({ jsonPath, markdownPath } = {}) {
  const cli = await cliExists()
  const work = await mkdtemp(path.join(tmpdir(), 'elecanvs-client-matrix-'))
  const transports = []
  try {
    for (const id of ['stdio', 'http']) {
      console.log(`\n[${id === 'stdio' ? 'stdio' : 'Streamable HTTP'}]`)
      transports.push(await runTransport(id, path.join(work, id), cli))
    }
    let commit = 'unknown'
    try {
      commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
        cwd: repoRoot,
        encoding: 'utf8',
      }).trim()
    } catch {
      // Reports remain useful outside a Git checkout.
    }
    const passedSteps = transports.reduce(
      (total, transport) =>
        total + transport.steps.filter((step) => step.status === 'passed').length,
      0,
    )
    const totalSteps = transports.length * STEPS.length
    const report = {
      schemaVersion: 1,
      generatedAt: new Date().toISOString(),
      repository: { root: 'elecanvs', commit, version: '0.8.0' },
      fixture: {
        source: 'examples/10kv-secondary.elecanvs.json',
        isolation: '每种传输复制到独立临时 root；源示例不修改',
        patchedTitle: PATCHED_TITLE,
        netlistDate: FIXED_NETLIST_DATE,
      },
      verification: {
        driver:
          'Official @modelcontextprotocol/sdk Client over stdio and StreamableHTTPClientTransport',
        protocolTested: true,
        clientGuiTested: false,
        note: '五个客户端的配置片段已文档化，但本机未安装这些客户端；协议通过不等于客户端 GUI 集成通过。',
      },
      clients: CLIENTS.map((client) => ({
        ...client,
        configDocumented: true,
        protocolTransportEvidence: ['stdio', 'http'],
        steps: Object.fromEntries(
          STEPS.map((id) => [
            id,
            {
              protocol: transports.every((transport) =>
                transport.steps.some((step) => step.id === id && step.status === 'passed'),
              )
                ? 'passed'
                : 'failed',
              client: 'not-tested',
            },
          ]),
        ),
      })),
      transports,
      summary: {
        verdict: passedSteps === totalSteps ? 'PASS' : 'FAIL',
        passedSteps,
        totalSteps,
        protocolTransportsPassed: transports.filter((transport) => transport.status === 'passed')
          .length,
        clientGuisTested: 0,
      },
    }
    const resolvedJson = jsonPath ?? path.join(repoRoot, 'docs/CLIENT_MATRIX.json')
    const resolvedMarkdown = markdownPath ?? path.join(repoRoot, 'docs/CLIENT_MATRIX.md')
    await writeReports(report, resolvedJson, resolvedMarkdown)
    console.log(`\n${report.summary.verdict}: ${passedSteps}/${totalSteps} 步通过`)
    console.log(`JSON: ${path.relative(repoRoot, resolvedJson)}`)
    console.log(`Markdown: ${path.relative(repoRoot, resolvedMarkdown)}`)
    return report
  } finally {
    await rm(work, { recursive: true, force: true })
  }
}

async function main() {
  const args = process.argv.slice(2)
  const option = (name, fallback) => {
    const index = args.indexOf(name)
    return index >= 0 ? path.resolve(args[index + 1]) : fallback
  }
  const report = await runMatrix({
    jsonPath: option('--json'),
    markdownPath: option('--markdown'),
  })
  if (report.summary.verdict !== 'PASS') process.exitCode = 1
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.stack : error)
    process.exitCode = 1
  })
}
