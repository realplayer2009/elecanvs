import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ElecanvsDocument } from '@elecanvs/ir'
import { buildSheetGraphicsPlan, downloadSheetGraphicsPlan } from './exportSheetGraphics.js'
import type { SheetGraphicsPlan } from './exportSheetGraphics.js'

vi.mock('@antv/x6', () => ({
  Graph: { registerPortLabelLayout: () => {} },
  routerRegistry: { get: () => null, register: () => {} },
  Model: { fromJSON: ({ cells }: { cells: unknown[] }) => [...cells] },
  Export: class {},
}))

vi.mock('./exportImage.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./exportImage.js')>()
  return {
    ...actual,
    buildVectorPdfFromSvg: vi.fn(async (_generated: unknown, base: string) => ({
      blob: new Blob([`%PDF-1.4 ${base}`], { type: 'application/pdf' }),
      pageWidth: 842,
      pageHeight: 595,
    })),
  }
})

function makeDoc(): ElecanvsDocument {
  return {
    schemaVersion: '0.1.0',
    id: 'doc-sheet-graphics',
    title: '逐页导出测试',
    domain: 'hybrid',
    standard: 'IEC 60617',
    metadata: {},
    sheets: [
      { id: 'S1', name: '主图' },
      { id: 'S2', name: '控制回路' },
      { id: 'S3', name: '端子' },
    ],
    devices: [],
    wires: [],
    nets: [],
    harnesses: [],
  }
}

function sheetSvg(sheetId: string): { svg: string; width: number; height: number } {
  return { svg: `<svg data-sheet="${sheetId}"></svg>`, width: 100, height: 80 }
}

describe('buildSheetGraphicsPlan', () => {
  it('builds one single-page SVG per sheet for the whole document and zips multiple files', async () => {
    const plan = await buildSheetGraphicsPlan({
      doc: makeDoc(),
      sheetId: 'all',
      format: 'svg',
      title: '逐页图纸',
      renderSheetSvg: async (id) => sheetSvg(id),
    })
    expect(plan.files.map((file) => file.name)).toEqual([
      '逐页图纸-S1.svg',
      '逐页图纸-S2.svg',
      '逐页图纸-S3.svg',
    ])
    expect(new TextDecoder().decode(plan.files[1].data)).toContain('data-sheet="S2"')
    expect(plan.archive).toBe(true)
    expect(plan.archiveName).toBe('逐页图纸-svg.zip')
    expect(plan.skipped).toEqual([])
  })

  it('exports only the selected sheet and downloads it as a single file', async () => {
    const plan = await buildSheetGraphicsPlan({
      doc: makeDoc(),
      sheetId: 'S2',
      format: 'svg',
      title: '逐页图纸',
      renderSheetSvg: async (id) => sheetSvg(id),
    })
    expect(plan.files.map((file) => file.name)).toEqual(['逐页图纸-S2.svg'])
    expect(plan.archive).toBe(false)
    expect(plan.skipped).toEqual([])
  })

  it('skips sheets without drawable content', async () => {
    const plan = await buildSheetGraphicsPlan({
      doc: makeDoc(),
      sheetId: 'all',
      format: 'svg',
      title: '逐页图纸',
      renderSheetSvg: async (id) => (id === 'S2' ? null : sheetSvg(id)),
    })
    expect(plan.files.map((file) => file.name)).toEqual(['逐页图纸-S1.svg', '逐页图纸-S3.svg'])
    expect(plan.skipped).toEqual(['S2'])
    expect(plan.archive).toBe(true)
  })

  it('builds one single-page PDF per sheet', async () => {
    const plan = await buildSheetGraphicsPlan({
      doc: makeDoc(),
      sheetId: 'all',
      format: 'pdf',
      title: '逐页图纸',
      renderSheetSvg: async (id) => sheetSvg(id),
    })
    expect(plan.files.map((file) => file.name)).toEqual([
      '逐页图纸-S1.pdf',
      '逐页图纸-S2.pdf',
      '逐页图纸-S3.pdf',
    ])
    const text = new TextDecoder().decode(plan.files[0].data)
    expect(text.startsWith('%PDF-1.4 逐页图纸-S1')).toBe(true)
    expect(plan.archive).toBe(true)
    expect(plan.archiveName).toBe('逐页图纸-pdf.zip')
  })

  it('returns an empty plan when no sheet has drawable content', async () => {
    const plan = await buildSheetGraphicsPlan({
      doc: makeDoc(),
      sheetId: 'all',
      format: 'svg',
      title: '逐页图纸',
      renderSheetSvg: async () => null,
    })
    expect(plan.files).toEqual([])
    expect(plan.skipped).toEqual(['S1', 'S2', 'S3'])
    expect(plan.archive).toBe(false)
    expect(downloadSheetGraphicsPlan(plan)).toBeNull()
  })
})

describe('downloadSheetGraphicsPlan', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  function stubDownloadEnv(): { blobs: Blob[]; downloads: string[] } {
    const blobs: Blob[] = []
    const downloads: string[] = []
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: (blob: Blob) => {
        blobs.push(blob)
        return 'blob:test'
      },
      revokeObjectURL: () => {},
    })
    const anchor = {
      href: '',
      download: '',
      click() {
        downloads.push(this.download)
      },
      remove() {},
    }
    vi.stubGlobal('document', {
      createElement: () => anchor,
      body: { appendChild() {} },
    })
    vi.stubGlobal('window', { setTimeout: (fn: () => void) => setTimeout(fn, 0) })
    return { blobs, downloads }
  }

  it('downloads a single file without zipping', async () => {
    const { blobs, downloads } = stubDownloadEnv()
    const plan: SheetGraphicsPlan = {
      files: [{ name: '逐页图纸-S1.svg', data: new TextEncoder().encode('<svg/>') }],
      skipped: [],
      archive: false,
      archiveName: '逐页图纸-svg.zip',
    }
    const saved = downloadSheetGraphicsPlan(plan)
    expect(saved?.name).toBe('逐页图纸-S1.svg')
    expect(saved?.sizeBytes).toBe(6)
    expect(downloads).toEqual(['逐页图纸-S1.svg'])
    expect(blobs[0].type).toContain('image/svg+xml')
  })

  it('packages several files into one zip archive', async () => {
    const { blobs, downloads } = stubDownloadEnv()
    const plan: SheetGraphicsPlan = {
      files: [
        { name: '逐页图纸-S1.svg', data: new TextEncoder().encode('<svg id="1"/>') },
        { name: '逐页图纸-S2.svg', data: new TextEncoder().encode('<svg id="2"/>') },
      ],
      skipped: [],
      archive: true,
      archiveName: '逐页图纸-svg.zip',
    }
    const saved = downloadSheetGraphicsPlan(plan)
    expect(saved?.name).toBe('逐页图纸-svg.zip')
    expect(saved?.sizeBytes).toBeGreaterThan(0)
    expect(downloads).toEqual(['逐页图纸-svg.zip'])
    expect(blobs[0].type).toBe('application/zip')
    const bytes = new Uint8Array(await blobs[0].arrayBuffer())
    expect(bytes[0]).toBe(0x50)
    expect(bytes[1]).toBe(0x4b)
    const raw = new TextDecoder('utf-8', { fatal: false }).decode(bytes)
    expect(raw).toContain('逐页图纸-S1.svg')
    expect(raw).toContain('逐页图纸-S2.svg')
  })
})
