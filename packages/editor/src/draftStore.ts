import type { ElecanvsDocument } from '@elecanvs/ir'
import type { DocumentSourceKey } from './constants.js'

const DB_NAME = 'elecanvs-drafts'
const DB_VERSION = 1
const STORE_NAME = 'drafts'
const ACTIVE_KEY = 'active'

/** Each document owns one slot, so editing B never overwrites A's recovery draft. */
export function draftKey(documentId: string): string {
  return `draft:${documentId}`
}

export interface SavedDraft {
  doc: ElecanvsDocument
  sampleKey: DocumentSourceKey
  savedAt: number
  version: 1
  /** Custom symbols registered in the palette when the draft was saved (optional, 6.1). */
  customSymbols?: unknown[]
}

export function isMeaningfulDraft(doc: ElecanvsDocument): boolean {
  return doc.devices.length > 0 || (doc.powerBuses?.length ?? 0) > 0 || doc.wires.length > 0
}

function getIndexedDB(): IDBFactory | null {
  try {
    if (typeof globalThis === 'undefined' || !('indexedDB' in globalThis)) {
      return null
    }
    return globalThis.indexedDB ?? null
  } catch {
    return null
  }
}

function openDraftDB(): Promise<IDBDatabase | null> {
  const idb = getIndexedDB()
  if (!idb) return Promise.resolve(null)

  return new Promise((resolve) => {
    let settled = false
    const finish = (db: IDBDatabase | null) => {
      if (settled) return
      settled = true
      resolve(db)
    }

    try {
      const request = idb.open(DB_NAME, DB_VERSION)
      request.onupgradeneeded = () => {
        try {
          const db = request.result
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME)
          }
        } catch {
          // Schema upgrade failed; handled via onerror/null check below.
        }
      }
      request.onsuccess = () => {
        const db = request.result
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          try {
            db.close()
          } catch {
            // ignore
          }
          finish(null)
          return
        }
        finish(db)
      }
      request.onerror = () => finish(null)
      request.onblocked = () => finish(null)
    } catch {
      finish(null)
    }
  })
}

function isValidSavedDraft(value: unknown): value is SavedDraft {
  if (!value || typeof value !== 'object') return false
  const record = value as Record<string, unknown>
  if (record.version !== 1) return false
  if (typeof record.savedAt !== 'number' || !Number.isFinite(record.savedAt)) return false
  if (typeof record.sampleKey !== 'string') return false
  if (!record.doc || typeof record.doc !== 'object') return false
  const doc = record.doc as Record<string, unknown>
  return Array.isArray(doc.devices) && Array.isArray(doc.wires)
}

export async function saveDraft(draft: Omit<SavedDraft, 'version' | 'savedAt'>): Promise<boolean> {
  const db = await openDraftDB()
  if (!db) return false

  const payload: SavedDraft = {
    doc: draft.doc,
    sampleKey: draft.sampleKey,
    savedAt: Date.now(),
    version: 1,
    ...(draft.customSymbols !== undefined ? { customSymbols: draft.customSymbols } : {}),
  }

  return new Promise((resolve) => {
    let settled = false
    const finish = (ok: boolean) => {
      if (settled) return
      settled = true
      try {
        db.close()
      } catch {
        // ignore
      }
      resolve(ok)
    }

    try {
      const tx = db.transaction(STORE_NAME, 'readwrite')
      tx.oncomplete = () => finish(true)
      tx.onerror = () => finish(false)
      tx.onabort = () => finish(false)
      const store = tx.objectStore(STORE_NAME)
      store.put(payload, draftKey(draft.doc.id))
      // Drop the pre-R-14 single-slot value once it has been copied into a document slot.
      store.delete(ACTIVE_KEY)
    } catch {
      finish(false)
    }
  })
}

/** All valid drafts, newest first, one per document id. */
export async function listDrafts(): Promise<SavedDraft[]> {
  const db = await openDraftDB()
  if (!db) return []

  return new Promise((resolve) => {
    let settled = false
    const finish = (drafts: SavedDraft[]) => {
      if (settled) return
      settled = true
      try {
        db.close()
      } catch {
        // ignore
      }
      resolve(drafts)
    }

    try {
      const tx = db.transaction(STORE_NAME, 'readonly')
      const request = tx.objectStore(STORE_NAME).getAll()
      request.onsuccess = () => {
        const byDocument = new Map<string, SavedDraft>()
        for (const item of Array.isArray(request.result) ? request.result : []) {
          if (!isValidSavedDraft(item)) continue
          const previous = byDocument.get(item.doc.id)
          if (!previous || previous.savedAt < item.savedAt) byDocument.set(item.doc.id, item)
        }
        finish([...byDocument.values()].sort((a, b) => b.savedAt - a.savedAt))
      }
      request.onerror = () => finish([])
      tx.onerror = () => finish([])
      tx.onabort = () => finish([])
    } catch {
      finish([])
    }
  })
}

/** Load one document's draft, or the most recently saved draft when no id is given. */
export async function loadDraft(documentId?: string): Promise<SavedDraft | null> {
  const drafts = await listDrafts()
  if (documentId) return drafts.find((draft) => draft.doc.id === documentId) ?? null
  return drafts[0] ?? null
}

/** Clear one document's draft, or every draft when no id is given. */
export async function clearDraft(documentId?: string): Promise<void> {
  const db = await openDraftDB()
  if (!db) return

  return new Promise((resolve) => {
    let settled = false
    const finish = () => {
      if (settled) return
      settled = true
      try {
        db.close()
      } catch {
        // ignore
      }
      resolve()
    }

    try {
      const tx = db.transaction(STORE_NAME, 'readwrite')
      tx.oncomplete = () => finish()
      tx.onerror = () => finish()
      tx.onabort = () => finish()
      const store = tx.objectStore(STORE_NAME)
      if (!documentId) {
        store.clear()
        return
      }
      const request = store.openCursor()
      request.onsuccess = () => {
        const cursor = request.result
        if (!cursor) return
        const value = cursor.value as Partial<SavedDraft> | undefined
        if (value?.doc?.id === documentId) cursor.delete()
        cursor.continue()
      }
    } catch {
      finish()
    }
  })
}
