import { describe, expect, it } from 'vitest'
import type { Device, DevicePort, ElecanvsDocument, Wire } from './types.js'
import { arePortsEquipotential, buildConnectivityGraph, isPortConnected } from './connectivity.js'
import { buildNetlist, findNetIdConflicts } from './netlist.js'
import {
  buildPortConnectionMap,
  explainDevice,
  getEntityPortConnections,
  traceConnectedComponent,
  tracePortNextHops,
} from './query.js'
import { runErc } from './erc.js'

function port(
  id: string,
  electricalType: DevicePort['electricalType'] = 'generic',
  extra: Partial<DevicePort> = {},
): DevicePort {
  return { id, label: id, side: 'left', offset: 0.5, electricalType, ...extra }
}

function device(id: string, ports: DevicePort[], extra: Partial<Device> = {}): Device {
  return {
    id,
    tag: id.toUpperCase(),
    symbolId: 'generic_component',
    name: id,
    category: 'test',
    width: 40,
    height: 40,
    x: 0,
    y: 0,
    ports,
    ...extra,
  }
}

function wire(
  id: string,
  from: [string, string],
  to: [string, string],
  extra: Partial<Wire> = {},
): Wire {
  return {
    id,
    label: id,
    source: { deviceId: from[0], portId: from[1] },
    target: { deviceId: to[0], portId: to[1] },
    signalType: 'generic',
    gauge: '1.5mm²',
    ...extra,
  }
}

function makeDoc(
  devices: Device[],
  wires: Wire[] = [],
  extra: Partial<ElecanvsDocument> = {},
): ElecanvsDocument {
  return {
    schemaVersion: '0.1.0',
    id: 'connectivity-test',
    title: 'connectivity test',
    domain: 'hybrid',
    standard: 'IEC 60617',
    metadata: {},
    devices,
    nets: [],
    wires,
    harnesses: [],
    ...extra,
  }
}

describe('connectivity core', () => {
  it('merges valid wire and bridge edges, ignores invalid wires, and exposes canonical ports', () => {
    const doc = makeDoc(
      [
        device('a', [port('A1'), port('A2')], {
          bridges: [{ fromPortId: 'A1', toPortId: 'A2', kind: 'jumper' }],
        }),
        device('b', [port('B1')]),
        device('c', [port('C1')]),
      ],
      [wire('w1', ['a', 'A1'], ['b', 'B1']), wire('wbad', ['a', 'A2'], ['missing', 'X'])],
    )

    const graph = buildConnectivityGraph(doc)
    expect(arePortsEquipotential(graph, 'a:A1', 'b:B1')).toBe(true)
    expect(arePortsEquipotential(graph, 'a:A2', 'b:B1')).toBe(true)
    expect(arePortsEquipotential(graph, 'c:C1', 'b:B1')).toBe(false)
    expect(graph.invalidEdges).toHaveLength(1)
    expect(graph.invalidEdges[0].wireId).toBe('wbad')
    expect(isPortConnected(graph, 'a:A2')).toBe(true)
    expect(isPortConnected(graph, 'c:C1')).toBe(false)
    expect(graph.components).toHaveLength(2)

    const netlist = buildNetlist(doc, graph)
    expect(netlist.portToNetId['a:A1']).toBe(netlist.portToNetId['a:A2'])
    expect(netlist.portToNetId['a:A1']).toBe(netlist.portToNetId['b:B1'])
    expect(netlist.portToNetId['c:C1']).not.toBe(netlist.portToNetId['a:A1'])
    expect(netlist.wireToNetId['w1']).toBe(netlist.portToNetId['a:A1'])
    expect(netlist.wireToNetId['wbad']).toBeUndefined()
    expect(buildPortConnectionMap(doc).has('missing:X')).toBe(false)
  })

  it('treats internal/external sides of the same terminal unit as equipotential', () => {
    const doc = makeDoc(
      [
        device(
          'x',
          [
            port('1L', 'terminal'),
            port('1R', 'terminal'),
            port('2L', 'terminal'),
            port('2R', 'terminal'),
          ],
          { symbolId: 'terminal_strip' },
        ),
      ],
      [wire('w1', ['x', '1L'], ['x', '1R'])],
    )
    const graph = buildConnectivityGraph(doc)
    expect(arePortsEquipotential(graph, 'x:1L', 'x:1R')).toBe(true)
    expect(arePortsEquipotential(graph, 'x:2L', 'x:2R')).toBe(true)
    expect(arePortsEquipotential(graph, 'x:1L', 'x:2L')).toBe(false)
    const terminalEdges = graph.edges.filter((edge) => edge.kind === 'terminal_unit')
    expect(terminalEdges).toHaveLength(2)
    expect(terminalEdges.map((edge) => edge.unitNumber).sort()).toEqual(['1', '2'])
  })

  it('merges parent/child sheet bindings into the same canonical component', () => {
    const doc = makeDoc(
      [
        device('src', [port('OUT')]),
        device('blk', [port('P1')], { childSheetId: 'S2', sheetId: 'S1' }),
        device('iface', [port('C1')], {
          symbolId: 'terminal_block',
          sheetId: 'S2',
          meta: { sheetInterface: true, interfacePortId: 'P1' },
        }),
        device('load', [port('IN')], { sheetId: 'S2' }),
      ],
      [wire('w1', ['src', 'OUT'], ['blk', 'P1']), wire('w2', ['iface', 'C1'], ['load', 'IN'])],
      {
        sheets: [
          { id: 'S1', name: 'Parent' },
          { id: 'S2', name: 'Child', parentSheetId: 'S1' },
        ],
      },
    )

    const graph = buildConnectivityGraph(doc)
    const hierarchyEdges = graph.edges.filter((edge) => edge.kind === 'hierarchy')
    expect(hierarchyEdges).toHaveLength(1)
    expect(arePortsEquipotential(graph, 'blk:P1', 'iface:C1')).toBe(true)

    const netlist = buildNetlist(doc, graph)
    expect(netlist.nets).toHaveLength(1)
    expect(netlist.portToNetId['src:OUT']).toBe(netlist.portToNetId['load:IN'])
    expect(netlist.netIdConflicts).toEqual([])
  })

  it('reports both kinds of declared netId conflicts without using them as edges', () => {
    const doc = makeDoc(
      [
        device('a', [port('A1'), port('A2')]),
        device('b', [port('B1')]),
        device('c', [port('C1'), port('C2')]),
      ],
      [
        wire('w1', ['a', 'A1'], ['b', 'B1'], { netId: 'N1' }),
        wire('w2', ['b', 'B1'], ['a', 'A2'], { netId: 'N2' }),
        wire('w3', ['c', 'C1'], ['c', 'C2'], { netId: 'N1' }),
      ],
    )

    const graph = buildConnectivityGraph(doc)
    expect(arePortsEquipotential(graph, 'a:A1', 'c:C1')).toBe(false)

    const netlist = buildNetlist(doc, graph)
    expect(netlist.wireToNetId['w1']).toBe(netlist.wireToNetId['w2'])
    expect(netlist.wireToNetId['w3']).not.toBe(netlist.wireToNetId['w1'])
    expect(netlist.netIdConflicts.map((conflict) => conflict.kind).sort()).toEqual([
      'component-multiple-declared-ids',
      'declared-id-spans-components',
    ])
    expect(findNetIdConflicts(doc, graph)).toEqual(netlist.netIdConflicts)
  })
})

