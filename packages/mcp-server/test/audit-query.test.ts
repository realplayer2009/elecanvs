import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { queryAuditLog, summarizeAuditLog } from '../src/audit-query.js'
import type { AuditRecord } from '../src/policy.js'

let root: string
let file: string
const records: AuditRecord[] = [
  {
    ts: '2026-01-01T00:00:00.000Z',
    tool: 'elecanvs_create',
    path: 'a.json',
    hashBefore: null,
    hashAfter: 'x',
    write: true,
    risk: 'write',
    decision: 'approved',
    approvedBy: 'local',
    outcome: 'success',
    requestId: 'r1',
  },
  {
    ts: '2026-01-02T00:00:00.000Z',
    tool: 'elecanvs_apply_patch',
    path: 'a.json',
    hashBefore: 'x',
    hashAfter: null,
    write: true,
    risk: 'destructive',
    decision: 'denied',
    approvedBy: null,
    outcome: 'denied',
    requestId: 'r2',
  },
  {
    ts: '2026-01-03T00:00:00.000Z',
    tool: 'http',
    path: '/mcp',
    hashBefore: null,
    hashAfter: null,
    write: false,
    risk: 'read',
    decision: 'failed',
    approvedBy: null,
    outcome: 'error',
    code: 'UNAUTHORIZED',
  },
]

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'elecanvs-audit-'))
  file = path.join(root, 'audit.jsonl')
  await writeFile(file, `${records.map((record) => JSON.stringify(record)).join('\n')}\n`)
})
afterEach(async () => rm(root, { recursive: true, force: true }))

describe('audit query', () => {
  it('returns records and filters by tool, decision, request id, content and time', async () => {
    expect((await queryAuditLog(file)).records).toHaveLength(3)
    expect((await queryAuditLog(file, { tool: 'http' })).records[0].code).toBe('UNAUTHORIZED')
    expect((await queryAuditLog(file, { decision: 'denied' })).records).toHaveLength(1)
    expect((await queryAuditLog(file, { requestId: 'r2' })).records[0].outcome).toBe('denied')
    expect((await queryAuditLog(file, { contains: 'UNAUTHORIZED' })).records).toHaveLength(1)
    expect(
      (await queryAuditLog(file, { since: '2026-01-02', until: '2026-01-03' })).records,
    ).toHaveLength(2)
  })

  it('returns the last N filtered records', async () => {
    expect((await queryAuditLog(file, { last: 1 })).records[0].requestId).toBe(records[2].requestId)
    expect((await queryAuditLog(file, { last: 2, outcome: 'error' })).records).toHaveLength(1)
  })

  it('summarizes counts and validates malformed records/options', async () => {
    expect(await summarizeAuditLog(file)).toMatchObject({
      recordsMatched: 3,
      recordsScanned: 3,
      firstTs: records[0].ts,
      lastTs: records[2].ts,
      byTool: { elecanvs_create: 1, elecanvs_apply_patch: 1, http: 1 },
      byDecision: { approved: 1, denied: 1, failed: 1 },
    })
    await expect(queryAuditLog(file, { last: 0 })).rejects.toThrow('--last')
    await expect(queryAuditLog(file, { since: 'bad' })).rejects.toThrow('--since')
    await writeFile(file, '{"ts":"bad","tool":"x"}\n')
    await expect(queryAuditLog(file)).rejects.toThrow('audit.jsonl:1')
  })
})
