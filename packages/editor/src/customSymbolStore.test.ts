import { beforeEach, describe, expect, it } from 'vitest'
import { IDBFactory } from 'fake-indexeddb'
import { loadCustomSymbolsFromDB, saveCustomSymbolsToDB } from './customSymbolStore.js'

describe('customSymbolStore', () => {
  beforeEach(() => {
    globalThis.indexedDB = new IDBFactory()
  })

  it('round-trips the project custom symbol array', async () => {
    expect(await loadCustomSymbolsFromDB()).toBeNull()
    await expect(saveCustomSymbolsToDB([{ id: 'custom-a' }])).resolves.toBe(true)
    expect(await loadCustomSymbolsFromDB()).toEqual([{ id: 'custom-a' }])
  })

  it('reports failure when IndexedDB is unavailable', async () => {
    const original = globalThis.indexedDB
    Object.defineProperty(globalThis, 'indexedDB', { value: undefined, configurable: true })
    try {
      await expect(saveCustomSymbolsToDB([])).resolves.toBe(false)
      await expect(loadCustomSymbolsFromDB()).resolves.toBeNull()
    } finally {
      Object.defineProperty(globalThis, 'indexedDB', { value: original, configurable: true })
    }
  })
})
