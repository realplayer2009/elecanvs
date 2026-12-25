import type { VersionSnapshot } from '@elecanvs/ir'

const DB_NAME = 'elecanvs-history'
const DB_VERSION = 2
const STORE_NAME = 'snapshots'
const MAX_SNAPSHOTS_PER_DOCUMENT = 30
export const MAX_HISTORY_SNAPSHOTS = 120
export const MAX_HISTORY_BYTES = 8 * 1024 * 1024

export interface HistoryBudget {
  maxTotal?: number
  maxBytes?: number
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

function openHistoryDB(): Promise<IDBDatabase | null> {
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
          const tx = request.transaction
          if (!tx) return
          let store: IDBObjectStore
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            store = db.createObjectStore(STORE_NAME, { keyPath: 'id' })
          } else {
            store = tx.objectStore(STORE_NAME)
          }
          if (!store.indexNames.contains('by-documentId')) {
            store.createIndex('by-documentId', 'documentId', { unique: false })
          }
        } catch {
          // Schema upgrade failed; handled via the contains() check below.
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

function isValidSnapshot(value: unknown): value is VersionSnapshot {
  if (!value || typeof value !== 'object') return false
  const record = value as Record<string, unknown>
  if (typeof record.id !== 'string' || typeof record.documentId !== 'string') return false
  if (typeof record.createdAt !== 'number' || !Number.isFinite(record.createdAt)) return false
  if (typeof record.label !== 'string') return false
  if (!record.doc || typeof record.doc !== 'object') return false
  const doc = record.doc as Record<string, unknown>
  return Array.isArray(doc.devices) && Array.isArray(doc.wires)
}

/** List stored snapshots (newest first), optionally limited to one document id. */
export async function listSnapshots(documentId?: string): Promise<VersionSnapshot[]> {
  const db = await openHistoryDB()
  if (!db) return []

  return new Promise((resolve) => {
    let settled = false
    const finish = (items: VersionSnapshot[]) => {
      if (settled) return
      settled = true
      try {
        db.close()
      } catch {
        // ignore
      }
      resolve(items)
    }

    try {
      const tx = db.transaction(STORE_NAME, 'readonly')
      const store = tx.objectStore(STORE_NAME)
      const request = documentId ? store.index('by-documentId').getAll(documentId) : store.getAll()
      request.onsuccess = () => {
        const all = Array.isArray(request.result) ? request.result.filter(isValidSnapshot) : []
        all.sort((a, b) => b.createdAt - a.createdAt)
        finish(all)
      }
      request.onerror = () => finish([])
      tx.onerror = () => finish([])
      tx.onabort = () => finish([])
    } catch {
      finish([])
    }
  })
}

/**
 * Store a snapshot and keep at most `max` snapshots per document (newest kept).
 * Returns the pruned list of snapshot ids that were removed, or null when IndexedDB is unavailable.
 */
export async function putSnapshot(
  snapshot: VersionSnapshot,
  max = MAX_SNAPSHOTS_PER_DOCUMENT,
  budget: HistoryBudget = {},
): Promise<string[] | null> {
  const db = await openHistoryDB()
  if (!db) return null

  return new Promise((resolve) => {
    let settled = false
    const finish = (removed: string[] | null) => {
      if (settled) return
      settled = true
      try {
        db.close()
      } catch {
        // ignore
      }
      resolve(removed)
    }

    try {
      const tx = db.transaction(STORE_NAME, 'readwrite')
      const store = tx.objectStore(STORE_NAME)
      const removed: string[] = []
      const maxTotal = Math.max(1, budget.maxTotal ?? MAX_HISTORY_SNAPSHOTS)
      const maxBytes = Math.max(1, budget.maxBytes ?? MAX_HISTORY_BYTES)
      tx.oncomplete = () => finish(removed)
      tx.onerror = () => finish(null)
      tx.onabort = () => finish(null)
      store.put(snapshot)
      const listReq = store.getAll()
      listReq.onsuccess = () => {
        const all = Array.isArray(listReq.result) ? listReq.result.filter(isValidSnapshot) : []
        if (!all.some((item) => item.id === snapshot.id)) all.push(snapshot)
        const victims = new Set<string>()
        // 1. Per-document cap (newest kept).
        const byDocument = new Map<string, VersionSnapshot[]>()
        for (const item of all) {
          const list = byDocument.get(item.documentId) ?? []
          list.push(item)
          byDocument.set(item.documentId, list)
        }
        for (const list of byDocument.values()) {
          list.sort((a, b) => b.createdAt - a.createdAt)
          for (const stale of list.slice(max)) victims.add(stale.id)
        }
        // 2. Global count / byte budgets, evicting the oldest non-new snapshots first.
        const survivors = all.filter((item) => !victims.has(item.id))
        let count = survivors.length
        let bytes = survivors.reduce((sum, item) => sum + JSON.stringify(item).length * 2, 0)
        const oldestFirst = [...survivors].sort((a, b) => a.createdAt - b.createdAt)
        for (const stale of oldestFirst) {
          if (count <= maxTotal && bytes <= maxBytes) break
          if (stale.id === snapshot.id) continue
          victims.add(stale.id)
          count -= 1
          bytes -= JSON.stringify(stale).length * 2
        }
        for (const id of victims) {
          removed.push(id)
          store.delete(id)
        }
      }
    } catch {
      finish(null)
    }
  })
}

export async function deleteSnapshot(id: string): Promise<boolean> {
  const db = await openHistoryDB()
  if (!db) return false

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
      tx.objectStore(STORE_NAME).delete(id)
    } catch {
      finish(false)
    }
  })
}

/** Delete every stored snapshot, or only those of one document. */
export async function clearSnapshots(documentId?: string): Promise<boolean> {
  const db = await openHistoryDB()
  if (!db) return false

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
      const store = tx.objectStore(STORE_NAME)
      tx.oncomplete = () => finish(true)
      tx.onerror = () => finish(false)
      tx.onabort = () => finish(false)
      if (!documentId) {
        store.clear()
        return
      }
      const req = store.getAll()
      req.onsuccess = () => {
        const all = Array.isArray(req.result) ? req.result.filter(isValidSnapshot) : []
        for (const snapshot of all) {
          if (snapshot.documentId === documentId) store.delete(snapshot.id)
        }
      }
    } catch {
      finish(false)
    }
  })
}
