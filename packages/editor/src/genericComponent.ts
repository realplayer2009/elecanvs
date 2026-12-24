import type { Device, DevicePort, PortSide } from '@elecanvs/ir'

export const GENERIC_COMPONENT_SYMBOL_ID = 'generic_component'
export const GENERIC_COMPONENT_MIN_SIZE = 40
export const GENERIC_COMPONENT_MAX_SIZE = 2000

export function isGenericComponent(device: Pick<Device, 'symbolId'>): boolean {
  return device.symbolId === GENERIC_COMPONENT_SYMBOL_ID
}

export function clampGenericOffset(value: number): number {
  return Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0))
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

export function createGenericPort(side: PortSide, ports: DevicePort[]): DevicePort {
  const prefix = side === 'left' ? 'L' : side === 'right' ? 'R' : side === 'top' ? 'T' : 'B'
  let index = 1
  while (ports.some((port) => port.id === `${prefix}${index}`)) index += 1
  const sidePorts = ports.filter((port) => port.side === side)
  const offset = sidePorts.length === 0 ? 0.5 : (sidePorts.length + 1) / (sidePorts.length + 2)
  return {
    id: `${prefix}${index}`,
    label: `${prefix}${index}`,
    side,
    offset: Math.round(offset * 10000) / 10000,
    electricalType: 'generic',
  }
}

export function distributeGenericPorts(ports: DevicePort[]): DevicePort[] {
  const result = ports.map((port) => ({ ...port }))
  for (const side of ['top', 'bottom', 'left', 'right'] as const) {
    const sidePorts = result
      .filter((port) => port.side === side)
      .sort((a, b) => a.offset - b.offset)
    sidePorts.forEach((port, order) => {
      port.offset = Math.round(((order + 1) / (sidePorts.length + 1)) * 10000) / 10000
    })
  }
  return result
}

export function resizeGenericComponent(device: Device, width: number, height: number): Device {
  const safeWidth = Number.isFinite(width) ? width : device.width
  const safeHeight = Number.isFinite(height) ? height : device.height
  const nextWidth = Math.round(
    Math.min(GENERIC_COMPONENT_MAX_SIZE, Math.max(GENERIC_COMPONENT_MIN_SIZE, safeWidth)),
  )
  const nextHeight = Math.round(
    Math.min(GENERIC_COMPONENT_MAX_SIZE, Math.max(GENERIC_COMPONENT_MIN_SIZE, safeHeight)),
  )
  const centerX = device.x + device.width / 2
  const centerY = device.y + device.height / 2
  return {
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
}

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')
}

export function buildGenericComponentSvgDataUrl(device: Device): string {
  const width = device.width
  const height = device.height
  const name = escapeXml((device.name || 'CUSTOM COMPONENT').slice(0, 40))
  const spec = escapeXml((device.spec || 'CUSTOM COMPONENT').slice(0, 48))
  const titleSize = Math.max(11, Math.min(20, width / 12))
  const specSize = Math.max(8, Math.min(12, width / 20))
  const headerHeight = Math.min(34, Math.max(12, height * 0.28))
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect x="3" y="3" width="${Math.max(1, width - 6)}" height="${Math.max(1, height - 6)}" rx="8" fill="#f0fdfa" stroke="#0f766e" stroke-width="2"/>
  <path d="M11 3 H${Math.max(12, width - 11)} Q${Math.max(12, width - 3)} 3 ${Math.max(12, width - 3)} 11 V${headerHeight} H3 V11 Q3 3 11 3 Z" fill="#ccfbf1"/>
  <text x="${width / 2}" y="${headerHeight * 0.68}" text-anchor="middle" font-family="Inter, system-ui, sans-serif" font-size="${titleSize}" font-weight="700" fill="#115e59">${name}</text>
  <text x="${width / 2}" y="${height * 0.55}" text-anchor="middle" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="${specSize}" fill="#475569">${spec}</text>
  <line x1="${Math.max(16, width * 0.18)}" y1="${height * 0.7}" x2="${Math.max(17, width * 0.82)}" y2="${height * 0.7}" stroke="#5eead4" stroke-width="1.5"/>
  <text x="${width / 2}" y="${height * 0.86}" text-anchor="middle" font-family="Inter, system-ui, sans-serif" font-size="${Math.max(8, specSize - 1)}" fill="#64748b">CUSTOM PORTS</text>
</svg>`
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}
