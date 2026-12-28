import { describe, expect, it } from 'vitest'
import type { Device, DevicePort, ElecanvsDocument, Wire } from './types.js'
import { RAIL_BUSBAR_SYMBOL_ID, isRailBusbarDevice, railBusbarLinks } from './railBusbar.js'
import { buildConnectivityGraph } from './connectivity.js'
import { buildNetlist } from './netlist.js'
import { exportBomCsv } from './exporters.js'

function port(
  id: string,
  side: DevicePort['side'],
  offset: number,
  electricalType: DevicePort['electricalType'],
  extra: Partial<DevicePort> = {},
): DevicePort {
  return { id, label: id, side, offset, electricalType, ...extra }
}

function busbar(extraPorts: DevicePort[] = []): Device {
  return {
    id: 'bus1',
    tag: 'BUS1',
    symbolId: RAIL_BUSBAR_SYMBOL_ID,
    name: 'L/N 竖直母线',
    category: '电源与配电',
    width: 104,
    height: 300,
    x: 0,
    y: 0,
    ports: [
      port('L_IN', 'top', 56 / 104, 'ac_phase', { optional: true }),
      port('N_IN', 'top', 24 / 104, 'ac_neutral', { optional: true }),
      port('L1', 'right', 62 / 300, 'ac_phase', { optional: true }),
      port('N1', 'right', 82 / 300, 'ac_neutral', { optional: true }),
      port('L2', 'right', 122 / 300, 'ac_phase', { optional: true }),
      port('N2', 'right', 142 / 300, 'ac_neutral', { optional: true }),
      port('L3', 'right', 182 / 300, 'ac_phase', { optional: true }),
      port('N3', 'right', 202 / 300, 'ac_neutral', { optional: true }),
      port('L4', 'right', 242 / 300, 'ac_phase', { optional: true }),
      port('N4', 'right', 262 / 300, 'ac_neutral', { optional: true }),
      port('L_OUT', 'bottom', 56 / 104, 'ac_phase', { optional: true }),
      port('N_OUT', 'bottom', 24 / 104, 'ac_neutral', { optional: true }),
      ...extraPorts,
    ],
  }
}

function load(id: string, electricalType: DevicePort['electricalType']): Device {
  return {
    id,
    tag: id.toUpperCase(),
    symbolId: 'generic_component',
    name: id,
    category: 'test',
    width: 40,
    height: 40,
    x: 200,
    y: 0,
    ports: [port('P1', 'left', 0.5, electricalType)],
  }
}

function wire(id: string, from: [string, string], to: [string, string]): Wire {
  return {
    id,
    label: id,
    source: { deviceId: from[0], portId: from[1] },
    target: { deviceId: to[0], portId: to[1] },
    signalType: 'ac_power',
    gauge: '1.5mm²',
  }
}

function makeDoc(devices: Device[], wires: Wire[] = []): ElecanvsDocument {
  return {
    schemaVersion: '0.1.0',
    id: 'rail-busbar-test',
    title: 'rail busbar test',
    domain: 'hybrid',
    standard: 'IEC 60617',
    metadata: {},
    devices,
    nets: [],
    wires,
    harnesses: [],
  }
}

