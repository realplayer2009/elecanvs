import { describe, expect, it, vi } from 'vitest'
import type { Device, ElecanvsDocument, GroupBox, PowerBus, Wire } from '@elecanvs/ir'
import { buildDeviceSvgDataUrl, getSymbol, type SymbolDefinition } from '@elecanvs/symbols'
import {
  createTerminalStrip,
  setTerminalShortings,
  TERMINAL_STRIP_UNIT_PITCH,
} from '@elecanvs/terminal-plugin'
import type { Graph } from '@antv/x6'
import {
  clearDeviceSvgDataUrlCache,
  deviceToX6Node,
  getDeviceLabelOffset,
  getDeviceLabelNodes,
  getLargeDiagramEdgeOptions,
  getManhattanExcludeNodes,
  getGroupLabelId,
  groupBoxToX6Node,
  groupLabelToX6Node,
  hashStringList,
  isRoutingNeutralDevice,
  getPortRoutingDirection,
  powerBusToX6Node,
  renderDocumentToGraph,
  shouldRenderDeviceLabels,
  shouldUseOverviewLod,
  textAnnotationToX6Node,
  wireToX6Edge,
} from './x6Adapter'
import { getDeviceLabelId } from './x6Adapter'
import { RELAY_STRIP_CONTROL_GUTTER, createRelayStrip } from './relayStrip'
import {
  DEVICE_LABEL_LINE_HEIGHT,
  getDeviceLabelRect,
  getDeviceLabelSize,
} from './deviceLabelGeometry'

vi.mock('@elecanvs/symbols', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@elecanvs/symbols')>()
  return {
    ...actual,
    buildDeviceSvgDataUrl: vi.fn(actual.buildDeviceSvgDataUrl),
  }
})

// X6 cannot be loaded directly in Node (its ESM package ships a CJS-style lib
// bundle), and the adapter only needs Model.fromJSON to materialize cell JSON.
vi.mock('@antv/x6', () => ({
  Graph: { registerPortLabelLayout: () => {} },
  routerRegistry: { get: () => null, register: () => {} },
  Model: {
    fromJSON: ({ cells }: { cells: Array<{ id: string; shape: string }> }) => [...cells],
  },
}))

type JsonRecord = Record<string, unknown>

function json(value: unknown): JsonRecord {
  return value as JsonRecord
}

function groupAttrs(value: unknown, group: string): JsonRecord {
  return json(json(json(value).attrs)[group])
}

function symbolDevice(symbolId: string, overrides: Partial<Device> = {}): Device {
  const symbol = getSymbol(symbolId)
  if (!symbol) throw new Error(`missing built-in symbol: ${symbolId}`)
  return {
    id: `dev-${symbolId}`,
    tag: symbol.defaultTagPrefix + '1',
    symbolId,
    name: symbol.name,
    category: symbol.category,
    width: symbol.width,
    height: symbol.height,
    x: 40,
    y: 60,
    ports: symbol.ports.map((port) => ({ ...port })),
    ...overrides,
  }
}

function makeDoc(overrides: Partial<ElecanvsDocument> = {}): ElecanvsDocument {
  return {
    schemaVersion: '0.1.0',
    id: 'doc-adapter-test',
    title: 'Adapter test',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    metadata: {},
    devices: [],
    nets: [],
    wires: [],
    harnesses: [],
    ...overrides,
  }
}

function coilDevice(id: string, overrides: Partial<Device> = {}): Device {
  return symbolDevice('coil', { id, tag: `K${id}`, x: 0, y: 0, ...overrides })
}

function simpleWire(overrides: Partial<Wire> = {}): Wire {
  return {
    id: 'w1',
    label: '101',
    source: { deviceId: 'd1', portId: 'A1' },
    target: { deviceId: 'd2', portId: '13' },
    signalType: 'dc_control',
    ...overrides,
  }
}

