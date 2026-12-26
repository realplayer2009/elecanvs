#!/usr/bin/env node
import { access, chmod, lstat, mkdir, open, readFile, realpath, rename, rm } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const repository = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const templateDir = path.join(repository, 'scripts', 'service-templates')

export const help = `Usage: node scripts/install-service.mjs [options]
  --manager systemd-user|systemd-system|launchd  默认按平台选择
  --name elecanvs-mcp --root <dir> --node <absolute-node> --cli <absolute-cli.js>
  --host 127.0.0.1 --port 7331 [--token-file <absolute-json>] [--read-only]
  --print | --dry-run | --apply [--force] | --uninstall --apply
默认仅预演；只有 --apply 才写文件。systemd-user 写入 ~/.config/systemd/user，
launchd 写入 ~/Library/LaunchAgents。日志默认 ~/Library/Logs/Elecanvs（launchd）
或 journalctl（systemd）。审计由 elecanvs-mcp audit 查询。`

function usage(message) {
  throw new Error(`${message}\n${help}`)
}

function requireAbsolute(value, name) {
  if (!value || !path.isAbsolute(value)) usage(`${name} 必须是绝对路径`)
  if (/[\r\n\0]/.test(value)) usage(`${name} 不能包含换行或 NUL`)
  return value
}

function systemdQuote(value) {
  return `"${value.replaceAll('\\', '\\\\').replaceAll('"', '\\"').replaceAll('%', '%%').replaceAll('$', '$$')}"`
}

function xml(value) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

export function parseServiceArgs(args) {
  const { values } = parseArgs({
    args,
    options: {
      manager: { type: 'string' },
      name: { type: 'string', default: 'elecanvs-mcp' },
      root: { type: 'string' },
      node: { type: 'string' },
      cli: { type: 'string' },
      host: { type: 'string', default: '127.0.0.1' },
      port: { type: 'string', default: '7331' },
      'token-file': { type: 'string' },
      'read-only': { type: 'boolean' },
      print: { type: 'boolean' },
      'dry-run': { type: 'boolean' },
      apply: { type: 'boolean' },
      force: { type: 'boolean' },
      uninstall: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
    allowPositionals: false,
  })
  if (values.help) return { help: true }
  if (!values.print && !values['dry-run'] && !values.apply) values['dry-run'] = true
  if (Number(values.print ?? 0) + Number(values['dry-run'] ?? 0) + Number(values.apply ?? 0) > 1) {
    usage('--print、--dry-run、--apply 只能选一个')
  }
  if (values.uninstall && !values.apply) usage('--uninstall 必须与 --apply 同用')
  if (values.force && !values.apply) usage('--force 必须与 --apply 同用')
  if (!values.manager) values.manager = process.platform === 'darwin' ? 'launchd' : 'systemd-user'
  if (!['systemd-user', 'systemd-system', 'launchd'].includes(values.manager)) {
    usage('未知 --manager')
  }
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(values.name)) usage('--name 只能含字母数字与 _. -')
  const port = Number(values.port)
  if (!Number.isInteger(port) || port < 1 || port > 65535) usage('--port 必须是 1–65535')
  if (!['127.0.0.1', 'localhost', '::1'].includes(values.host)) {
    usage('--host 仅允许回环地址；不要直接暴露到网络')
  }
  const options = {
    manager: values.manager,
    name: values.name,
    root: values.root,
    node: values.node,
    cli: values.cli,
    host: values.host,
    port,
    tokenFile: values['token-file'],
    readOnly: values['read-only'] === true,
    force: values.force === true,
    uninstall: values.uninstall === true,
    print: values.print === true,
  }
  if (!options.uninstall) {
    options.root = requireAbsolute(options.root, '--root')
    options.node = requireAbsolute(options.node, '--node')
    options.cli = requireAbsolute(options.cli, '--cli')
    if (options.tokenFile) options.tokenFile = requireAbsolute(options.tokenFile, '--token-file')
  }
  return options
}

function isWithin(parent, child) {
  const relative = path.relative(parent, child)
  return (
    relative === '' ||
    (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative))
  )
}

async function validateDirectory(directory, home) {
  const resolved = path.resolve(directory)
  const allowed =
    process.platform === 'darwin' && path.basename(resolved) === 'LaunchAgents'
      ? [path.join(home, 'Library', 'LaunchAgents')]
      : [path.join(home, '.config', 'systemd', 'user'), '/etc/systemd/system']
  if (!allowed.some((base) => isWithin(base, resolved))) {
    usage(`目标目录不在允许列表: ${allowed.join(', ')}`)
  }
  const existing = await lstat(resolved).catch((error) => {
    if (error.code === 'ENOENT') return null
    throw error
  })
  if (existing && (!existing.isDirectory() || existing.isSymbolicLink()))
    usage(`目标不是普通目录: ${resolved}`)
  let cursor = resolved
  while (cursor !== path.dirname(cursor)) {
    // macOS exposes the system configuration tree through /etc -> private/etc.
    if (cursor === '/etc' && resolved.startsWith('/etc/systemd/system')) break
    const info = await lstat(cursor).catch((error) => {
      if (error.code === 'ENOENT') return null
      throw error
    })
    if (info?.isSymbolicLink()) usage(`目标路径不能包含符号链接: ${cursor}`)
    if (info) break
    cursor = path.dirname(cursor)
  }
  return resolved
}

