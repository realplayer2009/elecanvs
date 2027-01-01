import type { Graph } from '@antv/x6'
import { localize } from './i18n.js'
import { describeExportFailure } from './staleBuild.js'
import { hoistRotatedSvgImages } from './svgImageTransform.js'
import fontUrl from './assets/NotoSansSC-Regular.ttf?url'
import boldFontUrl from './assets/NotoSansSC-Bold.ttf?url'

export interface GeneratedGraphSvg {
  svg: string
  width: number
  height: number
}

export interface ImageExportResult {
  ok: boolean
  sizeBytes?: number
  width?: number
  height?: number
  message: string
}

const EXPORT_FONT_FAMILY = "-apple-system, 'PingFang SC', 'Microsoft YaHei', sans-serif"
const MAX_CANVAS_SIDE = 8192
const MAX_PDF_SIDE = 14400
const SVG_NS = 'http://www.w3.org/2000/svg'
const XLINK_NS = 'http://www.w3.org/1999/xlink'

/** Strip invalid filename characters and cap length to keep downloads cross-platform safe. */
export function sanitizeFileName(name: string, fallback = 'elecanvs-diagram'): string {
  const withoutControls = Array.from(name)
    .filter((ch) => {
      const code = ch.charCodeAt(0)
      return code >= 0x20 && code !== 0x7f
    })
    .join('')
  const cleaned = withoutControls
    .replace(/[\\/?%*:|"<>]/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/-+/g, '-')
    .trim()
    .replace(/^[.\s-]+|[.\s-]+$/g, '')
    .slice(0, 80)
    .trim()
  return cleaned || fallback
}

/** Trigger a browser download via Blob URL to avoid data: URL size limits. */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => {
    URL.revokeObjectURL(url)
  }, 1000)
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  return `${(bytes / 1024).toFixed(1)} KB`
}

/**
 * Serialize the X6 graph to a compact standalone SVG without inlining computed CSS.
 * Returns null when the canvas has no visible content.
 */
export async function generateGraphSvg(
  graph: Graph,
  padding = 40,
): Promise<GeneratedGraphSvg | null> {
  const raw = graph.graphToLocal(graph.getContentBBox())
  if (
    !Number.isFinite(raw.width) ||
    !Number.isFinite(raw.height) ||
    raw.width <= 0 ||
    raw.height <= 0
  ) {
    return null
  }

  const safePadding = Math.max(0, padding)
  const viewBox = {
    x: raw.x - safePadding,
    y: raw.y - safePadding,
    width: raw.width + safePadding * 2,
    height: raw.height + safePadding * 2,
  }
  const width = Math.max(1, Math.ceil(viewBox.width))
  const height = Math.max(1, Math.ceil(viewBox.height))

  return new Promise<GeneratedGraphSvg>((resolve) => {
    graph.toSVG(
      (svg) => {
        resolve({ svg, width, height })
      },
      {
        copyStyles: false,
        serializeImages: false,
        viewBox,
        preserveDimensions: { width, height },
        beforeSerialize(svg) {
          // AntV X6 v3 applies pan/zoom transforms to `.x6-graph-svg-viewport`, while toSVG only
          // strips `.x6-graph-svg-stage`. Remove viewport transform so viewBox matches local coords.
          svg.querySelector('.x6-graph-svg-viewport')?.removeAttribute('transform')
          // librsvg shrinks SVG data-URL <image> nodes when the rotation sits on an ancestor <g>;
          // put the accumulated transform on the <image> itself so external converters agree with browsers.
          hoistRotatedSvgImages(svg as unknown as Element)
          svg
            .querySelectorAll('.x6-edge-tool, .x6-edge-tools, .x6-widget-selection')
            .forEach((el) => el.remove())

          // Hoist all wire label pills above every edge path so crossing/parallel trunks never cut through labels.
          const stage = svg.querySelector('.x6-graph-svg-stage')
          if (stage) {
            const labelGroups = Array.from(stage.querySelectorAll('.x6-edge-labels'))
            if (labelGroups.length > 0) {
              const overlay = svg.ownerDocument.createElementNS(SVG_NS, 'g')
              overlay.setAttribute('class', 'x6-export-labels')
              for (const g of labelGroups) overlay.appendChild(g)
              stage.appendChild(overlay)
            }
          }

          svg.setAttribute('xmlns', SVG_NS)
          svg.setAttribute('xmlns:xlink', XLINK_NS)
          svg.setAttribute('font-family', EXPORT_FONT_FAMILY)

          const doc = svg.ownerDocument
          const bg = doc.createElementNS(SVG_NS, 'rect')
          bg.setAttribute('x', String(viewBox.x))
          bg.setAttribute('y', String(viewBox.y))
          bg.setAttribute('width', String(viewBox.width))
          bg.setAttribute('height', String(viewBox.height))
          bg.setAttribute('fill', '#ffffff')

          const firstNonDefs = Array.from(svg.childNodes).find(
            (node) => !(node.nodeType === 1 && (node as Element).tagName.toLowerCase() === 'defs'),
          )
          svg.insertBefore(bg, firstNonDefs ?? null)
        },
      },
    )
  })
}

