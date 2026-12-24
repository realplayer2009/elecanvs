import { describe, expect, it } from 'vitest'
import { runErc, validateDocument } from '@elecanvs/ir'
import { importQetXml } from './qet.js'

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

  it('imports only the first diagram folio and records it as one sheet', () => {
    const doc = importQetXml(
      `<project>
        <diagram title='Control' folio='1'>
          <elements><element uuid='{first}' type='embed://contact_no.elmt'/></elements>
        </diagram>
        <diagram title='Ignored' folio='2'>
          <elements><element uuid='{second}' type='embed://motor.elmt'/></elements>
          <conductors><conductor terminal1='missing' terminal2='also-missing'/></conductors>
        </diagram>
      </project>`,
      'qet_folio',
    )

    expect(doc.title).toBe('Control')
    expect(doc.sheets).toHaveLength(1)
    expect(doc.sheets?.[0]).toMatchObject({ name: 'Control', folioNumber: '1' })
    expect(doc.devices).toHaveLength(1)
    expect(doc.devices[0].meta?.qetUuid).toBe('{first}')
    expect(doc.devices[0].sheetId).toBe(doc.sheets?.[0].id)
    expect(doc.wires).toHaveLength(0)
    expect(doc.metadata.description).toContain('忽略 1 个其他 folio')
    expect(validateDocument(doc).valid).toBe(true)
    expect(runErc(doc).filter((issue) => issue.severity === 'error')).toEqual([])
  })
})
