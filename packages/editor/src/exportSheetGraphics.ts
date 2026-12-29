import { Export, Graph } from '@antv/x6'
import { createZip, filterDocumentBySheet, getDocumentSheets } from '@elecanvs/ir'
import type { ElecanvsDocument } from '@elecanvs/ir'
import type { SymbolDefinition } from '@elecanvs/symbols'
import type { RouteMode } from './constants.js'
import type { Lang } from './i18n.js'
import { localize } from './i18n.js'
import { describeExportFailure } from './staleBuild.js'
import {
  buildVectorPdfFromSvg,
  downloadBlob,
  formatSize,
  generateGraphSvg,
  sanitizeFileName,
} from './exportImage.js'
import type { GeneratedGraphSvg } from './exportImage.js'
import { renderDocumentToGraph } from './x6Adapter.js'

export type SheetGraphicsFormat = 'svg' | 'pdf'

export interface SheetGraphicsFile {
  name: string
  data: Uint8Array
}

export interface SheetGraphicsPlanOptions {
  doc: ElecanvsDocument
  /** Sheet id to export, or `'all'` for every sheet in the document. */
  sheetId: string
  format: SheetGraphicsFormat
  title: string
  /** Render one sheet to its standalone SVG; return null when the sheet has no drawable content. */
  renderSheetSvg: (sheetId: string) => Promise<GeneratedGraphSvg | null>
}

export interface SheetGraphicsPlan {
  files: SheetGraphicsFile[]
  /** Sheets that had no drawable content and were left out of the export. */
  skipped: string[]
  /** True when several sheets are packaged as one zip archive. */
  archive: boolean
  archiveName: string
}

export interface ExportSheetGraphicsOptions {
  doc: ElecanvsDocument
  sheetId: string
  format: SheetGraphicsFormat
  title: string
  routeMode: RouteMode
  lang: Lang
  resolveSymbol: (id: string) => SymbolDefinition | undefined
  setStatusMsg: (message: string) => void
}

const textEncoder = new TextEncoder()

function sheetFileBase(title: string, sheetId: string, multiple: boolean): string {
  const base = sanitizeFileName(title || 'elecanvs-diagram')
  return multiple ? sanitizeFileName(`${base}-${sheetId}`) : base
}

/**
 * Build one single-page SVG or PDF per selected sheet. Every sheet is rendered on
 * its own so a multi-sheet drawing never collapses into a booklet; when more than
 * one file is produced they are packed into a zip archive.
 */
export async function buildSheetGraphicsPlan(
  options: SheetGraphicsPlanOptions,
): Promise<SheetGraphicsPlan> {
  const { doc, sheetId, format, title, renderSheetSvg } = options
  const sheets = getDocumentSheets(doc)
  const targets = sheetId === 'all' ? sheets : sheets.filter((sheet) => sheet.id === sheetId)
  const multiple = sheets.length > 1
  const files: SheetGraphicsFile[] = []
  const skipped: string[] = []
  for (const sheet of targets) {
    const generated = await renderSheetSvg(sheet.id)
    if (!generated) {
      skipped.push(sheet.id)
      continue
    }
    const base = sheetFileBase(title, sheet.id, multiple)
    if (format === 'svg') {
      files.push({ name: `${base}.svg`, data: textEncoder.encode(generated.svg) })
    } else {
      const { blob } = await buildVectorPdfFromSvg(generated, base)
      files.push({ name: `${base}.pdf`, data: new Uint8Array(await blob.arrayBuffer()) })
    }
  }
  return {
    files,
    skipped,
    archive: files.length > 1,
    archiveName: `${sanitizeFileName(title || 'elecanvs-diagram')}-${format}.zip`,
  }
}

/** Download the plan: a single file as-is, several files as one zip archive. */
export function downloadSheetGraphicsPlan(
  plan: SheetGraphicsPlan,
): { name: string; sizeBytes: number } | null {
  if (plan.files.length === 0) return null
  if (!plan.archive) {
    const file = plan.files[0]
    const type = file.name.endsWith('.svg') ? 'image/svg+xml;charset=utf-8' : 'application/pdf'
    const blob = new Blob([new Uint8Array(file.data)], { type })
    downloadBlob(blob, file.name)
    return { name: file.name, sizeBytes: blob.size }
  }
  const bytes = createZip(plan.files.map((file) => ({ name: file.name, data: file.data })))
  const blob = new Blob([new Uint8Array(bytes)], { type: 'application/zip' })
  downloadBlob(blob, plan.archiveName)
  return { name: plan.archiveName, sizeBytes: blob.size }
}

/**
 * Export the selected sheet (or every sheet) from the 导入导出 panel as standalone
 * single-page SVG / PDF files rendered on an off-screen graph.
 */
export async function exportSheetGraphics(options: ExportSheetGraphicsOptions): Promise<void> {
  const { doc, sheetId, format, title, routeMode, lang, resolveSymbol, setStatusMsg } = options
  const label = format === 'svg' ? 'SVG' : 'PDF'
  setStatusMsg(lang === 'en' ? `Generating per-sheet ${label}...` : `正在生成逐页 ${label}...`)
  const host = document.createElement('div')
  host.style.position = 'fixed'
  host.style.left = '-10000px'
  host.style.top = '-10000px'
  host.style.width = '1200px'
  host.style.height = '800px'
  host.style.opacity = '0'
  host.style.pointerEvents = 'none'
  document.body.appendChild(host)
  let tempGraph: Graph | null = null
  try {
    tempGraph = new Graph({
      container: host,
      width: 1200,
      height: 800,
      async: false,
      background: { color: '#ffffff' },
    })
    tempGraph.use(new Export())
    const plan = await buildSheetGraphicsPlan({
      doc,
      sheetId,
      format,
      title,
      renderSheetSvg: async (id) => {
        const single = filterDocumentBySheet(doc, id, { includeCrossSheetBoundary: false })
        if (
          single.devices.length === 0 &&
          !single.groups?.length &&
          !single.references?.length &&
          !single.powerBuses?.length
        ) {
          return null
        }
        renderDocumentToGraph(
          tempGraph!,
          {
            ...single,
            wires: single.wires.map((w) => ({
              ...w,
              routeMode: w.manualRoute && w.vertices?.length ? 'orth' : routeMode,
            })),
          },
          { resolveSymbol },
        )
        return generateGraphSvg(tempGraph!)
      },
    })
    const saved = downloadSheetGraphicsPlan(plan)
    if (!saved) {
      setStatusMsg(
        lang === 'en' ? 'No sheet with drawable content to export.' : '没有可导出的图纸内容。',
      )
      return
    }
    const skippedNote =
      plan.skipped.length > 0 ? localize('（跳过 {n} 张空图纸）', { n: plan.skipped.length }) : ''
    setStatusMsg(
      plan.archive
        ? localize('已导出 {n} 张图纸到 {name}（{size}）', {
            n: plan.files.length,
            name: saved.name,
            size: formatSize(saved.sizeBytes),
          }) + skippedNote
        : localize('已导出 {name}（{size}）', {
            name: saved.name,
            size: formatSize(saved.sizeBytes),
          }) + skippedNote,
    )
  } catch (err) {
    setStatusMsg(
      localize('导出逐页 {format} 失败：{msg}', {
        format: label,
        msg: describeExportFailure(err),
      }),
    )
  } finally {
    tempGraph?.dispose()
    host.remove()
  }
}
