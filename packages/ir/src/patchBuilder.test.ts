import { describe, expect, it } from 'vitest'
import {
  SAMPLE_10KV_SECONDARY,
  SAMPLE_CABINET_WIRING,
  SAMPLE_ROBOTICS_HARNESS,
  applyPatch,
  applyPatchAtomic,
  buildPatch,
} from './index.js'
import type { ElecanvsDocument, PatchOperation } from './index.js'

function makeDoc(): ElecanvsDocument {
  return {
    schemaVersion: '0.1.0',
    id: 'doc-1',
    title: '测试图',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    metadata: { author: 'Alice', project: 'P1' },
    sheets: [
      { id: 'S1', name: '主图' },
      { id: 'S2', name: '子图', parentSheetId: 'S1' },
    ],
    devices: [
      {
        id: 'd1',
        tag: 'QF1',
        symbolId: 'breaker',
        name: '断路器',
        category: '配电',
        width: 80,
        height: 50,
        x: 10,
        y: 20,
        sheetId: 'S1',
        ports: [{ id: '1', label: '1', side: 'left', offset: 0.5, electricalType: 'ac_phase' }],
      },
      {
        id: 'd2',
        tag: 'KM1',
        symbolId: 'contactor',
        name: '接触器',
        category: '控制',
        width: 70,
        height: 50,
        x: 120,
        y: 20,
        sheetId: 'S2',
        ports: [{ id: 'A1', label: 'A1', side: 'left', offset: 0.5, electricalType: 'coil' }],
      },
    ],
    groups: [{ id: 'g1', label: '分组', sheetId: 'S1', x: 0, y: 0, width: 200, height: 100 }],
    references: [
      {
        id: 'r1',
        sheetId: 'S1',
        targetSheetId: 'S2',
        signal: 'A1',
        x: 0,
        y: 120,
        width: 80,
        height: 30,
      },
    ],
    powerBuses: [
      {
        id: 'b1',
        tag: 'WB1',
        name: '母线',
        sheetId: 'S1',
        conductors: ['L1', 'N'],
        signalType: 'ac_power',
        x: 0,
        y: 160,
        width: 200,
        height: 30,
      },
    ],
    nets: [{ id: 'n1', name: 'L1', signalType: 'ac_power' }],
    wires: [
      {
        id: 'w1',
        label: '101',
        source: { deviceId: 'd1', portId: '1' },
        target: { deviceId: 'd2', portId: 'A1' },
        signalType: 'ac_power',
        harnessId: 'h1',
      },
    ],
    harnesses: [{ id: 'h1', tag: 'H1', wireIds: ['w1'] }],
  }
}

function expectTransform(from: ElecanvsDocument, to: ElecanvsDocument): PatchOperation[] {
  const ops = buildPatch(from, to)
  const result = applyPatchAtomic(from, ops)
  expect(result.errors).toEqual([])
  expect(result.document).toEqual(to)
  return ops
}

describe('update_document', () => {
  it('updates document fields and shallow-merges metadata without implicit revision writes', () => {
    const from = makeDoc()
    const result = applyPatch(from, [
      {
        op: 'update_document',
        changes: {
          title: '  新标题  ',
          domain: 'hybrid',
          standard: 'IEC 60617',
          metadata: { project: 'P2', revisionNumber: 3 },
        },
      },
    ])
    expect(result.errors).toEqual([])
    expect(result.document).toMatchObject({
      title: '  新标题  ',
      domain: 'hybrid',
      standard: 'IEC 60617',
      metadata: { author: 'Alice', project: 'P2', revisionNumber: 3 },
    })
    expect(result.document.metadata.updatedAt).toBeUndefined()
  })

  it('removes only metadata keys explicitly set to undefined', () => {
    const result = applyPatch(makeDoc(), [
      { op: 'update_document', changes: { metadata: { author: undefined } } },
    ])
    expect(result.errors).toEqual([])
    expect(result.document.metadata).toEqual({ project: 'P1' })
  })

  it('rejects invalid title, domain, standard and metadata with structured issues', () => {
    const invalidOps = [
      { op: 'update_document', changes: { title: '  ' } },
      { op: 'update_document', changes: { domain: 'invalid' } },
      { op: 'update_document', changes: { standard: 'DIN' } },
      { op: 'update_document', changes: { metadata: null } },
      { op: 'update_document', changes: { metadata: { revisionNumber: -1 } } },
      { op: 'update_document', changes: { metadata: { unknown: 'x' } } },
    ] as unknown as PatchOperation[]
    for (const op of invalidOps) {
      const result = applyPatchAtomic(makeDoc(), [op])
      expect(result.applied).toBe(0)
      expect(result.issues).toHaveLength(1)
      expect(result.issues[0]).toMatchObject({ code: 'MISSING_FIELD', op: 'update_document' })
      expect(result.issues[0].path).toMatch(/^changes\./)
    }
  })

  it('preserves unknown-operation and atomic rollback behavior', () => {
    const doc = makeDoc()
    const unknown = applyPatch(doc, [{ op: 'future_op' } as unknown as PatchOperation])
    expect(unknown.issues[0].code).toBe('UNKNOWN_OPERATION')
    const atomic = applyPatchAtomic(doc, [
      { op: 'update_document', changes: { title: '不会保留' } },
      { op: 'remove_device', id: 'missing' },
    ])
    expect(atomic.applied).toBe(0)
    expect(atomic.document).toBe(doc)
    expect(atomic.document.title).toBe('测试图')
  })
})

