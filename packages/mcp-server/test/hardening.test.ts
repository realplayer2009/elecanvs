import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import {
  ApprovalService,
  AuditLogger,
  TOOL_POLICIES,
  TokenBucketRateLimiter,
  classifyRisk,
  createOperations,
} from '../src/index.js'
import { approvalMode } from '../src/policy.js'
import type { AuditRecord } from '../src/index.js'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { createElecanvsMcpServer } from '../src/server.js'

async function rejection(promise: Promise<unknown>) {
  try {
    await promise
  } catch (error) {
    return error as { code: string; details?: Record<string, unknown> }
  }
  throw new Error('Expected operation to reject')
}

let root: string
let scratch: string
let auditLog: string

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'elecanvs-policy-root-'))
  scratch = await mkdtemp(path.join(tmpdir(), 'elecanvs-policy-state-'))
  auditLog = path.join(scratch, 'audit.jsonl')
})

afterEach(async () => {
  vi.unstubAllEnvs()
  await rm(root, { recursive: true, force: true })
  await rm(scratch, { recursive: true, force: true })
})

async function audit(): Promise<AuditRecord[]> {
  const text = await readFile(auditLog, 'utf8')
  return text
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as AuditRecord)
}

describe('write risk policy', () => {
  it('classifies read, preview, write and destructive operations', () => {
    expect(classifyRisk('elecanvs_summary', { path: 'a.json' })).toBe('read')
    expect(classifyRisk('elecanvs_apply_patch', { path: 'a.json', ops: [] })).toBe('preview')
    expect(classifyRisk('elecanvs_apply_patch', { path: 'a.json', ops: [], write: true })).toBe(
      'write',
    )
    expect(classifyRisk('elecanvs_export', { path: 'a.json', outPath: 'a.csv' })).toBe('write')
    expect(classifyRisk('elecanvs_import', { inputPath: 'a.yaml' })).toBe('preview')
    expect(classifyRisk('elecanvs_import', { inputPath: 'a.yaml', outPath: 'a.json' })).toBe(
      'write',
    )
    expect(classifyRisk('elecanvs_create', { outPath: 'a.json' })).toBe('write')
    expect(
      classifyRisk('elecanvs_export', { path: 'a.json', outPath: 'a.csv', overwrite: true }),
    ).toBe('destructive')
    expect(
      classifyRisk('elecanvs_apply_patch', {
        path: 'a.json',
        ops: [{ op: 'remove_device' }],
        write: true,
      }),
    ).toBe('destructive')
    expect(
      classifyRisk('terminal_shorting', { path: 'a.json', action: 'clear', write: true }),
    ).toBe('destructive')
    expect(classifyRisk('terminal_bridge', { path: 'a.json', action: 'remove', write: true })).toBe(
      'destructive',
    )
    expect(
      classifyRisk('terminal_configure', {
        path: 'a.json',
        strip: 'X1',
        unitCount: 2,
        write: true,
      }),
    ).toBe('destructive')
  })

  it('marks every policy read-only consistently and only risky tools destructive', () => {
    expect(Object.keys(TOOL_POLICIES)).toHaveLength(22)
    expect(Object.values(TOOL_POLICIES).filter((item) => item.readOnly)).toHaveLength(11)
    for (const policy of Object.values(TOOL_POLICIES)) {
      expect(policy.destructive).toBe(policy.readOnly ? false : policy.destructive)
      if (policy.readOnly) expect(policy.destructive).toBe(false)
    }
  })
})

