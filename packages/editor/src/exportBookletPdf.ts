import { DEFAULT_ZONE_COLS, DEFAULT_ZONE_ROWS, flattenSheetTree, zoneRowLabel } from '@elecanvs/ir'
import type { ElecanvsDocument, SheetKind, SheetTreeNode } from '@elecanvs/ir'
import type { jsPDF as JsPdfInstance } from 'jspdf'
import {
  PDF_FONT_URLS,
  downloadBlob,
  formatSize,
  loadPdfFontBase64,
  normalizeEmbeddedSvgImages,
  normalizeSvgForPdf,
  sanitizeFileName,
  validateRasterImages,
  type GeneratedGraphSvg,
  type ImageExportResult,
} from './exportImage.js'
import { localize } from './i18n.js'
import { describeExportFailure } from './staleBuild.js'

const A4_LANDSCAPE_W = 841.89
const A4_LANDSCAPE_H = 595.28
const TOC_MARGIN_X = 40
const TOC_MARGIN_TOP = 36
const TOC_MARGIN_BOTTOM = 36
const SHEET_MARGIN_X = 28
const SHEET_MARGIN_TOP = 24
const SHEET_MARGIN_BOTTOM = 24
const SHEET_HEADER_HEIGHT = 28
const SHEET_FOOTER_HEIGHT = 20

const KIND_BADGE_STYLES: Record<
  SheetKind,
  {
    zh: string
    en: string
    bg: [number, number, number]
    fg: [number, number, number]
    border: [number, number, number]
  }
> = {
  overview: {
    zh: '总览',
    en: 'Overview',
    bg: [239, 246, 255],
    fg: [29, 78, 216],
    border: [191, 219, 254],
  },
  subdiagram: {
    zh: '子图',
    en: 'Sub',
    bg: [238, 242, 255],
    fg: [67, 56, 202],
    border: [199, 210, 254],
  },
  detail: {
    zh: '详图',
    en: 'Detail',
    bg: [236, 253, 245],
    fg: [4, 120, 87],
    border: [167, 243, 208],
  },
}

function formatExportDate(date = new Date()): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function truncateText(pdf: JsPdfInstance, text: string, maxWidth: number): string {
  if (maxWidth <= 0) return ''
  if (pdf.getTextWidth(text) <= maxWidth) return text
  const ellipsis = '…'
  const ellipsisWidth = pdf.getTextWidth(ellipsis)
  if (ellipsisWidth >= maxWidth) return ellipsis
  let end = text.length
  while (end > 0 && pdf.getTextWidth(text.slice(0, end)) + ellipsisWidth > maxWidth) {
    end -= 1
  }
  return `${text.slice(0, end)}${ellipsis}`
}

function registerNotoFonts(pdf: JsPdfInstance, regularBase64: string, boldBase64: string): void {
  pdf.addFileToVFS('NotoSansSC-Regular.ttf', regularBase64)
  pdf.addFileToVFS('NotoSansSC-Bold.ttf', boldBase64)
  pdf.addFont('NotoSansSC-Regular.ttf', 'NotoSansSC', 'normal')
  pdf.addFont('NotoSansSC-Regular.ttf', 'NotoSansSC', '500normal')
  pdf.addFont('NotoSansSC-Bold.ttf', 'NotoSansSC', 'bold')
  pdf.addFont('NotoSansSC-Bold.ttf', 'NotoSansSC', '600normal')
}

function getKindBadge(kind: SheetKind | undefined) {
  if (!kind) return undefined
  return KIND_BADGE_STYLES[kind]
}

function drawKindBadge(
  pdf: JsPdfInstance,
  kind: SheetKind,
  x: number,
  centerY: number,
  height = 14,
): number {
  const badge = KIND_BADGE_STYLES[kind]
  const label = localize(badge.zh) === badge.zh ? badge.zh : badge.en
  pdf.setFont('NotoSansSC', 'bold')
  pdf.setFontSize(7.5)
  const padX = 5
  const width = Math.max(30, pdf.getTextWidth(label) + padX * 2)
  pdf.setFillColor(badge.bg[0], badge.bg[1], badge.bg[2])
  pdf.setDrawColor(badge.border[0], badge.border[1], badge.border[2])
  pdf.setLineWidth(0.6)
  pdf.roundedRect(x, centerY - height / 2, width, height, 3, 3, 'FD')
  pdf.setTextColor(badge.fg[0], badge.fg[1], badge.fg[2])
  pdf.text(label, x + width / 2, centerY + 2.6, { align: 'center' })
  return width
}

