import { describe, expect, it } from 'vitest'
import type { Graph } from '@antv/x6'
import type {
  Device,
  DocumentDiff,
  ElecanvsDocument,
  ErcIssue,
  GroupBox,
  PowerBus,
  Wire,
} from '@elecanvs/ir'
import { applyHighlights, type OverlayHighlights } from './x6Highlights'

/**
 * The highlight pass only reads cells by id and sets attrs/port props, so a
 * tiny graph double covers every branch without loading the real X6 runtime
 * (which needs a DOM and cannot be imported directly in Node).
 */
class FakeNode {
  shape: string
  attrs = new Map<string, unknown>()
  portProps = new Map<string, unknown>()
  attrWrites = 0

  constructor(
    public id: string,
    opts: { shape?: string } = {},
  ) {
    this.shape = opts.shape ?? 'image'
  }

  isNode(): boolean {
    return true
  }

  isEdge(): boolean {
    return false
  }

  attr(path: string): unknown
  attr(path: string, value: unknown): void
  attr(path: string, value?: unknown): unknown {
    if (arguments.length === 1) return this.attrs.get(path)
    this.attrWrites += 1
    this.attrs.set(path, value)
  }

  getPortProp(portId: string, path: string): unknown {
    return path === 'attrs/circle' ? this.portProps.get(portId) : undefined
  }

  setPortProp(portId: string, path: string, value: unknown): void {
    if (path === 'attrs/circle') this.portProps.set(portId, value)
  }
}

class FakeEdge {
  attrs = new Map<string, unknown>()
  attrWrites = 0

  constructor(public id: string) {}

  isNode(): boolean {
    return false
  }

  isEdge(): boolean {
    return true
  }

  attr(path: string): unknown
  attr(path: string, value: unknown): void
  attr(path: string, value?: unknown): unknown {
    if (arguments.length === 1) return this.attrs.get(path)
    this.attrWrites += 1
    this.attrs.set(path, value)
  }
}

type FakeCell = FakeNode | FakeEdge

function makeGraph(cells: FakeCell[]): Graph {
  const byId = new Map<string, FakeCell>(cells.map((cell) => [cell.id, cell]))
  return { getCellById: (id: string) => byId.get(id) ?? null } as unknown as Graph
}