describe('local approval file and audit', () => {
  it('surfaces approval denial as a structured MCP error and succeeds after a grant', async () => {
    const approvalsFile = path.join(scratch, 'approvals.json')
    await writeFile(approvalsFile, JSON.stringify({ version: 1, grants: [] }))
    const server = createElecanvsMcpServer({
      root,
      approvalMode: 'required',
      approvalsFile,
      auditLog,
    })
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
    const client = new Client({ name: 'approval-test', version: '1' })
    await server.connect(serverTransport)
    await client.connect(clientTransport)
    try {
      const denied = await client.callTool({
        name: 'elecanvs_create',
        arguments: { outPath: 'mcp.json' },
      })
      expect(denied.isError).toBe(true)
      const requestId = (denied.structuredContent as { requestId: string }).requestId
      expect(denied.structuredContent).toMatchObject({ code: 'APPROVAL_REQUIRED', written: false })
      await expect(readFile(path.join(root, 'mcp.json'))).rejects.toMatchObject({ code: 'ENOENT' })
      await writeFile(
        approvalsFile,
        JSON.stringify({
          version: 1,
          grants: [{ requestId, approved: true, approvedBy: 'mcp-test' }],
        }),
      )
      const allowed = await client.callTool({
        name: 'elecanvs_create',
        arguments: { outPath: 'mcp.json' },
      })
      expect(allowed.isError).not.toBe(true)
      expect(allowed.structuredContent).toMatchObject({ written: true, risk: 'write' })
    } finally {
      await client.close()
      await server.close()
    }
  })

  it('reads and validates approval and audit environment variables', async () => {
    vi.stubEnv('ELECANVS_MCP_APPROVAL', 'destructive')
    vi.stubEnv('ELECANVS_MCP_APPROVALS_FILE', path.join(scratch, 'approvals.json'))
    vi.stubEnv('ELECANVS_MCP_AUDIT_LOG', auditLog)
    await writeFile(
      process.env.ELECANVS_MCP_APPROVALS_FILE!,
      JSON.stringify({ version: 1, grants: [] }),
    )
    const operations = createOperations({ root })
    expect(approvalMode()).toBe('destructive')
    expect(await operations.create({ outPath: 'a.json' })).toMatchObject({ risk: 'write' })
    await expect(
      operations.applyPatch({
        path: 'a.json',
        ops: [{ op: 'remove_device', deviceId: 'missing' }],
        write: true,
      }),
    ).rejects.toMatchObject({ code: 'APPROVAL_REQUIRED' })
    expect((await audit()).map((item) => item.tool)).toEqual([
      'elecanvs_create',
      'elecanvs_apply_patch',
    ])
    vi.stubEnv('ELECANVS_MCP_APPROVAL', 'invalid')
    expect(() => createOperations({ root })).toThrow('ELECANVS_MCP_APPROVAL')
  })

  it('denies unapproved writes without changing hash and records the denial', async () => {
    const off = createOperations({ root, approvalMode: 'off', auditLog })
    await off.create({ outPath: 'a.json' })
    const before = await readFile(path.join(root, 'a.json'), 'utf8')
    const approvalsFile = path.join(scratch, 'approvals.json')
    await writeFile(approvalsFile, JSON.stringify({ version: 1, grants: [] }))
    const required = createOperations({ root, approvalMode: 'required', approvalsFile, auditLog })
    const denied = await rejection(
      required.applyPatch({
        path: 'a.json',
        ops: [{ op: 'update_document', changes: { title: '未批准' } }],
        write: true,
      }),
    )
    expect(denied.code).toBe('APPROVAL_REQUIRED')
    expect(denied.details?.written).toBe(false)
    expect(await readFile(path.join(root, 'a.json'), 'utf8')).toBe(before)
    const records = await audit()
    expect(records.at(-1)).toMatchObject({
      tool: 'elecanvs_apply_patch',
      path: 'a.json',
      write: true,
      risk: 'write',
      decision: 'failed',
      approvedBy: null,
      outcome: 'denied',
      code: 'APPROVAL_REQUIRED',
      requestId: denied.details?.requestId,
    })
    expect(records.at(-1)?.hashBefore).toBe(records.at(-1)?.hashAfter)
  })

  it('approves an exact request and invalidates the grant after the document changes', async () => {
    const off = createOperations({ root, approvalMode: 'off', auditLog })
    await off.create({ outPath: 'a.json' })
    const approvalsFile = path.join(scratch, 'approvals.json')
    await writeFile(approvalsFile, JSON.stringify({ version: 1, grants: [] }))
    const required = createOperations({ root, approvalMode: 'required', approvalsFile, auditLog })
    const args = {
      path: 'a.json',
      ops: [{ op: 'update_document' as const, changes: { title: '批准' } }],
      write: true,
    }
    const denied = await rejection(required.applyPatch(args))
    await writeFile(
      approvalsFile,
      JSON.stringify({
        version: 1,
        grants: [
          {
            requestId: denied.details?.requestId,
            approved: true,
            approvedBy: 'test-owner',
          },
        ],
      }),
    )
    expect(await required.applyPatch(args)).toMatchObject({ written: true, risk: 'write' })
    const reused = await rejection(required.applyPatch(args))
    expect(reused.code).toBe('APPROVAL_REQUIRED')
    expect((await audit()).at(-2)).toMatchObject({
      decision: 'approved',
      approvedBy: 'test-owner',
      outcome: 'success',
      write: true,
    })
    expect((await audit()).at(-1)).toMatchObject({ outcome: 'denied' })
  })

  it('enforces expiry and explicit denial', async () => {
    const approvalsFile = path.join(scratch, 'approvals.json')
    const service = new ApprovalService({ mode: 'required', file: approvalsFile })
    const request = {
      requestId: 'r1',
      tool: 'elecanvs_create',
      path: 'a.json',
      risk: 'write' as const,
      hashBefore: null,
      input: { outPath: 'a.json' },
    }
    await writeFile(
      approvalsFile,
      JSON.stringify({ version: 1, grants: [{ requestId: 'r1', approved: false }] }),
    )
    await expect(service.check(request)).rejects.toMatchObject({ code: 'APPROVAL_DENIED' })
    await writeFile(
      approvalsFile,
      JSON.stringify({
        version: 1,
        grants: [
          {
            requestId: 'r1',
            approved: true,
            expiresAt: '2000-01-01T00:00:00.000Z',
          },
        ],
      }),
    )
    await expect(service.check(request)).rejects.toMatchObject({ code: 'APPROVAL_EXPIRED' })
  })

  it('allows ordinary writes but requires approval for destructive writes in destructive mode', async () => {
    const off = createOperations({ root, approvalMode: 'off', auditLog })
    await off.create({ outPath: 'a.json' })
    const approvalsFile = path.join(scratch, 'approvals.json')
    await writeFile(approvalsFile, JSON.stringify({ version: 1, grants: [] }))
    const destructive = createOperations({
      root,
      approvalMode: 'destructive',
      approvalsFile,
      auditLog,
    })
    const ops = [{ op: 'update_document' as const, changes: { title: '普通写入' } }]
    expect(await destructive.applyPatch({ path: 'a.json', ops, write: true })).toMatchObject({
      written: true,
    })
    await expect(
      destructive.applyPatch({
        path: 'a.json',
        ops: [{ op: 'remove_device', deviceId: 'missing' }],
        write: true,
      }),
    ).rejects.toMatchObject({ code: 'APPROVAL_REQUIRED', details: { risk: 'destructive' } })
  })

  it('fails closed for missing/invalid configuration and unavailable hooks', async () => {
    expect(() => createOperations({ root, approvalMode: 'required' })).toThrow(
      expect.objectContaining({ code: 'APPROVAL_NOT_CONFIGURED' }),
    )
    const approvalsFile = path.join(scratch, 'approvals.json')
    await writeFile(approvalsFile, '{}')
    const service = new ApprovalService({ mode: 'required', file: approvalsFile })
    await expect(
      service.check({
        requestId: 'x',
        tool: 'elecanvs_create',
        path: 'a.json',
        risk: 'write',
        hashBefore: null,
        input: {},
      }),
    ).rejects.toMatchObject({ code: 'APPROVAL_INVALID' })
    const missingHook = new ApprovalService({
      mode: 'required',
      hook: path.join(scratch, 'missing-hook'),
    })
    await expect(
      missingHook.check({
        requestId: 'x',
        tool: 'elecanvs_create',
        path: 'a.json',
        risk: 'write',
        hashBefore: null,
        input: {},
      }),
    ).rejects.toMatchObject({ code: 'APPROVAL_UNAVAILABLE' })
  })

  it('uses a testable executable hook for approval and denial', async () => {
    const off = createOperations({ root, approvalMode: 'off', auditLog })
    await off.create({ outPath: 'a.json' })
    const hook = path.join(scratch, 'hook.mjs')
    const request = {
      requestId: 'x',
      tool: 'elecanvs_create',
      path: 'a.json',
      risk: 'write' as const,
      hashBefore: null,
      input: {},
    }
    await writeFile(
      hook,
      `#!${process.execPath}\nlet s='';process.stdin.on('data',c=>s+=c);process.stdin.on('end',()=>{const r=JSON.parse(s);process.stdout.write(JSON.stringify(r.input.allow?{approved:true,approvedBy:'hook-owner'}:{approved:false,approvedBy:'hook-owner',reason:'no'}))})`,
      { mode: 0o700 },
    )
    const yes = new ApprovalService({ mode: 'required', hook })
    expect(await yes.check({ ...request, input: { allow: true } })).toEqual({
      approvedBy: 'hook-owner',
    })
    const no = new ApprovalService({ mode: 'required', hook })
    await expect(no.check(request)).rejects.toMatchObject({
      code: 'APPROVAL_DENIED',
      details: { reason: 'no' },
    })
    vi.stubEnv('ELECANVS_MCP_APPROVAL_HOOK', hook)
    const fromEnv = new ApprovalService({ mode: 'required' })
    await expect(fromEnv.check({ ...request, input: { allow: true } })).resolves.toEqual({
      approvedBy: 'hook-owner',
    })
  })
})

