import { describe, expect, it } from 'vitest'
import {
  SAMPLE_CABINET_WIRING,
  buildPatch,
  createVersionSnapshot,
  diffVersionSnapshots,
  pruneVersionHistory,
  restoreVersionSnapshot,
  summarizeVersionDiff,
} from './index.js'
import type { ElecanvsDocument, VersionSnapshot } from './index.js'

function makeDoc(title = '原始版本'): ElecanvsDocument {
  const doc = structuredClone(SAMPLE_CABINET_WIRING)
  doc.title = title
  return doc
}

function snapshotAt(id: string, createdAt: number): VersionSnapshot {
  return createVersionSnapshot(makeDoc(id), { id, createdAt })
}

describe('createVersionSnapshot', () => {
  it('captures metadata, stats and a deep copy without affecting the source', () => {
    const doc = makeDoc()
    const snapshot = createVersionSnapshot(doc, {
      id: 'vs-test',
      createdAt: 1_700_000_000_000,
      reason: 'initial',
      label: '导入初始版本',
    })
    expect(snapshot).toMatchObject({
      id: 'vs-test',
      documentId: doc.id,
      title: doc.title,
      label: '导入初始版本',
      reason: 'initial',
      createdAt: 1_700_000_000_000,
      stats: { devices: doc.devices.length, wires: doc.wires.length, sheets: 2 },
    })
    snapshot.doc.devices[0].name = '快照内修改'
    snapshot.doc.metadata.author = 'Snapshot'
    expect(doc.devices[0].name).not.toBe('快照内修改')
    expect(doc.metadata.author).not.toBe('Snapshot')
  })

  it('generates unique default ids and readable labels', () => {
    const doc = makeDoc()
    const a = createVersionSnapshot(doc, { createdAt: 1_700_000_000_000 })
    const b = createVersionSnapshot(doc, { createdAt: 1_700_000_000_000 })
    expect(a.id).toMatch(/^vs-[a-z0-9]+-[a-z0-9]+$/)
    expect(a.id).not.toBe(b.id)
    expect(a.reason).toBe('manual')
    expect(a.label).toContain('版本 ')
  })

  it('counts the implicit default sheet for legacy documents', () => {
    const doc = makeDoc()
    delete doc.sheets
    expect(createVersionSnapshot(doc).stats.sheets).toBe(1)
  })
})

describe('pruneVersionHistory', () => {
  it('keeps the newest N in ascending createdAt order without mutating input', () => {
    const input = [snapshotAt('old', 100), snapshotAt('new', 300), snapshotAt('middle', 200)]
    const before = structuredClone(input)
    const result = pruneVersionHistory(input, 2)
    expect(result.map((item) => item.id)).toEqual(['middle', 'new'])
    expect(input).toEqual(before)
    expect(result).not.toBe(input)
  })

  it('defaults to 30, handles zero and preserves stable tie order', () => {
    const input = Array.from({ length: 35 }, (_, index) => snapshotAt(`v${index}`, index))
    expect(pruneVersionHistory(input)).toHaveLength(30)
    expect(pruneVersionHistory(input)[0].id).toBe('v5')
    expect(pruneVersionHistory(input, 0)).toEqual([])
    const tied = [snapshotAt('a', 1), snapshotAt('b', 1), snapshotAt('c', 1)]
    expect(pruneVersionHistory(tied, 2).map((item) => item.id)).toEqual(['b', 'c'])
  })
})

