import { getDeviceFontSize } from '@elecanvs/ir'
import type { Device, DevicePort, PortSide } from '@elecanvs/ir'
import type { SymbolDefinition } from '@elecanvs/symbols'
import { measureNoteCharWidth } from './notePoint.js'

export const GENERIC_COMPONENT_SYMBOL_ID = 'generic_component'
export const GENERIC_COMPONENT_MIN_SIZE = 40
export const GENERIC_COMPONENT_MAX_SIZE = 2000
export const GENERIC_COMPONENT_DEFAULT_PORT_SPACING = 32
export const GENERIC_COMPONENT_MIN_PORT_SPACING = 12
export const GENERIC_COMPONENT_MAX_PORT_SPACING = 120
export const GENERIC_COMPONENT_DEFAULT_PORT_FONT_SIZE = 8.5
export const GENERIC_COMPONENT_MIN_PORT_FONT_SIZE = 6
export const GENERIC_COMPONENT_MAX_PORT_FONT_SIZE = 20

export function isGenericComponent(device: Pick<Device, 'symbolId' | 'meta'>): boolean {
  return (
    device.symbolId === GENERIC_COMPONENT_SYMBOL_ID ||
    device.meta?.genericMinPortSpacing !== undefined
  )
}

export function clampGenericOffset(value: number): number {
  return Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0))
}

function clampGenericPortSpacing(value: unknown): number {
  const parsed = typeof value === 'number' && Number.isFinite(value) ? value : 0
  return Math.round(
    Math.min(
      GENERIC_COMPONENT_MAX_PORT_SPACING,
      Math.max(
        GENERIC_COMPONENT_MIN_PORT_SPACING,
        parsed || GENERIC_COMPONENT_DEFAULT_PORT_SPACING,
      ),
    ),
  )
}

export function getGenericMinPortSpacing(device: Pick<Device, 'meta'>): number {
  return clampGenericPortSpacing(device.meta?.genericMinPortSpacing)
}

function clampGenericPortLabelFontSize(value: unknown): number {
  const parsed = typeof value === 'number' && Number.isFinite(value) ? value : 0
  const fallback = parsed > 0 ? parsed : GENERIC_COMPONENT_DEFAULT_PORT_FONT_SIZE
  return (
    Math.round(
      Math.min(
        GENERIC_COMPONENT_MAX_PORT_FONT_SIZE,
        Math.max(GENERIC_COMPONENT_MIN_PORT_FONT_SIZE, fallback),
      ) * 2,
    ) / 2
  )
}

/** Font size shared by every port label of a generic / saved custom component. */
export function getGenericPortLabelFontSize(device: Pick<Device, 'meta'>): number {
  return clampGenericPortLabelFontSize(device.meta?.genericPortLabelFontSize)
}

function getGenericSideDimension(device: Pick<Device, 'width' | 'height'>, side: PortSide): number {
  return side === 'left' || side === 'right' ? device.height : device.width
}

function getGenericEdgePadding(spacing: number): number {
  return Math.max(8, spacing / 2)
}

function getGenericOffsetRange(
  device: Pick<Device, 'width' | 'height'>,
  side: PortSide,
  spacing: number,
): { min: number; max: number } {
  const dimension = Math.max(1, getGenericSideDimension(device, side))
  const padding = getGenericEdgePadding(spacing)
  if (dimension <= padding * 2) return { min: 0, max: 1 }
  const min = padding / dimension
  return { min, max: 1 - min }
}

function getGenericPortCapacityForSpacing(
  device: Pick<Device, 'width' | 'height'>,
  side: PortSide,
  spacing: number,
): number {
  const dimension = Math.max(1, getGenericSideDimension(device, side))
  const usable = dimension - getGenericEdgePadding(spacing) * 2
  if (usable < 0) return 1
  return Math.max(1, Math.floor((usable + 1e-9) / spacing))
}

/**
 * Evenly split the usable span of a side into `count` equal parts and return
 * the center of part `order`. Ports therefore never sit flush against the
 * component edge: two ports land at 1/4 and 3/4 of the usable span.
 */
function getGenericEvenOffset(
  range: { min: number; max: number } | null,
  order: number,
  count: number,
): number {
  if (!range) return (order + 0.5) / count
  return range.min + ((order + 0.5) * (range.max - range.min)) / count
}

export function getGenericPortCapacity(
  device: Pick<Device, 'width' | 'height' | 'meta'>,
  side: PortSide,
): number {
  return getGenericPortCapacityForSpacing(device, side, getGenericMinPortSpacing(device))
}

