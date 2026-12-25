import { describe, expect, it } from 'vitest'
import { runErc, validateDocument } from '@elecanvs/ir'
import { importQetXml, importQetXmlDetailed } from './qet.js'

describe('importQetXml', () => {
  it('parses single-quoted attributes and self-closing elements', () => {
    const doc = importQetXml(
      `
      <project title='Single &amp; quote'>
        <diagram title='First folio'>
          <elements>
            <element uuid='{coil}' type='embed://coil.elmt' x='10' y='20'>
              <elementInformation name='label'>KM1</elementInformation>
              <terminals>
                <terminal id='a1' name='A1' orientation='0'/>
                <terminal id='a2' name='A2' orientation='2'/>
              </terminals>
            </element>
            <element uuid='{unknown}' type='embed://mystery.elmt' x='30' y='40'/>
          </elements>
        </diagram>
      </project>`,
      'qet_single_quotes',
    )

    expect(doc.title).toBe('First folio')
    expect(doc.devices).toHaveLength(2)
    expect(doc.devices[0].ports.map((port) => port.label)).toEqual(['A1', 'A2'])
    expect(validateDocument(doc).valid).toBe(true)
    expect(runErc(doc).filter((issue) => issue.severity === 'error')).toEqual([])
  })

  it('derives stable device and port ids from QET uuid and terminal ids', () => {
    const doc = importQetXml(
      `
      <project>
        <diagram>
          <elements>
            <element uuid='{km-1}' type='embed://coil.elmt'>
              <terminals>
                <terminal id='A2' name='A2' orientation='2'/>
                <terminal id='A1' name='A1' orientation='0'/>
              </terminals>
            </element>
            <element uuid='{contact-1}' type='embed://contact_no.elmt'>
              <terminals>
                <terminal id='14' name='14' orientation='2'/>
                <terminal id='13' name='13' orientation='0'/>
              </terminals>
            </element>
          </elements>
          <conductors>
            <conductor num='101' terminal1='13' terminal2='A1'/>
          </conductors>
        </diagram>
      </project>`,
      'qet_stable_ids',
    )

    expect(doc.devices[0].id).toBe('dev_{km-1}')
    expect(doc.devices[0].meta?.qetUuid).toBe('{km-1}')
    expect(doc.devices[0].ports.map((port) => port.id)).toEqual(['TA2', 'TA1'])
    expect(doc.devices[1].ports.map((port) => port.id)).toEqual(['T14', 'T13'])
    expect(doc.wires[0].source).toEqual({ deviceId: 'dev_{contact-1}', portId: 'T13' })
    expect(doc.wires[0].target).toEqual({ deviceId: 'dev_{km-1}', portId: 'TA1' })
    expect(validateDocument(doc).valid).toBe(true)
    expect(runErc(doc).filter((issue) => issue.severity === 'error')).toEqual([])
  })

  it('resolves repeated terminal ids through the conductor element uuid', () => {
    const doc = importQetXml(
      `<project><diagram>
        <elements>
          <element uuid='{first}' type='embed://contact_no.elmt'>
            <terminals><terminal id='13' name='13'/></terminals>
          </element>
          <element uuid='{second}' type='embed://contact_no.elmt'>
            <terminals><terminal id='13' name='13'/></terminals>
          </element>
        </elements>
        <conductors>
          <conductor num='101' element1='{first}' terminal1='13' element2='{second}' terminal2='13'/>
        </conductors>
      </diagram></project>`,
      'qet_repeated_terminal_ids',
    )

    expect(doc.wires).toHaveLength(1)
    expect(doc.wires[0].source).toEqual({ deviceId: 'dev_{first}', portId: 'T13' })
    expect(doc.wires[0].target).toEqual({ deviceId: 'dev_{second}', portId: 'T13' })
    expect(validateDocument(doc).valid).toBe(true)
    expect(runErc(doc).filter((issue) => issue.severity === 'error')).toEqual([])
  })

  it('skips legacy conductors when a terminal id is not globally unique', () => {
    const { document: doc, warnings } = importQetXmlDetailed(
      `<project><diagram>
        <elements>
          <element uuid='{first}' type='embed://contact_no.elmt'>
            <terminals><terminal id='13'/></terminals>
          </element>
          <element uuid='{second}' type='embed://contact_no.elmt'>
            <terminals><terminal id='13'/></terminals>
          </element>
          <element uuid='{load}' type='embed://motor.elmt'>
            <terminals><terminal id='U'/></terminals>
          </element>
        </elements>
        <conductors>
          <conductor num='101' terminal1='13' terminal2='U'/>
        </conductors>
      </diagram></project>`,
      'qet_ambiguous_legacy_terminal',
    )

    expect(doc.wires).toHaveLength(0)
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain('端子 13 在多个元素中重复')
    expect(doc.metadata.description).toContain('端子 13 在多个元素中重复')
    expect(validateDocument(doc).valid).toBe(true)
  })

  it('treats legacy terminal ids repeated across folios as ambiguous', () => {
    const { document: doc, warnings } = importQetXmlDetailed(
      `<project>
        <diagram title='First' folio='1'>
          <elements>
            <element uuid='{first}' type='embed://contact_no.elmt'>
              <terminals><terminal id='13'/></terminals>
            </element>
            <element uuid='{first-load}' type='embed://motor.elmt'>
              <terminals><terminal id='U'/></terminals>
            </element>
          </elements>
          <conductors><conductor num='101' terminal1='13' terminal2='U'/></conductors>
        </diagram>
        <diagram title='Second' folio='2'>
          <elements>
            <element uuid='{second}' type='embed://contact_no.elmt'>
              <terminals><terminal id='13'/></terminals>
            </element>
            <element uuid='{second-load}' type='embed://motor.elmt'>
              <terminals><terminal id='U'/></terminals>
            </element>
          </elements>
        </diagram>
      </project>`,
      'qet_cross_folio_legacy_ambiguity',
    )

    expect(doc.wires).toHaveLength(0)
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain('端子 13 在多个元素中重复')
    expect(validateDocument(doc).valid).toBe(true)
  })

  it('does not fall back to an arbitrary port for an unresolved conductor endpoint', () => {
    const { document: doc, warnings } = importQetXmlDetailed(
      `<project><diagram>
        <elements>
          <element uuid='{first}' type='embed://contact_no.elmt'>
            <terminals><terminal id='13'/><terminal id='14'/></terminals>
          </element>
          <element uuid='{second}' type='embed://motor.elmt'>
            <terminals><terminal id='U'/></terminals>
          </element>
        </elements>
        <conductors>
          <conductor num='101' element1='{first}' terminal1='13' element2='{second}' terminal2='U'/>
          <conductor num='102' element1='{first}' terminal1='missing' element2='{second}' terminal2='U'/>
        </conductors>
      </diagram></project>`,
      'qet_unresolved_conductor',
    )

    expect(doc.wires).toHaveLength(1)
    expect(doc.wires[0].label).toBe('101')
    expect(doc.wires[0].source).toEqual({ deviceId: 'dev_{first}', portId: 'T13' })
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain('元素 {first} 下不存在端子 missing')
    expect(validateDocument(doc).valid).toBe(true)
  })

  it('maps common QET symbols and falls back to generic_component', () => {
    const cases = [
      ['embed://contactors/coil.elmt', 'contactor_coil'],
      ['embed://contactors/contact_no.elmt', 'contact_no'],
      ['embed://contactors/contact_nc.elmt', 'contact_nc'],
      ['embed://protection/breaker_qf.elmt', 'breaker_qf'],
      ['embed://protection/fuse_fu.elmt', 'fuse_fu'],
      ['embed://controls/pushbutton_no.elmt', 'pushbutton_no'],
      ['embed://controls/pushbutton_nc.elmt', 'pushbutton_nc'],
      ['embed://controls/indicator_lamp.elmt', 'indicator_lamp'],
      ['embed://motors/motor.elmt', 'motor'],
      ['embed://ground/ground_symbol.elmt', 'ground_symbol'],
      ['embed://terminals/terminal_strip.elmt', 'terminal_strip'],
      ['embed://terminals/terminal_block.elmt', 'terminal_block'],
      ['embed://vendor/unknown.elmt', 'generic_component'],
    ] as const
    const elements = cases
      .map(
        ([type], index) =>
          `<element uuid='{sym-${index}}' type='${type}' x='${index * 120}' y='120'/>`,
      )
      .join('\n')
    const doc = importQetXml(
      `<project><diagram><elements>${elements}</elements></diagram></project>`,
      'qet_symbols',
    )

    expect(doc.devices.map((device) => device.symbolId)).toEqual(cases.map(([, symbol]) => symbol))
    expect(validateDocument(doc).valid).toBe(true)
    expect(runErc(doc).filter((issue) => issue.severity === 'error')).toEqual([])
  })

  it('preserves conductor metadata and maps textual signal types', () => {
    const doc = importQetXml(
      `<project><diagram>
        <elements>
          <element uuid='{source}' type='embed://breaker_qf.elmt'>
            <terminals><terminal id='L1'/><terminal id='L2'/></terminals>
          </element>
          <element uuid='{load}' type='embed://motor.elmt'>
            <terminals><terminal id='U'/><terminal id='V'/></terminals>
          </element>
        </elements>
        <conductors>
          <conductor terminal1='L1' terminal2='U' num='L1' section='2.5' color='#ff0000' type='power'/>
          <conductor terminal1='L2' terminal2='V' section='0.5' color='#00ff00'>CAN-H</conductor>
        </conductors>
      </diagram></project>`,
      'qet_wires',
    )

    expect(doc.wires[0]).toMatchObject({
      label: 'L1',
      gauge: '2.5',
      color: '#ff0000',
      signalType: 'ac_power',
    })
    expect(doc.wires[1]).toMatchObject({
      label: 'CAN-H',
      gauge: '0.5',
      color: '#00ff00',
      signalType: 'can_bus',
    })
    expect(validateDocument(doc).valid).toBe(true)
    expect(runErc(doc).filter((issue) => issue.severity === 'error')).toEqual([])
  })

  it('imports every diagram folio as a unique sheet and keeps wiring sheet-local', () => {
    const doc = importQetXml(
      `<project>
        <diagram title='Control' folio='1'>
          <elements>
            <element uuid='{first}' type='embed://contact_no.elmt'>
              <terminals><terminal id='13'/></terminals>
            </element>
            <element uuid='{first-load}' type='embed://motor.elmt'>
              <terminals><terminal id='U'/></terminals>
            </element>
          </elements>
          <conductors>
            <conductor num='101' element1='{first}' terminal1='13' element2='{first-load}' terminal2='U'/>
          </conductors>
        </diagram>
        <diagram title='Power' folio='2'>
          <elements>
            <element uuid='{second}' type='embed://contact_no.elmt'>
              <terminals><terminal id='13'/></terminals>
            </element>
            <element uuid='{second-load}' type='embed://motor.elmt'>
              <terminals><terminal id='U'/></terminals>
            </element>
          </elements>
          <conductors>
            <conductor num='201' element1='{second}' terminal1='13' element2='{second-load}' terminal2='U'/>
          </conductors>
        </diagram>
      </project>`,
      'qet_folio',
    )

    expect(doc.title).toBe('Control')
    expect(doc.sheets).toHaveLength(2)
    expect(doc.sheets?.map((sheet) => [sheet.name, sheet.folioNumber])).toEqual([
      ['Control', '1'],
      ['Power', '2'],
    ])
    expect(new Set(doc.sheets?.map((sheet) => sheet.id)).size).toBe(2)
    expect(doc.devices).toHaveLength(4)
    expect(doc.wires).toHaveLength(2)
    expect(doc.devices[0].sheetId).toBe(doc.sheets?.[0].id)
    expect(doc.devices[2].sheetId).toBe(doc.sheets?.[1].id)
    expect(doc.wires[0].source).toEqual({ deviceId: 'dev_{first}', portId: 'T13' })
    expect(doc.wires[1].source).toEqual({ deviceId: 'dev_{second}', portId: 'T13' })
    expect(doc.metadata.description).toContain('2 个 folio')
    expect(validateDocument(doc).valid).toBe(true)
    expect(runErc(doc).filter((issue) => issue.severity === 'error')).toEqual([])
  })

  it('keeps sheet ids unique when folio numbers repeat', () => {
    const doc = importQetXml(
      `<project>
        <diagram title='First' folio='1'>
          <elements><element uuid='{same}' type='embed://contact_no.elmt'/></elements>
        </diagram>
        <diagram title='Second' folio='1'>
          <elements><element uuid='{same}' type='embed://motor.elmt'/></elements>
        </diagram>
      </project>`,
      'qet_duplicate_folio_numbers',
    )

    expect(doc.sheets).toHaveLength(2)
    expect(new Set(doc.sheets?.map((sheet) => sheet.id)).size).toBe(2)
    expect(doc.sheets?.map((sheet) => sheet.folioNumber)).toEqual(['1', '1'])
    expect(doc.devices).toHaveLength(2)
    expect(new Set(doc.devices.map((device) => device.id)).size).toBe(2)
    expect(doc.devices[0].sheetId).toBe(doc.sheets?.[0].id)
    expect(doc.devices[1].sheetId).toBe(doc.sheets?.[1].id)
    expect(validateDocument(doc).valid).toBe(true)
  })

  it('reports unsupported diagram and element nodes instead of silently dropping them', () => {
    const { document: doc, warnings } = importQetXmlDetailed(
      `<project><diagram title='Unsupported' folio='7'>
        <elements>
          <element uuid='{first}' type='embed://contact_no.elmt'>
            <terminals><terminal id='13'/></terminals>
            <text>Unsupported annotation</text>
          </element>
        </elements>
        <notes>Unsupported folio note</notes>
      </diagram></project>`,
      'qet_unsupported_nodes',
    )

    expect(warnings).toHaveLength(2)
    expect(warnings[0]).toContain('不支持的图纸节点 notes×1')
    expect(warnings[1]).toContain('不支持的元件节点 text×1')
    expect(doc.metadata.description).toContain('不支持的图纸节点 notes×1')
    expect(doc.metadata.description).toContain('不支持的元件节点 text×1')
    expect(validateDocument(doc).valid).toBe(true)
  })
})
