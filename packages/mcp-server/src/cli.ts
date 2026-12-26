#!/usr/bin/env node
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { z } from 'zod'
import { errorPayload } from './errors.js'
import { startHttpServer, closeHttpServer } from './http.js'
import { createOperations } from './operations.js'
import { queryAuditLog, summarizeAuditLog, type AuditQuery } from './audit-query.js'
import { rotateTokenFile } from './token.js'
import { defaultAuditLog } from './guard.js'
import { VERSION, type PatchOperation } from './index.js'
import {
  initClients,
  normalizeRoot,
  renderInitConfigs,
  writeInitConfig,
  type InitClient,
} from './init.js'
import type { ExportInput, ImportInput, TemplateKey, TerminalShortingInput } from './types.js'

const help = `elecanvs-mcp ${VERSION} — local Elecanvs IR MCP server

Usage:
  elecanvs-mcp [stdio] [--root <dir>] [--read-only]
  elecanvs-mcp http [--host 127.0.0.1] [--port 7331] [--root <dir>] [--read-only] [--token <token> | --token-file <file>]
  elecanvs-mcp init [--client claude-code|codex-cli|cursor|deepseek-harness|gemini-cli|all] [--root <dir>] [--http] [--token <token>] [--out <file>|-] [--force]
  elecanvs-mcp cli <command> [arguments] [--root <dir>] [--read-only]
  elecanvs-mcp audit [--root <dir>] [--file <jsonl>] [--last n] [--tool <name>] [--decision <value>] [--outcome <value>] [--request-id <id>] [--contains <text>] [--since <iso>] [--until <iso>] [--summary]
  elecanvs-mcp rotate-token --token-file <file> [--grace-seconds n]

CLI commands:
  init [--client <client>|all] [--root <dir>] [--http] [--token <token>] [--out <file>|-] [--force]  # 生成客户端配置；默认只打印
  summary <path> | validate <path> | erc <path> | explain <path> <device>
  trace <path> --from <ref> [--port <id>] [--to <ref>]
  symbols [query] [--limit n] | templates | list [dir]
  create <outPath> [--template <key>] [--title <text>]
  patch <path> --ops <ops.json> [--write] [--expected-hash <hash>] [--expected-revision <rev>] [--allow-erc-errors]
  export <path> <format> [--out <file>] [--overwrite]
  import <format> <inputPath> [--out <file>] [--title <text>] [--scale <n>] [--overwrite]
  terminal list <path> | terminal inspect <path> <strip> | terminal check <path> [strip]
  terminal shorting <path> <strip> [--action set|add|remove|clear] [--text <text>] [--units 1,2,3] [--group-ids id1,id2] [--write] [--allow-erc-errors]
  terminal create <path> --tag <tag> [--name <text>] [--location <text>] [--count n] [--spec <text>] [--write]
  terminal configure <path> <strip> [--count n] [--pitch n] [--font-size n] [--in-count n] [--out-count n] [--orientation vertical|horizontal] [--number-start n] [--number-prefix <text>] [--number-step n] [--kind <kind>] [--shorting <json>] [--write]
  terminal append <path> <strip> [--count n] [--kind <kind>] [--write]
  terminal bridge <path> <strip> <fromPortId> <toPortId> [--action add|remove] [--kind jumper|shorting_bar] [--label <text>] [--write]
  terminal auto-renumber <path> <strip> [--write]
  terminal export <path> <strip> [svg|html|csv|markdown] [--out <file>] [--overwrite] [--write]
`