export function canAddGenericPort(
  device: Pick<Device, 'width' | 'height' | 'meta'>,
  side: PortSide,
  ports: DevicePort[],
): boolean {
  return ports.filter((port) => port.side === side).length < getGenericPortCapacity(device, side)
}

export function canSetGenericMinPortSpacing(
  device: Pick<Device, 'width' | 'height' | 'meta' | 'ports'>,
  spacing: number,
): boolean {
  const nextSpacing = clampGenericPortSpacing(spacing)
  return (['top', 'bottom', 'left', 'right'] as const).every((side) => {
    const count = device.ports.filter((port) => port.side === side).length
    return count <= getGenericPortCapacityForSpacing(device, side, nextSpacing)
  })
}

function findNearestLegalGenericOffset(
  device: Pick<Device, 'width' | 'height' | 'meta'>,
  side: PortSide,
  blockers: DevicePort[],
  desiredOffset: number,
  fallbackOffset?: number,
): number {
  const spacing = getGenericMinPortSpacing(device)
  const dimension = Math.max(1, getGenericSideDimension(device, side))
  const step = spacing / dimension
  const range = getGenericOffsetRange(device, side, spacing)
  const desired = Math.min(range.max, Math.max(range.min, clampGenericOffset(desiredOffset)))
  const candidates = [desired, range.min, range.max]
  if (fallbackOffset !== undefined) candidates.push(fallbackOffset)
  for (const blocker of blockers) {
    candidates.push(blocker.offset - step, blocker.offset + step)
  }
  const legal = candidates.filter((candidate) => {
    if (candidate < range.min - 1e-9 || candidate > range.max + 1e-9) return false
    return blockers.every((blocker) => Math.abs(candidate - blocker.offset) >= step - 1e-9)
  })
  if (legal.length === 0) return Math.round(desired * 10000) / 10000
  legal.sort((a, b) => Math.abs(a - desired) - Math.abs(b - desired))
  return Math.round(legal[0] * 10000) / 10000
}

export function getGenericPortOffsetForMove(
  device: Pick<Device, 'width' | 'height' | 'meta'>,
  ports: DevicePort[],
  portId: string,
  desiredOffset: number,
): number {
  const moving = ports.find((port) => port.id === portId)
  if (!moving) return clampGenericOffset(desiredOffset)
  const blockers = ports.filter((port) => port.id !== portId && port.side === moving.side)
  return findNearestLegalGenericOffset(device, moving.side, blockers, desiredOffset, moving.offset)
}

export function getGenericPortLocalPosition(
  port: DevicePort,
  width: number,
  height: number,
): { x: number; y: number } {
  const offset = clampGenericOffset(port.offset)
  return {
    x:
      port.side === 'left'
        ? 0
        : port.side === 'right'
          ? width
          : Math.round(width * offset * 10) / 10,
    y:
      port.side === 'top'
        ? 0
        : port.side === 'bottom'
          ? height
          : Math.round(height * offset * 10) / 10,
  }
}

export function getGenericPortOffsetFromGraphPoint(
  device: Device,
  port: DevicePort,
  point: { x: number; y: number },
): number {
  const centerX = device.x + device.width / 2
  const centerY = device.y + device.height / 2
  const angle = (-(device.rotation ?? 0) * Math.PI) / 180
  const dx = point.x - centerX
  const dy = point.y - centerY
  const localX = dx * Math.cos(angle) - dy * Math.sin(angle) + device.width / 2
  const localY = dx * Math.sin(angle) + dy * Math.cos(angle) + device.height / 2
  return clampGenericOffset(
    port.side === 'left' || port.side === 'right'
      ? localY / Math.max(1, device.height)
      : localX / Math.max(1, device.width),
  )
}

export function createGenericPort(
  side: PortSide,
  ports: DevicePort[],
  device?: Pick<Device, 'width' | 'height' | 'meta'>,
): DevicePort {
  const prefix = side === 'left' ? 'L' : side === 'right' ? 'R' : side === 'top' ? 'T' : 'B'
  let index = 1
  while (ports.some((port) => port.id === `${prefix}${index}`)) index += 1
  const sidePorts = ports.filter((port) => port.side === side)
  const offset = device
    ? findNearestLegalGenericOffset(device, side, sidePorts, 0.5)
    : sidePorts.length === 0
      ? 0.5
      : (sidePorts.length + 1) / (sidePorts.length + 2)
  return {
    id: `${prefix}${index}`,
    label: `${prefix}${index}`,
    side,
    offset: Math.round(offset * 10000) / 10000,
    electricalType: 'generic',
  }
}

/**
 * Append a new port on `side` and re-queue that side in creation order. The new
 * port always ends up last (bottom-most / right-most) and every port on the
 * side is evenly spaced, so later additions never jump ahead of earlier ones.
 */
