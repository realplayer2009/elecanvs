import { describe, expect, it } from 'vitest'
import {
  decodeXmlEntities,
  encodeXml,
  parseXmlDocument,
  xmlChild,
  xmlChildren,
  xmlText,
} from './xml.js'
import {
  inferSignalType,
  normalizeHeader,
  parseCsv,
  parseElectricalType,
  serializeCsv,
} from './csv.js'

describe('browser-safe CSV primitives', () => {
  it('parses BOM, CRLF, quoted commas, escaped quotes and multiline cells', () => {
    const table = parseCsv('\uFEFFTAG,NAME,NOTES\r\n-K1,"接触器, 交流","say ""hi""\r\nnext"\r\n')
    expect(table.headers).toEqual(['TAG', 'NAME', 'NOTES'])
    expect(table.rows[0].cells).toEqual(['-K1', '接触器, 交流', 'say "hi"\r\nnext'])
    expect(table.rows[0].line).toBe(2)
  })

  it('detects semicolon/tab delimiters and accepts explicit delimiter', () => {
    expect(parseCsv('A;B\n1;2').headers).toEqual(['A', 'B'])
    expect(parseCsv('A\tB\n1\t2').headers).toEqual(['A', 'B'])
    expect(parseCsv('A|B\n1|2', { delimiter: '|' }).headers).toEqual(['A', 'B'])
  })

  it('skips blank rows and rejects duplicate/empty headers and unclosed quotes', () => {
    expect(parseCsv('\nTAG,NAME\n\n-K1,线圈\n').rows).toHaveLength(1)
    expect(() => parseCsv('TAG,TAG\n1,2')).toThrow(/表头重复/)
    expect(() => parseCsv('TAG,\n1,2')).toThrow(/空列名/)
    expect(() => parseCsv('TAG\n"unclosed')).toThrow(/未闭合的引号/)
    expect(() => parseCsv('')).toThrow(/为空或缺少表头/)
  })

  it('serializes commas, quotes and newlines deterministically', () => {
    const csv = serializeCsv(
      ['A', 'B'],
      [
        ['x,y', '"z"'],
        ['line\nnext', undefined],
      ],
    )
    expect(csv).toBe('A,B\r\n"x,y","""z"""\r\n"line\nnext",\r\n')
    expect(parseCsv(csv).rows.map((row) => row.cells)).toEqual([
      ['x,y', '"z"'],
      ['line\nnext', ''],
    ])
  })

  it('normalizes headers and infers common signal/electrical types', () => {
    expect(normalizeHeader(' WIRE_NUMBER ')).toBe('wirenumber')
    expect(inferSignalType('24VDC')).toBe('power_24v')
    expect(inferSignalType('CAN_BUS')).toBe('can_bus')
    expect(parseElectricalType('contact-no')).toBe('contact_no')
    expect(parseElectricalType('unknown')).toBeUndefined()
  })
})

describe('browser-safe strict XML subset', () => {
  it('parses namespaces, comments, CDATA, numeric entities and self-closing elements', () => {
    const root = parseXmlDocument(
      '<x:root xmlns:x="urn:test"><!--ok--><x:item a="1 &amp; 2"/><x:text><![CDATA[a < b]]>&#x41;</x:text></x:root>',
    )
    expect(root.name).toBe('x:root')
    expect(root.children).toHaveLength(2)
    expect(xmlChild(root, 'x:item')?.attrs.a).toBe('1 & 2')
    expect(xmlText(xmlChild(root, 'x:text'))).toBe('a < bA')
    expect(xmlChildren(root, 'x:text')[0].children).toEqual([])
  })

  it('escapes all XML-sensitive characters and decodes named entities', () => {
    expect(encodeXml('<&>"\'')).toBe('&lt;&amp;&gt;&quot;&apos;')
    expect(decodeXmlEntities('&lt;&amp;&gt;&quot;&apos;')).toBe('<&>"\'')
  })

  it('rejects mismatched tags, malformed attributes, DTDs and excessive input', () => {
    expect(() => parseXmlDocument('<a><b></a>')).toThrow(/标签不匹配/)
    expect(() => parseXmlDocument('<a x=1/>')).toThrow(/属性格式非法/)
    expect(() => parseXmlDocument('<!DOCTYPE a><a/>')).toThrow(/不支持 DTD/)
    expect(() => parseXmlDocument('<a>', 2)).toThrow(/大小上限/)
  })
})
