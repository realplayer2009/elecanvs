import { describe, expect, it } from 'vitest'
import {
  createEvidenceSet,
  extractEvidence,
  formatEvidenceViolation,
  validateEvidenceReferences,
  validatePlanEvidenceReferences,
  validateToolEvidenceReferences,
} from './evidenceGuard.js'

const summaryResult = {
  id: 'demo',
  devices: [
    { id: 'dev_source', tag: 'PS1', symbolId: 'dcdc_converter', portCount: 1 },
    { id: 'dev_relay', tag: 'K1', symbolId: 'coil', portCount: 2 },
  ],
  nets: [{ id: 'net_24v', name: 'E2E_24V' }],
  wireSample: [
    {
      id: 'wire_e2e_1',
      label: 'E2E-001',
      from: 'PS1.OUT+',
      to: 'K1.A1',
    },
  ],
}

describe('extractEvidence', () => {
  it('extracts ids, tags, wire labels, net names and endpoint references from tool JSON', () => {
    const evidence = extractEvidence([summaryResult])
    expect(evidence.deviceIds).toContain('dev_relay')
    expect(evidence.deviceTags).toContain('PS1')
    expect(evidence.symbolIds).toContain('coil')
    expect(evidence.wireIds).toContain('wire_e2e_1')
    expect(evidence.wireLabels).toContain('E2E-001')
    expect(evidence.netIds).toContain('net_24v')
    expect(evidence.netNames).toContain('E2E_24V')
    expect(evidence.portRefs).toContain('PS1.OUT+')
    expect(evidence.portIds).toContain('A1')
  })

  it('reads MCP text content and DSH tool/result wrappers, ignoring errors', () => {
    const evidence = extractEvidence([
      {
        type: 'tool/result',
        data: {
          isError: false,
          content: [{ type: 'text', text: JSON.stringify(summaryResult) }],
        },
      },
      { isError: true, devices: [{ id: 'fabricated', tag: 'FAKE' }] },
    ])
    expect(evidence.deviceIds).toContain('dev_source')
    expect(evidence.deviceIds).not.toContain('fabricated')
  })

  it('extracts full-document ports and terminal-strip references', () => {
    const evidence = extractEvidence([
      {
        strips: [{ deviceId: 'dev_x1', tag: 'X1', totalUnits: 4 }],
        shortingGroups: [{ id: 'sg_1', unitIds: ['1', '2'] }],
        devices: [
          {
            id: 'dev_k1',
            tag: 'K1',
            symbolId: 'coil',
            ports: [{ id: 'A1', label: 'A1' }],
          },
        ],
      },
    ])
    expect(evidence.terminalStripIds).toContain('dev_x1')
    expect(evidence.terminalTags).toContain('X1')
    expect(evidence.shortingGroupIds).toContain('sg_1')
    expect(evidence.portIds).toContain('A1')
  })

  it('uses ids in a successful patch diff as evidence for the follow-up write', () => {
    const evidence = extractEvidence([
      { diff: { modifiedWireIds: ['wire_previewed'], removedDeviceIds: ['dev_removed'] } },
    ])
    expect(evidence.wireIds).toContain('wire_previewed')
    expect(evidence.deviceIds).toContain('dev_removed')
  })
})

describe('validateToolEvidenceReferences', () => {
  const evidence = extractEvidence([summaryResult])

  it('accepts references observed in a successful tool result', () => {
    const result = validateToolEvidenceReferences(
      'elecanvs_apply_patch',
      {
        path: 'demo.json',
        ops: [
          {
            op: 'rename_wire_label',
            id: 'wire_e2e_1',
            label: 'E2E-101',
          },
          {
            op: 'update_wire',
            id: 'wire_e2e_1',
            changes: { source: { deviceId: 'dev_relay', portId: 'A1' } },
          },
        ],
      },
      evidence,
    )
    expect(result).toEqual({ valid: true, violations: [] })
  })

  it('rejects a fabricated wire id while allowing a new wire label', () => {
    const result = validateToolEvidenceReferences(
      'elecanvs_apply_patch',
      { ops: [{ op: 'rename_wire_label', id: 'wire_fabricated', label: 'NEW-101' }] },
      evidence,
    )
    expect(result.valid).toBe(false)
    expect(result.violations).toEqual([
      expect.objectContaining({
        code: 'EVIDENCE_REFERENCE_MISSING',
        kind: 'wireId',
        value: 'wire_fabricated',
        path: '$.ops[0].id',
      }),
    ])
    expect(formatEvidenceViolation(result)).toContain('禁止猜测')
  })

  it('rejects fabricated device ids, tags, wire labels and net names', () => {
    const result = validateEvidenceReferences(
      {
        deviceId: 'dev_fabricated',
        deviceTag: 'FAKE1',
        wireLabel: 'W-FAKE',
        netName: 'NET_FAKE',
      },
      evidence,
    )
    expect(result.valid).toBe(false)
    expect(result.violations.map((item) => item.kind)).toEqual([
      'deviceId',
      'deviceTag',
      'wireLabel',
      'netName',
    ])
  })

  it('validates trace device/port references and terminal strip references', () => {
    expect(
      validateToolEvidenceReferences('elecanvs_trace', { from: 'K1.A1' }, evidence).valid,
    ).toBe(true)
    expect(
      validateToolEvidenceReferences('elecanvs_trace', { from: 'FAKE9.A1' }, evidence).valid,
    ).toBe(false)
    expect(
      validateToolEvidenceReferences('terminal_configure', { strip: 'X1' }, evidence).valid,
    ).toBe(false)
  })

  it('does not require evidence for newly created entities', () => {
    const result = validateToolEvidenceReferences(
      'elecanvs_apply_patch',
      {
        ops: [
          { op: 'add_device', device: { id: 'dev_new', tag: 'NEW1', symbolId: 'coil' } },
          { op: 'upsert_net', net: { id: 'net_new', name: 'NEW_NET' } },
          { op: 'rename_wire_label', id: 'wire_e2e_1', label: 'BRAND_NEW' },
        ],
      },
      evidence,
    )
    expect(result).toEqual({ valid: true, violations: [] })
  })

  it('fails closed when references have no evidence at all', () => {
    const result = validateToolEvidenceReferences(
      'elecanvs_apply_patch',
      { ops: [{ op: 'remove_wire', id: 'wire_guess' }] },
      createEvidenceSet(),
    )
    expect(result.valid).toBe(false)
    expect(result.violations[0]?.kind).toBe('wireId')
  })
})

describe('validatePlanEvidenceReferences', () => {
  it('accepts a plan whose tool arguments came from evidence', () => {
    const result = validatePlanEvidenceReferences(
      {
        steps: [
          {
            tool: 'elecanvs_trace',
            arguments: { from: 'PS1.OUT+', to: 'K1.A1' },
          },
          {
            tool: 'elecanvs_apply_patch',
            args: { ops: [{ op: 'rename_wire_label', id: 'wire_e2e_1', label: 'E2E-101' }] },
          },
        ],
      },
      extractEvidence([summaryResult]),
    )
    expect(result).toEqual({ valid: true, violations: [] })
  })

  it('rejects fabricated references in a planned tool call', () => {
    const result = validatePlanEvidenceReferences(
      { steps: [{ tool: 'elecanvs_trace', arguments: { from: 'PS_FAKE.OUT+' } }] },
      extractEvidence([summaryResult]),
    )
    expect(result.valid).toBe(false)
    expect(result.violations[0]?.path).toBe('$.steps[0].from')
  })
})
