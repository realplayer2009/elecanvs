import { getDefaultSheetId, getDocumentSheets } from './sheets.js'
import { GROUP_LABEL_COLOR, GROUP_LABEL_PADDING_X, getGroupLabelLayout } from './groupLabel.js'
import { getDeviceFontSize } from './deviceFontSize.js'
import { renderSvgZoneFrame } from './sheetFrame.js'
import type {
  Device,
  DevicePort,
  ElecanvsDocument,
  Point,
  PowerBus,
  Sheet,
  SheetPaperSize,
  Wire,
} from './types.js'

const PAPER_MM: Record<SheetPaperSize, { width: number; height: number }> = {
  A4: { width: 210, height: 297 },
  A3: { width: 297, height: 420 },
  A2: { width: 420, height: 594 },
  A1: { width: 594, height: 841 },
  A0: { width: 841, height: 1189 },
}

interface Box {
  x: number
  y: number
  width: number
  height: number
}

interface DiagramNode {
  id: string
  tag: string
  name: string
  box: Box
  ports: DevicePort[]
  rotation?: number
  device?: Device
  bus?: PowerBus
}

export interface SchematicSvgOptions {
  /** Fixed calendar date printed in the title block; never reads the clock. */
  date?: string
}

function esc(value: string | number | undefined): string {
  return (value ?? '')
    .toString()
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function num(value: number): string {
  if (Object.is(value, -0)) return '0'
  return Number.isInteger(value) ? String(value) : value.toFixed(2).replace(/\.?0+$/, '')
}

function itemSheetId(doc: ElecanvsDocument, sheetId: string | undefined): string {
  return sheetId?.trim() || getDefaultSheetId(doc)
}

function deviceNode(device: Device): DiagramNode {
  return {
    id: device.id,
    tag: device.tag,
    name: device.name,
    box: { x: device.x, y: device.y, width: device.width, height: device.height },
    ports: device.ports,
    rotation: device.rotation,
    device,
  }
}

function busNode(bus: PowerBus): DiagramNode {
  return {
    id: bus.id,
    tag: bus.tag,
    name: bus.name,
    box: { x: bus.x, y: bus.y, width: bus.width, height: bus.height },
    ports: bus.ports ?? [],
    bus,
  }
}

function rotatePoint(point: Point, box: Box, rotation = 0): Point {
  if (!rotation) return point
  const radians = (rotation * Math.PI) / 180
  const cx = box.x + box.width / 2
  const cy = box.y + box.height / 2
  const dx = point.x - cx
  const dy = point.y - cy
  return {
    x: cx + dx * Math.cos(radians) - dy * Math.sin(radians),
    y: cy + dx * Math.sin(radians) + dy * Math.cos(radians),
  }
}

export function schematicPortPosition(node: DiagramNode, port: DevicePort): Point {
  const { x, y, width, height } = node.box
  const offset = Math.max(0, Math.min(1, port.offset))
  const point =
    port.side === 'top'
      ? { x: x + width * offset, y }
      : port.side === 'bottom'
        ? { x: x + width * offset, y: y + height }
        : port.side === 'left'
          ? { x, y: y + height * offset }
          : { x: x + width, y: y + height * offset }
  return rotatePoint(point, node.box, node.rotation)
}

function portLabelOffset(port: DevicePort): Point {
  switch (port.side) {
    case 'top':
      return { x: 0, y: -6 }
    case 'bottom':
      return { x: 0, y: 13 }
    case 'left':
      return { x: -6, y: 3 }
    case 'right':
      return { x: 6, y: 3 }
  }
}

function renderNode(node: DiagramNode): string[] {
  const { x, y, width, height } = node.box
  const rotation = node.rotation ?? 0
  const stroke = node.device?.itemKind === 'annotation' ? '#64748b' : '#1e293b'
  const fill = node.device?.itemKind === 'annotation' ? '#ffffff' : '#f8fafc'
  const dash = node.device?.itemKind === 'annotation' ? ' stroke-dasharray="5 4"' : ''
  // Per-device font overrides (Device.meta) apply to the delivery schematic too.
  const fontDevice = node.device ?? { meta: undefined }
  const tagFontSize = getDeviceFontSize(fontDevice, 'tag') ?? 13
  const nameFontSize = getDeviceFontSize(fontDevice, 'name') ?? 10.5
  const portFontSize = getDeviceFontSize(fontDevice, 'port') ?? 8.5
  const tagY = y + 10 + tagFontSize * (10 / 13)
  const nameY = tagY + nameFontSize * (17 / 10.5)
  const specY = nameY + 15
  const busY = specY + 15
  const out = [
    `<g data-entity-id="${esc(node.id)}" transform="rotate(${num(rotation)} ${num(x + width / 2)} ${num(y + height / 2)})">`,
    `<rect x="${num(x)}" y="${num(y)}" width="${num(width)}" height="${num(height)}" rx="3" fill="${fill}" stroke="${stroke}" stroke-width="1.6"${dash}/>`,
    `<text x="${num(x + width / 2)}" y="${num(tagY)}" text-anchor="middle" font-size="${num(tagFontSize)}" font-weight="700" fill="#0f172a">${esc(node.tag)}</text>`,
    `<text x="${num(x + width / 2)}" y="${num(nameY)}" text-anchor="middle" font-size="${num(nameFontSize)}" fill="#334155">${esc(node.name)}</text>`,
  ]
  if (node.device?.spec) {
    out.push(
      `<text x="${num(x + width / 2)}" y="${num(specY)}" text-anchor="middle" font-size="9" fill="#64748b">${esc(node.device.spec)}</text>`,
    )
  }
  if (node.bus) {
    out.push(
      `<text x="${num(x + width / 2)}" y="${num(busY)}" text-anchor="middle" font-size="9" fill="#64748b">${esc(node.bus.conductors.join(' / '))}</text>`,
    )
  }
  out.push('</g>')

  for (const port of node.ports) {
    const point = schematicPortPosition(node, port)
    const offset = portLabelOffset(port)
    const anchor = port.side === 'left' ? 'end' : port.side === 'right' ? 'start' : 'middle'
    out.push(
      `<circle cx="${num(point.x)}" cy="${num(point.y)}" r="3" fill="#ffffff" stroke="#0f172a" stroke-width="1.2" data-port-id="${esc(port.id)}"/>`,
      `<text x="${num(point.x + offset.x)}" y="${num(point.y + offset.y)}" text-anchor="${anchor}" font-size="${num(portFontSize)}" fill="#475569">${esc(port.label || port.id)}</text>`,
    )
  }
  return out
}

function wireEndpoints(doc: ElecanvsDocument, wire: Wire, nodes: Map<string, DiagramNode>) {
  const source = nodes.get(wire.source.deviceId)
  const target = nodes.get(wire.target.deviceId)
  const sourcePort = source?.ports.find((port) => port.id === wire.source.portId)
  const targetPort = target?.ports.find((port) => port.id === wire.target.portId)
  if (!source || !target || !sourcePort || !targetPort) return undefined
  return {
    source: schematicPortPosition(source, sourcePort),
    target: schematicPortPosition(target, targetPort),
  }
}

function wirePoints(doc: ElecanvsDocument, wire: Wire, nodes: Map<string, DiagramNode>): Point[] {
  const endpoints = wireEndpoints(doc, wire, nodes)
  if (!endpoints) return []
  if (wire.vertices && wire.vertices.length > 0) {
    return [endpoints.source, ...wire.vertices, endpoints.target]
  }
  if (endpoints.source.x === endpoints.target.x || endpoints.source.y === endpoints.target.y) {
    return [endpoints.source, endpoints.target]
  }
  return [endpoints.source, { x: endpoints.target.x, y: endpoints.source.y }, endpoints.target]
}

function sheetWires(doc: ElecanvsDocument, sheetId: string, nodes: DiagramNode[]): Wire[] {
  const nodeMap = new Map(nodes.map((node) => [node.id, node]))
  return doc.wires.filter((wire) => {
    const sourceNode = nodeMap.get(wire.source.deviceId)
    const targetNode = nodeMap.get(wire.target.deviceId)
    const sourceSheet = sourceNode?.device?.sheetId ?? sourceNode?.bus?.sheetId
    const targetSheet = targetNode?.device?.sheetId ?? targetNode?.bus?.sheetId
    return itemSheetId(doc, wire.sheetId ?? sourceSheet ?? targetSheet) === sheetId
  })
}

function pointsAttribute(points: Point[]): string {
  return points.map((point) => `${num(point.x)},${num(point.y)}`).join(' ')
}

function pathMiddle(points: Point[]): Point {
  if (points.length === 0) return { x: 0, y: 0 }
  const lengths = points.slice(1).map((point, index) => {
    const previous = points[index]
    return Math.hypot(point.x - previous.x, point.y - previous.y)
  })
  const total = lengths.reduce((sum, length) => sum + length, 0)
  let remaining = total / 2
  for (let index = 0; index < lengths.length; index += 1) {
    if (remaining <= lengths[index]) {
      const ratio = lengths[index] === 0 ? 0 : remaining / lengths[index]
      return {
        x: points[index].x + (points[index + 1].x - points[index].x) * ratio,
        y: points[index].y + (points[index + 1].y - points[index].y) * ratio,
      }
    }
    remaining -= lengths[index]
  }
  return points[points.length - 1]
}

function approximateTextWidth(text: string, fontSize: number): number {
  let units = 0
  for (const character of text) units += /[\u2e80-\u9fff\uff00-\uffef]/.test(character) ? 1 : 0.58
  return Math.max(fontSize, units * fontSize)
}

function renderWire(doc: ElecanvsDocument, wire: Wire, nodes: Map<string, DiagramNode>): string[] {
  const points = wirePoints(doc, wire, nodes)
  if (points.length < 2) return []
  const net = wire.netId ? doc.nets.find((candidate) => candidate.id === wire.netId) : undefined
  const color = wire.color ?? net?.color ?? '#334155'
  const label = wire.label || net?.name || wire.id
  const middle = pathMiddle(points)
  const labelWidth = approximateTextWidth(label, 11.5) + 8
  const markerStart = wire.arrowStart ? ' marker-start="url(#arrow-start)"' : ''
  const markerEnd = wire.arrowEnd ? ' marker-end="url(#arrow-end)"' : ''
  return [
    `<g data-wire-id="${esc(wire.id)}">`,
    `<polyline points="${pointsAttribute(points)}" fill="none" stroke="${esc(color)}" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"${markerStart}${markerEnd}/>`,
    `<rect x="${num(middle.x - labelWidth / 2)}" y="${num(middle.y - 10)}" width="${num(labelWidth)}" height="16" rx="2" fill="#ffffff" fill-opacity="0.92"/>`,
    `<text x="${num(middle.x)}" y="${num(middle.y + 1.5)}" text-anchor="middle" font-size="11.5" font-weight="600" fill="#0f172a" stroke="#ffffff" stroke-width="2.5" paint-order="stroke">${esc(label)}</text>`,
    '</g>',
  ]
}

function renderGroups(doc: ElecanvsDocument, sheetId: string): string[] {
  return (doc.groups ?? [])
    .filter((group) => itemSheetId(doc, group.sheetId) === sheetId)
    .map((group) => {
      const label = getGroupLabelLayout(group)
      const baseline = label.y + (label.lineHeight - label.fontSize) / 2 + label.fontSize * 0.82
      const textX = num(label.x + GROUP_LABEL_PADDING_X)
      const spans = label.lines
        .map(
          (line, index) =>
            `<tspan x="${textX}"${index === 0 ? '' : ` dy="${num(label.lineHeight)}"`}>${esc(line)}</tspan>`,
        )
        .join('')
      return `<g data-group-id="${esc(group.id)}"><rect x="${num(group.x)}" y="${num(group.y)}" width="${num(group.width)}" height="${num(group.height)}" rx="4" fill="none" stroke="${esc(group.color ?? '#94a3b8')}" stroke-width="1" stroke-dasharray="7 5"/><text x="${textX}" y="${num(baseline)}" font-size="${num(label.fontSize)}" font-weight="700" fill="${GROUP_LABEL_COLOR}">${spans}</text></g>`
    })
}

function renderReferences(doc: ElecanvsDocument, sheetId: string): string[] {
  return (doc.references ?? [])
    .filter((reference) => itemSheetId(doc, reference.sheetId) === sheetId)
    .map((reference) => {
      const { x, y, width, height } = reference
      return [
        `<g data-reference-id="${esc(reference.id)}">`,
        `<path d="M ${num(x)} ${num(y)} L ${num(x + width)} ${num(y + height / 2)} L ${num(x)} ${num(y + height)} Z" fill="#eff6ff" stroke="${esc(reference.color ?? '#2563eb')}" stroke-width="1.3"/>`,
        `<text x="${num(x + width + 7)}" y="${num(y + height / 2 + 4)}" font-size="10.5" fill="#1e3a8a">${esc(reference.signal)}${reference.targetRef ? ` → ${esc(reference.targetRef)}` : ''}</text>`,
        '</g>',
      ].join('')
    })
}

interface Bounds {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

function includePoint(bounds: Bounds, point: Point): void {
  bounds.minX = Math.min(bounds.minX, point.x)
  bounds.minY = Math.min(bounds.minY, point.y)
  bounds.maxX = Math.max(bounds.maxX, point.x)
  bounds.maxY = Math.max(bounds.maxY, point.y)
}

function renderBounds(doc: ElecanvsDocument, sheetId: string, nodes: DiagramNode[]): Bounds {
  const bounds: Bounds = {
    minX: Number.POSITIVE_INFINITY,
    minY: Number.POSITIVE_INFINITY,
    maxX: Number.NEGATIVE_INFINITY,
    maxY: Number.NEGATIVE_INFINITY,
  }
  const includeBox = (box: Box) => {
    includePoint(bounds, { x: box.x, y: box.y })
    includePoint(bounds, { x: box.x + box.width, y: box.y + box.height })
  }
  for (const node of nodes) {
    includeBox(node.box)
    for (const port of node.ports) includePoint(bounds, schematicPortPosition(node, port))
  }
  for (const group of doc.groups ?? []) {
    if (itemSheetId(doc, group.sheetId) === sheetId) includeBox(group)
  }
  for (const reference of doc.references ?? []) {
    if (itemSheetId(doc, reference.sheetId) === sheetId) includeBox(reference)
  }
  const nodeMap = new Map(nodes.map((node) => [node.id, node]))
  for (const wire of sheetWires(doc, sheetId, nodes)) {
    for (const point of wirePoints(doc, wire, nodeMap)) {
      includePoint(bounds, point)
    }
  }
  if (!Number.isFinite(bounds.minX)) return { minX: 0, minY: 0, maxX: 800, maxY: 600 }
  return bounds
}

/** Render one simplified, printable schematic page as a standalone SVG. */
export function renderSchematicSheetSvg(
  doc: ElecanvsDocument,
  sheet: Sheet,
  options: SchematicSvgOptions = {},
): string {
  const date = options.date ?? '1970-01-01'
  const ownedNodes = [
    ...doc.devices
      .filter((device) => itemSheetId(doc, device.sheetId) === sheet.id)
      .map(deviceNode),
    ...(doc.powerBuses ?? [])
      .filter((bus) => itemSheetId(doc, bus.sheetId) === sheet.id)
      .map(busNode),
  ]
  const nodeMap = new Map(ownedNodes.map((node) => [node.id, node]))
  const preliminaryNodes = [...nodeMap.values()]
  const wires = sheetWires(doc, sheet.id, preliminaryNodes)

  // Keep a cross-sheet wire's remote endpoint visible as a boundary node.
  for (const wire of wires) {
    for (const endpoint of [wire.source, wire.target]) {
      if (nodeMap.has(endpoint.deviceId)) continue
      const device = doc.devices.find((candidate) => candidate.id === endpoint.deviceId)
      const bus = doc.powerBuses?.find((candidate) => candidate.id === endpoint.deviceId)
      if (device) nodeMap.set(device.id, deviceNode(device))
      if (bus) nodeMap.set(bus.id, busNode(bus))
    }
  }
  const nodes = [...nodeMap.values()]
  const content = renderBounds(doc, sheet.id, nodes)
  const minX = content.minX - 56
  const minY = content.minY - 56
  const maxX = content.maxX + 96
  const footerY = content.maxY + 96
  const maxY = footerY + 42
  const paper = PAPER_MM[sheet.paperSize ?? 'A3']
  const title = `${doc.title} — ${sheet.name}`
  const lines = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${paper.width}mm" height="${paper.height}mm" viewBox="${num(minX)} ${num(minY)} ${num(maxX - minX)} ${num(maxY - minY)}" preserveAspectRatio="xMidYMid meet" role="img" aria-labelledby="schematic-title schematic-desc" font-family="-apple-system, 'PingFang SC', 'Microsoft YaHei', sans-serif">`,
    `<title id="schematic-title">${esc(title)}</title>`,
    `<desc id="schematic-desc">可打印电气接线图；设备框、端口、导线折线与标签。固定日期 ${esc(date)}。</desc>`,
    '<defs>',
    '<marker id="arrow-end" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#334155"/></marker>',
    '<marker id="arrow-start" viewBox="0 0 10 10" refX="1" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M 10 0 L 0 5 L 10 10 z" fill="#334155"/></marker>',
    '</defs>',
    `<rect x="${num(minX)}" y="${num(minY)}" width="${num(maxX - minX)}" height="${num(maxY - minY)}" fill="#ffffff"/>`,
    ...renderSvgZoneFrame({
      minX: minX + 8,
      minY: minY + 8,
      maxX: maxX - 8,
      maxY: maxY - 8,
      band: 14,
    }),
    `<text x="${num(minX + 28)}" y="${num(minY + 38)}" font-size="16" font-weight="700" fill="#0f172a">${esc(doc.title)}</text>`,
    `<text x="${num(maxX - 28)}" y="${num(minY + 38)}" text-anchor="end" font-size="11" fill="#475569">${esc(sheet.name)} · ${esc(sheet.folioNumber ?? sheet.id)}</text>`,
    ...renderGroups(doc, sheet.id),
    ...nodes.flatMap(renderNode),
    ...wires.flatMap((wire) => renderWire(doc, wire, nodeMap)),
    ...renderReferences(doc, sheet.id),
    `<rect x="${num(minX + 22)}" y="${num(footerY - 24)}" width="${num(maxX - minX - 44)}" height="44" fill="#ffffff" stroke="#0f172a" stroke-width="0.9"/>`,
    `<text x="${num(minX + 30)}" y="${num(footerY - 6)}" font-size="12" font-weight="700" fill="#0f172a">${esc(doc.metadata.project ?? doc.title)}</text>`,
    `<text x="${num(minX + 30)}" y="${num(footerY + 12)}" font-size="10" fill="#475569">图号 ${esc(sheet.folioNumber ?? sheet.id)} · 比例 ${esc(sheet.scale ?? 'NTS')} · 标准 ${esc(sheet.standard ?? doc.standard)} · 版本 ${esc(doc.metadata.revision ?? '-')}</text>`,
    `<text x="${num(maxX - 30)}" y="${num(footerY - 6)}" text-anchor="end" font-size="10" fill="#475569">日期 ${esc(date)}</text>`,
    `<text x="${num(maxX - 30)}" y="${num(footerY + 12)}" text-anchor="end" font-size="9" fill="#64748b">Generated by elecanvs delivery package</text>`,
    '</svg>',
  ]
  return lines.join('\n')
}

/** Render the first/default sheet under the stable `schematic.svg` name. */
export function renderSchematicSvg(
  doc: ElecanvsDocument,
  options: SchematicSvgOptions = {},
): string {
  return renderSchematicSheetSvg(doc, getDocumentSheets(doc)[0], options)
}
