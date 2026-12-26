import { describe, expect, it } from 'vitest'
import { hashBranchDocument } from './branching.js'
import {
  CollaborationError,
  DocumentLockService,
  acquireDocumentLock,
  assertDocumentUnchanged,
  checkDocumentConcurrency,
  createLockSnapshot,
  deserializeLockSnapshot,
  getDocumentLock,
  listDocumentLocks,
  planDocumentMerge,
  pruneExpiredLocks,
  releaseDocumentLock,
  renewDocumentLock,
  serializeLockSnapshot,
  validateLockSnapshot,
} from './collab.js'
import type { ElecanvsDocument } from './types.js'

const T0 = '2026-01-02T03:04:05.000Z'
const T_HALF = '2026-01-02T03:04:10.000Z'
const T1 = '2026-01-02T03:04:15.000Z'
const T2 = '2026-01-02T03:04:35.000Z'

function makeDoc(title = 'E8 测试图'): ElecanvsDocument {
  return {
    schemaVersion: '0.1.0',
    id: 'doc-e8',
    title,
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    metadata: { author: '初稿作者', revision: 'rev-1', updatedAt: T0 },
    devices: [
      {
        id: 'dev-a',
        tag: 'QF1',
        symbolId: 'circuit_breaker',
        name: '断路器',
        category: '配电',
        width: 80,
        height: 40,
        x: 10,
        y: 20,
        ports: [
          { id: '1', label: '进线', side: 'left', offset: 0.5, electricalType: 'ac_phase' },
          { id: '2', label: '出线', side: 'right', offset: 0.5, electricalType: 'ac_phase' },
        ],
      },
    ],
    nets: [{ id: 'net-a', name: 'L1', signalType: 'ac_power' }],
    wires: [
      {
        id: 'wire-a',
        label: 'L1',
        source: { deviceId: 'dev-a', portId: '1' },
        target: { deviceId: 'dev-a', portId: '2' },
        signalType: 'ac_power',
      },
    ],
    harnesses: [],
  }
}

function emptyDoc(): ElecanvsDocument {
  return { ...makeDoc(), devices: [], nets: [], wires: [] }
}