function drawPageFooter(
  pdf: JsPdfInstance,
  docTitle: string,
  pageNumber: number,
  totalPages: number,
  marginX: number,
  marginBottom: number,
): void {
  const pageW = pdf.internal.pageSize.getWidth()
  const pageH = pdf.internal.pageSize.getHeight()
  const lineY = pageH - marginBottom - 14
  pdf.setDrawColor(226, 232, 240)
  pdf.setLineWidth(0.6)
  pdf.line(marginX, lineY, pageW - marginX, lineY)

  pdf.setFont('NotoSansSC', 'normal')
  pdf.setFontSize(8)
  pdf.setTextColor(100, 116, 139)
  const pageLabel = `${pageNumber} / ${totalPages}`
  const rightW = pdf.getTextWidth(pageLabel)
  const titleText = truncateText(pdf, docTitle, pageW - marginX * 2 - rightW - 20)
  pdf.text(titleText, marginX, lineY + 11)
  pdf.text(pageLabel, pageW - marginX, lineY + 11, { align: 'right' })
}

function drawTocTableHeader(
  pdf: JsPdfInstance,
  y: number,
  cols: {
    pageX: number
    folioX: number
    kindX: number
    nameX: number
    itemsRightX: number
    tableLeft: number
    tableWidth: number
  },
): number {
  const headerH = 24
  pdf.setFillColor(241, 245, 249)
  pdf.setDrawColor(203, 213, 225)
  pdf.setLineWidth(0.75)
  pdf.rect(cols.tableLeft, y, cols.tableWidth, headerH, 'FD')

  pdf.setFont('NotoSansSC', 'bold')
  pdf.setFontSize(9)
  pdf.setTextColor(51, 65, 85)
  const textY = y + 15
  pdf.text(localize('页码'), cols.pageX, textY, { align: 'right' })
  pdf.text(localize('图号'), cols.folioX, textY)
  pdf.text(localize('类型'), cols.kindX, textY)
  pdf.text(localize('图纸名称'), cols.nameX, textY)
  pdf.text(localize('图元数'), cols.itemsRightX, textY, { align: 'right' })
  return y + headerH
}