describe('audit coverage and read-only isolation', () => {
  it('audits create, preview, patch, export, import and terminal writes as JSON lines', async () => {
    const operations = createOperations({ root, approvalMode: 'off', auditLog })
    expect(
      await operations.create({ outPath: 'cabinet.json', template: 'sample-cabinet' }),
    ).toMatchObject({ risk: 'write' })
    expect(await operations.applyPatch({ path: 'cabinet.json', ops: [] })).toMatchObject({
      risk: 'preview',
    })
    expect(
      await operations.applyPatch({
        path: 'cabinet.json',
        ops: [{ op: 'update_document', changes: { title: '审计' } }],
        write: true,
      }),
    ).toMatchObject({ risk: 'write' })
    expect(
      await operations.export({ path: 'cabinet.json', format: 'bom', outPath: 'bom.csv' }),
    ).toMatchObject({ risk: 'write' })
    const wireviz = await operations.export({ path: 'cabinet.json', format: 'wireviz' })
    await writeFile(path.join(root, 'in.yaml'), wireviz.content as string)
    expect(
      await operations.import({
        format: 'wireviz',
        inputPath: 'in.yaml',
        outPath: 'imported.json',
      }),
    ).toMatchObject({ risk: 'write' })
    expect(
      await operations.terminalShorting({ path: 'cabinet.json', strip: 'X1', text: '1 2' }),
    ).toMatchObject({ risk: 'preview' })
    expect(
      await operations.terminalShorting({
        path: 'cabinet.json',
        strip: 'X1',
        text: '1 2',
        write: true,
      }),
    ).toMatchObject({ risk: 'write' })
    expect(
      await operations.terminalShorting({
        path: 'cabinet.json',
        strip: 'X1',
        action: 'clear',
        write: true,
      }),
    ).toMatchObject({ risk: 'destructive' })
    const records = await audit()
    expect(records.map((item) => item.tool)).toEqual([
      'elecanvs_create',
      'elecanvs_apply_patch',
      'elecanvs_apply_patch',
      'elecanvs_export',
      'elecanvs_export',
      'elecanvs_import',
      'terminal_shorting',
      'terminal_shorting',
      'terminal_shorting',
    ])
    expect(records[0]).toMatchObject({ hashBefore: null, outcome: 'success' })
    expect(records[0]?.hashAfter).toEqual(expect.any(String))
    expect(records[1]).toMatchObject({ write: false, risk: 'preview', outcome: 'preview' })
    expect(records.every((item) => item.ts && item.path && item.decision && item.approvedBy)).toBe(
      true,
    )
  })

  it('performs zero filesystem writes under root in read-only mode for all 11 mutating methods', async () => {
    const setup = createOperations({ root, approvalMode: 'off', auditLog })
    await setup.create({ outPath: 'cabinet.json', template: 'sample-cabinet' })
    const before = await readFile(path.join(root, 'cabinet.json'), 'utf8')
    const beforeEntries = (await readdir(root)).sort()
    const readOnly = createOperations({ root, readOnly: true, approvalMode: 'off', auditLog })
    const attempts = [
      () => readOnly.create({ outPath: 'new.json' }),
      () => readOnly.applyPatch({ path: 'cabinet.json', ops: [], write: true }),
      () => readOnly.export({ path: 'cabinet.json', format: 'bom', outPath: 'out.csv' }),
      () => readOnly.import({ format: 'wireviz', inputPath: 'in.yaml', outPath: 'new.json' }),
      () =>
        readOnly.terminalShorting({ path: 'cabinet.json', strip: 'X1', text: '1 2', write: true }),
      () => readOnly.terminalCreate({ path: 'cabinet.json', tag: 'X9', write: true }),
      () => readOnly.terminalConfigure({ path: 'cabinet.json', strip: 'X1', write: true }),
      () => readOnly.terminalAppend({ path: 'cabinet.json', strip: 'X1', write: true }),
      () =>
        readOnly.terminalBridge({
          path: 'cabinet.json',
          strip: 'X1',
          fromPortId: 'a',
          toPortId: 'b',
          write: true,
        }),
      () => readOnly.terminalAutoRenumber({ path: 'cabinet.json', strip: 'X1', write: true }),
      () =>
        readOnly.terminalExport({
          path: 'cabinet.json',
          strip: 'X1',
          outPath: 'out.csv',
          write: true,
        }),
    ]
    for (const attempt of attempts) {
      await expect(attempt()).rejects.toMatchObject({ code: 'READ_ONLY' })
    }
    expect(await readFile(path.join(root, 'cabinet.json'), 'utf8')).toBe(before)
    expect((await readdir(root)).sort()).toEqual(beforeEntries)
    expect((await audit()).filter((item) => item.decision === 'read-only')).toHaveLength(
      attempts.length,
    )
  })

  it('reports audit write failures instead of silently losing records', async () => {
    const logger = new AuditLogger(root)
    await expect(
      logger.append({
        ts: new Date().toISOString(),
        tool: 'x',
        path: null,
        hashBefore: null,
        hashAfter: null,
        write: false,
        risk: 'read',
        decision: 'failed',
        approvedBy: null,
        outcome: 'error',
      }),
    ).rejects.toMatchObject({ code: 'AUDIT_FAILED' })
  })
})

describe('token bucket rate limiter', () => {
  it('enforces a configurable burst and deterministic refill', () => {
    const limiter = new TokenBucketRateLimiter(2, 1000)
    expect(limiter.consume('a', 0)).toMatchObject({ allowed: true, remaining: 1 })
    expect(limiter.consume('a', 0)).toMatchObject({ allowed: true, remaining: 0 })
    expect(limiter.consume('a', 0)).toEqual({ allowed: false, remaining: 0, retryAfterSeconds: 1 })
    expect(limiter.consume('a', 500)).toMatchObject({ allowed: true })
    expect(limiter.consume('b', 500)).toMatchObject({ allowed: true })
    expect(limiter.consume('a', 1000)).toMatchObject({ allowed: true })
    expect(() => new TokenBucketRateLimiter(0, 1000)).toThrow('正整数')
  })
})
