import { describe, expect, it } from 'vitest'
import type { ElecanvsDocument } from '@elecanvs/ir'
import { buildWorkbookXlsx } from './exportWorkbook.js'
import golden from '../../terminal-plugin/test/fixtures/terminal-schedule-golden.json'

const doc = golden as unknown as ElecanvsDocument

describe('editor terminal schedule workbook', () => {
  it('uses the canonical schedule for strip count and unit rows', async () => {
    const workbook = await buildWorkbookXlsx(doc)
    const info = workbook.getWorksheet('文档信息')!
    let stripCount: unknown
    info.eachRow((row) => {
      if (row.getCell(1).value === '端子排数') stripCount = row.getCell(2).value
    })
    expect(stripCount).toBe(2)

    const terminals = workbook.getWorksheet('端子排')!
    expect(terminals.rowCount).toBe(8)
    expect(terminals.getRow(1).getCell(1).value).toBe('端子排')
    expect(terminals.getRow(2).getCell(1).value).toBe('X1')
    expect(terminals.getRow(2).getCell(3).value).toBe('1')
    expect(terminals.getRow(2).getCell(8).value).toContain('PLC1.Q0')
    expect(terminals.getRow(2).getCell(9).value).toContain('FIELD1.1')
    expect(terminals.getRow(3).getCell(3).value).toBe('2')
    expect(terminals.getRow(3).getCell(5).value).toBe('备用')
    expect(terminals.getRow(4).getCell(7).value).toContain('3-4')
    expect(terminals.getRow(8).getCell(1).value).toBe('X2')
    expect(terminals.getRow(8).getCell(4).value).toBe('接地')
  })

  it('localizes terminal worksheet labels when English is requested', async () => {
    const workbook = await buildWorkbookXlsx(doc, 'en')
    const terminals = workbook.getWorksheet('端子排')!
    expect(terminals.getRow(1).getCell(1).value).toBe('Terminal strip')
    expect(terminals.getRow(1).getCell(8).value).toBe('Internal wiring')
    expect(terminals.getRow(3).getCell(5).value).toBe('Spare')
  })
})