export async function exportGraphSvg(
  graph: Graph,
  fileBaseName: string,
): Promise<ImageExportResult> {
  try {
    const generated = await generateGraphSvg(graph)
    if (!generated) {
      return {
        ok: false,
        message: localize('当前画布为空，无法导出 SVG 图片。'),
      }
    }

    const blob = new Blob([generated.svg], { type: 'image/svg+xml;charset=utf-8' })
    const filename = `${sanitizeFileName(fileBaseName)}.svg`
    downloadBlob(blob, filename)
    return {
      ok: true,
      sizeBytes: blob.size,
      width: generated.width,
      height: generated.height,
      message: localize('已导出 {name}（{w}×{h}，{size}）', {
        name: filename,
        w: generated.width,
        h: generated.height,
        size: formatSize(blob.size),
      }),
    }
  } catch (err) {
    return {
      ok: false,
      message: localize('导出 SVG 失败：{msg}', {
        msg: describeExportFailure(err),
      }),
    }
  }
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error(localize('SVG 渲染到图片失败')))
    img.src = src
  })
}

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) {
        resolve(blob)
      } else {
        reject(new Error(localize('Canvas 生成 PNG 数据失败')))
      }
    }, 'image/png')
  })
}

export async function exportGraphPng(
  graph: Graph,
  fileBaseName: string,
  scale = 2,
): Promise<ImageExportResult> {
  let svgUrl: string | null = null
  try {
    const generated = await generateGraphSvg(graph)
    if (!generated) {
      return {
        ok: false,
        message: localize('当前画布为空，无法导出 PNG 图片。'),
      }
    }

    const requestedScale = Number.isFinite(scale) && scale > 0 ? scale : 2
    const maxDim = Math.max(generated.width, generated.height)
    const effectiveScale =
      maxDim * requestedScale > MAX_CANVAS_SIDE ? MAX_CANVAS_SIDE / maxDim : requestedScale
    const targetWidth = Math.max(1, Math.round(generated.width * effectiveScale))
    const targetHeight = Math.max(1, Math.round(generated.height * effectiveScale))

    const svgBlob = new Blob([generated.svg], { type: 'image/svg+xml;charset=utf-8' })
    svgUrl = URL.createObjectURL(svgBlob)
    const img = await loadImage(svgUrl)

    const canvas = document.createElement('canvas')
    canvas.width = targetWidth
    canvas.height = targetHeight
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      return {
        ok: false,
        message: localize('导出 PNG 失败：无法创建 Canvas 2D 上下文。'),
      }
    }
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, targetWidth, targetHeight)
    ctx.drawImage(img, 0, 0, targetWidth, targetHeight)

    const pngBlob = await canvasToPngBlob(canvas)
    const filename = `${sanitizeFileName(fileBaseName)}.png`
    downloadBlob(pngBlob, filename)
    return {
      ok: true,
      sizeBytes: pngBlob.size,
      width: targetWidth,
      height: targetHeight,
      message: localize('已导出 {name}（{w}×{h}，{size}）', {
        name: filename,
        w: targetWidth,
        h: targetHeight,
        size: formatSize(pngBlob.size),
      }),
    }
  } catch (err) {
    return {
      ok: false,
      message: localize('导出 PNG 失败：{msg}', {
        msg: describeExportFailure(err),
      }),
    }
  } finally {
    if (svgUrl) {
      URL.revokeObjectURL(svgUrl)
    }
  }
}