describe('buildPatch', () => {
  it('returns no operations for identical real samples', () => {
    for (const sample of [SAMPLE_10KV_SECONDARY, SAMPLE_ROBOTICS_HARNESS, SAMPLE_CABINET_WIRING]) {
      expect(buildPatch(sample, structuredClone(sample))).toEqual([])
    }
  })

  it('emits only changed document and metadata fields', () => {
    const from = makeDoc()
    const to = structuredClone(from)
    to.title = '新标题'
    to.domain = 'robotics-harness'
    to.standard = 'CUSTOM'
    to.metadata.project = 'P2'
    delete to.metadata.author
    const ops = expectTransform(from, to)
    expect(ops).toEqual([
      {
        op: 'update_document',
        changes: {
          title: '新标题',
          domain: 'robotics-harness',
          standard: 'CUSTOM',
          metadata: { author: undefined, project: 'P2' },
        },
      },
    ])
  })

  it('keeps target metadata unchanged for entity-only edits', () => {
    const from = makeDoc()
    const to = structuredClone(from)
    to.devices[0].x += 10
    const ops = expectTransform(from, to)
    expect(ops.map((op) => op.op)).toEqual(['update_device', 'update_document'])
    expect(ops[1]).toEqual({ op: 'update_document', changes: {} })
  })

  it('adds parent sheets before children and all wire endpoints before wires', () => {
    const from = makeDoc()
    const to = structuredClone(from)
    to.sheets!.push(
      { id: 'S3', name: '三层', parentSheetId: 'S2' },
      { id: 'S4', name: '四层', parentSheetId: 'S3' },
    )
    to.devices.push({ ...structuredClone(to.devices[1]), id: 'd3', sheetId: 'S3' })
    to.references.push({
      ...structuredClone(to.references![0]),
      id: 'r3',
      sheetId: 'S3',
      targetSheetId: 'S3',
    })
    to.powerBuses!.push({ ...structuredClone(to.powerBuses![0]), id: 'b3', sheetId: 'S3' })
    to.harnesses.push({ id: 'h3', tag: 'H3', wireIds: ['w3'] })
    to.wires.push({
      ...structuredClone(to.wires[0]),
      id: 'w3',
      harnessId: 'h3',
      source: { deviceId: 'd1', portId: '1' },
      target: { deviceId: 'd3', portId: 'A1' },
    })
    const ops = expectTransform(from, to)
    const index = (op: string, id: string): number =>
      ops.findIndex((entry) => {
        if (entry.op !== op) return false
        if ('id' in entry) return entry.id === id
        if (op === 'add_reference') return entry.reference.id === id
        if (op === 'add_group') return entry.group.id === id
        if (op === 'add_power_bus') return entry.powerBus.id === id
        if (op === 'add_harness') return entry.harness.id === id
        if (op === 'add_wire') return entry.wire.id === id
        if (op === 'add_device') return entry.device.id === id
        return false
      })
    const addSheetIndex = (id: string): number =>
      ops.findIndex((entry) => entry.op === 'add_sheet' && entry.sheet.id === id)
    expect(addSheetIndex('S4')).toBeGreaterThan(addSheetIndex('S3'))
    expect(ops.findIndex((op) => op.op === 'add_device')).toBeLessThan(
      ops.findIndex((op) => op.op === 'add_wire'),
    )
    expect(ops.findIndex((op) => op.op === 'add_harness')).toBeLessThan(
      ops.findIndex((op) => op.op === 'add_wire'),
    )
    expect(index('add_reference', 'r3')).toBeGreaterThan(addSheetIndex('S3'))
  })

  it('removes wires before cascading devices and non-empty sheets last', () => {
    const from = makeDoc()
    const to = structuredClone(from)
    to.sheets = to.sheets!.filter((sheet) => sheet.id !== 'S2')
    to.devices = to.devices.filter((device) => device.id !== 'd2')
    to.wires = []
    to.harnesses = []
    to.groups = []
    to.references = []
    to.powerBuses = []
    const ops = expectTransform(from, to)
    const removeWire = ops.findIndex((op) => op.op === 'remove_wire')
    const removeDevice = ops.findIndex((op) => op.op === 'remove_device')
    const removeSheet = ops.findIndex((op) => op.op === 'remove_sheet')
    expect(removeWire).toBeGreaterThanOrEqual(0)
    expect(removeWire).toBeLessThan(removeDevice)
    expect(removeDevice).toBeLessThan(removeSheet)
    expect(ops.slice(removeSheet + 1).some((op) => op.op.startsWith('remove_'))).toBe(false)
  })

  it('pins legacy implicit items while deleting the old default sheet', () => {
    const from = makeDoc()
    delete from.devices[0].sheetId
    const to = structuredClone(from)
    to.sheets = to.sheets!.filter((sheet) => sheet.id !== 'S1')
    delete to.sheets![0].parentSheetId
    to.groups![0].sheetId = 'S2'
    to.references![0].sheetId = 'S2'
    to.powerBuses![0].sheetId = 'S2'
    const ops = expectTransform(from, to)
    expect(ops).toContainEqual({ op: 'update_device', id: 'd1', changes: { sheetId: 'S2' } })
    expect(ops).toContainEqual({ op: 'update_device', id: 'd1', changes: { sheetId: undefined } })
  })

  it('replaces nested arrays and objects wholesale for every update kind', () => {
    const from = makeDoc()
    const to = structuredClone(from)
    delete to.sheets![1].parentSheetId
    to.devices[0].ports[0].label = 'L1'
    to.devices[0].meta = { zone: 'A' }
    to.groups![0].color = '#fff'
    to.references![0].targetRef = 'KM1:A1'
    to.powerBuses![0].conductors = ['L1', 'L2', 'L3', 'N']
    to.wires[0].vertices = [
      { x: 10, y: 20 },
      { x: 60, y: 20 },
    ]
    to.wires[0].labelPosition = { distance: 0.4, offset: { x: 2, y: 3 } }
    to.wires.push({ ...structuredClone(to.wires[0]), id: 'w-new' })
    to.harnesses[0].wireIds = ['w1', 'w-new']
    const ops = expectTransform(from, to)
    const deviceUpdate = ops.find((op) => op.op === 'update_device')
    expect(deviceUpdate).toMatchObject({
      changes: { ports: to.devices[0].ports, meta: { zone: 'A' } },
    })
    expect(ops.find((op) => op.op === 'update_wire')).toMatchObject({
      changes: { vertices: to.wires[0].vertices, labelPosition: to.wires[0].labelPosition },
    })
    expect(ops.find((op) => op.op === 'update_sheet')).toMatchObject({
      id: 'S2',
      changes: { parentSheetId: undefined },
    })
  })

  it('ignores nets because the patch contract cannot delete them', () => {
    const from = makeDoc()
    const to = structuredClone(from)
    to.nets = [{ id: 'n2', name: 'N', signalType: 'ac_neutral' }]
    expect(buildPatch(from, to)).toEqual([])
  })

  it('does not mutate either input and detaches emitted entities', () => {
    const from = makeDoc()
    const to = structuredClone(from)
    to.devices.push({ ...structuredClone(to.devices[0]), id: 'd3' })
    const fromBefore = structuredClone(from)
    const toBefore = structuredClone(to)
    const ops = buildPatch(from, to)
    const add = ops.find((op) => op.op === 'add_device')
    if (add?.op === 'add_device') add.device.name = '外部修改'
    expect(from).toEqual(fromBefore)
    expect(to).toEqual(toBefore)
  })
})
