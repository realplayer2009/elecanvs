import { beforeEach, describe, expect, it, vi } from 'vitest'
import { IDBFactory } from 'fake-indexeddb'
import type { ElecanvsDocument } from '@elecanvs/ir'
import { clearDraft, draftKey, listDrafts, loadDraft, saveDraft } from './draftStore.js'

function doc(id: string, title = id): ElecanvsDocument {
  return { id, title, devices: [], wires: [], sheets: [] } as unknown as ElecanvsDocument
}

describe('draftStore per-document slots', () => {
  beforeEach(() => {
    globalThis.indexedDB = new IDBFactory()
  })

  it('keeps drafts for different documents without overwriting each other', async () => {
    const now = vi.spyOn(Date, 'now')
    now.mockReturnValueOnce(1000)
    await saveDraft({ doc: doc('a', 'Alpha'), sampleKey: 'custom' })
    now.mockReturnValueOnce(2000)
    await saveDraft({ doc: doc('b', 'Beta'), sampleKey: 'cabinet' })

    expect((await listDrafts()).map((draft) => draft.doc.id)).toEqual(['b', 'a'])
    expect((await loadDraft('a'))?.doc.title).toBe('Alpha')
    expect((await loadDraft('b'))?.doc.title).toBe('Beta')
    expect((await loadDraft())?.doc.id).toBe('b')
    now.mockRestore()
  })

  it('clears only the requested document slot', async () => {
    await saveDraft({ doc: doc('a'), sampleKey: 'custom' })
    await saveDraft({ doc: doc('b'), sampleKey: 'custom' })
    await clearDraft('a')
    expect(await loadDraft('a')).toBeNull()
    expect((await loadDraft('b'))?.doc.id).toBe('b')
  })

  it('migrates the legacy active slot and removes it on the next save', async () => {
    await new Promise<void>((resolve, reject) => {
      const request = globalThis.indexedDB.open('elecanvs-drafts', 1)
      request.onupgradeneeded = () => request.result.createObjectStore('drafts')
      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        const db = request.result
        const tx = db.transaction('drafts', 'readwrite')
        tx.objectStore('drafts').put(
          { doc: doc('legacy'), sampleKey: 'custom', savedAt: 10, version: 1 },
          'active',
        )
        tx.oncomplete = () => {
          db.close()
          resolve()
        }
        tx.onerror = () => reject(tx.error)
      }
    })

    expect((await listDrafts())[0]?.doc.id).toBe('legacy')
    expect(draftKey('a')).toBe('draft:a')
    await saveDraft({ doc: doc('fresh'), sampleKey: 'custom' })
    expect((await listDrafts()).map((draft) => draft.doc.id)).toEqual(['fresh'])
  })

  it('reports false instead of throwing when IndexedDB is unavailable', async () => {
    const original = globalThis.indexedDB
    Object.defineProperty(globalThis, 'indexedDB', { value: undefined, configurable: true })
    try {
      await expect(saveDraft({ doc: doc('a'), sampleKey: 'custom' })).resolves.toBe(false)
      await expect(listDrafts()).resolves.toEqual([])
    } finally {
      Object.defineProperty(globalThis, 'indexedDB', { value: original, configurable: true })
    }
  })
})