function renderTocPages(
  pdf: JsPdfInstance,
  doc: ElecanvsDocument,
  nodes: SheetTreeNode[],
  docTitle: string,
  tocPageCount: number,
  totalPages: number,
): void {
  const tableLeft = TOC_MARGIN_X
  const tableWidth = A4_LANDSCAPE_W - TOC_MARGIN_X * 2
  const tableBottomLimit = A4_LANDSCAPE_H - TOC_MARGIN_BOTTOM - 22
  const rowHeight = 25

  const cols = {
    tableLeft,
    tableWidth,
    pageX: tableLeft + 44,
    folioX: tableLeft + 62,
    kindX: tableLeft + 132,
    nameX: tableLeft + 196,
    itemsRightX: tableLeft + tableWidth - 14,
  }
  const nameMaxRight = cols.itemsRightX - 58

  const exportDate = formatExportDate()
  const revision = doc.metadata?.revision || '—'
  const standard = doc.standard || '—'
  const project = doc.metadata?.project?.trim()

  const drawFirstPageHeader = (): number => {
    // Accent bar
    pdf.setFillColor(29, 78, 216)
    pdf.rect(0, 0, A4_LANDSCAPE_W, 5, 'F')

    pdf.setFont('NotoSansSC', 'bold')
    pdf.setFontSize(19)
    pdf.setTextColor(15, 23, 42)
    pdf.text(truncateText(pdf, docTitle, tableWidth - 12), tableLeft, TOC_MARGIN_TOP + 20)

    pdf.setFont('NotoSansSC', 'normal')
    pdf.setFontSize(10)
    pdf.setTextColor(100, 116, 139)
    pdf.text(localize('图纸目录'), tableLeft, TOC_MARGIN_TOP + 38)

    // Metadata strip
    const metaY = TOC_MARGIN_TOP + 52
    const metaH = 44
    pdf.setFillColor(248, 250, 252)
    pdf.setDrawColor(226, 232, 240)
    pdf.setLineWidth(0.75)
    pdf.roundedRect(tableLeft, metaY, tableWidth, metaH, 4, 4, 'FD')

    const metaItems: Array<{ label: string; value: string }> = [
      { label: localize('标准'), value: standard },
      { label: localize('版本'), value: revision },
      { label: localize('导出日期'), value: exportDate },
      {
        label: localize('图纸页数'),
        value: localize('{sheets} 页（共 {pages} 页）', {
          sheets: nodes.length,
          pages: totalPages,
        }),
      },
    ]
    if (project) {
      metaItems.unshift({ label: localize('项目'), value: project })
    }
    const cellW = tableWidth / metaItems.length
    metaItems.forEach((item, idx) => {
      const cx = tableLeft + idx * cellW + 12
      if (idx > 0) {
        pdf.setDrawColor(226, 232, 240)
        pdf.line(tableLeft + idx * cellW, metaY + 8, tableLeft + idx * cellW, metaY + metaH - 8)
      }
      pdf.setFont('NotoSansSC', 'normal')
      pdf.setFontSize(7.5)
      pdf.setTextColor(100, 116, 139)
      pdf.text(item.label, cx, metaY + 16)
      pdf.setFont('NotoSansSC', 'bold')
      pdf.setFontSize(9.5)
      pdf.setTextColor(15, 23, 42)
      pdf.text(truncateText(pdf, item.value, cellW - 22), cx, metaY + 32)
    })

    return metaY + metaH + 22
  }

  const drawContinuationHeader = (): number => {
    pdf.setFillColor(29, 78, 216)
    pdf.rect(0, 0, A4_LANDSCAPE_W, 5, 'F')
    pdf.setFont('NotoSansSC', 'bold')
    pdf.setFontSize(13)
    pdf.setTextColor(15, 23, 42)
    pdf.text(
      `${truncateText(pdf, docTitle, tableWidth - 110)} — ${localize('图纸目录（续）')}`,
      tableLeft,
      TOC_MARGIN_TOP + 14,
    )
    return TOC_MARGIN_TOP + 30
  }

  let currentTocPage = 1
  let cursorY = drawTocTableHeader(pdf, drawFirstPageHeader(), cols)

  nodes.forEach((node, idx) => {
    if (cursorY + rowHeight > tableBottomLimit) {
      drawPageFooter(pdf, docTitle, currentTocPage, totalPages, TOC_MARGIN_X, TOC_MARGIN_BOTTOM)
      pdf.addPage('a4', 'landscape')
      currentTocPage += 1
      cursorY = drawTocTableHeader(pdf, drawContinuationHeader(), cols)
    }

    const rowY = cursorY
    const centerY = rowY + rowHeight / 2
    const targetPage = tocPageCount + idx + 1

    if (idx % 2 === 1) {
      pdf.setFillColor(248, 250, 252)
      pdf.rect(tableLeft, rowY, tableWidth, rowHeight, 'F')
    }
    pdf.setDrawColor(226, 232, 240)
    pdf.setLineWidth(0.5)
    pdf.line(tableLeft, rowY + rowHeight, tableLeft + tableWidth, rowY + rowHeight)

    // Page number
    pdf.setFont('NotoSansSC', 'normal')
    pdf.setFontSize(9)
    pdf.setTextColor(29, 78, 216)
    pdf.text(String(targetPage), cols.pageX, centerY + 3, { align: 'right' })

    // Folio number
    const folio = node.sheet.folioNumber?.trim() || node.sheet.id
    pdf.setFont('NotoSansSC', 'normal')
    pdf.setFontSize(9)
    pdf.setTextColor(51, 65, 85)
    pdf.text(truncateText(pdf, folio, cols.kindX - cols.folioX - 8), cols.folioX, centerY + 3)

    // Kind badge
    if (getKindBadge(node.sheet.sheetKind)) {
      drawKindBadge(pdf, node.sheet.sheetKind!, cols.kindX, centerY)
    } else {
      pdf.setFont('NotoSansSC', 'normal')
      pdf.setFontSize(8.5)
      pdf.setTextColor(148, 163, 184)
      pdf.text('—', cols.kindX + 4, centerY + 3)
    }

    // Indented sheet name
    const indentPx = Math.min(node.depth, 6) * 16
    const nameX = cols.nameX + indentPx
    if (node.depth > 0) {
      pdf.setDrawColor(148, 163, 184)
      pdf.setLineWidth(0.7)
      pdf.line(nameX - 10, centerY - 5, nameX - 10, centerY)
      pdf.line(nameX - 10, centerY, nameX - 3, centerY)
    }
    pdf.setFont('NotoSansSC', node.depth === 0 ? 'bold' : 'normal')
    pdf.setFontSize(9.5)
    pdf.setTextColor(15, 23, 42)
    pdf.text(truncateText(pdf, node.sheet.name, nameMaxRight - nameX), nameX, centerY + 3.2)

    // Item count
    pdf.setFont('NotoSansSC', 'normal')
    pdf.setFontSize(9)
    pdf.setTextColor(71, 85, 105)
    pdf.text(String(node.itemCount), cols.itemsRightX, centerY + 3, { align: 'right' })

    // Internal link to target sheet page
    pdf.link(tableLeft, rowY, tableWidth, rowHeight, { pageNumber: targetPage })

    cursorY += rowHeight
  })

  // Outer border for bottom line consistency
  drawPageFooter(pdf, docTitle, currentTocPage, totalPages, TOC_MARGIN_X, TOC_MARGIN_BOTTOM)
}

