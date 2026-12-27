import { createId, type Device } from '@elecanvs/ir'
import type { SymbolDefinition } from './builtinSymbols.js'
import { BUILT_IN_SYMBOL_IDS, SYMBOL_LIBRARY, SYMBOL_MAP } from './builtinSymbols.js'
import { normalizeCustomSymbol, type CustomSymbolResult } from './customSymbols.js'
import type { SymbolValidationIssue } from './validateSymbols.js'

export interface SymbolRegistry {
  register(input: unknown): CustomSymbolResult
  replace(inputs: unknown[]): { added: SymbolDefinition[]; issues: SymbolValidationIssue[] }
  unregister(id: string): boolean
  clear(): void
  getCustomSymbols(): SymbolDefinition[]
  getAllSymbols(): SymbolDefinition[]
  resolve(symbolId: string): SymbolDefinition | undefined
  instantiateDevice(
    symbolId: string,
    index: number,
    x: number,
    y: number,
    locale?: 'zh' | 'en',
  ): Device
}

/** Clone a symbol definition so callers can never mutate registry state. */
function cloneSymbol(symbol: SymbolDefinition): SymbolDefinition {
  return {
    ...symbol,
    ports: symbol.ports.map((port) => ({ ...port })),
    ...(symbol.aliases ? { aliases: [...symbol.aliases] } : {}),
    ...(symbol.keywords ? { keywords: [...symbol.keywords] } : {}),
  }
}

function buildDevice(
  sym: SymbolDefinition,
  symbolId: string,
  index: number,
  x: number,
  y: number,
  locale: 'zh' | 'en',
): Device {
  const tag = `${sym.defaultTagPrefix}${index}`
  const meta: Record<string, string | number | boolean> = {}
  if (sym.minPortSpacing !== undefined) meta.genericMinPortSpacing = sym.minPortSpacing
  if (sym.portLabelFontSize !== undefined) meta.genericPortLabelFontSize = sym.portLabelFontSize
  if (sym.hideLabelsByDefault) {
    meta.tagLabelHidden = true
    meta.nameLabelHidden = true
    meta.portLabelsHidden = true
  }
  return {
    id: createId('dev_' + symbolId),
    tag,
    symbolId: sym.id,
    name: locale === 'en' ? (sym.nameEn ?? sym.name) : sym.name,
    category: sym.category,
    width: sym.width,
    height: sym.height,
    x,
    y,
    spec: sym.defaultSpec,
    ports: sym.ports.map((p) => ({ ...p })),
    ...(sym.itemKind ? { itemKind: sym.itemKind } : {}),
    ...(Object.keys(meta).length > 0 ? { meta } : {}),
  }
}

/**
 * Create an isolated symbol registry (e.g. scoped to one project/editor session).
 *
 * Each registry owns its own custom symbols; registries never leak into each
 * other or into the process-wide default registry. Built-in symbols are shared
 * as deeply frozen definitions and can never be shadowed or mutated: any custom
 * symbol whose id conflicts with a built-in is rejected with CUSTOM_ID_CONFLICT.
 */
export function createSymbolRegistry(initialCustom: unknown[] = []): SymbolRegistry {
  const customSymbols = new Map<string, SymbolDefinition>()

  const register = (input: unknown): CustomSymbolResult => {
    const result = normalizeCustomSymbol(input)
    if (!result.valid || !result.symbol) return result
    if (BUILT_IN_SYMBOL_IDS.has(result.symbol.id)) {
      return {
        valid: false,
        issues: [
          {
            code: 'CUSTOM_ID_CONFLICT',
            path: 'id',
            message: `id "${result.symbol.id}" conflicts with a built-in symbol`,
            symbolId: result.symbol.id,
          },
        ],
      }
    }
    const symbol = cloneSymbol(result.symbol)
    customSymbols.set(symbol.id, symbol)
    return { valid: true, issues: [], symbol: cloneSymbol(symbol) }
  }

  const replace = (
    inputs: unknown[],
  ): { added: SymbolDefinition[]; issues: SymbolValidationIssue[] } => {
    customSymbols.clear()
    const added: SymbolDefinition[] = []
    const issues: SymbolValidationIssue[] = []
    const items = Array.isArray(inputs) ? inputs : []
    for (const input of items) {
      const result = register(input)
      if (result.valid && result.symbol) {
        added.push(result.symbol)
      } else {
        for (const issue of result.issues) issues.push(issue)
      }
    }
    return { added, issues }
  }

  const findSymbol = (symbolId: string): SymbolDefinition | undefined =>
    SYMBOL_MAP.get(symbolId) ?? customSymbols.get(symbolId)

  const listCustomSymbols = (): SymbolDefinition[] => [...customSymbols.values()].map(cloneSymbol)

  // Seed initial custom symbols without throwing: invalid/conflicting items are skipped.
  for (const item of Array.isArray(initialCustom) ? initialCustom : []) {
    register(item)
  }

  return {
    register,
    replace,
    unregister(id: string): boolean {
      return customSymbols.delete(id)
    },
    clear(): void {
      customSymbols.clear()
    },
    getCustomSymbols: listCustomSymbols,
    /** Built-in library followed by registered custom symbols. */
    getAllSymbols(): SymbolDefinition[] {
      return [...SYMBOL_LIBRARY.map(cloneSymbol), ...listCustomSymbols()]
    },
    /** Resolve a built-in or registered custom symbol by id. */
    resolve(symbolId: string): SymbolDefinition | undefined {
      const symbol = findSymbol(symbolId)
      return symbol ? cloneSymbol(symbol) : undefined
    },
    instantiateDevice(
      symbolId: string,
      index: number,
      x: number,
      y: number,
      locale: 'zh' | 'en' = 'zh',
    ): Device {
      const sym = findSymbol(symbolId)
      if (!sym) {
        throw new Error(`Unknown symbol: ${symbolId}`)
      }
      return buildDevice(sym, symbolId, index, x, y, locale)
    },
  }
}