export const PDF_FONT_URLS = {
  regular: fontUrl,
  bold: boldFontUrl,
} as const

const pdfFontCache = new Map<string, Promise<string>>()

/** Reset the in-memory PDF font cache (used by tests). */
export function clearPdfFontCache(): void {
  pdfFontCache.clear()
}

export function loadPdfFontBase64(url: string): Promise<string> {
  const cached = pdfFontCache.get(url)
  if (cached) return cached
  const pending = (async () => {
    const response = await fetch(url)
    if (!response.ok) {
      throw new Error(localize('无法读取 PDF 中文字体'))
    }
    const blob = await response.blob()
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.onerror = () => reject(new Error(localize('无法读取 PDF 中文字体')))
      reader.readAsDataURL(blob)
    })
    return dataUrl.slice(dataUrl.indexOf(',') + 1)
  })().catch((error: unknown) => {
    // Evict failed loads so a transient network glitch can be retried later.
    pdfFontCache.delete(url)
    throw error
  })
  pdfFontCache.set(url, pending)
  return pending
}

function parseHexWithAlpha(color: string): { hex: string; alpha: number } | null {
  const value = color.trim()
  const match8 = /^#([0-9a-f]{6})([0-9a-f]{2})$/i.exec(value)
  if (match8) {
    return {
      hex: `#${match8[1].toLowerCase()}`,
      alpha: parseInt(match8[2], 16) / 255,
    }
  }
  const match4 = /^#([0-9a-f])([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(value)
  if (match4) {
    const [, r, g, b, a] = match4
    return {
      hex: `#${r}${r}${g}${g}${b}${b}`.toLowerCase(),
      alpha: parseInt(`${a}${a}`, 16) / 255,
    }
  }
  return null
}

function formatOpacity(value: number): string {
  return String(Number(Math.max(0, Math.min(1, value)).toFixed(4)))
}

function parseStyleDeclarations(style: string): Map<string, string> {
  const map = new Map<string, string>()
  for (const part of style.split(';')) {
    const colon = part.indexOf(':')
    if (colon < 0) continue
    const key = part.slice(0, colon).trim().toLowerCase()
    const value = part.slice(colon + 1).trim()
    if (key) map.set(key, value)
  }
  return map
}

function serializeStyleDeclarations(map: Map<string, string>): string {
  return Array.from(map.entries())
    .map(([key, value]) => `${key}: ${value}`)
    .join('; ')
}

function shouldStripTextHaloStroke(paintOrder: string | undefined): boolean {
  if (!paintOrder) return false
  const tokens = paintOrder
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter((token) => token === 'stroke' || token === 'fill')
  return tokens[0] === 'stroke'
}

/**
 * Normalize SVG features that `svg2pdf.js` renders inaccurately:
 * - convert 4/8-digit hex colors (`#rgba` / `#rrggbbaa`) to `#rrggbb` + `fill-opacity` / `stroke-opacity`
 *   (svg2pdf's RGBColor parser drops alpha bytes and draws opaque boxes);
 * - strip halo strokes on `<text>` / `<tspan>` with `paint-order="stroke"`
 *   (svg2pdf ignores paint-order and draws the thick white stroke on top of the text);
 * - mirror `dominant-baseline` to `alignment-baseline` (svg2pdf only reads alignment-baseline).
 */
