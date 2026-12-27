import { describe, expect, it } from 'vitest'
import { EXTENSION_SYMBOL_IDS, EXTENSION_SYMBOL_PACKS, SYMBOL_LIBRARY } from './index.js'
import {
  CUSTOM_SYMBOL_CATEGORY,
  LEGACY_CATEGORY_ALIASES,
  PALETTE_GROUP_ORDER,
  SYMBOL_CATEGORY_DEFINITIONS,
  getPaletteSectionId,
  getSymbolCategoryGroup,
  getSymbolCategoryOrder,
  normalizeSymbolCategory,
  sortSymbolCategories,
} from './taxonomy.js'

describe('symbol taxonomy', () => {
  const canonical = new Set(SYMBOL_CATEGORY_DEFINITIONS.map((d) => d.labelZh))

  it('assigns every built-in and extension symbol to a canonical category', () => {
    for (const symbol of SYMBOL_LIBRARY) {
      expect(canonical.has(symbol.category), `${symbol.id}: ${symbol.category}`).toBe(true)
    }
    for (const pack of EXTENSION_SYMBOL_PACKS) {
      for (const symbol of pack.symbols) {
        expect(canonical.has(symbol.category), `${symbol.id}: ${symbol.category}`).toBe(true)
      }
    }
  })

  it('keeps category order, section ids and palette groups consistent', () => {
    const order = SYMBOL_CATEGORY_DEFINITIONS.map((d) => getSymbolCategoryOrder(d.labelZh))
    expect(new Set(order).size).toBe(order.length)
    for (const def of SYMBOL_CATEGORY_DEFINITIONS) {
      expect(PALETTE_GROUP_ORDER).toContain(def.group)
      expect(getSymbolCategoryGroup(def.labelZh)).toBe(def.group)
      expect(getPaletteSectionId(def.labelZh)).toBe(def.labelZh)
    }
    expect(getPaletteSectionId(CUSTOM_SYMBOL_CATEGORY)).toBe(CUSTOM_SYMBOL_CATEGORY)
    expect(getSymbolCategoryGroup(CUSTOM_SYMBOL_CATEGORY)).toBe('custom')
  })

  it('keeps deleted symbols in a dedicated group before recents', () => {
    expect(PALETTE_GROUP_ORDER).toContain('deleted')
    expect(PALETTE_GROUP_ORDER.indexOf('deleted')).toBeLessThan(
      PALETTE_GROUP_ORDER.indexOf('recent'),
    )
  })

  it('folds legacy category names into their canonical section', () => {
    for (const [legacy, target] of Object.entries(LEGACY_CATEGORY_ALIASES)) {
      expect(canonical.has(target), `${legacy} -> ${target}`).toBe(true)
      expect(normalizeSymbolCategory(legacy)).toBe(target)
      expect(getPaletteSectionId(legacy)).toBe(target)
      expect(getSymbolCategoryGroup(legacy)).toBe(getSymbolCategoryGroup(target))
      expect(getSymbolCategoryOrder(legacy)).toBe(getSymbolCategoryOrder(target))
    }
  })

  it('sorts known categories first and unknown ones last', () => {
    const sorted = sortSymbolCategories(['未知分类', '机器人系统', '电源与配电', '端子与接地'])
    expect(sorted[0]).toBe('电源与配电')
    expect(sorted[1]).toBe('机器人系统')
    expect(sorted[2]).toBe('端子与接地')
    expect(sorted[3]).toBe('未知分类')
    expect(getSymbolCategoryOrder(sorted[2]!)).toBeLessThan(getSymbolCategoryOrder('未知分类'))
  })

  it('ships extension packs that never collide with built-ins or each other', () => {
    expect(EXTENSION_SYMBOL_PACKS.length).toBeGreaterThanOrEqual(2)
    const builtinIds = new Set(SYMBOL_LIBRARY.map((s) => s.id))
    const packIds = EXTENSION_SYMBOL_PACKS.flatMap((p) => p.symbols.map((s) => s.id))
    expect(new Set(packIds).size).toBe(packIds.length)
    expect(packIds.length).toBeGreaterThanOrEqual(45)
    expect(EXTENSION_SYMBOL_IDS.size).toBe(packIds.length)
    for (const id of packIds) {
      expect(builtinIds.has(id), id).toBe(false)
      expect(EXTENSION_SYMBOL_IDS.has(id)).toBe(true)
    }
  })
})