function estimateTocPageCount(nodeCount: number): number {
  const rowHeight = 25
  const headerH = 24
  const tableBottomLimit = A4_LANDSCAPE_H - TOC_MARGIN_BOTTOM - 22
  const firstPageStart = TOC_MARGIN_TOP + 52 + 44 + 22 + headerH
  const contPageStart = TOC_MARGIN_TOP + 30 + headerH
  const firstPageRows = Math.max(1, Math.floor((tableBottomLimit - firstPageStart) / rowHeight))
  if (nodeCount <= firstPageRows) return 1
  const contPageRows = Math.max(1, Math.floor((tableBottomLimit - contPageStart) / rowHeight))
  return 1 + Math.ceil((nodeCount - firstPageRows) / contPageRows)
}

function drawSheetHeader(
  pdf: JsPdfInstance,
  node: SheetTreeNode,
  pageNumber: number,
  totalPages: number,
): void {
  const pageW = pdf.internal.pageSize.getWidth()
  const headerBottomY = SHEET_MARGIN_TOP + SHEET_HEADER_HEIGHT - 6
  const centerY = SHEET_MARGIN_TOP + 10

  // Right-side elements: page number + folio + optional kind badge
  const pageStr = `${pageNumber}/${totalPages}`
  pdf.setFont('NotoSansSC', 'bold')
  pdf.setFontSize(9)
  pdf.setTextColor(15, 23, 42)
  const pageWText = pdf.getTextWidth(pageStr)
  pdf.text(pageStr, pageW - SHEET_MARGIN_X, centerY + 3, { align: 'right' })

  const folio = node.sheet.folioNumber?.trim() || node.sheet.id
  const folioLabel = `${localize('图号')} ${folio}`
  pdf.setFont('NotoSansSC', 'normal')
  pdf.setFontSize(8.5)
  pdf.setTextColor(71, 85, 105)
  const folioRightX = pageW - SHEET_MARGIN_X - pageWText - 12
  const folioW = pdf.getTextWidth(folioLabel)
  pdf.text(folioLabel, folioRightX, centerY + 3, { align: 'right' })

  let rightEdge = folioRightX - folioW - 10
  if (getKindBadge(node.sheet.sheetKind)) {
    const badge = KIND_BADGE_STYLES[node.sheet.sheetKind!]
    const label = localize(badge.zh) === badge.zh ? badge.zh : badge.en
    pdf.setFont('NotoSansSC', 'bold')
    pdf.setFontSize(7.5)
    const approxBadgeW = Math.max(30, pdf.getTextWidth(label) + 10)
    drawKindBadge(pdf, node.sheet.sheetKind!, rightEdge - approxBadgeW, centerY, 13)
    rightEdge -= approxBadgeW + 10
  }

  // Left-side breadcrumb path
  const breadcrumb = node.pathNames.join(' / ')
  pdf.setFont('NotoSansSC', 'bold')
  pdf.setFontSize(10.5)
  pdf.setTextColor(15, 23, 42)
  const maxBreadcrumbW = Math.max(60, rightEdge - SHEET_MARGIN_X)
  pdf.text(truncateText(pdf, breadcrumb, maxBreadcrumbW), SHEET_MARGIN_X, centerY + 3.4)

  // Header divider line
  pdf.setDrawColor(203, 213, 225)
  pdf.setLineWidth(0.75)
  pdf.line(SHEET_MARGIN_X, headerBottomY, pageW - SHEET_MARGIN_X, headerBottomY)
}