describe('vertical L/N rail busbar', () => {
  it('links consecutive phase ports and neutral ports separately, ignoring other types', () => {
    expect(isRailBusbarDevice(busbar())).toBe(true)
    expect(isRailBusbarDevice(load('load', 'ac_phase'))).toBe(false)

    const links = railBusbarLinks(busbar([port('PE', 'bottom', 0.8, 'ground')]))
    expect(
      links.filter((link) => link.rail === 'phase').map((l) => `${l.fromPortId}->${l.toPortId}`),
    ).toEqual(['L_IN->L1', 'L1->L2', 'L2->L3', 'L3->L4', 'L4->L_OUT'])
    expect(
      links.filter((link) => link.rail === 'neutral').map((l) => `${l.fromPortId}->${l.toPortId}`),
    ).toEqual(['N_IN->N1', 'N1->N2', 'N2->N3', 'N3->N4', 'N4->N_OUT'])
    expect(links.some((link) => link.fromPortId === 'PE' || link.toPortId === 'PE')).toBe(false)
  })

  it('merges every port of one rail into a single equipotential component', () => {
    const doc = makeDoc(
      [
        busbar([port('PE', 'bottom', 0.8, 'ground')]),
        load('la', 'ac_phase'),
        load('lb', 'ac_phase'),
        load('lc', 'ac_neutral'),
      ],
      [
        wire('w1', ['bus1', 'L1'], ['la', 'P1']),
        wire('w2', ['bus1', 'L3'], ['lb', 'P1']),
        wire('w3', ['bus1', 'N2'], ['lc', 'P1']),
      ],
    )
    const graph = buildConnectivityGraph(doc)
    const comp = (key: string) => graph.portToComponentId[key]

    expect(comp('bus1:L_IN')).toBe(comp('bus1:L1'))
    expect(comp('bus1:L1')).toBe(comp('bus1:L3'))
    expect(comp('bus1:L3')).toBe(comp('bus1:L_OUT'))
    expect(comp('bus1:L1')).toBe(comp('la:P1'))
    expect(comp('bus1:L1')).toBe(comp('lb:P1'))

    expect(comp('bus1:N1')).toBe(comp('bus1:N2'))
    expect(comp('bus1:N2')).toBe(comp('bus1:N_IN'))
    expect(comp('bus1:N2')).toBe(comp('lc:P1'))

    // L and N never share a conductor, and an unrelated PE port stays isolated.
    expect(comp('bus1:L1')).not.toBe(comp('bus1:N1'))
    expect(graph.edgesByPort.get('bus1:PE')).toBeUndefined()

    const railEdges = graph.edges.filter((edge) => edge.id.startsWith('rail-busbar:bus1:'))
    expect(railEdges).toHaveLength(10)
    expect(railEdges.every((edge) => edge.kind === 'bridge' && edge.deviceId === 'bus1')).toBe(true)
    expect(railEdges.filter((edge) => edge.label === 'L 母线')).toHaveLength(5)
    expect(railEdges.filter((edge) => edge.label === 'N 母线')).toHaveLength(5)
  })

  it('feeds the netlist from the shared rails and marks the bus net', () => {
    const doc = makeDoc(
      [busbar(), load('la', 'ac_phase'), load('lb', 'ac_phase'), load('lc', 'ac_neutral')],
      [
        wire('w1', ['bus1', 'L2'], ['la', 'P1']),
        wire('w2', ['bus1', 'L4'], ['lb', 'P1']),
        wire('w3', ['bus1', 'N1'], ['lc', 'P1']),
      ],
    )
    const netlist = buildNetlist(doc)
    const phaseNetId = netlist.portToNetId['bus1:L2']
    expect(netlist.portToNetId['bus1:L4']).toBe(phaseNetId)
    expect(netlist.portToNetId['la:P1']).toBe(phaseNetId)
    expect(netlist.portToNetId['lb:P1']).toBe(phaseNetId)
    const phaseNet = netlist.nets.find((net) => net.id === phaseNetId)
    expect(phaseNet?.hasBus).toBe(true)
    expect(phaseNet?.signalType).toBe('ac_power')

    const neutralNetId = netlist.portToNetId['bus1:N1']
    expect(neutralNetId).not.toBe(phaseNetId)
    expect(netlist.portToNetId['bus1:N4']).toBe(neutralNetId)
    expect(netlist.portToNetId['lc:P1']).toBe(neutralNetId)
  })

  it('leaves the busbar out of the bill of materials', () => {
    const doc = makeDoc(
      [busbar(), load('la', 'ac_phase')],
      [wire('w1', ['bus1', 'L1'], ['la', 'P1'])],
    )
    const csv = exportBomCsv(doc)
    expect(csv).not.toContain('BUS1')
    expect(csv).not.toContain('L/N 竖直母线')
    expect(csv).toContain('LA')
  })
})
