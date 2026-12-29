import { describe, expect, it, vi } from 'vitest'

// X6 cannot be loaded directly in Node (its ESM package ships a CJS-style lib bundle).
vi.mock('@antv/x6', () => ({
  Graph: { registerPortLabelLayout: () => {} },
  routerRegistry: { get: () => null, register: () => {} },
  Model: {
    fromJSON: ({ cells }: { cells: Array<{ id: string; shape: string }> }) => [...cells],
  },
}))

import type { Device, ElecanvsDocument } from '@elecanvs/ir'
import {
  TEXT_ANNOTATION_MAX_TEXT_WIDTH,
  TEXT_ANNOTATION_PADDING_X,
  getTextAnnotationFontSize,
  getTextAnnotationLayout,
  getTextAnnotationLineBaseline,
  normalizeTextAnnotationDocument,
  resizeTextAnnotationDevice,
} from './textAnnotation.js'
import { textAnnotationToX6Node } from './x6Adapter.js'
import { renderTextAnnotation } from './subsheetView.js'

function annotation(overrides: Partial<Device> = {}): Device {
  return {
    id: 'txt1',
    tag: 'TXT1',
    symbolId: 'text_annotation',
    name: '文字注释',
    category: '文字标注',
    x: 10,
    y: 10,
    width: 240,
    height: 60,
    ports: [],
    itemKind: 'annotation',
    meta: { fontSize: 14, color: '#334155' },
    ...overrides,
  }
}

function makeDoc(devices: Device[]): ElecanvsDocument {
  return {
    schemaVersion: '0.1.0',
    id: 'doc-text-annotation-test',
    title: 'Text annotation test',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    metadata: {},
    devices,
    nets: [],
    wires: [],
    harnesses: [],
  }
}

describe('text annotation auto-fit layout', () => {
  it('shrinks the default 240×60 box to hug the text', () => {
    const layout = getTextAnnotationLayout(annotation())
    expect(layout.fontSize).toBe(14)
    expect(layout.lineHeight).toBe(19)
    expect(layout.lines).toEqual(['文字注释'])
    expect(layout.width).toBe(72)
    expect(layout.height).toBe(27)
  })

  it('wraps a long line at the maximum content width and grows height per line', () => {
    const layout = getTextAnnotationLayout(annotation({ name: '一'.repeat(40) }))
    expect(layout.textWidth).toBe(TEXT_ANNOTATION_MAX_TEXT_WIDTH)
    expect(layout.width).toBe(TEXT_ANNOTATION_MAX_TEXT_WIDTH + TEXT_ANNOTATION_PADDING_X * 2)
    expect(layout.lines).toEqual(['一'.repeat(22), '一'.repeat(18)])
    expect(layout.height).toBe(2 * 19 + 8)
  })

  it('keeps explicit line breaks and scales geometry with the font size', () => {
    const layout = getTextAnnotationLayout(
      annotation({ name: '进线柜 1# 说明\n第二行注意相序', meta: { fontSize: 24 } }),
    )
    expect(layout.lines).toEqual(['进线柜 1# 说明', '第二行注意相序'])
    expect(layout.width).toBe(186)
    expect(layout.height).toBe(74)
  })

  it('clamps out-of-range font sizes to 8–72 px', () => {
    expect(getTextAnnotationFontSize(annotation({ meta: { fontSize: 200 } }))).toBe(72)
    expect(getTextAnnotationFontSize(annotation({ meta: { fontSize: 2 } }))).toBe(8)
    expect(getTextAnnotationFontSize(annotation({ meta: {} }))).toBe(14)
  })

  it('resizeTextAnnotationDevice updates only stale geometry and leaves other devices alone', () => {
    const stale = annotation()
    const fitted = resizeTextAnnotationDevice(stale)
    expect(fitted).not.toBe(stale)
    expect(fitted).toMatchObject({ width: 72, height: 27 })
    expect(resizeTextAnnotationDevice(fitted)).toBe(fitted)

    const coil = { ...annotation(), id: 'd1', symbolId: 'coil', width: 40, height: 40 }
    expect(resizeTextAnnotationDevice(coil)).toBe(coil)
  })

  it('normalizes old documents on load without touching other devices', () => {
    const stale = annotation()
    const coil = { ...annotation(), id: 'd1', symbolId: 'coil', width: 40, height: 40 }
    const doc = makeDoc([coil, stale])
    const normalized = normalizeTextAnnotationDocument(doc)
    expect(normalized).not.toBe(doc)
    expect(normalized.devices[0]).toBe(coil)
    expect(normalized.devices[1]).toMatchObject({ width: 72, height: 27 })
    expect(normalizeTextAnnotationDocument(normalized)).toBe(normalized)
  })
})

describe('text annotation rendering', () => {
  it('adapter node uses the fitted box, pre-wrapped lines and explicit line height', () => {
    const device = annotation({ name: '进线柜 1# 说明\n第二行注意相序', meta: { fontSize: 24 } })
    const node = textAnnotationToX6Node(device) as {
      width: number
      height: number
      attrs: { label: Record<string, unknown>; body: Record<string, unknown> }
    }
    expect(node.width).toBe(186)
    expect(node.height).toBe(74)
    expect(node.attrs.label.text).toBe('进线柜 1# 说明\n第二行注意相序')
    expect(node.attrs.label.fontSize).toBe(24)
    expect(node.attrs.label.lineHeight).toBe(33)
    expect(node.attrs.label.textWrap).toBeUndefined()
    expect(node.attrs.body.refWidth).toBe('100%')
    expect(node.attrs.body.refHeight).toBe('100%')
  })

  it('adapter pre-wraps long text itself so X6 never re-wraps it into a clipped line', () => {
    const device = annotation({ name: '一'.repeat(40) })
    const node = textAnnotationToX6Node(device) as {
      attrs: { label: Record<string, unknown> }
    }
    expect(node.attrs.label.text).toBe(`${'一'.repeat(22)}\n${'一'.repeat(18)}`)
  })

  it('SVG export uses the fitted background box and the same line baselines as the canvas', () => {
    const device = annotation({
      name: '进线柜 1# 说明\n第二行注意相序',
      meta: { fontSize: 24, color: '#112233', showBackground: true },
    })
    const layout = getTextAnnotationLayout(device)
    const svg = renderTextAnnotation(device)
    expect(svg).toContain('width="186" height="74"')
    expect(svg).toContain('fill="#112233"')
    const first = getTextAnnotationLineBaseline(layout, device.y, 0)
    const second = getTextAnnotationLineBaseline(layout, device.y, 1)
    expect(first).toBeCloseTo(10 + 74 / 2 + 24 * 0.35 - 33 / 2)
    expect(second - first).toBeCloseTo(33)
    expect(svg).toContain(`y="${first.toFixed(2)}"`)
    expect(svg).toContain(`y="${second.toFixed(2)}"`)

    const plain = renderTextAnnotation(annotation({ name: '简短说明' }))
    expect(plain).not.toContain('<rect')
    expect(plain).toContain('font-size="14"')
  })
})
