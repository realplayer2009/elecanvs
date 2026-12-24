import { describe, expect, it } from 'vitest'
import {
  SAMPLE_10KV_SECONDARY,
  SAMPLE_CABINET_WIRING,
  SAMPLE_ROBOTICS_HARNESS,
  buildNetlist,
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
})
