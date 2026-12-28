import { describe, expect, it, vi } from 'vitest'
import type { Device, DevicePort, ElecanvsDocument } from '@elecanvs/ir'
import { RAIL_BUSBAR_SYMBOL_ID as IR_RAIL_BUSBAR_SYMBOL_ID } from '@elecanvs/ir'
import {
  VERTICAL_BUSBAR_RAIL_RATIOS,
  VERTICAL_BUSBAR_SYMBOL_ID,
  getSymbol,
} from '@elecanvs/symbols'
import {
  buildVerticalBusbarSvgBody,
  buildVerticalBusbarSvgDataUrl,
  isRailBusbarDevice,
} from './railBusbar'
import { deviceToX6Node } from './x6Adapter'
import { buildSubsheetViewSvg, createSubsheetView } from './subsheetView'

// X6 cannot be loaded directly in Node (its ESM package ships a CJS-style lib
// bundle); the adapter only needs Model.fromJSON to materialize cell JSON.
vi.mock('@antv/x6', () => ({
  Graph: { registerPortLabelLayout: () => {} },
  routerRegistry: { get: () => null, register: () => {} },
  Model: {
    fromJSON: ({ cells }: { cells: Array<{ id: string; shape: string }> }) => [...cells],
  },
}))

function busbarDevice(overrides: Partial<Device> = {}): Device {
  const symbol = getSymbol(VERTICAL_BUSBAR_SYMBOL_ID)!
  return {
    id: 'bus1',
    tag: 'BUS1',
    symbolId: VERTICAL_BUSBAR_SYMBOL_ID,
    name: symbol.name,
    category: symbol.category,
    width: symbol.width,
    height: symbol.height,
    x: 20,
    y: 30,
    ports: symbol.ports.map((port) => ({ ...port })),
    ...overrides,
  }
}

function port(
  id: string,
  side: DevicePort['side'],
  offset: number,
  electricalType: DevicePort['electricalType'],
): DevicePort {
  return { id, label: id, side, offset, electricalType, optional: true }
}

