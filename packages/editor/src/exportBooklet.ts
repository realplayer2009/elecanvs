import { Export, Graph } from '@antv/x6'
import { filterDocumentBySheet } from '@elecanvs/ir'
import type { ElecanvsDocument } from '@elecanvs/ir'
import type { SymbolDefinition } from '@elecanvs/symbols'
import type { RouteMode } from './constants.js'
import type { Lang } from './i18n.js'
import { localize } from './i18n.js'
import { describeExportFailure } from './staleBuild.js'
import { exportBookletPdf } from './exportBookletPdf.js'
import { generateGraphSvg } from './exportImage.js'
import { renderDocumentToGraph } from './x6Adapter.js'

export interface ExportBookletToPdfOptions {
  doc: ElecanvsDocument
  /** File name stem written into the PDF metadata. */
  title: string
  routeMode: RouteMode
  lang: Lang
  resolveSymbol: (id: string) => SymbolDefinition | undefined
  setStatusMsg: (message: string) => void
}

/**
 * Render every sheet of the document into one vector PDF booklet. Each sheet
 * is laid out into an off-screen X6 graph and serialised to SVG, so the
 * caller only supplies the document, the route mode and a symbol resolver.
 */
export async function exportBookletToPdf({
  doc,
  title,
  routeMode,
  lang,
  resolveSymbol,
  setStatusMsg,
}: ExportBookletToPdfOptions): Promise<void> {
  setStatusMsg(lang === 'en' ? 'Generating PDF booklet...' : '正在生成整本矢量 PDF...')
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
    const result = await exportBookletPdf(
      doc,
      async (sheetId) => {
        const single = filterDocumentBySheet(doc, sheetId, {
          includeCrossSheetBoundary: false,
        })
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
      title,
    )
    setStatusMsg(result.message)
  } catch (err) {
    setStatusMsg(
      localize('导出 PDF 失败：{msg}', {
        msg: describeExportFailure(err),
      }),
    )
  } finally {
    tempGraph?.dispose()
    host.remove()
  }
}
