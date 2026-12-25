import { describe, expect, it } from 'vitest'
import {
  SAMPLE_10KV_SECONDARY,
  SAMPLE_CABINET_WIRING,
  SAMPLE_ROBOTICS_HARNESS,
  applyPatchAtomic,
  canonicalJson,
  createProjectPackage,
  createVersionSnapshot,
  parseProjectPackage,
  restoreVersionSnapshot,
  serializeProjectPackage,
  sha256Hex,
  validateDocumentIntegrity,
} from './index.js'

describe('validateDocumentIntegrity', () => {
  it('accepts valid sample documents', () => {
    for (const doc of [SAMPLE_10KV_SECONDARY, SAMPLE_CABINET_WIRING, SAMPLE_ROBOTICS_HARNESS]) {
      expect(validateDocumentIntegrity(doc)).toEqual({ valid: true, issues: [] })
    }
  })

  it('reports dangling wire source and target references with paths', () => {
    const doc = structuredClone(SAMPLE_CABINET_WIRING)
    doc.wires[0].source.deviceId = 'missing-device'
    doc.wires[0].target.portId = 'missing-port'

    const result = validateDocumentIntegrity(doc)
    expect(result.valid).toBe(false)
    expect(result.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: 'wires[0].source.deviceId' }),
        expect.objectContaining({ path: 'wires[0].target.portId' }),
      ]),
    )
  })

  it('reports dangling bridge ports on their owning device', () => {
    const doc = structuredClone(SAMPLE_CABINET_WIRING)
    doc.devices.find((device) => device.id === 'x1')!.bridges = [
      { fromPortId: 'missing-from', toPortId: 'missing-to' },
    ]

    const result = validateDocumentIntegrity(doc)
    expect(result.valid).toBe(false)
    expect(result.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: 'devices[1].bridges[0].fromPortId' }),
        expect.objectContaining({ path: 'devices[1].bridges[0].toPortId' }),
      ]),
    )
  })

  it('reports wires attached to disabled ports', () => {
    const doc = structuredClone(SAMPLE_CABINET_WIRING)
    const wireIndex = doc.wires.findIndex(
      (wire) =>
        doc.devices.some((device) => device.id === wire.source.deviceId) &&
        doc.devices.some((device) => device.id === wire.target.deviceId),
    )
    expect(wireIndex).toBeGreaterThanOrEqual(0)
    const wire = doc.wires[wireIndex]
    const source = doc.devices.find((device) => device.id === wire.source.deviceId)!
    const target = doc.devices.find((device) => device.id === wire.target.deviceId)!
    source.ports.find((port) => port.id === wire.source.portId)!.disabled = true
    target.ports.find((port) => port.id === wire.target.portId)!.disabled = true

    const result = validateDocumentIntegrity(doc)
    expect(result.valid).toBe(false)
    expect(result.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: `wires[${wireIndex}].source.portId`,
          message: expect.stringContaining('已停用的端口'),
        }),
        expect.objectContaining({
          path: `wires[${wireIndex}].target.portId`,
          message: expect.stringContaining('已停用的端口'),
        }),
      ]),
    )
  })

  it('reports shorting bridges attached to disabled ports', () => {
    const doc = structuredClone(SAMPLE_CABINET_WIRING)
    const deviceIndex = doc.devices.findIndex((device) => device.ports.length >= 2)
    expect(deviceIndex).toBeGreaterThanOrEqual(0)
    const device = doc.devices[deviceIndex]
    const [fromPort, toPort] = device.ports
    fromPort.disabled = true
    toPort.disabled = true
    device.bridges = [{ fromPortId: fromPort.id, toPortId: toPort.id }]

    const result = validateDocumentIntegrity(doc)
    expect(result.valid).toBe(false)
    expect(result.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: `devices[${deviceIndex}].bridges[0].fromPortId`,
          message: expect.stringContaining('已停用的端口'),
        }),
        expect.objectContaining({
          path: `devices[${deviceIndex}].bridges[0].toPortId`,
          message: expect.stringContaining('已停用的端口'),
        }),
      ]),
    )
  })

  it('reports dangling harness wires and wire harness references', () => {
    const doc = structuredClone(SAMPLE_CABINET_WIRING)
    doc.harnesses = [{ id: 'h1', tag: 'H1', wireIds: ['missing-wire'] }]
    doc.wires[0].harnessId = 'missing-harness'

    const result = validateDocumentIntegrity(doc)
    expect(result.valid).toBe(false)
    expect(result.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: 'harnesses[0].wireIds[0]' }),
        expect.objectContaining({ path: 'wires[0].harnessId' }),
      ]),
    )
  })

  it('reports dangling wire net references', () => {
    const doc = structuredClone(SAMPLE_CABINET_WIRING)
    doc.wires[0].netId = 'missing-net'

    const result = validateDocumentIntegrity(doc)
    expect(result.valid).toBe(false)
    expect(result.issues).toEqual([expect.objectContaining({ path: 'wires[0].netId' })])
  })

  it('reports dangling sheet ownership and hierarchy references', () => {
    const doc = structuredClone(SAMPLE_CABINET_WIRING)
    doc.sheets![1].parentSheetId = 'missing-parent'
    doc.devices[0].sheetId = 'missing-sheet'
    doc.devices[0].childSheetId = 'missing-child'
    doc.groups![0].sheetId = 'missing-group-sheet'
    doc.powerBuses = [
      {
        id: 'bus1',
        tag: 'WB1',
        name: '母线',
        sheetId: 'missing-bus-sheet',
        conductors: ['L1'],
        signalType: 'ac_power',
        x: 0,
        y: 0,
        width: 100,
        height: 20,
      },
    ]
    doc.references![0].sheetId = 'missing-reference-sheet'

    const result = validateDocumentIntegrity(doc)
    expect(result.valid).toBe(false)
    expect(result.issues.map((issue) => issue.path)).toEqual(
      expect.arrayContaining([
        'sheets[1].parentSheetId',
        'devices[0].sheetId',
        'devices[0].childSheetId',
        'groups[0].sheetId',
        'powerBuses[0].sheetId',
        'references[0].sheetId',
      ]),
    )
  })

  it('accepts the implicit S1 sheet for legacy documents', () => {
    const doc = structuredClone(SAMPLE_ROBOTICS_HARNESS)
    delete doc.sheets
    doc.devices[0].sheetId = 'S1'
    expect(validateDocumentIntegrity(doc)).toEqual({ valid: true, issues: [] })
  })

  it('reports dangling reference targets, interface ports and unpaired link ids', () => {
    const doc = structuredClone(SAMPLE_CABINET_WIRING)
    doc.devices.find((device) => device.id === 'x1')!.childSheetId = 'S2'
    doc.references![0].targetSheetId = 'missing-target'
    doc.references![0].interfacePortId = 'missing-interface'
    doc.references![0].linkId = 'unpaired-link'

    const result = validateDocumentIntegrity(doc)
    expect(result.valid).toBe(false)
    expect(result.issues.map((issue) => issue.path)).toEqual(
      expect.arrayContaining([
        'references[0].targetSheetId',
        'references[0].interfacePortId',
        'references[0].linkId',
      ]),
    )
  })

  it('accepts paired cross-sheet links and bound interface ports', () => {
    const doc = structuredClone(SAMPLE_CABINET_WIRING)
    doc.devices.find((device) => device.id === 'x1')!.childSheetId = 'S2'
    doc.references![0].interfacePortId = '1L'
    doc.references![0].linkId = 'paired-link'
    doc.references!.push({
      ...structuredClone(doc.references![0]),
      id: 'ref2',
      sheetId: 'S2',
      targetSheetId: 'S1',
      interfacePortId: undefined,
    })

    expect(validateDocumentIntegrity(doc)).toEqual({ valid: true, issues: [] })
  })

  it('reports parent-sheet and device-child cycles', () => {
    const doc = structuredClone(SAMPLE_CABINET_WIRING)
    doc.sheets![0].parentSheetId = 'S2'
    doc.sheets![1].parentSheetId = 'S1'
    doc.devices[0].sheetId = 'S1'
    doc.devices[0].childSheetId = 'S2'
    doc.devices[1].sheetId = 'S2'
    doc.devices[1].childSheetId = 'S1'

    const result = validateDocumentIntegrity(doc)
    expect(result.valid).toBe(false)
    expect(result.issues.map((issue) => issue.path)).toEqual(
      expect.arrayContaining(['sheets[0].parentSheetId', 'devices[0].childSheetId']),
    )
  })
})

