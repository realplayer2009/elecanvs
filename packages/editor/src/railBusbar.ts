import type { Device, DevicePort } from '@elecanvs/ir'
import { VERTICAL_BUSBAR_RAIL_RATIOS, VERTICAL_BUSBAR_SYMBOL_ID } from '@elecanvs/symbols'

const RAIL_STROKE = '#111827'
const RAIL_STROKE_WIDTH = 1.8
const JUNCTION_RADIUS = 2.4
const SVG_CACHE_LIMIT = 64
const svgDataUrlCache = new Map<string, string>()

type Rail = 'phase' | 'neutral'

/** True for a device that uses the built-in vertical L/N busbar symbol. */
export function isRailBusbarDevice(device: Pick<Device, 'symbolId'>): boolean {
  return device.symbolId === VERTICAL_BUSBAR_SYMBOL_ID
}

function railOfPort(port: Pick<DevicePort, 'electricalType'>): Rail | null {
  if (port.electricalType === 'ac_phase') return 'phase'
  if (port.electricalType === 'ac_neutral') return 'neutral'
  return null
}

/**
 * Rail x position: the top feed-through port anchors the line, then the bottom
 * port, otherwise the default ratio of the symbol. This keeps the drawn rail
 * directly under the feed port even when port offsets were edited.
 */
function railX(device: Device, rail: Rail): number {
  const feed =
    device.ports.find((port) => port.side === 'top' && railOfPort(port) === rail) ??
    device.ports.find((port) => port.side === 'bottom' && railOfPort(port) === rail)
  const ratio = feed?.offset ?? VERTICAL_BUSBAR_RAIL_RATIOS[rail]
  return Math.round(ratio * device.width)
}

/**
 * Inline SVG body of a vertical L/N busbar: two continuous rails from the top
 * to the bottom edge plus one horizontal tap per phase/neutral port on the
 * left or right side. Drawn at the device's current size so scaling and extra
 * ports stay in sync with the wire anchors.
 */
export function buildVerticalBusbarSvgBody(device: Device): string {
  const width = device.width
  const height = device.height
  const rails: Record<Rail, number> = {
    neutral: railX(device, 'neutral'),
    phase: railX(device, 'phase'),
  }
  const lines: string[] = [
    `<line x1="${rails.neutral}" y1="0" x2="${rails.neutral}" y2="${height}"/>`,
    `<line x1="${rails.phase}" y1="0" x2="${rails.phase}" y2="${height}"/>`,
  ]
  const dots: string[] = []
  for (const port of device.ports) {
    if (port.side !== 'left' && port.side !== 'right') continue
    const rail = railOfPort(port)
    if (!rail) continue
    const x = rails[rail]
    const y = Math.round(port.offset * height)
    const edge = port.side === 'left' ? 0 : width
    if (edge !== x) lines.push(`<line x1="${x}" y1="${y}" x2="${edge}" y2="${y}"/>`)
    dots.push(`<circle cx="${x}" cy="${y}" r="${JUNCTION_RADIUS}"/>`)
  }
  const parts = [
    `<g fill="none" stroke="${RAIL_STROKE}" stroke-width="${RAIL_STROKE_WIDTH}" stroke-linecap="round">${lines.join('')}</g>`,
  ]
  if (dots.length > 0) parts.push(`<g fill="${RAIL_STROKE}">${dots.join('')}</g>`)
  return parts.join('')
}

export function buildVerticalBusbarSvgDataUrl(device: Device): string {
  const body = buildVerticalBusbarSvgBody(device)
  const key = `${device.width}x${device.height}:${body}`
  const cached = svgDataUrlCache.get(key)
  if (cached !== undefined) {
    // Refresh recency so frequently reused geometry stays cached (LRU order).
    svgDataUrlCache.delete(key)
    svgDataUrlCache.set(key, cached)
    return cached
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${device.width}" height="${device.height}" viewBox="0 0 ${device.width} ${device.height}">${body}</svg>`
  const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
  if (svgDataUrlCache.size >= SVG_CACHE_LIMIT) {
    const oldestKey = svgDataUrlCache.keys().next().value
    if (oldestKey !== undefined) svgDataUrlCache.delete(oldestKey)
  }
  svgDataUrlCache.set(key, dataUrl)
  return dataUrl
}
