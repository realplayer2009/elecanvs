import { describe, expect, it } from 'vitest'
import { SYMBOL_MAP, applySymbolFontSize, buildDeviceSvgDataUrl } from './index.js'

describe('symbol internal text font size', () => {
  it('rewrites every font-size attribute on the symbol body', () => {
    const body = '<text font-size="11">A</text><text font-size=\'9\'>B</text><text x="1">C</text>'
    expect(applySymbolFontSize(body, 18)).toBe(
      '<text font-size="18">A</text><text font-size=\'18\'>B</text><text x="1">C</text>',
    )
  })

  it('leaves the body untouched for invalid sizes', () => {
    const body = '<text font-size="11">A</text>'
    expect(applySymbolFontSize(body, Number.NaN)).toBe(body)
    expect(applySymbolFontSize(body, 0)).toBe(body)
  })

  it('renders built-in symbol text at the override size and keeps the default otherwise', () => {
    const symbol = SYMBOL_MAP.get('battery_bms')
    expect(symbol).toBeDefined()
    if (!symbol) return
    const defaultSvg = decodeURIComponent(buildDeviceSvgDataUrl(symbol, 'K1').split(',')[1] ?? '')
    const scaledSvg = decodeURIComponent(
      buildDeviceSvgDataUrl(symbol, 'K1', undefined, 22).split(',')[1] ?? '',
    )
    expect(defaultSvg).toContain('font-size="13"')
    expect(scaledSvg).toContain('font-size="22"')
    expect(scaledSvg).not.toContain('font-size="13"')
  })
})
