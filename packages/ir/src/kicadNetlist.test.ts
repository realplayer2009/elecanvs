import { describe, expect, it } from 'vitest'
import { exportKicadNetlist } from './kicadNetlist.js'
import { buildNetlist } from './netlist.js'
import type { Device, DevicePort, ElecanvsDocument, ElectricalType, Wire } from './types.js'

type SExpr = string | SExpr[]

function parseSExpr(source: string): SExpr[] {
  const tokens = source.match(/\(|\)|"(?:\\.|[^"\\])*"|[^\s()]+/g) ?? []
  let cursor = 0
  const parseValue = (): SExpr => {
    const token = tokens[cursor++]
    if (token === undefined) throw new Error('Unexpected end of S-expression')
    if (token === '(') {
      const list: SExpr[] = []
      while (tokens[cursor] !== ')') {
        if (tokens[cursor] === undefined) throw new Error('Unclosed S-expression')
        list.push(parseValue())
      }
      cursor += 1
      return list
    }
    if (token === ')') throw new Error('Unexpected closing parenthesis')
    if (token.startsWith('"')) return JSON.parse(token) as string
    return token
  }
  const result: SExpr[] = []
  while (cursor < tokens.length) result.push(parseValue())
  return result
}

function asList(node: SExpr | undefined): SExpr[] {
  expect(Array.isArray(node)).toBe(true)
  return node as SExpr[]
}

function child(parent: SExpr, name: string): SExpr {
  const found = asList(parent).find((node) => Array.isArray(node) && node[0] === name)
  if (found === undefined) throw new Error(`Missing S-expression child: ${name}`)
  return found
}

function children(parent: SExpr, name: string): SExpr[][] {
  return asList(parent)
    .filter((node): node is SExpr[] => Array.isArray(node) && node[0] === name)
    .map(asList)
}

function text(node: SExpr): string {
  expect(typeof node).toBe('string')
  return node as string
}

function childText(parent: SExpr, name: string): string {
  return text(asList(child(parent, name))[1])
}

function fieldValue(component: SExpr, name: string): string {
  const field = children(child(component, 'fields'), 'field').find(
    (candidate) => childText(candidate, 'name') === name,
  )
  if (!field) throw new Error(`Missing field: ${name}`)
  return childText(field, 'value')
}

function makePort(id: string, overrides: Partial<DevicePort> = {}): DevicePort {
  return {
    id,
    label: id,
    side: 'left',
    offset: 0.5,
    electricalType: 'generic',
    ...overrides,
  }
}

function makeDevice(id: string, tag: string, overrides: Partial<Device> = {}): Device {
  return {
    id,
    tag,
    symbolId: 'generic_component',
    name: tag,
    category: 'generic',
    width: 80,
    height: 40,
    x: 0,
    y: 0,
    ports: [makePort('1')],
    ...overrides,
  }
}