const values = {
  root: { type: 'string' },
  'read-only': { type: 'boolean' },
  host: { type: 'string' },
  port: { type: 'string' },
  token: { type: 'string' },
  'token-file': { type: 'string' },
  file: { type: 'string' },
  last: { type: 'string' },
  decision: { type: 'string' },
  outcome: { type: 'string' },
  'request-id': { type: 'string' },
  contains: { type: 'string' },
  since: { type: 'string' },
  until: { type: 'string' },
  summary: { type: 'boolean' },
  'grace-seconds': { type: 'string' },
  from: { type: 'string' },
  to: { type: 'string' },
  limit: { type: 'string' },
  template: { type: 'string' },
  title: { type: 'string' },
  ops: { type: 'string' },
  write: { type: 'boolean' },
  'expected-hash': { type: 'string' },
  'expected-revision': { type: 'string' },
  'allow-erc-errors': { type: 'boolean' },
  out: { type: 'string' },
  overwrite: { type: 'boolean' },
  date: { type: 'string' },
  source: { type: 'string' },
  tool: { type: 'string' },
  scale: { type: 'string' },
  action: { type: 'string' },
  text: { type: 'string' },
  units: { type: 'string' },
  'group-ids': { type: 'string' },
  side: { type: 'string' },
  kind: { type: 'string' },
  label: { type: 'string' },
  tag: { type: 'string' },
  name: { type: 'string' },
  location: { type: 'string' },
  count: { type: 'string' },
  spec: { type: 'string' },
  pitch: { type: 'string' },
  'font-size': { type: 'string' },
  'in-count': { type: 'string' },
  'out-count': { type: 'string' },
  orientation: { type: 'string' },
  'number-start': { type: 'string' },
  'number-prefix': { type: 'string' },
  'number-step': { type: 'string' },
  shorting: { type: 'string' },
  help: { type: 'boolean', short: 'h' },
  version: { type: 'boolean' },
  client: { type: 'string' },
  http: { type: 'boolean' },
  print: { type: 'boolean' },
  force: { type: 'boolean' },
} as const

type ParsedFlags = {
  [K in keyof typeof values]?: (typeof values)[K] extends { type: 'string' } ? string : boolean
}

function parseCliArgs(
  args: string[],
  allowPositionals: boolean,
): { positionals: string[]; values: ParsedFlags } {
  return parseArgs({ args, options: values, allowPositionals, strict: false }) as unknown as {
    positionals: string[]
    values: ParsedFlags
  }
}

function failure(result: unknown): boolean {
  if (!result || typeof result !== 'object') return false
  const value = result as Record<string, unknown>
  return value.ok === false || value.valid === false || typeof value.code === 'string'
}

function usage(message: string): never {
  throw new UsageError(message)
}

class UsageError extends Error {}

function numberOption(value: string | undefined, name: string): number | undefined {
  if (value === undefined) return undefined
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) usage(`${name} 必须是数字`)
  return parsed
}

function csv(value: string | undefined): string[] | undefined {
  return value === undefined
    ? undefined
    : value
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean)
}

function jsonOption(value: string | undefined, name: string): unknown {
  if (value === undefined) return undefined
  try {
    return JSON.parse(value)
  } catch {
    usage(`${name} 必须是有效 JSON`)
  }
}

const terminalWriteOptions = (values: ParsedFlags) => ({
  write: values.write,
  expectedHash: values['expected-hash'],
  expectedRevision: values['expected-revision'],
  allowErcErrors: values['allow-erc-errors'],
})