export function appendGenericPort(device: Device, side: PortSide): Device {
  const port = createGenericPort(side, device.ports, device)
  const range = getGenericOffsetRange(device, side, getGenericMinPortSpacing(device))
  const sideIds = [
    ...device.ports.filter((item) => item.side === side).map((item) => item.id),
    port.id,
  ]
  const offsets = new Map<string, number>()
  sideIds.forEach((id, order) => {
    const offset = getGenericEvenOffset(range, order, sideIds.length)
    offsets.set(id, Math.round(offset * 10000) / 10000)
  })
  return {
    ...device,
    ports: [
      ...device.ports.map((item) =>
        item.side === side ? { ...item, offset: offsets.get(item.id) ?? item.offset } : item,
      ),
      { ...port, offset: offsets.get(port.id) ?? port.offset },
    ],
  }
}

export function distributeGenericPorts(
  ports: DevicePort[],
  device?: Pick<Device, 'width' | 'height' | 'meta'>,
): DevicePort[] {
  const result = ports.map((port) => ({ ...port }))
  for (const side of ['top', 'bottom', 'left', 'right'] as const) {
    const sidePorts = result
      .filter((port) => port.side === side)
      .sort((a, b) => a.offset - b.offset)
    const range = device
      ? getGenericOffsetRange(device, side, getGenericMinPortSpacing(device))
      : null
    sidePorts.forEach((port, order) => {
      const offset = getGenericEvenOffset(range, order, sidePorts.length)
      port.offset = Math.round(offset * 10000) / 10000
    })
  }
  return result
}

export function resizeGenericComponent(device: Device, width: number, height: number): Device {
  const safeWidth = Number.isFinite(width) ? width : device.width
  const safeHeight = Number.isFinite(height) ? height : device.height
  const spacing = getGenericMinPortSpacing(device)
  const padding = getGenericEdgePadding(spacing)
  const requiredWidth = Math.max(
    0,
    ...(['top', 'bottom'] as const).map((side) => {
      const count = device.ports.filter((port) => port.side === side).length
      return count > 1 ? padding * 2 + count * spacing : 0
    }),
  )
  const requiredHeight = Math.max(
    0,
    ...(['left', 'right'] as const).map((side) => {
      const count = device.ports.filter((port) => port.side === side).length
      return count > 1 ? padding * 2 + count * spacing : 0
    }),
  )
  const nextWidth = Math.round(
    Math.min(
      GENERIC_COMPONENT_MAX_SIZE,
      Math.max(GENERIC_COMPONENT_MIN_SIZE, safeWidth, requiredWidth),
    ),
  )
  const nextHeight = Math.round(
    Math.min(
      GENERIC_COMPONENT_MAX_SIZE,
      Math.max(GENERIC_COMPONENT_MIN_SIZE, safeHeight, requiredHeight),
    ),
  )
  const centerX = device.x + device.width / 2
  const centerY = device.y + device.height / 2
  const resized: Device = {
    ...device,
    x: Math.round((centerX - nextWidth / 2) * 10) / 10,
    y: Math.round((centerY - nextHeight / 2) * 10) / 10,
    width: nextWidth,
    height: nextHeight,
    meta: {
      ...device.meta,
      originalWidth: nextWidth,
      originalHeight: nextHeight,
    },
  }
  return enforceGenericPortSpacing(resized)
}

export function enforceGenericPortSpacing(device: Device): Device {
  const spacing = getGenericMinPortSpacing(device)
  const needsAdjustment = (['top', 'bottom', 'left', 'right'] as const).some((side) => {
    const sidePorts = device.ports
      .filter((port) => port.side === side)
      .sort((a, b) => a.offset - b.offset)
    const step = spacing / Math.max(1, getGenericSideDimension(device, side))
    const range = getGenericOffsetRange(device, side, spacing)
    return sidePorts.some(
      (port, index) =>
        port.offset < range.min - 1e-9 ||
        port.offset > range.max + 1e-9 ||
        (index > 0 && port.offset - sidePorts[index - 1].offset < step - 1e-9),
    )
  })
  return needsAdjustment
    ? { ...device, ports: distributeGenericPorts(device.ports, device) }
    : device
}

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')
}

/**
 * Wrap a component name to the body width. Latin words stay together when they
 * fit on a line; CJK text and words wider than the whole line break per
 * character. Explicit line breaks are preserved.
 */