export function normalizeSvgForPdf(root: SVGElement): void {
  const elements: Element[] = [root, ...Array.from(root.querySelectorAll('*'))]
  for (const el of elements) {
    const rawStyle = el.getAttribute('style')
    const styleMap = rawStyle ? parseStyleDeclarations(rawStyle) : null
    let styleChanged = false

    for (const prop of ['fill', 'stroke'] as const) {
      const opacityProp = `${prop}-opacity` as const
      const attrValue = el.getAttribute(prop)
      if (attrValue) {
        const parsed = parseHexWithAlpha(attrValue)
        if (parsed) {
          el.setAttribute(prop, parsed.hex)
          const existing = Number.parseFloat(el.getAttribute(opacityProp) ?? '1')
          el.setAttribute(
            opacityProp,
            formatOpacity((Number.isFinite(existing) ? existing : 1) * parsed.alpha),
          )
        }
      }
      if (styleMap?.has(prop)) {
        const parsed = parseHexWithAlpha(styleMap.get(prop)!)
        if (parsed) {
          styleMap.set(prop, parsed.hex)
          const existing = Number.parseFloat(styleMap.get(opacityProp) ?? '1')
          styleMap.set(
            opacityProp,
            formatOpacity((Number.isFinite(existing) ? existing : 1) * parsed.alpha),
          )
          styleChanged = true
        }
      }
    }

    const tag = el.tagName.toLowerCase()
    if (tag === 'text' || tag === 'tspan') {
      const paintOrder = styleMap?.get('paint-order') ?? el.getAttribute('paint-order') ?? undefined
      if (shouldStripTextHaloStroke(paintOrder)) {
        for (const prop of [
          'stroke',
          'stroke-width',
          'stroke-linejoin',
          'stroke-opacity',
          'paint-order',
        ]) {
          el.removeAttribute(prop)
          if (styleMap?.delete(prop)) {
            styleChanged = true
          }
        }
      }

      const dominantBaseline =
        styleMap?.get('dominant-baseline') ?? el.getAttribute('dominant-baseline')
      const hasAlignmentBaseline =
        styleMap?.has('alignment-baseline') || el.hasAttribute('alignment-baseline')
      if (dominantBaseline && !hasAlignmentBaseline) {
        el.setAttribute('alignment-baseline', dominantBaseline)
      }
    }

    if (styleChanged && styleMap) {
      if (styleMap.size > 0) {
        el.setAttribute('style', serializeStyleDeclarations(styleMap))
      } else {
        el.removeAttribute('style')
      }
    }
  }
}

/** Keep embedded symbol SVGs vector while making their text use the embedded CJK font. */
export function normalizeEmbeddedSvgImages(svg: SVGSVGElement): void {
  for (const image of Array.from(svg.querySelectorAll('image'))) {
    const href = image.getAttribute('href') ?? image.getAttribute('xlink:href') ?? ''
    if (!href.startsWith('data:image/svg+xml')) continue
    const comma = href.indexOf(',')
    if (comma < 0) continue
    const metadata = href.slice(0, comma)
    const payload = href.slice(comma + 1)
    const source = metadata.includes(';base64')
      ? new TextDecoder().decode(Uint8Array.from(atob(payload), (char) => char.charCodeAt(0)))
      : decodeURIComponent(payload)
    const embedded = new DOMParser().parseFromString(source, 'image/svg+xml')
    if (embedded.querySelector('parsererror')) {
      throw new Error(localize('PDF 中包含无法解析的嵌入 SVG 图像'))
    }
    embedded.documentElement.setAttribute('font-family', 'NotoSansSC')
    embedded.querySelectorAll('text, tspan').forEach((text) => {
      text.setAttribute('font-family', 'NotoSansSC')
    })
    normalizeSvgForPdf(embedded.documentElement as unknown as SVGElement)
    const normalized = new XMLSerializer().serializeToString(embedded.documentElement)
    image.setAttribute('href', `data:image/svg+xml;charset=utf-8,${encodeURIComponent(normalized)}`)
    image.removeAttribute('xlink:href')
  }
}

export async function validateRasterImages(svg: SVGSVGElement): Promise<void> {
  const rasterHrefs = Array.from(svg.querySelectorAll('image'))
    .map((image) => image.getAttribute('href') ?? image.getAttribute('xlink:href') ?? '')
    .filter((href) => /^data:image\/(?:png|jpe?g|gif|webp);base64,/i.test(href))
  await Promise.all(
    rasterHrefs.map(
      (href) =>
        new Promise<void>((resolve, reject) => {
          const image = new Image()
          image.onload = () => resolve()
          image.onerror = () => reject(new Error(localize('PDF 中包含无法加载的嵌入图像')))
          image.src = href
        }),
    ),
  )
}

function calculatePdfLayout(
  width: number,
  height: number,
): {
  pageWidth: number
  pageHeight: number
  drawWidth: number
  drawHeight: number
} {
  const margin = 24
  const headerHeight = 34
  const scale = Math.min(
    1,
    (MAX_PDF_SIDE - margin * 2) / width,
    (MAX_PDF_SIDE - margin * 2 - headerHeight) / height,
  )
  const drawWidth = width * scale
  const drawHeight = height * scale
  return {
    pageWidth: drawWidth + margin * 2,
    pageHeight: drawHeight + margin * 2 + headerHeight,
    drawWidth,
    drawHeight,
  }
}

