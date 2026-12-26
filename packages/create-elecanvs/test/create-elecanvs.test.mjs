import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import {
  access,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { pathToFileURL } from 'node:url'
import test from 'node:test'
import { parseArgs, scaffold } from '../bin/create-elecanvs.mjs'

const execFileAsync = promisify(execFile)

test('parses defaults and supported options', () => {
  assert.deepEqual(parseArgs([]), {
    directory: '.',
    template: 'starter',
    port: '5190',
    host: '127.0.0.1',
    open: true,
    start: true,
  })
  const parsed = parseArgs([
    'drawings',
    '--template',
    'robot',
    '--port',
    '5200',
    '--no-open',
    '--no-start',
  ])
  assert.equal(parsed.directory, 'drawings')
  assert.equal(parsed.template, 'robot')
  assert.equal(parsed.port, '5200')
  assert.equal(parsed.open, false)
  assert.equal(parsed.start, false)
})

test('rejects invalid arguments and ports', () => {
  for (const args of [
    ['--wat'],
    ['a', 'b'],
    ['--template'],
    ['--template', 'missing'],
    ['--port', '0'],
    ['--port', '65536'],
  ]) {
    assert.throws(() => parseArgs(args))
  }
})

test('scaffolds a dependency-free workspace with runtime and selected drawing', async () => {
  const root = await mkdtemp(join(tmpdir(), 'create-elecanvs-test-'))
  try {
    const target = join(root, 'drawings')
    const result = await scaffold(parseArgs([target, '--template', '10kv', '--no-start']))
    assert.equal(result.target, target)
    await access(join(target, '.elecanvs', 'dist', 'index.html'))
    await access(join(target, '.elecanvs', 'server.mjs'))
    const server = await import(pathToFileURL(join(target, '.elecanvs', 'server.mjs')).href)
    assert.equal(
      server.resolveDistDir({ root: target }),
      await realpath(join(target, '.elecanvs', 'dist')),
    )
    const document = JSON.parse(
      await readFile(join(target, 'projects', 'starter', 'document.json'), 'utf8'),
    )
    assert.ok(document.devices.length > 0)
    const manifest = JSON.parse(await readFile(join(target, 'package.json'), 'utf8'))
    assert.equal(manifest.private, true)
    assert.equal(manifest.dependencies, undefined)
    assert.match(manifest.scripts.start, /standalone|server\.mjs/)
    assert.equal(await readFile(join(target, '.gitignore'), 'utf8'), '.elecanvs/\nnode_modules/\n')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('refuses to overwrite an existing non-empty directory', async () => {
  const root = await mkdtemp(join(tmpdir(), 'create-elecanvs-test-'))
  try {
    await writeFile(join(root, 'keep.txt'), 'keep')
    await assert.rejects(scaffold(parseArgs([root])), /Refusing to overwrite/)
    assert.equal(await readFile(join(root, 'keep.txt'), 'utf8'), 'keep')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('CLI help and version run without creating files', async () => {
  const cli = new URL('../bin/create-elecanvs.mjs', import.meta.url)
  const help = await execFileAsync(process.execPath, [cli.pathname, '--help'])
  assert.match(help.stdout, /npx create-elecanvs/)
  const version = await execFileAsync(process.execPath, [cli.pathname, '--version'])
  assert.match(version.stdout, /^\d+\.\d+\.\d+\n$/)
  const root = await mkdtemp(join(tmpdir(), 'create-elecanvs-bin-'))
  try {
    await mkdir(join(root, '.bin'))
    await symlink(cli.pathname, join(root, '.bin', 'create-elecanvs'))
    const linked = await execFileAsync(process.execPath, [
      join(root, '.bin', 'create-elecanvs'),
      '--version',
    ])
    assert.match(linked.stdout, /^\d+\.\d+\.\d+\n$/)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