async function runCli(argv: string[]): Promise<number> {
  let parsed: { positionals: string[]; values: ParsedFlags }
  try {
    parsed = parseCliArgs(argv, true)
  } catch (error) {
    throw new UsageError(error instanceof Error ? error.message : String(error))
  }
  if (parsed.values.help) {
    process.stdout.write(help)
    return 0
  }
  if (parsed.values.version) {
    process.stdout.write(`${VERSION}\n`)
    return 0
  }
  if (parsed.positionals[0] === 'audit' || parsed.positionals[0] === 'rotate-token') {
    const command = parsed.positionals[0]
    if (parsed.positionals.length !== 1) usage(`${command} 不接受位置参数`)
    const root = normalizeRoot(parsed.values.root ?? process.cwd())
    if (command === 'audit') {
      const query = {
        tool: parsed.values.tool,
        decision: parsed.values.decision as AuditQuery['decision'],
        outcome: parsed.values.outcome as AuditQuery['outcome'],
        requestId: parsed.values['request-id'],
        contains: parsed.values.contains,
        since: parsed.values.since,
        until: parsed.values.until,
        last: numberOption(parsed.values.last, '--last'),
      }
      const file = parsed.values.file ?? defaultAuditLog(root)
      const result = parsed.values.summary
        ? await summarizeAuditLog(file, query)
        : await queryAuditLog(file, query)
      process.stdout.write(`${JSON.stringify(result, null, 2)}\n`)
      return 0
    }
    if (!parsed.values['token-file']) usage('rotate-token 需要 --token-file <file>')
    const record = await rotateTokenFile(parsed.values['token-file'], {
      graceSeconds: numberOption(parsed.values['grace-seconds'], '--grace-seconds'),
    })
    process.stdout.write(`${JSON.stringify(record, null, 2)}\n`)
    return 0
  }
  if (argv[0] === 'init') {
    if (parsed.positionals.length > 1) usage(`未知 init 参数: ${parsed.positionals[1]}`)
    const client = parsed.values.client ?? 'all'
    if (client !== 'all' && !initClients.includes(client as InitClient)) {
      usage(`未知客户端: ${client}；可选 ${initClients.join(', ')}, all`)
    }
    if (parsed.values.token !== undefined && !parsed.values.http) {
      usage('--token 需要与 --http 一起使用')
    }
    if (parsed.values.token === '') usage('--token 不能为空')
    const options = {
      client: client as InitClient | 'all',
      root: normalizeRoot(parsed.values.root ?? process.cwd()),
      http: parsed.values.http === true,
      token: parsed.values.token,
    }
    const content = renderInitConfigs(options)
    const output = parsed.values.out
    if (output === undefined || output === '-') {
      process.stdout.write(content)
    } else {
      try {
        await writeInitConfig(output, content, parsed.values.force === true)
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
          usage(`输出文件已存在: ${output}；如确认覆盖请加 --force`)
        }
        throw error
      }
      process.stdout.write(`已写入 ${path.resolve(output)}\n`)
    }
    return 0
  }
  const command = String(parsed.positionals[0] ?? '')
  const operations = createOperations({
    root: parsed.values.root,
    readOnly: parsed.values['read-only'],
  })
  let result: unknown
  switch (command) {
    case 'summary':
    case 'validate':
    case 'erc':
      if (parsed.positionals.length !== 2) usage(`${command} 需要一个路径参数`)
      result = await operations[
        { summary: 'summary', validate: 'validate', erc: 'erc' }[command] as 'summary'
      ]({ path: parsed.positionals[1] })
      break
    case 'explain':
      if (parsed.positionals.length !== 3) usage('explain 需要 path 与 device')
      result = await operations.explainDevice({
        path: parsed.positionals[1],
        device: parsed.positionals[2],
      })
      break
    case 'trace': {
      if (parsed.positionals.length !== 2) usage('trace 需要一个路径参数')
      const from = parsed.values.from
      const port = parsed.values.port
      if (!from) usage('trace 需要 --from <ref>')
      result = await operations.trace({
        path: parsed.positionals[1],
        from,
        port,
        to: parsed.values.to,
      })
      break
    }
    case 'symbols':
      if (parsed.positionals.length > 2) usage('symbols 最多接受一个 query')
      result = await operations.searchSymbols({
        query: parsed.positionals[1],
        limit: numberOption(parsed.values.limit, '--limit'),
      })
      break
    case 'templates':
      result = await operations.listTemplates()
      break
    case 'list':
      if (parsed.positionals.length > 2) usage('list 最多接受一个目录')
      result = await operations.listDocuments({ dir: parsed.positionals[1] })
      break
    case 'create':
      if (parsed.positionals.length !== 2) usage('create 需要 outPath')
      result = await operations.create({
        outPath: parsed.positionals[1],
        template: parsed.values.template as TemplateKey | undefined,
        title: parsed.values.title,
      })
      break
    case 'patch': {
      if (parsed.positionals.length !== 2) usage('patch 需要 path')
      const opsPath = parsed.values.ops
      if (!opsPath) usage('patch 需要 --ops <ops.json>')
      let ops: unknown
      try {
        ops = JSON.parse(await readFile(path.resolve(opsPath), 'utf8'))
      } catch (error) {
        throw new UsageError(
          `无法读取 ops JSON: ${error instanceof Error ? error.message : String(error)}`,
        )
      }
      if (!Array.isArray(ops)) usage('--ops 文件内容必须是数组')
      result = await operations.applyPatch({
        path: parsed.positionals[1],
        ops: ops as PatchOperation[],
        write: parsed.values.write,
        expectedHash: parsed.values['expected-hash'],
        expectedRevision: parsed.values['expected-revision'],
        allowErcErrors: parsed.values['allow-erc-errors'],
      })
      break
    }
    case 'export':
      if (parsed.positionals.length !== 3) usage('export 需要 path 与 format')
      result = await operations.export({
        path: parsed.positionals[1],
        format: parsed.positionals[2] as ExportInput['format'],
        outPath: parsed.values.out,
        overwrite: parsed.values.overwrite,
        date: parsed.values.date,
        source: parsed.values.source,
        tool: parsed.values.tool,
      })
      break
    case 'import':
      if (parsed.positionals.length !== 3) usage('import 需要 format 与 inputPath')
      result = await operations.import({
        format: parsed.positionals[1] as ImportInput['format'],
        inputPath: parsed.positionals[2],
        outPath: parsed.values.out,
        title: parsed.values.title,
        scale: numberOption(parsed.values.scale, '--scale'),
        overwrite: parsed.values.overwrite,
      })
      break
    case 'terminal': {
      const subcommand = parsed.positionals[1]
      if (subcommand === 'list') {
        if (parsed.positionals.length !== 3) usage('terminal list 需要 path')
        result = await operations.terminalList({ path: parsed.positionals[2] })
      } else if (subcommand === 'inspect') {
        if (parsed.positionals.length !== 4) usage('terminal inspect 需要 path 与 strip')
        result = await operations.terminalInspect({
          path: parsed.positionals[2],
          strip: parsed.positionals[3],
        })
      } else if (subcommand === 'check') {
        if (parsed.positionals.length !== 3 && parsed.positionals.length !== 4)
          usage('terminal check 需要 path，可选 strip')
        result = await operations.terminalCheck({
          path: parsed.positionals[2],
          strip: parsed.positionals[3],
        })
      } else if (subcommand === 'shorting') {
        if (parsed.positionals.length !== 4) usage('terminal shorting 需要 path 与 strip')
        result = await operations.terminalShorting({
          path: parsed.positionals[2],
          strip: parsed.positionals[3],
          action: parsed.values.action as TerminalShortingInput['action'],
          text: parsed.values.text,
          units: csv(parsed.values.units),
          groupIds: csv(parsed.values['group-ids']),
          side: parsed.values.side as TerminalShortingInput['side'],
          kind: parsed.values.kind as TerminalShortingInput['kind'],
          label: parsed.values.label,
          write: parsed.values.write,
          expectedHash: parsed.values['expected-hash'],
          expectedRevision: parsed.values['expected-revision'],
          allowErcErrors: parsed.values['allow-erc-errors'],
        })
      } else if (subcommand === 'create') {
        if (parsed.positionals.length !== 3) usage('terminal create 需要 path')
        if (!parsed.values.tag) usage('terminal create 需要 --tag <tag>')
        result = await operations.terminalCreate({
          path: parsed.positionals[2],
          tag: parsed.values.tag,
          name: parsed.values.name,
          location: parsed.values.location,
          unitCount: numberOption(parsed.values.count, '--count'),
          spec: parsed.values.spec,
          ...terminalWriteOptions(parsed.values),
        })
      } else if (subcommand === 'configure') {
        if (parsed.positionals.length !== 4) usage('terminal configure 需要 path 与 strip')
        result = await operations.terminalConfigure({
          path: parsed.positionals[2],
          strip: parsed.positionals[3],
          unitCount: numberOption(parsed.values.count, '--count'),
          unitPitch: numberOption(parsed.values.pitch, '--pitch'),
          fontSize: numberOption(parsed.values['font-size'], '--font-size'),
          inCount: numberOption(parsed.values['in-count'], '--in-count'),
          outCount: numberOption(parsed.values['out-count'], '--out-count'),
          orientation: parsed.values.orientation as 'vertical' | 'horizontal' | undefined,
          numberStart: numberOption(parsed.values['number-start'], '--number-start'),
          numberPrefix: parsed.values['number-prefix'],
          numberStep: numberOption(parsed.values['number-step'], '--number-step'),
          kind: parsed.values.kind as Parameters<typeof operations.terminalConfigure>[0]['kind'],
          shorting: jsonOption(parsed.values.shorting, '--shorting') as
            Parameters<typeof operations.terminalConfigure>[0]['shorting'] | undefined,
          ...terminalWriteOptions(parsed.values),
        })
      } else if (subcommand === 'append') {
        if (parsed.positionals.length !== 4) usage('terminal append 需要 path 与 strip')
        result = await operations.terminalAppend({
          path: parsed.positionals[2],
          strip: parsed.positionals[3],
          count: numberOption(parsed.values.count, '--count'),
          kind: parsed.values.kind as Parameters<typeof operations.terminalAppend>[0]['kind'],
          ...terminalWriteOptions(parsed.values),
        })
      } else if (subcommand === 'bridge') {
        if (parsed.positionals.length !== 6)
          usage('terminal bridge 需要 path、strip、fromPortId 与 toPortId')
        result = await operations.terminalBridge({
          path: parsed.positionals[2],
          strip: parsed.positionals[3],
          fromPortId: parsed.positionals[4],
          toPortId: parsed.positionals[5],
          action: parsed.values.action as 'add' | 'remove' | undefined,
          kind: parsed.values.kind as 'jumper' | 'shorting_bar' | undefined,
          label: parsed.values.label,
          ...terminalWriteOptions(parsed.values),
        })
      } else if (subcommand === 'auto-renumber') {
        if (parsed.positionals.length !== 4) usage('terminal auto-renumber 需要 path 与 strip')
        result = await operations.terminalAutoRenumber({
          path: parsed.positionals[2],
          strip: parsed.positionals[3],
          ...terminalWriteOptions(parsed.values),
        })
      } else if (subcommand === 'export') {
        if (parsed.positionals.length < 4 || parsed.positionals.length > 5)
          usage('terminal export 需要 path 与 strip，可选 format')
        result = await operations.terminalExport({
          path: parsed.positionals[2],
          strip: parsed.positionals[3],
          format: parsed.positionals[4] as 'svg' | 'html' | 'csv' | 'markdown' | undefined,
          outPath: parsed.values.out,
          overwrite: parsed.values.overwrite,
          ...terminalWriteOptions(parsed.values),
        })
      } else {
        usage(`未知 terminal 子命令: ${subcommand ?? '(missing)'}`)
      }
      break
    }
    case '':
      usage('缺少命令；使用 --help 查看用法')
      break
    default:
      usage(`未知命令: ${command}`)
  }
  const failed = failure(result)
  process.stdout.write(
    `${JSON.stringify(failed ? { ok: false, ...(result as object) } : result, null, 2)}\n`,
  )
  return failed ? 1 : 0
}