describe('applyPatchAtomic integrity gate', () => {
  it('rejects schema-invalid results without changing the input document', () => {
    const doc = structuredClone(SAMPLE_CABINET_WIRING)
    const before = structuredClone(doc)
    const result = applyPatchAtomic(doc, [
      { op: 'add_device', device: { id: 'broken-device' } as never },
    ])

    expect(result.applied).toBe(0)
    expect(result.document).toBe(doc)
    expect(doc).toEqual(before)
    expect(result.issues.length).toBeGreaterThan(0)
    expect(result.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'SCHEMA_INVALID', path: 'devices[8].tag' }),
      ]),
    )
  })

  it('rejects dangling references without changing the input document', () => {
    const doc = structuredClone(SAMPLE_CABINET_WIRING)
    const before = structuredClone(doc)
    const result = applyPatchAtomic(doc, [
      {
        op: 'add_wire',
        wire: {
          id: 'broken-wire',
          label: 'BROKEN',
          source: { deviceId: 'u1', portId: '1' },
          target: { deviceId: 'missing-device', portId: '1' },
          signalType: 'ac_power',
        },
      },
    ])

    expect(result.applied).toBe(0)
    expect(result.document).toBe(doc)
    expect(doc).toEqual(before)
    expect(result.issues).toEqual([
      expect.objectContaining({ code: 'INTEGRITY_INVALID', path: 'wires[18].target.deviceId' }),
    ])
  })

  it('continues to accept valid atomic patches', () => {
    const result = applyPatchAtomic(SAMPLE_CABINET_WIRING, [
      { op: 'update_document', changes: { title: '合法标题' } },
    ])
    expect(result.applied).toBe(1)
    expect(result.issues).toEqual([])
    expect(result.document.title).toBe('合法标题')
  })
})