describe('version restore and diff', () => {
  it('restores an old snapshot with generated patches and a meaningful diff', () => {
    const original = makeDoc()
    const snapshot = createVersionSnapshot(original, { reason: 'manual' })
    const current = structuredClone(original)
    current.title = '当前版本'
    current.devices.push({ ...structuredClone(current.devices[0]), id: 'new-device' })
    // Remove a trailing wire so the add_wire append order reproduces the snapshot.
    current.wires = current.wires.slice(0, -1)
    const currentBefore = structuredClone(current)
    const snapshotBefore = structuredClone(snapshot)
    const result = restoreVersionSnapshot(current, snapshot)
    expect(result.ok).toBe(true)
    expect(result.issues).toEqual([])
    expect(result.applied).toBe(result.ops.length)
    expect(result.ops.length).toBeGreaterThan(0)
    expect(result.document).toEqual(snapshot.doc)
    expect(result.diff.removedDeviceIds).toContain('new-device')
    expect(result.diff.addedWireIds).toContain('w18')
    expect(summarizeVersionDiff(result.diff)).toContain('删除 1 台')
    expect(summarizeVersionDiff(result.diff)).toContain('新增 1 条')
    expect(current).toEqual(currentBefore)
    expect(snapshot).toEqual(snapshotBefore)
  })

  it('returns an unchanged deep copy and diagnostic ops when restore is invalid', () => {
    const current = makeDoc('当前版本')
    const invalidSnapshot = createVersionSnapshot(makeDoc('旧版本'))
    invalidSnapshot.doc.title = ''
    const before = structuredClone(current)
    const result = restoreVersionSnapshot(current, invalidSnapshot)
    expect(result.ok).toBe(false)
    expect(result.applied).toBe(0)
    expect(result.ops.length).toBeGreaterThan(0)
    expect(result.issues[0]).toMatchObject({ code: 'SCHEMA_INVALID', op: 'document' })
    expect(result.document).toEqual(before)
    expect(result.document).not.toBe(current)
    expect(result.document.devices).not.toBe(current.devices)
    expect(result.diff.summary).toBe(diffVersionSnapshots(current, current).summary)
  })

  it('treats restoring an identical snapshot as a true no-op', () => {
    const current = makeDoc()
    const snapshot = createVersionSnapshot(current)
    expect(buildPatch(current, snapshot.doc)).toEqual([])
    const result = restoreVersionSnapshot(current, snapshot)
    expect(result.ok).toBe(true)
    expect(result.applied).toBe(0)
    expect(result.ops).toEqual([])
    expect(result.document).toEqual(current)
    expect(result.document).not.toBe(current)
  })

  it('restores snapshots exactly when nets or array order differ', () => {
    const original = makeDoc()
    const snapshot = createVersionSnapshot(original)
    const current = structuredClone(original)
    current.nets = [...current.nets].reverse()
    current.wires = [...current.wires].reverse()
    current.devices = [...current.devices].reverse()
    const before = structuredClone(current)

    const result = restoreVersionSnapshot(current, snapshot)
    expect(result.ok).toBe(true)
    expect(result.issues).toEqual([])
    expect(result.document).toEqual(snapshot.doc)
    expect(result.document).not.toBe(snapshot.doc)
    expect(result.document).not.toBe(current)
    expect(result.document.nets.map((net) => net.id)).toEqual(
      snapshot.doc.nets.map((net) => net.id),
    )
    expect(result.document.wires.map((wire) => wire.id)).toEqual(
      snapshot.doc.wires.map((wire) => wire.id),
    )
    expect(result.applied).toBeGreaterThan(0)
    expect(result.diff.summary).toContain('设备: +0 / ~0 / -0')
    expect(current).toEqual(before)
  })

  it('restores optional-field absence and emptiness exactly', () => {
    const original = makeDoc()
    delete original.groups
    const snapshot = createVersionSnapshot(original)
    const current = structuredClone(original)
    current.groups = []
    const result = restoreVersionSnapshot(current, snapshot)
    expect(result.ok).toBe(true)
    expect(result.document).toEqual(snapshot.doc)
    expect(result.document.groups).toBeUndefined()
    expect(result.applied).toBeGreaterThan(0)
  })

  it('summarizes unchanged and entity-level version diffs in Chinese', () => {
    const doc = makeDoc()
    expect(summarizeVersionDiff(diffVersionSnapshots(doc, doc))).toBe('无变化')
    const changed = structuredClone(doc)
    changed.groups!.push({ id: 'g-new', label: '新分组', x: 0, y: 0, width: 10, height: 10 })
    changed.harnesses.push({ id: 'h-new', tag: 'H-new', wireIds: [] })
    const summary = summarizeVersionDiff(diffVersionSnapshots(doc, changed))
    expect(summary).toContain('新增 1 个')
    expect(summary).toContain('线束')
  })
})
