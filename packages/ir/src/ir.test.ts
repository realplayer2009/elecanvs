import { describe, expect, it } from 'vitest'
import {
  SAMPLE_CABINET_WIRING,
  SAMPLE_10KV_SECONDARY,
  SAMPLE_ROBOTICS_HARNESS,
  addSheet,
  applyPatch,
  applyPatchAtomic,
  countSheetItems,
  exportBomCsv,
  exportWireListCsv,
  exportWireVizYaml,
  explainDevice,
  filterDocumentBySheet,
  findIncomingReferences,
  getDefaultSheetId,
  getDocumentSheets,
  mergeDevicePortMetadata,
  parseDevicePortDefinitions,
  removeSheet,
  reorderSheet,
  removeSheetCascade,
  resolveItemSheetId,
  resolveWireEndpoint,
  runErc,
  serializeDevicePortDefinitions,
  summarizeDocument,
  traceConnectedComponent,
  tracePath,
  updateSheet,
  validateDocument,
  validateDocumentIntegrity,
} from './index.js'

describe('@elecanvs/ir', () => {
  it('validates all sample documents', () => {
    expect(validateDocument(SAMPLE_10KV_SECONDARY).valid).toBe(true)
    expect(validateDocument(SAMPLE_ROBOTICS_HARNESS).valid).toBe(true)
    expect(validateDocument(SAMPLE_CABINET_WIRING).valid).toBe(true)
  })

  it('summarizes cabinet annotations and validates cross-sheet references', () => {
    const summary = summarizeDocument(SAMPLE_CABINET_WIRING)
    expect(summary.groupCount).toBe(2)
    expect(summary.referenceCount).toBe(1)
    expect(summary.deviceCount).toBe(8)
    expect(summary.wireCount).toBe(18)
    expect(
      runErc(SAMPLE_CABINET_WIRING).some((issue) => issue.code === 'WARN_REFERENCE_TARGET_SHEET'),
    ).toBe(false)

    const patched = applyPatch(SAMPLE_CABINET_WIRING, [
      { op: 'update_reference', id: 'ref1', changes: { targetSheetId: 'MISSING' } },
    ])
    expect(
      runErc(patched.document).some((issue) => issue.code === 'WARN_REFERENCE_TARGET_SHEET'),
    ).toBe(true)
  })

  it('supports group, reference and power-bus patch operations', () => {
    const patched = applyPatch(SAMPLE_CABINET_WIRING, [
      {
        op: 'add_group',
        group: { id: 'g_test', label: '测试分组', x: 0, y: 0, width: 200, height: 120 },
      },
      {
        op: 'add_power_bus',
        powerBus: {
          id: 'bus_test',
          tag: 'WB2',
          name: '测试母线',
          conductors: ['L1', 'N'],
          signalType: 'ac_power',
          x: 0,
          y: 160,
          width: 200,
          height: 50,
        },
      },
    ])
    expect(patched.diff.addedGroupIds).toEqual(['g_test'])
    expect(patched.diff.addedPowerBusIds).toEqual(['bus_test'])
    expect(patched.document.groups?.some((group) => group.id === 'g_test')).toBe(true)
    expect(patched.document.powerBuses?.some((bus) => bus.id === 'bus_test')).toBe(true)

    const updated = applyPatch(patched.document, [
      { op: 'update_group', id: 'g_test', changes: { label: '已修改' } },
      { op: 'update_power_bus', id: 'bus_test', changes: { voltage: 'AC380V' } },
    ])
    expect(updated.document.groups?.find((group) => group.id === 'g_test')?.label).toBe('已修改')
    expect(updated.document.powerBuses?.find((bus) => bus.id === 'bus_test')?.voltage).toBe(
      'AC380V',
    )
  })

  it('parses editable module port definitions and rejects invalid rows', () => {
    const ports = parseDevicePortDefinitions(
      '1|+24V|left|power_pos||24V\n2|0V|left|power_neg\n3|CAN_H|right|can_h|true',
    )
    expect(ports).toHaveLength(3)
    expect(ports[0]).toMatchObject({
      id: '1',
      label: '+24V',
      side: 'left',
      electricalType: 'power_pos',
      voltage: '24V',
    })
    expect(ports[1].offset).toBeGreaterThan(ports[0].offset)
    expect(ports[2].optional).toBe(true)
    expect(serializeDevicePortDefinitions(ports)).toContain('3|CAN_H|right|can_h|true|')
    expect(() => parseDevicePortDefinitions('1|坏端口|middle|power_pos')).toThrow('侧别非法')
    expect(() =>
      parseDevicePortDefinitions('1|重复|left|power_pos\n1|重复|right|power_pos'),
    ).toThrow('重复')
  })

  it('detects expected ERC warnings on 10kV and robotics samples', () => {
    const erc10k = runErc(SAMPLE_10KV_SECONDARY)
    expect(erc10k.some((i) => i.code === 'WARN_CT_UNGROUNDED')).toBe(true)

    const ercRobot = runErc(SAMPLE_ROBOTICS_HARNESS)
    expect(ercRobot.some((i) => i.code === 'WARN_CAN_NO_TERMINATION')).toBe(true)
  })

  it('detects DC direct short error', () => {
    const patched = applyPatch(SAMPLE_10KV_SECONDARY, [
      {
        op: 'add_wire',
        wire: {
          id: 'w_short',
          label: 'SHORT_TEST',
          source: { deviceId: 'dev_pkm', portId: 'P1' },
          target: { deviceId: 'dev_nkm', portId: 'N1' },
          signalType: 'dc_control',
          gauge: '1.5mm²',
        },
      },
    ])
    const erc = runErc(patched.document)
    expect(erc.some((i) => i.code === 'ERR_DC_SHORT')).toBe(true)
    expect(patched.diff.addedWireIds).toEqual(['w_short'])
  })

  it('traces 10kV trip loop and shortest path', () => {
    const trace = traceConnectedComponent(SAMPLE_10KV_SECONDARY, 'dev_yt')
    expect(trace.deviceIds).toContain('dev_k1')
    expect(trace.deviceIds).toContain('dev_lp1')
    const path = tracePath(SAMPLE_10KV_SECONDARY, 'dev_pkm', 'dev_yt')
    expect(path).not.toBeNull()
    expect(path?.deviceIds).toEqual(['dev_pkm', 'dev_lp1', 'dev_k1', 'dev_yt'])
  })

  it('summarizes and exports BOM / wire list / WireViz YAML', () => {
    const summary = summarizeDocument(SAMPLE_ROBOTICS_HARNESS)
    expect(summary.deviceCount).toBe(SAMPLE_ROBOTICS_HARNESS.devices.length)
    expect(exportBomCsv(SAMPLE_ROBOTICS_HARNESS)).toContain('DRV1 / DRV2')
    expect(exportWireListCsv(SAMPLE_10KV_SECONDARY)).toContain('A411')
    expect(exportWireVizYaml(SAMPLE_ROBOTICS_HARNESS)).toContain('connectors:')
    expect(exportWireVizYaml(SAMPLE_ROBOTICS_HARNESS)).toContain('W_CAN:')
  })

  it('validates and patches wire manualRoute, vertices, and labelPosition', () => {
    const targetWire = SAMPLE_10KV_SECONDARY.wires[0]
    const patched = applyPatch(SAMPLE_10KV_SECONDARY, [
      {
        op: 'update_wire',
        id: targetWire.id,
        changes: {
          manualRoute: true,
          autoRouted: false,
          vertices: [
            { x: 240, y: 180 },
            { x: 240, y: 260 },
          ],
          labelPosition: { distance: 0.35, offset: -12 },
          labelVisible: false,
          arrowStart: true,
          arrowEnd: true,
        },
      },
    ])
    expect(patched.errors).toEqual([])
    expect(patched.diff.modifiedWireIds).toContain(targetWire.id)
    expect(patched.document.wires[0]).toMatchObject({ arrowStart: true, arrowEnd: true })
    expect(validateDocument(patched.document).valid).toBe(true)

    const badDoc = structuredClone(SAMPLE_10KV_SECONDARY)
    badDoc.wires[0] = {
      ...badDoc.wires[0],
      manualRoute: 'yes' as unknown as boolean,
      autoRouted: 1 as unknown as boolean,
      vertices: [{ x: Number.NaN, y: 10 }],
      labelPosition: { distance: Number.POSITIVE_INFINITY },
      labelVisible: 'yes' as unknown as boolean,
    }
    const invalid = validateDocument(badDoc)
    expect(invalid.valid).toBe(false)
    expect(invalid.issues.some((i) => i.path.includes('manualRoute'))).toBe(true)
    expect(invalid.issues.some((i) => i.path.includes('autoRouted'))).toBe(true)
    expect(invalid.issues.some((i) => i.path.includes('vertices'))).toBe(true)
    expect(invalid.issues.some((i) => i.path.includes('labelPosition'))).toBe(true)
    expect(invalid.issues.some((i) => i.path.includes('labelVisible'))).toBe(true)
  })

  it('preserves terminal metadata when editing compact port definitions', () => {
    const terminal = SAMPLE_CABINET_WIRING.devices.find((device) => device.id === 'x1')!
    const edited = parseDevicePortDefinitions(serializeDevicePortDefinitions(terminal.ports))
    const merged = mergeDevicePortMetadata(terminal.ports, edited)
    expect(merged[0]).toMatchObject({
      id: '1L',
      terminalKind: 'feed_through',
      terminalSide: 'internal',
      offset: terminal.ports[0].offset,
    })
    expect(merged[1]).toMatchObject({
      id: '1R',
      terminalKind: 'feed_through',
      terminalSide: 'external',
      offset: terminal.ports[1].offset,
    })
  })

  it('resolves power-bus endpoints across ERC, trace, summary and exporters', () => {
    const patched = applyPatch(SAMPLE_CABINET_WIRING, [
      {
        op: 'add_power_bus',
        powerBus: {
          id: 'wb_test',
          tag: 'WB2',
          name: '测试母线',
          conductors: ['L1', 'N'],
          signalType: 'ac_power',
          voltage: 'AC220V',
          x: 40,
          y: 620,
          width: 220,
          height: 60,
          ports: [
            { id: 'L1', label: 'L1', side: 'bottom', offset: 0.3, electricalType: 'ac_phase' },
            {
              id: 'N',
              label: 'N',
              side: 'bottom',
              offset: 0.7,
              electricalType: 'ac_neutral',
              optional: true,
            },
          ],
        },
      },
      {
        op: 'add_wire',
        wire: {
          id: 'w_bus_test',
          label: 'WB201',
          source: { deviceId: 'wb_test', portId: 'L1' },
          target: { deviceId: 'u1', portId: '1' },
          signalType: 'ac_power',
          gauge: '1.5mm²',
        },
      },
    ])
    expect(patched.errors).toEqual([])
    expect(validateDocument(patched.document).valid).toBe(true)
    expect(
      resolveWireEndpoint(SAMPLE_CABINET_WIRING, { deviceId: 'u1', portId: '1' }),
    ).toMatchObject({
      kind: 'device',
      id: 'u1',
      tag: 'U1',
      port: { id: '1' },
    })
    expect(
      resolveWireEndpoint(patched.document, { deviceId: 'wb_test', portId: 'L1' }),
    ).toMatchObject({
      kind: 'powerBus',
      id: 'wb_test',
      tag: 'WB2',
      port: { id: 'L1' },
    })
    const tagCollisionDoc = structuredClone(patched.document)
    tagCollisionDoc.devices.find((device) => device.id === 'u1')!.tag = 'wb_test'
    expect(
      resolveWireEndpoint(tagCollisionDoc, { deviceId: 'wb_test', portId: 'L1' }),
    ).toMatchObject({
      kind: 'powerBus',
      id: 'wb_test',
      tag: 'WB2',
    })
    tagCollisionDoc.wires.find((wire) => wire.id === 'w_bus_test')!.source.portId = 'N'
    tagCollisionDoc.wires.find((wire) => wire.id === 'w_bus_test')!.target = {
      deviceId: 'x1',
      portId: '1L',
    }
    expect(validateDocument(tagCollisionDoc).valid).toBe(true)
    expect(exportWireListCsv(tagCollisionDoc)).toContain('WB2,N')
    expect(exportWireListCsv(tagCollisionDoc)).not.toContain('wb_test,N')
    expect(exportWireVizYaml(tagCollisionDoc)).toContain('WB2: [2]')
    expect(runErc(patched.document).some((issue) => issue.code === 'ERR_INVALID_ENDPOINT')).toBe(
      false,
    )
    expect(explainDevice(patched.document, 'WB2')).toContain('母线 WB2')
    expect(explainDevice(patched.document, 'WB2')).toContain('U1.1')
    expect(summarizeDocument(patched.document).powerBuses).toEqual([
      expect.objectContaining({ id: 'wb_test', tag: 'WB2', portCount: 2, connectedPortCount: 1 }),
    ])
    expect(
      summarizeDocument(patched.document).wireSample.find((wire) => wire.id === 'w_bus_test')?.from,
    ).toBe('WB2.L1')
    expect(exportWireListCsv(patched.document)).toContain('WB2,L1')
    expect(exportWireVizYaml(patched.document)).toContain('WB2:')
    expect(exportWireVizYaml(patched.document)).toContain('WB2: [1]')

    const component = traceConnectedComponent(patched.document, 'WB2')
    expect(component).toMatchObject({ startKind: 'powerBus', startId: 'wb_test', startTag: 'WB2' })
    expect(component.deviceIds).toContain('u1')
    expect(component.deviceIds).not.toContain('wb_test')
    expect(component.powerBusIds).toEqual(['wb_test'])
    expect(component.endpointIds).toEqual(expect.arrayContaining(['wb_test', 'u1']))
    expect(component.hops[0]).toMatchObject({
      kind: 'powerBus',
      id: 'wb_test',
      tag: 'WB2',
      portId: '*',
    })

    const path = tracePath(patched.document, 'WB2', 'U1')
    expect(path).toMatchObject({ startKind: 'powerBus', startId: 'wb_test', startTag: 'WB2' })
    expect(path?.deviceIds).toEqual(['u1'])
    expect(path?.powerBusIds).toEqual(['wb_test'])
    expect(path?.endpointIds).toEqual(['wb_test', 'u1'])
    expect(path?.hops[0]).toMatchObject({ kind: 'powerBus', id: 'wb_test', tag: 'WB2' })

    const reversePath = tracePath(patched.document, 'U1', 'WB2')
    expect(reversePath?.deviceIds).toEqual(['u1'])
    expect(reversePath?.powerBusIds).toEqual(['wb_test'])
    expect(reversePath?.hops.at(-1)).toMatchObject({ kind: 'powerBus', id: 'wb_test', tag: 'WB2' })

    const removed = applyPatch(patched.document, [{ op: 'remove_power_bus', id: 'wb_test' }])
    expect(removed.errors).toEqual([])
    expect(removed.document.wires.some((wire) => wire.id === 'w_bus_test')).toBe(false)
    expect(removed.diff.removedWireIds).toEqual(['w_bus_test'])
    expect(removed.diff.removedPowerBusIds).toEqual(['wb_test'])
  })

  it('rejects cross-type cell id collisions', () => {
    const invalid = structuredClone(SAMPLE_CABINET_WIRING)
    invalid.devices[0].id = invalid.wires[0].id
    expect(validateDocument(invalid).valid).toBe(false)

    const patched = applyPatch(SAMPLE_CABINET_WIRING, [
      {
        op: 'add_wire',
        wire: {
          id: 'u1',
          label: 'COLLISION',
          source: { deviceId: 'u1', portId: '1' },
          target: { deviceId: 'km1', portId: 'A1' },
          signalType: 'ac_power',
          gauge: '1.5mm²',
        },
      },
    ])
    expect(patched.errors.join('\n')).toContain('id 已存在 (u1)')

    const busCollision = applyPatch(SAMPLE_CABINET_WIRING, [
      {
        op: 'add_power_bus',
        powerBus: {
          id: 'u1',
          tag: 'WB_COLLISION',
          name: '冲突母线',
          conductors: ['L1'],
          signalType: 'ac_power',
          x: 0,
          y: 0,
          width: 100,
          height: 40,
        },
      },
    ])
    expect(busCollision.errors.join('\n')).toContain('id 已存在 (u1)')

    const groupCollision = applyPatch(SAMPLE_CABINET_WIRING, [
      {
        op: 'add_group',
        group: {
          id: SAMPLE_CABINET_WIRING.wires[0].id,
          label: '冲突分组',
          x: 0,
          y: 0,
          width: 100,
          height: 40,
        },
      },
    ])
    expect(groupCollision.errors.join('\n')).toContain(
      `id 已存在 (${SAMPLE_CABINET_WIRING.wires[0].id})`,
    )

    const referenceCollision = applyPatch(SAMPLE_CABINET_WIRING, [
      {
        op: 'add_reference',
        reference: {
          id: 'u1',
          signal: 'X',
          targetSheetId: 'S2',
          targetRef: 'A1',
          x: 0,
          y: 0,
          width: 80,
          height: 40,
        },
      },
    ])
    expect(referenceCollision.errors.join('\n')).toContain('id 已存在 (u1)')

    const invalidBusDoc = structuredClone(SAMPLE_CABINET_WIRING)
    invalidBusDoc.powerBuses = [
      {
        id: invalidBusDoc.devices[0].id,
        tag: 'WB_COLLISION',
        name: '冲突母线',
        conductors: ['L1'],
        signalType: 'ac_power',
        x: 0,
        y: 0,
        width: 100,
        height: 40,
      },
    ]
    expect(validateDocument(invalidBusDoc).valid).toBe(false)
  })

  it('provides default S1 sheet compatibility for legacy single-sheet documents', () => {
    const legacyDoc = structuredClone(SAMPLE_ROBOTICS_HARNESS)
    delete legacyDoc.sheets

    const sheets = getDocumentSheets(legacyDoc)
    expect(sheets).toEqual([{ id: 'S1', name: '主图纸', folioNumber: '01' }])
    expect(getDefaultSheetId(legacyDoc)).toBe('S1')
    expect(resolveItemSheetId(undefined, 'S1')).toBe('S1')
    expect(resolveItemSheetId('   ', 'S1')).toBe('S1')
    expect(resolveItemSheetId(' S2 ', 'S1')).toBe('S2')

    const filtered = filterDocumentBySheet(legacyDoc, 'S1')
    expect(filtered.devices).toHaveLength(legacyDoc.devices.length)
    expect(filtered.wires).toHaveLength(legacyDoc.wires.length)
    expect(countSheetItems(legacyDoc, 'S1').total).toBe(
      legacyDoc.devices.length +
        (legacyDoc.groups?.length ?? 0) +
        (legacyDoc.references?.length ?? 0) +
        (legacyDoc.powerBuses?.length ?? 0),
    )

    // Mutating returned sheets array should not mutate source doc
    const multiDoc = structuredClone(SAMPLE_CABINET_WIRING)
    const copy = getDocumentSheets(multiDoc)
    copy[0].name = '被外部修改'
    expect(multiDoc.sheets?.[0].name).not.toBe('被外部修改')
  })

  it('filters multi-sheet documents and preserves cross-sheet wires on their owner sheet', () => {
    const doc = structuredClone(SAMPLE_CABINET_WIRING)
    const firstDev = doc.devices[0]
    const secondDev = doc.devices[1]
    const bus = {
      id: 'wb_s2',
      tag: 'WB2',
      name: '二页母线',
      sheetId: 'S2',
      conductors: ['L1', 'N'],
      signalType: 'ac_power' as const,
      x: 100,
      y: 100,
      width: 200,
      height: 50,
      ports: [
        {
          id: 'L1',
          label: 'L1',
          side: 'bottom' as const,
          offset: 0.3,
          electricalType: 'ac_phase' as const,
        },
        {
          id: 'N',
          label: 'N',
          side: 'bottom' as const,
          offset: 0.7,
          electricalType: 'ac_neutral' as const,
        },
      ],
    }

    doc.sheets = [
      { id: 'S1', name: '主回路', folioNumber: '01' },
      { id: 'S2', name: '辅助回路', folioNumber: '02' },
    ]
    // Keep firstDev on S1 (implicitly via undefined), move secondDev to S2
    delete firstDev.sheetId
    secondDev.sheetId = 'S2'
    doc.groups = [
      { id: 'g1', label: 'S1分组', x: 0, y: 0, width: 100, height: 100 },
      { id: 'g2', label: 'S2分组', sheetId: 'S2', x: 0, y: 0, width: 100, height: 100 },
    ]
    doc.references = [
      {
        id: 'r1',
        targetSheetId: 'S2',
        signal: 'A411',
        linkId: 'L1',
        x: 0,
        y: 0,
        width: 80,
        height: 30,
      },
      {
        id: 'r2',
        sheetId: 'S2',
        targetSheetId: 'S1',
        signal: 'N411',
        linkId: 'L1',
        x: 0,
        y: 40,
        width: 80,
        height: 30,
      },
    ]
    doc.powerBuses = [bus]
    doc.wires = [
      {
        id: 'w_s1_only',
        label: '101',
        source: { deviceId: firstDev.id, portId: firstDev.ports[0].id },
        target: { deviceId: doc.devices[2].id, portId: doc.devices[2].ports[0].id },
        signalType: 'ac_power',
      },
      {
        id: 'w_cross',
        label: '102',
        source: { deviceId: firstDev.id, portId: firstDev.ports[0].id },
        target: { deviceId: secondDev.id, portId: secondDev.ports[0].id },
        signalType: 'ac_power',
      },
      {
        id: 'w_s2_bus',
        label: '103',
        source: { deviceId: secondDev.id, portId: secondDev.ports[0].id },
        target: { deviceId: bus.id, portId: 'L1' },
        signalType: 'ac_power',
      },
    ]
    doc.nets = [
      { id: 'n1', name: 'N1', signalType: 'ac_power' },
      { id: 'n2', name: 'N2', signalType: 'ac_power' },
    ]
    doc.wires[0].netId = 'n1'
    doc.wires[1].netId = 'n1'
    doc.wires[2].netId = 'n2'
    doc.harnesses = [
      {
        id: 'h1',
        tag: 'H1',
        wireIds: ['w_s1_only', 'w_cross', 'w_s2_bus'],
      },
    ]
    for (const wire of doc.wires) wire.harnessId = 'h1'

    const s1 = filterDocumentBySheet(doc, 'S1')
    expect(s1.devices.some((d) => d.id === firstDev.id)).toBe(true)
    expect(s1.devices.some((d) => d.id === secondDev.id)).toBe(true)
    expect(s1.devices.find((d) => d.id === secondDev.id)?.sheetId).toBe('S2')
    expect(s1.groups?.map((g) => g.id)).toEqual(['g1'])
    expect(s1.references?.map((r) => r.id)).toEqual(['r1'])
    expect(s1.references?.[0].linkId).toBeUndefined()
    expect(s1.powerBuses).toEqual([])
    expect(s1.wires.map((w) => w.id)).toEqual(['w_s1_only', 'w_cross'])
    expect(s1.sheets).toEqual(doc.sheets)
    expect(s1.nets.map((n) => n.id)).toEqual(['n1'])
    expect(s1.harnesses).toEqual([{ id: 'h1', tag: 'H1', wireIds: ['w_s1_only', 'w_cross'] }])
    expect(s1.title).toBe(doc.title)
    expect(validateDocumentIntegrity(s1).valid).toBe(true)

    const s2 = filterDocumentBySheet(doc, 'S2')
    expect(s2.devices.map((d) => d.id)).toEqual([secondDev.id])
    expect(s2.groups?.map((g) => g.id)).toEqual(['g2'])
    expect(s2.references?.map((r) => r.id)).toEqual(['r2'])
    expect(s2.references?.[0].linkId).toBeUndefined()
    expect(s2.powerBuses?.map((b) => b.id)).toEqual(['wb_s2'])
    expect(s2.wires.map((w) => w.id)).toEqual(['w_s2_bus'])
    expect(s2.nets.map((n) => n.id)).toEqual(['n2'])
    expect(s2.harnesses).toEqual([{ id: 'h1', tag: 'H1', wireIds: ['w_s2_bus'] }])
    expect(validateDocumentIntegrity(s2).valid).toBe(true)

    // Canvas/PDF display mode still draws only the page's own nodes.
    const s1Display = filterDocumentBySheet(doc, 'S1', { includeCrossSheetBoundary: false })
    expect(s1Display.devices.some((d) => d.id === secondDev.id)).toBe(false)
    expect(s1Display.wires.map((w) => w.id)).toEqual(['w_s1_only'])
    expect(validateDocumentIntegrity(s1Display).valid).toBe(true)

    // Explicit ownership moves a wire (and its boundary endpoint) to S2.
    doc.wires[1].sheetId = 'S2'
    const s2Owned = filterDocumentBySheet(doc, 'S2')
    expect(s2Owned.wires.map((w) => w.id)).toEqual(['w_cross', 'w_s2_bus'])
    expect(s2Owned.devices.some((d) => d.id === firstDev.id)).toBe(true)
    expect(filterDocumentBySheet(doc, 'S1').wires.map((w) => w.id)).toEqual(['w_s1_only'])

    expect(countSheetItems(doc, 'S2')).toEqual({
      devices: 1,
      groups: 1,
      references: 1,
      powerBuses: 1,
      total: 4,
    })
  })

  it('finds incoming cross-sheet references with resolved sourceSheetId', () => {
    const doc = structuredClone(SAMPLE_CABINET_WIRING)
    doc.sheets = [
      { id: 'S1', name: '控制', folioNumber: '01' },
      { id: 'S2', name: '测量', folioNumber: '02' },
      { id: 'S3', name: '信号', folioNumber: '03' },
    ]
    doc.references = [
      {
        id: 'ref_from_default',
        targetSheetId: 'S2',
        signal: 'A411',
        x: 0,
        y: 0,
        width: 80,
        height: 30,
      },
      {
        id: 'ref_from_s3',
        sheetId: 'S3',
        targetSheetId: 'S2',
        signal: 'B411',
        x: 0,
        y: 40,
        width: 80,
        height: 30,
      },
      {
        id: 'ref_other',
        sheetId: 'S2',
        targetSheetId: 'S3',
        signal: 'C411',
        x: 0,
        y: 80,
        width: 80,
        height: 30,
      },
    ]

    const incoming = findIncomingReferences(doc, 'S2')
    expect(incoming).toHaveLength(2)
    expect(incoming[0]).toMatchObject({
      id: 'ref_from_default',
      sourceSheetId: 'S1',
      signal: 'A411',
    })
    expect(incoming[1]).toMatchObject({ id: 'ref_from_s3', sourceSheetId: 'S3', signal: 'B411' })
  })

  it('adds, updates, and removes sheets immutably with safety guards', () => {
    const legacy = structuredClone(SAMPLE_ROBOTICS_HARNESS)
    delete legacy.sheets

    // Cannot remove the only remaining sheet
    const blockedLast = removeSheet(legacy, 'S1')
    expect(blockedLast.ok).toBe(false)
    expect(blockedLast.message).toBe('至少需要保留 1 页图纸，无法删除最后一页。')
    expect(blockedLast.document).toBe(legacy)

    // addSheet initializes default S1 and allocates S2 with zero-padded folioNumber
    const added2 = addSheet(legacy)
    expect(legacy.sheets).toBeUndefined()
    expect(added2.sheet).toEqual({ id: 'S2', name: '图纸 2', folioNumber: '02' })
    expect(added2.document.sheets).toHaveLength(2)

    // Skips conflicting S{n} ids
    const withGap = structuredClone(added2.document)
    withGap.sheets = [
      { id: 'S1', name: '主图纸', folioNumber: '01' },
      { id: 'S3', name: '已占3', folioNumber: '03' },
    ]
    const addedNext = addSheet(withGap, { name: '电源页', description: 'DC24V' })
    expect(addedNext.sheet).toEqual({
      id: 'S4',
      name: '电源页',
      folioNumber: '04',
      description: 'DC24V',
    })

    // updateSheet updates fields and ignores empty name
    const updated = updateSheet(addedNext.document, 'S4', {
      name: '   ',
      folioNumber: '09',
      description: '更新说明',
    })
    expect(updated.sheets?.find((s) => s.id === 'S4')).toEqual({
      id: 'S4',
      name: '电源页',
      folioNumber: '09',
      description: '更新说明',
    })
    const renamed = updateSheet(updated, 'S4', { name: '新电源页' })
    expect(renamed.sheets?.find((s) => s.id === 'S4')?.name).toBe('新电源页')
    expect(addedNext.document.sheets?.find((s) => s.id === 'S4')?.name).toBe('电源页')

    // Missing sheet blocked
    const missing = removeSheet(renamed, 'S999')
    expect(missing.ok).toBe(false)
    expect(missing.message).toContain('S999')

    // Non-empty sheet blocked
    const nonEmpty = removeSheet(renamed, 'S1')
    expect(nonEmpty.ok).toBe(false)
    expect(nonEmpty.message).toContain('无法删除：该图纸页仍包含')
    expect(nonEmpty.message).toContain('个图元')

    // Empty sheet removed cleanly without mutating source
    const removed = removeSheet(renamed, 'S4')
    expect(removed.ok).toBe(true)
    expect(removed.document.sheets?.some((s) => s.id === 'S4')).toBe(false)
    expect(renamed.sheets?.some((s) => s.id === 'S4')).toBe(true)
  })

  it('cascades sheet removal to its devices, wires, groups and cross-sheet references', () => {
    const doc = structuredClone(SAMPLE_CABINET_WIRING)
    // S2 owns one device plus a power bus; S1 has an outgoing reference to S2
    const moved = doc.devices[0]
    moved.sheetId = 'S2'
    const bus = {
      id: 'bus_test',
      tag: 'WB9',
      name: '测试母线',
      sheetId: 'S2',
      x: 10,
      y: 10,
      width: 200,
      height: 24,
      conductors: [],
    }
    doc.powerBuses = [bus as unknown as NonNullable<typeof doc.powerBuses>[number]]
    const before = doc.wires.filter(
      (w) => w.source.deviceId === moved.id || w.target.deviceId === moved.id,
    ).length
    expect(before).toBeGreaterThan(0)
    const res = removeSheetCascade(doc, 'S2')
    expect(res.ok).toBe(true)
    expect(res.removed).toMatchObject({
      devices: 1,
      powerBuses: 1,
      wires: before,
      incomingReferences: 1,
    })
    expect(res.document.sheets?.map((s) => s.id)).toEqual(['S1'])
    expect(res.document.devices.some((d) => d.id === moved.id)).toBe(false)
    expect(res.document.powerBuses).toHaveLength(0)
    expect(res.document.references).toHaveLength(0)
    expect(
      res.document.wires.some(
        (w) =>
          w.id ===
          doc.wires.find((x) => x.source.deviceId === moved.id || x.target.deviceId === moved.id)
            ?.id,
      ),
    ).toBe(false)
    // original untouched
    expect(doc.sheets?.map((s) => s.id)).toEqual(['S1', 'S2'])
    // last remaining sheet is protected
    const last = removeSheetCascade(res.document, 'S1')
    expect(last.ok).toBe(false)
    expect(last.message).toContain('至少需要保留 1 页图纸')
    expect(removeSheetCascade(doc, 'S999').ok).toBe(false)
  })

  it('keeps item ownership when a sheet without explicit item sheetIds is reordered', () => {
    const doc = structuredClone(SAMPLE_CABINET_WIRING)
    // strip explicit ownership to mimic legacy / hand-written IR
    for (const device of doc.devices) delete device.sheetId
    for (const group of doc.groups ?? []) delete group.sheetId
    for (const ref of doc.references ?? []) delete ref.sheetId
    expect(countSheetItems(doc, 'S1').total).toBeGreaterThan(0)
    expect(countSheetItems(doc, 'S2').total).toBe(0)
    const res = reorderSheet(doc, 'S2', 0)
    expect(res.ok).toBe(true)
    expect(res.document.sheets?.map((s) => s.id)).toEqual(['S2', 'S1'])
    expect(countSheetItems(res.document, 'S2').total).toBe(0)
    expect(countSheetItems(res.document, 'S1').total).toBe(countSheetItems(doc, 'S1').total)
    expect(res.document.devices.every((d) => d.sheetId === 'S1')).toBe(true)
    // source doc not mutated
    expect(doc.devices.every((d) => d.sheetId === undefined)).toBe(true)
  })

  it('supports sheet and harness patch operations with revision increment and atomic rollback', () => {
    const doc = structuredClone(SAMPLE_CABINET_WIRING)
    expect(doc.metadata.revisionNumber).toBeUndefined()

    const sheetPatched = applyPatch(doc, [
      {
        op: 'add_sheet',
        sheet: { id: 'S3', name: '照明回路', folioNumber: '03' },
      },
      {
        op: 'add_harness',
        harness: { id: 'h1', tag: 'W_FAN', cableType: 'RVV 4x1.5', wireIds: ['w15', 'w16'] },
      },
      {
        op: 'update_wire',
        id: 'w15',
        changes: { harnessId: 'h1' },
      },
    ])
    expect(sheetPatched.errors).toEqual([])
    expect(sheetPatched.applied).toBe(3)
    expect(sheetPatched.diff.addedSheetIds).toEqual(['S3'])
    expect(sheetPatched.diff.addedHarnessIds).toEqual(['h1'])
    expect(sheetPatched.document.metadata.revisionNumber).toBe(1)
    expect(sheetPatched.document.metadata.changeSummary).toBe(sheetPatched.diff.summary)
    expect(sheetPatched.document.metadata.changeSummary).toContain('图纸: +1')
    expect(sheetPatched.document.metadata.changeSummary).toContain('线束: +1')
    expect(sheetPatched.document.metadata.revision).toBe(doc.metadata.revision)
    expect(validateDocument(sheetPatched.document).valid).toBe(true)

    const updated = applyPatch(sheetPatched.document, [
      { op: 'update_sheet', id: 'S3', changes: { name: '柜内照明回路', description: 'LED' } },
      { op: 'update_harness', id: 'h1', changes: { lengthMm: 1800, shielded: true } },
    ])
    expect(updated.errors).toEqual([])
    expect(updated.document.metadata.revisionNumber).toBe(2)
    expect(updated.diff.modifiedSheetIds).toEqual(['S3'])
    expect(updated.diff.modifiedHarnessIds).toEqual(['h1'])
    expect(updated.document.sheets?.find((s) => s.id === 'S3')?.name).toBe('柜内照明回路')
    expect(updated.document.harnesses.find((h) => h.id === 'h1')).toMatchObject({
      lengthMm: 1800,
      shielded: true,
    })

    // Removing non-empty sheet or last sheet fails safely
    const blockedRemove = applyPatch(updated.document, [{ op: 'remove_sheet', id: 'S1' }])
    expect(blockedRemove.applied).toBe(0)
    expect(blockedRemove.errors.length).toBe(1)
    expect(blockedRemove.errors[0]).toContain('remove_sheet')
    expect(blockedRemove.document.metadata.revisionNumber).toBe(2)

    // Removing empty sheet and harness succeeds and clears dangling wire.harnessId
    const removed = applyPatch(updated.document, [
      { op: 'remove_sheet', id: 'S3' },
      { op: 'remove_harness', id: 'h1' },
    ])
    expect(removed.errors).toEqual([])
    expect(removed.diff.removedSheetIds).toEqual(['S3'])
    expect(removed.diff.removedHarnessIds).toEqual(['h1'])
    expect(removed.document.metadata.revisionNumber).toBe(3)
    expect(removed.document.wires.find((w) => w.id === 'w15')?.harnessId).toBeUndefined()

    // applyPatchAtomic rejects mixed valid + invalid ops without mutating or bumping revision
    const atomicFail = applyPatchAtomic(updated.document, [
      { op: 'add_sheet', sheet: { id: 'S4', name: '临时页' } },
      { op: 'remove_sheet', id: 'S_MISSING' },
    ])
    expect(atomicFail.applied).toBe(0)
    expect(atomicFail.errors.length).toBe(1)
    expect(atomicFail.document).toBe(updated.document)
    expect(atomicFail.diff.addedSheetIds).toEqual([])
    expect(atomicFail.document.sheets?.some((s) => s.id === 'S4')).toBe(false)
    expect(atomicFail.document.metadata.revisionNumber).toBe(2)

    // applyPatchAtomic succeeds when all ops are valid
    const atomicOk = applyPatchAtomic(updated.document, [
      { op: 'add_sheet', sheet: { id: 'S4', name: '合法页' } },
    ])
    expect(atomicOk.errors).toEqual([])
    expect(atomicOk.applied).toBe(1)
    expect(atomicOk.document.sheets?.some((s) => s.id === 'S4')).toBe(true)
    expect(atomicOk.document.metadata.revisionNumber).toBe(3)
  })

  it('patches ELK layout metadata through the document boundary', () => {
    const patched = applyPatch(SAMPLE_CABINET_WIRING, [
      {
        op: 'update_document',
        changes: {
          metadata: {
            elkLayout: {
              preset: 'clear',
              direction: 'horizontal',
              nodeSpacing: 96,
              layerSpacing: 128,
              edgeNodeSpacing: 72,
              edgeEdgeSpacing: 32,
              aspectRatio: 1.8,
              thoroughness: 28,
              searchPasses: 3,
              autoPick: true,
              tidyWires: true,
            },
          },
        },
      },
    ])
    expect(patched.errors).toEqual([])
    expect(patched.document.metadata.elkLayout?.preset).toBe('clear')
    expect(validateDocument(patched.document).valid).toBe(true)

    const invalid = applyPatch(SAMPLE_CABINET_WIRING, [
      {
        op: 'update_document',
        changes: { metadata: { elkLayout: { searchPasses: 4 } } },
      },
    ])
    expect(invalid.applied).toBe(0)
    expect(invalid.issues[0]?.path).toBe('changes.metadata.elkLayout.searchPasses')
  })
})
