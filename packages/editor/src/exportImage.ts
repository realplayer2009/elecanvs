import type { Graph } from '@antv/x6'
import { localize } from './i18n.js'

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

function formatSize(bytes: number): string {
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
        msg: err instanceof Error ? err.message : String(err),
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
        msg: err instanceof Error ? err.message : String(err),
      }),
    }
  } finally {
    if (svgUrl) {
      URL.revokeObjectURL(svgUrl)
    }
  }
}
