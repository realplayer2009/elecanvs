import { describe, expect, it } from 'vitest'
import { ELECANVS_SCHEMA_VERSION } from '@elecanvs/ir'
import { exportEplanExchange, importEplanExchange } from './eplanExchange.js'
import {
  eplanFixtureDocument,
  eplanHandwrittenFixture,
  eplanInvalidReferenceFixture,
} from './eplanFixtures.js'

const DATE = '2025-02-03T04:05:06.000Z'

describe('EPLAN-style open XML/CSV subset', () => {
  it('exports deterministic XML plus four CSV review tables with fixed date', () => {
    const first = exportEplanExchange(eplanFixtureDocument, { date: DATE })
    const second = exportEplanExchange(eplanFixtureDocument, { date: DATE })
    expect(second).toEqual(first)
    expect(first.text).toContain(`date="${DATE}"`)
    expect(first.text).toContain('format="eplan-open-subset"')
    expect(first.text).toContain('ACME &amp; Co')
    expect(first.text).toContain('quoted &quot;value&quot;')
    expect(Object.keys(first.files)).toEqual([
      'eplan-exchange.xml',
      'sheets.csv',
      'devices.csv',
      'terminals.csv',
      'wires.csv',
    ])
    expect(first.files['wires.csv']).toContain('w1,W001,n24')
    expect(first.stats).toEqual({ sheets: 2, devices: 3, terminals: 1, wires: 2, nets: 1 })
    expect(first.warnings.some((warning) => warning.includes('groups'))).toBe(true)
  })

  it('round-trips devices, terminal ports/bridges, nets, sheets and wire vertices', () => {
    const exported = exportEplanExchange(eplanFixtureDocument, { date: DATE })
    const result = importEplanExchange(exported.text)
    expect(result.stats).toEqual(exported.stats)
    expect(result.document.schemaVersion).toBe(ELECANVS_SCHEMA_VERSION)
    expect(result.document.devices).toEqual(eplanFixtureDocument.devices)
    expect(result.document.nets).toEqual(eplanFixtureDocument.nets)
    expect(result.document.wires).toEqual(eplanFixtureDocument.wires)
    expect(result.document.sheets).toEqual(eplanFixtureDocument.sheets)
    expect(result.document.metadata).toEqual({ ...eplanFixtureDocument.metadata, updatedAt: DATE })
    expect(result.warnings).toEqual([])
  })

  it('imports a hand-written XML fixture and honors id/title overrides', () => {
    const result = importEplanExchange(eplanHandwrittenFixture, { id: 'custom', title: '覆写标题' })
    expect(result.document.id).toBe('custom')
    expect(result.document.title).toBe('覆写标题')
    expect(result.document.devices[0].name).toBe('断路器 & 开关')
    expect(result.document.metadata.revisionNumber).toBe(2)
    expect(result.document.wires[0].vertices).toEqual([{ x: 30, y: 40 }])
  })

  it('rejects missing wire endpoint references with a useful message', () => {
    expect(() => importEplanExchange(eplanInvalidReferenceFixture)).toThrow(
      /目标端口不存在：q1.MISSING/,
    )
  })

  it.each([
    ['wrong format', eplanHandwrittenFixture.replace('eplan-open-subset', 'other')],
    ['wrong version', eplanHandwrittenFixture.replace('version="1"', 'version="2"')],
    ['malformed XML', eplanHandwrittenFixture.replace('</ElecanvsExchange>', '')],
    ['missing required tag', eplanHandwrittenFixture.replace('tag="-F1"', '')],
    ['negative width', eplanHandwrittenFixture.replace('width="80"', 'width="-1"')],
    ['non-numeric x', eplanHandwrittenFixture.replace('x="10"', 'x="NaN"')],
    ['bad port offset', eplanHandwrittenFixture.replace('offset="0.5"', 'offset="1.5"')],
    ['bad enum', eplanHandwrittenFixture.replace('signalType="ac_power"', 'signalType="magic"')],
    [
      'DTD/entity',
      eplanHandwrittenFixture.replace('  <Metadata', '<!DOCTYPE x [<!ENTITY a "b">]>\n  <Metadata'),
    ],
  ])('rejects %s', (_name, source) => {
    expect(() => importEplanExchange(source)).toThrow()
  })

  it('rejects invalid device or sheet references during export', () => {
    const badSheet = structuredClone(eplanFixtureDocument)
    badSheet.devices[0].sheetId = 'MISSING'
    expect(() => exportEplanExchange(badSheet)).toThrow(/不存在的图纸/)
    const badWire = structuredClone(eplanFixtureDocument)
    badWire.wires[0].source.portId = 'MISSING'
    const result = exportEplanExchange(badWire)
    expect(result.stats.wires).toBe(1)
    expect(result.warnings.some((warning) => warning.includes('端点不在开放子集'))).toBe(true)
  })

  it('handles a document without explicit sheets using a deterministic synthetic sheet', () => {
    const doc = structuredClone(eplanFixtureDocument)
    doc.sheets = undefined
    for (const device of doc.devices) device.sheetId = undefined
    for (const wire of doc.wires) wire.sheetId = undefined
    const result = exportEplanExchange(doc, { date: DATE })
    expect(result.stats.sheets).toBe(1)
    expect(result.files['sheets.csv']).toContain('S1')
  })

  it('escapes multiline XML descriptions and CSV commas/quotes', () => {
    const doc = structuredClone(eplanFixtureDocument)
    doc.metadata.description = '第一行\n第二行'
    doc.devices[0].spec = 'A,"B"\nC'
    const result = exportEplanExchange(doc, { date: DATE })
    expect(importEplanExchange(result.text).document.metadata.description).toBe('第一行\n第二行')
    expect(result.files['devices.csv']).toContain('"A,""B""\nC"')
  })
})
