import type { ElecanvsDocument } from '@elecanvs/ir'
import type { DocumentSourceKey } from './constants.js'

const DB_NAME = 'elecanvs-drafts'
const DB_VERSION = 1
const STORE_NAME = 'drafts'
const ACTIVE_KEY = 'active'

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
      tx.objectStore(STORE_NAME).put(payload, ACTIVE_KEY)
    } catch {
      finish(false)
    }
  })
}

export async function loadDraft(): Promise<SavedDraft | null> {
  const db = await openDraftDB()
  if (!db) return null

  return new Promise((resolve) => {
    let settled = false
    const finish = (draft: SavedDraft | null) => {
      if (settled) return
      settled = true
      try {
        db.close()
      } catch {
        // ignore
      }
      resolve(draft)
    }

    try {
      const tx = db.transaction(STORE_NAME, 'readonly')
      const request = tx.objectStore(STORE_NAME).get(ACTIVE_KEY)
      request.onsuccess = () => {
        finish(isValidSavedDraft(request.result) ? request.result : null)
      }
      request.onerror = () => finish(null)
      tx.onerror = () => finish(null)
      tx.onabort = () => finish(null)
    } catch {
      finish(null)
    }
  })
}

export async function clearDraft(): Promise<void> {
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
      tx.objectStore(STORE_NAME).delete(ACTIVE_KEY)
    } catch {
      finish()
    }
  })
}
