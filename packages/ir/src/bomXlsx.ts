import { createZip, readZip } from './zipStore.js'
import type { ElecanvsDocument } from './types.js'
import { validateDocumentIntegrity } from './validate.js'

export const BOM_XLSX_FORMAT = 'elecanvs-bom-xlsx'
export const BOM_XLSX_SHEET = 'BOM'
export const BOM_XLSX_COLUMNS = [
  { key: 'id', header: 'id' },
  { key: 'index', header: '序号' },
  { key: 'name', header: '名称' },
  { key: 'symbolId', header: '符号类型' },
  { key: 'spec', header: '型号/规格' },
  { key: 'manufacturer', header: '厂商' },
  { key: 'quantity', header: '数量' },
  { key: 'tags', header: '位号列表' },
] as const

export type BomColumnKey = (typeof BOM_XLSX_COLUMNS)[number]['key']

export interface BomRow {
  /** Stable import identity: `d:<device-id>` for a device group, `h:<harness-id>`. */
  id: string
  index: number
  name: string
  symbolId: string
  spec: string
  manufacturer: string
  quantity: number
  tags: string
}

export interface BomWorkbook {
  sheetName: string
  columns: string[]
  rows: BomRow[]
}

export interface BomXlsxOptions {
  /** Select a worksheet by exact name. Defaults to the first worksheet. */
  sheetName?: string
  /** Select a worksheet by zero-based index. Defaults to the first worksheet. */
  sheetIndex?: number
}

export interface BomImportOptions extends BomXlsxOptions {
  /** Allow rows to be omitted (deletion) without creating/deleting IR entities. */
  allowMissingRows?: boolean
}

const encoder = new TextEncoder()
const decoder = new TextDecoder()

function xmlEscape(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
    .replace(/\p{Cc}/gu, (character) => (['\t', '\n', '\r'].includes(character) ? character : ''))
}

function xmlUnescape(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (match, entity: string) => {
    const normalized = entity.toLowerCase()
    if (normalized.startsWith('#x'))
      return String.fromCodePoint(Number.parseInt(entity.slice(2), 16))
    if (normalized.startsWith('#'))
      return String.fromCodePoint(Number.parseInt(entity.slice(1), 10))
    return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[normalized] ?? match
  })
}