describe('deviceToX6Node', () => {
  it('renders a standard built-in symbol as an image node', () => {
    const device = symbolDevice('coil', { id: 'k1', tag: 'KM1', x: 12, y: 34 })
    const node = json(deviceToX6Node(device))

    expect(node.id).toBe('k1')
    expect(node.shape).toBe('image')
    expect(node.x).toBe(12)
    expect(node.y).toBe(34)
    expect(node.width).toBe(device.width)
    expect(node.height).toBe(device.height)
    expect(String(node.imageUrl)).toMatch(/^data:image\/svg\+xml/)
    expect(node.data).toMatchObject({ kind: 'device', tag: 'KM1', symbolId: 'coil' })
    expect(node.ports).toBeTruthy()
  })

  it('renders a generic component with its generated SVG', () => {
    const device = symbolDevice('generic_component', {
      id: 'gen1',
      tag: 'U1',
      name: 'Custom Block',
      width: 180,
      height: 120,
      meta: { genericMinPortSpacing: 32 },
      ports: [
        { id: 'L1', label: 'L1', side: 'left', offset: 0.3, electricalType: 'generic' },
        { id: 'R1', label: 'R1', side: 'right', offset: 0.7, electricalType: 'generic' },
      ],
    })
    const node = json(deviceToX6Node(device))

    expect(node.shape).toBe('image')
    const href = String(node.imageUrl)
    expect(href).toMatch(/^data:image\/svg\+xml/)
    expect(decodeURIComponent(href)).toContain('Custom Block')
  })

  it('hides pin names and their label groups when meta.portLabelsHidden is set, and restores them', () => {
    const base = symbolDevice('generic_component', {
      id: 'gen2',
      tag: 'U2',
      width: 180,
      height: 120,
      ports: [
        { id: 'L1', label: 'IN', side: 'left', offset: 0.3, electricalType: 'generic' },
        { id: 'T1', label: 'EN', side: 'top', offset: 0.5, electricalType: 'generic' },
      ],
    })
    const shown = json(deviceToX6Node(base))
    const shownPorts = json(shown.ports)
    const shownItems = shownPorts.items as JsonRecord[]
    expect(shownItems[0]).toHaveProperty('label')
    expect(shownItems[0]).toMatchObject({ attrs: { text: { text: 'IN' } } })
    expect(shownItems[0]).toHaveProperty('attrs.labelBg')
    for (const side of ['top', 'bottom', 'left', 'right']) {
      expect(shownPorts.groups).toMatchObject({ [side]: { label: expect.anything() } })
    }

    const hiddenDevice = {
      ...base,
      meta: { ...base.meta, portLabelsHidden: true },
    }
    const hidden = json(deviceToX6Node(hiddenDevice))
    const hiddenPorts = json(hidden.ports)
    const hiddenItems = hiddenPorts.items as JsonRecord[]
    // Anchors stay exactly where they were so wires do not move.
    expect(hiddenItems.map((item) => ({ id: item.id, args: item.args }))).toEqual(
      shownItems.map((item) => ({ id: item.id, args: item.args })),
    )
    expect(hiddenItems[0]).not.toHaveProperty('label')
    expect(hiddenItems[0]).not.toHaveProperty('attrs.labelBg')
    expect(hiddenItems[0]).not.toHaveProperty('attrs.text')
    expect(hiddenItems[0]).toMatchObject({ attrs: { circle: { title: 'L1 (generic)' } } })
    expect(hiddenItems[1]).not.toHaveProperty('label')
    for (const side of ['top', 'bottom', 'left', 'right']) {
      expect((hiddenPorts.groups as JsonRecord)[side]).not.toHaveProperty('label')
    }
    // The generated SVG and port geometry are untouched.
    expect(hidden.imageUrl).toBe(shown.imageUrl)

    const restored = json(deviceToX6Node({ ...hiddenDevice, meta: { ...base.meta } }))
    const restoredItems = json(restored.ports).items as JsonRecord[]
    expect(restoredItems[0]).toMatchObject({ attrs: { text: { text: 'IN' } } })
    expect(restoredItems[0]).toHaveProperty('label')
  })

  it('renders a terminal strip through the terminal-plugin SVG renderer', () => {
    const device = symbolDevice('terminal_block', {
      id: 'x1',
      tag: 'X1',
      name: '端子排',
      x: 10,
      y: 20,
      meta: { term_unitCount: 2, term_orientation: 'vertical' },
    })
    const node = json(deviceToX6Node(device))

    expect(node.shape).toBe('image')
    const href = String(node.imageUrl)
    expect(href).toMatch(/^data:image\/svg\+xml/)
    const decoded = decodeURIComponent(href)
    expect(decoded).toContain('X1')
    expect(decoded).toContain('data-port-id="1L"')
  })

  it('always draws the canvas shorting overlay for terminal strips with shorting groups', () => {
    const created = createTerminalStrip(makeDoc(), { tag: 'X9', unitCount: 4 })
    const result = setTerminalShortings(created.document, 'X9', [{ units: ['1', '2'] }])
    expect(result.ok).toBe(true)
    const device = result.document.devices.find((d) => d.tag === 'X9')!

    const decode = (node: JsonRecord) => decodeURIComponent(String(node.imageUrl))
    const withShorting = json(deviceToX6Node(device))
    const plainStrip = json(deviceToX6Node(created.stripDevice))

    // The overlay belongs to the document data, so it must not depend on which device is selected.
    expect(decode(withShorting)).toContain('term-short-group')
    expect(decode(plainStrip)).not.toContain('term-short-group')
  })

  it('places adjacent vertical terminal strip ports at the standard relay height', () => {
    const { stripDevice } = createTerminalStrip(makeDoc(), {
      tag: 'X1',
      unitCount: 2,
      orientation: 'vertical',
    })
    const node = json(deviceToX6Node(stripDevice))
    const ports = json(node.ports).items as JsonRecord[]
    const first = ports.find((port) => port.id === '1L')!
    const second = ports.find((port) => port.id === '2L')!
    const left = ports.find((port) => port.id === '1L')!
    const right = ports.find((port) => port.id === '1R')!

    expect(node.width).toBe(128)
    expect(left.args).toMatchObject({ x: 0 })
    expect(right.args).toMatchObject({ x: 128 })
    expect(Number((second.args as JsonRecord).y) - Number((first.args as JsonRecord).y)).toBe(
      TERMINAL_STRIP_UNIT_PITCH,
    )
  })

  it('places adjacent horizontal terminal strip ports at the standard relay height', () => {
    const { stripDevice } = createTerminalStrip(makeDoc(), {
      tag: 'X1',
      unitCount: 2,
      orientation: 'horizontal',
    })
    const node = json(deviceToX6Node(stripDevice))
    const ports = json(node.ports).items as JsonRecord[]
    const first = ports.find((port) => port.id === '1L')!
    const second = ports.find((port) => port.id === '2L')!
    const top = ports.find((port) => port.id === '1L')!
    const bottom = ports.find((port) => port.id === '1R')!

    expect(node.height).toBe(112)
    expect(top.args).toMatchObject({ y: 0 })
    expect(bottom.args).toMatchObject({ y: 112 })
    expect(Number((second.args as JsonRecord).x) - Number((first.args as JsonRecord).x)).toBe(
      TERMINAL_STRIP_UNIT_PITCH,
    )
  })

  it('renders a text annotation', () => {
    const device: Device = {
      id: 'txt1',
      tag: '',
      symbolId: 'text_annotation',
      name: 'Note text',
      category: '标注',
      width: 160,
      height: 40,
      x: 5,
      y: 6,
      ports: [],
      meta: { fontSize: 18, color: '#ff0000' },
    }
    const node = json(deviceToX6Node(device))

    expect(node.shape).toBe('rect')
    expect(node.data).toMatchObject({ kind: 'device', symbolId: 'text_annotation' })
    expect(groupAttrs(node, 'label').text).toBe('Note text')
    expect(groupAttrs(node, 'label').fontSize).toBe(18)
    expect(groupAttrs(node, 'label').fill).toBe('#ff0000')
  })

  it('renders a group box as a background rectangle', () => {
    const group: GroupBox = {
      id: 'g1',
      label: 'Group A',
      description: 'desc',
      x: 0,
      y: 0,
      width: 300,
      height: 200,
      color: '#2563eb',
    }
    const device: Device = {
      id: 'g1',
      tag: '',
      symbolId: 'group_box',
      name: 'Group A',
      category: '标注',
      width: 300,
      height: 200,
      x: 0,
      y: 0,
      ports: [],
      itemKind: 'annotation',
      meta: { label: group.label, description: 'desc', color: '#2563eb' },
    }
    const node = json(deviceToX6Node(device))

    expect(node.id).toBe('g1')
    expect(node.shape).toBe('rect')
    expect(node.zIndex).toBe(-1)
    expect(node.data).toMatchObject({ kind: 'group', label: 'Group A' })
    expect(groupAttrs(node, 'body').stroke).toBe('#2563eb')
  })

  it('uses SVG 1.1 compatible transparency for group box fills', () => {
    const group: GroupBox = {
      id: 'g-transparent',
      label: 'Transparent group',
      x: 0,
      y: 0,
      width: 300,
      height: 200,
      color: '#2563eb',
    }
    const node = json(groupBoxToX6Node(group))
    const body = groupAttrs(node, 'body')

    expect(body.fill).toBe('#2563eb')
    expect(body.fillOpacity).toBe(0.05)
  })

  it('renders a group label as an independent draggable node', () => {
    const group: GroupBox = {
      id: 'g1',
      label: 'Group A',
      x: 100,
      y: 80,
      width: 300,
      height: 200,
      labelDx: 42,
      labelDy: 18,
    }
    const node = json(groupLabelToX6Node(group))

    expect(node.id).toBe('g1__label')
    expect(node.x).toBe(142)
    expect(node.y).toBe(98)
    expect(node.selectable).toBe(false)
    expect(node.movable).toBe(true)
    expect(node.data).toMatchObject({ kind: 'group_label', groupId: 'g1' })
    expect(groupAttrs(node, 'label').text).toBe('Group A')
    expect(groupAttrs(node, 'label').fill).toBe('#000000')
    expect(groupAttrs(node, 'label').fontSize).toBe(12)
  })

  it('wraps group labels to multiple lines inside the frame and scales their font', () => {
    const group: GroupBox = {
      id: 'g2',
      label: 'I1:33~41 4~20mA 电流输出（备用传感器输出）4~20mA 电流输出（备用）',
      x: 100,
      y: 80,
      width: 220,
      height: 160,
      color: '#2563eb',
      labelFontSize: 18,
    }
    const node = json(groupLabelToX6Node(group))
    const label = groupAttrs(node, 'label')
    expect(String(label.text)).toContain('\n')
    expect(label.fontSize).toBe(18)
    expect(label.fill).toBe('#000000')
    expect(label.textAnchor).toBe('start')
    expect(label.textWrap).toBeUndefined()
    const text = String(label.text)
    expect(text.replace(/\n/g, '')).toBe(group.label)
    // The wrapped label node stays within the frame width and is taller than one line.
    expect(Number(node.width)).toBeLessThanOrEqual(group.width)
    expect(Number(node.height)).toBeGreaterThan(20)
  })

  it('lets wires pass through group labels', () => {
    const doc: ElecanvsDocument = {
      ...incrementalDoc(),
      groups: [{ id: 'g1', label: 'Group A', x: 0, y: 0, width: 300, height: 200 }],
    }
    expect(getManhattanExcludeNodes(doc)).toContain(getGroupLabelId('g1'))
  })

  it('renders a cross-sheet reference device', () => {
    const device: Device = {
      id: 'ref1',
      tag: '',
      symbolId: 'cross_sheet_reference',
      name: 'A411',
      category: '标注',
      width: 150,
      height: 54,
      x: 80,
      y: 520,
      ports: [],
      meta: {
        targetSheetId: 'S2',
        signal: 'A411',
        targetRef: 'Fan',
        direction: 'left',
        color: '#0284c7',
      },
    }
    const node = json(deviceToX6Node(device))

    expect(node.id).toBe('ref1')
    expect(node.shape).toBe('path')
    expect(node.path).toContain('L 0 27')
    expect(node.data).toMatchObject({ kind: 'reference', signal: 'A411', targetSheetId: 'S2' })
    expect(String(groupAttrs(node, 'label').text)).toContain('A411')
    expect(String(groupAttrs(node, 'label').text)).toContain('S2')
  })

  it('uses SVG 1.1 compatible transparency for cross-sheet reference fills', () => {
    const device: Device = {
      id: 'ref-transparent',
      tag: '',
      symbolId: 'cross_sheet_reference',
      name: 'A411',
      category: '标注',
      width: 150,
      height: 54,
      x: 80,
      y: 520,
      ports: [],
      meta: {
        targetSheetId: 'S2',
        signal: 'A411',
        color: '#0284c7',
      },
    }
    const node = json(deviceToX6Node(device))
    const body = groupAttrs(node, 'body')

    expect(body.fill).toBe('#0284c7')
    expect(body.fillOpacity).toBe(0.08)
  })

  it('renders a power bus with its conductors and ports', () => {
    const bus: PowerBus = {
      id: 'bus1',
      tag: 'B1',
      name: 'Main bus',
      conductors: ['L1', 'L2', 'N', 'PE'],
      signalType: 'ac_power',
      x: 20,
      y: 30,
      width: 320,
      height: 24,
      color: '#b45309',
      ports: [
        { id: 'L1', label: 'L1', side: 'bottom', offset: 0.2, electricalType: 'ac_phase' },
        { id: 'N', label: 'N', side: 'bottom', offset: 0.8, electricalType: 'ac_neutral' },
      ],
    }
    const node = json(powerBusToX6Node(bus))

    expect(node.id).toBe('bus1')
    expect(node.shape).toBe('rect')
    expect(node.data).toMatchObject({ kind: 'power-bus', tag: 'B1' })
    expect(String(groupAttrs(node, 'label').text)).toContain('L1 / L2 / N / PE')
    expect((json(node.ports).items as unknown[]).length).toBe(2)
  })
})

describe('deviceToX6Node injected symbol resolution and SVG cache', () => {
  function customSymbol(
    svgBody: string,
    overrides: Partial<SymbolDefinition> = {},
  ): SymbolDefinition {
    return {
      id: 'custom_block',
      name: 'Custom Block',
      defaultTagPrefix: 'U',
      category: '自定义符号',
      domain: 'hybrid',
      standard: 'CUSTOM',
      width: 120,
      height: 80,
      accent: '#2563eb',
      svgBody,
      ports: [
        { id: 'A', label: 'A', side: 'left', offset: 0.5, electricalType: 'generic' },
        { id: 'B', label: 'B', side: 'right', offset: 0.5, electricalType: 'generic' },
      ],
      ...overrides,
    }
  }

  function customDevice(): Device {
    return {
      id: 'u1',
      tag: 'U1',
      symbolId: 'custom_block',
      name: 'Custom',
      category: '自定义符号',
      width: 120,
      height: 80,
      x: 0,
      y: 0,
      ports: [],
    }
  }

  it('uses the injected resolveSymbol and caches data URLs by size + svgBody', () => {
    clearDeviceSvgDataUrlCache()
    const builder = vi.mocked(buildDeviceSvgDataUrl)
    builder.mockClear()
    const first = customSymbol('<rect width="10" height="10" />')
    const resolve = vi.fn(() => first)

    const nodeA = json(deviceToX6Node(customDevice(), { resolveSymbol: resolve }))
    const nodeB = json(deviceToX6Node(customDevice(), { resolveSymbol: resolve }))
    expect(resolve).toHaveBeenCalledWith('custom_block')
    expect(builder).toHaveBeenCalledTimes(1)
    expect(nodeA.imageUrl).toBe(nodeB.imageUrl)
    expect(decodeURIComponent(String(nodeA.imageUrl))).toContain('<rect width="10" height="10" />')
  })

  it('rebuilds the data URL when the same symbol id changes svgBody', () => {
    clearDeviceSvgDataUrlCache()
    const builder = vi.mocked(buildDeviceSvgDataUrl)
    builder.mockClear()
    const original = customSymbol('<circle cx="5" cy="5" r="4" />')
    const edited = customSymbol('<circle cx="5" cy="5" r="4" fill="#ff0000" />')
    const resolve = vi.fn((id: string) => (id === 'custom_block' ? original : undefined))

    const before = json(deviceToX6Node(customDevice(), { resolveSymbol: resolve }))
    expect(builder).toHaveBeenCalledTimes(1)
    resolve.mockImplementation(() => edited)
    const after = json(deviceToX6Node(customDevice(), { resolveSymbol: resolve }))

    expect(builder).toHaveBeenCalledTimes(2)
    expect(before.imageUrl).not.toBe(after.imageUrl)
    expect(decodeURIComponent(String(before.imageUrl))).not.toContain('fill="#ff0000"')
    expect(decodeURIComponent(String(after.imageUrl))).toContain('fill="#ff0000"')
  })

  it('top-level buildDeviceSvgDataUrl cache limit keeps recently used symbols correct', () => {
    clearDeviceSvgDataUrlCache()
    for (let i = 0; i < 300; i += 1) {
      const sym = customSymbol(`<rect data-i="${i}" width="1" height="1" />`, {
        id: `custom_${i}`,
      })
      const device: Device = { ...customDevice(), symbolId: `custom_${i}` }
      const node = json(deviceToX6Node(device, { resolveSymbol: () => sym }))
      expect(decodeURIComponent(String(node.imageUrl))).toContain(`data-i="${i}"`)
    }
  })
})

