import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  SYMBOL_LIBRARY,
  SYMBOL_MAP,
  buildDeviceSvgDataUrl,
  getSymbol,
  instantiateDeviceFromSymbol,
  validateSymbolDefinition,
  validateSymbolLibrary,
  type SymbolDefinition,
} from './index.js'

const VALID_SAMPLE: SymbolDefinition = {
  id: 'test_relay',
  name: '测试继电器',
  defaultTagPrefix: 'K',
  category: '控制与保护',
  domain: 'power-secondary',
  standard: 'GB/T 4728',
  width: 80,
  height: 60,
  accent: '#0f172a',
  svgBody: '<rect x="4" y="4" width="72" height="52" fill="#fff" stroke="#0f172a"/>',
  ports: [
    { id: 'A1', label: 'A1', side: 'top', offset: 0.5, electricalType: 'coil' },
    { id: 'A2', label: 'A2', side: 'bottom', offset: 0.5, electricalType: 'coil' },
  ],
}

describe('@elecanvs/symbols library validation', () => {
  it('validates the entire SYMBOL_LIBRARY (all 68 symbols: 60 base + 8 terminal-wiring)', () => {
    expect(SYMBOL_LIBRARY.length).toBe(68)
    expect(SYMBOL_MAP.size).toBe(SYMBOL_LIBRARY.length)
    const result = validateSymbolLibrary(SYMBOL_LIBRARY)
    expect(result.issues).toEqual([])
    expect(result.valid).toBe(true)
  })

  it('provides a configurable generic component with ports on all four sides', () => {
    const symbol = SYMBOL_MAP.get('generic_component')
    expect(symbol).toBeDefined()
    expect(new Set(symbol?.ports.map((port) => port.side))).toEqual(
      new Set(['top', 'bottom', 'left', 'right']),
    )
    expect(symbol?.standard).toBe('CUSTOM')
  })

  it('has a valid Draft 2020-12 JSON Schema covering all SymbolDefinition fields', () => {
    const schemaPath = fileURLToPath(
      new URL('../schema/symbol-definition.schema.json', import.meta.url),
    )
    const schema = JSON.parse(readFileSync(schemaPath, 'utf8')) as {
      $schema: string
      required: string[]
      properties: Record<string, unknown>
    }
    expect(schema.$schema).toBe('https://json-schema.org/draft/2020-12/schema')
    for (const key of [
      'id',
      'name',
      'defaultTagPrefix',
      'category',
      'domain',
      'standard',
      'width',
      'height',
      'accent',
      'svgBody',
      'ports',
    ]) {
      expect(schema.required).toContain(key)
      expect(schema.properties).toHaveProperty(key)
    }
    for (const optKey of ['defaultSpec', 'itemKind', 'standardReference', 'usage', 'keywords']) {
      expect(schema.properties).toHaveProperty(optKey)
    }
  })
})