export function wrapComponentName(name: string, maxWidth: number, fontSize: number): string[] {
  const limit = Math.max(24, maxWidth)
  const lines: string[] = []
  for (const paragraph of String(name ?? '')
    .replace(/\r\n?/g, '\n')
    .split('\n')) {
    if (paragraph === '') {
      lines.push('')
      continue
    }
    const tokens = paragraph.match(/[\u2e80-\uffff]|[^\s\u2e80-\uffff]+\s*|\s+/g) ?? []
    let line = ''
    let lineWidth = 0
    const flush = () => {
      lines.push(line.replace(/\s+$/, ''))
      line = ''
      lineWidth = 0
    }
    for (const token of tokens) {
      let tokenWidth = 0
      for (const char of token) tokenWidth += measureNoteCharWidth(char, fontSize)
      if (lineWidth > 0 && lineWidth + tokenWidth > limit) flush()
      if (tokenWidth > limit) {
        for (const char of token) {
          const charWidth = measureNoteCharWidth(char, fontSize)
          if (lineWidth > 0 && lineWidth + charWidth > limit) flush()
          line += char
          lineWidth += charWidth
        }
        continue
      }
      line += token
      lineWidth += tokenWidth
    }
    if (line.trim() !== '' || lines.length === 0) flush()
  }
  return lines.length > 0 ? lines : ['']
}

/** Title font size inside a generic component: user override or width-based auto fit. */
export function getGenericTitleFontSize(device: Pick<Device, 'width' | 'meta'>): number {
  return getDeviceFontSize(device, 'symbol') ?? Math.max(11, Math.min(20, device.width / 12))
}

export function buildGenericComponentSvgBody(device: Device): string {
  const width = device.width
  const height = device.height
  const name = (device.name || 'CUSTOM COMPONENT').slice(0, 40)
  const titleSize = getGenericTitleFontSize(device)
  const lines = wrapComponentName(name, Math.max(24, width - 48), titleSize)
  const lineHeight = titleSize * 1.35
  const startY = height / 2 + titleSize * 0.3 - ((lines.length - 1) * lineHeight) / 2
  const textLines = lines
    .map(
      (line, index) =>
        `<tspan x="${width / 2}" dy="${index === 0 ? 0 : lineHeight}">${escapeXml(line) || '&#160;'}</tspan>`,
    )
    .join('')
  return `
  <rect x="3" y="3" width="${Math.max(1, width - 6)}" height="${Math.max(1, height - 6)}" rx="6" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.25"/>
  <text x="${width / 2}" y="${startY}" text-anchor="middle" font-family="Inter, system-ui, sans-serif" font-size="${titleSize}" font-weight="700" fill="#334155">${textLines}</text>
`
}

export function buildGenericComponentSvgDataUrl(device: Device): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${device.width}" height="${device.height}" viewBox="0 0 ${device.width} ${device.height}">${buildGenericComponentSvgBody(device)}</svg>`
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

function hashString(value: string): string {
  let hash = 2166136261
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(36)
}

/** Convert a configured generic component into a reusable custom symbol. */
export function createSymbolFromGenericComponent(device: Device): SymbolDefinition {
  const name = (device.name?.trim() || device.tag?.trim() || 'Custom Component').slice(0, 80)
  const spec = device.spec?.trim() || 'CUSTOM COMPONENT'
  const minPortSpacing = getGenericMinPortSpacing(device)
  const portLabelFontSize = getGenericPortLabelFontSize(device)
  const tagPrefix =
    device.tag
      .replace(/[^A-Za-z0-9]/g, '')
      .replace(/[0-9]+$/, '')
      .slice(0, 12)
      .toUpperCase() || 'CUSTOM'
  const slug =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 24) || 'component'
  const signature = JSON.stringify({
    name,
    spec,
    width: device.width,
    height: device.height,
    tag: device.tag,
    minPortSpacing,
    portLabelFontSize,
    ports: device.ports,
  })
  const ports = device.ports.map((port) => ({ ...port }))

  return {
    id: `custom_${slug}_${hashString(signature)}`,
    name,
    nameEn: name,
    defaultTagPrefix: tagPrefix,
    category: '自定义符号',
    domain: 'hybrid',
    standard: 'CUSTOM',
    width: device.width,
    height: device.height,
    minPortSpacing,
    portLabelFontSize,
    accent: '#0f766e',
    svgBody: buildGenericComponentSvgBody(device),
    ports,
    defaultSpec: spec,
    itemKind: 'electrical',
    standardReference: 'User-defined generic component',
    usage: `由通用元件 ${device.tag} 保存生成`,
    keywords: [...new Set([name, device.tag, '通用元件', 'custom component'].filter(Boolean))],
    descriptionZh: `通用元件生成的自定义符号，包含 ${ports.length} 个端口。`,
    descriptionEn: `Custom symbol generated from a generic component with ${ports.length} ports.`,
    aliases: [device.tag, name].filter(Boolean),
  }
}
