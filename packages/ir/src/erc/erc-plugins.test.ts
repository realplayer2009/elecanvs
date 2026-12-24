import { describe, expect, it } from 'vitest'
import {
  DEFAULT_ERC_PROFILES,
  SAMPLE_10KV_SECONDARY,
  SAMPLE_ROBOTICS_HARNESS,
  applyPatch,
  runErc,
  runErcWithProfile,
  type Device,
  type ErcRule,
} from '../index.js'

function makeCanTerminator(id: string, tag: string, x: number): Device {
  return {
    id,
    tag,
    symbolId: 'can_terminator',
    name: 'CAN 120Ω 终端电阻',
    category: '机器人控制与驱动',
    width: 92,
    height: 64,
    x,
    y: 225,
    spec: '120Ω',
    ports: [
      { id: 'H', label: 'H', side: 'left', offset: 0.35, electricalType: 'can_h' },
      { id: 'L', label: 'L', side: 'left', offset: 0.65, electricalType: 'can_l' },
    ],
  }
}

function attachTerminators(count: number) {
  let doc = structuredClone(SAMPLE_ROBOTICS_HARNESS)
  for (let i = 1; i <= count; i++) {
    const devId = `rb_rt${i}`
    const anchor = i === 1 ? 'rb_drv2' : 'rb_u1'
    const res = applyPatch(doc, [
      { op: 'add_device', device: makeCanTerminator(devId, `RT${i}`, 800 + i * 100) },
      {
        op: 'add_wire',
        wire: {
          id: `rw_term_${i}_h`,
          label: `CANH-T${i}`,
          netId: 'net_canh',
          source: { deviceId: anchor, portId: 'CAN_H' },
          target: { deviceId: devId, portId: 'H' },
          signalType: 'can_bus',
          gauge: '0.5mm²',
        },
      },
      {
        op: 'add_wire',
        wire: {
          id: `rw_term_${i}_l`,
          label: `CANL-T${i}`,
          netId: 'net_canl',
          source: { deviceId: anchor, portId: 'CAN_L' },
          target: { deviceId: devId, portId: 'L' },
          signalType: 'can_bus',
          gauge: '0.5mm²',
        },
      },
    ])
    expect(res.errors).toEqual([])
    doc = res.document
  }
  return doc
}

