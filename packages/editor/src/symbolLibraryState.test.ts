import { afterEach, describe, expect, it, vi } from 'vitest'
import { EXTENSION_SYMBOL_IDS } from '@elecanvs/symbols'
import {
  HIDDEN_SYMBOLS_KEY,
  isPermanentCustomSymbol,
  normalizeHiddenSymbolIds,
  partitionLibrarySymbols,
  readHiddenSymbolIds,
  writeHiddenSymbolIds,
} from './symbolLibraryState'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('symbol library state', () => {
  it('normalizes and partitions hidden symbol ids', () => {
    expect(normalizeHiddenSymbolIds(['a', '', 'a', 2, 'b'])).toEqual(['a', 'b'])
    const symbols = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
    expect(partitionLibrarySymbols(symbols, new Set(['b']))).toEqual({
      visible: [{ id: 'a' }, { id: 'c' }],
      deleted: [{ id: 'b' }],
    })
  })

  it('treats extension-pack symbols as removable but not permanently custom', () => {
    const extensionId = [...EXTENSION_SYMBOL_IDS][0]
    const customIds = new Set(['user_symbol', extensionId])
    expect(isPermanentCustomSymbol('user_symbol', customIds)).toBe(true)
    expect(isPermanentCustomSymbol('builtin_symbol', customIds)).toBe(false)
    expect(isPermanentCustomSymbol('missing', customIds)).toBe(false)
    expect(isPermanentCustomSymbol(extensionId, customIds)).toBe(false)
  })

  it('persists hidden ids in localStorage and survives malformed data', () => {
    const store = new Map<string, string>()
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => store.set(key, value),
      },
    })

    writeHiddenSymbolIds(['a', 'b', 'a'])
    expect(store.get(HIDDEN_SYMBOLS_KEY)).toBe('["a","b"]')
    expect(readHiddenSymbolIds()).toEqual(['a', 'b'])
    store.set(HIDDEN_SYMBOLS_KEY, '{bad json')
    expect(readHiddenSymbolIds()).toEqual([])
  })
})