function makeWire(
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

function makeDoc(overrides: Partial<ElecanvsDocument> = {}): ElecanvsDocument {
  return {
    schemaVersion: '0.1.0',
    id: 'kicad-test',
    title: 'KiCad export test',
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

function parseExport(doc: ElecanvsDocument): {
  root: SExpr[]
  components: SExpr[][]
  nets: SExpr[][]
} {
  const parsed = parseSExpr(exportKicadNetlist(doc, { date: '2026-12-24T00:00:00.000Z' }))
  expect(parsed).toHaveLength(1)
  const root = asList(parsed[0])
  expect(root[0]).toBe('export')
  expect(asList(child(root, 'version'))).toEqual(['version', 'E'])
  return {
    root,
    components: children(child(root, 'components'), 'comp'),
    nets: children(child(root, 'nets'), 'net'),
  }
}

describe('exportKicadNetlist', () => {
  it('exports a two-device wire as one net with matching component refs', () => {
    const qf1 = makeDevice('qf1', 'QF1', {
      symbolId: 'breaker_qf',
      name: '断路器',
      ports: [makePort('1', { electricalType: 'power_pos' })],
    })
    const qf2 = makeDevice('qf2', 'QF2', {
      name: '负载',
      ports: [makePort('2', { electricalType: 'power_neg', pinNumber: 'A2' })],
    })
    const wire = makeWire('w1', qf1, '1', qf2, '2')
    wire.label = '+24V'
    wire.netId = 'n1'
    const doc = makeDoc({
      devices: [qf2, qf1],
      wires: [wire],
      nets: [{ id: 'n1', name: '+24V', signalType: 'dc_control' }],
    })

    const { root, components, nets } = parseExport(doc)
    expect(asList(child(root, 'version'))).toEqual(['version', 'E'])
    expect(components.map((component) => childText(component, 'ref'))).toEqual(['QF1', 'QF2'])
    expect(nets).toHaveLength(1)
    expect(childText(nets[0], 'code')).toBe('1')
    expect(childText(nets[0], 'name')).toBe('+24V')
    expect(
      children(nets[0], 'node').map((node) => [childText(node, 'ref'), childText(node, 'pin')]),
    ).toEqual([
      ['QF1', '1'],
      ['QF2', 'A2'],
    ])
    expect(childText(child(nets[0], 'node'), 'pinfunction')).toBe('1')
    expect(childText(child(nets[0], 'node'), 'pintype')).toBe('power_out')
    expect(childText(child(components[0], 'libsource'), 'part')).toBe('breaker_qf')
    expect(childText(components[0], 'value')).toBe('断路器')
  })

  it('sorts multiple nets by name and assigns stable sequential codes', () => {
    const ports = ['1', '2', '3']
    const a = makeDevice('a', 'QF10', { ports: ports.map((id) => makePort(id)) })
    const b = makeDevice('b', 'QF2', { ports: ports.map((id) => makePort(id)) })
    const wires: Wire[] = []
    const nets: ElecanvsDocument['nets'] = []
    const names = ['Z_NET', '+24V', 'A411']
    names.forEach((name, index) => {
      const wire = makeWire(`w${index}`, a, ports[index], b, ports[index])
      wire.netId = `n${index}`
      wire.label = name
      wires.push(wire)
      nets.push({ id: `n${index}`, name, signalType: 'generic' })
    })
    const { nets: exportedNets } = parseExport(makeDoc({ devices: [a, b], wires, nets }))

    expect(exportedNets.map((net) => childText(net, 'name'))).toEqual(['+24V', 'A411', 'Z_NET'])
    expect(exportedNets.map((net) => childText(net, 'code'))).toEqual(['1', '2', '3'])
    expect(exportedNets.every((net) => children(net, 'node').length === 2)).toBe(true)
  })

  it('maps every IR electrical type and prefers pinNumber over the port id', () => {
    const expected: Record<ElectricalType, string> = {
      power_pos: 'power_out',
      power_neg: 'power_in',
      ac_phase: 'power_out',
      ac_neutral: 'power_in',
      ct_s1: 'passive',
      ct_s2: 'passive',
      vt_sec: 'passive',
      coil: 'passive',
      contact_no: 'passive',
      contact_nc: 'passive',
      signal_io: 'bidirectional',
      can_h: 'bidirectional',
      can_l: 'bidirectional',
      ethercat: 'bidirectional',
      rs485: 'bidirectional',
      shield: 'passive',
      ground: 'power_in',
      terminal: 'passive',
      generic: 'passive',
    }
    const types = Object.keys(expected) as ElectricalType[]
    const device = makeDevice('u1', 'U1', {
      ports: types.map((type, index) =>
        makePort(`p${index}`, {
          electricalType: type,
          ...(index === 0 ? { pinNumber: '42', label: '~' } : {}),
        }),
      ),
    })
    const { nets } = parseExport(makeDoc({ devices: [device] }))
    const nodes = nets.map((net) => children(net, 'node')[0])
    expect(nodes).toHaveLength(types.length)
    const nodesByPin = new Map(nodes.map((node) => [childText(node, 'pin'), node]))

    types.forEach((type, index) => {
      const pin = index === 0 ? '42' : `p${index}`
      const node = nodesByPin.get(pin)!
      expect(childText(node, 'pin')).toBe(pin)
      expect(childText(node, 'pintype')).toBe(expected[type])
      expect(childText(node, 'pinfunction')).toBe(index === 0 ? pin : pin)
    })
  })

  it('skips annotation and portless devices while retaining terminal blocks', () => {
    const annotation = makeDevice('note', 'NOTE', {
      itemKind: 'annotation',
      ports: [makePort('1')],
    })
    const groupBox = makeDevice('box', 'BOX', { symbolId: 'group_box', ports: [] })
    const crossSheet = makeDevice('ref', 'REF', { symbolId: 'cross_sheet_reference', ports: [] })
    const terminal = makeDevice('x1', 'X1', {
      symbolId: 'terminal_block',
      ports: [makePort('1', { electricalType: 'terminal' })],
    })
    const { components, nets } = parseExport(
      makeDoc({ devices: [annotation, groupBox, crossSheet, terminal] }),
    )

    expect(components.map((component) => childText(component, 'ref'))).toEqual(['X1'])
    expect(nets).toHaveLength(1)
    expect(childText(children(nets[0], 'node')[0], 'ref')).toBe('X1')
  })

  it('exports footprint/datasheet metadata and uses safe defaults', () => {
    const configured = makeDevice('a', 'A1', {
      name: '',
      spec: 'DC24V',
      meta: { footprint: 'Library:Footprint', datasheet: 'https://example.test/a.pdf' },
    })
    const defaults = makeDevice('b', 'B1', {
      name: '默认元件',
      meta: { footprint: 123, datasheet: false },
    })
    const { components } = parseExport(makeDoc({ devices: [defaults, configured] }))

    expect(childText(components[0], 'value')).toBe('A1')
    expect(childText(components[0], 'footprint')).toBe('Library:Footprint')
    expect(childText(components[0], 'datasheet')).toBe('https://example.test/a.pdf')
    expect(fieldValue(components[0], 'Footprint')).toBe('Library:Footprint')
    expect(childText(components[0], 'description')).toBe('DC24V')
    expect(childText(components[1], 'footprint')).toBe('')
    expect(childText(components[1], 'datasheet')).toBe('')
    expect(fieldValue(components[1], 'Footprint')).toBe('')
    expect(childText(components[1], 'description')).toBe('默认元件')
    for (const component of components) {
      expect(asList(child(child(component, 'sheetpath'), 'names'))).toEqual(['names', '/'])
      expect(asList(child(child(component, 'sheetpath'), 'tstamps'))).toEqual(['tstamps', '/'])
      expect(childText(component, 'tstamps')).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
      )
    }
  })

  it('escapes quotes, backslashes, newlines and tabs without breaking S-expressions', () => {
    const name = '断路器 "A"\n第二行\tend\\'
    const spec = 'Spec\n"quoted"\\path'
    const netName = '+24V"\\\nNEXT'
    const pinLabel = 'A"\\\n\tZ'
    const device = makeDevice('a', 'QF1', {
      name,
      spec,
      ports: [makePort('p', { label: pinLabel, pinNumber: '1' })],
    })
    const peer = makeDevice('b', 'QF2')
    const wire = makeWire('w', device, 'p', peer, '1')
    wire.netId = 'n'
    wire.label = netName
    const doc = makeDoc({
      devices: [device, peer],
      wires: [wire],
      nets: [{ id: 'n', name: netName, signalType: 'generic' }],
    })

    const output = exportKicadNetlist(doc, { date: '2026-12-24T00:00:00.000Z' })
    const parsed = parseSExpr(output)
    const root = asList(parsed[0])
    const components = children(child(root, 'components'), 'comp')
    const nets = children(child(root, 'nets'), 'net')
    expect(childText(components[0], 'value')).toBe(name)
    expect(childText(components[0], 'description')).toBe(spec)
    expect(childText(nets[0], 'name')).toBe(netName)
    expect(childText(children(nets[0], 'node')[0], 'pinfunction')).toBe(pinLabel)
    expect(output).toContain('\\"A\\"')
    expect(output).toContain('\\n第二行\\tend\\\\')
    expect(output).not.toContain(name)
  })

  it('is byte-for-byte deterministic with a fixed date and stable timestamps', () => {
    const a = makeDevice('a', 'QF1')
    const b = makeDevice('b', 'QF2')
    const doc = makeDoc({ devices: [b, a], wires: [makeWire('w', a, '1', b, '1')] })
    const options = { date: '2026-12-24T00:00:00.000Z', source: 'test', tool: 'test-tool' }
    const first = exportKicadNetlist(doc, options)
    const second = exportKicadNetlist(doc, options)

    expect(first).toBe(second)
    expect(first).toContain('(source "test")')
    expect(first).toContain('(tool "test-tool")')
    const reordered = makeDoc({ ...doc, devices: [a, b] })
    expect(exportKicadNetlist(reordered, options)).toBe(first)
  })

  it('disambiguates duplicate tags by id and uses the same refs in components and nodes', () => {
    const a = makeDevice('a', 'QF1')
    const b = makeDevice('b', 'QF1')
    const c = makeDevice('c', 'QF1')
    const { components, nets } = parseExport(
      makeDoc({ devices: [c, b, a], wires: [makeWire('w', a, '1', b, '1')] }),
    )

    expect(components.map((component) => childText(component, 'ref'))).toEqual([
      'QF1',
      'QF1_2',
      'QF1_3',
    ])
    const connectedNet = nets.find((net) => children(net, 'node').length === 2)!
    expect(children(connectedNet, 'node').map((node) => childText(node, 'ref'))).toEqual([
      'QF1',
      'QF1_2',
    ])
  })

  it('flattens hierarchical cross-sheet nets consistently with buildNetlist', () => {
    const src = makeDevice('src', 'G1', {
      sheetId: 'Overview',
      ports: [makePort('OUT', { label: 'VCC' })],
    })
    const block = makeDevice('blk', 'U_CAB', {
      sheetId: 'Overview',
      childSheetId: 'Cabinet',
      ports: [makePort('P_VCC', { label: 'VCC' })],
    })
    const cabinetInterface = makeDevice('if_cab', 'X_CAB', {
      sheetId: 'Cabinet',
      symbolId: 'terminal_block',
      ports: [makePort('1', { label: 'VCC', electricalType: 'terminal' })],
      meta: { interfacePortId: 'P_VCC', parentDeviceId: 'blk' },
    })
    const nestedBlock = makeDevice('blk_tmp', 'U_TMP', {
      sheetId: 'Cabinet',
      childSheetId: 'Temp',
      ports: [makePort('VIN', { label: 'VIN' })],
    })
    const tempInterface = makeDevice('if_tmp', 'X_TMP', {
      sheetId: 'Temp',
      symbolId: 'terminal_block',
      ports: [makePort('1', { label: 'VIN', electricalType: 'terminal' })],
      meta: { interfacePortId: 'VIN' },
    })
    const load = makeDevice('load', 'R1', {
      sheetId: 'Temp',
      ports: [makePort('1', { label: 'VIN' })],
    })
    const wires = [
      makeWire('w1', src, 'OUT', block, 'P_VCC'),
      makeWire('w2', cabinetInterface, '1', nestedBlock, 'VIN'),
      makeWire('w3', tempInterface, '1', load, '1'),
    ]
    wires.forEach((wire) => {
      wire.netId = 'N_VCC'
    })
    const doc = makeDoc({
      sheets: [
        { id: 'Overview', name: 'Overview', sheetKind: 'overview' },
        { id: 'Cabinet', name: 'Cabinet', parentSheetId: 'Overview', sheetKind: 'subdiagram' },
        { id: 'Temp', name: 'Temp', parentSheetId: 'Cabinet', sheetKind: 'subdiagram' },
      ],
      devices: [src, block, cabinetInterface, nestedBlock, tempInterface, load],
      wires,
      nets: [{ id: 'N_VCC', name: '24V_MAIN', signalType: 'dc_control' }],
    })

    const expected = buildNetlist(doc)
    expect(expected.nets).toHaveLength(1)
    expect(expected.nets[0].isCrossSheet).toBe(true)
    expect(expected.nets[0].ports).toHaveLength(6)
    const { components, nets } = parseExport(doc)
    expect(components).toHaveLength(6)
    expect(nets).toHaveLength(1)
    expect(
      children(nets[0], 'node')
        .map((node) => `${childText(node, 'ref')}:${childText(node, 'pin')}`)
        .sort(),
    ).toEqual(expected.nets[0].ports.map((port) => `${port.tag}:${port.portId}`).sort())
  })

  it('merges terminal-strip bridges into the same net as buildNetlist', () => {
    const terminal = makeDevice('x1', 'X1', {
      symbolId: 'terminal_block',
      ports: [
        makePort('1L', { electricalType: 'terminal' }),
        makePort('1R', { electricalType: 'terminal' }),
        makePort('2L', { electricalType: 'terminal' }),
        makePort('2R', { electricalType: 'terminal' }),
      ],
      bridges: [{ fromPortId: '1L', toPortId: '2R', kind: 'shorting_bar', groupId: 'g1' }],
    })
    const a = makeDevice('a', 'A1')
    const b = makeDevice('b', 'B1')
    const doc = makeDoc({
      devices: [terminal, a, b],
      wires: [makeWire('w1', terminal, '1L', a, '1'), makeWire('w2', terminal, '2R', b, '1')],
    })
    const expected = buildNetlist(doc)
    expect(expected.nets).toHaveLength(1)
    expect(expected.nets[0].ports).toHaveLength(6)

    const { nets } = parseExport(doc)
    expect(nets).toHaveLength(1)
    const mergedNet = nets[0]
    expect(
      children(mergedNet, 'node').map(
        (node) => `${childText(node, 'ref')}:${childText(node, 'pin')}`,
      ),
    ).toEqual(['A1:1', 'B1:1', 'X1:1L', 'X1:1R', 'X1:2L', 'X1:2R'])
  })

  it('exports connected power buses as components so node refs remain resolvable', () => {
    const load = makeDevice('m1', 'M1', { ports: [makePort('L1')] })
    const doc = makeDoc({
      devices: [load],
      powerBuses: [
        {
          id: 'wb1',
          tag: 'WB1',
          name: '外部配电母线',
          conductors: ['L1', 'N'],
          signalType: 'ac_power',
          x: 0,
          y: 0,
          width: 100,
          height: 30,
          ports: [
            makePort('L1', { electricalType: 'ac_phase' }),
            makePort('N', { electricalType: 'ac_neutral' }),
          ],
        },
      ],
      wires: [],
    })
    doc.wires = [
      {
        id: 'w1',
        label: 'L1',
        source: { deviceId: 'wb1', portId: 'L1' },
        target: { deviceId: 'm1', portId: 'L1' },
        signalType: 'ac_power',
      },
    ]
    const { components, nets } = parseExport(doc)
    expect(components.map((component) => childText(component, 'ref'))).toEqual(['M1', 'WB1'])
    expect(childText(child(components[1], 'libsource'), 'part')).toBe('power_bus')
    const connected = nets.find((net) => children(net, 'node').length === 2)!
    expect(children(connected, 'node').map((node) => childText(node, 'ref'))).toEqual(['M1', 'WB1'])
    expect(children(connected, 'node').map((node) => childText(node, 'pintype'))).toEqual([
      'passive',
      'power_out',
    ])
  })

  it('emits a valid empty skeleton for an empty document', () => {
    const output = exportKicadNetlist(makeDoc(), { date: '2026-12-24T00:00:00.000Z' })
    const parsed = parseSExpr(output)
    expect(parsed).toHaveLength(1)
    const root = asList(parsed[0])
    expect(children(child(root, 'components'), 'comp')).toEqual([])
    expect(children(child(root, 'nets'), 'net')).toEqual([])
    expect(childText(child(child(root, 'design'), 'sheet'), 'name')).toBe('/')
    expect(output).toContain('(date "2026-12-24T00:00:00.000Z")')
    expect(output.endsWith('\n')).toBe(true)
  })

  it('maps hierarchical sheets to KiCad sheet paths, tstamps and sheetfiles', () => {
    const rootDevice = makeDevice('r1', 'R1', { sheetId: 'root', ports: [makePort('1')] })
    const powerBlock = makeDevice('blk_power', 'U_POWER', {
      sheetId: 'root',
      childSheetId: 'power-sheet',
      meta: { kicadSheetFile: 'power.kicad_sch' },
    })
    const powerDevice = makeDevice('r2', 'R2', {
      sheetId: 'power-sheet',
      ports: [makePort('1')],
    })
    const driverBlock = makeDevice('blk_driver', 'U_DRIVER', {
      sheetId: 'power-sheet',
      childSheetId: 'driver-sheet',
      meta: { kicadSheetFile: 'driver.kicad_sch' },
    })
    const driverDevice = makeDevice('r3', 'R3', {
      sheetId: 'driver-sheet',
      ports: [makePort('1')],
    })
    const driverLoad = makeDevice('r4', 'R4', {
      sheetId: 'driver-sheet',
      ports: [makePort('1')],
    })
    const doc = makeDoc({
      sheets: [
        { id: 'root', name: 'Root' },
        { id: 'power-sheet', name: 'Power', parentSheetId: 'root', folioNumber: '10' },
        { id: 'driver-sheet', name: 'Driver', parentSheetId: 'power-sheet' },
      ],
      devices: [rootDevice, powerBlock, powerDevice, driverBlock, driverDevice, driverLoad],
      wires: [
        makeWire('w1', rootDevice, '1', powerBlock, '1'),
        makeWire('w2', powerDevice, '1', driverBlock, '1'),
        makeWire('w3', driverDevice, '1', driverLoad, '1'),
      ],
    })

    const { root, components } = parseExport(doc)
    const sheets = children(child(root, 'design'), 'sheet')
    expect(sheets.map((sheet) => childText(sheet, 'name'))).toEqual([
      '/',
      '/Power/',
      '/Power/Driver/',
    ])
    expect(sheets.map((sheet) => childText(sheet, 'number'))).toEqual(['1', '10', '3'])
    const tstamps = sheets.map((sheet) => childText(sheet, 'tstamps'))
    expect(tstamps[0]).toBe('/')
    expect(tstamps[1]).toMatch(/^\/[0-9a-f-]{36}\/$/)
    expect(tstamps[2].startsWith(tstamps[1])).toBe(true)
    expect(tstamps[2].slice(tstamps[1].length)).toMatch(/^[0-9a-f-]{36}\/$/)

    const byRef = new Map(components.map((component) => [childText(component, 'ref'), component]))
    const propertyValue = (component: SExpr, name: string): string => {
      const property = children(component, 'property').find(
        (candidate) => childText(candidate, 'name') === name,
      )
      if (!property) throw new Error(`Missing property: ${name}`)
      return childText(property, 'value')
    }
    expect(propertyValue(byRef.get('R1')!, 'Sheetname')).toBe('/')
    expect(propertyValue(byRef.get('R1')!, 'Sheetfile')).toBe('root.kicad_sch')
    expect(propertyValue(byRef.get('R2')!, 'Sheetname')).toBe('/Power/')
    expect(propertyValue(byRef.get('R2')!, 'Sheetfile')).toBe('power.kicad_sch')
    expect(propertyValue(byRef.get('R3')!, 'Sheetname')).toBe('/Power/Driver/')
    expect(propertyValue(byRef.get('R3')!, 'Sheetfile')).toBe('driver.kicad_sch')
    expect(propertyValue(byRef.get('R4')!, 'Sheetname')).toBe('/Power/Driver/')
    expect(propertyValue(byRef.get('U_POWER')!, 'Sheetname')).toBe('/')
    for (const [ref, index] of [
      ['R1', 0],
      ['R2', 1],
      ['R3', 2],
      ['R4', 2],
      ['U_POWER', 0],
    ] as const) {
      const sheetpath = child(byRef.get(ref)!, 'sheetpath')
      expect(asList(child(sheetpath, 'names'))).toEqual(['names', childText(sheets[index], 'name')])
      expect(asList(child(sheetpath, 'tstamps'))).toEqual(['tstamps', tstamps[index]])
    }
    expect(exportKicadNetlist(doc, { date: '2026-12-24T00:00:00.000Z' })).toBe(
      exportKicadNetlist(doc, { date: '2026-12-24T00:00:00.000Z' }),
    )
  })

  it('falls back to the sheet id for the sheetfile and supports additional root sheets', () => {
    const first = makeDevice('a', 'A1', { sheetId: 'root', ports: [makePort('1')] })
    const second = makeDevice('b', 'B1', { sheetId: 'backup-sheet', ports: [makePort('1')] })
    const doc = makeDoc({
      sheets: [
        { id: 'root', name: 'Root' },
        { id: 'backup-sheet', name: 'Backup' },
      ],
      devices: [first, second],
      wires: [makeWire('w1', first, '1', second, '1')],
    })
    const { root, components } = parseExport(doc)
    const sheets = children(child(root, 'design'), 'sheet')
    expect(sheets.map((sheet) => childText(sheet, 'name'))).toEqual(['/', '/Backup/'])
    expect(sheets.map((sheet) => childText(sheet, 'number'))).toEqual(['1', '2'])
    expect(childText(sheets[1], 'tstamps')).toMatch(/^\/[0-9a-f-]{36}\/$/)
    const propertyValue = (component: SExpr, name: string): string => {
      const property = children(component, 'property').find(
        (candidate) => childText(candidate, 'name') === name,
      )
      if (!property) throw new Error(`Missing property: ${name}`)
      return childText(property, 'value')
    }
    const byRef = new Map(components.map((component) => [childText(component, 'ref'), component]))
    expect(propertyValue(byRef.get('A1')!, 'Sheetname')).toBe('/')
    expect(propertyValue(byRef.get('A1')!, 'Sheetfile')).toBe('root.kicad_sch')
    expect(propertyValue(byRef.get('B1')!, 'Sheetname')).toBe('/Backup/')
    expect(propertyValue(byRef.get('B1')!, 'Sheetfile')).toBe('backup-sheet.kicad_sch')
  })

  it('keeps the legacy single-sheet netlist output byte for byte', () => {
    const device = makeDevice('r1', 'R1', { sheetId: 'sheet-1', ports: [makePort('1')] })
    const doc = makeDoc({
      sheets: [{ id: 'sheet-1', name: '主图' }],
      devices: [device],
    })
    const output = exportKicadNetlist(doc, { date: '2026-12-24T00:00:00.000Z' })
    expect(output).toContain('    (sheet (number "1") (name "/") (tstamps "/")))\n')
    expect(output).toContain('(property (name "Sheetfile") (value "/"))')
    expect(output).not.toContain('sheet-1.kicad_sch')
  })
})