export async function buildServicePlan(options, context = {}) {
  const home = context.home ?? homedir()
  const root = options.root ? await realpath(options.root) : undefined
  const node = options.node ?? process.execPath
  const cli = options.cli ?? path.join(repository, 'packages', 'mcp-server', 'dist', 'cli.js')
  if (!options.uninstall) {
    await access(root, 4)
    await access(node, 1)
    await access(cli, 4)
  }
  const manager = options.manager
  const directory = await validateDirectory(
    manager === 'launchd'
      ? path.join(home, 'Library', 'LaunchAgents')
      : manager === 'systemd-system'
        ? '/etc/systemd/system'
        : path.join(home, '.config', 'systemd', 'user'),
    home,
  )
  const target = path.join(
    directory,
    `${options.name}.${manager === 'launchd' ? 'plist' : 'service'}`,
  )
  if (!isWithin(directory, target)) usage('服务名越界')
  const extra = [
    options.tokenFile ? ['--token-file', options.tokenFile] : [],
    options.readOnly ? ['--read-only'] : [],
  ].flat()
  let content = null
  let outLog = null
  let errLog = null
  if (!options.uninstall) {
    if (manager === 'launchd') {
      const template = await readFile(path.join(templateDir, 'elecanvs-mcp.plist'), 'utf8')
      const logDir = path.join(home, 'Library', 'Logs', 'Elecanvs')
      outLog = path.join(logDir, `${options.name}.out.log`)
      errLog = path.join(logDir, `${options.name}.err.log`)
      content = template
        .replaceAll('@LABEL@', xml(options.name))
        .replaceAll('@NODE@', xml(node))
        .replaceAll('@CLI@', xml(cli))
        .replaceAll('@HOST@', xml(options.host))
        .replaceAll('@PORT@', String(options.port))
        .replaceAll('@ROOT@', xml(root))
        .replaceAll('@OUT_LOG@', xml(outLog))
        .replaceAll('@ERR_LOG@', xml(errLog))
        .replaceAll(
          '@EXTRA_ARGS@',
          extra.map((arg) => `    <string>${xml(arg)}</string>`).join('\n'),
        )
    } else {
      const templateName =
        manager === 'systemd-user' ? 'elecanvs-mcp.user.service' : 'elecanvs-mcp.system.service'
      const template = await readFile(path.join(templateDir, templateName), 'utf8')
      content = template
        .replaceAll('@NODE@', systemdQuote(node))
        .replaceAll('@CLI@', systemdQuote(cli))
        .replaceAll('@HOST@', systemdQuote(options.host))
        .replaceAll('@PORT@', String(options.port))
        .replaceAll('@ROOT@', systemdQuote(root))
        .replaceAll('@EXTRA_ARGS@', extra.map(systemdQuote).join(' '))
    }
  }
  return {
    manager,
    home,
    target,
    content,
    outLog,
    errLog,
    uninstall: options.uninstall === true,
    force: options.force === true,
    print: options.print === true,
    instructions:
      manager === 'launchd'
        ? [
            `launchctl bootstrap gui/$(id -u) ${target}`,
            `launchctl bootout gui/$(id -u)/${options.name}`,
          ]
        : manager === 'systemd-user'
          ? [
              'systemctl --user daemon-reload',
              `systemctl --user enable --now ${options.name}.service`,
              `systemctl --user stop ${options.name}.service`,
              `journalctl --user -u ${options.name}.service -f`,
            ]
          : [
              'systemctl daemon-reload',
              `systemctl enable --now ${options.name}.service`,
              `systemctl stop ${options.name}.service`,
              `journalctl -u ${options.name}.service -f`,
            ],
  }
}

async function atomicWrite(file, content, force) {
  const temporary = `${file}.${process.pid}.tmp`
  const handle = await open(temporary, force ? 'w' : 'wx', 0o644)
  try {
    await handle.writeFile(content, 'utf8')
    await handle.sync()
  } finally {
    await handle.close()
  }
  try {
    await rename(temporary, file)
  } finally {
    await rm(temporary, { force: true }).catch(() => undefined)
  }
}

export async function applyServicePlan(plan) {
  if (plan.print || (plan.uninstall === false && !plan.target)) throw new Error('计划无效')
  if (!plan.uninstall) {
    await mkdir(path.dirname(plan.target), { recursive: true })
    if (plan.outLog) await mkdir(path.dirname(plan.outLog), { recursive: true })
    const existing = await lstat(plan.target).catch((error) => {
      if (error.code === 'ENOENT') return null
      throw error
    })
    if (existing && (!existing.isFile() || existing.isSymbolicLink()))
      throw new Error(`目标不是普通文件: ${plan.target}`)
    if (existing && !plan.force) throw new Error(`目标已存在: ${plan.target}；确认覆盖请加 --force`)
    await atomicWrite(plan.target, plan.content, plan.force)
    await chmod(plan.target, 0o644)
    return
  }
  // Revalidate immediately before removal; never follow an unexpected symlink.
  const info = await lstat(plan.target).catch((error) => {
    if (error.code === 'ENOENT') return null
    throw error
  })
  if (!info) return
  if (!info.isFile() || info.isSymbolicLink()) throw new Error(`拒绝删除非普通文件: ${plan.target}`)
  await rm(plan.target)
}

export async function runInstaller(args, context = {}) {
  const options = parseServiceArgs(args)
  if (options.help) {
    return help
  }
  const plan = await buildServicePlan(options, context)
  if (options.print) {
    if (plan.uninstall) usage('--print 不能与 --uninstall 同用')
    return plan.content
  }
  if (!options.apply) {
    return { dryRun: true, ...plan }
  }
  await applyServicePlan(plan)
  return { applied: true, ...plan }
}

async function main() {
  const result = await runInstaller(process.argv.slice(2))
  process.stdout.write(
    typeof result === 'string' ? `${result}\n` : `${JSON.stringify(result, null, 2)}\n`,
  )
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(
      JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) }),
    )
    process.exitCode = 1
  })
}