describe('validateSymbolDefinition & validateSymbolLibrary', () => {
  it('accepts a valid symbol definition', () => {
    expect(validateSymbolDefinition(VALID_SAMPLE)).toEqual({ valid: true, issues: [] })
  })

  it('rejects duplicate symbol ids in a library', () => {
    const result = validateSymbolLibrary([VALID_SAMPLE, { ...VALID_SAMPLE }])
    expect(result.valid).toBe(false)
    expect(result.issues.some((i) => i.code === 'DUPLICATE_SYMBOL_ID')).toBe(true)
  })

  it('rejects duplicate port ids within a symbol', () => {
    const result = validateSymbolDefinition({
      ...VALID_SAMPLE,
      ports: [
        { id: 'P1', label: '1', side: 'left', offset: 0.25, electricalType: 'terminal' },
        { id: 'P1', label: '2', side: 'right', offset: 0.75, electricalType: 'terminal' },
      ],
    })
    expect(result.valid).toBe(false)
    expect(result.issues.some((i) => i.code === 'DUPLICATE_PORT_ID')).toBe(true)
  })

  it('rejects out-of-range or non-finite port offsets', () => {
    for (const badOffset of [-0.01, 1.01, Number.NaN, Number.POSITIVE_INFINITY]) {
      const result = validateSymbolDefinition({
        ...VALID_SAMPLE,
        ports: [{ id: 'A1', label: 'A1', side: 'top', offset: badOffset, electricalType: 'coil' }],
      })
      expect(result.valid).toBe(false)
      expect(result.issues.some((i) => i.code === 'INVALID_PORT_OFFSET')).toBe(true)
    }
  })

  it('rejects empty svgBody and empty required strings', () => {
    const result = validateSymbolDefinition({
      ...VALID_SAMPLE,
      id: '   ',
      defaultTagPrefix: '',
      svgBody: '   ',
    })
    expect(result.valid).toBe(false)
    expect(result.issues.map((i) => i.code)).toEqual(
      expect.arrayContaining(['INVALID_ID', 'INVALID_TAG_PREFIX', 'EMPTY_SVG_BODY']),
    )
  })

  it('rejects non-positive or non-finite dimensions', () => {
    for (const badDim of [0, -10, Number.NaN, Number.POSITIVE_INFINITY]) {
      const result = validateSymbolDefinition({ ...VALID_SAMPLE, width: badDim, height: badDim })
      expect(result.valid).toBe(false)
      expect(result.issues.some((i) => i.code === 'INVALID_WIDTH')).toBe(true)
      expect(result.issues.some((i) => i.code === 'INVALID_HEIGHT')).toBe(true)
    }
  })

  it('rejects invalid domain, standard, and port side enums', () => {
    const result = validateSymbolDefinition({
      ...VALID_SAMPLE,
      domain: 'unknown-domain' as SymbolDefinition['domain'],
      standard: 'ISO-9999' as SymbolDefinition['standard'],
      ports: [
        {
          id: 'A1',
          label: 'A1',
          side: 'center' as SymbolDefinition['ports'][number]['side'],
          offset: 0.5,
          electricalType: 'coil',
        },
      ],
    })
    expect(result.valid).toBe(false)
    expect(result.issues.map((i) => i.code)).toEqual(
      expect.arrayContaining(['INVALID_DOMAIN', 'INVALID_STANDARD', 'INVALID_PORT_SIDE']),
    )
  })
})

describe('symbol helpers', () => {
  it('instantiates a device from a known symbol and clones ports', () => {
    const sym = getSymbol('coil')
    expect(sym).toBeDefined()
    const dev = instantiateDeviceFromSymbol('coil', 3, 120, 240)
    expect(dev.symbolId).toBe('coil')
    expect(dev.tag).toBe('K3')
    expect(dev.x).toBe(120)
    expect(dev.y).toBe(240)
    expect(dev.width).toBe(sym?.width)
    expect(dev.height).toBe(sym?.height)
    expect(dev.ports).toEqual(sym?.ports)
    expect(dev.ports).not.toBe(sym?.ports)
    if (dev.ports[0] && sym?.ports[0]) {
      expect(dev.ports[0]).not.toBe(sym.ports[0])
    }
  })

  it('uses the English symbol name when an English locale is requested', () => {
    const dev = instantiateDeviceFromSymbol('generic_component', 1, 0, 0, 'en')
    expect(dev.name).toBe('Configurable Custom Component')
  })

  it('throws for unknown symbol id', () => {
    expect(() => instantiateDeviceFromSymbol('does_not_exist', 1, 0, 0)).toThrow(
      /Unknown symbol: does_not_exist/,
    )
  })

  it('builds a valid SVG data URL', () => {
    const sym = getSymbol('breaker_qf')
    expect(sym).toBeDefined()
    if (!sym) return
    const url = buildDeviceSvgDataUrl(sym, 'QF1', '断路器')
    expect(url.startsWith('data:image/svg+xml;charset=utf-8,')).toBe(true)
    const decoded = decodeURIComponent(url.slice('data:image/svg+xml;charset=utf-8,'.length))
    expect(decoded).toContain(`viewBox="0 0 ${sym.width} ${sym.height}"`)
    expect(decoded).toContain('<svg ')
    expect(decoded).toContain('</svg>')
  })
})
