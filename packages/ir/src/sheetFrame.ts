import { getDefaultSheetId, resolveItemSheetId } from './sheets.js'
import type { ElecanvsDocument, Point } from './types.js'

export const DEFAULT_ZONE_COLS = 8
export const DEFAULT_ZONE_ROWS = 6
const ROW_LABELS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'

export interface SheetBounds {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

export interface SheetZoneOptions {
  cols?: number
  rows?: number
}

export interface SheetZone {
  /** 1-indexed column (left to right: 1..cols). */
  col: number
  /** 1-indexed row (top to bottom: 1..rows). */
  row: number
  colLabel: string
  rowLabel: string
  /** IEC 61082 / GB/T 6988 style coordinate, e.g. `B4`. */
  code: string
}

export interface ZoneFrameOptions extends SheetZoneOptions {
  minX: number
  minY: number
  maxX: number
  maxY: number
  /** Width/height of the zone label band inside the outer border. */
  band?: number
  stroke?: string
  textColor?: string
  fontSize?: number
}

/** Convert a 0-indexed row number into A..Z (wrapping cleanly for >26). */
export function zoneRowLabel(rowIndex: number): string {
  const safe = Math.max(0, Math.floor(rowIndex))
  if (safe < ROW_LABELS.length) return ROW_LABELS[safe]
  return `${ROW_LABELS[Math.floor(safe / ROW_LABELS.length) - 1]}${ROW_LABELS[safe % ROW_LABELS.length]}`
}

/**
 * Compute the bounding box covering every device, power bus, group and
 * cross-sheet reference on `sheetId`. Returns a sensible default rectangle for
 * an empty sheet so zone calculation never divides by zero.
 */
export function getSheetContentBounds(doc: ElecanvsDocument, sheetId: string): SheetBounds {
  const defaultSheetId = getDefaultSheetId(doc)
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY

  const include = (box: { x: number; y: number; width: number; height: number }) => {
    minX = Math.min(minX, box.x)
    minY = Math.min(minY, box.y)
    maxX = Math.max(maxX, box.x + box.width)
    maxY = Math.max(maxY, box.y + box.height)
  }

  for (const device of doc.devices) {
    if (resolveItemSheetId(device.sheetId, defaultSheetId) === sheetId) include(device)
  }
  for (const bus of doc.powerBuses ?? []) {
    if (resolveItemSheetId(bus.sheetId, defaultSheetId) === sheetId) include(bus)
  }
  for (const group of doc.groups ?? []) {
    if (resolveItemSheetId(group.sheetId, defaultSheetId) === sheetId) include(group)
  }
  for (const ref of doc.references ?? []) {
    if (resolveItemSheetId(ref.sheetId, defaultSheetId) === sheetId) include(ref)
  }

  if (!Number.isFinite(minX)) return { minX: 0, minY: 0, maxX: 800, maxY: 600 }
  return { minX, minY, maxX, maxY }
}

/**
 * Map a point or entity rectangle on a sheet into an IEC 61082 / GB/T 6988
 * grid zone (`A1`..`F8`).
 */
export function resolveSheetZone(
  target: Point | { x: number; y: number; width: number; height: number },
  bounds: SheetBounds,
  options: SheetZoneOptions = {},
): SheetZone {
  const cols = Math.max(1, Math.min(26, Math.floor(options.cols ?? DEFAULT_ZONE_COLS)))
  const rows = Math.max(1, Math.min(26, Math.floor(options.rows ?? DEFAULT_ZONE_ROWS)))
  const cx = 'width' in target ? target.x + target.width / 2 : target.x
  const cy = 'height' in target ? target.y + target.height / 2 : target.y
  const width = Math.max(1, bounds.maxX - bounds.minX)
  const height = Math.max(1, bounds.maxY - bounds.minY)
  const nx = Math.max(0, Math.min(0.999999, (cx - bounds.minX) / width))
  const ny = Math.max(0, Math.min(0.999999, (cy - bounds.minY) / height))
  const colIndex = Math.floor(nx * cols)
  const rowIndex = Math.floor(ny * rows)
  const col = colIndex + 1
  const row = rowIndex + 1
  const colLabel = String(col)
  const rowLabel = zoneRowLabel(rowIndex)
  return { col, row, colLabel, rowLabel, code: `${rowLabel}${colLabel}` }
}

function fmt(value: number): string {
  if (Object.is(value, -0)) return '0'
  return Number.isInteger(value) ? String(value) : value.toFixed(2).replace(/\.?0+$/, '')
}

/**
 * Generate crisp SVG elements for an IEC 61082 / GB/T 6988 outer border with
 * column numbers (`1..8`) on top/bottom and row letters (`A..F`) on left/right.
 */
export function renderSvgZoneFrame(options: ZoneFrameOptions): string[] {
  const cols = Math.max(1, Math.min(26, Math.floor(options.cols ?? DEFAULT_ZONE_COLS)))
  const rows = Math.max(1, Math.min(26, Math.floor(options.rows ?? DEFAULT_ZONE_ROWS)))
  const band = options.band ?? 14
  const stroke = options.stroke ?? '#0f172a'
  const textColor = options.textColor ?? '#475569'
  const fontSize = options.fontSize ?? 9
  const { minX, minY, maxX, maxY } = options
  const innerMinX = minX + band
  const innerMinY = minY + band
  const innerMaxX = maxX - band
  const innerMaxY = maxY - band
  const innerW = Math.max(1, innerMaxX - innerMinX)
  const innerH = Math.max(1, innerMaxY - innerMinY)
  const elements: string[] = [
    `<rect x="${fmt(minX)}" y="${fmt(minY)}" width="${fmt(maxX - minX)}" height="${fmt(maxY - minY)}" fill="none" stroke="${stroke}" stroke-width="1"/>`,
    `<rect x="${fmt(innerMinX)}" y="${fmt(innerMinY)}" width="${fmt(innerW)}" height="${fmt(innerH)}" fill="none" stroke="${stroke}" stroke-width="0.6"/>`,
  ]
  for (let c = 0; c < cols; c += 1) {
    const x0 = innerMinX + (innerW * c) / cols
    const cx = innerMinX + (innerW * (c + 0.5)) / cols
    if (c > 0) {
      elements.push(
        `<line x1="${fmt(x0)}" y1="${fmt(minY)}" x2="${fmt(x0)}" y2="${fmt(innerMinY)}" stroke="${stroke}" stroke-width="0.5"/>`,
        `<line x1="${fmt(x0)}" y1="${fmt(innerMaxY)}" x2="${fmt(x0)}" y2="${fmt(maxY)}" stroke="${stroke}" stroke-width="0.5"/>`,
      )
    }
    elements.push(
      `<text x="${fmt(cx)}" y="${fmt(minY + band * 0.72)}" text-anchor="middle" font-size="${fmt(fontSize)}" fill="${textColor}">${c + 1}</text>`,
      `<text x="${fmt(cx)}" y="${fmt(innerMaxY + band * 0.72)}" text-anchor="middle" font-size="${fmt(fontSize)}" fill="${textColor}">${c + 1}</text>`,
    )
  }
  for (let r = 0; r < rows; r += 1) {
    const y0 = innerMinY + (innerH * r) / rows
    const cy = innerMinY + (innerH * (r + 0.5)) / rows
    const label = zoneRowLabel(r)
    if (r > 0) {
      elements.push(
        `<line x1="${fmt(minX)}" y1="${fmt(y0)}" x2="${fmt(innerMinX)}" y2="${fmt(y0)}" stroke="${stroke}" stroke-width="0.5"/>`,
        `<line x1="${fmt(innerMaxX)}" y1="${fmt(y0)}" x2="${fmt(maxX)}" y2="${fmt(y0)}" stroke="${stroke}" stroke-width="0.5"/>`,
      )
    }
    elements.push(
      `<text x="${fmt(minX + band / 2)}" y="${fmt(cy + fontSize * 0.35)}" text-anchor="middle" font-size="${fmt(fontSize)}" fill="${textColor}">${label}</text>`,
      `<text x="${fmt(innerMaxX + band / 2)}" y="${fmt(cy + fontSize * 0.35)}" text-anchor="middle" font-size="${fmt(fontSize)}" fill="${textColor}">${label}</text>`,
    )
  }
  return elements
}