describe('wireToX6Edge', () => {
  it('builds a manhattan edge with excludeNodes and labels', () => {
    const wire = simpleWire({
      label: '101',
      labelVisible: true,
      shielded: true,
      labelPosition: { distance: 0.4, offset: 12, angle: -15, options: { keepGradient: true } },
      vertices: [
        { x: 10, y: 20 },
        { x: 30, y: 40 },
      ],
    })
    const edge = json(wireToX6Edge(wire, { excludeNodes: ['lock:d1'] }))

    expect(edge.id).toBe('w1')
    expect(edge.shape).toBe('edge')
    expect(edge.source).toEqual({ cell: 'd1', port: 'A1' })
    expect(edge.target).toEqual({ cell: 'd2', port: '13' })
    expect(edge.router).toMatchObject({ name: 'manhattan' })
    expect((json(json(edge.router).args) as { excludeNodes?: string[] }).excludeNodes).toEqual([
      'lock:d1',
    ])
    expect(edge.vertices).toEqual([
      { x: 10, y: 20 },
      { x: 30, y: 40 },
    ])
    expect(groupAttrs(edge, 'line').strokeDasharray).toBe('6 3')
    expect(groupAttrs(edge, 'line').stroke).toBe('#0f172a')
    const labels = edge.labels as unknown as JsonRecord[]
    expect(labels).toHaveLength(1)
    expect(labels[0].position).toEqual({
      distance: 0.4,
      offset: 12,
      angle: -15,
      options: { keepGradient: true },
    })
    expect(edge.data).toMatchObject({ kind: 'wire', label: '101', signalType: 'dc_control' })
  })

  it('defaults to black ink and draws no arrowheads on either end', () => {
    const line = groupAttrs(json(wireToX6Edge(simpleWire())), 'line')
    expect(line.stroke).toBe('#0f172a')
    expect(line.sourceMarker).toBeNull()
    expect(line.targetMarker).toBeNull()
    // X6 v3 leaves a previously rendered marker behind unless the SVG attribute
    // itself is nulled, so both kebab keys are emitted when arrows are off.
    expect(line['marker-start']).toBeNull()
    expect(line['marker-end']).toBeNull()
  })

  it('keeps the X6 edge group defaults so connection:true survives attrs replacement', () => {
    const edge = json(wireToX6Edge(simpleWire()))
    // The document sync replaces a changed cell's attrs wholesale. Without the
    // `lines` group (connection: true) X6 recomputes view.routePoints but never
    // writes the new `d`, leaving the drawn wire stale after e.g. ELK layout.
    expect(groupAttrs(edge, 'lines')).toMatchObject({ connection: true, strokeLinejoin: 'round' })
    expect(groupAttrs(edge, 'wrap')).toMatchObject({ strokeWidth: 10 })
    expect(groupAttrs(edge, 'line').stroke).toBe('#0f172a')
  })

  it('honours wire.color (hex or IEC abbreviation) and independent end arrows', () => {
    const hex = groupAttrs(
      json(wireToX6Edge(simpleWire({ color: '#2563eb', arrowEnd: true }))),
      'line',
    )
    expect(hex.stroke).toBe('#2563eb')
    expect(hex.sourceMarker).toBeNull()
    expect(hex.targetMarker).toEqual({ name: 'block', width: 5, height: 4, fill: '#2563eb' })
    expect(hex).not.toHaveProperty('marker-end')

    const iec = groupAttrs(
      json(wireToX6Edge(simpleWire({ color: 'RD', arrowStart: true }))),
      'line',
    )
    expect(iec.stroke).toBe('#dc2626')
    expect(iec.sourceMarker).toEqual({ name: 'block', width: 5, height: 4, fill: '#dc2626' })
    expect(iec.targetMarker).toBeNull()
    expect(iec).not.toHaveProperty('marker-start')

    const both = groupAttrs(
      json(wireToX6Edge(simpleWire({ arrowStart: true, arrowEnd: true }))),
      'line',
    )
    expect(both.sourceMarker).not.toBeNull()
    expect(both.targetMarker).not.toBeNull()
  })

  it('keeps RP2350 body obstacles for legacy orth wires from the CSSD project', () => {
    // Exact U1 geometry/ports and all 46 wire endpoints from
    // CSSD RP2350 控制系统接线图（v2.2）. Keep this fixture local so the
    // regression does not depend on a user's Obsidian vault being present.
    const u1: Device = {
      id: 'u1',
      tag: 'U1',
      symbolId: 'rp2350_board',
      name: 'RP2350-ETH-8DI-8RO 主控板',
      category: '机器人控制与驱动',
      x: 580,
      y: 160,
      width: 440,
      height: 700,
      ports: [
        { id: 'P24', label: '+24V', side: 'left', offset: 0.1, electricalType: 'power_pos' },
        { id: 'GND', label: '0V', side: 'left', offset: 0.157142857, electricalType: 'power_neg' },
        {
          id: 'DI1',
          label: 'DI1 / GP9',
          side: 'left',
          offset: 0.271428571,
          electricalType: 'signal_io',
        },
        {
          id: 'DI2',
          label: 'DI2 / GP10',
          side: 'left',
          offset: 0.342857143,
          electricalType: 'signal_io',
        },
        {
          id: 'DI3',
          label: 'DI3 / GP11',
          side: 'left',
          offset: 0.414285714,
          electricalType: 'signal_io',
        },
        {
          id: 'DI4',
          label: 'DI4 / GP12',
          side: 'left',
          offset: 0.485714286,
          electricalType: 'signal_io',
        },
        {
          id: 'DI5',
          label: 'DI5 / GP13',
          side: 'left',
          offset: 0.557142857,
          electricalType: 'signal_io',
        },
        {
          id: 'DI6',
          label: 'DI6 / GP14',
          side: 'left',
          offset: 0.628571429,
          electricalType: 'signal_io',
        },
        { id: 'DI7', label: 'DI7 / GP15', side: 'left', offset: 0.7, electricalType: 'signal_io' },
        {
          id: 'DI8',
          label: 'DI8 / GP16',
          side: 'left',
          offset: 0.771428571,
          electricalType: 'signal_io',
        },
        { id: 'RS_A', label: 'A+', side: 'right', offset: 0.257142857, electricalType: 'rs485' },
        { id: 'RS_B', label: 'B-', side: 'right', offset: 0.314285714, electricalType: 'rs485' },
        { id: 'RS_PE', label: 'PE', side: 'right', offset: 0.371428571, electricalType: 'ground' },
        {
          id: 'UART_TX',
          label: 'TX / GP4',
          side: 'right',
          offset: 0.485714286,
          electricalType: 'signal_io',
        },
        {
          id: 'UART_RX',
          label: 'RX / GP5',
          side: 'right',
          offset: 0.542857143,
          electricalType: 'signal_io',
        },
        { id: 'ETH', label: 'ETH', side: 'right', offset: 0.628571429, electricalType: 'generic' },
        {
          id: 'BZ',
          label: 'BZ / GP3',
          side: 'right',
          offset: 0.685714286,
          electricalType: 'signal_io',
        },
        {
          id: 'CH5',
          label: 'CH5 / GP21',
          side: 'bottom',
          offset: 0.227272727,
          electricalType: 'signal_io',
        },
        {
          id: 'CH6',
          label: 'CH6 / GP22',
          side: 'bottom',
          offset: 0.431818182,
          electricalType: 'signal_io',
        },
        {
          id: 'CH7',
          label: 'CH7 / GP23',
          side: 'bottom',
          offset: 0.636363636,
          electricalType: 'signal_io',
        },
        {
          id: 'CH8',
          label: 'CH8 / GP24',
          side: 'bottom',
          offset: 0.840909091,
          electricalType: 'signal_io',
        },
      ],
    }
    const endpoints = [
      ['w_ps_p24', 'ps1', 'V+', 'u1', 'P24'],
      ['w_ps_gnd', 'ps1', 'V-', 'u1', 'GND'],
      ['w_s1_p24', 'ps1', 'V+', 's1', 'P24'],
      ['w_s1_gnd', 'ps1', 'V-', 's1', 'GND'],
      ['w_s1_out', 's1', 'OUT', 'u1', 'DI1'],
      ['w_s2_p24', 'ps1', 'V+', 's2', 'P24'],
      ['w_s2_gnd', 'ps1', 'V-', 's2', 'GND'],
      ['w_s2_out', 's2', 'OUT', 'u1', 'DI2'],
      ['w_s3_p24', 'ps1', 'V+', 's3', 'P24'],
      ['w_s3_gnd', 'ps1', 'V-', 's3', 'GND'],
      ['w_s3_out', 's3', 'OUT', 'u1', 'DI3'],
      ['w_sb4_di', 'u1', 'DI4', 'sb4', '1'],
      ['w_sb4_gnd', 'sb4', '2', 'u1', 'GND'],
      ['w_sb5_di', 'u1', 'DI5', 'sb5', '1'],
      ['w_sb5_gnd', 'sb5', '2', 'u1', 'GND'],
      ['w_sb6_di', 'u1', 'DI6', 'sb6', '1'],
      ['w_sb6_gnd', 'sb6', '2', 'u1', 'GND'],
      ['w_sb7_di', 'u1', 'DI7', 'sb7', '1'],
      ['w_sb7_gnd', 'sb7', '2', 'u1', 'GND'],
      ['w_fd1_a', 'u1', 'RS_A', 'fd1', 'A'],
      ['w_fd1_b', 'u1', 'RS_B', 'fd1', 'B'],
      ['w_fd1_pe', 'u1', 'RS_PE', 'fd1', 'PE'],
      ['w_ismk1_a', 'u1', 'RS_A', 'ismk1', 'A'],
      ['w_ismk1_b', 'u1', 'RS_B', 'ismk1', 'B'],
      ['w_ismk1_pe', 'u1', 'RS_PE', 'ismk1', 'PE'],
      ['w_r1_a', 'fd1', 'A', 'r1', '1'],
      ['w_r1_b', 'fd1', 'B', 'r1', '2'],
      ['w_eth', 'u1', 'ETH', 'eth1', 'RJ45'],
      ['w_bz', 'u1', 'BZ', 'ha1', '1'],
      ['w_bz_gnd', 'ha1', '2', 'u1', 'GND'],
      ['w_ch5_k5', 'u1', 'CH5', 'k5', 'A1'],
      ['w_k5_a2', 'k5', 'A2', 'u1', 'GND'],
      ['w_ch6_k6', 'u1', 'CH6', 'k6', 'A1'],
      ['w_k6_a2', 'k6', 'A2', 'u1', 'GND'],
      ['w_ch7_k7', 'u1', 'CH7', 'k7', 'A1'],
      ['w_k7_a2', 'k7', 'A2', 'u1', 'GND'],
      ['w_ch8_k8', 'u1', 'CH8', 'k8', 'A1'],
      ['w_k8_a2', 'k8', 'A2', 'u1', 'GND'],
      ['w_k5_com', 'u1', 'P24', 'k5', '11'],
      ['w_k6_com', 'u1', 'P24', 'k6', '11'],
      ['w_k7_com', 'u1', 'GND', 'k7', '11'],
      ['w_k8_com', 'u1', 'GND', 'k8', '11'],
      ['w_k5_motor', 'k5', '14', 'm1', 'M+'],
      ['w_k6_motor', 'k6', '14', 'm1', 'M-'],
      ['w_k7_motor', 'k7', '14', 'm1', 'M-'],
      ['w_k8_motor', 'k8', '14', 'm1', 'M+'],
    ] as const
    const doc = makeDoc({
      devices: [u1],
      wires: endpoints.map(([id, sourceDeviceId, sourcePortId, targetDeviceId, targetPortId]) =>
        simpleWire({
          id,
          source: { deviceId: sourceDeviceId, portId: sourcePortId },
          target: { deviceId: targetDeviceId, portId: targetPortId },
          routeMode: 'orth',
        }),
      ),
    })
    expect(doc.wires).toHaveLength(46)
    const excludeNodes = getManhattanExcludeNodes(doc)
    // X6 treats every node outside excludeNodes as an obstacle: U1's body must
    // remain in the graph, while only its visual labels are excluded.
    expect(excludeNodes).not.toContain('u1')
    expect(excludeNodes).toEqual(expect.arrayContaining(['u1__label_name', 'u1__label_tag']))

    for (const wire of doc.wires) {
      const edge = json(wireToX6Edge(wire, { excludeNodes }))
      expect(edge.router).toMatchObject({ name: 'manhattan' })
      expect(json(json(edge.router).args).excludeNodes).toEqual(excludeNodes)
    }
  })

  it('uses obstacle-aware routing for legacy er mode and keeps manual orth semantics', () => {
    const legacy = json(wireToX6Edge(simpleWire({ routeMode: 'er' })))
    expect(legacy.router).toMatchObject({ name: 'manhattan' })
    const legacyOrth = json(wireToX6Edge(simpleWire({ routeMode: 'orth' })))
    expect(legacyOrth.router).toMatchObject({ name: 'manhattan' })

    const manual = json(
      wireToX6Edge(
        simpleWire({
          manualRoute: true,
          vertices: [{ x: 5, y: 5 }],
          routeMode: 'manhattan',
        }),
      ),
    )
    expect(manual.router).toMatchObject({ name: 'orth' })
    expect(manual.data).toMatchObject({ manualRoute: true })

    const autoElk = json(
      wireToX6Edge(
        simpleWire({
          autoRouted: true,
          vertices: [{ x: 10, y: 10 }],
          routeMode: 'manhattan',
        }),
      ),
    )
    expect(autoElk.router).toEqual({ name: 'normal' })
    expect(autoElk.data).toMatchObject({ manualRoute: false, autoRouted: true })
  })

  it('defaults to manhattan when no route mode is set and has no labels', () => {
    const edge = json(wireToX6Edge(simpleWire({ label: '', routeMode: undefined })))
    expect(edge.router).toMatchObject({ name: 'manhattan' })
    expect(edge.labels).toEqual([])
  })

  it('emits no X6 label for hidden wire labels (default) and one for visible labels', () => {
    const hidden = json(wireToX6Edge(simpleWire({ label: '101', labelVisible: false })))
    const visible = json(wireToX6Edge(simpleWire({ label: '101', labelVisible: true })))
    const legacy = json(wireToX6Edge(simpleWire({ label: '101' })))

    // Hidden labels cost an X6 label view + getBBox() on every render, so they
    // are not emitted at all; the IR keeps the wire number.
    expect(hidden.labels).toEqual([])
    expect(legacy.labels).toEqual([])
    expect(hidden.data).toMatchObject({ label: '101' })
    expect(visible.labels).toHaveLength(1)
    expect(visible.labels).toEqual([
      expect.objectContaining({
        attrs: expect.objectContaining({
          label: expect.objectContaining({ text: '101', visibility: 'visible' }),
          body: expect.objectContaining({ visibility: 'visible' }),
        }),
      }),
    ])
  })

  it('uses elecanvs-fast-orth with excludeNodes when forceOrth is requested', () => {
    const edge = json(wireToX6Edge(simpleWire(), { excludeNodes: ['lock:d1'], forceOrth: true }))
    const router = json(edge.router)
    expect(router.name).toBe('elecanvs-fast-orth')
    expect(router.args).toEqual({ padding: 2, step: 16, excludeNodes: ['lock:d1'] })
    expect(edge.connector).toMatchObject({ name: 'jumpover' })
  })

  it('restricts manhattan start/end directions to the outward port normals', () => {
    const edge = json(
      wireToX6Edge(simpleWire(), { sourceDirection: 'left', targetDirection: 'right' }),
    )
    const router = json(edge.router)
    expect(router.name).toBe('manhattan')
    expect(json(router.args)).toMatchObject({
      startDirections: ['left'],
      endDirections: ['right'],
    })
    // without direction hints the manhattan router keeps X6 defaults
    expect(json(json(json(wireToX6Edge(simpleWire())).router).args)).not.toHaveProperty(
      'startDirections',
    )
    expect(
      json(
        json(
          json(
            wireToX6Edge(simpleWire(), {
              sourceDirection: 'left',
              targetDirection: 'right',
              forceOrth: true,
            }),
          ).router,
        ).args,
      ),
    ).toMatchObject({ startDirections: ['left'], endDirections: ['right'] })
  })

  it('maps port sides to world-space outward directions under device rotation', () => {
    expect(getPortRoutingDirection('left', 0)).toBe('left')
    expect(getPortRoutingDirection('left', 90)).toBe('top')
    expect(getPortRoutingDirection('left', 180)).toBe('right')
    expect(getPortRoutingDirection('left', 270)).toBe('bottom')
    expect(getPortRoutingDirection('left', -90)).toBe('bottom')
    expect(getPortRoutingDirection('top', 90)).toBe('right')
    expect(getPortRoutingDirection('bottom', 180)).toBe('top')
    // non-90° rotations snap to the nearest quarter turn
    expect(getPortRoutingDirection('right', 44)).toBe('right')
    expect(getPortRoutingDirection('right', 46)).toBe('bottom')
  })

  it('uses the normal connector when simpleConnector is requested', () => {
    const edge = json(wireToX6Edge(simpleWire(), { forceOrth: true, simpleConnector: true }))
    expect(edge.connector).toEqual({ name: 'normal' })
    expect(edge.router).toMatchObject({ name: 'elecanvs-fast-orth' })
  })

  it('omits the label pill refWidth/refHeight in overview LOD', () => {
    const full = json(wireToX6Edge(simpleWire({ label: '101', labelVisible: true })))
    const overview = json(
      wireToX6Edge(simpleWire({ label: '101', labelVisible: true }), { overview: true }),
    )

    const fullBody = json(json((full.labels as JsonRecord[])[0].attrs).body)
    expect(fullBody.refWidth).toBe(6)
    expect(fullBody.refHeight).toBe(2)

    const overviewLabel = (overview.labels as JsonRecord[])[0]
    const overviewAttrs = json(overviewLabel.attrs)
    expect(json(overviewAttrs.label).text).toBe('101')
    const overviewBody = json(overviewAttrs.body)
    expect(overviewBody.fill).toBe('#ffffff')
    expect(overviewBody).not.toHaveProperty('refWidth')
    expect(overviewBody).not.toHaveProperty('refHeight')
    // Router/geometry/data stay identical to the full render.
    expect(overview.router).toEqual(full.router)
    expect(overview.source).toEqual(full.source)
    expect(overview.target).toEqual(full.target)
    expect(overview.data).toEqual(full.data)
  })
})

