import { describe, expect, it } from 'vitest'
import { ELECANVS_SCHEMA_VERSION } from '@elecanvs/ir'
import type { Device, DevicePort, ElecanvsDocument, PowerBus, Wire } from '@elecanvs/ir'
import { exportKicadSchematic } from './kicadExport.js'
import type { KicadSchematicDocument } from './kicadExport.js'
import { importKicadSchematic } from './kicad.js'
import { buildConnectivityGraph, resolveSubdiagramPortBindings } from '@elecanvs/ir'

function port(id: string, side: DevicePort['side'] = 'left', pinNumber = id): DevicePort {
  return { id, label: id, side, offset: 0.5, electricalType: 'passive', pinNumber }
}

function device(id: string, x: number, y: number, ports = [port('1'), port('2', 'right')]): Device {
  return {
    id,
    tag: id.toUpperCase(),
    name: id,
    category: 'generic',
    symbolId: 'generic_component',
    x,
    y,
    width: 80,
    height: 40,
    rotation: 0,
    ports,
  }
}

function wire(
  id: string,
  source: Device,
  sourcePort: string,
  target: Device,
  targetPort: string,
): Wire {
  return {
    id,
    label: id,
    source: { deviceId: source.id, portId: sourcePort },
    target: { deviceId: target.id, portId: targetPort },
    signalType: 'generic',
  }
}

function doc(overrides: Partial<ElecanvsDocument> = {}): ElecanvsDocument {
  return {
    schemaVersion: ELECANVS_SCHEMA_VERSION,
    id: 'roundtrip',
    title: 'KiCad round trip',
    domain: 'hybrid',
    standard: 'IEC 60617',
    metadata: {},
    devices: [],
    nets: [],
    wires: [],
    harnesses: [],
    ...overrides,
  }
}

/** Physical connectivity by reference designator and pin, independent of uuid/device id. */
function endpoints(ir: ElecanvsDocument): Record<string, Array<[string, string]>> {
  const keys = new Map<string, string>()
  ir.devices.forEach((item) => keys.set(item.id, item.tag))
  ir.powerBuses?.forEach((bus) => keys.set(bus.id, bus.tag))
  const adjacency = new Map<string, Set<string>>()
  const key = (id: string, pin: string) => `${keys.get(id) ?? id}.${pin}`
  for (const item of ir.wires) {
    const a = key(item.source.deviceId, item.source.portId)
    const b = key(item.target.deviceId, item.target.portId)
    if (!adjacency.has(a)) adjacency.set(a, new Set())
    if (!adjacency.has(b)) adjacency.set(b, new Set())
    adjacency.get(a)?.add(b)
    adjacency.get(b)?.add(a)
  }
  const result: Record<string, Array<[string, string]>> = {}
  const names = new Map<string, string>()
  for (const [start] of adjacency) {
    if ([...names].some(([, member]) => member === start)) continue
    const members = new Set<string>()
    const queue = [start]
    while (queue.length) {
      const current = queue.shift()
      if (!current || members.has(current)) continue
      members.add(current)
      queue.push(...(adjacency.get(current) ?? []))
    }
    const sorted = [...members].sort()
    const signature = sorted.join('|')
    names.set(signature, signature)
    result[signature] = sorted.map((member) => {
      const split = member.lastIndexOf('.')
      return [member.slice(0, split), member.slice(split + 1)]
    })
  }
  return result
}

