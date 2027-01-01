import { describe, expect, it } from 'vitest'
import type { ElecanvsDocument } from '@elecanvs/ir'
import { computeWireNumberPlan, createDefaultWireNumberDraft } from './WireNumberDialog.js'

function makeDoc(): ElecanvsDocument {
  return {
    schemaVersion: '0.1.0',
    id: 'wn-dialog-test',
    title: 'WireNum',
    domain: 'robotics-harness',
    standard: 'GB/T 4728',
    metadata: {},
    sheets: [
      { id: 'S1', name: 'Control' },
      { id: 'S2', name: 'Field' },
    ],
    devices: [
      {
        id: 'd1',
        tag: 'U1',
        name: 'Controller',
        symbolId: 'generic_component',
        category: 'control',
        sheetId: 'S1',
        x: 0,
        y: 0,
        width: 60,
        height: 60,
        ports: [
          { id: '1', label: '1', side: 'right', offset: 0.5, electricalType: 'generic' },
          { id: '2', label: '2', side: 'right', offset: 0.8, electricalType: 'generic' },
        ],
      },
      {
        id: 'd2',
        tag: 'S1',
        name: 'Sensor',
        symbolId: 'generic_component',
        category: 'sensor',
        sheetId: 'S2',
        x: 200,
        y: 0,
        width: 60,
        height: 60,
        ports: [
          { id: '1', label: '1', side: 'left', offset: 0.5, electricalType: 'generic' },
          { id: '2', label: '2', side: 'left', offset: 0.8, electricalType: 'generic' },
        ],
      },
    ],
    wires: [
      {
        id: 'w1',
        label: '',
        signalType: 'power_24v',
        source: { deviceId: 'd1', portId: '1' },
        target: { deviceId: 'd1', portId: '2' },
      },
      {
        id: 'w2',
        label: 'OLD-1',
        signalType: 'rs485',
        source: { deviceId: 'd2', portId: '1' },
        target: { deviceId: 'd2', portId: '2' },
      },
    ],
    nets: [],
    groups: [],
    harnesses: [],
  }
}

describe('WireNumberDialog helpers', () => {
  it('preserves explicit labels by default and applies custom prefixes', () => {
    const doc = makeDoc()
    const draft = createDefaultWireNumberDraft()
    const initial = computeWireNumberPlan(doc, draft, 'S1')
    expect(initial.changes).toHaveLength(1)
    expect(initial.changes[0].newLabel).toBe('P24-01')

    const custom = computeWireNumberPlan(
      doc,
      {
        ...draft,
        preserveExisting: false,
        startIndex: 5,
        digits: 3,
        prefixOverrides: { rs485: 'COM' },
      },
      'S1',
    )
    const byId = new Map(custom.changes.map((c) => [c.wireId, c.newLabel]))
    expect(byId.get('w1')).toBe('P24-005')
    expect(byId.get('w2')).toBe('COM-005')
  })

  it('scopes renumbering to the active sheet when requested', () => {
    const doc = makeDoc()
    const draft = {
      ...createDefaultWireNumberDraft(),
      scope: 'sheet' as const,
      preserveExisting: false,
    }
    const plan = computeWireNumberPlan(doc, draft, 'S1')
    expect(plan.changes.map((c) => c.wireId)).toEqual(['w1'])
  })
})
