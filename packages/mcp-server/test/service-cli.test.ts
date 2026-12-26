import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'

const hasDist = existsSync(path.resolve('dist/cli.js'))
let root: string

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'elecanvs-service-cli-'))
})
afterEach(async () => rm(root, { recursive: true, force: true }))

function run(args: string[]) {
  return spawnSync(process.execPath, [path.resolve('dist/cli.js'), ...args], {
    encoding: 'utf8',
    timeout: 15_000,
  })
}

describe.skipIf(!hasDist)('service maintenance CLI', () => {
  it('queries and summarizes an explicit JSONL audit file', async () => {
    const file = path.join(root, 'audit.jsonl')
    const record = {
      ts: '2026-01-01T00:00:00Z',
      tool: 'elecanvs_create',
      path: 'a.json',
      hashBefore: null,
      hashAfter: 'x',
      write: true,
      risk: 'write',
      decision: 'not-required',
      approvedBy: null,
      outcome: 'success',
    }
    await writeFile(file, `${JSON.stringify(record)}\n`)
    const result = run(['audit', '--root', root, '--file', file, '--summary'])
    expect(result.status, result.stderr).toBe(0)
    expect(JSON.parse(result.stdout)).toMatchObject({
      recordsMatched: 1,
      byTool: { elecanvs_create: 1 },
    })
    expect(run(['audit', '--root', root, '--last', '0']).status).toBe(1)
    expect(run(['audit', '--root', root, '--file', path.join(root, 'missing')]).status).toBe(1)
  })

  it('creates a token file and supports a real grace period', async () => {
    const file = path.join(root, 'token.json')
    const first = run(['rotate-token', '--token-file', file])
    expect(first.status, first.stderr).toBe(0)
    const record = JSON.parse(first.stdout)
    expect(record.currentToken).toMatch(/^[A-Za-z0-9_-]{43}$/)
    const second = run(['rotate-token', '--token-file', file, '--grace-seconds', '60'])
    expect(second.status, second.stderr).toBe(0)
    expect(JSON.parse(second.stdout)).toMatchObject({ previousToken: record.currentToken })
    expect(JSON.parse(await readFile(file, 'utf8')).previousToken).toBe(record.currentToken)
    expect(run(['rotate-token', '--token-file', file, '--grace-seconds', '-1']).status).toBe(1)
  })
})
