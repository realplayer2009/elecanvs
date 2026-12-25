import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const script = join(repoRoot, 'scripts/generate-dsh-patch.mjs')

function run(args) {
  return spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' })
}

test('generates a patch with quoted absolute plugin and root paths', () => {
  const temp = mkdtempSync(join(tmpdir(), 'elecanvs-dsh-patch-'))
  try {
    const examples = join(temp, 'examples with spaces')
    mkdirSync(examples)
    const out = join(temp, 'patch.yml')
    const result = run(['--root', examples, '--out', out])
    assert.equal(result.status, 0, result.stderr)
    const text = readFileSync(out, 'utf8')
    assert.match(text, /^- insert:/m)
    assert.match(text, /id: elecanvs-terminal/)
    assert.ok(text.includes(JSON.stringify(join(repoRoot, 'packages/dsh-plugin/dist/index.js'))))
    assert.ok(text.includes(JSON.stringify(join(repoRoot, 'packages/terminal-plugin/dist/dsh.js'))))
    assert.ok(text.includes(JSON.stringify(examples)))
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
})

test('fails closed when rootDir does not exist', () => {
  const result = run(['--root', join(tmpdir(), 'elecanvs-missing-root-dir')])
  assert.equal(result.status, 1)
  assert.match(result.stderr, /rootDir does not exist/)
})

test('rejects unknown flags', () => {
  const result = run(['--bogus'])
  assert.equal(result.status, 1)
  assert.match(result.stderr, /unknown argument/)
})
