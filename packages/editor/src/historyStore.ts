import type { VersionSnapshot } from '@elecanvs/ir'

const DB_NAME = 'elecanvs-history'
const DB_VERSION = 1
const STORE_NAME = 'snapshots'
const MAX_SNAPSHOTS_PER_DOCUMENT = 30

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
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME, { keyPath: 'id' })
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
      const request = tx.objectStore(STORE_NAME).getAll()
      request.onsuccess = () => {
        const all = Array.isArray(request.result) ? request.result.filter(isValidSnapshot) : []
        const filtered = documentId ? all.filter((s) => s.documentId === documentId) : all
        filtered.sort((a, b) => b.createdAt - a.createdAt)
        finish(filtered)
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
      tx.oncomplete = () => finish(removed)
      tx.onerror = () => finish(null)
      tx.onabort = () => finish(null)
      store.put(snapshot)
      const listReq = store.getAll()
      listReq.onsuccess = () => {
        const all = Array.isArray(listReq.result) ? listReq.result.filter(isValidSnapshot) : []
        const sameDoc = all
          .filter((s) => s.documentId === snapshot.documentId && s.id !== snapshot.id)
          .sort((a, b) => b.createdAt - a.createdAt)
        const overflow = sameDoc.slice(Math.max(0, max - 1))
        for (const stale of overflow) {
          removed.push(stale.id)
          store.delete(stale.id)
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
