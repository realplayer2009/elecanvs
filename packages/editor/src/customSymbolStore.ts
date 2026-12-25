const DB_NAME = 'elecanvs-symbols'
const DB_VERSION = 1
const STORE_NAME = 'customSymbols'
const KEY = 'custom'

function openSymbolDB(): Promise<IDBDatabase | null> {
  try {
    if (typeof globalThis === 'undefined' || !('indexedDB' in globalThis))
      return Promise.resolve(null)
    const idb = globalThis.indexedDB
    if (!idb) return Promise.resolve(null)
    return new Promise((resolve) => {
      const request = idb.open(DB_NAME, DB_VERSION)
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(STORE_NAME))
          request.result.createObjectStore(STORE_NAME)
      }
      request.onsuccess = () => {
        const db = request.result
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.close()
          resolve(null)
          return
        }
        resolve(db)
      }
      request.onerror = () => resolve(null)
      request.onblocked = () => resolve(null)
    })
  } catch {
    return Promise.resolve(null)
  }
}

/** Returns the stored array, or null when IndexedDB has no record / is unavailable. */
export async function loadCustomSymbolsFromDB(): Promise<unknown[] | null> {
  const db = await openSymbolDB()
  if (!db) return null
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly')
      const request = tx.objectStore(STORE_NAME).get(KEY)
      request.onsuccess = () => {
        db.close()
        resolve(Array.isArray(request.result) ? request.result : null)
      }
      request.onerror = () => {
        db.close()
        resolve(null)
      }
      tx.onerror = () => resolve(null)
      tx.onabort = () => resolve(null)
    } catch {
      db.close()
      resolve(null)
    }
  })
}

export async function saveCustomSymbolsToDB(symbols: unknown[]): Promise<boolean> {
  const db = await openSymbolDB()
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
      tx.objectStore(STORE_NAME).put(symbols, KEY)
    } catch {
      finish(false)
    }
  })
}