async function main(): Promise<number> {
  const argv = process.argv.slice(2)
  if (argv[0] === 'audit' || argv[0] === 'rotate-token') return runCli(argv)
  if (argv[0] === 'init') return runCli(argv)
  if (argv.includes('--version') && argv.length === 1) {
    process.stdout.write(`${VERSION}\n`)
    return 0
  }
  if (argv.includes('--help') || argv.includes('-h')) {
    const isCli = argv[0] === 'cli'
    if (isCli) return runCli(argv.slice(1))
    process.stdout.write(help)
    return 0
  }
  const mode = argv[0] === 'cli' ? 'cli' : argv[0] === 'http' ? 'http' : 'stdio'
  if (mode === 'cli') return runCli(argv.slice(1))
  const flags = argv[0] === 'stdio' || argv[0] === 'http' ? argv.slice(1) : argv
  let parsed: { positionals: string[]; values: ParsedFlags }
  try {
    parsed = parseCliArgs(flags, false)
  } catch (error) {
    throw new UsageError(error instanceof Error ? error.message : String(error))
  }
  if (parsed.positionals.length > 0) usage(`未知模式或参数: ${parsed.positionals[0]}`)
  const options = {
    root: parsed.values.root,
    readOnly: parsed.values['read-only'] === true || process.env.ELECANVS_MCP_READ_ONLY === '1',
  }
  if (mode === 'http') {
    if (parsed.values.token && parsed.values['token-file']) {
      usage('--token 与 --token-file 不能同时使用')
    }
    const running = await startHttpServer({
      ...options,
      host: parsed.values.host,
      port: numberOption(parsed.values.port, '--port'),
      token: parsed.values.token,
      tokenFile: parsed.values['token-file'],
    })
    console.error(`[elecanvs-mcp] listening on ${running.url}`)
    let closing = false
    const close = async () => {
      if (closing) return
      closing = true
      await closeHttpServer(running.server)
      process.exit(0)
    }
    process.once('SIGINT', () => {
      void close()
    })
    process.once('SIGTERM', () => {
      void close()
    })
    return 0
  }
  const [{ StdioServerTransport }, { createElecanvsMcpServer }] = await Promise.all([
    import('@modelcontextprotocol/sdk/server/stdio.js'),
    import('./server.js'),
  ])
  const server = createElecanvsMcpServer(options)
  await server.connect(new StdioServerTransport())
  console.error('[elecanvs-mcp] stdio ready')
  return 0
}

main()
  .then((code) => {
    if (modeIsCli(process.argv) || code !== 0) process.exitCode = code
  })
  .catch((error) => {
    if (error instanceof UsageError || error instanceof z.ZodError) {
      console.error(JSON.stringify(errorPayload(error)))
      process.exitCode = 2
    } else {
      console.error(JSON.stringify(errorPayload(error)))
      process.exitCode = 1
    }
  })

function modeIsCli(argv: string[]): boolean {
  return argv[2] === 'cli' || argv[2] === 'init'
}