function makeDoc(overrides: Partial<ElecanvsDocument> = {}): ElecanvsDocument {
  return {
    schemaVersion: '0.1.0',
    id: 'doc-highlights-test',
    title: 'Highlights test',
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

function device(id: string, overrides: Partial<Device> = {}): Device {
  return {
    id,
    tag: id.toUpperCase(),
    symbolId: 'coil',
    name: id,
    category: 'control',
    width: 60,
    height: 40,
    x: 0,
    y: 0,
    ports: [{ id: 'A1', label: 'A1', side: 'left', offset: 0.5, electricalType: 'coil' }],
    ...overrides,
  }
}

function wire(id: string, overrides: Partial<Wire> = {}): Wire {
  return {
    id,
    label: id,
    source: { deviceId: 'd1', portId: 'A1' },
    target: { deviceId: 'd2', portId: 'A1' },
    signalType: 'dc_control',
    ...overrides,
  }
}

function group(id: string, overrides: Partial<GroupBox> = {}): GroupBox {
  return { id, label: id, x: 0, y: 0, width: 100, height: 80, ...overrides }
}

function bus(id: string, overrides: Partial<PowerBus> = {}): PowerBus {
  return {
    id,
    tag: id,
    name: id,
    conductors: ['L1', 'L2', 'L3'],
    signalType: 'ac_power',
    x: 0,
    y: 0,
    width: 200,
    height: 10,
    ...overrides,
  }
}

function ercIssue(overrides: Partial<ErcIssue> = {}): ErcIssue {
  return {
    id: 'erc-1',
    code: 'ERR_INVALID_ENDPOINT',
    severity: 'error',
    message: 'bad endpoint',
    suggestion: 'fix it',
    deviceIds: [],
    wireIds: [],
    ...overrides,
  }
}

function emptyDiff(overrides: Partial<DocumentDiff> = {}): DocumentDiff {
  return {
    addedDeviceIds: [],
    modifiedDeviceIds: [],
    removedDeviceIds: [],
    addedWireIds: [],
    modifiedWireIds: [],
    removedWireIds: [],
    addedGroupIds: [],
    modifiedGroupIds: [],
    removedGroupIds: [],
    addedReferenceIds: [],
    modifiedReferenceIds: [],
    removedReferenceIds: [],
    addedPowerBusIds: [],
    modifiedPowerBusIds: [],
    removedPowerBusIds: [],
    addedSheetIds: [],
    modifiedSheetIds: [],
    removedSheetIds: [],
    addedHarnessIds: [],
    modifiedHarnessIds: [],
    removedHarnessIds: [],
    summary: '',
    ...overrides,
  }
}

describe('applyHighlights device nodes', () => {
  it('highlights the selected device with a blue glow and label color', () => {
    const node = new FakeNode('d1')
    const graph = makeGraph([node])
    applyHighlights(graph, makeDoc({ devices: [device('d1')] }), { selectedId: 'd1' })
    // opacity 1 is the SVG default and is not written back (it would dirty every node).
    expect(node.attrs.get('image/opacity')).toBeUndefined()
    expect(node.attrs.get('image/filter')).toBe('drop-shadow(0 0 5px #2563eb)')
    expect(node.attrs.get('label/fill')).toBe('#2563eb')
  })

  it('uses the body selector for non-image shapes and the default label color otherwise', () => {
    const node = new FakeNode('d1', { shape: 'rect' })
    const graph = makeGraph([node])
    applyHighlights(graph, makeDoc({ devices: [device('d1')] }), {})
    expect(node.attrs.get('body/filter')).toBeUndefined()
    expect(node.attrs.get('label/fill')).toBe('#0f172a')
  })

  it('shows green for added devices and amber for modified devices', () => {
    const added = new FakeNode('d1')
    const modified = new FakeNode('d2')
    const graph = makeGraph([added, modified])
    const doc = makeDoc({ devices: [device('d1'), device('d2')] })
    const diff = emptyDiff({ addedDeviceIds: ['d1'], modifiedDeviceIds: ['d2'] })
    applyHighlights(graph, doc, { diff })
    expect(added.attrs.get('image/filter')).toBe('drop-shadow(0 0 6px #16a34a)')
    expect(added.attrs.get('label/fill')).toBe('#15803d')
    expect(modified.attrs.get('image/filter')).toBe('drop-shadow(0 0 6px #f59e0b)')
  })

  it('colors cross-reference and ERC warning/error devices', () => {
    const crossRef = new FakeNode('d1')
    const errNode = new FakeNode('d2')
    const warnNode = new FakeNode('d3')
    const graph = makeGraph([crossRef, errNode, warnNode])
    const doc = makeDoc({ devices: [device('d1'), device('d2'), device('d3')] })
    const issues: ErcIssue[] = [
      ercIssue({ id: 'e1', severity: 'error', deviceIds: ['d2'] }),
      ercIssue({ id: 'w1', severity: 'warning', deviceIds: ['d3'] }),
    ]
    applyHighlights(graph, doc, { crossRefIds: new Set(['d1']), ercIssues: issues })
    expect(crossRef.attrs.get('image/filter')).toBe('drop-shadow(0 0 6px #a855f7)')
    expect(crossRef.attrs.get('label/fill')).toBe('#9333ea')
    expect(errNode.attrs.get('image/filter')).toBe('drop-shadow(0 0 5px #dc2626)')
    expect(errNode.attrs.get('label/fill')).toBe('#dc2626')
    expect(warnNode.attrs.get('image/filter')).toBe('drop-shadow(0 0 4px #d97706)')
    expect(warnNode.attrs.get('label/fill')).toBe('#0f172a')
  })

  it('dims non-trace devices and highlights trace devices', () => {
    const inTrace = new FakeNode('d1')
    const outside = new FakeNode('d2')
    const graph = makeGraph([inTrace, outside])
    const doc = makeDoc({ devices: [device('d1'), device('d2')] })
    applyHighlights(graph, doc, { traceDeviceIds: new Set(['d1']) })
    expect(inTrace.attrs.get('image/opacity')).toBeUndefined()
    expect(inTrace.attrs.get('image/filter')).toBe('drop-shadow(0 0 6px #0ea5e9)')
    expect(outside.attrs.get('image/opacity')).toBe(0.25)
  })

  it('uses group_box and cross_sheet_reference colors for base label fill', () => {
    const groupDev = new FakeNode('g1')
    const refDev = new FakeNode('r1')
    const graph = makeGraph([groupDev, refDev])
    const doc = makeDoc({
      devices: [
        device('g1', { symbolId: 'group_box', meta: { color: '#123456' } }),
        device('r1', { symbolId: 'cross_sheet_reference' }),
      ],
    })
    applyHighlights(graph, doc, {})
    expect(groupDev.attrs.get('label/fill')).toBe('#123456')
    expect(refDev.attrs.get('label/fill')).toBe('#075985')
  })

  it('applies group, reference and power bus highlights', () => {
    const g = new FakeNode('g1')
    const g2 = new FakeNode('g2')
    const ref = new FakeNode('r1')
    const b = new FakeNode('b1')
    const graph = makeGraph([g, g2, ref, b])
    const doc = makeDoc({
      groups: [group('g1', { color: '#224466' }), group('g2')],
      references: [
        { id: 'r1', targetSheetId: 's2', signal: 'A411', x: 0, y: 0, width: 40, height: 20 },
      ],
      powerBuses: [bus('b1')],
    })
    applyHighlights(graph, doc, { traceDeviceIds: new Set(['b1']) })
    expect(g.attrs.get('label/fill')).toBe('#224466')
    expect(g2.attrs.get('label/fill')).toBe('#1d4ed8')
    expect(ref.attrs.get('label/fill')).toBe('#075985')
    expect(b.attrs.get('label/fill')).toBe('#92400e')
    expect(b.attrs.get('image/filter')).toBe('drop-shadow(0 0 6px #0ea5e9)')
  })

  it('ignores missing or non-node cells', () => {
    const edge = new FakeEdge('d1')
    const graph = makeGraph([edge])
    expect(() =>
      applyHighlights(graph, makeDoc({ devices: [device('d1'), device('missing')] }), {}),
    ).not.toThrow()
  })
})

describe('applyHighlights terminal strips', () => {
  const terminal = (): Device =>
    device('tb1', {
      symbolId: 'terminal_block',
      ports: [
        { id: '1L', label: '1', side: 'left', offset: 0.2, electricalType: 'generic' },
        { id: '2L', label: '2', side: 'left', offset: 0.5, electricalType: 'power_pos' },
        {
          id: '3L',
          label: '3',
          side: 'left',
          offset: 0.8,
          electricalType: 'power_neg',
          optional: true,
        },
      ],
    })

  it('paints highlighted terminal ports and connected wires', () => {
    const node = new FakeNode('tb1')
    const edge = new FakeEdge('w1')
    const graph = makeGraph([node, edge])
    const doc = makeDoc({
      devices: [terminal()],
      wires: [
        wire('w1', {
          source: { deviceId: 'tb1', portId: '1L' },
          target: { deviceId: 'd2', portId: 'A1' },
        }),
      ],
    })
    applyHighlights(graph, doc, {
      highlightedTerminalDeviceId: 'tb1',
      highlightedTerminalPortIds: new Set(['1L']),
    })
    expect(node.portProps.get('1L')).toEqual({
      r: 6,
      fill: '#bae6fd',
      stroke: '#0284c7',
      strokeWidth: 2.6,
    })
    expect(node.portProps.get('2L')).toEqual({
      r: 4,
      fill: '#fff',
      strokeWidth: 1.5,
      stroke: '#dc2626',
    })
    expect(node.portProps.get('3L')).toMatchObject({ stroke: '#94a3b8' })
    expect(edge.attrs.get('line/stroke')).toBe('#0284c7')
    expect(edge.attrs.get('line/strokeWidth')).toBe(3.2)
  })

  it('keeps already highlighted ports and resets stale highlight props', () => {
    const node = new FakeNode('tb1')
    const already = { r: 6, fill: '#bae6fd', stroke: '#0284c7', strokeWidth: 2.6 }
    const stale = { r: 9, fill: '#f00', stroke: '#000', strokeWidth: 9 }
    node.portProps.set('1L', already)
    node.portProps.set('2L', stale)
    const graph = makeGraph([node])
    const doc = makeDoc({ devices: [terminal()] })
    applyHighlights(graph, doc, {
      highlightedTerminalDeviceId: 'tb1',
      highlightedTerminalPortIds: new Set(['1L']),
    })
    expect(node.portProps.get('1L')).toBe(already)
    expect(node.portProps.get('2L')).toEqual({
      r: 4,
      fill: '#fff',
      strokeWidth: 1.5,
      stroke: '#dc2626',
    })
  })

  it('skips terminal port circle writes in overview LOD (ports inherit the group dot)', () => {
    const node = new FakeNode('tb1')
    const graph = makeGraph([node])
    const doc = makeDoc({ devices: [terminal()] })
    applyHighlights(graph, doc, {
      highlightedTerminalDeviceId: 'tb1',
      highlightedTerminalPortIds: new Set(['1L']),
      lod: 'overview',
    })
    expect(node.portProps.size).toBe(0)
  })

  it('leaves default ports untouched', () => {
    const node = new FakeNode('tb1')
    node.portProps.set('1L', { r: 4, fill: '#fff', strokeWidth: 1.5, stroke: '#0f172a' })
    const graph = makeGraph([node])
    applyHighlights(graph, makeDoc({ devices: [terminal()] }), {
      highlightedTerminalDeviceId: 'other',
      highlightedTerminalPortIds: new Set(['1L']),
    })
    expect(node.portProps.get('1L')).toEqual({
      r: 4,
      fill: '#fff',
      strokeWidth: 1.5,
      stroke: '#0f172a',
    })
  })
})

describe('applyHighlights wires', () => {
  it('keeps the wire color while selected and thickens it', () => {
    const edge = new FakeEdge('w1')
    const graph = makeGraph([edge])
    const doc = makeDoc({ wires: [wire('w1')] })
    applyHighlights(graph, doc, { selectedId: 'w1' })
    expect(edge.attrs.get('line/stroke')).toBe('#0f172a')
    expect(edge.attrs.get('line/strokeWidth')).toBe(3.2)
    expect(edge.attrs.get('line/filter')).toBe('drop-shadow(0 0 5px #2563eb)')
  })

  it('colors diff added and modified wires', () => {
    const added = new FakeEdge('w1')
    const modified = new FakeEdge('w2')
    const graph = makeGraph([added, modified])
    const doc = makeDoc({ wires: [wire('w1'), wire('w2')] })
    applyHighlights(graph, doc, {
      diff: emptyDiff({ addedWireIds: ['w1'], modifiedWireIds: ['w2'] }),
    })
    expect(added.attrs.get('line/stroke')).toBe('#16a34a')
    expect(added.attrs.get('line/strokeWidth')).toBe(3.2)
    expect(modified.attrs.get('line/stroke')).toBe('#d97706')
    expect(modified.attrs.get('line/strokeWidth')).toBe(3)
  })

  it('dims wires outside the trace and highlights traced wires', () => {
    const outside = new FakeEdge('w1')
    const traced = new FakeEdge('w2')
    const graph = makeGraph([outside, traced])
    const doc = makeDoc({ wires: [wire('w1'), wire('w2')] })
    applyHighlights(graph, doc, { traceWireIds: new Set(['w2']) })
    expect(outside.attrs.get('line/opacity')).toBe(0.18)
    expect(traced.attrs.get('line/stroke')).toBe('#0284c7')
    expect(traced.attrs.get('line/opacity')).toBeUndefined()
  })

  it('marks ERC errors and warnings on wires', () => {
    const err = new FakeEdge('w1')
    const warn = new FakeEdge('w2')
    const graph = makeGraph([err, warn])
    const doc = makeDoc({ wires: [wire('w1'), wire('w2')] })
    applyHighlights(graph, doc, {
      ercIssues: [
        ercIssue({ id: 'e', severity: 'error', wireIds: ['w1'] }),
        ercIssue({ id: 'w', severity: 'warning', wireIds: ['w2'] }),
      ],
    })
    expect(err.attrs.get('line/stroke')).toBe('#dc2626')
    expect(err.attrs.get('line/strokeWidth')).toBe(3)
    expect(warn.attrs.get('line/strokeWidth')).toBe(2.4)
    expect(warn.attrs.get('line/stroke')).toBe('#0f172a')
  })

  it('uses a thicker base width for 24V / ground power wires and paints arrow markers', () => {
    const edge = new FakeEdge('w1')
    const graph = makeGraph([edge])
    const doc = makeDoc({
      wires: [wire('w1', { signalType: 'power_24v', arrowStart: true, arrowEnd: true })],
    })
    applyHighlights(graph, doc, {})
    expect(edge.attrs.get('line/strokeWidth')).toBe(2.4)
    expect(edge.attrs.get('line/sourceMarker/fill')).toBe('#0f172a')
    expect(edge.attrs.get('line/sourceMarker/opacity')).toBeUndefined()
    expect(edge.attrs.get('line/targetMarker/fill')).toBe('#0f172a')
    expect(edge.attrs.get('line/targetMarker/opacity')).toBeUndefined()
  })

  it('skips missing or non-edge wire cells', () => {
    const node = new FakeNode('w1')
    const graph = makeGraph([node])
    const doc = makeDoc({ wires: [wire('w1'), wire('w-missing')] })
    expect(() => applyHighlights(graph, doc, {})).not.toThrow()
  })

  it('accepts an empty highlight object', () => {
    const node = new FakeNode('d1')
    const graph = makeGraph([node])
    const hl: OverlayHighlights = {}
    applyHighlights(graph, makeDoc({ devices: [device('d1')] }), hl)
    expect(node.attrs.get('image/filter')).toBeUndefined()
    expect(node.attrs.get('label/fill')).toBe('#0f172a')
  })

  it('skips default-valued resets so highlight passes do not dirty clean cells', () => {
    const node = new FakeNode('d1')
    const edge = new FakeEdge('w1')
    const graph = makeGraph([node, edge])
    applyHighlights(graph, makeDoc({ devices: [device('d1')], wires: [wire('w1')] }), {})
    const nodeWrites = node.attrWrites
    const edgeWrites = edge.attrWrites
    // Filter/stroke still written once, opacity 1 / filter none skipped.
    expect(node.attrs.get('image/filter')).toBeUndefined()
    expect(edge.attrs.get('line/opacity')).toBeUndefined()
    applyHighlights(graph, makeDoc({ devices: [device('d1')], wires: [wire('w1')] }), {
      selectedId: 'd1',
      traceWireIds: new Set(['w1']),
    })
    expect(node.attrWrites).toBeGreaterThan(nodeWrites)
    expect(edge.attrWrites).toBeGreaterThan(edgeWrites)
  })
})

describe('applyHighlights incremental writes', () => {
  it('does not rewrite attributes whose values already match', () => {
    const node = new FakeNode('d1')
    const edge = new FakeEdge('w1')
    const graph = makeGraph([node, edge])
    const doc = makeDoc({ devices: [device('d1')], wires: [wire('w1')] })
    applyHighlights(graph, doc, {})
    const nodeWrites = node.attrWrites
    const edgeWrites = edge.attrWrites
    expect(nodeWrites).toBeGreaterThan(0)
    expect(edgeWrites).toBeGreaterThan(0)
    applyHighlights(graph, doc, {})
    expect(node.attrWrites).toBe(nodeWrites)
    expect(edge.attrWrites).toBe(edgeWrites)
  })
})