function drawSheetZoneFrame(
  pdf: JsPdfInstance,
  x: number,
  y: number,
  w: number,
  h: number,
  band = 11,
): void {
  const innerX = x + band
  const innerY = y + band
  const innerW = Math.max(10, w - band * 2)
  const innerH = Math.max(10, h - band * 2)
  pdf.setDrawColor(100, 116, 139)
  pdf.setLineWidth(0.6)
  pdf.rect(x, y, w, h)
  pdf.setLineWidth(0.35)
  pdf.rect(innerX, innerY, innerW, innerH)
  pdf.setFont('NotoSansSC', 'normal')
  pdf.setFontSize(6.5)
  pdf.setTextColor(71, 85, 105)
  for (let c = 0; c < DEFAULT_ZONE_COLS; c += 1) {
    const x0 = innerX + (innerW * c) / DEFAULT_ZONE_COLS
    const cx = innerX + (innerW * (c + 0.5)) / DEFAULT_ZONE_COLS
    if (c > 0) {
      pdf.line(x0, y, x0, innerY)
      pdf.line(x0, innerY + innerH, x0, y + h)
    }
    pdf.text(String(c + 1), cx, y + band * 0.72, { align: 'center' })
    pdf.text(String(c + 1), cx, innerY + innerH + band * 0.72, { align: 'center' })
  }
  for (let r = 0; r < DEFAULT_ZONE_ROWS; r += 1) {
    const y0 = innerY + (innerH * r) / DEFAULT_ZONE_ROWS
    const cy = innerY + (innerH * (r + 0.5)) / DEFAULT_ZONE_ROWS
    const label = zoneRowLabel(r)
    if (r > 0) {
      pdf.line(x, y0, innerX, y0)
      pdf.line(innerX + innerW, y0, x + w, y0)
    }
    pdf.text(label, x + band / 2, cy + 2, { align: 'center' })
    pdf.text(label, innerX + innerW + band / 2, cy + 2, { align: 'center' })
  }
}

/**
 * Export the entire multi-layer sheet hierarchy as a vector PDF booklet:
 * - Page 1 (or more if large): Directory / Table of Contents with indentation, folio, kind badge, and item counts
 * - Pages 2..N: One page per sheet in `flattenSheetTree(doc)` order with auto-orientation and breadcrumb header
 */
