import { describe, expect, it } from 'vitest'
import type { Device } from '@elecanvs/ir'
import {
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
    expect(getPortLabelBgAttrs('A1', 'left', 8.5).x).toBe(-3)
    expect(getPortLabelBgAttrs('A1', 'right', 8.5).x).toBe(-ascii.width + 3)
  })

  it('shifts overlapping same-side port labels apart inside the component bounds', () => {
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
    expect(overviewGroups.left.label).toBeUndefined()
    expect(overviewGroups.top.label).toBeUndefined()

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
})