describe('文档编辑锁与租约', () => {
  it('同一文档互斥，同一 owner 重复获取幂等且不延长租约', () => {
    const first = acquireDocumentLock(createLockSnapshot(), 'doc-e8', {
      owner: 'Alice',
      ttlMs: 10_000,
      lockId: 'lease-a',
      at: T0,
    })
    expect(first.ok).toBe(true)
    if (!first.ok) return
    expect(first.lock.expiresAt).toBe(T1)
    expect(
      acquireDocumentLock(first.snapshot, 'doc-e8', { owner: 'Alice', at: T_HALF }).lock,
    ).toEqual(first.lock)
    const competing = acquireDocumentLock(first.snapshot, 'doc-e8', {
      owner: 'Bob',
      at: T_HALF,
    })
    expect(competing).toMatchObject({
      ok: false,
      code: 'LOCK_HELD',
      actual: 'Alice',
      expected: '无其他持有者',
      lock: { owner: 'Alice', expiresAt: T1 },
    })
    expect(competing.snapshot).toEqual(first.snapshot)
  })

  it('过期可回收，新持有者获得新 lease，旧 owner 不能续租或释放', () => {
    const first = acquireDocumentLock(createLockSnapshot(), 'doc-e8', {
      owner: 'Alice',
      ttlMs: 10_000,
      at: T0,
    })
    if (!first.ok) throw new Error('fixture acquire failed')
    expect(getDocumentLock(first.snapshot, 'doc-e8', { at: T1 })).toBeUndefined()
    expect(renewDocumentLock(first.snapshot, 'doc-e8', 'Alice', { at: T1 })).toMatchObject({
      ok: false,
      code: 'LOCK_NOT_FOUND',
    })
    expect(releaseDocumentLock(first.snapshot, 'doc-e8', 'Alice', { at: T1 })).toMatchObject({
      ok: false,
      code: 'LOCK_NOT_FOUND',
    })
    const next = acquireDocumentLock(first.snapshot, 'doc-e8', { owner: 'Bob', at: T2 })
    expect(next).toMatchObject({ ok: true, lock: { owner: 'Bob' } })
    if (!next.ok) return
    expect(next.snapshot.locks).toHaveLength(1)
    expect(listDocumentLocks(first.snapshot, { at: T1 })).toEqual([])
  })

  it('续租从当前时间重新计算并增加续租计数，只允许 owner 操作', () => {
    const first = acquireDocumentLock(createLockSnapshot(), 'doc-e8', {
      owner: 'Alice',
      ttlMs: 30_000,
      at: T0,
    })
    if (!first.ok) throw new Error('fixture acquire failed')
    const denied = renewDocumentLock(first.snapshot, 'doc-e8', 'Bob', { ttlMs: 60_000, at: T1 })
    expect(denied).toMatchObject({ ok: false, code: 'LOCK_OWNER_MISMATCH' })
    expect(denied.snapshot).toEqual(first.snapshot)
    const renewed = renewDocumentLock(first.snapshot, 'doc-e8', 'Alice', {
      ttlMs: 20_000,
      at: T1,
    })
    expect(renewed).toMatchObject({
      ok: true,
      lock: { acquiredAt: T0, expiresAt: T2, renewalCount: 1 },
    })
    expect(releaseDocumentLock(first.snapshot, 'doc-e8', 'Bob', { at: T1 })).toMatchObject({
      ok: false,
      code: 'LOCK_OWNER_MISMATCH',
    })
  })

  it('释放后可重新获取，快照输出不因原快照或返回值被修改而污染', () => {
    const first = acquireDocumentLock(createLockSnapshot(), 'doc-e8', { owner: 'Alice', at: T0 })
    if (!first.ok) throw new Error('fixture acquire failed')
    first.snapshot.locks[0].owner = '外部篡改'
    const original = createLockSnapshot()
    const acquired = acquireDocumentLock(original, 'doc-e8', { owner: 'Alice', at: T0 })
    if (!acquired.ok) throw new Error('fixture acquire failed')
    acquired.lock.owner = '返回值篡改'
    expect(acquired.snapshot.locks[0].owner).toBe('Alice')
    const released = releaseDocumentLock(acquired.snapshot, 'doc-e8', 'Alice', { at: T_HALF })
    expect(released).toMatchObject({ ok: true, lock: { owner: 'Alice' } })
    expect(released.snapshot.locks).toEqual([])
    expect(acquired.snapshot.locks).toHaveLength(1)
    expect(
      acquireDocumentLock(released.snapshot, 'doc-e8', { owner: 'Bob', at: T_HALF }),
    ).toMatchObject({
      ok: true,
      lock: { owner: 'Bob' },
    })
  })

  it('多文档互不影响，JSON 序列化稳定且过期记录按需清除', () => {
    const empty = createLockSnapshot()
    const a = acquireDocumentLock(empty, 'doc-b', { owner: 'Alice', ttlMs: 10_000, at: T0 })
    if (!a.ok) throw new Error('fixture acquire failed')
    const b = acquireDocumentLock(a.snapshot, 'doc-a', { owner: 'Bob', ttlMs: 10_000, at: T0 })
    if (!b.ok) throw new Error('fixture acquire failed')
    expect(listDocumentLocks(b.snapshot, { at: T0 }).map((lock) => lock.documentId)).toEqual([
      'doc-a',
      'doc-b',
    ])
    expect(serializeLockSnapshot(b.snapshot)).toBe(serializeLockSnapshot(b.snapshot))
    const restored = deserializeLockSnapshot(serializeLockSnapshot(b.snapshot))
    expect(restored).toEqual(b.snapshot)
    expect(pruneExpiredLocks(restored, { at: T1 })).toEqual(createLockSnapshot())
    expect(b.snapshot.locks).toHaveLength(2)
  })

  it('校验快照结构、重复 id、无效时间与非递增租期', () => {
    const first = acquireDocumentLock(createLockSnapshot(), 'doc-e8', { owner: 'Alice', at: T0 })
    if (!first.ok) throw new Error('fixture acquire failed')
    const duplicate = {
      ...first.snapshot,
      locks: [...first.snapshot.locks, first.snapshot.locks[0]],
    }
    expect(validateLockSnapshot(duplicate)).toMatchObject({
      valid: false,
      issues: expect.arrayContaining([expect.stringContaining('文档锁重复')]),
    })
    expect(validateLockSnapshot({ schemaVersion: '9', locks: [] }).valid).toBe(false)
    expect(
      validateLockSnapshot({
        ...first.snapshot,
        locks: [{ ...first.snapshot.locks[0], acquiredAt: 'not-a-date', renewalCount: -1 }],
      }).issues,
    ).toEqual(
      expect.arrayContaining([
        expect.stringContaining('有效且递增'),
        expect.stringContaining('renewalCount'),
      ]),
    )
    expect(() => deserializeLockSnapshot('{')).toThrow(CollaborationError)
    expect(() => deserializeLockSnapshot(JSON.stringify(duplicate))).toThrow(/锁快照无效/)
  })

  it('拒绝空 owner、非法 TTL 和非法时间', () => {
    expect(() => acquireDocumentLock(createLockSnapshot(), 'doc', { owner: ' ', at: T0 })).toThrow(
      /INVALID_INPUT/,
    )
    for (const ttlMs of [0, -1, 1.5, Number.NaN]) {
      expect(() =>
        acquireDocumentLock(createLockSnapshot(), 'doc', { owner: 'Alice', ttlMs, at: T0 }),
      ).toThrow(/ttlMs/)
    }
    expect(() =>
      acquireDocumentLock(createLockSnapshot(), 'doc', { owner: 'Alice', at: 'bad' }),
    ).toThrow(/ISO-8601/)
    expect(() =>
      acquireDocumentLock(createLockSnapshot(), 'doc', {
        owner: 'Alice',
        ttlMs: Number.MAX_SAFE_INTEGER,
        at: T0,
      }),
    ).toThrow(/日期范围/)
  })

  it('DocumentLockService 在实例内共享状态，可从持久化快照恢复并隔离返回副本', () => {
    const service = new DocumentLockService()
    expect(service.acquire('doc-e8', { owner: 'Alice', ttlMs: 30_000, at: T0 }).ok).toBe(true)
    expect(service.acquire('doc-e8', { owner: 'Bob', at: T0 })).toMatchObject({
      ok: false,
      code: 'LOCK_HELD',
    })
    const copy = service.snapshot()
    copy.locks.length = 0
    expect(service.list({ at: T0 })).toHaveLength(1)
    const restored = new DocumentLockService(serializeLockSnapshot(service.snapshot()))
    expect(restored.renew('doc-e8', 'Alice', { ttlMs: 20_000, at: T1 })).toMatchObject({
      ok: true,
      lock: { expiresAt: T2, renewalCount: 1 },
    })
    expect(service.get('doc-e8', { at: T1 })).toMatchObject({ renewalCount: 0 })
    expect(restored.release('doc-e8', 'Alice', { at: T1 }).ok).toBe(true)
  })
})