describe('vertical L/N busbar symbol', () => {
  it('ships a built-in symbol whose id matches the IR rail busbar rule', () => {
    expect(VERTICAL_BUSBAR_SYMBOL_ID).toBe(IR_RAIL_BUSBAR_SYMBOL_ID)
    expect(VERTICAL_BUSBAR_SYMBOL_ID).toBe('bus_ln_vertical')
    const symbol = getSymbol(VERTICAL_BUSBAR_SYMBOL_ID)
    expect(symbol).toBeDefined()
    expect(symbol!.name).toBe('L/N 竖直母线')
    expect(symbol!.width).toBe(104)
    expect(symbol!.height).toBe(300)
    expect(symbol!.ports).toHaveLength(12)
    expect(symbol!.ports.every((p) => p.optional === true)).toBe(true)
    const phases = symbol!.ports.filter((p) => p.electricalType === 'ac_phase')
    const neutrals = symbol!.ports.filter((p) => p.electricalType === 'ac_neutral')
    expect(phases.map((p) => p.id)).toEqual(['L_IN', 'L1', 'L2', 'L3', 'L4', 'L_OUT'])
    expect(neutrals.map((p) => p.id)).toEqual(['N_IN', 'N1', 'N2', 'N3', 'N4', 'N_OUT'])
    expect(symbol!.ports.filter((p) => p.side === 'right')).toHaveLength(8)
    expect(symbol!.ports.filter((p) => p.side === 'top' || p.side === 'bottom')).toHaveLength(4)
    expect(Math.round(VERTICAL_BUSBAR_RAIL_RATIOS.phase * symbol!.width)).toBe(56)
    expect(Math.round(VERTICAL_BUSBAR_RAIL_RATIOS.neutral * symbol!.width)).toBe(24)
    expect(symbol!.svgBody).toContain('x1="24" y1="0" x2="24" y2="300"')
    expect(symbol!.svgBody).toContain('x1="56" y1="0" x2="56" y2="300"')
  })

  it('draws two continuous rails and one stub per tap at the default size', () => {
    const device = busbarDevice()
    expect(isRailBusbarDevice(device)).toBe(true)
    expect(isRailBusbarDevice({ symbolId: 'coil' })).toBe(false)
    const body = buildVerticalBusbarSvgBody(device)
    expect(body).toContain('<line x1="24" y1="0" x2="24" y2="300"/>')
    expect(body).toContain('<line x1="56" y1="0" x2="56" y2="300"/>')
    expect(body).toContain('<line x1="56" y1="62" x2="104" y2="62"/>')
    expect(body).toContain('<line x1="24" y1="82" x2="104" y2="82"/>')
    expect(body).toContain('<line x1="24" y1="262" x2="104" y2="262"/>')
    // 2 rails + 8 taps; top/bottom feed-through ports add no extra stub.
    expect((body.match(/<line /g) ?? []).length).toBe(10)
    expect((body.match(/<circle /g) ?? []).length).toBe(8)
    expect(body).toContain('<circle cx="56" cy="62" r="2.4"/>')
    expect(body).toContain('<circle cx="24" cy="262" r="2.4"/>')
  })

  it('scales rails and taps with the device size', () => {
    const body = buildVerticalBusbarSvgBody(busbarDevice({ width: 208, height: 600 }))
    expect(body).toContain('<line x1="48" y1="0" x2="48" y2="600"/>')
    expect(body).toContain('<line x1="112" y1="0" x2="112" y2="600"/>')
    expect(body).toContain('<line x1="112" y1="124" x2="208" y2="124"/>')
    expect(body).toContain('<line x1="48" y1="164" x2="208" y2="164"/>')
  })

  it('follows edited feed ports, adds stubs for new taps and ignores unrelated port types', () => {
    const base = busbarDevice()
    const ports = base.ports.map((p) => {
      if (p.id === 'L_IN') return { ...p, offset: 0.75 }
      if (p.id === 'N_IN') return { ...p, offset: 0.25 }
      return p
    })
    const body = buildVerticalBusbarSvgBody(
      busbarDevice({
        ports: [...ports, port('LX', 'left', 0.5, 'ac_phase'), port('PE', 'right', 0.9, 'ground')],
      }),
    )
    // Feed ports anchor the rails: 0.75 × 104 = 78, 0.25 × 104 = 26.
    expect(body).toContain('<line x1="78" y1="0" x2="78" y2="300"/>')
    expect(body).toContain('<line x1="26" y1="0" x2="26" y2="300"/>')
    // Left-side tap runs from the L rail to the left edge; PE gets no stub.
    expect(body).toContain('<line x1="78" y1="150" x2="0" y2="150"/>')
    expect(body).toContain('<circle cx="78" cy="150" r="2.4"/>')
    expect((body.match(/<circle /g) ?? []).length).toBe(9)

    // Without any top/bottom feed port the default rail ratios still apply.
    const tapsOnly = buildVerticalBusbarSvgBody(
      busbarDevice({ ports: base.ports.filter((p) => p.side === 'right') }),
    )
    expect(tapsOnly).toContain('<line x1="24" y1="0" x2="24" y2="300"/>')
    expect(tapsOnly).toContain('<line x1="56" y1="0" x2="56" y2="300"/>')
  })

  it('renders as a data-URL image node in the X6 adapter', () => {
    const device = busbarDevice()
    const node = deviceToX6Node(device) as Record<string, unknown>
    expect(node.shape).toBe('image')
    expect(node.width).toBe(104)
    expect(node.height).toBe(300)
    expect(String(node.imageUrl)).toBe(buildVerticalBusbarSvgDataUrl(device))
    const svg = decodeURIComponent(String(node.imageUrl))
    expect(svg).toContain('viewBox="0 0 104 300"')
    expect(svg).toContain('<line x1="56" y1="62" x2="104" y2="62"/>')
    expect(svg).toContain('<circle cx="24" cy="82" r="2.4"/>')

    const scaled = deviceToX6Node(busbarDevice({ width: 208, height: 600 })) as Record<
      string,
      unknown
    >
    expect(decodeURIComponent(String(scaled.imageUrl))).toContain('viewBox="0 0 208 600"')
    expect(decodeURIComponent(String(scaled.imageUrl))).toContain(
      'x1="112" y1="124" x2="208" y2="124"',
    )
  })

  it('renders inside embedded sub-sheet views with the same rails', () => {
    const parent: Device = {
      id: 'P',
      tag: 'U1',
      symbolId: 'generic_component',
      name: '控制器',
      category: 'control',
      width: 80,
      height: 40,
      x: 120,
      y: 120,
      sheetId: 'S1',
      childSheetId: 'S2',
      ports: [
        { id: 'P1', label: '1', side: 'left', offset: 0.5, electricalType: 'generic' },
        { id: 'P2', label: '2', side: 'right', offset: 0.5, electricalType: 'generic' },
      ],
    }
    const doc: ElecanvsDocument = {
      schemaVersion: '0.1.0',
      id: 'doc-rail-busbar-view',
      title: 'Rail Busbar Subsheet',
      domain: 'hybrid',
      standard: 'IEC 60617',
      metadata: {},
      sheets: [
        { id: 'S1', name: '主图' },
        { id: 'S2', name: '内部图', sheetKind: 'detail' },
      ],
      devices: [parent, busbarDevice({ sheetId: 'S2', x: 60, y: 40 })],
      wires: [],
      nets: [],
      harnesses: [],
    }
    const created = createSubsheetView(doc, 'P', { ensureInterfaces: false })
    expect(created.ok).toBe(true)
    const svg = buildSubsheetViewSvg(created.document, created.viewDevice!)
    expect(svg).toContain('<line x1="24" y1="0" x2="24" y2="300"/>')
    expect(svg).toContain('<line x1="56" y1="62" x2="104" y2="62"/>')
  })
})
