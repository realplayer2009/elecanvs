import { describe, expect, it } from 'vitest'
import { SAMPLE_CABINET_WIRING } from '../src/cabinetSample.js'
import {
  BOM_XLSX_COLUMNS,
  applyBomWorkbook,
  encodeBomWorkbook,
  exportBomXlsx,
  importBomXlsx,
  parseBomXlsx,
} from '../src/bomXlsx.js'
import { canonicalJson } from '../src/project.js'
import type { ElecanvsDocument } from '../src/types.js'

const HEADERS = BOM_XLSX_COLUMNS.map((column) => column.header)

function records(rows: ReturnType<typeof parseBomXlsx>['rows']) {
  return rows.map((row) =>
    Object.fromEntries(BOM_XLSX_COLUMNS.map((column) => [column.header, row[column.key]])),
  )
}

function sample(): ElecanvsDocument {
  return structuredClone(SAMPLE_CABINET_WIRING)
}

function editedBytes(doc: ElecanvsDocument): Uint8Array {
  const workbook = parseBomXlsx(exportBomXlsx(doc))
  return encodeBomWorkbook(
    HEADERS,
    records(workbook.rows).map((row, index) =>
      index === 0 ? { ...row, 名称: '改型开关', '型号/规格': 'NEW-42', 厂商: '厂商&A' } : row,
    ),
  )
}

describe('BOM XLSX export/import', () => {
  it('round-trips every exported group with stable ids and preserves the source document', () => {
    const doc = sample()
    const before = canonicalJson(doc)
    const bytes = exportBomXlsx(doc)
    const workbook = parseBomXlsx(bytes)
    expect(workbook.sheetName).toBe('BOM')
    expect(workbook.columns).toEqual(HEADERS)
    expect(workbook.rows.length).toBeGreaterThan(1)
    expect(workbook.rows.every((row) => /^[dh]:/.test(row.id))).toBe(true)
    expect(canonicalJson(importBomXlsx(doc, bytes))).toBe(before)
    expect(canonicalJson(doc)).toBe(before)
  })

  it('is deterministic and opens with a valid ZIP/XLSX content type', () => {
    const first = exportBomXlsx(sample())
    expect(exportBomXlsx(sample())).toEqual(first)
    expect(new TextDecoder().decode(first.subarray(0, 4))).toBe('PK\u0003\u0004')
    const result = importBomXlsx(sample(), first)
    expect(result.id).toBe(sample().id)
  })

  it('applies edited names, specs, manufacturers and tags through XLSX', () => {
    const doc = sample()
    const before = parseBomXlsx(exportBomXlsx(doc)).rows[0]
    const next = importBomXlsx(doc, editedBytes(doc))
    const after = parseBomXlsx(exportBomXlsx(next)).rows.find((row) => row.id === before.id)!
    expect(after).toMatchObject({
      id: before.id,
      name: '改型开关',
      spec: 'NEW-42',
      manufacturer: '厂商&A',
    })
    const id = before.id.slice(2)
    expect(next.devices.find((device) => device.id === id)).toMatchObject({
      name: '改型开关',
      spec: 'NEW-42',
      manufacturer: '厂商&A',
    })
  })

  it('supports a custom worksheet name and reports a missing worksheet clearly', () => {
    const bytes = exportBomXlsx(sample(), { sheetName: 'Material_List' })
    expect(parseBomXlsx(bytes, { sheetName: 'Material_List' }).rows.length).toBeGreaterThan(0)
    expect(() => parseBomXlsx(bytes, { sheetName: 'Missing' })).toThrow(
      'worksheet not found: Missing',
    )
    expect(() => parseBomXlsx(bytes, { sheetIndex: 1 })).toThrow('index out of range')
  })

  it('rejects missing required columns and unknown columns', () => {
    const workbook = parseBomXlsx(exportBomXlsx(sample()))
    expect(() => encodeBomWorkbook(HEADERS.slice(1), records(workbook.rows))).not.toThrow()
    expect(() => parseBomXlsx(encodeBomWorkbook(HEADERS.slice(1), records(workbook.rows)))).toThrow(
      'missing required columns: id',
    )
    expect(() =>
      parseBomXlsx(encodeBomWorkbook([...HEADERS, '未定义字段'], records(workbook.rows))),
    ).toThrow('unknown columns: 未定义字段')
  })

  it('rejects duplicate ids, duplicate columns and missing required cell values', () => {
    const workbook = parseBomXlsx(exportBomXlsx(sample()))
    const duplicate = workbook.rows.map((row, index) =>
      index === 1 ? { ...row, id: workbook.rows[0].id } : row,
    )
    expect(() => parseBomXlsx(encodeBomWorkbook(HEADERS, records(duplicate)))).toThrow(
      'duplicate id',
    )
    expect(() =>
      parseBomXlsx(encodeBomWorkbook([...HEADERS, 'id'], records(workbook.rows))),
    ).toThrow('duplicate column names')
    expect(() =>
      parseBomXlsx(encodeBomWorkbook(HEADERS, [{ ...records(workbook.rows)[0], id: '' }])),
    ).toThrow('id is required')
    expect(() =>
      parseBomXlsx(encodeBomWorkbook(HEADERS, [{ ...records(workbook.rows)[0], 位号列表: '' }])),
    ).toThrow('tags is required')
  })

  it('rejects invalid sequence/quantity and mismatched or duplicate tags', () => {
    const workbook = parseBomXlsx(exportBomXlsx(sample()))
    const row = workbook.rows[0]
    for (const [patch, message] of [
      [{ 序号: 0 }, '序号 must be a positive integer'],
      [{ 数量: 1.5 }, '数量 must be a positive integer'],
      [{ 数量: 99 }, '数量 does not match'],
      [{ 数量: 2, 位号列表: `${row.tags} / ${row.tags}` }, 'duplicate tag'],
    ] as const) {
      expect(() =>
        parseBomXlsx(encodeBomWorkbook(HEADERS, [{ ...records([row])[0], ...patch }])),
      ).toThrow(message)
    }
  })

  it('rejects unknown ids, omitted rows, grouped quantity edits and duplicate tags atomically', () => {
    const doc = sample()
    const workbook = parseBomXlsx(exportBomXlsx(doc))
    expect(() =>
      applyBomWorkbook(doc, {
        ...workbook,
        rows: [{ ...workbook.rows[0], id: 'd:unknown' }, ...workbook.rows.slice(1)],
      }),
    ).toThrow('unknown id d:unknown')
    expect(() => applyBomWorkbook(doc, { ...workbook, rows: workbook.rows.slice(1) })).toThrow(
      'missing rows for ids',
    )
    expect(
      applyBomWorkbook(
        doc,
        { ...workbook, rows: workbook.rows.slice(1) },
        { allowMissingRows: true },
      ).id,
    ).toBe(doc.id)
    expect(() =>
      applyBomWorkbook(doc, {
        ...workbook,
        rows: [{ ...workbook.rows[0], quantity: 99 }, ...workbook.rows.slice(1)],
      }),
    ).toThrow('changing grouped device quantity is not supported')
    expect(() =>
      applyBomWorkbook(doc, {
        ...workbook,
        rows: workbook.rows.map((row, index) =>
          index === 0 ? row : { ...row, tags: workbook.rows[0].tags },
        ),
      }),
    ).toThrow('duplicate tag')
  })

  it('rejects malformed ZIP input with a clear error', () => {
    expect(() => parseBomXlsx(new Uint8Array([1, 2, 3]))).toThrow('Invalid ZIP')
  })
})