export async function exportBookletPdf(
  doc: ElecanvsDocument,
  renderSheetSvg: (sheetId: string) => Promise<GeneratedGraphSvg | null>,
  fileBaseName: string,
): Promise<ImageExportResult> {
  try {
    const nodes = flattenSheetTree(doc)
    if (nodes.length === 0) {
      return {
        ok: false,
        message: localize('当前文档没有可导出的图纸页。'),
      }
    }

    const [{ jsPDF }, { svg2pdf }] = await Promise.all([import('jspdf'), import('svg2pdf.js')])
    const [regularFontBase64, boldFontBase64] = await Promise.all([
      loadPdfFontBase64(PDF_FONT_URLS.regular),
      loadPdfFontBase64(PDF_FONT_URLS.bold),
    ])

    const docTitle = doc.title || fileBaseName || localize('电气接线图册')
    const tocPageCount = estimateTocPageCount(nodes.length)
    const totalPages = tocPageCount + nodes.length

    const pdf = new jsPDF({
      orientation: 'landscape',
      unit: 'pt',
      format: 'a4',
      compress: true,
    })
    registerNotoFonts(pdf, regularFontBase64, boldFontBase64)

    renderTocPages(pdf, doc, nodes, docTitle, tocPageCount, totalPages)

    for (let i = 0; i < nodes.length; i += 1) {
      const node = nodes[i]
      const pageNumber = tocPageCount + i + 1
      const generated = await renderSheetSvg(node.sheet.id)

      const hasContent = Boolean(
        generated &&
        Number.isFinite(generated.width) &&
        Number.isFinite(generated.height) &&
        generated.width > 0 &&
        generated.height > 0,
      )
      const orientation: 'landscape' | 'portrait' =
        hasContent && generated!.height > generated!.width ? 'portrait' : 'landscape'

      pdf.addPage('a4', orientation)
      drawSheetHeader(pdf, node, pageNumber, totalPages)

      const pageW = pdf.internal.pageSize.getWidth()
      const pageH = pdf.internal.pageSize.getHeight()
      const contentX = SHEET_MARGIN_X
      const contentY = SHEET_MARGIN_TOP + SHEET_HEADER_HEIGHT
      const contentW = pageW - SHEET_MARGIN_X * 2
      const contentH = pageH - contentY - SHEET_MARGIN_BOTTOM - SHEET_FOOTER_HEIGHT

      if (!hasContent || !generated) {
        pdf.setFillColor(248, 250, 252)
        pdf.setDrawColor(226, 232, 240)
        pdf.setLineWidth(0.75)
        pdf.roundedRect(contentX, contentY, contentW, contentH, 6, 6, 'FD')

        pdf.setFont('NotoSansSC', 'normal')
        pdf.setFontSize(12)
        pdf.setTextColor(148, 163, 184)
        pdf.text(
          localize('（本页暂无图元）'),
          contentX + contentW / 2,
          contentY + contentH / 2 + 4,
          { align: 'center' },
        )
      } else {
        const parsed = new DOMParser().parseFromString(generated.svg, 'image/svg+xml')
        const svg = parsed.documentElement
        if (svg.nodeName.toLowerCase() !== 'svg') {
          throw new Error(localize('无法解析图纸「{name}」的 SVG 内容', { name: node.sheet.name }))
        }
        svg.setAttribute('font-family', 'NotoSansSC')
        svg.querySelectorAll('text').forEach((text) => {
          text.setAttribute('font-family', 'NotoSansSC')
        })
        normalizeSvgForPdf(svg as unknown as SVGElement)
        normalizeEmbeddedSvgImages(svg as unknown as SVGSVGElement)
        await validateRasterImages(svg as unknown as SVGSVGElement)

        const zoneBand = 11
        drawSheetZoneFrame(pdf, contentX, contentY, contentW, contentH, zoneBand)
        const innerPad = zoneBand + 4
        const availW = Math.max(10, contentW - innerPad * 2)
        const availH = Math.max(10, contentH - innerPad * 2)
        const scale = Math.min(availW / generated.width, availH / generated.height)
        const drawW = generated.width * scale
        const drawH = generated.height * scale
        const drawX = contentX + (contentW - drawW) / 2
        const drawY = contentY + (contentH - drawH) / 2

        await svg2pdf(svg, pdf, {
          x: drawX,
          y: drawY,
          width: drawW,
          height: drawH,
          loadImages: true,
        })
      }

      drawPageFooter(pdf, docTitle, pageNumber, totalPages, SHEET_MARGIN_X, SHEET_MARGIN_BOTTOM)
    }

    const blob = pdf.output('blob')
    const filename = `${sanitizeFileName(fileBaseName || doc.title || 'elecanvs-booklet')}.pdf`
    downloadBlob(blob, filename)
    return {
      ok: true,
      sizeBytes: blob.size,
      width: A4_LANDSCAPE_W,
      height: A4_LANDSCAPE_H,
      message: localize('已导出图册 {name}（共 {pages} 页，{size}）', {
        name: filename,
        pages: totalPages,
        size: formatSize(blob.size),
      }),
    }
  } catch (err) {
    return {
      ok: false,
      message: localize('导出 PDF 图册失败：{msg}', {
        msg: describeExportFailure(err),
      }),
    }
  }
}
