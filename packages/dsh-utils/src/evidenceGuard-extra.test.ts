import { describe, expect, it } from 'vitest'
import {
  extractEvidence,
  validateEvidenceReferences,
  validatePlanEvidenceReferences,
} from './evidenceGuard.js'

describe('extractEvidence collection branches', () => {
  it('reads scalar id arrays and nested domain collections', () => {
    const evidence = extractEvidence([
      { devices: ['PS1', 'K1'], nets: ['N1'], wireIds: ['w1'], groupIds: ['g1'] },
      {
        devices: [{ id: 'dev_1', tag: 'T1', symbolId: 'sym_1' }],
        nets: [{ id: 'net_1', name: 'NET_1' }],
        sheets: [{ id: 'sheet_1' }],
        harnesses: [{ id: 'harness_1', wireIds: ['w2'] }],
        powerBuses: [{ id: 'pb_1', tag: 'PB1', name: 'PB_NET', conductors: [] }],
        groups: [{ id: 'grp_1', label: 'G1', x: 0 }],
        references: [{ id: 'ref_1', targetSheetId: 'sheet_1', signal: 'SIG' }],
        wireSample: [{ id: 'wire_1', label: 'L-1', from: 'T1.1', to: 'T2.2' }],
        shortingGroups: [{ id: 'sg_1' }],
        strips: [{ deviceId: 'strip_1', tag: 'X1', totalUnits: 4 }],
      },
    ])

    expect(evidence.deviceTags).toContain('PS1')
    expect(evidence.netNames).toContain('N1')
    expect(evidence.wireIds).toContain('w1')
    expect(evidence.shortingGroupIds).toContain('g1')
    expect(evidence.deviceIds).toContain('dev_1')
    expect(evidence.symbolIds).toContain('sym_1')
    expect(evidence.netIds).toContain('net_1')
    expect(evidence.sheetIds).toContain('sheet_1')
    expect(evidence.harnessIds).toContain('harness_1')
    expect(evidence.powerBusIds).toContain('pb_1')
    expect(evidence.groupIds).toContain('grp_1')
    expect(evidence.referenceIds).toContain('ref_1')
    expect(evidence.portRefs).toContain('T1.1')
    expect(evidence.terminalStripIds).toContain('strip_1')
    expect(evidence.shortingGroupIds).toContain('sg_1')
  })

  it('ignores non-object results and ports without a device id', () => {
    const evidence = extractEvidence([
      null,
      42,
      { ports: [{ id: 'p1', label: 'L1', pinNumber: '1' }, 'not-a-port'], tag: 'T9' },
    ])

    expect(evidence.portIds).toContain('p1')
    expect(evidence.portRefs.size).toBe(0)
  })
})

describe('validateEvidenceReferences terminal strip branch', () => {
  it('validates strip by strip id or tag when toolName starts with terminal_', () => {
    const evidence = extractEvidence([
      { strips: [{ deviceId: 'strip_1', tag: 'X1', totalUnits: 4 }] },
    ])

    expect(
      validateEvidenceReferences({ strip: 'strip_1' }, evidence, {
        toolName: 'terminal_shorting',
      }).valid,
    ).toBe(true)
    expect(
      validateEvidenceReferences({ strip: 'X1' }, evidence, {
        toolName: 'terminal_shorting',
      }).valid,
    ).toBe(true)
    expect(
      validateEvidenceReferences({ strip: 'X9' }, evidence, {
        toolName: 'terminal_shorting',
      }).valid,
    ).toBe(false)
  })
})

describe('validatePlanEvidenceReferences step fallbacks', () => {
  it('accepts steps using args/parameters/input and skips non-object steps', () => {
    const evidence = extractEvidence([{ devices: [{ id: 'dev_1', tag: 'T1' }] }])
    const plan = {
      steps: [
        'skip-me',
        { tool: 'elecanvs_inspect', args: { deviceId: 'dev_1' } },
        { name: 'x', parameters: { deviceId: 'dev_1' } },
        { input: { deviceId: 'dev_1' } },
      ],
    }
    const result = validatePlanEvidenceReferences(plan, evidence)
    expect(result.valid).toBe(true)
  })
})
