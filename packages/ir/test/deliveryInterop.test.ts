import { describe, expect, it } from 'vitest'
import {
  buildDeliveryPackage,
  exportBomXlsx,
  importBomXlsx,
  parseBomXlsx,
  renderSchematicSvg,
  sha256Hex,
} from '../src/index.js'
import { SAMPLE_CABINET_WIRING } from '../src/cabinetSample.js'

const DATE = '2026-03-04'

describe('delivery interoperability options', () => {
  it('adds XLSX only on request and records original bytes in the manifest', () => {
    const doc = structuredClone(SAMPLE_CABINET_WIRING)
    const legacy = buildDeliveryPackage(doc, { date: DATE })
    expect(legacy.files.some((file) => file.path === 'bom.xlsx')).toBe(false)
    const result = buildDeliveryPackage(doc, { date: DATE, bomXlsx: true })
    const file = result.files.find((candidate) => candidate.path === 'bom.xlsx')!
    const entry = result.manifest.files.find((candidate) => candidate.path === 'bom.xlsx')!
    expect(file.bytes).toBeInstanceOf(Uint8Array)
    expect(file.content).toBe('')
    expect(entry.size).toBe(file.bytes!.byteLength)
    expect(entry.mediaType).toBe(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    )
    expect(entry.sha256).toBe(sha256Hex(file.bytes!))
    expect(file.sha256).toBe(entry.sha256)
    expect(parseBomXlsx(file.bytes!).rows.length).toBeGreaterThan(0)
    expect(importBomXlsx(doc, file.bytes!).id).toBe(doc.id)
  })

  it('keeps the per-sheet SVG API and delivery files consistent', () => {
    const doc = structuredClone(SAMPLE_CABINET_WIRING)
    expect(renderSchematicSvg(doc, { date: DATE })).toContain('<svg')
    const result = buildDeliveryPackage(doc, { date: DATE })
    const sheetFiles = result.files.filter((file) => file.path.startsWith('sheets/sheet-'))
    expect(sheetFiles).toHaveLength(result.manifest.statistics.sheets)
    expect(result.files.find((file) => file.path === 'schematic.svg')!.content).toBe(
      sheetFiles[0].content,
    )
  })

  it('uses the template in aggregate and per-strip cards without changing default filenames', () => {
    const doc = structuredClone(SAMPLE_CABINET_WIRING)
    const result = buildDeliveryPackage(doc, {
      date: DATE,
      terminalCardTemplate: {
        title: '接线卡 {date}',
        columns: [
          { key: 'tag', label: '位号' },
          { key: 'nets', label: '网络' },
        ],
      },
    })
    expect(result.files.some((file) => file.path === 'terminals/X1.svg')).toBe(true)
    expect(result.files.find((file) => file.path === 'terminal-cards.md')!.content).toContain(
      '# 接线卡 2026-03-04',
    )
    expect(result.files.find((file) => file.path === 'terminals/X1.svg')!.content).toContain(
      '接线卡 2026-03-04',
    )
    expect(result.files.find((file) => file.path === 'terminal-cards.csv')!.content).toContain(
      '位号,网络',
    )
  })

  it('rejects an invalid template before producing a package', () => {
    expect(() =>
      buildDeliveryPackage(structuredClone(SAMPLE_CABINET_WIRING), {
        date: DATE,
        terminalCardTemplate: { columns: [{ key: 'unknown' as never, label: 'Bad' }] },
      }),
    ).toThrow('Unknown terminal card column')
  })

  it('exports and re-imports through the public entry point', () => {
    const doc = structuredClone(SAMPLE_CABINET_WIRING)
    const bytes = exportBomXlsx(doc)
    expect(bytes).toEqual(exportBomXlsx(doc))
    expect(importBomXlsx(doc, bytes)).toEqual(doc)
  })
})