describe('large diagram LOD thresholds', () => {
  it('switches forceOrth at 201 wires, overview at 301 wires and simpleConnector at 401 wires', () => {
    expect(getLargeDiagramEdgeOptions(100)).toEqual({
      forceOrth: false,
      simpleConnector: false,
      overview: false,
    })
    expect(getLargeDiagramEdgeOptions(200)).toEqual({
      forceOrth: false,
      simpleConnector: false,
      overview: false,
    })
    expect(getLargeDiagramEdgeOptions(201)).toEqual({
      forceOrth: true,
      simpleConnector: false,
      overview: false,
    })
    expect(getLargeDiagramEdgeOptions(300)).toEqual({
      forceOrth: true,
      simpleConnector: false,
      overview: false,
    })
    expect(getLargeDiagramEdgeOptions(301)).toEqual({
      forceOrth: true,
      simpleConnector: false,
      overview: true,
    })
    expect(getLargeDiagramEdgeOptions(400)).toEqual({
      forceOrth: true,
      simpleConnector: false,
      overview: true,
    })
    expect(getLargeDiagramEdgeOptions(401)).toEqual({
      forceOrth: true,
      simpleConnector: true,
      overview: true,
    })
  })

  it('shouldUseOverviewLod honors explicit lod overrides and auto thresholds', () => {
    const small = { devices: new Array(120).fill({}), wires: new Array(300).fill({}) }
    expect(shouldUseOverviewLod(small)).toBe(false)
    expect(shouldUseOverviewLod(small, 'full')).toBe(false)
    expect(shouldUseOverviewLod(small, 'overview')).toBe(true)

    const manyDevices = { devices: new Array(121).fill({}), wires: [] }
    expect(shouldUseOverviewLod(manyDevices)).toBe(true)
    expect(shouldUseOverviewLod(manyDevices, 'full')).toBe(false)

    const manyWires = { devices: [], wires: new Array(301).fill({}) }
    expect(shouldUseOverviewLod(manyWires)).toBe(true)
    expect(shouldUseOverviewLod(manyWires, 'full')).toBe(false)
  })

  it('hashStringList is deterministic, order-sensitive and content-sensitive', () => {
    expect(hashStringList(['a', 'b'])).toBe(hashStringList(['a', 'b']))
    expect(hashStringList(['a', 'b'])).not.toBe(hashStringList(['b', 'a']))
    expect(hashStringList(['ab', 'c'])).not.toBe(hashStringList(['a', 'bc']))
    expect(hashStringList([])).toMatch(/^[0-9a-f]{8}-0$/)
    expect(hashStringList(['x', 'y'])).toMatch(/^[0-9a-f]{8}-2$/)
  })
})