describe('revision / hash 并发冲突', () => {
  it('相同版本或无期望时通过，纯函数不修改输入', () => {
    const base = makeDoc()
    const beforeBase = structuredClone(base)
    const current = structuredClone(base)
    const beforeCurrent = structuredClone(current)
    expect(checkDocumentConcurrency(base, current)).toEqual({ ok: true })
    expect(
      checkDocumentConcurrency(base, current, {
        expectedRevision: 'rev-1',
        expectedHash: hashBranchDocument(base),
      }),
    ).toEqual({ ok: true })
    assertDocumentUnchanged(base, current, { expectedRevision: 'rev-1' })
    expect(base).toEqual(beforeBase)
    expect(current).toEqual(beforeCurrent)
  })

  it('revision 过期返回作者、时间和实体级语义 diff', () => {
    const base = makeDoc()
    const current = structuredClone(base)
    current.title = '他人更新的共享图'
    current.metadata.revision = 'rev-2'
    current.metadata.author = 'Bob'
    current.metadata.updatedAt = T1
    current.devices[0].name = '已更名断路器'
    current.devices.push({ ...current.devices[0], id: 'dev-b', tag: 'QF2', name: '新增断路器' })
    const result = checkDocumentConcurrency(base, current, { expectedRevision: 'rev-1' })
    expect(result.ok).toBe(false)
    expect(result.conflict).toMatchObject({
      code: 'REVISION_CONFLICT',
      documentId: 'doc-e8',
      expected: { expectedRevision: 'rev-1' },
      actual: { revision: 'rev-2', hash: hashBranchDocument(current) },
      baseChange: { author: '初稿作者', at: T0 },
      currentChange: { author: 'Bob', at: T1 },
    })
    expect(result.conflict?.message).toContain('Bob')
    expect(result.conflict?.message).toContain(T1)
    expect(result.conflict?.changedEntities.map((entity) => entity.id)).toEqual(['dev-a', 'dev-b'])
    expect(result.conflict?.diff.changes.some((change) => change.field === 'name')).toBe(true)
    expect(JSON.parse(JSON.stringify(result))).toEqual(result)
    expect(() => assertDocumentUnchanged(base, current, { expectedRevision: 'rev-1' })).toThrow(
      CollaborationError,
    )
  })

  it('hash 漂移只报 hash 冲突，revision 相同仍不能静默覆盖', () => {
    const base = makeDoc()
    const current = structuredClone(base)
    current.devices[0].tag = 'QF9'
    const result = checkDocumentConcurrency(base, current, {
      expectedRevision: 'rev-1',
      expectedHash: hashBranchDocument(base),
    })
    expect(result.conflict).toMatchObject({ code: 'HASH_CONFLICT', actual: { revision: 'rev-1' } })
    expect(result.conflict?.changedEntities).toEqual([
      expect.objectContaining({ entityType: 'device', id: 'dev-a' }),
    ])
  })

  it('revision 与 hash 同时漂移使用组合错误码，缺少 revision 也视为冲突', () => {
    const base = makeDoc()
    const current = structuredClone(base)
    current.metadata.revision = 'rev-3'
    current.title = '新标题'
    expect(
      checkDocumentConcurrency(base, current, {
        expectedRevision: 'rev-1',
        expectedHash: hashBranchDocument(base),
      }).conflict?.code,
    ).toBe('REVISION_AND_HASH_CONFLICT')
    const missing = emptyDoc()
    delete missing.metadata.revision
    expect(
      checkDocumentConcurrency(base, missing, { expectedRevision: 'rev-1' }).conflict,
    ).toMatchObject({
      code: 'REVISION_CONFLICT',
      actual: { revision: undefined },
    })
  })

  it('支持宿主管理的 revisionNumber 与外部文件 hash 覆盖', () => {
    const base = makeDoc()
    delete base.metadata.revision
    base.metadata.revisionNumber = 7
    const current = structuredClone(base)
    expect(
      checkDocumentConcurrency(base, current, {
        expectedRevision: 7,
        expectedHash: 'external-base-hash',
        currentHash: 'external-base-hash',
        currentRevision: 7,
      }),
    ).toEqual({ ok: true })
    expect(
      checkDocumentConcurrency(base, current, {
        expectedHash: 'external-base-hash',
        currentHash: 'external-current-hash',
      }).conflict?.code,
    ).toBe('HASH_CONFLICT')
  })

  it('元数据变化同样会被语义 hash 检测，无法绕过版本约束', () => {
    const base = makeDoc()
    const current = structuredClone(base)
    current.metadata.author = 'Carol'
    expect(
      checkDocumentConcurrency(base, current, { expectedHash: hashBranchDocument(base) }).conflict
        ?.code,
    ).toBe('HASH_CONFLICT')
  })

  it('拒绝跨文档比较与非法文档，并给出结构化 expected/actual', () => {
    const base = makeDoc()
    expect(() => checkDocumentConcurrency(base, { ...makeDoc(), id: 'other' })).toThrow(
      expect.objectContaining({ code: 'DOCUMENT_MISMATCH', expected: 'doc-e8', actual: 'other' }),
    )
    const invalid = {
      ...makeDoc(),
      devices: [{ id: 'missing-required-fields' }],
    } as unknown as ElecanvsDocument
    expect(() => checkDocumentConcurrency(invalid, base)).toThrow(
      expect.objectContaining({ code: 'DOCUMENT_INVALID' }),
    )
  })
})

