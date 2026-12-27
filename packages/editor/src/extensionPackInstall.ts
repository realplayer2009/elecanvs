import { EXTENSION_SYMBOL_PACKS, type SymbolRegistry } from '@elecanvs/symbols'

/** Register every missing extension-pack symbol without replacing user custom symbols. */
export function installMissingExtensionSymbols(registry: SymbolRegistry): number {
  let added = 0
  for (const pack of EXTENSION_SYMBOL_PACKS) {
    for (const symbol of pack.symbols) {
      if (registry.resolve(symbol.id)) continue
      if (registry.register(symbol).valid) added += 1
    }
  }
  return added
}