describe('ERC and trace consume the canonical connectivity', () => {
  it('does not report CT ungrounded when a terminal bridge completes the ground path', () => {
    const makeCtDoc = (bridged: boolean) =>
      makeDoc(
        [
          device('ct', [port('S1', 'ct_s1'), port('S2', 'ct_s2')]),
          device(
            'x',
            [
              port('1L', 'terminal'),
              port('1R', 'terminal'),
              port('2L', 'terminal'),
              port('2R', 'terminal'),
            ],
            {
              symbolId: 'terminal_strip',
              bridges: bridged ? [{ fromPortId: '1L', toPortId: '2R', kind: 'jumper' }] : [],
            },
          ),
          device('gnd', [port('PE', 'ground')], { symbolId: 'ground_symbol' }),
        ],
        [wire('w1', ['ct', 'S2'], ['x', '1L']), wire('w2', ['x', '2R'], ['gnd', 'PE'])],
      )

    const unbridged = runErc(makeCtDoc(false))
    expect(unbridged.some((issue) => issue.code === 'WARN_CT_UNGROUNDED')).toBe(true)
    const bridged = runErc(makeCtDoc(true))
    expect(bridged.some((issue) => issue.code === 'WARN_CT_UNGROUNDED')).toBe(false)
  })

  it('treats a bridge-only port as connected for dangling-pin checks', () => {
    const doc = makeDoc([
      device('x', [port('1L', 'terminal'), port('1R', 'terminal')], {
        bridges: [{ fromPortId: '1L', toPortId: '1R', kind: 'jumper' }],
      }),
    ])
    const issues = runErc(doc).filter((issue) => issue.code === 'WARN_DANGLING_PIN')
    expect(issues).toEqual([])
    expect(explainDevice(doc, 'x')).toContain('短接')
    expect(explainDevice(doc, 'x')).not.toContain('[未连接]')
  })

  it('traces from a specific port through a terminal bridge and uses canonical net ids', () => {
    const doc = makeDoc(
      [
        device('a', [port('A1')]),
        device('b', [port('B1')]),
        device('x', [port('1L', 'terminal'), port('1R', 'terminal')], {
          bridges: [{ fromPortId: '1L', toPortId: '1R', kind: 'jumper' }],
        }),
      ],
      [
        wire('w1', ['a', 'A1'], ['x', '1L'], { netId: 'declared-a' }),
        wire('w2', ['x', '1R'], ['b', 'B1'], { netId: 'declared-b' }),
      ],
    )

    const trace = traceConnectedComponent(doc, 'x', '1L')
    expect(trace.wireIds).toEqual(['w1', 'w2'])
    expect(trace.endpointIds).toContain('b')
    expect(trace.netIds).toEqual([buildNetlist(doc).wireToNetId['w1']])
    expect(trace.hops.some((hop) => hop.wireLabel === '短接' || hop.wireLabel === 'jumper')).toBe(
      true,
    )
  })

  it('returns structured per-port connections including wire metadata, bridges and target sheetId', () => {
    const doc = makeDoc(
      [
        device('a', [port('1'), port('2')], { sheetId: 'S1', name: 'Source' }),
        device('b', [port('L1')], { sheetId: 'S2', name: 'NextLoad' }),
        device('x', [port('1L', 'terminal'), port('1R', 'terminal')], {
          sheetId: 'S1',
          bridges: [{ fromPortId: '1L', toPortId: '1R', kind: 'jumper', label: 'SB1' }],
        }),
      ],
      [
        wire('w1', ['a', '1'], ['b', 'L1'], {
          label: 'L101',
          gauge: '2.5mm²',
          signalType: 'ac_phase',
        }),
      ],
    )
    doc.sheets = [
      { id: 'S1', name: 'Sheet 1' },
      { id: 'S2', name: 'Sheet 2' },
    ]

    expect(getEntityPortConnections(doc, 'missing')).toBeNull()

    const aConns = getEntityPortConnections(doc, 'a')!
    expect(aConns.ports).toHaveLength(2)
    expect(aConns.ports[0].connections).toEqual([
      expect.objectContaining({
        kind: 'wire',
        wireId: 'w1',
        wireLabel: 'L101',
        gauge: '2.5mm²',
        signalType: 'ac_phase',
        targetEntityId: 'b',
        targetTag: 'B',
        targetName: 'NextLoad',
        targetPortId: 'L1',
        targetSheetId: 'S2',
      }),
    ])
    expect(aConns.ports[1].connections).toEqual([])
    expect(explainDevice(doc, 'a')).toContain('线[L101] → B.L1 (2.5mm²)')

    const xConns = getEntityPortConnections(doc, 'x')!
    expect(xConns.ports[0].connections[0]).toEqual(
      expect.objectContaining({
        kind: 'bridge',
        bridgeLabel: 'SB1',
        targetEntityId: 'x',
        targetPortId: '1R',
      }),
    )
  })

  it('follows unambiguous pass-through next hops and stops on branches or cycles', () => {
    const chainDoc = makeDoc(
      [
        device('a', [port('1'), port('2')]),
        device('b', [port('1'), port('2')]),
        device('c', [port('1'), port('2')]),
        device('d', [port('1')]),
      ],
      [
        wire('w1', ['a', '2'], ['b', '1']),
        wire('w2', ['b', '2'], ['c', '1']),
        wire('w3', ['c', '2'], ['d', '1']),
      ],
    )
    const hops = tracePortNextHops(chainDoc, 'b', '1', 'wire:w1', {
      maxHops: 2,
      excludeEntityIds: ['a'],
    })
    expect(hops.map((h) => `${h.targetTag}.${h.targetPortId}`)).toEqual(['C.1', 'D.1'])

    // Stop cleanly when the next pass-through port branches to two targets.
    const branchDoc = makeDoc(
      [
        device('a', [port('1')]),
        device('b', [port('1'), port('2')]),
        device('c', [port('1')]),
        device('d', [port('1')]),
      ],
      [
        wire('w1', ['a', '1'], ['b', '1']),
        wire('w2', ['b', '2'], ['c', '1']),
        wire('w3', ['b', '2'], ['d', '1']),
      ],
    )
    expect(tracePortNextHops(branchDoc, 'b', '1', 'wire:w1', { excludeEntityIds: ['a'] })).toEqual(
      [],
    )

    // Do not loop when a 2-port chain wraps back to the origin.
    const cycleDoc = makeDoc(
      [device('a', [port('1'), port('2')]), device('b', [port('1'), port('2')])],
      [wire('w1', ['a', '2'], ['b', '1']), wire('w2', ['b', '2'], ['a', '1'])],
    )
    expect(
      tracePortNextHops(cycleDoc, 'b', '1', 'wire:w1', { maxHops: 3, excludeEntityIds: ['a'] }),
    ).toEqual([])
  })
})
