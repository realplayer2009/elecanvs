import assert from 'node:assert/strict'
import { afterEach, beforeEach, test } from 'node:test'
import { access, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  applyServicePlan,
  buildServicePlan,
  parseServiceArgs,
  runInstaller,
} from './install-service.mjs'

const repository = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const installer = fileURLToPath(import.meta.url)
let root
let home

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'elecanvs-service-'))
  home = path.join(root, 'home')
  await mkdir(home)
})
afterEach(async () => rm(root, { recursive: true, force: true }))

function args(manager = 'systemd-user') {
  return parseServiceArgs([
    '--manager',
    manager,
    '--root',
    root,
    '--node',
    process.execPath,
    '--cli',
    installer,
  ])
}

test('systemd-user dry-run writes nothing and print renders executable arguments', async () => {
  const options = args()
  options.tokenFile = path.join(root, 'token with space.json')
  options.readOnly = true
  const plan = await buildServicePlan(options, { home })
  assert.equal(plan.manager, 'systemd-user')
  assert.equal(plan.target, path.join(home, '.config', 'systemd', 'user', 'elecanvs-mcp.service'))
  assert.match(plan.content, /--root/)
  assert.match(plan.content, /--token-file/)
  assert.match(plan.content, /--read-only/)
  assert.match(plan.content, /WantedBy=default\.target/)
  const cliArgs = [
    '--manager',
    'systemd-user',
    '--root',
    root,
    '--node',
    process.execPath,
    '--cli',
    installer,
    '--token-file',
    path.join(root, 'token with space.json'),
    '--read-only',
  ]
  const result = await runInstaller(cliArgs, { home })
  assert.equal(result.dryRun, true)
  const printed = await runInstaller([...cliArgs, '--print'], { home })
  assert.equal(printed, plan.content)
  await assert.rejects(access(plan.target))
})

test('systemd-system uses system template and service account', async () => {
  const plan = await buildServicePlan(args('systemd-system'), { home })
  assert.equal(plan.target, '/etc/systemd/system/elecanvs-mcp.service')
  assert.match(plan.content, /User=elecanvs/)
  assert.match(plan.content, /WantedBy=multi-user\.target/)
})

test('launchd template escapes XML and names per-user logs', async () => {
  const options = args('launchd')
  options.root = root
  const plan = await buildServicePlan(options, { home })
  assert.equal(plan.target, path.join(home, 'Library', 'LaunchAgents', 'elecanvs-mcp.plist'))
  assert.match(plan.content, /<key>Label<\/key>/)
  assert.match(plan.content, /RunAtLoad/)
  assert.equal(plan.outLog, path.join(home, 'Library', 'Logs', 'Elecanvs', 'elecanvs-mcp.out.log'))
  const escaped = await buildServicePlan(
    { ...options, tokenFile: path.join(root, 'a&b.json') },
    { home },
  )
  assert.match(escaped.content, /a&amp;b\.json/)
})

test('apply writes only validated service directory; uninstall removes only that file', async () => {
  const plan = await buildServicePlan(args(), { home })
  await applyServicePlan(plan)
  assert.equal(await readFile(plan.target, 'utf8'), plan.content)
  await assert.rejects(applyServicePlan(plan), /目标已存在/)
  await applyServicePlan({ ...plan, force: true })
  await applyServicePlan({ ...plan, uninstall: true })
  await assert.rejects(access(plan.target))
})

test('rejects non-loopback host, invalid port, symlink target and missing apply for uninstall', async () => {
  assert.throws(() => parseServiceArgs(['--host', '0.0.0.0']), /回环/)
  assert.throws(() => parseServiceArgs(['--port', '70000']), /--port/)
  assert.throws(() => parseServiceArgs(['--uninstall']), /--apply/)
  const plan = await buildServicePlan(args(), { home })
  await mkdir(path.dirname(plan.target), { recursive: true })
  await symlink(path.join(root, 'other'), plan.target)
  await assert.rejects(applyServicePlan(plan), /普通文件/)
})