describe('ERC plugin registry & CAN topology', () => {
  it('supports default, power-secondary, and robotics-harness profiles', () => {
    expect(DEFAULT_ERC_PROFILES.default).toBeDefined()
    expect(DEFAULT_ERC_PROFILES['power-secondary']).toBeDefined()
    expect(DEFAULT_ERC_PROFILES['robotics-harness']).toBeDefined()

    const robotWithPowerProfile = runErcWithProfile(SAMPLE_ROBOTICS_HARNESS, 'power-secondary')
    expect(robotWithPowerProfile.some((i) => i.code === 'WARN_CAN_NO_TERMINATION')).toBe(false)

    const kvWithRobotProfile = runErcWithProfile(SAMPLE_10KV_SECONDARY, 'robotics-harness')
    expect(kvWithRobotProfile.some((i) => i.code === 'WARN_CT_UNGROUNDED')).toBe(false)
    expect(kvWithRobotProfile.some((i) => i.code === 'WARN_CT_OPEN_CIRCUIT')).toBe(false)

    // runErc equals default profile
    expect(runErc(SAMPLE_ROBOTICS_HARNESS)).toEqual(
      runErcWithProfile(SAMPLE_ROBOTICS_HARNESS, 'default'),
    )
  })

  it('supports custom rule registration, domain scoping, disabledRules, and severityOverrides', () => {
    const customRule: ErcRule = {
      id: 'custom-wire-count',
      severity: 'info',
      domains: ['robotics-harness'],
      check(ctx) {
        return [
          {
            id: 'tmp',
            code: 'INFO_CUSTOM_NET_CHECK',
            severity: 'info',
            message: `自定义规则检测到 ${ctx.netlist.summary.netCount} 个网络`,
            suggestion: '仅用于测试',
            deviceIds: [],
            wireIds: [],
          },
        ]
      },
    }

    // Runs on robotics-harness with overridden severity
    const overridden = runErcWithProfile(
      SAMPLE_ROBOTICS_HARNESS,
      {
        id: 'strict-custom',
        enabledRules: ['custom-wire-count'],
        severityOverrides: { 'custom-wire-count': 'error' },
      },
      [customRule],
    )
    expect(overridden).toHaveLength(1)
    expect(overridden[0].code).toBe('INFO_CUSTOM_NET_CHECK')
    expect(overridden[0].severity).toBe('error')

    // Skipped on power-secondary due to domain scoping
    const skippedByDomain = runErcWithProfile(
      SAMPLE_10KV_SECONDARY,
      { id: 'only-custom', enabledRules: ['custom-wire-count'] },
      [customRule],
    )
    expect(skippedByDomain).toEqual([])

    // Disabled explicitly by disabledRules
    const disabled = runErcWithProfile(
      SAMPLE_ROBOTICS_HARNESS,
      { id: 'disable-custom', disabledRules: ['custom-wire-count'] },
      [customRule],
    )
    expect(disabled.some((i) => i.code === 'INFO_CUSTOM_NET_CHECK')).toBe(false)
  })

  it('evaluates CAN bus termination topology for 0, 1, 2, and 3 terminators', () => {
    // 0 terminators -> WARN_CAN_NO_TERMINATION
    const issues0 = runErcWithProfile(attachTerminators(0), 'robotics-harness')
    expect(
      issues0.some((i) => i.code === 'WARN_CAN_NO_TERMINATION' && i.severity === 'warning'),
    ).toBe(true)
    expect(issues0.some((i) => i.code === 'INFO_CAN_SINGLE_TERMINATION')).toBe(false)
    expect(issues0.some((i) => i.code === 'WARN_CAN_EXCESS_TERMINATION')).toBe(false)

    // 1 terminator -> INFO_CAN_SINGLE_TERMINATION (no WARN_CAN_NO_TERMINATION for legacy compatibility)
    const issues1 = runErcWithProfile(attachTerminators(1), 'robotics-harness')
    expect(issues1.some((i) => i.code === 'WARN_CAN_NO_TERMINATION')).toBe(false)
    expect(
      issues1.some((i) => i.code === 'INFO_CAN_SINGLE_TERMINATION' && i.severity === 'info'),
    ).toBe(true)
    expect(issues1.some((i) => i.code === 'WARN_CAN_EXCESS_TERMINATION')).toBe(false)

    // 2 terminators -> clean
    const issues2 = runErcWithProfile(attachTerminators(2), 'robotics-harness')
    expect(issues2.some((i) => i.code === 'WARN_CAN_NO_TERMINATION')).toBe(false)
    expect(issues2.some((i) => i.code === 'INFO_CAN_SINGLE_TERMINATION')).toBe(false)
    expect(issues2.some((i) => i.code === 'WARN_CAN_EXCESS_TERMINATION')).toBe(false)

    // 3 terminators -> WARN_CAN_EXCESS_TERMINATION
    const issues3 = runErcWithProfile(attachTerminators(3), 'robotics-harness')
    expect(issues3.some((i) => i.code === 'WARN_CAN_NO_TERMINATION')).toBe(false)
    expect(issues3.some((i) => i.code === 'INFO_CAN_SINGLE_TERMINATION')).toBe(false)
    expect(
      issues3.some((i) => i.code === 'WARN_CAN_EXCESS_TERMINATION' && i.severity === 'warning'),
    ).toBe(true)
  })

  it('registers sheet-hierarchy rule in built-in profiles and honors disabledRules', () => {
    const doc = structuredClone(SAMPLE_ROBOTICS_HARNESS)
    doc.sheets = [
      { id: 'S1', name: 'One', parentSheetId: 'S2' },
      { id: 'S2', name: 'Two', parentSheetId: 'S1' },
    ]
    expect(runErc(doc).some((i) => i.code === 'ERR_SHEET_CYCLE')).toBe(true)
    expect(
      runErcWithProfile(doc, { id: 'no-hier', disabledRules: ['sheet-hierarchy'] }).some(
        (i) => i.code === 'ERR_SHEET_CYCLE',
      ),
    ).toBe(false)
  })
})
