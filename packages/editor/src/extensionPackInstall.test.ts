import { describe, expect, it } from 'vitest'
import { EXTENSION_SYMBOL_PACKS, SYMBOL_LIBRARY, createSymbolRegistry } from '@elecanvs/symbols'
import { installMissingExtensionSymbols } from './extensionPackInstall'

describe('extension pack default installation', () => {
  it('installs all pack symbols into an empty registry exactly once', () => {
    const registry = createSymbolRegistry()
    const expected = EXTENSION_SYMBOL_PACKS.reduce((sum, pack) => sum + pack.symbols.length, 0)

    expect(installMissingExtensionSymbols(registry)).toBe(expected)
    expect(registry.getCustomSymbols()).toHaveLength(expected)
    expect(registry.getAllSymbols()).toHaveLength(SYMBOL_LIBRARY.length + expected)
    expect(installMissingExtensionSymbols(registry)).toBe(0)
  })

  it('keeps already registered pack and user symbols', () => {
    const registry = createSymbolRegistry()
    const first = EXTENSION_SYMBOL_PACKS[0].symbols[0]
    registry.register(first)

    const added = installMissingExtensionSymbols(registry)
    expect(added).toBe(
      EXTENSION_SYMBOL_PACKS.reduce((sum, pack) => sum + pack.symbols.length, 0) - 1,
    )
    expect(registry.resolve(first.id)?.id).toBe(first.id)
  })
})