describe('三路合并恢复计划', () => {
  it('互不冲突的修改可自动合并', () => {
    const base = makeDoc()
    const ours = structuredClone(base)
    const theirs = structuredClone(base)
    ours.title = '本地标题'
    theirs.devices[0].name = '远端名称'
    const plan = planDocumentMerge(base, ours, theirs)
    expect(plan.strategy).toBe('auto_merge')
    expect(plan.report.complete).toBe(true)
    expect(plan.recommendations).toEqual([])
    expect(plan.report.document).toMatchObject({
      title: '本地标题',
      devices: [expect.objectContaining({ name: '远端名称' })],
    })
  })

  it('双方修改同一字段时给出人工解决建议，不擅自选择', () => {
    const base = makeDoc()
    const ours = structuredClone(base)
    const theirs = structuredClone(base)
    ours.devices[0].name = '本地断路器'
    theirs.devices[0].name = '远端断路器'
    const plan = planDocumentMerge(base, ours, theirs)
    expect(plan.strategy).toBe('manual_resolution')
    expect(plan.report.complete).toBe(false)
    expect(plan.recommendations).toEqual([
      expect.objectContaining({
        kind: 'both_modified',
        suggestion: 'review_then_choose_ours_or_theirs',
      }),
    ])
  })

  it('删除对修改与双方新增均分类并给出针对性建议', () => {
    const base = makeDoc()
    const ours = structuredClone(base)
    const theirs = structuredClone(base)
    ours.devices = []
    ours.wires = []
    theirs.devices[0].name = '保留修改'
    expect(planDocumentMerge(base, ours, theirs).recommendations[0].kind).toBe('delete_modify')

    const empty = emptyDoc()
    const addedOurs = structuredClone(empty)
    const addedTheirs = structuredClone(empty)
    addedOurs.devices.push(makeDoc().devices[0])
    addedTheirs.devices.push(makeDoc().devices[0])
    addedTheirs.devices[0].name = '对方新增'
    expect(planDocumentMerge(empty, addedOurs, addedTheirs).recommendations[0].kind).toBe(
      'added_differently',
    )
  })
})