interface FakeCellLike {
  id: string
  shape: string
  isNode(): boolean
  isEdge(): boolean
  setSize(width: number, height: number): void
  setPosition(x: number, y: number): void
  setProp(key: string, value: unknown): void
  setLabels(labels: unknown): void
  setPropByPath(path: string, value: unknown): void
}

class FakeCell implements FakeCellLike {
  id: string
  shape: string
  sizeUpdates = 0
  positionUpdates = 0
  propUpdates = 0
  labelUpdates = 0
  propPaths: string[] = []
  readonly props: Record<string, unknown> = {}

  constructor(id: string, shape: string) {
    this.id = id
    this.shape = shape
  }

  isNode(): boolean {
    return this.shape !== 'edge'
  }

  isEdge(): boolean {
    return this.shape === 'edge'
  }

  setSize(width: number, height: number): void {
    this.sizeUpdates += 1
    this.props.width = width
    this.props.height = height
  }

  setPosition(x: number, y: number): void {
    this.positionUpdates += 1
    this.props.x = x
    this.props.y = y
  }

  setProp(key: string, value: unknown): void {
    this.propUpdates += 1
    this.props[key] = value
  }

  setLabels(labels: unknown): void {
    this.labelUpdates += 1
    this.props.labels = labels
  }

  setPropByPath(path: string, value: unknown): void {
    this.propPaths.push(path)
    this.props[path] = value
  }

  getLabels(): unknown[] {
    return Array.isArray(this.props.labels) ? this.props.labels : []
  }
}

class FakeGraph {
  readonly cells = new Map<string, FakeCell>()
  readonly log = {
    added: [] as string[],
    removed: [] as string[],
    clearJobs: 0,
    flushJobs: 0,
    cleanSelection: 0,
    startBatch: 0,
    stopBatch: 0,
    addCells: 0,
    batchNames: [] as string[],
  }
  readonly renderer = {
    schedule: {
      queue: {
        clearJobs: () => {
          this.log.clearJobs += 1
        },
        flushJobsSync: () => {
          this.log.flushJobs += 1
        },
      },
    },
  }

  resetLog(): void {
    this.log.added = []
    this.log.removed = []
    this.log.clearJobs = 0
    this.log.flushJobs = 0
    this.log.cleanSelection = 0
    this.log.startBatch = 0
    this.log.stopBatch = 0
    this.log.addCells = 0
    this.log.batchNames = []
  }

  getCells(): FakeCell[] {
    return [...this.cells.values()]
  }

  getNodes(): FakeCell[] {
    return this.getCells().filter((cell) => cell.isNode())
  }

  getEdges(): FakeCell[] {
    return this.getCells().filter((cell) => cell.isEdge())
  }

  getCellById(id: string): FakeCell | null {
    return this.cells.get(id) ?? null
  }

  removeCells(cells: FakeCell[]): void {
    for (const cell of cells) this.removeCell(cell)
  }

  removeCell(cell: FakeCell): void {
    this.cells.delete(cell.id)
    this.log.removed.push(cell.id)
  }

  addCell(cell: { id: string; shape: string; [key: string]: unknown }): void {
    const fake = new FakeCell(cell.id, cell.shape)
    Object.assign(fake.props, cell)
    this.cells.set(fake.id, fake)
    this.log.added.push(fake.id)
  }

  addCells(cells: Array<{ id: string; shape: string }>): void {
    this.log.addCells += 1
    for (const cell of cells) this.addCell(cell)
  }

  startBatch(name?: string): void {
    this.log.startBatch += 1
    if (name) this.log.batchNames.push(name)
  }

  stopBatch(name?: string): void {
    this.log.stopBatch += 1
    if (name) this.log.batchNames.push(name)
  }

  cleanSelection(): void {
    this.log.cleanSelection += 1
  }
}

function fakeGraph(): { graph: Graph; fake: FakeGraph } {
  const fake = new FakeGraph()
  return { graph: fake as unknown as Graph, fake }
}

/** Graph mock implementing only the minimal non-batch API surface. */
function fakeGraphWithoutBatch(): { graph: Graph; fake: FakeGraph } {
  const fake = new FakeGraph()
  const graph = {
    renderer: fake.renderer,
    getCells: () => fake.getCells(),
    getNodes: () => fake.getNodes(),
    getEdges: () => fake.getEdges(),
    getCellById: (id: string) => fake.getCellById(id),
    removeCells: (cells: FakeCell[]) => fake.removeCells(cells),
    removeCell: (cell: FakeCell) => fake.removeCell(cell),
    addCell: (cell: { id: string; shape: string }) => fake.addCell(cell),
    cleanSelection: () => fake.cleanSelection(),
  } as unknown as Graph
  return { graph, fake }
}

function incrementalDoc(): ElecanvsDocument {
  const d1 = coilDevice('d1', { tag: 'K1', x: 0, y: 0 })
  const d2 = symbolDevice('contact_no', {
    id: 'd2',
    tag: 'K2',
    x: 200,
    y: 0,
  })
  return makeDoc({
    devices: [d1, d2],
    wires: [
      {
        id: 'w1',
        label: '101',
        labelVisible: true,
        source: { deviceId: 'd1', portId: 'A1' },
        target: { deviceId: 'd2', portId: '13' },
        signalType: 'dc_control',
      },
    ],
  })
}

