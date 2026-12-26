import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  applyCrossReferences,
  formatDesignation,
  generateCrossReferences,
  parseDesignation,
  validateDrawingConventions,
  validateDesignations,
  type DesignationIssue,
} from './designation.js'
import type { Device, DevicePort, ElecanvsDocument } from './types.js'
import { validateDocumentSchema } from './schema.js'

function device(id: string, tag: string, extra: Partial<Device> = {}): Device {
  return {
    id,
    tag,
    symbolId: 'coil',
    name: tag,
    category: 'test',
    width: 40,
    height: 40,
    x: 0,
    y: 0,
    ports: [],
    ...extra,
  }
}

function contact(
  id: string,
  label: string,
  electricalType: DevicePort['electricalType'],
): DevicePort {
  return { id, label, side: 'top', offset: 0, electricalType }
}

function document(devices: Device[]): ElecanvsDocument {
  return {
    schemaVersion: '1.0',
    id: 'doc',
    title: 'IEC 示例',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    metadata: { project: '示例工程', projectCode: 'M10', revisionNumber: 1 },
    devices,
    nets: [],
    wires: [],
    harnesses: [],
  }
}

describe('IEC 81346 / GB/T 5094 designations', () => {
  it('parses function, location and product levels and round-trips them', () => {
    const parsed = parseDesignation('=A1+B2-K3')
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.designation.kind).toBe('structured')
    expect(parsed.designation.segments).toEqual([
      { level: 'function', prefix: '=', value: 'A1' },
      { level: 'location', prefix: '+', value: 'B2' },
      { level: 'product', prefix: '-', value: 'K3' },
    ])
    expect(formatDesignation(parsed.designation)).toBe('=A1+B2-K3')
  })

  it('preserves a legacy single-level product tag on round-trip', () => {
    const parsed = parseDesignation('K1')
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.designation.kind).toBe('single')
    expect(formatDesignation(parsed.designation)).toBe('K1')
  })

  it.each([
    ['=A1+B2 K3', 'DESIGNATION_INVALID_CHARACTER'],
    ['=A1+', 'DESIGNATION_MISSING_VALUE'],
    ['=A1=Q1-K3', 'DESIGNATION_DUPLICATE_LEVEL'],
    ['-K3+A1', 'DESIGNATION_LEVEL_ORDER'],
    ['=1A-K3', 'DESIGNATION_INVALID_VALUE_START'],
  ])('rejects invalid designation %s with %s', (input, code) => {
    const parsed = parseDesignation(input)
    expect(parsed.ok).toBe(false)
    if (!parsed.ok) expect(parsed.errors.map((error) => error.code)).toContain(code)
  })

  it('reports duplicate tags, invalid formats and missing group references', () => {
    const issues: DesignationIssue[] = validateDesignations(
      document([
        device('d1', '=A1+B2-K3'),
        device('d2', '=A1+B2-K3', { sheetId: 'S2' }),
        device('d3', 'K 3'),
        device('d4', '=A1+B2-Q1', { crossRefGroup: 'MISSING' }),
      ]),
    )
    expect(issues.map((issue) => issue.code)).toEqual(
      expect.arrayContaining([
        'DUPLICATE_DESIGNATION',
        'INVALID_DESIGNATION',
        'MISSING_CROSS_REFERENCE_GROUP',
      ]),
    )
    expect(issues.find((issue) => issue.code === 'DUPLICATE_DESIGNATION')?.deviceId).toBe('d2')
  })

  it('ignores blank annotation tags but checks electrical tags and sheet ownership', () => {
    const doc = document([
      device('note', '', { itemKind: 'annotation' }),
      device('d1', '=A1-K1', { sheetId: 'missing' }),
    ])
    doc.sheets = [{ id: 'S1', name: '主图' }]
    expect(validateDesignations(doc)).toMatchObject([
      { code: 'MISSING_SHEET_REFERENCE', path: 'devices[1].sheetId' },
    ])
  })

  it('checks title-block fields and sheet number formats', () => {
    const doc = document([device('d1', '=A1-K1')])
    doc.sheets = [
      {
        id: 'S1',
        name: '',
        folioNumber: '01',
        paperSize: 'A3',
        scale: '1:1',
      },
      {
        id: 'S2',
        name: '控制',
        folioNumber: '2 / 3',
        paperSize: 'A3',
        scale: '1:0',
      },
    ]
    expect(validateDrawingConventions(doc).map((issue) => issue.code)).toEqual([
      'DRAWING_FIELD_MISSING',
      'DRAWING_FOLIO_INVALID',
      'DRAWING_SCALE_INVALID',
    ])
  })

  it('accepts a complete IEC-style drawing title block and unique folio numbers', () => {
    const doc = document([device('d1', '=A1+B2-K3')])
    doc.sheets = [
      { id: 'S1', name: '功能', folioNumber: '01', paperSize: 'A3', scale: '1:1' },
      { id: 'S2', name: '控制', folioNumber: '2.3', paperSize: 'A3', scale: '2:1' },
    ]
    expect(validateDrawingConventions(doc)).toEqual([])
  })

  it('generates coil/contact cross-references with sheet numbers and applies them immutably', () => {
    const coil = device('coil', 'K1', {
      sheetId: 'S1',
      symbolId: 'coil',
      ports: [contact('A1', 'A1', 'coil'), contact('A2', 'A2', 'coil')],
      meta: { preserved: 'yes' },
    })
    const relayContact = device('contact', 'K1.1', {
      sheetId: 'S2',
      crossRefGroup: 'K1',
      symbolId: 'contact_no',
      ports: [contact('13', '13', 'contact_no'), contact('14', '14', 'contact_no')],
    })
    const doc = document([coil, relayContact])
    doc.sheets = [
      { id: 'S1', name: '供电', folioNumber: '01', paperSize: 'A3', scale: '1:1' },
      { id: 'S2', name: '控制', folioNumber: '2.3', paperSize: 'A3', scale: '1:1' },
    ]

    const refs = generateCrossReferences(doc)
    expect(refs.coil.contacts[0].designation).toBe('K1')
    expect(refs.coil.contacts[0]).toMatchObject({
      designation: 'K1',
      sheet: { sheetId: 'S2', folioNumber: '2.3', title: '控制' },
      contactPairs: [{ terminals: '13-14' }],
    })
    expect(refs.contact.coils[0].designation).toBe('K1')

    const applied = applyCrossReferences(doc)
    expect(applied).not.toBe(doc)
    expect(doc.devices[0].meta).toEqual({ preserved: 'yes' })
    expect(applied.devices[0].meta?.preserved).toBe('yes')
    const stored = JSON.parse(applied.devices[0].meta?.iecCrossReferences as string)
    expect(stored).toEqual(refs.coil)
    expect(stored.contacts[0].label).toBe('K1:13-14 (2.3 控制)')
    expect(applied.devices[0].meta?.iecCrossReferencesVersion).toBe('1')
    expect(applyCrossReferences(applied)).toEqual(applied)
  })

  it('uses relay strip unit tags and NO/COM/NC channel metadata', () => {
    const coil = device('coil', '-K1', {
      ports: [contact('A1', 'A1', 'coil'), contact('A2', 'A2', 'coil')],
    })
    const strip = device('strip', 'K1', {
      symbolId: 'relay_strip',
      ports: [
        {
          id: 'U1_COM',
          label: 'U1_COM',
          side: 'top',
          offset: 0,
          electricalType: 'generic',
          pinNumber: 'K1-COM',
        },
        {
          id: 'U1_NO',
          label: 'U1_NO',
          side: 'top',
          offset: 20,
          electricalType: 'contact_no',
          pinNumber: 'K1-NO',
        },
        {
          id: 'U1_NC',
          label: 'U1_NC',
          side: 'top',
          offset: 40,
          electricalType: 'contact_nc',
          pinNumber: 'K1-NC',
        },
        { id: 'U2_COM', label: 'U2_COM', side: 'top', offset: 60, electricalType: 'generic' },
        { id: 'U2_NO', label: 'U2_NO', side: 'top', offset: 80, electricalType: 'contact_no' },
      ],
      meta: {
        relayUnitCount: 2,
        relayStartNumber: 1,
        relayPrefix: 'K',
        relayChannelModes: 'spdt,spst_no',
      },
    })
    const doc = document([coil, strip])
    doc.sheets = [{ id: 'S1', name: '控制', folioNumber: '2.3', paperSize: 'A3', scale: '1:1' }]

    const refs = generateCrossReferences(doc)
    expect(refs.strip.coils[0].designation).toBe('K1')
    expect(refs.coil.contacts[0].contactPairs).toEqual([
      { kind: 'spdt', terminals: 'COM-NO/NC', unitTag: 'K1' },
      { kind: 'spst_no', terminals: 'COM-NO', unitTag: 'K2' },
    ])
    expect(applyCrossReferences(doc).devices[0].meta?.iecCrossReferences).toContain(
      'K1:COM-NO/NC,COM-NO (2.3 控制)',
    )
  })

  it('cross-references contact-only groups and removes stale generated metadata', () => {
    const first = device('c1', 'K1.1', {
      crossRefGroup: 'K1',
      ports: [contact('13', '13', 'contact_no'), contact('14', '14', 'contact_no')],
      meta: { iecCrossReferences: '{"stale":true}', iecCrossReferencesVersion: '1', keep: 'yes' },
    })
    const second = device('c2', 'K1.2', {
      crossRefGroup: 'K1',
      ports: [contact('23', '23', 'contact_no'), contact('24', '24', 'contact_no')],
    })
    const doc = document([first, second])
    doc.sheets = [{ id: 'S1', name: '控制', folioNumber: '2', paperSize: 'A3', scale: '1:1' }]
    const applied = applyCrossReferences(doc)
    expect(generateCrossReferences(doc).c1.contacts[0].designation).toBe('K1')
    expect(applied.devices[0].meta?.iecCrossReferences).toContain('K1:23-24 (2 控制)')
    expect(applied.devices[0].meta?.keep).toBe('yes')

    const isolated = document([
      device('only', 'K1', {
        ports: [contact('A1', 'A1', 'coil')],
        meta: { iecCrossReferences: 'stale', iecCrossReferencesVersion: '1', keep: 'yes' },
      }),
    ])
    expect(generateCrossReferences(isolated)).toEqual({})
    expect(applyCrossReferences(isolated).devices[0].meta).toEqual({ keep: 'yes' })
  })

  it('does not generate references from invalid tags or disabled relay strip channels', () => {
    const invalidCoil = device('bad', 'K 1', {
      crossRefGroup: 'bad',
      ports: [contact('A1', 'A1', 'coil')],
    })
    const invalidContact = device('bad-contact', 'K1.1', {
      crossRefGroup: 'bad',
      ports: [contact('13', '13', 'contact_no'), contact('14', '14', 'contact_no')],
    })
    expect(generateCrossReferences(document([invalidCoil, invalidContact]))).toEqual({})

    const strip = device('strip', 'K1', {
      symbolId: 'relay_strip',
      ports: [
        { id: 'U1_COM', label: 'U1_COM', side: 'top', offset: 0, electricalType: 'generic' },
        { id: 'U1_NO', label: 'U1_NO', side: 'top', offset: 20, electricalType: 'contact_no' },
        { id: 'U1_NC', label: 'U1_NC', side: 'top', offset: 40, electricalType: 'contact_nc' },
      ],
      meta: { relayDisabledPorts: 'U1_NC' },
    })
    const doc = document([device('coil', 'K1', { ports: [contact('A1', 'A1', 'coil')] }), strip])
    expect(generateCrossReferences(doc).strip.coils[0].designation).toBe('K1')
    expect(generateCrossReferences(doc).coil.contacts[0].contactPairs).toEqual([
      { kind: 'spdt', terminals: 'COM-NO', unitTag: 'K1' },
    ])
  })

  it('keeps the committed IEC example valid and synchronized with generated references', () => {
    const doc = JSON.parse(
      readFileSync(
        new URL(
          '../../../examples/iec-designation-cross-references.elecanvs.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ) as ElecanvsDocument
    expect(validateDocumentSchema(doc).valid).toBe(true)
    expect(validateDesignations(doc)).toEqual([])
    expect(validateDrawingConventions(doc)).toEqual([])
    expect(applyCrossReferences(doc)).toEqual(doc)
  })
})
