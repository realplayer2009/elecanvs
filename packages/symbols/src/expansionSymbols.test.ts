import { describe, expect, it } from 'vitest'
import { EXPANSION_SYMBOLS } from './expansionSymbols.js'
import {
  SYMBOL_CATEGORY_LABELS,
  SYMBOL_DOCS,
  SYMBOL_LIBRARY,
  buildDeviceSvgDataUrl,
  normalizeCustomSymbol,
  searchSymbols,
  validateSymbolDefinition,
  validateSymbolLibrary,
} from './index.js'

const EXPECTED_IDS: readonly string[] = [
  'power_transformer',
  'surge_arrester',
  'capacitor_bank',
  'reactor',
  'ats_transfer',
  'contactor_main',
  'soft_starter',
  'brake_resistor',
  'signal_isolator',
  'safety_relay',
  'proximity_sensor',
  'photoelectric_sensor',
  'float_switch',
  'pressure_switch',
  'diode',
  'led',
  'npn_transistor',
  'mosfet_n',
  'opamp',
  'ldo_regulator',
  'crystal',
  'can_transceiver',
  'rs485_transceiver',
  'mcu_module',
  'teach_pendant',
  'safety_scanner',
]

describe('Phase 3.5 expansion symbols', () => {
  it('adds exactly 26 unique symbols without replacing the existing catalogue', () => {
    expect(EXPANSION_SYMBOLS).toHaveLength(26)
    expect(EXPANSION_SYMBOLS.map((symbol) => symbol.id)).toEqual(EXPECTED_IDS)
    expect(new Set(EXPANSION_SYMBOLS.map((symbol) => symbol.id)).size).toBe(26)

    const existing = SYMBOL_LIBRARY.filter((symbol) => !EXPECTED_IDS.includes(symbol.id))
    const existingIds = new Set(existing.map((symbol) => symbol.id))
    for (const symbol of EXPANSION_SYMBOLS) {
      expect(existingIds.has(symbol.id), `${symbol.id} collides with an existing symbol`).toBe(
        false,
      )
    }

    // 81 existing symbols (including generic_component, 9 power flags, single_endpoint, the PT100 pair and the vertical L/N busbar) + 26 expansions.
    expect(existing).toHaveLength(81)
    expect(existingIds.has('generic_component')).toBe(true)
    expect(SYMBOL_LIBRARY).toHaveLength(107)
  })

  it('gives every symbol unique, well-spaced ports and valid geometry', () => {
    for (const symbol of EXPANSION_SYMBOLS) {
      expect(symbol.width, symbol.id).toBeGreaterThanOrEqual(60)
      expect(symbol.height, symbol.id).toBeGreaterThanOrEqual(40)
      expect(symbol.ports.length, symbol.id).toBeGreaterThanOrEqual(2)
      expect(new Set(symbol.ports.map((port) => port.id)).size, symbol.id).toBe(symbol.ports.length)

      for (const side of ['top', 'bottom', 'left', 'right'] as const) {
        const offsets = symbol.ports
          .filter((port) => port.side === side)
          .map((port) => port.offset)
          .sort((a, b) => a - b)
        expect(new Set(offsets).size, `${symbol.id} ${side}`).toBe(offsets.length)
        for (let index = 1; index < offsets.length; index++) {
          expect(
            offsets[index]! - offsets[index - 1]!,
            `${symbol.id} ${side}`,
          ).toBeGreaterThanOrEqual(0.12)
        }
      }

      for (const port of symbol.ports) {
        expect(port.offset, `${symbol.id}/${port.id}`).toBeGreaterThanOrEqual(0)
        expect(port.offset, `${symbol.id}/${port.id}`).toBeLessThanOrEqual(1)
      }

      expect(validateSymbolDefinition(symbol), symbol.id).toEqual({ valid: true, issues: [] })
      expect(normalizeCustomSymbol(symbol), symbol.id).toEqual({
        valid: true,
        issues: [],
        symbol: expect.any(Object),
      })
    }
    expect(validateSymbolLibrary(EXPANSION_SYMBOLS)).toEqual({ valid: true, issues: [] })
  })

  it('uses only safe inline SVG fragments that render as data URLs', () => {
    for (const symbol of EXPANSION_SYMBOLS) {
      expect(symbol.svgBody, symbol.id).not.toMatch(
        /<\s*(?:script|foreignObject|image|iframe|object|embed)\b|javascript\s*:/i,
      )
      const dataUrl = buildDeviceSvgDataUrl(symbol, 'T1')
      expect(dataUrl.startsWith('data:image/svg+xml;charset=utf-8,'), symbol.id).toBe(true)
      const svg = decodeURIComponent(dataUrl.slice('data:image/svg+xml;charset=utf-8,'.length))
      expect(svg, symbol.id).toContain(`viewBox="0 0 ${symbol.width} ${symbol.height}"`)
      expect(svg, symbol.id).toContain('</svg>')
    }
  })

  it('documents all additions in both languages and labels every new category', () => {
    const libraryById = new Map(SYMBOL_LIBRARY.map((symbol) => [symbol.id, symbol]))
    for (const expansion of EXPANSION_SYMBOLS) {
      const doc = SYMBOL_DOCS[expansion.id]
      const symbol = libraryById.get(expansion.id)
      expect(doc, expansion.id).toBeDefined()
      expect(symbol, expansion.id).toBeDefined()
      expect(doc.nameEn, expansion.id).toBe(expansion.nameEn)
      expect(symbol?.nameEn, expansion.id).toBe(expansion.nameEn)
      expect(symbol?.descriptionZh, expansion.id).toBe(doc.descriptionZh)
      expect(symbol?.descriptionEn, expansion.id).toBe(doc.descriptionEn)
      expect(symbol?.aliases, expansion.id).toEqual(doc.aliases)
      expect(/[\u4e00-\u9fff]/.test(doc.descriptionZh), expansion.id).toBe(true)
      expect(/^[\x20-\x7E]+$/.test(doc.nameEn), expansion.id).toBe(true)
      expect(doc.aliases.length, expansion.id).toBeGreaterThan(0)

      const label = SYMBOL_CATEGORY_LABELS[expansion.category]
      expect(label?.zh, expansion.category).toBeTruthy()
      expect(label?.en, expansion.category).toBeTruthy()
    }
  })

  it.each([
    ['变压器', 'power_transformer'],
    ['mosfet', 'mosfet_n'],
    ['示教器', 'teach_pendant'],
    ['安全扫描', 'safety_scanner'],
    ['CAN', 'can_transceiver'],
  ])('finds %s by Chinese name, English name or alias', (query, expectedId) => {
    const hits = searchSymbols(SYMBOL_LIBRARY, { query, limit: 20 })
    expect(
      hits.map((hit) => hit.symbol.id),
      query,
    ).toContain(expectedId)
  })
})
