import { describe, expect, it } from 'vitest'
import { SYMBOL_LIBRARY, SYMBOL_MAP, searchSymbols } from './index.js'
import {
  POWER_FLAG_DOCS,
  POWER_FLAG_HEIGHT,
  POWER_FLAG_MAX_TEXT_LENGTH,
  POWER_FLAG_PRESETS,
  POWER_FLAG_TEXT_META_KEY,
  POWER_FLAG_WIDTH,
  buildPowerFlagSvgBody,
  buildPowerFlagSvgDataUrl,
  escapePowerFlagText,
  getPowerFlagPreset,
  isPowerFlagSymbolId,
  resolvePowerFlagText,
} from './powerFlags.js'

describe('single-terminal power flags', () => {
  it('honours an explicit symbol font size override without squeezing the text', () => {
    const auto = buildPowerFlagSvgBody('L', '#dc2626')
    expect(auto).toContain('font-size="13"')
    const fixed = buildPowerFlagSvgBody('L', '#dc2626', 22)
    expect(fixed).toContain('font-size="22"')
    expect(fixed).not.toContain('textLength')
  })

  it('ships L, N, L1, L2, L3, PE, +24V, 0V and a generic textless 电源 preset', () => {
    expect(POWER_FLAG_PRESETS.map((preset) => preset.label)).toEqual([
      'L',
      'N',
      'L1',
      'L2',
      'L3',
      'PE',
      '+24V',
      '0V',
      '',
    ])
    expect(new Set(POWER_FLAG_PRESETS.map((preset) => preset.id)).size).toBe(
      POWER_FLAG_PRESETS.length,
    )
    expect(POWER_FLAG_PRESETS).toHaveLength(9)
    const generic = POWER_FLAG_PRESETS.find((preset) => preset.id === 'power_flag_generic')
    expect(generic).toMatchObject({
      label: '',
      nameZh: '电源',
      nameEn: 'Power',
      defaultSpec: '',
    })
  })

  it('registers each preset as a frameless single-port power symbol with docs', () => {
    for (const preset of POWER_FLAG_PRESETS) {
      const symbol = SYMBOL_MAP.get(preset.id)
      expect(symbol, preset.id).toBeDefined()
      expect(isPowerFlagSymbolId(preset.id)).toBe(true)
      expect(getPowerFlagPreset(preset.id)).toBe(preset)
      expect(symbol?.category).toBe('电源与配电')
      expect(symbol?.domain).toBe('power-secondary')
      expect(symbol?.itemKind).toBe('electrical')
      expect(symbol?.width).toBe(POWER_FLAG_WIDTH)
      expect(symbol?.height).toBe(POWER_FLAG_HEIGHT)
      expect(symbol?.ports).toHaveLength(1)
      expect(symbol?.ports[0]).toMatchObject({
        side: 'bottom',
        offset: 0.5,
        electricalType: preset.electricalType,
      })
      if (preset.label) {
        expect(symbol?.svgBody).toContain(`>${escapePowerFlagText(preset.label)}</text>`)
      } else {
        expect(symbol?.svgBody).not.toContain('<text')
      }
      expect(symbol?.svgBody).not.toContain('<rect')
      expect(POWER_FLAG_DOCS[preset.id]?.nameEn).toBe(preset.nameEn)
      expect(symbol?.nameEn).toBe(preset.nameEn)
      expect(symbol?.descriptionZh).toBe(preset.descriptionZh)
      expect(symbol?.aliases).toEqual(preset.aliases)
    }
    expect(isPowerFlagSymbolId('fuse_fu')).toBe(false)
    expect(getPowerFlagPreset('fuse_fu')).toBeUndefined()
  })

  it('adds exactly nine symbols to the built-in library', () => {
    const flags = SYMBOL_LIBRARY.filter((symbol) => isPowerFlagSymbolId(symbol.id))
    expect(flags).toHaveLength(9)
  })

  it('ships a generic 电源 symbol without inner text and with empty default spec', () => {
    const symbol = SYMBOL_MAP.get('power_flag_generic')
    expect(symbol).toBeDefined()
    expect(symbol?.name).toBe('电源')
    expect(symbol?.nameEn).toBe('Power')
    expect(symbol?.svgBody).not.toContain('<text')
    expect(symbol?.defaultSpec).toBeUndefined()
    expect(symbol?.ports).toHaveLength(1)
    expect(symbol?.ports[0]).toMatchObject({ side: 'bottom', offset: 0.5 })

    expect(resolvePowerFlagText({ symbolId: 'power_flag_generic' })).toBe('')
    expect(
      resolvePowerFlagText({
        symbolId: 'power_flag_generic',
        meta: { [POWER_FLAG_TEXT_META_KEY]: 'VCC' },
      }),
    ).toBe('VCC')
    const url = decodeURIComponent(buildPowerFlagSvgDataUrl({ symbolId: 'power_flag_generic' }))
    expect(url).not.toContain('<text')
    expect(url).toContain('<circle')
    expect(url).toContain('<line')
  })

  it('resolves default and custom text from device.meta.powerText', () => {
    expect(resolvePowerFlagText({ symbolId: 'power_flag_l1' })).toBe('L1')
    expect(resolvePowerFlagText({ symbolId: 'power_flag_l1', meta: {} })).toBe('L1')
    expect(
      resolvePowerFlagText({
        symbolId: 'power_flag_l1',
        meta: { [POWER_FLAG_TEXT_META_KEY]: 'QF1-L1' },
      }),
    ).toBe('QF1-L1')
    expect(
      resolvePowerFlagText({
        symbolId: 'power_flag_l1',
        meta: { [POWER_FLAG_TEXT_META_KEY]: '' },
      }),
    ).toBe('')
    expect(
      resolvePowerFlagText({
        symbolId: 'power_flag_l1',
        meta: { [POWER_FLAG_TEXT_META_KEY]: 123 as unknown as string },
      }),
    ).toBe('L1')
    expect(
      resolvePowerFlagText({
        symbolId: 'power_flag_l1',
        meta: { [POWER_FLAG_TEXT_META_KEY]: 'A\nB\tC' },
      }),
    ).toBe('A B C')
    expect(
      resolvePowerFlagText({
        symbolId: 'power_flag_l1',
        meta: { [POWER_FLAG_TEXT_META_KEY]: '12345678901234567890' },
      }),
    ).toHaveLength(POWER_FLAG_MAX_TEXT_LENGTH)
    expect(resolvePowerFlagText({ symbolId: 'fuse_fu' })).toBe('')
  })

  it('draws the label, bar, stem and junction without a frame', () => {
    const body = buildPowerFlagSvgBody('L1', '#ca8a04')
    expect(body).toContain('>L1</text>')
    expect(body).toContain('stroke="#ca8a04"')
    expect(body).toContain('<line')
    expect(body).toContain('<circle')
    expect(body).not.toContain('<rect')
    expect(body).not.toContain('<image')
    expect(buildPowerFlagSvgBody('', '#ca8a04')).not.toContain('<text')
  })

  it('escapes XML-sensitive characters and compresses very long labels', () => {
    expect(escapePowerFlagText(`<L1 & "x">'`)).toBe('&lt;L1 &amp; &quot;x&quot;&gt;&apos;')
    const escaped = buildPowerFlagSvgBody(`<A&B>`, '#000000')
    expect(escaped).toContain('&lt;A&amp;B&gt;')
    expect(escaped).not.toContain('<A&B>')
    const long = buildPowerFlagSvgBody('ABCDEFGHIJKLMNOP', '#000000')
    expect(long).toContain('font-size="8"')
    expect(long).toContain('textLength="46"')
    expect(long).toContain('lengthAdjust="spacingAndGlyphs"')
    expect(long).toContain('>ABCDEFGHIJKLMNOP</text>')
  })

  it('builds a live SVG data URL from the editable device text', () => {
    const defaultUrl = buildPowerFlagSvgDataUrl({ symbolId: 'power_flag_l' })
    expect(defaultUrl.startsWith('data:image/svg+xml;charset=utf-8,')).toBe(true)
    expect(decodeURIComponent(defaultUrl)).toContain('>L</text>')
    const customUrl = buildPowerFlagSvgDataUrl({
      symbolId: 'power_flag_l',
      meta: { [POWER_FLAG_TEXT_META_KEY]: '进线-1 & A' },
    })
    const svg = decodeURIComponent(customUrl)
    expect(svg).toContain('>进线-1 &amp; A</text>')
    expect(svg).not.toContain('>L</text>')
    expect(svg).toContain('width="56" height="46"')
    expect(buildPowerFlagSvgDataUrl({ symbolId: 'fuse_fu' })).toBe('')
  })

  it('finds the power flags through search aliases and default labels', () => {
    expect(
      searchSymbols(SYMBOL_LIBRARY, { query: 'L1', limit: 10 }).map((hit) => hit.symbol.id),
    ).toContain('power_flag_l1')
    expect(
      searchSymbols(SYMBOL_LIBRARY, { query: '零线', limit: 10 }).map((hit) => hit.symbol.id),
    ).toContain('power_flag_n')
    expect(
      searchSymbols(SYMBOL_LIBRARY, { query: '+24V', limit: 10 }).map((hit) => hit.symbol.id),
    ).toContain('power_flag_24v')
    expect(
      searchSymbols(SYMBOL_LIBRARY, { query: '电源', limit: 20 }).map((hit) => hit.symbol.id),
    ).toContain('power_flag_generic')
    expect(
      searchSymbols(SYMBOL_LIBRARY, { query: 'Power', limit: 20 }).map((hit) => hit.symbol.id),
    ).toContain('power_flag_generic')
  })
})