describe('exportKicadSchematic', () => {
  it('exports a valid S-expression with embedded pin geometry and deterministic UUID/date', () => {
    const source = doc({ devices: [device('R1', 100, 100), device('C1', 220, 100)] })
    const first = exportKicadSchematic(source, {
      seed: 'test-seed',
      date: '2026-01-02T03:04:05+00:00',
    })
    const repeated = exportKicadSchematic(source, {
      seed: 'test-seed',
      date: '2026-01-02T03:04:05+00:00',
    })
    const otherDate = exportKicadSchematic(source, {
      seed: 'test-seed',
      date: '2027-02-03T04:05:06+00:00',
    })
    expect(first.text).toMatch(/^\(kicad_sch \(version 20211123\)/)
    expect(first.text).toContain('(generator "elecanvs")')
    expect(first.text).toContain('(generator_version "0.8.0")')
    expect(first.text).toContain('(title "KiCad round trip")')
    expect(first.text).toContain('(lib_symbols')
    expect(first.text).toContain('(pin passive line (at -8 0 0) (length 1.6)')
    expect(first.text).toContain('(property "Reference" "R1")')
    expect(first.text).toContain('(property "Value" "R1")')
    expect(first.text).toContain('(property "Footprint" "")')
    expect(first.text.match(/\(uuid "[0-9a-f-]{36}"\)/g)).toHaveLength(3)
    expect(first.text).toBe(repeated.text)
    expect(
      otherDate.text.replace('"2027-02-03T04:05:06+00:00"', '"2026-01-02T03:04:05+00:00"'),
    ).toBe(first.text)
    expect(exportKicadSchematic(source, { seed: 'other', date: first.date }).text).not.toBe(
      first.text,
    )
  })

  it('round-trips references, pins and network connectivity including polyline wires and labels', () => {
    const a = device('R1', 100, 100)
    const b = device('R2', 220, 100)
    b.rotation = 90
    const c = device('R3', 340, 100)
    const source = doc({
      devices: [a, b, c],
      wires: [
        {
          ...wire('N1', a, '1', b, '1'),
          vertices: [
            { x: 140, y: 120 },
            { x: 170, y: 120 },
          ],
          labelVisible: false,
        },
        wire('N2', b, '2', c, '1'),
      ],
    })
    const exported = exportKicadSchematic(source)
    expect(exported.stats.symbols).toBe(3)
    expect(exported.stats.wires).toBe(2)
    const imported = importKicadSchematic(exported.text)
    expect(imported.document.devices.map((item) => item.tag).sort()).toEqual(['R1', 'R2', 'R3'])
    expect(imported.document.devices.find((item) => item.tag === 'R2')?.rotation).toBe(90)
    expect(endpoints(imported.document)).toEqual(endpoints(source))
    expect(imported.document.nets.map((net) => net.name).sort()).toEqual(['N1', 'N2'])
    expect(
      imported.warnings.filter(
        (warning) => !warning.includes('未识别') && !warning.includes('回退'),
      ),
    ).toEqual([])
  })

  it('preserves text, no-connect, bus and bus-entry geometry extensions', () => {
    const a = device('J1', 100, 100, [port('1'), port('2', 'right')])
    const b = device('J2', 220, 160, [port('1'), port('2', 'right')])
    const source = doc({
      devices: [a, b],
      wires: [wire('D0', a, '1', b, '1'), wire('D1', a, '2', b, '2')],
      kicadAnnotations: [
        {
          id: 'note',
          kind: 'text',
          sheetId: 'S1',
          x: 100,
          y: 70,
          text: '"quoted"\nnote',
          angle: 0,
        },
        { id: 'nc', kind: 'no_connect', sheetId: 'S1', x: 340, y: 100 },
      ],
      kicadBuses: [
        {
          id: 'B1',
          sheetId: 'S1',
          points: [
            { x: 100, y: 200 },
            { x: 300, y: 200 },
            { x: 300, y: 240 },
          ],
          label: 'D[0..1]',
          labelPosition: { x: 250, y: 190 },
        },
      ],
      kicadBusEntries: [
        { id: 'E1', sheetId: 'S1', start: { x: 140, y: 200 }, end: { x: 140, y: 180 } },
      ],
    }) as KicadSchematicDocument
    const exported = exportKicadSchematic(source)
    expect(exported.text).toContain('(text "\\"quoted\\"\\nnote"')
    expect(exported.text).toContain('"\\"quoted\\"\\nnote"')
    expect(exported.text).toContain('(no_connect (at 48 6)')
    expect(exported.text).toContain('(bus (at 0 26) (size 40 0)')
    expect(exported.text).toContain('(bus_entry (at 8 26) (size 0 -4)')
    expect(exported.text).toContain('(property "Elecanvs Buses"')
    expect(exported.stats.buses).toBe(1)
    expect(exported.stats.busEntries).toBe(1)
    const imported = importKicadSchematic(exported.text)
    expect(imported.extensions?.annotations).toHaveLength(2)
    expect(imported.extensions?.annotations.find((item) => item.kind === 'text')).toMatchObject({
      kind: 'text',
      text: '"quoted"\nnote',
      x: 100,
      y: 70,
    })
    expect(imported.extensions?.buses).toEqual(source.kicadBuses)
    expect((exported.text.match(/\(bus \(at /g) ?? []).length).toBe(2)
    expect(imported.extensions?.busEntries).toEqual([
      { ...source.kicadBusEntries?.[0], id: expect.any(String) },
    ])
    expect(endpoints(imported.document)).toEqual(endpoints(source))
    const reexported = importKicadSchematic(
      exportKicadSchematic(imported.document, imported.extensions).text,
    )
    expect(reexported.extensions?.buses).toEqual(source.kicadBuses)
  })

  it('exports mil coordinates and emits a warning when includeBuses is false', () => {
    const source = doc({
      devices: [device('R1', 25.4, 25.4)],
      kicadBuses: [
        {
          id: 'B1',
          sheetId: 'S1',
          points: [
            { x: 0, y: 0 },
            { x: 25.4, y: 0 },
          ],
        },
      ],
    })
    const result = exportKicadSchematic(source, { unit: 'mil' })
    expect(result.text).toContain('(at 514.96063 357.480315 0)')
    expect(result.text).toContain('(pin passive line (at -314.96063 0 0) (length 2.54)')
    expect(result.warnings.some((warning) => warning.includes('KiCad 原生'))).toBe(true)
    const withoutBuses = exportKicadSchematic(source, { includeBuses: false })
    expect(withoutBuses.warnings.some((warning) => warning.includes('includeBuses=false'))).toBe(
      true,
    )
    expect(withoutBuses.text).not.toContain('(bus (at')
  })

  it('round-trips hierarchical sheets and hierarchical labels across files', () => {
    const block = device('SHT1', 100, 100, [port('IN'), port('OUT', 'right')])
    block.symbolId = 'functional_module'
    block.name = 'Child'
    block.childSheetId = 'CHILD'
    block.sheetId = 'ROOT'
    block.meta = { kicadSheetFile: 'Child.kicad_sch' }
    const c1 = device('C1', 100, 100)
    const c2 = device('C2', 220, 100)
    const r1 = device('R1', 100, 240)
    const ifaceIn: Device = {
      ...device('IF_IN', 100, 100),
      tag: 'IF_SHT1_IN',
      sheetId: 'CHILD',
      ports: [port('1', 'left')],
      meta: { sheetInterface: true, interfacePortId: 'IN', parentDeviceId: block.id },
    }
    const ifaceOut: Device = {
      ...device('IF_OUT', 220, 100),
      tag: 'IF_SHT1_OUT',
      sheetId: 'CHILD',
      ports: [port('1', 'left')],
      meta: { sheetInterface: true, interfacePortId: 'OUT', parentDeviceId: block.id },
    }
    c1.sheetId = 'CHILD'
    c2.sheetId = 'CHILD'
    const source = doc({
      sheets: [
        { id: 'ROOT', name: 'Root' },
        { id: 'CHILD', name: 'Child', parentSheetId: 'ROOT' },
      ],
      devices: [block, r1, c1, c2, ifaceIn, ifaceOut],
      wires: [
        { ...wire('IN_NET', c1, '1', c1, '2', 'IN_NET'), sheetId: 'CHILD' },
        { ...wire('OUT_NET', c2, '1', c2, '2', 'OUT_NET'), sheetId: 'CHILD' },
        { ...wire('IF_IN_LINK', ifaceIn, '1', c1, '1'), sheetId: 'CHILD' },
        { ...wire('IF_OUT_LINK', ifaceOut, '1', c2, '1'), sheetId: 'CHILD' },
      ],
    })
    const exported = exportKicadSchematic(source)
    expect(Object.keys(exported.files).sort()).toEqual(['Child.kicad_sch', 'Root.kicad_sch'])
    expect(exported.files['Root.kicad_sch'], JSON.stringify(exported.files)).toContain(
      '(pin "IN" bidirectional',
    )
    expect(exported.files['Root.kicad_sch']).toContain('(property "Sheetname" "Child")')
    expect(exported.files['Root.kicad_sch']).toContain('(property "Sheetfile" "Child.kicad_sch")')
    expect(exported.files['Child.kicad_sch']).toContain('(hierarchical_label "IN" (at 0 4 180)')
    expect(exported.files['Child.kicad_sch']).toContain('(hierarchical_label "OUT"')
    const imported = importKicadSchematic(exported.text, { sheetFiles: exported.files })
    expect(imported.document.sheets, JSON.stringify(imported.warnings)).toHaveLength(2)
    expect(
      imported.document.devices
        .filter((item) => item.meta?.sheetInterface !== true)
        .map((item) => item.tag)
        .sort(),
    ).toEqual(['C1', 'C2', 'R1', 'SHT1'])
    expect(imported.document.devices.find((item) => item.tag === 'SHT1')?.childSheetId).toBe('S2')
    expect(
      imported.document.devices
        .find((item) => item.tag === 'SHT1')
        ?.ports.map((item) => item.id)
        .sort(),
    ).toEqual(['IN', 'OUT'])
    const childRoot = imported.document.devices.find((item) => item.meta?.sheetInterface === true)
    expect(childRoot?.name).toBe('SHT1.IN')
    expect(endpoints(imported.document)).toEqual(endpoints(source))
    const graph = buildConnectivityGraph(imported.document)
    const rtC1 = imported.document.devices.find((item) => item.tag === 'C1')!
    const rtC2 = imported.document.devices.find((item) => item.tag === 'C2')!
    const rtBlock = imported.document.devices.find((item) => item.tag === 'SHT1')!
    const bindings = resolveSubdiagramPortBindings(imported.document).bindings
    expect(imported.document.wires.filter((wire) => wire.id.startsWith('w_iface_'))).toHaveLength(2)
    expect(bindings).toHaveLength(2)
    expect(bindings.every((binding) => binding.parentDeviceId === rtBlock.id)).toBe(true)
    expect(
      graph.edges.filter((edge) => edge.kind === 'hierarchy').every((edge) => edge.valid),
    ).toBe(true)
    expect(
      bindings.map(
        (binding) =>
          imported.document.devices.find((item) => item.id === binding.interfaceDeviceId)?.name,
      ),
    ).toEqual(['SHT1.IN', 'SHT1.OUT'])
    const parentComponent = graph.components.find((component) =>
      component.portKeys.includes(`${rtBlock.id}:IN`),
    )!
    expect(parentComponent.portKeys).toContain(`${rtC1.id}:1`)
    expect(graph.portToComponentId[`${rtC1.id}:1`]).toBe(
      graph.portToComponentId[`${rtBlock.id}:IN`],
    )
    expect(graph.portToComponentId[`${rtC2.id}:1`]).toBe(
      graph.portToComponentId[`${rtBlock.id}:OUT`],
    )
    expect(graph.portToComponentId[`${rtC1.id}:1`]).not.toBe(
      graph.portToComponentId[`${rtC2.id}:1`],
    )
  })

  it('round-trips a PowerBus with tap points without creating a phantom device', () => {
    const a = device('R1', 100, 160)
    const bus: PowerBus = {
      id: 'PB1',
      tag: '24V',
      name: '24 VDC',
      conductors: ['24V'],
      signalType: 'power',
      x: 220,
      y: 80,
      width: 80,
      height: 80,
      ports: [port('24V', 'left'), port('0V', 'right')],
    }
    const source = doc({
      devices: [a],
      powerBuses: [bus],
      wires: [wire('PWR', a, '1', bus, '24V')],
    })
    const exported = exportKicadSchematic(source).text
    const result = importKicadSchematic(exported)
    const imported = result.document
    expect(imported.devices).toHaveLength(1)
    expect(imported.powerBuses).toHaveLength(1)
    expect(imported.powerBuses?.[0].tag).toBe('24V')
    expect(endpoints(imported)).toEqual(endpoints(source))
  })

  it('warns about wires with remote endpoints or cross-sheet routes instead of emitting invalid endpoints', () => {
    const block = device('SHT1', 100, 100)
    block.childSheetId = 'CHILD'
    const remote = device('C1', 100, 100)
    remote.sheetId = 'CHILD'
    const source = doc({
      sheets: [
        { id: 'ROOT', name: 'Root' },
        { id: 'CHILD', name: 'Child' },
      ],
      devices: [block, remote],
      wires: [wire('X', block, '1', remote, '1')],
    })
    const result = exportKicadSchematic(source, { sheetId: 'ROOT' })
    expect(result.warnings.some((warning) => warning.includes('跨图或找不到对端端口'))).toBe(true)
    expect(result.text).not.toContain('(wire (pts')
  })
})