describe('renderDocumentToGraph incremental updates', () => {
  it('drops and restores edge labels in place without duplicate views', () => {
    const { graph, fake } = fakeGraph()
    const doc = incrementalDoc()
    renderDocumentToGraph(graph, doc)
    const edge = fake.cells.get('w1')!
    expect(edge.getLabels()).toHaveLength(1)

    fake.resetLog()
    renderDocumentToGraph(graph, {
      ...doc,
      wires: [{ ...doc.wires[0], labelVisible: false }],
    })

    expect(fake.log.removed).toEqual([])
    expect(fake.log.added).toEqual([])
    expect(edge.labelUpdates).toBe(1)
    expect(edge.getLabels()).toHaveLength(0)

    renderDocumentToGraph(graph, doc)
    expect(edge.labelUpdates).toBe(2)
    expect(edge.getLabels()).toHaveLength(1)
  })

  it('renders the initial document once and treats an unchanged render as a no-op', () => {
    const { graph, fake } = fakeGraph()
    const doc = incrementalDoc()

    renderDocumentToGraph(graph, doc)
    expect(fake.log.added).toEqual(
      expect.arrayContaining([
        'd1',
        'd2',
        getDeviceLabelId('d1', 'tag'),
        getDeviceLabelId('d1', 'name'),
        'w1',
      ]),
    )
    expect(fake.log.removed).toEqual([])
    expect(fake.log.startBatch).toBe(1)
    expect(fake.log.stopBatch).toBe(1)
    expect(fake.log.addCells).toBe(1)
    expect(fake.log.batchNames).toEqual(['elecanvs-render', 'elecanvs-render'])
    const countAfterFirst = fake.cells.size

    fake.resetLog()
    renderDocumentToGraph(graph, doc)

    expect(fake.cells.size).toBe(countAfterFirst)
    expect(fake.log.added).toEqual([])
    expect(fake.log.removed).toEqual([])
    expect(fake.log.clearJobs).toBe(0)
    expect(fake.log.cleanSelection).toBe(0)
    expect(fake.log.startBatch).toBe(0)
    expect(fake.log.stopBatch).toBe(0)
    expect(fake.log.addCells).toBe(0)
    for (const cell of fake.cells.values()) {
      expect(cell.sizeUpdates).toBe(0)
      expect(cell.positionUpdates).toBe(0)
      expect(cell.propUpdates).toBe(0)
    }
  })

  it('updates one edited device in place without removing or re-adding cells', () => {
    const { graph, fake } = fakeGraph()
    const doc = incrementalDoc()
    renderDocumentToGraph(graph, doc)
    fake.resetLog()

    const edited = {
      ...doc,
      devices: doc.devices.map((device) =>
        device.id === 'd1' ? { ...device, tag: 'K1-EDITED', x: 45 } : device,
      ),
    }
    renderDocumentToGraph(graph, edited)

    expect(fake.log.added).toEqual([])
    expect(fake.log.removed).toEqual([])
    const editedCell = fake.cells.get('d1')
    const untouchedCell = fake.cells.get('d2')
    expect(editedCell?.propUpdates).toBeGreaterThan(0)
    expect(editedCell?.positionUpdates).toBeGreaterThan(0)
    expect(untouchedCell?.propUpdates).toBe(0)
    expect(untouchedCell?.positionUpdates).toBe(0)
    expect(fake.log.cleanSelection).toBe(1)
  })

  it('keeps the current selection when preserveSelection is requested', () => {
    const { graph, fake } = fakeGraph()
    const doc = incrementalDoc()
    renderDocumentToGraph(graph, doc)
    fake.resetLog()

    renderDocumentToGraph(
      graph,
      {
        ...doc,
        devices: doc.devices.map((device) =>
          device.id === 'd1' ? { ...device, x: device.x + 1 } : device,
        ),
      },
      { preserveSelection: true },
    )

    expect(fake.log.cleanSelection).toBe(0)
  })

  it('removes a deleted device, its labels/lock, and connected edges', () => {
    const { graph, fake } = fakeGraph()
    const doc = incrementalDoc()
    renderDocumentToGraph(graph, doc)
    fake.resetLog()

    const deleted = {
      ...doc,
      devices: doc.devices.filter((device) => device.id !== 'd2'),
      wires: [],
    }
    renderDocumentToGraph(graph, deleted)

    expect(fake.log.added).toEqual([])
    expect(fake.log.removed).toEqual(
      expect.arrayContaining([
        'd2',
        getDeviceLabelId('d2', 'tag'),
        getDeviceLabelId('d2', 'name'),
        'w1',
      ]),
    )
    expect(fake.cells.has('d2')).toBe(false)
    expect(fake.cells.has('w1')).toBe(false)
    expect(fake.cells.has('d1')).toBe(true)
  })

  it('adds only the newly added device cells', () => {
    const { graph, fake } = fakeGraph()
    const doc = incrementalDoc()
    renderDocumentToGraph(graph, doc)
    fake.resetLog()

    const added = symbolDevice('coil', { id: 'd3', tag: 'K3', x: 400, y: 0 })
    renderDocumentToGraph(graph, { ...doc, devices: [...doc.devices, added] })

    expect(fake.log.removed).toEqual([])
    expect(fake.log.added).toEqual(
      expect.arrayContaining(['d3', getDeviceLabelId('d3', 'tag'), getDeviceLabelId('d3', 'name')]),
    )
    expect(fake.log.added).not.toContain('d1')
    expect(fake.log.added).not.toContain('d2')
    expect(fake.log.added).not.toContain('w1')
    // Existing device cells are untouched; the pre-existing edge is refreshed
    // in place because manhattan excludeNodes gained the new device's cells.
    for (const id of ['d1', 'd2', getDeviceLabelId('d1', 'tag'), getDeviceLabelId('d2', 'tag')]) {
      const cell = fake.cells.get(id)
      expect(cell?.propUpdates).toBe(0)
      expect(cell?.positionUpdates).toBe(0)
    }
    expect(fake.cells.get('w1')?.propUpdates).toBeGreaterThan(0)
  })

  it('invalidates manhattan edges when excludeNodes changes while small no-ops stay unchanged', () => {
    const { graph, fake } = fakeGraph()
    const doc = incrementalDoc()
    renderDocumentToGraph(graph, doc)
    fake.resetLog()

    // Unchanged small render: nothing touched, edges included.
    renderDocumentToGraph(graph, doc)
    expect(fake.log.added).toEqual([])
    expect(fake.log.removed).toEqual([])
    expect(fake.log.startBatch).toBe(0)
    for (const cell of fake.cells.values()) {
      expect(cell.propUpdates).toBe(0)
      expect(cell.positionUpdates).toBe(0)
    }

    // Adding an unrelated device changes excludeNodes: manhattan edge refreshes,
    // untouched device does not.
    const extraDevice = coilDevice('d9', { tag: 'K9', x: 600, y: 0 })
    renderDocumentToGraph(graph, { ...doc, devices: [...doc.devices, extraDevice] })
    expect(fake.log.added).not.toContain('w1')
    expect(fake.log.removed).toEqual([])
    expect(fake.cells.get('w1')?.propUpdates ?? 0).toBeGreaterThan(0)
    expect(fake.cells.get('d1')?.propUpdates).toBe(0)

    // Adding a group also changes excludeNodes, so the edge signature must change again.
    const beforeGroup = fake.cells.get('w1')?.propUpdates ?? 0
    fake.resetLog()
    renderDocumentToGraph(graph, {
      ...doc,
      devices: [...doc.devices, extraDevice],
      groups: [{ id: 'g1', label: 'Group', x: 0, y: 0, width: 120, height: 80 }],
    })
    expect(fake.log.added).not.toContain('w1')
    expect(fake.cells.get('w1')?.propUpdates ?? 0).toBeGreaterThan(beforeGroup)
    expect(fake.cells.get('d1')?.propUpdates).toBe(0)
  })

  it('keeps locked devices free of lock nodes and lock-shaped routing obstacles', () => {
    const locked = coilDevice('d1', { tag: 'K1', meta: { locked: true } })
    const doc = {
      ...incrementalDoc(),
      devices: [locked, coilDevice('d2', { tag: 'K2', x: 0, y: 160 })],
      wires: [],
    }
    const { graph, fake } = fakeGraph()
    renderDocumentToGraph(graph, doc)

    expect(fake.cells.has('lock:d1')).toBe(false)
    expect(fake.cells.has('lock:d2')).toBe(false)
    for (const id of fake.cells.keys()) expect(id.startsWith('lock:')).toBe(false)

    const excluded = getManhattanExcludeNodes(doc)
    expect(excluded).not.toContain('lock:d1')
    expect(excluded).not.toContain('lock:d2')
    expect(excluded).toEqual(
      expect.arrayContaining([
        getDeviceLabelId('d1', 'tag'),
        getDeviceLabelId('d1', 'name'),
        getDeviceLabelId('d2', 'tag'),
        getDeviceLabelId('d2', 'name'),
      ]),
    )
  })

  it('falls back cleanly on graphs without batch or addCells APIs', () => {
    const { graph, fake } = fakeGraphWithoutBatch()
    const doc = incrementalDoc()

    renderDocumentToGraph(graph, doc)

    expect(fake.log.added).toEqual(
      expect.arrayContaining(['d1', 'd2', getDeviceLabelId('d1', 'tag'), 'w1']),
    )
    expect(fake.log.startBatch).toBe(0)
    expect(fake.log.stopBatch).toBe(0)
    expect(fake.log.addCells).toBe(0)
    expect(fake.cells.has('w1')).toBe(true)

    fake.resetLog()
    renderDocumentToGraph(graph, doc)
    expect(fake.log.added).toEqual([])
    expect(fake.log.removed).toEqual([])
    expect(fake.log.clearJobs).toBe(0)
  })
})

function syntheticLargeDoc(deviceCount = 615, wireCount = 1387): ElecanvsDocument {
  const devices: Device[] = []
  for (let i = 0; i < deviceCount; i += 1) {
    devices.push(
      coilDevice(`sd${i}`, {
        tag: `K${i}`,
        x: (i % 30) * 220,
        y: Math.floor(i / 30) * 160,
      }),
    )
  }
  const wires: Wire[] = []
  for (let i = 0; i < wireCount; i += 1) {
    wires.push({
      id: `sw${i}`,
      label: `${i}`,
      source: { deviceId: `sd${i % deviceCount}`, portId: 'A1' },
      target: { deviceId: `sd${(i * 7 + 1) % deviceCount}`, portId: 'A2' },
      signalType: 'dc_control',
    })
  }
  return makeDoc({ id: 'doc-large', title: 'Synthetic large', devices, wires })
}

describe('renderDocumentToGraph large diagram LOD', () => {
  it('renders a synthetic 2002-item document (615 devices / 1387 wires) cleanly and fast', () => {
    const { graph, fake } = fakeGraph()
    const doc = syntheticLargeDoc()
    expect(doc.devices.length).toBe(615)
    expect(doc.wires.length).toBe(1387)
    expect(doc.devices.length + doc.wires.length).toBe(2002)

    const firstStart = performance.now()
    renderDocumentToGraph(graph, doc)
    const firstMs = performance.now() - firstStart
    const cellCount = fake.cells.size

    expect(cellCount).toBeGreaterThan(2002)
    expect(fake.log.added.length).toBe(cellCount)
    expect(fake.log.removed).toEqual([])
    expect(fake.log.startBatch).toBe(1)
    expect(fake.log.stopBatch).toBe(1)
    expect(fake.log.addCells).toBe(1)
    const largeWire = fake.cells.get('sw0')!
    const largeRouter = json(largeWire.props.router)
    expect(largeRouter.name).toBe('elecanvs-fast-orth')
    expect(json(largeRouter.args).excludeNodes).toContain(getDeviceLabelId('sd0', 'tag'))

    fake.resetLog()
    const secondStart = performance.now()
    renderDocumentToGraph(graph, doc)
    const secondMs = performance.now() - secondStart

    expect(fake.cells.size).toBe(cellCount)
    expect(fake.log.added).toEqual([])
    expect(fake.log.removed).toEqual([])
    expect(fake.log.clearJobs).toBe(0)
    expect(fake.log.startBatch).toBe(0)
    for (const cell of fake.cells.values()) {
      expect(cell.propUpdates).toBe(0)
      expect(cell.positionUpdates).toBe(0)
    }
    console.info(
      `[perf] synthetic 2002-item render: first=${firstMs.toFixed(1)}ms noop=${secondMs.toFixed(1)}ms cells=${cellCount}`,
    )
    expect(firstMs).toBeLessThan(5000)
  })
})

function manyCoilDoc(deviceCount: number, wireCount: number): ElecanvsDocument {
  const devices = Array.from({ length: deviceCount }, (_, i) =>
    coilDevice(`od${i}`, { tag: `K${i}`, x: i * 20, y: 0 }),
  )
  const wires = Array.from({ length: wireCount }, (_, i) => ({
    id: `ow${i}`,
    label: `${i}`,
    labelVisible: true,
    source: { deviceId: `od${i % deviceCount}`, portId: 'A1' },
    target: { deviceId: `od${(i + 1) % deviceCount}`, portId: 'A2' },
    signalType: 'dc_control' as const,
  }))
  return makeDoc({ id: 'doc-overview', title: 'Overview', devices, wires })
}

