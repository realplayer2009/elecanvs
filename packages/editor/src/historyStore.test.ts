import { beforeEach, describe, expect, it } from 'vitest'
import { IDBFactory } from 'fake-indexeddb'
import type { VersionSnapshot } from '@elecanvs/ir'
import { listSnapshots, putSnapshot } from './historyStore.js'

function snapshot(documentId: string, createdAt: number): VersionSnapshot {
  return {
    id: `${documentId}-${createdAt}`,
    documentId,
    createdAt,
    label: `snap-${createdAt}`,
    reason: 'manual',
    doc: { id: documentId, title: documentId, devices: [], wires: [] },
  } as unknown as VersionSnapshot
}

describe('historyStore index and budgets', () => {
  beforeEach(() => {
    globalThis.indexedDB = new IDBFactory()
  })

  it('queries one document through the documentId index, newest first', async () => {
    await putSnapshot(snapshot('a', 1))
    await putSnapshot(snapshot('b', 2))
    await putSnapshot(snapshot('a', 3))
    expect((await listSnapshots('a')).map((item) => item.createdAt)).toEqual([3, 1])
    expect(await listSnapshots()).toHaveLength(3)
  })

  it('keeps the newest N snapshots per document', async () => {
    await putSnapshot(snapshot('a', 1), 2)
    await putSnapshot(snapshot('a', 2), 2)
    const removed = await putSnapshot(snapshot('a', 3), 2)
    expect(removed).toEqual(['a-1'])
    expect((await listSnapshots('a')).map((item) => item.createdAt)).toEqual([3, 2])
  })

  it('evicts the oldest snapshots across documents when the global count is exceeded', async () => {
    await putSnapshot(snapshot('a', 1), 30, { maxTotal: 2 })
    await putSnapshot(snapshot('b', 2), 30, { maxTotal: 2 })
    const removed = await putSnapshot(snapshot('c', 3), 30, { maxTotal: 2 })
    expect(removed).toEqual(['a-1'])
    expect((await listSnapshots()).map((item) => item.documentId)).toEqual(['c', 'b'])
  })

  it('evicts old snapshots when the global byte budget is exceeded', async () => {
    await putSnapshot(snapshot('a', 1), 30, { maxBytes: 1 })
    const removed = await putSnapshot(snapshot('b', 2), 30, { maxBytes: 1 })
    expect(removed).toEqual(['a-1'])
    expect((await listSnapshots()).map((item) => item.documentId)).toEqual(['b'])
  })
})