function attribute(tag: string, name: string): string | undefined {
  return tag.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`, 'i'))?.[1]
}

function textOf(xml: string, tag: string): string {
  return [
    ...xml.matchAll(
      new RegExp(`<(?:[\\w]+:)?${tag}\\b[^>]*>([\\s\\S]*?)</(?:[\\w]+:)?${tag}>`, 'gi'),
    ),
  ]
    .map((match) =>
      [...match[1].matchAll(/<(?:[\w]+:)?t\b[^>]*>([\s\S]*?)<\/(?:[\w]+:)?t>/gi)]
        .map((text) => xmlUnescape(text[1]))
        .join(''),
    )
    .join('')
}

function columnNumber(reference: string): number {
  const letters = reference.match(/^[A-Za-z]+/)?.[0]?.toUpperCase()
  if (!letters) throw new TypeError(`Invalid spreadsheet cell reference: ${reference}`)
  let value = 0
  for (const letter of letters) value = value * 26 + letter.charCodeAt(0) - 64
  return value - 1
}

function normalizeEntryPath(base: string, target: string): string {
  const joined = target.startsWith('/') ? target.slice(1) : `${base}${target}`
  const parts: string[] = []
  for (const part of joined.split('/')) {
    if (!part || part === '.') continue
    if (part === '..') parts.pop()
    else parts.push(part)
  }
  return parts.join('/')
}

interface SheetLocation {
  name: string
  path: string
}

function worksheetLocations(entries: Map<string, Uint8Array>): SheetLocation[] {
  const workbook = entries.get('xl/workbook.xml')
  const relationships = entries.get('xl/_rels/workbook.xml.rels')
  if (!workbook || !relationships) throw new TypeError('Invalid XLSX: workbook parts are missing')
  const relMap = new Map<string, string>()
  for (const match of decoder.decode(relationships).matchAll(/<[^>]*\bRelationship\b[^>]*>/gi)) {
    const id = attribute(match[0], 'Id')
    const target = attribute(match[0], 'Target')
    if (id && target && !attribute(match[0], 'TargetMode')?.toLowerCase().includes('external')) {
      relMap.set(id, normalizeEntryPath('xl/', target))
    }
  }
  const locations: SheetLocation[] = []
  for (const match of decoder.decode(workbook).matchAll(/<[^>]*\bsheet\b[^>]*>/gi)) {
    const name = attribute(match[0], 'name')
    const id = attribute(match[0], 'r:id') ?? attribute(match[0], 'id')
    const path = id ? relMap.get(id) : undefined
    if (name && path) locations.push({ name: xmlUnescape(name), path })
  }
  if (locations.length === 0) throw new TypeError('Invalid XLSX: no worksheets found')
  return locations
}

function selectSheet(entries: Map<string, Uint8Array>, options: BomXlsxOptions): SheetLocation {
  const sheets = worksheetLocations(entries)
  if (options.sheetName !== undefined) {
    const found = sheets.find((sheet) => sheet.name === options.sheetName)
    if (!found) throw new TypeError(`XLSX worksheet not found: ${options.sheetName}`)
    return found
  }
  const index = options.sheetIndex ?? 0
  if (!Number.isInteger(index) || index < 0 || index >= sheets.length) {
    throw new TypeError(`XLSX worksheet index out of range: ${index}`)
  }
  return sheets[index]
}

function sharedStrings(entries: Map<string, Uint8Array>): string[] {
  const part = entries.get('xl/sharedStrings.xml')
  if (!part) return []
  return [...decoder.decode(part).matchAll(/<[^>]*\bsi\b[^>]*>([\s\S]*?)<\/[^>]*\bsi\s*>/gi)].map(
    (match) =>
      [...match[1].matchAll(/<(?:[\w]+:)?t\b[^>]*>([\s\S]*?)<\/(?:[\w]+:)?t>/gi)]
        .map((text) => xmlUnescape(text[1]))
        .join(''),
  )
}

function cellValue(cell: string, strings: string[]): string {
  const type = attribute(cell, 't') ?? ''
  const raw = cell.match(/<[^>]*\bv\b[^>]*>([\s\S]*?)<\/[^>]*\bv\s*>/i)?.[1]
  if (type === 'inlineStr') return textOf(cell, 'is')
  if (type === 's') return raw === undefined ? '' : (strings[Number(raw)] ?? '')
  if (type === 'b') return raw === '1' ? 'TRUE' : 'FALSE'
  return raw === undefined ? '' : xmlUnescape(raw)
}

function parseSheet(xml: string, strings: string[], sheetName: string): BomWorkbook {
  const matrix: string[][] = []
  for (const row of xml.matchAll(/<[^>]*\brow\b[^>]*>([\s\S]*?)<\/[^>]*\brow\s*>/gi)) {
    const values: string[] = []
    for (const cell of row[1].matchAll(/<[^>]*\bc\b[^>]*>([\s\S]*?)<\/[^>]*\bc\s*>/gi)) {
      const index = columnNumber(attribute(cell[0], 'r') ?? '')
      while (values.length < index) values.push('')
      values[index] = cellValue(cell[0], strings).trim()
    }
    matrix.push(values)
  }
  while (matrix.length > 0 && matrix[matrix.length - 1].every((cell) => cell === '')) matrix.pop()
  const header = matrix.shift() ?? []
  if (header.length === 0) throw new TypeError('BOM worksheet is empty: header row is required')
  const required: string[] = BOM_XLSX_COLUMNS.map((column) => column.header)
  const missing = required.filter((name) => !header.includes(name))
  if (missing.length > 0)
    throw new TypeError(`BOM worksheet is missing required columns: ${missing.join(', ')}`)
  const unknown = header.filter((name) => name && !required.includes(name))
  if (unknown.length > 0)
    throw new TypeError(`BOM worksheet contains unknown columns: ${unknown.join(', ')}`)
  if (new Set(header.filter(Boolean)).size !== header.filter(Boolean).length) {
    throw new TypeError('BOM worksheet contains duplicate column names')
  }
  const ids = new Set<string>()
  const rows: BomRow[] = []
  for (const [rowIndex, values] of matrix.entries()) {
    if (values.every((cell) => cell === '')) continue
    const record = Object.fromEntries(
      header.map((name, index) => [name, values[index] ?? '']),
    ) as Record<string, string>
    const id = record.id
    if (!id) throw new TypeError(`BOM row ${rowIndex + 2}: id is required`)
    if (ids.has(id)) throw new TypeError(`BOM row ${rowIndex + 2}: duplicate id ${id}`)
    ids.add(id)
    for (const key of ['name', 'symbolId', 'tags'] as const) {
      if (!record[BOM_XLSX_COLUMNS.find((column) => column.key === key)!.header]) {
        throw new TypeError(`BOM row ${rowIndex + 2}: ${key} is required`)
      }
    }
    const index = Number(record['序号'])
    const quantity = Number(record['数量'])
    if (!Number.isInteger(index) || index < 1)
      throw new TypeError(`BOM row ${rowIndex + 2}: 序号 must be a positive integer`)
    if (!Number.isInteger(quantity) || quantity < 1)
      throw new TypeError(`BOM row ${rowIndex + 2}: 数量 must be a positive integer`)
    const tags = record['位号列表'].split(/\s*\/\s*/).filter(Boolean)
    if (tags.length !== quantity)
      throw new TypeError(`BOM row ${rowIndex + 2}: 数量 does not match the number of tags`)
    if (new Set(tags).size !== tags.length)
      throw new TypeError(`BOM row ${rowIndex + 2}: duplicate tag in 位号列表`)
    rows.push({
      id,
      index,
      name: record['名称'],
      symbolId: record['符号类型'],
      spec: record['型号/规格'] ?? '',
      manufacturer: record['厂商'] ?? '',
      quantity,
      tags: record['位号列表'],
    })
  }
  return { sheetName, columns: header, rows }
}

/** Parse and validate a BOM .xlsx workbook. Supports stored and deflated ZIP entries. */
export function parseBomXlsx(bytes: Uint8Array, options: BomXlsxOptions = {}): BomWorkbook {
  const entries = readZip(bytes)
  const sheet = selectSheet(entries, options)
  const xml = entries.get(sheet.path)
  if (!xml) throw new TypeError(`Invalid XLSX: worksheet part is missing: ${sheet.path}`)
  return parseSheet(decoder.decode(xml), sharedStrings(entries), sheet.name)
}

function cellXml(reference: string, value: string | number): string {
  if (typeof value === 'number') return `<c r="${reference}"><v>${value}</v></c>`
  return `<c r="${reference}" t="inlineStr"><is><t xml:space="preserve">${xmlEscape(value)}</t></is></c>`
}

function columnName(index: number): string {
  let value = index + 1
  let result = ''
  while (value > 0) {
    value -= 1
    result = String.fromCharCode(65 + (value % 26)) + result
    value = Math.floor(value / 26)
  }
  return result
}

/** Low-level deterministic worksheet writer, useful for integration fixtures. */
export function encodeBomWorkbook(
  columns: readonly string[],
  rows: ReadonlyArray<Readonly<Record<string, string | number>>>,
  sheetName = BOM_XLSX_SHEET,
): Uint8Array {
  if (!/^[A-Za-z0-9_-]+$/.test(sheetName))
    throw new TypeError(`Invalid worksheet name: ${sheetName}`)
  const safeName = xmlEscape(sheetName)
  const sheetRows = rows.map((row, rowIndex) => {
    const cells = columns
      .map((column, columnIndex) =>
        cellXml(`${columnName(columnIndex)}${rowIndex + 2}`, row[column] ?? ''),
      )
      .join('')
    return `<row r="${rowIndex + 2}">${cells}</row>`
  })
  const headerCells = columns
    .map((column, index) => cellXml(`${columnName(index)}1`, column))
    .join('')
  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1">${headerCells}</row>${sheetRows.join('')}</sheetData></worksheet>`
  const parts: Array<[string, string]> = [
    [
      '[Content_Types].xml',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>',
    ],
    [
      '_rels/.rels',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    ],
    [
      'xl/workbook.xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${safeName}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    ],
    [
      'xl/_rels/workbook.xml.rels',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
    ],
    [
      'xl/styles.xml',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="1"><font><name val="Arial"/><sz val="11"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>',
    ],
    ['xl/worksheets/sheet1.xml', sheet],
  ]
  return createZip(parts.map(([name, content]) => ({ name, data: encoder.encode(content) })))
}

function bomRows(doc: ElecanvsDocument): BomRow[] {
  const groups = new Map<
    string,
    { row: Omit<BomRow, 'index' | 'quantity' | 'id'>; tags: string[] }
  >()
  for (const device of doc.devices) {
    if (
      ['dc_bus_pos', 'dc_bus_neg', 'bus_ln_vertical', 'ground_symbol', 'subsheet_view'].includes(
        device.symbolId,
      )
    )
      continue
    const key = `${device.symbolId}||${device.spec ?? ''}||${device.manufacturer ?? ''}`
    const group = groups.get(key)
    if (group) group.tags.push(device.tag)
    else
      groups.set(key, {
        row: {
          name: device.name,
          symbolId: device.symbolId,
          spec: device.spec ?? '',
          manufacturer: device.manufacturer ?? '',
          tags: '',
        },
        tags: [device.tag],
      })
  }
  const rows: BomRow[] = [...groups.values()].map((group) => ({
    ...group.row,
    id: '',
    index: 0,
    quantity: group.tags.length,
    tags: group.tags.join(' / '),
  }))
  // Identity is assigned after grouping so ids remain stable when specs change.
  const sourceIds = [...groups.keys()].map(
    (key) =>
      doc.devices.find(
        (device) =>
          `${device.symbolId}||${device.spec ?? ''}||${device.manufacturer ?? ''}` === key,
      )!.id,
  )
  rows.forEach((row, index) => {
    row.id = `d:${sourceIds[index]}`
  })
  for (const harness of doc.harnesses) {
    const details = [
      harness.cores?.length ? `${harness.cores.length} 芯` : '',
      harness.shield ? `屏蔽:${harness.shield.type}` : '',
      harness.twistedPairs?.length ? `${harness.twistedPairs.length} 对双绞` : '',
      harness.lengthMm !== undefined ? `${harness.lengthMm} mm` : '',
    ].filter(Boolean)
    rows.push({
      id: `h:${harness.id}`,
      index: 0,
      name: '电缆/线束',
      symbolId: 'cable',
      spec: [harness.cableType ?? '', ...details].filter(Boolean).join('; '),
      manufacturer: '',
      quantity: 1,
      tags: harness.tag,
    })
  }
  return rows.map((row, index) => ({ ...row, index: index + 1 }))
}

/** Export the grouped BOM as a deterministic .xlsx workbook with stable row ids. */
export function exportBomXlsx(
  doc: ElecanvsDocument,
  options: { sheetName?: string } = {},
): Uint8Array {
  return encodeBomWorkbook(
    BOM_XLSX_COLUMNS.map((column) => column.header),
    bomRows(doc).map((row) =>
      Object.fromEntries(BOM_XLSX_COLUMNS.map((column) => [column.header, row[column.key]])),
    ),
    options.sheetName,
  )
}

function applyRows(
  doc: ElecanvsDocument,
  rows: BomRow[],
  options: BomImportOptions,
): ElecanvsDocument {
  const next = structuredClone(doc)
  const expected = new Set(bomRows(next).map((row) => row.id))
  const seen = new Set<string>()
  const tags = new Map<string, string>()
  for (const row of rows) {
    if (seen.has(row.id)) throw new TypeError(`BOM import: duplicate id ${row.id}`)
    seen.add(row.id)
    if (!expected.has(row.id)) throw new TypeError(`BOM import: unknown id ${row.id}`)
    const rowTags = row.tags.split(/\s*\/\s*/).filter(Boolean)
    for (const tag of rowTags) {
      if (tags.has(tag)) throw new TypeError(`BOM import: duplicate tag ${tag}`)
      tags.set(tag, row.id)
    }
    if (row.id.startsWith('d:')) {
      const anchor = next.devices.find((device) => `d:${device.id}` === row.id)
      if (!anchor) throw new TypeError(`BOM import: unknown id ${row.id}`)
      const group = anchor
        ? next.devices.filter(
            (device) =>
              device.symbolId === anchor.symbolId &&
              (device.spec ?? '') === (anchor.spec ?? '') &&
              (device.manufacturer ?? '') === (anchor.manufacturer ?? ''),
          )
        : []
      if (group.length !== row.quantity)
        throw new TypeError(
          `BOM row ${row.index}: changing grouped device quantity is not supported`,
        )
      if (group.some((device) => device.symbolId !== row.symbolId))
        throw new TypeError(`BOM row ${row.index}: symbol type cannot be changed`)
      group.forEach((device, index) => {
        device.tag = rowTags[index]
        device.name = row.name
        device.spec = row.spec
        if (row.manufacturer) device.manufacturer = row.manufacturer
        else delete device.manufacturer
      })
    } else {
      const harness = next.harnesses.find((candidate) => `h:${candidate.id}` === row.id)
      if (!harness) throw new TypeError(`BOM import: unknown id ${row.id}`)
      if (row.symbolId !== 'cable' || row.quantity !== 1)
        throw new TypeError(`BOM row ${row.index}: invalid cable row`)
      // Cable spec is a presentation of structured metadata; never overwrite it lossily.
      const exportedSpec = bomRows(next).find((candidate) => candidate.id === row.id)!.spec
      if (row.spec !== exportedSpec)
        throw new TypeError(
          `BOM row ${row.index}: structured cable specification cannot be edited in the BOM`,
        )
      harness.tag = rowTags[0]
    }
  }
  if (!options.allowMissingRows) {
    const missing = [...expected].filter((id) => !seen.has(id))
    if (missing.length > 0)
      throw new TypeError(`BOM import: missing rows for ids: ${missing.join(', ')}`)
  }
  return next
}

/** Apply edited BOM rows back onto a document, returning a new validated document. */
export function applyBomWorkbook(
  doc: ElecanvsDocument,
  workbook: BomWorkbook,
  options: BomImportOptions = {},
): ElecanvsDocument {
  const result = applyRows(doc, workbook.rows, options)
  const validation = validateDocumentIntegrity(result)
  if (!validation.valid) {
    const first = validation.issues[0]
    throw new TypeError(
      `BOM import produced invalid IR at ${first?.path || '<root>'}: ${first?.message ?? 'validation failed'}`,
    )
  }
  return result
}

/** Parse a modified .xlsx BOM and apply it to an existing document atomically. */
export function importBomXlsx(
  doc: ElecanvsDocument,
  bytes: Uint8Array,
  options: BomImportOptions = {},
): ElecanvsDocument {
  return applyBomWorkbook(doc, parseBomXlsx(bytes, options), options)
}