describe('overview LOD', () => {
  it('strips port label markup while keeping exact port anchor coordinates', () => {
    const device = symbolDevice('coil', { id: 'k1', tag: 'KM1', x: 12, y: 34 })
    const full = json(deviceToX6Node(device))
    const overview = json(deviceToX6Node(device, { lod: 'overview' }))

    const fullPorts = json(full.ports)
    const overviewPorts = json(overview.ports)
    const fullItems = fullPorts.items as JsonRecord[]
    const overviewItems = overviewPorts.items as JsonRecord[]
    expect(overviewItems).toHaveLength(fullItems.length)
    for (const [index, item] of overviewItems.entries()) {
      expect(item).toEqual({
        id: fullItems[index].id,
        group: fullItems[index].group,
        args: fullItems[index].args,
      })
      expect(Object.keys(item).sort()).toEqual(['args', 'group', 'id'])
    }
    // No labelBg rect/text anywhere in overview port markup; the only label
    // reference is the no-op layout name that skips X6's defaultsDeep presets.
    expect(JSON.stringify(overviewPorts)).not.toContain('labelBg')
    expect(JSON.stringify(overviewPorts)).not.toContain('text')
    expect(JSON.stringify(fullPorts)).toContain('labelBg')

    const overviewGroups = json(overviewPorts.groups)
    for (const side of ['top', 'bottom', 'left', 'right']) {
      const group = json(overviewGroups[side])
      expect(group).toEqual({
        position: { name: 'absolute' },
        label: { position: { name: 'elecanvs-overview' } },
        attrs: {
          circle: { r: 2, magnet: true, stroke: '#64748b', strokeWidth: 0.8, fill: '#fff' },
        },
      })
    }
  })

  it('auto-switches large diagrams to overview LOD and keeps exact cell counts', () => {
    const { graph, fake } = fakeGraph()
    const doc = manyCoilDoc(121, 2)
    renderDocumentToGraph(graph, doc)

    expect(fake.cells.size).toBe(doc.devices.length * 3 + doc.wires.length)
    expect(fake.log.added.length).toBe(doc.devices.length * 3 + doc.wires.length)
    const deviceCell = fake.cells.get('od0')!
    const portItems = json(deviceCell.props.ports).items as JsonRecord[]
    expect(portItems.length).toBeGreaterThan(0)
    for (const item of portItems) {
      expect(item).not.toHaveProperty('attrs')
      expect(item).not.toHaveProperty('label')
    }
    expect(JSON.stringify(deviceCell.props.ports)).not.toContain('labelBg')
    const wireLabels = fake.cells.get('ow0')!.props.labels as JsonRecord[]
    expect(wireLabels).toHaveLength(1)
    const body = json(json(wireLabels[0].attrs).body)
    expect(body).not.toHaveProperty('refWidth')
    expect(body).not.toHaveProperty('refHeight')
  })

  it('auto-switches on wire count alone even for a small device count', () => {
    const { graph, fake } = fakeGraph()
    const doc = manyCoilDoc(2, 301)
    renderDocumentToGraph(graph, doc)

    expect(fake.cells.size).toBe(2 * 3 + 301)
    const portItems = json(fake.cells.get('od0')!.props.ports).items as JsonRecord[]
    expect(portItems.every((item) => !('attrs' in item))).toBe(true)
    const wireLabels = fake.cells.get('ow0')!.props.labels as JsonRecord[]
    expect(json(json(wireLabels[0].attrs).body)).not.toHaveProperty('refWidth')
  })

  it('explicit lod full overrides auto overview', () => {
    const { graph, fake } = fakeGraph()
    const doc = manyCoilDoc(121, 2)
    renderDocumentToGraph(graph, doc, { lod: 'full' })

    expect(fake.cells.size).toBe(doc.devices.length * 3 + doc.wires.length)
    const portItems = json(fake.cells.get('od0')!.props.ports).items as JsonRecord[]
    expect(portItems.length).toBeGreaterThan(0)
    expect(portItems.every((item) => json(json(item.attrs)).labelBg !== undefined)).toBe(true)
    expect(JSON.stringify(fake.cells.get('od0')!.props.ports)).toContain('labelBg')
    const wireLabels = fake.cells.get('ow0')!.props.labels as JsonRecord[]
    expect(json(json(wireLabels[0].attrs).body).refWidth).toBe(6)
  })

  it('keeps small diagrams pixel-identical to the full render', () => {
    const { graph, fake } = fakeGraph()
    const doc = incrementalDoc()
    renderDocumentToGraph(graph, doc)

    const deviceCell = fake.cells.get('d1')!
    expect(deviceCell.props.ports).toEqual(json(deviceToX6Node(doc.devices[0])).ports)
    expect(deviceCell.props.ports).toEqual(
      json(deviceToX6Node(doc.devices[0], { lod: 'full' })).ports,
    )
    expect(JSON.stringify(deviceCell.props.ports)).toContain('labelBg')

    const wireLabels = fake.cells.get('w1')!.props.labels as JsonRecord[]
    expect(wireLabels).toHaveLength(1)
    const body = json(json(wireLabels[0].attrs).body)
    expect(body.refWidth).toBe(6)
    expect(body.refHeight).toBe(2)
  })
})

describe('renderDocumentToGraph port routing directions', () => {
  it('passes outward port directions to the manhattan router and follows rotation', () => {
    const { graph, fake } = fakeGraph()
    const doc = incrementalDoc()
    renderDocumentToGraph(graph, doc)
    const router = json(fake.cells.get('w1')!.props.router)
    expect(router.name).toBe('manhattan')
    expect(json(router.args)).toMatchObject({
      startDirections: ['top'],
      endDirections: ['top'],
    })

    const rotated = {
      ...doc,
      devices: doc.devices.map((device) => ({ ...device, rotation: 180 })),
    }
    const { graph: rotatedGraph, fake: rotatedFake } = fakeGraph()
    renderDocumentToGraph(rotatedGraph, rotated)
    const rotatedRouter = json(rotatedFake.cells.get('w1')!.props.router)
    expect(json(rotatedRouter.args)).toMatchObject({
      startDirections: ['bottom'],
      endDirections: ['bottom'],
    })
  })
})

describe('relay strip X6 node', () => {
  it('renders as an image node with NO / COM / NC ports per unit, COM in the middle', () => {
    const created = createRelayStrip(makeDoc(), { tag: 'KA1', unitCount: 2 })
    const node = json(deviceToX6Node(created.relayDevice))
    expect(node.shape).toBe('image')
    // 默认节距 72px，高度按 132×(72/96)=99 等比缩放；宽度另含 14px 左侧控制端口留白。
    expect(node.width).toBe(144 + RELAY_STRIP_CONTROL_GUTTER)
    expect(node.height).toBe(99)
    expect(String(node.imageUrl)).toMatch(/^data:image\/svg\+xml/)
    const svg = decodeURIComponent(String(node.imageUrl))
    expect(svg).toContain('class="relay-strip"')
    expect(svg).toContain('data-unit-tag="K1"')
    expect(svg).toContain('data-unit-tag="K2"')
    const ports = json(node.ports)
    const groups = json(ports.groups)
    expect(groups).toHaveProperty('bottom')
    const items = ports.items as JsonRecord[]
    expect(items).toHaveLength(9)
    expect(items.map((item) => json(json(json(item.attrs).text).text ?? json(item).label))).toEqual(
      ['NO', 'COM', 'NC', 'NO', 'COM', 'NC', 'IN1', 'IN2', 'GND'],
    )
    expect(items.slice(0, 6).every((item) => item.group === 'bottom')).toBe(true)
    expect(items.slice(6).every((item) => item.group === 'left')).toBe(true)
    // One coil drive node per channel plus the shared GND share the left edge.
    // X6 port coordinates are rounded to whole pixels (49.5 → 50).
    expect(items[6].args).toEqual({ x: 0, y: 50 })
    expect(items[7].args).toEqual({ x: 0, y: 89 })
    expect(items[8].args).toEqual({ x: 0, y: 10 })
  })

  it('puts ports on the right edge for the vertical layout', () => {
    const created = createRelayStrip(makeDoc(), {
      tag: 'KA2',
      unitCount: 2,
      orientation: 'vertical',
    })
    const node = json(deviceToX6Node(created.relayDevice))
    expect(node.width).toBe(99 + RELAY_STRIP_CONTROL_GUTTER)
    expect(node.height).toBe(144)
    const ports = json(node.ports)
    expect(json(ports.groups)).toHaveProperty('right')
    const items = ports.items as JsonRecord[]
    expect(items).toHaveLength(9)
    expect(items.slice(0, 6).every((item) => item.group === 'right')).toBe(true)
    expect(items.slice(6).every((item) => item.group === 'left')).toBe(true)
    // Vertical: IN nodes sit on the left edge at each unit's coil centre (36px, 108px).
    expect(items[6].args).toEqual({ x: 0, y: 36 })
    expect(items[7].args).toEqual({ x: 0, y: 108 })
    expect(items[8].args).toEqual({ x: 0, y: 9 })
    // The image is the relay SVG, not a generic fallback.
    expect(decodeURIComponent(String(node.imageUrl))).toContain('data-orientation="vertical"')
  })
})

describe('single-terminal power flag X6 node', () => {
  it('renders a frameless compact image with one bottom port and no boxed labels', () => {
    const device = symbolDevice('power_flag_l1')
    const node = json(deviceToX6Node(device))
    expect(node.shape).toBe('image')
    expect(node.width).toBe(56)
    expect(node.height).toBe(46)
    const svg = decodeURIComponent(String(node.imageUrl))
    expect(svg).toContain('>L1</text>')
    expect(svg).not.toContain('<rect')

    const ports = json(node.ports)
    const items = ports.items as JsonRecord[]
    expect(items).toHaveLength(1)
    expect(items[0].group).toBe('bottom')
    expect(items[0].args).toEqual({ x: 28, y: 46 })
    expect(items[0]).not.toHaveProperty('label')
    expect(json(json(items[0].attrs).circle)).toEqual({ title: '1 (ac_phase)' })
    expect(JSON.stringify(ports)).not.toContain('labelBg')

    expect(shouldRenderDeviceLabels(device)).toBe(false)
    expect(getDeviceLabelNodes(device)).toEqual([])
  })

  it('updates the live image URL when meta.powerText changes', () => {
    const base = symbolDevice('power_flag_l')
    const first = json(deviceToX6Node({ ...base, meta: { powerText: 'L11' } }))
    const second = json(deviceToX6Node({ ...base, meta: { powerText: 'N-2' } }))
    expect(decodeURIComponent(String(first.imageUrl))).toContain('>L11</text>')
    expect(decodeURIComponent(String(second.imageUrl))).toContain('>N-2</text>')
    expect(String(first.imageUrl)).not.toBe(String(second.imageUrl))
  })

  it('renders no extra tag/name cells in the graph and keeps overview LOD label-free', () => {
    const device = symbolDevice('power_flag_n', { id: 'pf1', tag: 'PW1' })
    const doc = makeDoc({ devices: [device] })
    const { graph, fake } = fakeGraph()
    renderDocumentToGraph(graph, doc)
    expect(fake.cells.has(getDeviceLabelId('pf1', 'tag'))).toBe(false)
    expect(fake.cells.has(getDeviceLabelId('pf1', 'name'))).toBe(false)
    expect(fake.cells.has('lock:pf1')).toBe(false)
    expect(fake.cells.size).toBe(1)

    const overview = json(deviceToX6Node(device, { lod: 'overview' }))
    const overviewItems = json(overview.ports).items as JsonRecord[]
    expect(overviewItems).toHaveLength(1)
    expect(overviewItems[0]).not.toHaveProperty('label')
  })
})