describe('history and project integrity gates', () => {
  it('rejects a semantically corrupted history snapshot without changing current document', () => {
    const current = structuredClone(SAMPLE_CABINET_WIRING)
    const before = structuredClone(current)
    const corrupted = structuredClone(SAMPLE_CABINET_WIRING)
    corrupted.wires[0].source.portId = 'missing-port'
    const snapshot = createVersionSnapshot(corrupted, { id: 'corrupted-snapshot' })

    const result = restoreVersionSnapshot(current, snapshot)
    expect(result.ok).toBe(false)
    expect(result.applied).toBe(0)
    expect(result.document).toEqual(before)
    expect(result.issues).toEqual([
      expect.objectContaining({
        code: 'INTEGRITY_INVALID',
        path: 'wires[0].source.portId',
      }),
    ])
  })

  it('rejects a corrupted snapshot even when its diff would be empty', () => {
    const corrupted = structuredClone(SAMPLE_CABINET_WIRING)
    corrupted.wires[0].source.portId = 'missing-port'
    const snapshot = createVersionSnapshot(corrupted)

    const result = restoreVersionSnapshot(corrupted, snapshot)
    expect(result.ok).toBe(false)
    expect(result.applied).toBe(0)
    expect(result.document).toEqual(corrupted)
    expect(result.issues[0]).toEqual(expect.objectContaining({ code: 'INTEGRITY_INVALID' }))
  })

  it('rejects a semantically corrupted project document during parse', () => {
    const pkg = createProjectPackage({
      document: structuredClone(SAMPLE_CABINET_WIRING),
      appVersion: 'test',
    })
    pkg.document.wires[0].source.portId = 'missing-port'
    pkg.manifest.documentHash = sha256Hex(canonicalJson(pkg.document))

    const result = parseProjectPackage(serializeProjectPackage(pkg))
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            code: 'PROJECT_DOCUMENT_INVALID',
            path: 'document.wires[0].source.portId',
          }),
        ]),
      )
    }
  })
})
