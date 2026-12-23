import { describe, expect, it } from 'vitest'
import {
  SAMPLE_CABINET_WIRING,
  SAMPLE_10KV_SECONDARY,
  SAMPLE_ROBOTICS_HARNESS,
  applyPatch,
  exportBomCsv,
  exportTerminalStripCsv,
  exportWireListCsv,
  exportWireVizYaml,
  explainDevice,
  generateTerminalStrips,
  mergeDevicePortMetadata,
  parseDevicePortDefinitions,
  resolveWireEndpoint,
  runErc,
  serializeDevicePortDefinitions,
  summarizeDocument,
  traceConnectedComponent,
  tracePath,
  validateDocument,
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
    expect(runErc(SAMPLE_CABINET_WIRING).some((issue) => issue.code === 'WARN_REFERENCE_TARGET_SHEET')).toBe(false)

    const patched = applyPatch(SAMPLE_CABINET_WIRING, [
      { op: 'update_reference', id: 'ref1', changes: { targetSheetId: 'MISSING' } },
    ])
    expect(runErc(patched.document).some((issue) => issue.code === 'WARN_REFERENCE_TARGET_SHEET')).toBe(true)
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
    expect(updated.document.powerBuses?.find((bus) => bus.id === 'bus_test')?.voltage).toBe('AC380V')
  })

  it('parses editable module port definitions and rejects invalid rows', () => {
    const ports = parseDevicePortDefinitions('1|+24V|left|power_pos||24V\n2|0V|left|power_neg\n3|CAN_H|right|can_h|true')
    expect(ports).toHaveLength(3)
    expect(ports[0]).toMatchObject({ id: '1', label: '+24V', side: 'left', electricalType: 'power_pos', voltage: '24V' })
    expect(ports[1].offset).toBeGreaterThan(ports[0].offset)
    expect(ports[2].optional).toBe(true)
    expect(serializeDevicePortDefinitions(ports)).toContain('3|CAN_H|right|can_h|true|')
    expect(() => parseDevicePortDefinitions('1|坏端口|middle|power_pos')).toThrow('侧别非法')
    expect(() => parseDevicePortDefinitions('1|重复|left|power_pos\n1|重复|right|power_pos')).toThrow('重复')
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

  it('generates terminal strip schedules for 10kV switchgear', () => {
    const strips = generateTerminalStrips(SAMPLE_10KV_SECONDARY)
    expect(strips).toHaveLength(1)
    expect(strips[0].tag).toBe('1D')
    expect(strips[0].rows.some((r) => r.connections.some((c) => c.wireLabel === 'A411'))).toBe(true)
    const csv = exportTerminalStripCsv(SAMPLE_10KV_SECONDARY)
    expect(csv).toContain('端子排')
    expect(csv).toContain('1D')
    expect(csv).toContain('(备用/空)')
  })

  it('validates and patches wire manualRoute, vertices, and labelPosition', () => {
    const targetWire = SAMPLE_10KV_SECONDARY.wires[0]
    const patched = applyPatch(SAMPLE_10KV_SECONDARY, [
      {
        op: 'update_wire',
        id: targetWire.id,
        changes: {
          manualRoute: true,
          vertices: [
            { x: 240, y: 180 },
            { x: 240, y: 260 },
          ],
          labelPosition: { distance: 0.35, offset: -12 },
        },
      },
    ])
    expect(patched.errors).toEqual([])
    expect(patched.diff.modifiedWireIds).toContain(targetWire.id)
    expect(validateDocument(patched.document).valid).toBe(true)

    const badDoc = structuredClone(SAMPLE_10KV_SECONDARY)
    badDoc.wires[0] = {
      ...badDoc.wires[0],
      manualRoute: 'yes' as unknown as boolean,
      vertices: [{ x: Number.NaN, y: 10 }],
      labelPosition: { distance: Number.POSITIVE_INFINITY },
    }
    const invalid = validateDocument(badDoc)
    expect(invalid.valid).toBe(false)
    expect(invalid.issues.some((i) => i.path.includes('manualRoute'))).toBe(true)
    expect(invalid.issues.some((i) => i.path.includes('vertices'))).toBe(true)
    expect(invalid.issues.some((i) => i.path.includes('labelPosition'))).toBe(true)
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
            { id: 'N', label: 'N', side: 'bottom', offset: 0.7, electricalType: 'ac_neutral', optional: true },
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
    expect(resolveWireEndpoint(SAMPLE_CABINET_WIRING, { deviceId: 'u1', portId: '1' })).toMatchObject({
      kind: 'device',
      id: 'u1',
      tag: 'U1',
      port: { id: '1' },
    })
    expect(resolveWireEndpoint(patched.document, { deviceId: 'wb_test', portId: 'L1' })).toMatchObject({
      kind: 'powerBus',
      id: 'wb_test',
      tag: 'WB2',
      port: { id: 'L1' },
    })
    const tagCollisionDoc = structuredClone(patched.document)
    tagCollisionDoc.devices.find((device) => device.id === 'u1')!.tag = 'wb_test'
    expect(resolveWireEndpoint(tagCollisionDoc, { deviceId: 'wb_test', portId: 'L1' })).toMatchObject({
      kind: 'powerBus',
      id: 'wb_test',
      tag: 'WB2',
    })
    expect(runErc(patched.document).some((issue) => issue.code === 'ERR_INVALID_ENDPOINT')).toBe(false)
    expect(explainDevice(patched.document, 'WB2')).toContain('母线 WB2')
    expect(explainDevice(patched.document, 'WB2')).toContain('U1.1')
    expect(summarizeDocument(patched.document).powerBuses).toEqual([
      expect.objectContaining({ id: 'wb_test', tag: 'WB2', portCount: 2, connectedPortCount: 1 }),
    ])
    expect(summarizeDocument(patched.document).wireSample.find((wire) => wire.id === 'w_bus_test')?.from).toBe('WB2.L1')
    expect(exportWireListCsv(patched.document)).toContain('WB2,L1')
    expect(exportWireVizYaml(patched.document)).toContain('WB2:')
    expect(exportWireVizYaml(patched.document)).toContain('WB2: [1]')

    const component = traceConnectedComponent(patched.document, 'WB2')
    expect(component).toMatchObject({ startKind: 'powerBus', startId: 'wb_test', startTag: 'WB2' })
    expect(component.deviceIds).toContain('u1')
    expect(component.deviceIds).not.toContain('wb_test')
    expect(component.powerBusIds).toEqual(['wb_test'])
    expect(component.endpointIds).toEqual(expect.arrayContaining(['wb_test', 'u1']))
    expect(component.hops[0]).toMatchObject({ kind: 'powerBus', id: 'wb_test', tag: 'WB2', portId: '*' })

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
        group: { id: SAMPLE_CABINET_WIRING.wires[0].id, label: '冲突分组', x: 0, y: 0, width: 100, height: 40 },
      },
    ])
    expect(groupCollision.errors.join('\n')).toContain(`id 已存在 (${SAMPLE_CABINET_WIRING.wires[0].id})`)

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
})