describe('device label offsets clear outside port labels', () => {
  it('pushes the name label below bottom port labels and the tag label above top port labels', () => {
    const relay = createRelayStrip(makeDoc(), { tag: 'KA9' }).relayDevice
    const nameOffset = getDeviceLabelOffset(relay, 'name')
    // Bottom port labels sit PORT_LABEL_GAP (15) + ~9px below the box; the 20px
    // name label centred at height/2 + 36 starts at height/2 + 26.
    expect(nameOffset.dy).toBe(relay.height / 2 + 36)
    expect(nameOffset.dy - 10).toBeGreaterThanOrEqual(relay.height / 2 + 15 + 9)
    expect(getDeviceLabelOffset(relay, 'tag').dy).toBe(-relay.height / 2 - 14)

    const topPortDevice = symbolDevice('breaker_qf')
    const tagOffset = getDeviceLabelOffset(topPortDevice, 'tag')
    expect(tagOffset.dy).toBe(-topPortDevice.height / 2 - 36)
    expect(tagOffset.dy + 10).toBeLessThanOrEqual(-topPortDevice.height / 2 - 15 - 9)
  })

  it('keeps compact defaults for devices without top/bottom ports and honours manual drag offsets', () => {
    const sideOnly: Device = symbolDevice('motor')
    expect(getDeviceLabelOffset(sideOnly, 'tag').dy).toBe(-sideOnly.height / 2 - 14)
    expect(getDeviceLabelOffset(sideOnly, 'name').dy).toBe(sideOnly.height / 2 + 16)

    const relay = createRelayStrip(makeDoc(), { tag: 'KA8' }).relayDevice
    const moved = { ...relay, meta: { ...relay.meta, nameLabelDy: 120 } }
    expect(getDeviceLabelOffset(moved, 'name').dy).toBe(120)
  })

  it('lets tag and name labels sit close to the device when pin names are hidden', () => {
    const relay = createRelayStrip(makeDoc(), { tag: 'KA7' }).relayDevice
    const hidden = { ...relay, meta: { ...relay.meta, portLabelsHidden: true } }
    expect(getDeviceLabelOffset(hidden, 'tag').dy).toBe(-hidden.height / 2 - 14)
    expect(getDeviceLabelOffset(hidden, 'name').dy).toBe(hidden.height / 2 + 16)
    // A manually dragged label keeps its offset even while pin names are hidden.
    const moved = { ...hidden, meta: { ...hidden.meta, nameLabelDy: 120 } }
    expect(getDeviceLabelOffset(moved, 'name').dy).toBe(120)
  })
})

describe('multi-line device labels', () => {
  it('grows explicit line breaks outward from the device and keeps X6 centering attrs', () => {
    const single = coilDevice('d1', { name: '主电机', x: 100, y: 80 })
    const multi = coilDevice('d1', { name: '主电机\n启动按钮', x: 100, y: 80 })
    const singleOffset = getDeviceLabelOffset(single, 'name')
    const multiOffset = getDeviceLabelOffset(multi, 'name')
    expect(getDeviceLabelSize(single, 'name')).toEqual({ width: 96, height: 20 })
    expect(getDeviceLabelSize(multi, 'name')).toEqual({ width: 96, height: 34 })
    expect(multiOffset.dy).toBe(singleOffset.dy + 7)
    const multiTag = coilDevice('d1', { tag: 'K1\nK2', x: 100, y: 80 })
    expect(getDeviceLabelOffset(multiTag, 'tag').dy).toBe(
      getDeviceLabelOffset(single, 'tag').dy - 7,
    )
    const rect = getDeviceLabelRect(multi, 'name')
    expect(rect.y).toBe(Math.round(single.y + single.height / 2 + multiOffset.dy - 17))
    // CRLF from Windows / pasted text is normalized before measuring and rendering.
    expect(getDeviceLabelSize({ ...multi, name: '主电机\r\n启动按钮' }, 'name')).toEqual({
      width: 96,
      height: 34,
    })

    const node = json(
      getDeviceLabelNodes(multi).find((n) => n.id === getDeviceLabelId('d1', 'name')),
    )
    const attrs = json(node.attrs)
    const label = json(attrs.label)
    const body = json(attrs.body)
    expect(node.height).toBe(34)
    expect(label.text).toBe('主电机\n启动按钮')
    expect(label.lineHeight).toBe(DEVICE_LABEL_LINE_HEIGHT)
    expect(json(label.textWrap).height).toBe(32)
    // These attrs are what make X6 actually move the rect and center the text
    // after an in-place render update replaces the node attrs.
    expect(label.refX).toBe('50%')
    expect(label.refY).toBe('50%')
    expect(body.refWidth).toBe('100%')
    expect(body.refHeight).toBe('100%')
  })

  it('resizes the existing label node in place when a name gains a line break', () => {
    const { graph, fake } = fakeGraph()
    const base = coilDevice('d1', { name: '主电机', x: 100, y: 80 })
    renderDocumentToGraph(graph, makeDoc({ devices: [base] }))
    const label = fake.cells.get(getDeviceLabelId('d1', 'name'))!
    expect(label.props.height).toBe(20)
    const sizeUpdatesBefore = label.sizeUpdates

    renderDocumentToGraph(graph, makeDoc({ devices: [{ ...base, name: '主电机\n启动按钮' }] }))

    expect(fake.log.removed).toEqual([])
    expect(label.sizeUpdates).toBe(sizeUpdatesBefore + 1)
    expect(label.props.width).toBe(96)
    expect(label.props.height).toBe(34)
    const attrs = json(label.props.attrs)
    expect(json(json(attrs.label).textWrap).height).toBe(32)
    expect(json(attrs.body).refWidth).toBe('100%')
    expect(json(attrs.label).refX).toBe('50%')
    // A group label / text annotation also rely on the same centering contract.
    const annotation = { ...base, id: 't1', symbolId: 'text_annotation', name: '第一行\n第二行' }
    const annotationNode = json(textAnnotationToX6Node(annotation))
    expect(json(json(annotationNode.attrs).label).refX).toBe('50%')
    expect(json(json(annotationNode.attrs).body).refHeight).toBe('100%')
  })
})

describe('device tag/name label visibility', () => {
  it('omits hidden label nodes from the graph and routing obstacles, and restores them when shown', () => {
    const { graph, fake } = fakeGraph()
    const base = coilDevice('d1', { tag: 'K1' })
    const doc = makeDoc({ devices: [base] })
    const tagId = getDeviceLabelId('d1', 'tag')
    const nameId = getDeviceLabelId('d1', 'name')

    renderDocumentToGraph(graph, doc)
    expect(fake.cells.has(tagId)).toBe(true)
    expect(fake.cells.has(nameId)).toBe(true)
    expect(getManhattanExcludeNodes(doc)).toEqual(expect.arrayContaining([tagId, nameId]))

    const noTag = makeDoc({
      devices: [{ ...base, meta: { ...base.meta, tagLabelHidden: true } }],
    })
    renderDocumentToGraph(graph, noTag)
    expect(fake.cells.has(tagId)).toBe(false)
    expect(fake.cells.has(nameId)).toBe(true)
    expect(getDeviceLabelNodes(noTag.devices[0]).map((node) => node.id)).toEqual([nameId])
    // A hidden label is not on the canvas, so it must not push wires around.
    expect(getManhattanExcludeNodes(noTag)).not.toContain(tagId)
    expect(getManhattanExcludeNodes(noTag)).toContain(nameId)

    const noLabels = makeDoc({
      devices: [{ ...base, meta: { tagLabelHidden: true, nameLabelHidden: true } }],
    })
    renderDocumentToGraph(graph, noLabels)
    expect(fake.cells.has(tagId)).toBe(false)
    expect(fake.cells.has(nameId)).toBe(false)
    expect(getDeviceLabelNodes(noLabels.devices[0])).toEqual([])
    expect(getManhattanExcludeNodes(noLabels)).not.toContain(tagId)
    expect(getManhattanExcludeNodes(noLabels)).not.toContain(nameId)

    renderDocumentToGraph(graph, doc)
    expect(fake.cells.has(tagId)).toBe(true)
    expect(fake.cells.has(nameId)).toBe(true)
    expect(getManhattanExcludeNodes(doc)).toEqual(expect.arrayContaining([tagId, nameId]))
  })
})

describe('visual annotation routing neutrality', () => {
  it('lists text annotations and note points as manhattan non-obstacles', () => {
    const coil = coilDevice('d1', { tag: 'K1' })
    const textAnnotation: Device = {
      id: 'txt1',
      tag: 'TXT1',
      symbolId: 'text_annotation',
      name: '说明文字',
      category: '文字标注',
      x: 100,
      y: 100,
      width: 240,
      height: 60,
      ports: [],
      itemKind: 'annotation',
    }
    const notePoint: Device = {
      id: 'note1',
      tag: 'NOTE1',
      symbolId: 'note_point',
      name: '说明文字',
      category: '文字标注',
      x: 100,
      y: 200,
      width: 220,
      height: 32,
      ports: [],
      itemKind: 'annotation',
    }
    const doc = makeDoc({ devices: [coil, textAnnotation, notePoint] })

    const excluded = getManhattanExcludeNodes(doc)
    // X6's manhattan router treats every node NOT listed here as an obstacle.
    expect(excluded).toContain('txt1')
    expect(excluded).toContain('note1')
    // Electrical devices' visible labels remain routing obstacles.
    expect(excluded).toEqual(
      expect.arrayContaining([getDeviceLabelId('d1', 'tag'), getDeviceLabelId('d1', 'name')]),
    )
    expect(isRoutingNeutralDevice(textAnnotation)).toBe(true)
    expect(isRoutingNeutralDevice(notePoint)).toBe(true)
    expect(isRoutingNeutralDevice(coil)).toBe(false)
  })
})