export interface VectorPdfResult {
  blob: Blob
  pageWidth: number
  pageHeight: number
}

/** Turn one generated graph SVG into a single-page vector PDF with an embedded Simplified Chinese font. */
export async function buildVectorPdfFromSvg(
  generated: GeneratedGraphSvg,
  fileBaseName: string,
): Promise<VectorPdfResult> {
  const [{ jsPDF }, { svg2pdf }] = await Promise.all([import('jspdf'), import('svg2pdf.js')])
  const [fontBase64, boldFontBase64] = await Promise.all([
    loadPdfFontBase64(fontUrl),
    loadPdfFontBase64(boldFontUrl),
  ])
  const margin = 24
  const headerHeight = 34
  const { pageWidth, pageHeight, drawWidth, drawHeight } = calculatePdfLayout(
    generated.width,
    generated.height,
  )
  const pdf = new jsPDF({
    orientation: pageWidth >= pageHeight ? 'landscape' : 'portrait',
    unit: 'pt',
    format: [pageWidth, pageHeight],
    compress: true,
  })
  pdf.addFileToVFS('NotoSansSC-Regular.ttf', fontBase64)
  pdf.addFileToVFS('NotoSansSC-Bold.ttf', boldFontBase64)
  pdf.addFont('NotoSansSC-Regular.ttf', 'NotoSansSC', 'normal')
  pdf.addFont('NotoSansSC-Regular.ttf', 'NotoSansSC', '500normal')
  pdf.addFont('NotoSansSC-Bold.ttf', 'NotoSansSC', 'bold')
  pdf.addFont('NotoSansSC-Bold.ttf', 'NotoSansSC', '600normal')
  pdf.setFont('NotoSansSC', 'normal')
  pdf.setFontSize(14)
  pdf.setTextColor(15, 23, 42)
  pdf.text(fileBaseName || localize('电气接线图'), margin, margin + 10)

  const parsed = new DOMParser().parseFromString(generated.svg, 'image/svg+xml')
  const svg = parsed.documentElement
  if (svg.nodeName.toLowerCase() !== 'svg') {
    throw new Error(localize('无法解析画布 SVG'))
  }
  svg.setAttribute('font-family', 'NotoSansSC')
  svg.querySelectorAll('text').forEach((text) => {
    text.setAttribute('font-family', 'NotoSansSC')
  })
  normalizeSvgForPdf(svg as unknown as SVGElement)
  normalizeEmbeddedSvgImages(svg as unknown as SVGSVGElement)
  await validateRasterImages(svg as unknown as SVGSVGElement)
  await svg2pdf(svg, pdf, {
    x: margin,
    y: margin + headerHeight,
    width: drawWidth,
    height: drawHeight,
    loadImages: true,
  })

  const blob = pdf.output('blob')
  return { blob, pageWidth, pageHeight }
}

/** Export the current graph as a vector PDF with an embedded Simplified Chinese font. */
export async function exportGraphPdf(
  graph: Graph,
  fileBaseName: string,
): Promise<ImageExportResult> {
  try {
    const generated = await generateGraphSvg(graph)
    if (!generated) {
      return {
        ok: false,
        message: localize('当前画布为空，无法导出 PDF。'),
      }
    }

    const { blob, pageWidth, pageHeight } = await buildVectorPdfFromSvg(generated, fileBaseName)
    const filename = `${sanitizeFileName(fileBaseName)}.pdf`
    downloadBlob(blob, filename)
    return {
      ok: true,
      sizeBytes: blob.size,
      width: pageWidth,
      height: pageHeight,
      message: localize('已导出 {name}（{w}×{h}，{size}）', {
        name: filename,
        w: pageWidth,
        h: pageHeight,
        size: formatSize(blob.size),
      }),
    }
  } catch (err) {
    return {
      ok: false,
      message: localize('导出 PDF 失败：{msg}', {
        msg: describeExportFailure(err),
      }),
    }
  }
}
