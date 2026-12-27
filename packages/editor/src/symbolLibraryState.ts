import { EXTENSION_SYMBOL_IDS } from '@elecanvs/symbols'

export const HIDDEN_SYMBOLS_KEY = 'elecanvs.hiddenSymbols'

export function normalizeHiddenSymbolIds(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return [...new Set(value.filter((id): id is string => typeof id === 'string' && id.length > 0))]
}

export function readHiddenSymbolIds(): string[] {
  try {
    const raw = window.localStorage.getItem(HIDDEN_SYMBOLS_KEY)
    return normalizeHiddenSymbolIds(raw ? JSON.parse(raw) : [])
  } catch {
    return []
  }
}

export function writeHiddenSymbolIds(ids: Iterable<string>): void {
  try {
    window.localStorage.setItem(
      HIDDEN_SYMBOLS_KEY,
      JSON.stringify(normalizeHiddenSymbolIds([...ids])),
    )
  } catch {
    // ignore storage failures
  }
}

export function isExtensionSymbolId(id: string): boolean {
  return EXTENSION_SYMBOL_IDS.has(id)
}

/** Extension packs are stored in the custom registry but are not user-custom symbols. */
export function isPermanentCustomSymbol(id: string, customIds: ReadonlySet<string>): boolean {
  return customIds.has(id) && !isExtensionSymbolId(id)
}

export function partitionLibrarySymbols<T extends { id: string }>(
  symbols: readonly T[],
  hiddenIds: ReadonlySet<string>,
): { visible: T[]; deleted: T[] } {
  const visible: T[] = []
  const deleted: T[] = []
  for (const symbol of symbols) {
    ;(hiddenIds.has(symbol.id) ? deleted : visible).push(symbol)
  }
  return { visible, deleted }
}
