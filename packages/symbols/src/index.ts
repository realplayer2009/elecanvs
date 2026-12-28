import type { Device } from '@elecanvs/ir'
import {
  SYMBOL_LIBRARY,
  BUILT_IN_SYMBOL_IDS,
  SYMBOL_MAP,
  SINGLE_ENDPOINT_SYMBOL_ID,
  VERTICAL_BUSBAR_SYMBOL_ID,
  VERTICAL_BUSBAR_RAIL_RATIOS,
  getSymbol,
  type SymbolDefinition,
} from './builtinSymbols.js'
import type { CustomSymbolResult } from './customSymbols.js'
import { createSymbolRegistry, type SymbolRegistry } from './registry.js'

export {
  SYMBOL_LIBRARY,
  BUILT_IN_SYMBOL_IDS,
  SYMBOL_MAP,
  SINGLE_ENDPOINT_SYMBOL_ID,
  VERTICAL_BUSBAR_SYMBOL_ID,
  VERTICAL_BUSBAR_RAIL_RATIOS,
  getSymbol,
}
export type { SymbolDefinition }
export { isBlockSymbol } from './blockSymbol.js'
export { createSymbolRegistry, type SymbolRegistry }

/**
 * Replace the font size of every text baked into a symbol body. Built-in and
 * imported symbols write text sizes as the `font-size="N"` attribute.
 */
export function applySymbolFontSize(svgBody: string, fontSize: number): string {
  if (!Number.isFinite(fontSize) || fontSize <= 0) return svgBody
  return svgBody.replace(
    /(font-size=)(["'])[^"']*\2/g,
    (_match, prefix: string, quote: string) => `${prefix}${quote}${fontSize}${quote}`,
  )
}

export function buildDeviceSvgDataUrl(
  symbol: SymbolDefinition,
  _tag: string,
  _name?: string,
  fontSize?: number,
): string {
  const body =
    fontSize !== undefined && Number.isFinite(fontSize)
      ? applySymbolFontSize(symbol.svgBody, fontSize)
      : symbol.svgBody
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${symbol.width}" height="${symbol.height}" viewBox="0 0 ${symbol.width} ${symbol.height}">
    ${body}
  </svg>`
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

export {
  validateSymbolDefinition,
  validateSymbolLibrary,
  type SymbolValidationIssue,
  type SymbolValidationResult,
} from './validateSymbols.js'
export { normalizeCustomSymbol, type CustomSymbolResult } from './customSymbols.js'
export {
  SYMBOL_CATEGORY_DEFINITIONS,
  SYMBOL_CATEGORY_ORDER,
  PALETTE_GROUP_ORDER,
  CUSTOM_SYMBOL_CATEGORY,
  LEGACY_CATEGORY_ALIASES,
  normalizeSymbolCategory,
  getSymbolCategoryDefinition,
  getTaxonomyCategoryLabel,
  getSymbolCategoryGroup,
  getSymbolCategoryOrder,
  sortSymbolCategories,
  getPaletteSectionId,
  type PaletteGroupId,
  type SymbolCategoryDefinition,
} from './taxonomy.js'
export {
  EXTENSION_SYMBOL_PACKS,
  EXTENSION_SYMBOL_IDS,
  type ExtensionSymbolPack,
} from './extensionPacks.js'
export {
  searchSymbols,
  listSymbolCategories,
  type SymbolSearchOptions,
  type SymbolSearchHit,
} from './search.js'
export { pinyinReadings, type PinyinReading } from './pinyin.js'
export {
  SYMBOL_DOCS,
  SYMBOL_CATEGORY_LABELS,
  getCategoryLabel,
  type SymbolDoc,
} from './symbolDocs.js'
export {
  POWER_FLAG_PRESETS,
  POWER_FLAG_DOCS,
  POWER_FLAG_TEXT_META_KEY,
  POWER_FLAG_MAX_TEXT_LENGTH,
  POWER_FLAG_WIDTH,
  POWER_FLAG_HEIGHT,
  isPowerFlagSymbolId,
  getPowerFlagPreset,
  resolvePowerFlagText,
  buildPowerFlagSvgBody,
  buildPowerFlagSvgDataUrl,
  escapePowerFlagText,
  type PowerFlagPreset,
  type PowerFlagDoc,
  type PowerFlagDevice,
} from './powerFlags.js'

/**
 * Default session/process-scoped registry backing the legacy global helpers.
 * Project-scoped registries are created with createSymbolRegistry() instead.
 */
const defaultSymbolRegistry: SymbolRegistry = createSymbolRegistry()

export function registerCustomSymbol(input: unknown): CustomSymbolResult {
  return defaultSymbolRegistry.register(input)
}

export function unregisterCustomSymbol(id: string): boolean {
  return defaultSymbolRegistry.unregister(id)
}

export function getCustomSymbols(): SymbolDefinition[] {
  return defaultSymbolRegistry.getCustomSymbols()
}

/** Built-in library followed by registered custom symbols. */
export function getAllSymbols(): SymbolDefinition[] {
  return defaultSymbolRegistry.getAllSymbols()
}

/** Resolve a built-in or registered custom symbol by id. */
export function resolveSymbol(symbolId: string): SymbolDefinition | undefined {
  return defaultSymbolRegistry.resolve(symbolId)
}

export function instantiateDeviceFromSymbol(
  symbolId: string,
  index: number,
  x: number,
  y: number,
  locale: 'zh' | 'en' = 'zh',
): Device {
  return defaultSymbolRegistry.instantiateDevice(symbolId, index, x, y, locale)
}
