import { describe, expect, it } from 'vitest'
import { SAMPLE_CABINET_WIRING } from './cabinetSample.js'
import {
  DEFAULT_ZONE_COLS,
  DEFAULT_ZONE_ROWS,
  getSheetContentBounds,
  renderSvgZoneFrame,
  resolveSheetZone,
  zoneRowLabel,
} from './sheetFrame.js'

describe('sheetFrame', () => {
  it('maps points and device boxes into IEC/GB zone codes', () => {
    const bounds = { minX: 0, minY: 0, maxX: 800, maxY: 600 }
    expect(resolveSheetZone({ x: 0, y: 0 }, bounds).code).toBe('A1')
    expect(resolveSheetZone({ x: 799, y: 599 }, bounds).code).toBe('F8')
    expect(resolveSheetZone({ x: 350, y: 250, width: 40, height: 40 }, bounds)).toEqual({
      col: 4,
      row: 3,
      colLabel: '4',
      rowLabel: 'C',
      code: 'C4',
    })
    expect(resolveSheetZone({ x: -100, y: -50 }, bounds).code).toBe('A1')
    expect(resolveSheetZone({ x: 9999, y: 9999 }, bounds).code).toBe(
      `${zoneRowLabel(DEFAULT_ZONE_ROWS - 1)}${DEFAULT_ZONE_COLS}`,
    )
  })

  it('computes sheet bounds from sample devices and renders complete zone frame SVG', () => {
    const bounds = getSheetContentBounds(SAMPLE_CABINET_WIRING, 'S1')
    expect(bounds.maxX).toBeGreaterThan(bounds.minX)
    expect(bounds.maxY).toBeGreaterThan(bounds.minY)
    const emptyBounds = getSheetContentBounds(SAMPLE_CABINET_WIRING, 'MISSING')
    expect(emptyBounds).toEqual({ minX: 0, minY: 0, maxX: 800, maxY: 600 })

    const svg = renderSvgZoneFrame({
      minX: 0,
      minY: 0,
      maxX: 800,
      maxY: 600,
    }).join('\n')
    expect(svg).toContain('>1<')
    expect(svg).toContain('>8<')
    expect(svg).toContain('>A<')
    expect(svg).toContain('>F<')
  })
})
