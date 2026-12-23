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
  generateTerminalStrips,
  parseDevicePortDefinitions,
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
})
