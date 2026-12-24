import { describe, expect, it } from 'vitest'
import {
  SAMPLE_10KV_SECONDARY,
  SAMPLE_CABINET_WIRING,
  SAMPLE_ROBOTICS_HARNESS,
  buildNetlist,
  type ElecanvsDocument,
} from './index.js'

describe('buildNetlist', () => {
  it('builds deterministic netlists for all three sample documents', () => {
    for (const sample of [SAMPLE_10KV_SECONDARY, SAMPLE_ROBOTICS_HARNESS, SAMPLE_CABINET_WIRING]) {
      const first = buildNetlist(sample)
      const second = buildNetlist(sample)
      expect(first).toEqual(second)
      expect(first.summary.netCount).toBe(first.nets.length)
      expect(first.summary.danglingPortCount).toBe(first.danglingPorts.length)
      expect(first.summary.crossSheetNetCount).toBe(first.nets.filter((n) => n.isCrossSheet).length)
      expect(first.summary.busNetCount).toBe(first.nets.filter((n) => n.hasBus).length)
      expect(first.nets.length).toBeGreaterThan(0)
    }
  })

  it('captures robotics CAN nets and harness ids accurately', () => {
    const netlist = buildNetlist(SAMPLE_ROBOTICS_HARNESS)
    const canH = netlist.nets.find((n) => n.id === 'net_canh')
    const canL = netlist.nets.find((n) => n.id === 'net_canl')

    expect(canH).toBeDefined()
    expect(canH?.signalType).toBe('can_bus')
    expect(canH?.wireIds).toEqual(['rw10', 'rw12'])
    expect(canH?.harnessIds).toEqual(['h_can'])
    expect(canH?.isDangling).toBe(false)
    expect(canH?.ports.map((p) => `${p.entityId}:${p.portId}`)).toEqual([
      'rb_drv1:CAN_H',
      'rb_drv2:CAN_H',
      'rb_u1:CAN_H',
    ])

    expect(canL).toBeDefined()
    expect(canL?.wireIds).toEqual(['rw11', 'rw13'])
    expect(netlist.portToNetId['rb_u1:CAN_H']).toBe('net_canh')
    expect(netlist.portToNetId['rb_drv2:CAN_L']).toBe('net_canl')
  })

  it('merges terminal block bridge/jumper ports into one equipotential net', () => {
    const doc = structuredClone(SAMPLE_CABINET_WIRING)
    const terminal = doc.devices.find((d) => d.id === 'x1')!
    const before = buildNetlist(doc)
    const net1Before = before.portToNetId['x1:1L']
    const net2Before = before.portToNetId['x1:2L']
    expect(net1Before).not.toBe(net2Before)

    terminal.bridges = [{ fromPortId: '1L', toPortId: '2L', kind: 'shorting_bar', label: 'SB1' }]
    const after = buildNetlist(doc)
    const net1After = after.portToNetId['x1:1L']
    const net2After = after.portToNetId['x1:2L']
    expect(net1After).toBe(net2After)

    const mergedNet = after.nets.find((n) => n.id === net1After)!
    expect(mergedNet.ports.some((p) => p.entityId === 'x1' && p.portId === '1L')).toBe(true)
    expect(mergedNet.ports.some((p) => p.entityId === 'x1' && p.portId === '2L')).toBe(true)
    expect(after.summary.netCount).toBe(before.summary.netCount - 1)
  })

  it('detects cross-sheet nets and power_bus entity nets', () => {
    const doc = structuredClone(SAMPLE_CABINET_WIRING)
    doc.devices.find((d) => d.id === 'm1')!.sheetId = 'S2'
    doc.powerBuses = [
      {
        id: 'wb_ext',
        tag: 'WB_EXT',
        name: '外部配电母线',
        sheetId: 'S1',
        conductors: ['L1', 'N'],
        signalType: 'ac_power',
        voltage: 'AC220V',
        x: 0,
        y: 0,
        width: 200,
        height: 40,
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
    ]
    doc.wires.push({
      id: 'w_bus_cross',
      label: 'BC1',
      source: { deviceId: 'wb_ext', portId: 'L1' },
      target: { deviceId: 'm1', portId: 'U' },
      signalType: 'ac_power',
      gauge: '2.5mm²',
    })

    const netlist = buildNetlist(doc)
    const busNetId = netlist.portToNetId['wb_ext:L1']
    const busNet = netlist.nets.find((n) => n.id === busNetId)!

    expect(busNet.hasBus).toBe(true)
    expect(busNet.isCrossSheet).toBe(true)
    expect(busNet.sheetIds).toEqual(['S1', 'S2'])
    expect(busNet.ports.some((p) => p.entityKind === 'power_bus' && p.entityId === 'wb_ext')).toBe(
      true,
    )
    expect(netlist.summary.crossSheetNetCount).toBeGreaterThanOrEqual(1)
    expect(netlist.summary.busNetCount).toBeGreaterThanOrEqual(1)

    // Unconnected N tap on wb_ext should appear in danglingPorts
    expect(
      netlist.danglingPorts.some(
        (p) => p.entityKind === 'power_bus' && p.entityId === 'wb_ext' && p.portId === 'N',
      ),
    ).toBe(true)
  })

  it('propagates equipotential nets across 3-layer nested subdiagram bindings', () => {
    const doc: ElecanvsDocument = {
      schemaVersion: '0.1.0',
      id: 'net-3layer',
      title: '3-Layer Net Test',
      domain: 'hybrid',
      standard: 'IEC 60617',
      metadata: {},
      sheets: [
        { id: 'Overview', name: 'Overview', sheetKind: 'overview' },
        { id: 'Cabinet', name: 'Cabinet', parentSheetId: 'Overview', sheetKind: 'subdiagram' },
        { id: 'TempModule', name: 'TempModule', parentSheetId: 'Cabinet', sheetKind: 'subdiagram' },
      ],
      devices: [
        {
          id: 'src',
          tag: 'G1',
          symbolId: 'generic_component',
          name: 'Source',
          category: 'power',
          width: 80,
          height: 40,
          x: 0,
          y: 0,
          sheetId: 'Overview',
          ports: [
            { id: 'OUT', label: 'OUT', side: 'right', offset: 0.5, electricalType: 'generic' },
          ],
        },
        {
          id: 'blk_cab',
          tag: 'U_CAB',
          symbolId: 'generic_component',
          name: 'Cabinet Block',
          category: 'subsystem',
          width: 100,
          height: 60,
          x: 160,
          y: 0,
          sheetId: 'Overview',
          childSheetId: 'Cabinet',
          ports: [
            { id: 'P_VCC', label: 'VCC', side: 'left', offset: 0.5, electricalType: 'generic' },
          ],
        },
        {
          id: 'if_cab',
          tag: 'X_CAB',
          symbolId: 'terminal_block',
          name: 'Cab VCC',
          category: 'terminal',
          width: 36,
          height: 36,
          x: 0,
          y: 0,
          sheetId: 'Cabinet',
          ports: [
            { id: '1', label: 'VCC', side: 'right', offset: 0.5, electricalType: 'terminal' },
          ],
          meta: { sheetInterface: true, interfacePortId: 'P_VCC', parentDeviceId: 'blk_cab' },
        },
        {
          id: 'blk_tmp',
          tag: 'U_TMP',
          symbolId: 'generic_component',
          name: 'Temp Block',
          category: 'subsystem',
          width: 100,
          height: 60,
          x: 160,
          y: 0,
          sheetId: 'Cabinet',
          childSheetId: 'TempModule',
          ports: [
            { id: 'VIN', label: 'VIN', side: 'left', offset: 0.5, electricalType: 'generic' },
          ],
        },
        {
          id: 'if_tmp',
          tag: 'X_TMP',
          symbolId: 'terminal_block',
          name: 'Tmp VIN',
          category: 'terminal',
          width: 36,
          height: 36,
          x: 0,
          y: 0,
          sheetId: 'TempModule',
          ports: [
            { id: '1', label: 'VIN', side: 'right', offset: 0.5, electricalType: 'terminal' },
          ],
          meta: { sheetInterface: true, interfacePortId: 'VIN' },
        },
        {
          id: 'load',
          tag: 'R1',
          symbolId: 'generic_component',
          name: 'Heater',
          category: 'load',
          width: 80,
          height: 40,
          x: 160,
          y: 0,
          sheetId: 'TempModule',
          ports: [{ id: '1', label: '1', side: 'left', offset: 0.5, electricalType: 'generic' }],
        },
      ],
      nets: [{ id: 'N_VCC', name: '24V_MAIN', signalType: 'dc_control', voltage: 'DC24V' }],
      wires: [
        {
          id: 'w1',
          label: 'L1',
          netId: 'N_VCC',
          source: { deviceId: 'src', portId: 'OUT' },
          target: { deviceId: 'blk_cab', portId: 'P_VCC' },
          signalType: 'dc_control',
        },
        {
          id: 'w2',
          label: 'L2',
          source: { deviceId: 'if_cab', portId: '1' },
          target: { deviceId: 'blk_tmp', portId: 'VIN' },
          signalType: 'dc_control',
        },
        {
          id: 'w3',
          label: 'L3',
          source: { deviceId: 'if_tmp', portId: '1' },
          target: { deviceId: 'load', portId: '1' },
          signalType: 'dc_control',
        },
      ],
      harnesses: [],
    }

    const netlist = buildNetlist(doc)
    expect(netlist.nets).toHaveLength(1)
    expect(netlist.nets[0].id).toBe('N_VCC')
    expect(netlist.nets[0].isCrossSheet).toBe(true)
    expect(netlist.nets[0].sheetIds).toEqual(['Cabinet', 'Overview', 'TempModule'])
    expect(netlist.nets[0].ports).toHaveLength(6)
    expect(netlist.portToNetId['src:OUT']).toBe(netlist.portToNetId['load:1'])
    expect(netlist.danglingPorts).toEqual([])
  })
})
