import { describe, expect, it } from 'vitest'
import {
  DEFAULT_WIRE_CLEARANCE,
  DEFAULT_WIRE_COLOR,
  DEFAULT_WIRE_SPACING,
  WIRE_COLOR_PRESETS,
  applyWireSettingsPatch,
  getDefaultWireStrokeWidth,
  getWireArrowMarkers,
  getWireClearance,
  getWireColor,
  getWireLineAttrs,
  getWireSpacing,
  getWireStrokeWidth,
  isWireColorActive,
  resolveWireColor,
  swatchForeground,
} from './wireStyle.js'

describe('wireStyle', () => {
  it('offers a black default plus several distinct click-to-pick colours', () => {
    expect(WIRE_COLOR_PRESETS.length).toBeGreaterThanOrEqual(6)
    expect(WIRE_COLOR_PRESETS[0]).toMatchObject({ key: 'black', value: DEFAULT_WIRE_COLOR })
    const values = WIRE_COLOR_PRESETS.map((p) => p.value.toLowerCase())
    expect(new Set(values).size).toBe(values.length)
    expect(new Set(WIRE_COLOR_PRESETS.map((p) => p.key)).size).toBe(WIRE_COLOR_PRESETS.length)
  })

  it('resolves hex, CSS function/name and IEC abbreviations to a CSS colour', () => {
    expect(resolveWireColor('#2563eb')).toBe('#2563eb')
    expect(resolveWireColor('#abc')).toBe('#abc')
    expect(resolveWireColor('rgb(37, 99, 235)')).toBe('rgb(37, 99, 235)')
    expect(resolveWireColor(' Red ')).toBe('red')
    expect(resolveWireColor('RD')).toBe('#dc2626')
    expect(resolveWireColor('rd')).toBe('#dc2626')
    expect(resolveWireColor('GNYE')).toBe('#15803d')
    expect(resolveWireColor('not-a-colour')).toBeNull()
    expect(resolveWireColor('')).toBeNull()
    expect(resolveWireColor(undefined)).toBeNull()
  })

  it('renders black by default and when the stored colour is invalid', () => {
    expect(getWireColor({ color: undefined })).toBe(DEFAULT_WIRE_COLOR)
    expect(getWireColor({ color: '' })).toBe(DEFAULT_WIRE_COLOR)
    expect(getWireColor({ color: 'bogus' })).toBe(DEFAULT_WIRE_COLOR)
    expect(getWireColor({ color: 'BU' })).toBe('#2563eb')
    expect(getWireColor({ color: '#16a34a' })).toBe('#16a34a')
  })

  it('marks the preset matching the resolved colour as active', () => {
    expect(isWireColorActive(undefined, '#0f172a')).toBe(true)
    expect(isWireColorActive('RD', '#dc2626')).toBe(true)
    expect(isWireColorActive('#DC2626', '#dc2626')).toBe(true)
    expect(isWireColorActive(undefined, '#dc2626')).toBe(false)
    expect(isWireColorActive('BU', '#dc2626')).toBe(false)
  })

  it('has no arrowheads by default and enables each end independently', () => {
    expect(getWireArrowMarkers({})).toEqual({ sourceMarker: null, targetMarker: null })

    const end = getWireArrowMarkers({ color: '#2563eb', arrowEnd: true })
    expect(end.sourceMarker).toBeNull()
    expect(end.targetMarker).toEqual({ name: 'block', width: 5, height: 4, fill: '#2563eb' })

    const start = getWireArrowMarkers({ color: 'RD', arrowStart: true })
    expect(start.sourceMarker).toEqual({ name: 'block', width: 5, height: 4, fill: '#dc2626' })
    expect(start.targetMarker).toBeNull()

    const both = getWireArrowMarkers({ arrowStart: true, arrowEnd: true })
    expect(both.sourceMarker).not.toBeNull()
    expect(both.targetMarker).not.toBeNull()
    expect(both.sourceMarker).not.toBe(both.targetMarker)
    expect(both.targetMarker?.fill).toBe(DEFAULT_WIRE_COLOR)
  })

  it('picks a readable check-mark colour for each swatch', () => {
    expect(swatchForeground('#ca8a04')).toBe('#0f172a')
    expect(swatchForeground('#0f172a')).toBe('#ffffff')
    expect(swatchForeground('#dc2626')).toBe('#ffffff')
  })

  it('emits SVG marker nulls when an arrow is off so X6 can clear a previous marker', () => {
    const none = getWireLineAttrs({})
    expect(none.stroke).toBe(DEFAULT_WIRE_COLOR)
    expect(none.strokeWidth).toBe(1.8)
    expect(none['marker-start']).toBeNull()
    expect(none['marker-end']).toBeNull()

    const end = getWireLineAttrs({ arrowEnd: true, signalType: 'power_24v', shielded: true })
    expect(end.strokeWidth).toBe(2.4)
    expect(end.strokeDasharray).toBe('6 3')
    expect(end['marker-start']).toBeNull()
    expect(end).not.toHaveProperty('marker-end')
    expect(end.targetMarker).not.toBeNull()

    const start = getWireLineAttrs({ arrowStart: true })
    expect(start['marker-end']).toBeNull()
    expect(start).not.toHaveProperty('marker-start')
  })

  it('reads global wire clearance, spacing and default stroke width from document metadata', () => {
    expect(DEFAULT_WIRE_CLEARANCE).toBe(2)
    expect(DEFAULT_WIRE_SPACING).toBe(16)
    expect(getWireClearance(undefined)).toBe(2)
    expect(getWireSpacing(undefined)).toBe(16)
    expect(getDefaultWireStrokeWidth(undefined)).toBeUndefined()
    const metadata = { wireClearance: 7, wireSpacing: 23, wireStrokeWidth: 3.5 }
    expect(getWireClearance(metadata)).toBe(7)
    expect(getWireSpacing(metadata)).toBe(23)
    expect(getDefaultWireStrokeWidth(metadata)).toBe(3.5)
    expect(getWireStrokeWidth({}, 3.5)).toBe(3.5)
    expect(getWireStrokeWidth({ strokeWidth: 5 }, 3.5)).toBe(5)
    expect(getWireStrokeWidth({}, undefined)).toBe(1.8)
    expect(getWireLineAttrs({}, 3.5).strokeWidth).toBe(3.5)
    expect(getWireLineAttrs({ strokeWidth: 5 }, 3.5).strokeWidth).toBe(5)
  })

  it('clamps wire settings patches and clears fields with undefined / null', () => {
    const base = { title: 'T', updatedAt: 'old' } as const
    const applied = applyWireSettingsPatch(
      { ...base },
      { wireClearance: 999, wireSpacing: 1, wireStrokeWidth: 40 },
    )
    expect(applied).toEqual({
      title: 'T',
      updatedAt: 'old',
      wireClearance: 32,
      wireSpacing: 4,
      wireStrokeWidth: 12,
    })
    expect(base).not.toHaveProperty('wireClearance')

    const cleared = applyWireSettingsPatch(applied, {
      wireClearance: undefined,
      wireSpacing: undefined,
      wireStrokeWidth: null,
    })
    expect(cleared).toEqual({ title: 'T', updatedAt: 'old' })

    const partial = applyWireSettingsPatch(applied, { wireSpacing: 24 })
    expect(partial.wireSpacing).toBe(24)
    expect(partial.wireClearance).toBe(32)
    expect(partial.wireStrokeWidth).toBe(12)
  })
})
