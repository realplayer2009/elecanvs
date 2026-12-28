import { describe, expect, it } from 'vitest'
import { SAMPLE_10KV_SECONDARY } from './samples.js'
import { renderSchematicSvg } from './schematicSvg.js'
import {
  DEVICE_FONT_SIZE_MAX,
  DEVICE_FONT_SIZE_MIN,
  DEVICE_NAME_FONT_SIZE_DEFAULT,
  DEVICE_TAG_FONT_SIZE_DEFAULT,
  clampDeviceFontSize,
  getDeviceFontSize,
  getDeviceNameFontSize,
  getDeviceTagFontSize,
  normalizeDeviceFontSize,
} from './deviceFontSize.js'

describe('device font size overrides', () => {
  it('normalizes raw meta values to the supported range on half-pixel steps', () => {
    expect(normalizeDeviceFontSize(undefined)).toBeUndefined()
    expect(normalizeDeviceFontSize('')).toBeUndefined()
    expect(normalizeDeviceFontSize('abc')).toBeUndefined()
    expect(normalizeDeviceFontSize(Number.NaN)).toBeUndefined()
    expect(normalizeDeviceFontSize(2)).toBe(DEVICE_FONT_SIZE_MIN)
    expect(normalizeDeviceFontSize(999)).toBe(DEVICE_FONT_SIZE_MAX)
    expect(normalizeDeviceFontSize(14.26)).toBe(14.5)
    expect(normalizeDeviceFontSize('16')).toBe(16)
    expect(clampDeviceFontSize(8.2)).toBe(8)
  })

  it('reads tag / name / port / symbol overrides and falls back to defaults', () => {
    const device = {
      meta: {
        tagFontSize: 18,
        nameFontSize: '12',
        portLabelFontSize: 10,
        symbolFontSize: 20,
      },
    }
    expect(getDeviceFontSize(device, 'tag')).toBe(18)
    expect(getDeviceFontSize(device, 'name')).toBe(12)
    expect(getDeviceFontSize(device, 'port')).toBe(10)
    expect(getDeviceFontSize(device, 'symbol')).toBe(20)
    expect(getDeviceFontSize({}, 'tag')).toBeUndefined()
    expect(getDeviceTagFontSize({})).toBe(DEVICE_TAG_FONT_SIZE_DEFAULT)
    expect(getDeviceNameFontSize({})).toBe(DEVICE_NAME_FONT_SIZE_DEFAULT)
    expect(getDeviceTagFontSize({ meta: { tagFontSize: 60 } })).toBe(DEVICE_FONT_SIZE_MAX)
  })

  it('applies per-device font overrides to the delivery schematic SVG', () => {
    const doc = structuredClone(SAMPLE_10KV_SECONDARY)
    const target = doc.devices.find((device) => device.ports.length > 0)
    expect(target).toBeDefined()
    if (!target) return
    target.meta = {
      ...target.meta,
      tagFontSize: 18,
      nameFontSize: 16,
      portLabelFontSize: 12,
    }
    const svg = renderSchematicSvg(doc)
    expect(svg).toContain('font-size="18"')
    expect(svg).toContain('font-size="16"')
    expect(svg).toContain('font-size="12"')
  })
})
