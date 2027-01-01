import { describe, expect, it } from 'vitest'
import type { Device } from '@elecanvs/ir'
import {
  OVERVIEW_PORT_LABEL_LAYOUT,
  buildDevicePortGroups,
  buildDevicePortItems,
  getAlignedPortOffset,
  getPortLabelBgAttrs,
  getPortLabelShifts,
  getPortLabelSize,
} from './portLabelLayout.js'

const sampleDevice = (ports: Device['ports'], width = 120, height = 80): Device => ({
  id: 'd1',
  tag: 'K1',
  symbolId: 'generic_component',
  name: 'Relay',
  category: '开关与保护',
  width,
  height,
  x: 0,
  y: 0,
  ports,
})

describe('portLabelLayout', () => {
  it('computes wider background widths for CJK labels than ASCII labels', () => {
    const ascii = getPortLabelSize('A1', 8.5)
    const cjk = getPortLabelSize('电源', 8.5)
    expect(cjk.width).toBeGreaterThan(ascii.width)
    expect(getPortLabelBgAttrs('A1', 'left', 8.5).x).toBe(-ascii.width + 4)
    expect(getPortLabelBgAttrs('A1', 'right', 8.5).x).toBe(-4)
    expect(getPortLabelBgAttrs('A1', 'top', 8.5).y).toBe(-ascii.height / 2)
    expect(getPortLabelBgAttrs('A1', 'bottom', 8.5).y).toBe(-ascii.height / 2)
    expect(getPortLabelBgAttrs('A1', 'left', 8.5)).toMatchObject({
      fill: 'none',
      stroke: 'none',
      fillOpacity: 0,
    })
  })

  it('shifts overlapping same-side port labels apart outside the component bounds', () => {
    const shifts = getPortLabelShifts(
      [
        { id: 'p1', side: 'top', x: 58, y: 0, labelWidth: 26, labelHeight: 16 },
        { id: 'p2', side: 'top', x: 62, y: 0, labelWidth: 26, labelHeight: 16 },
      ],
      { width: 120, height: 80 },
    )
    const s1 = shifts.get('p1') ?? { x: 0, y: 0 }
    const s2 = shifts.get('p2') ?? { x: 0, y: 0 }
    expect(58 + s1.x).toBeLessThan(62 + s2.x)
    expect(62 + s2.x - (58 + s1.x)).toBeGreaterThanOrEqual(27.9)
  })

  it('moves crowded bottom labels to a second row without moving their anchors', () => {
    const shifts = getPortLabelShifts(
      [
        { id: 'ch5', side: 'bottom', x: 20, y: 80, labelWidth: 64, labelHeight: 16 },
        { id: 'ch6', side: 'bottom', x: 32, y: 80, labelWidth: 64, labelHeight: 16 },
        { id: 'ch7', side: 'bottom', x: 44, y: 80, labelWidth: 64, labelHeight: 16 },
        { id: 'ch8', side: 'bottom', x: 56, y: 80, labelWidth: 64, labelHeight: 16 },
      ],
      { width: 120, height: 80 },
    )
    const ys = ['ch5', 'ch6', 'ch7', 'ch8'].map((id) => shifts.get(id)?.y ?? 0)
    expect(new Set(ys).size).toBe(2)
    expect(ys.filter((y) => y === 0)).toHaveLength(2)
    expect(ys.filter((y) => y > 0)).toHaveLength(2)
    expect(Math.max(...ys)).toBeGreaterThanOrEqual(20)
  })

  it('places port labels outside the symbol on all four sides', () => {
    const dev = sampleDevice([
      { id: 'L', label: 'IN', side: 'left', offset: 0.5, electricalType: 'generic' },
      { id: 'R', label: 'OUT', side: 'right', offset: 0.5, electricalType: 'generic' },
      { id: 'T', label: 'TOP', side: 'top', offset: 0.5, electricalType: 'generic' },
      { id: 'B', label: 'BOTTOM', side: 'bottom', offset: 0.5, electricalType: 'generic' },
    ])
    const items = buildDevicePortItems(dev, false, false, false) as Array<{
      id: string
      label: { position: { args: { x: number; y: number } } }
      attrs: { text: { textAnchor: string; stroke?: string; paintOrder?: string } }
    }>
    const byId = new Map(items.map((item) => [item.id, item]))

    expect(byId.get('L')!.label.position.args).toEqual({
      x: -15,
      y: 0,
      attrs: { '.': { y: 0 } },
      angle: 0,
    })
    expect(byId.get('R')!.label.position.args).toEqual({
      x: 15,
      y: 0,
      attrs: { '.': { y: 0 } },
      angle: 0,
    })
    expect(byId.get('T')!.label.position.args).toEqual({
      x: 0,
      y: -15,
      attrs: { '.': { y: 0 } },
      angle: 0,
    })
    expect(byId.get('B')!.label.position.args).toEqual({
      x: 0,
      y: 15,
      attrs: { '.': { y: 0 } },
      angle: 0,
    })
    expect(byId.get('L')!.attrs.text.textAnchor).toBe('end')
    expect(byId.get('R')!.attrs.text.textAnchor).toBe('start')
    expect(byId.get('T')!.attrs.text.textAnchor).toBe('middle')
    expect(byId.get('B')!.attrs.text.textAnchor).toBe('middle')
    expect(byId.get('L')!.attrs.text).toMatchObject({
      stroke: '#ffffff',
      paintOrder: 'stroke',
    })
  })

  it('places block-component port labels inside the symbol on all four sides', () => {
    const dev = sampleDevice([
      { id: 'L', label: 'IN', side: 'left', offset: 0.5, electricalType: 'generic' },
      { id: 'R', label: 'OUT', side: 'right', offset: 0.5, electricalType: 'generic' },
      { id: 'T', label: 'TOP', side: 'top', offset: 0.5, electricalType: 'generic' },
      { id: 'B', label: 'BOTTOM', side: 'bottom', offset: 0.5, electricalType: 'generic' },
    ])
    const items = buildDevicePortItems(dev, false, false, false, false, true) as Array<{
      id: string
      label: { position: { args: { x: number; y: number } } }
      attrs: { text: { textAnchor: string } }
    }>
    const byId = new Map(items.map((item) => [item.id, item]))

    expect(byId.get('L')!.label.position.args).toEqual({
      x: 15,
      y: 0,
      attrs: { '.': { y: 0 } },
      angle: 0,
    })
    expect(byId.get('R')!.label.position.args).toEqual({
      x: -15,
      y: 0,
      attrs: { '.': { y: 0 } },
      angle: 0,
    })
    expect(byId.get('T')!.label.position.args).toEqual({
      x: 0,
      y: 15,
      attrs: { '.': { y: 0 } },
      angle: 0,
    })
    expect(byId.get('B')!.label.position.args).toEqual({
      x: 0,
      y: -15,
      attrs: { '.': { y: 0 } },
      angle: 0,
    })
    expect(byId.get('L')!.attrs.text.textAnchor).toBe('start')
    expect(byId.get('R')!.attrs.text.textAnchor).toBe('end')
  })

  it('aligns paired vertical ports horizontally when their offsets are nearly identical', () => {
    const dev = sampleDevice([
      { id: '1L', label: '1L', side: 'left', offset: 0.4, electricalType: 'generic' },
      { id: '1R', label: '1R', side: 'right', offset: 0.41, electricalType: 'generic' },
    ])
    expect(getAlignedPortOffset(dev, dev.ports[0])).toBeCloseTo(
      getAlignedPortOffset(dev, dev.ports[1]),
      5,
    )
  })

  it('omits label markup and background rects in overview LOD while keeping exact anchor coords', () => {
    const dev = sampleDevice([
      { id: 'p1', label: 'NO', side: 'left', offset: 0.25, electricalType: 'generic' },
      { id: 'p2', label: 'NC', side: 'right', offset: 0.75, electricalType: 'generic' },
    ])
    const overviewGroups = buildDevicePortGroups(false, false, false, true) as Record<
      string,
      Record<string, unknown>
    >
    // Overview hides the label markup but points at the no-op label layout so
    // X6 never runs its per-port defaultsDeep presets on large imports.
    expect(overviewGroups.left.label).toEqual({ position: { name: OVERVIEW_PORT_LABEL_LAYOUT } })
    expect(overviewGroups.top.label).toEqual({ position: { name: OVERVIEW_PORT_LABEL_LAYOUT } })
    expect((overviewGroups.left.label as { markup?: unknown }).markup).toBeUndefined()

    const fullItems = buildDevicePortItems(dev, false, false, false) as Array<{
      id: string
      args: { x: number; y: number }
      attrs?: { labelBg?: unknown }
    }>
    const overviewItems = buildDevicePortItems(dev, false, false, true) as Array<{
      id: string
      args: { x: number; y: number }
      attrs?: { labelBg?: unknown }
    }>
    expect(overviewItems.map((i) => ({ id: i.id, args: i.args }))).toEqual(
      fullItems.map((i) => ({ id: i.id, args: i.args })),
    )
    expect(fullItems[0].attrs?.labelBg).toBeDefined()
    expect(overviewItems[0].attrs?.labelBg).toBeUndefined()
  })

  it('draws disabled ports as an X glyph instead of a circle in full and overview modes', () => {
    const dev = sampleDevice([
      {
        id: 'U1_NC',
        label: 'NC',
        side: 'bottom',
        offset: 0.8,
        electricalType: 'contact_nc',
        disabled: true,
      },
      { id: 'U1_COM', label: 'COM', side: 'bottom', offset: 0.5, electricalType: 'generic' },
    ])
    const full = buildDevicePortItems(dev, false, false, false) as Array<{
      id: string
      markup?: Array<{ tagName: string; selector: string }>
      label?: { attrs: { text: { fill?: string } } }
      attrs?: {
        circle?: { d?: string; magnet?: boolean; fill?: string }
        text?: { fill?: string }
      }
    }>
    const disabled = full.find((item) => item.id === 'U1_NC')!
    const enabled = full.find((item) => item.id === 'U1_COM')!
    expect(disabled.markup).toEqual([{ tagName: 'path', selector: 'circle' }])
    expect(disabled.attrs?.circle).toMatchObject({
      d: 'M -4 -4 L 4 4 M 4 -4 L -4 4',
      fill: 'none',
      stroke: '#94a3b8',
      magnet: false,
    })
    expect(disabled.attrs?.text?.fill).toBe('#94a3b8')
    expect(enabled.markup).toBeUndefined()
    expect(enabled.attrs?.circle?.d).toBeUndefined()

    const overview = buildDevicePortItems(dev, false, false, true) as Array<{
      id: string
      markup?: Array<{ tagName: string; selector: string }>
      attrs?: { circle?: { d?: string; magnet?: boolean } }
    }>
    const disabledOverview = overview.find((item) => item.id === 'U1_NC')!
    expect(disabledOverview.markup).toEqual([{ tagName: 'path', selector: 'circle' }])
    expect(disabledOverview.attrs?.circle).toMatchObject({
      d: 'M -4 -4 L 4 4 M 4 -4 L -4 4',
      magnet: false,
    })
    expect(overview.find((item) => item.id === 'U1_COM')!.markup).toBeUndefined()
  })
})

it('counter-rotates port labels so their text stays upright', () => {
  const dev = sampleDevice([
    { id: 'L', label: 'IN', side: 'left', offset: 0.5, electricalType: 'generic' },
    { id: 'R', label: 'OUT', side: 'right', offset: 0.5, electricalType: 'generic' },
  ])
  const items = buildDevicePortItems(dev, false, false, false, false, false, 90) as Array<{
    id: string
    label: { position: { args: { angle?: number } } }
  }>

  expect(items.find((item) => item.id === 'L')!.label.position.args.angle).toBe(-90)
  expect(items.find((item) => item.id === 'R')!.label.position.args.angle).toBe(-90)
})
