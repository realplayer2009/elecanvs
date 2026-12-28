import { describe, expect, it } from 'vitest'
import { SAMPLE_CABINET_WIRING } from './cabinetSample.js'
import {
  GROUP_LABEL_COLOR,
  GROUP_LABEL_MAX_FONT_SIZE,
  GROUP_LABEL_MIN_FONT_SIZE,
  getGroupLabelFontSize,
  getGroupLabelLayout,
  getGroupLabelOffset,
  normalizeGroupLabelFontSize,
  wrapGroupLabelText,
} from './groupLabel.js'
import { renderSchematicSheetSvg } from './schematicSvg.js'
import { getDocumentSheets } from './sheets.js'
import type { GroupBox } from './types.js'

function baseGroup(patch: Partial<GroupBox> = {}): GroupBox {
  return {
    id: 'g1',
    label: '功能分组',
    x: 100,
    y: 80,
    width: 300,
    height: 200,
    color: '#2563eb',
    ...patch,
  }
}

describe('group label layout', () => {
  it('keeps a short label on one black line at the default size', () => {
    const layout = getGroupLabelLayout(baseGroup())
    expect(layout.lines).toEqual(['功能分组'])
    expect(layout.text).toBe('功能分组')
    expect(layout.fontSize).toBe(12)
    expect(layout.color).toBe(GROUP_LABEL_COLOR)
    expect(layout.color).toBe('#000000')
    expect(layout.x).toBe(110)
    expect(layout.y).toBe(82)
    expect(layout.height).toBeGreaterThanOrEqual(20)
  })

  it('wraps a long label inside the frame and grows downwards', () => {
    const label = 'I1:33~41 4~20mA 电流输出（备用传感器输出）4~20mA 电流输出（备用）'
    const group = baseGroup({ label, width: 240 })
    const layout = getGroupLabelLayout(group)
    expect(layout.lines.length).toBeGreaterThan(1)
    expect(layout.lines.join('')).toBe(label)
    expect(layout.height).toBeGreaterThan(layout.lineHeight)
    // Text starts 10px inside the label node and ends before the frame's right edge.
    const textRight = layout.x + 10 + layout.wrapWidth
    expect(textRight).toBeLessThanOrEqual(group.x + group.width)
  })

  it('honours explicit line breaks', () => {
    const layout = getGroupLabelLayout(baseGroup({ label: '第一行\n第二行' }))
    expect(layout.lines).toEqual(['第一行', '第二行'])
    expect(layout.text).toBe('第一行\n第二行')
  })

  it('scales wrapping and height with the label font size', () => {
    const label = '功能分组名称较长测试文字'
    const small = getGroupLabelLayout(baseGroup({ label, labelFontSize: 12 }))
    const large = getGroupLabelLayout(baseGroup({ label, labelFontSize: 24 }))
    expect(large.fontSize).toBe(24)
    expect(large.lineHeight).toBeGreaterThan(small.lineHeight)
    expect(large.lines.length).toBeGreaterThanOrEqual(small.lines.length)
    expect(large.height).toBeGreaterThan(small.height)
  })

  it('clamps font sizes and ignores invalid values', () => {
    expect(normalizeGroupLabelFontSize(4)).toBe(GROUP_LABEL_MIN_FONT_SIZE)
    expect(normalizeGroupLabelFontSize(200)).toBe(GROUP_LABEL_MAX_FONT_SIZE)
    expect(normalizeGroupLabelFontSize('18')).toBe(18)
    expect(normalizeGroupLabelFontSize(undefined)).toBe(12)
    expect(normalizeGroupLabelFontSize('abc')).toBe(12)
    expect(getGroupLabelFontSize(baseGroup({ labelFontSize: 14 }))).toBe(14)
  })

  it('keeps the draggable offset and the default offset', () => {
    expect(getGroupLabelOffset(baseGroup())).toEqual({ dx: 10, dy: 2 })
    expect(getGroupLabelOffset(baseGroup({ labelDx: 42, labelDy: 18 }))).toEqual({
      dx: 42,
      dy: 18,
    })
    const layout = getGroupLabelLayout(baseGroup({ labelDx: 42, labelDy: 18 }))
    expect(layout.x).toBe(142)
    expect(layout.y).toBe(98)
  })

  it('breaks long words without spaces per character', () => {
    const text = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'
    const lines = wrapGroupLabelText(text, 120, 12)
    expect(lines.length).toBeGreaterThan(1)
    expect(lines.join('')).toBe(text)
  })
})

describe('group label SVG export', () => {
  it('renders wrapped black multi-line labels with the chosen font size', () => {
    const doc = structuredClone(SAMPLE_CABINET_WIRING)
    const group: GroupBox = {
      id: 'grp-export',
      label: 'I1:33~41 4~20mA 电流输出（备用传感器输出）',
      x: 20,
      y: 20,
      width: 160,
      height: 120,
      labelFontSize: 16,
    }
    doc.groups = [...(doc.groups ?? []), group]
    const svg = renderSchematicSheetSvg(doc, getDocumentSheets(doc)[0], { date: '2026-01-01' })
    const section = svg.match(/<g data-group-id="grp-export">.*?<\/g>/)?.[0] ?? ''
    expect(section).toContain('fill="#000000"')
    expect(section).toContain('font-size="16"')
    expect(section).not.toContain('fill="#1d4ed8"')
    expect((section.match(/<tspan/g) ?? []).length).toBeGreaterThan(1)
    expect(section).toContain('电流输出')
  })
})
