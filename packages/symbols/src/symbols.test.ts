import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  EXTENSION_SYMBOL_PACKS,
  SYMBOL_LIBRARY,
  SYMBOL_MAP,
  buildDeviceSvgDataUrl,
  getSymbol,
  isBlockSymbol,
  instantiateDeviceFromSymbol,
  normalizeCustomSymbol,
  registerCustomSymbol,
  unregisterCustomSymbol,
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
  it('validates the entire SYMBOL_LIBRARY (all 105 symbols: 79 existing + 26 expansion)', () => {
    expect(SYMBOL_LIBRARY.length).toBe(105)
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

  it('provides a bare single-endpoint symbol that draws nothing but one port', () => {
    const symbol = getSymbol('single_endpoint')
    expect(symbol).toBeDefined()
    if (!symbol) return
    expect(symbol.name).toBe('单端点')
    expect(symbol.category).toBe('端子与接地')
    expect(symbol.ports).toHaveLength(1)
    expect(symbol.ports[0]).toMatchObject({ id: '1', side: 'left', offset: 0.5 })
    expect(symbol.width).toBe(20)
    expect(symbol.height).toBe(20)
    expect(symbol.hideLabelsByDefault).toBe(true)
    // Only a transparent placeholder is drawn; the terminal circle comes from the port glyph.
    expect(symbol.svgBody).not.toMatch(/<(line|circle|path|text|polyline|polygon|ellipse)\b/i)
    expect(symbol.svgBody).toContain('fill="transparent"')

    const device = instantiateDeviceFromSymbol('single_endpoint', 1, 100, 200)
    expect(device.meta).toEqual({
      tagLabelHidden: true,
      nameLabelHidden: true,
      portLabelsHidden: true,
    })
  })

  it('separates the relay module coil circuit from its two changeover contact circuits', () => {
    const symbol = getSymbol('relay_module')
    expect(symbol).toBeDefined()
    if (!symbol) return
    const byId = new Map(symbol.ports.map((port) => [port.id, port]))

    expect(symbol.width).toBe(180)
    expect(symbol.height).toBe(168)
    expect(byId.get('A1')).toMatchObject({ side: 'left', electricalType: 'coil' })
    expect(byId.get('A2')).toMatchObject({ side: 'left', electricalType: 'coil' })
    expect(byId.get('A1')!.offset).toBeCloseTo(60 / 168, 4)
    expect(byId.get('A2')!.offset).toBeCloseTo(108 / 168, 4)
    expect(byId.get('11')).toMatchObject({ side: 'right', electricalType: 'generic' })
    expect(byId.get('12')).toMatchObject({ side: 'right', electricalType: 'contact_nc' })
    expect(byId.get('14')).toMatchObject({ side: 'right', electricalType: 'contact_no' })
    expect(byId.get('21')).toMatchObject({ side: 'right', electricalType: 'generic' })
    expect(byId.get('22')).toMatchObject({ side: 'right', electricalType: 'contact_nc' })
    expect(byId.get('24')).toMatchObject({ side: 'right', electricalType: 'contact_no' })
    expect(byId.get('11')!.offset).toBeLessThan(byId.get('12')!.offset)
    expect(byId.get('12')!.offset).toBeLessThan(byId.get('14')!.offset)
    expect(byId.get('21')!.offset).toBeLessThan(byId.get('22')!.offset)
    expect(byId.get('22')!.offset).toBeLessThan(byId.get('24')!.offset)
    expect(symbol.svgBody.match(/>COM</g)).toHaveLength(2)
    expect(symbol.svgBody.match(/>NC</g)).toHaveLength(2)
    expect(symbol.svgBody.match(/>NO</g)).toHaveLength(2)
  })

  it('provides both one-pole and two-pole relay modules with explicit contact roles', () => {
    const single = getSymbol('relay_module_1co')
    const dual = getSymbol('relay_module')
    expect(single).toBeDefined()
    expect(dual).toBeDefined()
    if (!single || !dual) return

    expect(single.name).toContain('1CO')
    expect(dual.name).toContain('2CO')
    expect(single.ports).toHaveLength(5)
    expect(dual.ports).toHaveLength(8)
    expect(new Set(single.ports.map((port) => port.id))).toEqual(
      new Set(['A1', 'A2', '11', '12', '14']),
    )
    expect(single.svgBody.match(/>COM</g)).toHaveLength(1)
    expect(single.svgBody.match(/>NC</g)).toHaveLength(1)
    expect(single.svgBody.match(/>NO</g)).toHaveLength(1)
  })

  it('detects block-shaped symbols by their dominant rectangular body', () => {
    const plc = EXTENSION_SYMBOL_PACKS.flatMap((pack) => pack.symbols).find(
      (symbol) => symbol.id === 'plc_cpu',
    )!
    expect(isBlockSymbol(getSymbol('relay_module')!)).toBe(true)
    expect(isBlockSymbol(plc)).toBe(true)
    expect(isBlockSymbol(getSymbol('coil')!)).toBe(false)
    expect(isBlockSymbol(getSymbol('contact_no')!)).toBe(false)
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
    for (const optKey of [
      'defaultSpec',
      'itemKind',
      'standardReference',
      'usage',
      'keywords',
      'minPortSpacing',
      'hideLabelsByDefault',
    ]) {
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

  it('validates optional minimum port spacing', () => {
    for (const minPortSpacing of [12, 32, 120]) {
      expect(validateSymbolDefinition({ ...VALID_SAMPLE, minPortSpacing }).valid).toBe(true)
    }
    for (const minPortSpacing of [11, 121, Number.NaN, Number.POSITIVE_INFINITY]) {
      const result = validateSymbolDefinition({ ...VALID_SAMPLE, minPortSpacing })
      expect(result.valid).toBe(false)
      expect(result.issues.some((issue) => issue.code === 'INVALID_MIN_PORT_SPACING')).toBe(true)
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
  it('renders an electric lock as an electromagnetic actuator instead of a padlock pictogram', () => {
    const sym = getSymbol('electric_lock')
    expect(sym).toBeDefined()
    if (!sym) return
    expect(sym.svgBody).toContain('<rect x="22" y="10" width="44" height="56"')
    expect(sym.svgBody).toContain('M22 66 L66 10')
    expect(sym.svgBody).toContain('>EL</text>')
  })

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

  it('round-trips minimum port spacing through custom symbol registration', () => {
    const normalized = normalizeCustomSymbol({ ...VALID_SAMPLE, minPortSpacing: 48 })
    expect(normalized.valid).toBe(true)
    expect(normalized.symbol?.minPortSpacing).toBe(48)
    expect(registerCustomSymbol({ ...VALID_SAMPLE, minPortSpacing: 48 }).valid).toBe(true)
    try {
      const device = instantiateDeviceFromSymbol(VALID_SAMPLE.id, 1, 0, 0)
      expect(device.meta?.genericMinPortSpacing).toBe(48)
    } finally {
      unregisterCustomSymbol(VALID_SAMPLE.id)
    }

    const invalid = normalizeCustomSymbol({ ...VALID_SAMPLE, minPortSpacing: 121 })
    expect(invalid.valid).toBe(false)
    expect(invalid.issues.some((issue) => issue.code === 'INVALID_MIN_PORT_SPACING')).toBe(true)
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
