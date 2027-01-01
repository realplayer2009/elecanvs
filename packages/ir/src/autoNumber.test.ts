import { describe, expect, it } from 'vitest'
import { buildCrossReferenceIndex, planWireAutoNumbering } from './autoNumber.js'
import type { Device, ElecanvsDocument, Wire } from './types.js'

function makeDevice(
  id: string,
  tag: string,
  sheetId: string,
  x: number,
  y: number,
  ports: string[],
  crossRefGroup?: string,
): Device {
  return {
    id,
    tag,
    name: tag,
    symbolId: 'generic_component',
    category: 'control',
    sheetId,
    x,
    y,
    width: 60,
    height: 60,
    ...(crossRefGroup ? { crossRefGroup } : {}),
    ports: ports.map((portId, idx) => ({
      id: portId,
      label: portId,
      side: idx === 0 ? 'top' : 'bottom',
      offset: 0.5,
      electricalType: 'generic',
    })),
  }
}

function makeDoc(): ElecanvsDocument {
  const devices = [
    makeDevice('d1', 'KM1', 'S1', 0, 0, ['A1', 'A2'], 'KM1'),
    makeDevice('d2', 'KM1-NO', 'S2', 600, 400, ['13', '14'], 'KM1'),
    makeDevice('d3', 'SB1', 'S1', 200, 200, ['1', '2']),
    makeDevice('d4', 'HL1', 'S2', 100, 100, ['X1', 'X2']),
  ]
  const wires: Wire[] = [
    {
      id: 'w1',
      label: '',
      signalType: 'power_24v',
      source: { deviceId: 'd1', portId: 'A1' },
      target: { deviceId: 'd3', portId: '1' },
    },
    {
      id: 'w2',
      label: '',
      signalType: 'power_24v',
      source: { deviceId: 'd3', portId: '1' },
      target: { deviceId: 'd2', portId: '13' },
    },
    {
      id: 'w3',
      label: 'CUSTOM-9',
      signalType: 'dc_control',
      source: { deviceId: 'd1', portId: 'A2' },
      target: { deviceId: 'd4', portId: 'X1' },
    },
    {
      id: 'w4',
      label: 'W4',
      signalType: 'ground',
      source: { deviceId: 'd4', portId: 'X2' },
      target: { deviceId: 'd2', portId: '14' },
    },
  ]
  return {
    schemaVersion: '0.1.0',
    id: 'auto-num-doc',
    title: 'AutoNum',
    domain: 'robotics',
    standard: 'GB/T 4728',
    metadata: {},
    sheets: [
      { id: 'S1', name: 'Control' },
      { id: 'S2', name: 'Power' },
    ],
    devices,
    wires,
    nets: [],
    groups: [],
    harnesses: [],
  }
}

describe('planWireAutoNumbering', () => {
  it('assigns equal numbers to equipotential wires and preserves explicit labels by default', () => {
    const doc = makeDoc()
    const result = planWireAutoNumbering(doc, { scheme: 'signal-prefix', preserveExisting: true })
    const byId = new Map(result.document.wires.map((w) => [w.id, w.label]))
    expect(byId.get('w1')).toBe('P24-01')
    expect(byId.get('w2')).toBe('P24-01')
    expect(byId.get('w3')).toBe('CUSTOM-9')
    expect(byId.get('w4')).toBe('PE-01')
    expect(result.changes).toHaveLength(3)
  })

  it('supports potential and sheet-seq schemes with preserveExisting=false', () => {
    const doc = makeDoc()
    const potential = planWireAutoNumbering(doc, { scheme: 'potential', preserveExisting: false })
    expect(potential.document.wires[0].label).toMatch(/^N\d{3}$/)
    expect(potential.document.wires[0].label).toBe(potential.document.wires[1].label)

    const sheetSeq = planWireAutoNumbering(doc, { scheme: 'sheet-seq', preserveExisting: false })
    expect(sheetSeq.document.wires[0].label).toMatch(/^S[12]-\d{2}$/)
  })

  it('supports custom signal prefix overrides, startIndex, and digit width', () => {
    const doc = makeDoc()
    const result = planWireAutoNumbering(doc, {
      scheme: 'signal-prefix',
      preserveExisting: false,
      startIndex: 10,
      digits: 3,
      prefixOverrides: { power_24v: '24V', ground: 'GND' },
    })
    const byId = new Map(result.document.wires.map((w) => [w.id, w.label]))
    expect(byId.get('w1')).toBe('24V-010')
    expect(byId.get('w2')).toBe('24V-010')
    expect(byId.get('w4')).toBe('GND-010')
  })
})

describe('buildCrossReferenceIndex', () => {
  it('links devices in the same crossRefGroup with sheet zone coordinates', () => {
    const index = buildCrossReferenceIndex(makeDoc())
    expect(index.groups).toHaveLength(1)
    expect(index.groups[0].key).toBe('KM1')
    const partnersOfD1 = index.byDeviceId.get('d1') ?? []
    expect(partnersOfD1).toHaveLength(1)
    expect(partnersOfD1[0].deviceId).toBe('d2')
    expect(partnersOfD1[0].refText).toMatch(/^\/S2\.[A-F][1-8]$/)
    expect(index.zoneByDeviceId.get('d1')?.refText).toMatch(/^\/S1\.[A-F][1-8]$/)
  })
})
