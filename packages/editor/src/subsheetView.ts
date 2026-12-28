import {
  createId,
  ensureSubdiagramInterfaceDevices,
  filterDocumentBySheet,
  getDefaultSheetId,
  getDeviceFontSize,
  getDocumentSheets,
  resolveSubdiagramPortBindings,
  schematicPortPosition,
  type Device,
  type DevicePort,
  type ElecanvsDocument,
  type GroupBox,
  type Point,
  type PowerBus,
  type Wire,
  type WireEndpoint,
} from '@elecanvs/ir'
import {
  POWER_FLAG_HEIGHT,
  POWER_FLAG_WIDTH,
  applySymbolFontSize,
  buildPowerFlagSvgBody,
  getPowerFlagPreset,
  isBlockSymbol,
  isPowerFlagSymbolId,
  resolvePowerFlagText,
  resolveSymbol as defaultResolveSymbol,
  type SymbolDefinition,
} from '@elecanvs/symbols'
import { buildTerminalStripSvg } from '@elecanvs/terminal-plugin'
import {
  GENERIC_COMPONENT_SYMBOL_ID,
  buildGenericComponentSvgBody,
  getGenericMinPortSpacing,
  getGenericPortLabelFontSize,
  isGenericComponent,
} from './genericComponent.js'
import { renderRelayStripSvg, isRelayStripDevice } from './relayStrip.js'
import { buildVerticalBusbarSvgBody, isRailBusbarDevice } from './railBusbar.js'
import { getDefaultWireStrokeWidth, getWireColor, getWireStrokeWidth } from './wireStyle.js'
import { wrapNoteText } from './notePoint.js'
import { getVisibleDeviceLabelKinds, isDevicePortLabelsHidden } from './deviceLabelVisibility.js'

/** Built-in annotation device that embeds a live, read-only view of another sheet. */
export const SUBSHEET_VIEW_SYMBOL_ID = 'subsheet_view'
export const SUBSHEET_VIEW_DEFAULT_WIDTH = 560
export const SUBSHEET_VIEW_DEFAULT_HEIGHT = 340
export const SUBSHEET_VIEW_MIN_WIDTH = 240
export const SUBSHEET_VIEW_MIN_HEIGHT = 160

const VIEW_HEADER_HEIGHT = 30
const VIEW_FOOTER_HEIGHT = 20
const VIEW_CONTENT_PADDING = 10
const VIEW_CONTENT_PAD_PX = 32
const FONT_FAMILY =
  "-apple-system, 'PingFang SC', 'Microsoft YaHei', 'Noto Sans CJK SC', sans-serif"

export interface CreateSubsheetViewOptions {
  /** Sheet that hosts the embedded view. Defaults to the parent module's sheet. */
  hostSheetId?: string
  width?: number
  height?: number
  x?: number
  y?: number
  /** Optional graph-coordinate rectangle of the visible canvas area; auto-placement prefers spots inside it. */
  visibleArea?: { x: number; y: number; width: number; height: number }
  viewId?: string
  /** Create missing interface nodes inside the target sub-sheet before embedding (default true). */
  ensureInterfaces?: boolean
}

export interface CreateSubsheetViewResult {
  ok: boolean
  document: ElecanvsDocument
  viewDevice?: Device
  createdInterfaceIds: string[]
  message: string
}

export interface SubsheetViewRenderOptions {
  resolveSymbol?: (id: string) => SymbolDefinition | undefined
}

export function isSubsheetViewDevice(device: Pick<Device, 'symbolId'> | null | undefined): boolean {
  return device?.symbolId === SUBSHEET_VIEW_SYMBOL_ID
}

/** Target sub-sheet id of an embedded view (kept in childSheetId so sheet deletion cascades). */
export function getSubsheetViewTargetSheetId(device: Device): string {
  return device.childSheetId?.trim() ?? ''
}

export function getSubsheetViewParentDeviceId(device: Device): string | undefined {
  const value = device.meta?.parentDeviceId
  return typeof value === 'string' && value.trim() ? value : undefined
}

function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

function textUnits(text: string): number {
  let units = 0
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0
    units += code > 0x2e7f ? 1 : 0.56
  }
  return units
}

function truncateText(text: string, maxWidth: number, fontSize: number): string {
  if (!text) return ''
  const maxUnits = maxWidth / fontSize
  if (textUnits(text) <= maxUnits) return text
  let out = ''
  let units = 0
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0
    const w = code > 0x2e7f ? 1 : 0.56
    if (units + w > maxUnits - 1) break
    out += ch
    units += w
  }
  return `${out}…`
}

function portPoint(
  node: { box: { x: number; y: number; width: number; height: number }; rotation: number },
  port: DevicePort,
): Point {
  return schematicPortPosition(
    { box: node.box, rotation: node.rotation } as unknown as Parameters<
      typeof schematicPortPosition
    >[0],
    port,
  )
}

function deviceNode(device: Device) {
  return {
    id: device.id,
    box: { x: device.x, y: device.y, width: device.width, height: device.height },
    rotation: device.rotation ?? 0,
    ports: device.ports,
    device,
  }
}

function busNode(bus: PowerBus) {
  return {
    id: bus.id,
    box: { x: bus.x, y: bus.y, width: bus.width, height: bus.height },
    rotation: 0,
    ports: bus.ports ?? [],
  }
}

interface EmbeddedNode {
  id: string
  box: { x: number; y: number; width: number; height: number }
  rotation: number
  ports: DevicePort[]
  device?: Device
  bus?: PowerBus
}

interface EmbeddedBounds {
  minX: number
  minY: number
  maxX: number
  maxY: number
  width: number
  height: number
}

/** Bounding box of everything drawn on a (filtered) sheet, in drawing coordinates. */
export function getEmbeddedContentBounds(doc: ElecanvsDocument): EmbeddedBounds | null {
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  const add = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return
    if (x < minX) minX = x
    if (y < minY) minY = y
    if (x > maxX) maxX = x
    if (y > maxY) maxY = y
  }
  const addRotatedRect = (x: number, y: number, width: number, height: number, rotation = 0) => {
    if (!rotation) {
      add(x, y)
      add(x + width, y + height)
      return
    }
    const radians = (rotation * Math.PI) / 180
    const cos = Math.cos(radians)
    const sin = Math.sin(radians)
    const cx = x + width / 2
    const cy = y + height / 2
    for (const [px, py] of [
      [x, y],
      [x + width, y],
      [x, y + height],
      [x + width, y + height],
    ]) {
      const dx = px - cx
      const dy = py - cy
      add(cx + dx * cos - dy * sin, cy + dx * sin + dy * cos)
    }
  }
  for (const device of doc.devices) {
    addRotatedRect(device.x, device.y, device.width, device.height, device.rotation)
  }
  for (const bus of doc.powerBuses ?? []) {
    add(bus.x, bus.y)
    add(bus.x + bus.width, bus.y + bus.height)
  }
  for (const group of doc.groups ?? []) {
    add(group.x, group.y)
    add(group.x + group.width, group.y + group.height)
  }
  for (const reference of doc.references ?? []) {
    add(reference.x, reference.y)
    add(reference.x + reference.width, reference.y + reference.height)
  }
  for (const wire of doc.wires ?? []) {
    for (const vertex of wire.vertices ?? []) add(vertex.x, vertex.y)
  }
  if (!Number.isFinite(minX) || !Number.isFinite(minY)) return null
  return {
    minX,
    minY,
    maxX,
    maxY,
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY),
  }
}

function rectanglesOverlap(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
  margin: number,
): boolean {
  return (
    a.x < b.x + b.width + margin &&
    a.x + a.width + margin > b.x &&
    a.y < b.y + b.height + margin &&
    a.y + a.height + margin > b.y
  )
}

function findFreeViewPosition(
  doc: ElecanvsDocument,
  hostSheetId: string,
  parent: Device,
  width: number,
  height: number,
  visibleArea?: { x: number; y: number; width: number; height: number },
): { x: number; y: number } {
  const defaultSheetId = getDefaultSheetId(doc)
  const occupied: Array<{ x: number; y: number; width: number; height: number }> = []
  for (const device of doc.devices) {
    if ((device.sheetId?.trim() || defaultSheetId) !== hostSheetId) continue
    occupied.push(device)
  }
  for (const group of doc.groups ?? []) {
    if ((group.sheetId?.trim() || defaultSheetId) !== hostSheetId) continue
    occupied.push(group)
  }
  for (const bus of doc.powerBuses ?? []) {
    if ((bus.sheetId?.trim() || defaultSheetId) !== hostSheetId) continue
    occupied.push(bus)
  }
  for (const reference of doc.references ?? []) {
    if ((reference.sheetId?.trim() || defaultSheetId) !== hostSheetId) continue
    occupied.push(reference)
  }
  const margin = 24
  const isFree = (x: number, y: number) => {
    const rect = { x, y, width, height }
    return !occupied.some((item) => rectanglesOverlap(rect, item, margin))
  }
  const candidates: Array<{ x: number; y: number }> = [
    { x: parent.x + parent.width + 80, y: parent.y },
    { x: parent.x, y: parent.y + parent.height + 80 },
    { x: parent.x - width - 80, y: parent.y },
    { x: parent.x, y: parent.y - height - 80 },
  ]
  const isVisible = (x: number, y: number) => {
    if (!visibleArea || visibleArea.width <= 0 || visibleArea.height <= 0) return false
    const pad = 8
    return (
      x >= visibleArea.x + pad &&
      y >= visibleArea.y + pad &&
      x + width <= visibleArea.x + visibleArea.width - pad &&
      y + height <= visibleArea.y + visibleArea.height - pad
    )
  }
  // Prefer a spot that is both free and actually visible on screen (the right side
  // of the canvas is covered by the inspector panel, so a plain right-of-parent
  // placement can hide the newly created view behind it).
  const clampToVisible = (candidate: { x: number; y: number }) => {
    if (!visibleArea) return candidate
    const pad = 8
    const maxX = visibleArea.x + visibleArea.width - width - pad
    const maxY = visibleArea.y + visibleArea.height - height - pad
    return {
      x: Math.min(Math.max(candidate.x, visibleArea.x + pad), maxX),
      y: Math.min(Math.max(candidate.y, visibleArea.y + pad), maxY),
    }
  }
  for (const candidate of candidates) {
    const placed = clampToVisible(candidate)
    if (isVisible(placed.x, placed.y) && isFree(placed.x, placed.y)) {
      return { x: Math.round(placed.x), y: Math.round(placed.y) }
    }
  }
  // Scan inside the visible viewport first so the view lands where the user can see it.
  if (visibleArea && visibleArea.width > width + 16 && visibleArea.height > height + 16) {
    const startX = Math.round(visibleArea.x + 8)
    const startY = Math.round(visibleArea.y + 8)
    const endX = Math.round(visibleArea.x + visibleArea.width - width - 8)
    const endY = Math.round(visibleArea.y + visibleArea.height - height - 8)
    for (let y = startY; y <= endY; y += 40) {
      for (let x = startX; x <= endX; x += 40) {
        if (isFree(x, y)) return { x, y }
      }
    }
  }
  for (const candidate of candidates) {
    if (candidate.x >= 40 && candidate.y >= 40 && isFree(candidate.x, candidate.y)) {
      return { x: Math.round(candidate.x), y: Math.round(candidate.y) }
    }
  }
  // Fall back to a coarse grid scan so a view is never dropped onto an existing item.
  for (let y = 80; y <= 1800; y += 60) {
    for (let x = 80; x <= 2400; x += 60) {
      if (isFree(x, y)) return { x, y }
    }
  }
  return {
    x: Math.round(parent.x + parent.width + 80),
    y: Math.round(parent.y + parent.height + 80),
  }
}

function nextViewTag(doc: ElecanvsDocument): string {
  const tags = new Set(doc.devices.map((device) => device.tag))
  let index = 1
  while (tags.has(`IV${index}`)) index += 1
  return `IV${index}`
}

/**
 * Create an embedded view of the parent module's internal sub-sheet on `hostSheetId`
 * (defaults to the same sheet as the parent module, so parent and internal drawing
 * can be printed on one page). Missing interface nodes are created inside the sub-sheet
 * first, so the view can always highlight the parent's ports.
 */
export function createSubsheetView(
  doc: ElecanvsDocument,
  parentDeviceId: string,
  options: CreateSubsheetViewOptions = {},
): CreateSubsheetViewResult {
  const parent = doc.devices.find((device) => device.id === parentDeviceId)
  if (!parent) {
    return {
      ok: false,
      document: doc,
      createdInterfaceIds: [],
      message: '找不到父模块，无法创建内部图',
    }
  }
  const targetSheetId = parent.childSheetId?.trim()
  if (!targetSheetId) {
    return {
      ok: false,
      document: doc,
      createdInterfaceIds: [],
      message: '该模块还没有内部子图，请先点击「生成内部子图」',
    }
  }
  const sheets = getDocumentSheets(doc)
  const targetSheet = sheets.find((sheet) => sheet.id === targetSheetId)
  if (!targetSheet) {
    return { ok: false, document: doc, createdInterfaceIds: [], message: '目标子图不存在' }
  }
  const hostSheetId =
    options.hostSheetId?.trim() || parent.sheetId?.trim() || getDefaultSheetId(doc)
  if (!sheets.some((sheet) => sheet.id === hostSheetId)) {
    return { ok: false, document: doc, createdInterfaceIds: [], message: '宿主图纸不存在' }
  }

  let working = doc
  let createdInterfaceIds: string[] = []
  if (options.ensureInterfaces !== false) {
    const ensured = ensureSubdiagramInterfaceDevices(doc, parent.id)
    if (!ensured.ok) {
      return { ok: false, document: doc, createdInterfaceIds: [], message: ensured.message }
    }
    working = ensured.document
    createdInterfaceIds = ensured.created.map((item) => item.deviceId)
  }

  const childDoc = filterDocumentBySheet(working, targetSheetId, {
    includeCrossSheetBoundary: false,
  })
  const bounds = getEmbeddedContentBounds(childDoc)
  let width = options.width
  let height = options.height
  if (width === undefined || height === undefined) {
    if (bounds) {
      const computedWidth = clamp(Math.round(bounds.width + 40), 420, 680)
      const innerWidth = computedWidth - 24
      const innerHeight = Math.round((innerWidth * bounds.height) / bounds.width)
      if (width === undefined) width = computedWidth
      if (height === undefined) height = clamp(innerHeight + VIEW_HEADER_HEIGHT + 24 + 22, 240, 760)
    } else {
      if (width === undefined) width = SUBSHEET_VIEW_DEFAULT_WIDTH
      if (height === undefined) height = SUBSHEET_VIEW_DEFAULT_HEIGHT
    }
  }
  width = Math.max(SUBSHEET_VIEW_MIN_WIDTH, Math.round(width))
  height = Math.max(SUBSHEET_VIEW_MIN_HEIGHT, Math.round(height))

  const position =
    options.x !== undefined && options.y !== undefined
      ? { x: Math.round(options.x), y: Math.round(options.y) }
      : findFreeViewPosition(working, hostSheetId, parent, width, height, options.visibleArea)

  const tag = nextViewTag(working)
  const view: Device = {
    id: options.viewId ?? createId('view'),
    tag,
    symbolId: SUBSHEET_VIEW_SYMBOL_ID,
    name: `${parent.tag} · 内部图`,
    category: '内嵌内部图',
    location: parent.location ?? '图纸标注',
    spec: '',
    x: position.x,
    y: position.y,
    width,
    height,
    itemKind: 'annotation',
    ports: [],
    sheetId: hostSheetId,
    childSheetId: targetSheetId,
    meta: { parentDeviceId: parent.id },
  }
  const nextDoc: ElecanvsDocument = {
    ...working,
    devices: [...working.devices, view],
  }
  const interfaceNote =
    createdInterfaceIds.length > 0 ? `，并补齐了 ${createdInterfaceIds.length} 个接口节点` : ''
  return {
    ok: true,
    document: nextDoc,
    viewDevice: view,
    createdInterfaceIds,
    message: `已创建内嵌内部图 ${tag}${interfaceNote}`,
  }
}

export interface ConvertSubsheetViewResult {
  ok: boolean
  document: ElecanvsDocument
  device?: Device
  message: string
}

function oppositeSubsheetSide(side: DevicePort['side']): DevicePort['side'] {
  if (side === 'left') return 'right'
  if (side === 'right') return 'left'
  if (side === 'top') return 'bottom'
  return 'top'
}

function nextSubsheetComponentTag(doc: ElecanvsDocument, preferred?: string): string {
  const used = new Set(doc.devices.map((device) => device.tag))
  const match = preferred ? /^(.*?)(\d+)$/.exec(preferred) : null
  const base = match && match[1] ? match[1] : 'K'
  let index = 1
  while (used.has(`${base}${index}`)) index += 1
  return `${base}${index}`
}

/**
 * Turn an embedded sub-sheet view into a real hierarchical component. The new
 * generic_component keeps the view's position/size and child sheet link, carries
 * the same ports as its source module (or derives ports from the child interface
 * nodes when the source module is gone), and can be wired, copied and drilled into.
 */
export function convertSubsheetViewToComponent(
  doc: ElecanvsDocument,
  viewDeviceId: string,
): ConvertSubsheetViewResult {
  const view = doc.devices.find((device) => device.id === viewDeviceId)
  if (!view || !isSubsheetViewDevice(view)) {
    return { ok: false, document: doc, message: '未找到要转换的内嵌内部图。' }
  }
  const targetSheetId = view.childSheetId?.trim()
  const sheets = getDocumentSheets(doc)
  if (!targetSheetId || !sheets.some((sheet) => sheet.id === targetSheetId)) {
    return {
      ok: false,
      document: doc,
      message: '内嵌内部图尚未关联有效的目标子图，无法转换为元件。',
    }
  }
  const parentId = getSubsheetViewParentDeviceId(view)
  let working = doc
  let parent = parentId ? working.devices.find((device) => device.id === parentId) : undefined
  if (parent) {
    const ensured = ensureSubdiagramInterfaceDevices(working, parent.id)
    if (ensured.ok) {
      working = ensured.document
      parent = working.devices.find((device) => device.id === parentId)
    }
  }

  let ports: DevicePort[]
  if (parent && parent.ports.length > 0) {
    ports = parent.ports.map((port) => ({ ...port }))
  } else {
    const childInterfaces = working.devices.filter(
      (device) =>
        device.meta?.sheetInterface === true &&
        device.childSheetId === undefined &&
        (device.sheetId ?? getDefaultSheetId(working)) === targetSheetId &&
        typeof device.meta?.interfacePortId === 'string' &&
        (!parentId || device.meta?.parentDeviceId === parentId),
    )
    const derived: DevicePort[] = []
    for (const device of childInterfaces) {
      const portId = String(device.meta?.interfacePortId ?? '').trim()
      const interfacePort = device.ports[0]
      if (!portId || !interfacePort || derived.some((item) => item.id === portId)) continue
      derived.push({
        id: portId,
        label: interfacePort.label || device.name,
        side: oppositeSubsheetSide(interfacePort.side),
        offset: 0.5,
        electricalType: 'generic',
        optional: true,
      })
    }
    ports = derived
  }

  const meta: Record<string, string | number | boolean> = {
    genericMinPortSpacing: getGenericMinPortSpacing(parent ?? { meta: undefined }),
    genericPortLabelFontSize: getGenericPortLabelFontSize(parent ?? { meta: undefined }),
  }
  if (parentId) meta.subsheetSourceDeviceId = parentId

  const hostSheetId = view.sheetId ?? getDefaultSheetId(working)
  const component: Device = {
    id: createId('dev_subsheet_component'),
    tag: nextSubsheetComponentTag(
      { ...working, devices: working.devices.filter((device) => device.id !== view.id) },
      parent?.tag,
    ),
    symbolId: GENERIC_COMPONENT_SYMBOL_ID,
    name: parent?.name || view.name || '子图元件',
    category: parent?.category || 'subsystem',
    location: parent?.location ?? '图纸',
    spec: parent?.spec ?? '',
    x: view.x,
    y: view.y,
    width: view.width,
    height: view.height,
    sheetId: hostSheetId,
    childSheetId: targetSheetId,
    itemKind: 'electrical',
    ports,
    meta,
  }
  const devices = working.devices.filter((device) => device.id !== view.id).concat(component)
  const groups = (working.groups ?? [])
    .map((group) => ({
      ...group,
      memberIds: (group.memberIds ?? []).filter((memberId) => memberId !== view.id),
    }))
    .filter((group) => (group.memberIds ?? []).length > 0)
  return {
    ok: true,
    document: { ...working, devices, groups },
    device: component,
    message: `已将内嵌内部图 ${view.tag} 转换为子图元件 ${component.tag}（${ports.length} 个端口）`,
  }
}

interface ResolvedWirePath {
  points: Point[]
  sourcePort: DevicePort
}

function resolveEndpoint(
  nodes: Map<string, EmbeddedNode>,
  endpoint: WireEndpoint,
): { node: EmbeddedNode; port: DevicePort; point: Point } | undefined {
  const node = nodes.get(endpoint.deviceId)
  if (!node) return undefined
  const port = node.ports.find((candidate) => candidate.id === endpoint.portId)
  if (!port) return undefined
  return { node, port, point: portPoint(node, port) }
}

function resolveWirePath(
  nodes: Map<string, EmbeddedNode>,
  wire: Wire,
): ResolvedWirePath | undefined {
  const source = resolveEndpoint(nodes, wire.source)
  const target = resolveEndpoint(nodes, wire.target)
  if (!source || !target) return undefined
  if (wire.vertices && wire.vertices.length > 0) {
    return { points: [source.point, ...wire.vertices, target.point], sourcePort: source.port }
  }
  if (source.point.x === target.point.x || source.point.y === target.point.y) {
    return { points: [source.point, target.point], sourcePort: source.port }
  }
  const horizontalFirst = source.port.side === 'left' || source.port.side === 'right'
  const elbow = horizontalFirst
    ? { x: target.point.x, y: source.point.y }
    : { x: source.point.x, y: target.point.y }
  return { points: [source.point, elbow, target.point], sourcePort: source.port }
}

function pointAlongPolyline(points: Point[], ratio: number): Point {
  if (points.length === 0) return { x: 0, y: 0 }
  const segments: Array<{ a: Point; b: Point; length: number }> = []
  let total = 0
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1]
    const b = points[i]
    const length = Math.hypot(b.x - a.x, b.y - a.y)
    segments.push({ a, b, length })
    total += length
  }
  if (total === 0) return points[0]
  let remaining = total * clamp(ratio, 0, 1)
  for (const segment of segments) {
    if (remaining <= segment.length || segment === segments[segments.length - 1]) {
      const t = segment.length === 0 ? 0 : clamp(remaining / segment.length, 0, 1)
      return {
        x: segment.a.x + (segment.b.x - segment.a.x) * t,
        y: segment.a.y + (segment.b.y - segment.a.y) * t,
      }
    }
    remaining -= segment.length
  }
  return points[points.length - 1]
}

function renderTextAnnotation(device: Device): string {
  const fontSize = Number.isFinite(Number(device.meta?.fontSize))
    ? clamp(Number(device.meta?.fontSize), 6, 48)
    : 14
  const color = typeof device.meta?.color === 'string' ? device.meta.color : '#334155'
  const showBackground = device.meta?.showBackground === true
  const maxWidth = Math.max(40, device.width - 16)
  const lines = wrapNoteText(device.name || device.tag || '', maxWidth, fontSize)
  const lineHeight = fontSize * 1.35
  const totalHeight = Math.max(1, lines.length) * lineHeight
  const startY = device.y + Math.max(8, (device.height - totalHeight) / 2)
  const cx = device.x + device.width / 2
  const out: string[] = []
  if (showBackground) {
    out.push(
      `<rect x="${device.x}" y="${device.y}" width="${device.width}" height="${device.height}" rx="6" fill="#ffffff" fill-opacity="0.96" stroke="#cbd5e1" stroke-width="1"/>`,
    )
  }
  lines.forEach((line, index) => {
    if (!line) return
    out.push(
      `<text x="${cx.toFixed(2)}" y="${(startY + index * lineHeight + fontSize * 0.78).toFixed(2)}" text-anchor="middle" font-size="${fontSize}" font-weight="500" fill="${esc(color)}" font-family="${FONT_FAMILY}" xml:space="preserve">${esc(line)}</text>`,
    )
  })
  return out.join('')
}

function renderGroupBox(group: GroupBox, isDeviceBox: boolean): string {
  const color = group.color ?? '#94a3b8'
  const dash = isDeviceBox ? '5 4' : '6 4'
  const label = group.label || ''
  const out: string[] = []
  out.push(
    `<rect x="${group.x}" y="${group.y}" width="${group.width}" height="${group.height}" rx="8" fill="${esc(color)}" fill-opacity="0.035" stroke="${esc(color)}" stroke-width="1.3" stroke-dasharray="${dash}"/>`,
  )
  if (label) {
    out.push(
      `<text x="${(group.x + 8).toFixed(2)}" y="${(group.y - 5).toFixed(2)}" font-size="10" font-weight="600" fill="${esc(color)}" font-family="${FONT_FAMILY}">${esc(label)}</text>`,
    )
  }
  return out.join('')
}

function renderBus(bus: PowerBus): string {
  const color = bus.color ?? '#f59e0b'
  const out: string[] = []
  out.push(
    `<rect x="${bus.x}" y="${bus.y}" width="${bus.width}" height="${bus.height}" rx="4" fill="#fff7ed" fill-opacity="0.7" stroke="${esc(color)}" stroke-width="1.4"/>`,
  )
  out.push(
    `<text x="${(bus.x + 6).toFixed(2)}" y="${(bus.y + 12).toFixed(2)}" font-size="9.5" font-weight="700" fill="#9a3412" font-family="${FONT_FAMILY}">${esc(bus.tag)} ${esc(bus.name)}</text>`,
  )
  const conductors = (bus.conductors ?? []).slice(0, 8).join(' / ')
  if (conductors) {
    out.push(
      `<text x="${(bus.x + 6).toFixed(2)}" y="${(bus.y + 24).toFixed(2)}" font-size="8.5" fill="#9a3412" font-family="${FONT_FAMILY}">${esc(conductors)}</text>`,
    )
  }
  for (const port of bus.ports ?? []) {
    const point = portPoint(busNode(bus), port)
    out.push(
      `<circle cx="${point.x.toFixed(2)}" cy="${point.y.toFixed(2)}" r="2.6" fill="#ffffff" stroke="${esc(color)}" stroke-width="1.2"/>`,
    )
  }
  return out.join('')
}

function renderReference(reference: {
  x: number
  y: number
  width: number
  height: number
  signal?: string
  targetSheetId?: string
  color?: string
}): string {
  const color = reference.color ?? '#0891b2'
  const cx = reference.x + reference.width / 2
  const cy = reference.y + reference.height / 2
  const out: string[] = []
  out.push(
    `<rect x="${reference.x}" y="${reference.y}" width="${reference.width}" height="${reference.height}" rx="6" fill="#ecfeff" stroke="${esc(color)}" stroke-width="1.3"/>`,
  )
  if (reference.signal) {
    out.push(
      `<text x="${cx.toFixed(2)}" y="${(cy - 1).toFixed(2)}" text-anchor="middle" font-size="10" font-weight="700" fill="#0e7490" font-family="${FONT_FAMILY}">${esc(truncateText(reference.signal, reference.width - 12, 10))}</text>`,
    )
  }
  if (reference.targetSheetId) {
    out.push(
      `<text x="${cx.toFixed(2)}" y="${(cy + 11).toFixed(2)}" text-anchor="middle" font-size="8" fill="#0e7490" font-family="${FONT_FAMILY}">→ ${esc(reference.targetSheetId)}</text>`,
    )
  }
  return out.join('')
}

function renderPortMarkers(
  device: Device,
  node: ReturnType<typeof deviceNode>,
  options: { inside: boolean; fontSize: number },
): string {
  const out: string[] = []
  const labelsHidden = isPowerFlagSymbolId(device.symbolId) || isDevicePortLabelsHidden(device)
  const fontSize = options.fontSize
  for (const port of device.ports) {
    const point = portPoint(node, port)
    if (port.disabled) {
      out.push(
        `<path d="M ${(point.x - 3.2).toFixed(2)} ${(point.y - 3.2).toFixed(2)} L ${(point.x + 3.2).toFixed(2)} ${(point.y + 3.2).toFixed(2)} M ${(point.x + 3.2).toFixed(2)} ${(point.y - 3.2).toFixed(2)} L ${(point.x - 3.2).toFixed(2)} ${(point.y + 3.2).toFixed(2)}" stroke="#dc2626" stroke-width="1.5" stroke-linecap="round" fill="none"/>`,
      )
      continue
    }
    out.push(
      `<circle cx="${point.x.toFixed(2)}" cy="${point.y.toFixed(2)}" r="3" fill="#ffffff" stroke="#2563eb" stroke-width="1.2"/>`,
    )
    const label = port.label || port.id
    if (labelsHidden || !label) continue
    let x = point.x
    let y: number
    let anchor: 'start' | 'middle' | 'end' = 'middle'
    if (port.side === 'left') {
      x = options.inside ? point.x + 8 : point.x - 8
      y = point.y + fontSize * 0.36
      anchor = options.inside ? 'start' : 'end'
    } else if (port.side === 'right') {
      x = options.inside ? point.x - 8 : point.x + 8
      y = point.y + fontSize * 0.36
      anchor = options.inside ? 'end' : 'start'
    } else if (port.side === 'top') {
      y = options.inside ? point.y + fontSize + 3 : point.y - 6
    } else {
      y = options.inside ? point.y - 6 : point.y + fontSize + 3
    }
    out.push(
      `<text x="${x.toFixed(2)}" y="${y.toFixed(2)}" text-anchor="${anchor}" font-size="${fontSize}" font-weight="600" fill="#1e3a8a" font-family="${FONT_FAMILY}" pointer-events="none">${esc(label)}</text>`,
    )
  }
  return out.join('')
}

function renderDevice(
  doc: ElecanvsDocument,
  device: Device,
  resolve: (id: string) => SymbolDefinition | undefined,
): string {
  if (isSubsheetViewDevice(device)) {
    // Nested embedded views are drawn as a compact placeholder to avoid recursion.
    const targetSheet = getDocumentSheets(doc).find(
      (sheet) => sheet.id === getSubsheetViewTargetSheetId(device),
    )
    const cx = device.x + device.width / 2
    const cy = device.y + device.height / 2
    return [
      `<rect x="${device.x}" y="${device.y}" width="${device.width}" height="${device.height}" rx="8" fill="#eef2ff" stroke="#818cf8" stroke-width="1.2" stroke-dasharray="5 3"/>`,
      `<text x="${cx.toFixed(2)}" y="${(cy - 4).toFixed(2)}" text-anchor="middle" font-size="11" font-weight="700" fill="#4338ca" font-family="${FONT_FAMILY}">内部图 · ${esc(device.tag)}</text>`,
      `<text x="${cx.toFixed(2)}" y="${(cy + 11).toFixed(2)}" text-anchor="middle" font-size="8.5" fill="#6366f1" font-family="${FONT_FAMILY}">${esc(
        truncateText(
          targetSheet ? `${targetSheet.id} ${targetSheet.name}` : '未关联子图',
          device.width - 12,
          8.5,
        ),
      )}</text>`,
    ].join('')
  }
  if (device.symbolId === 'text_annotation') return renderTextAnnotation(device)
  if (device.symbolId === 'note_point') {
    return `<svg x="${device.x}" y="${device.y}" width="${device.width}" height="${device.height}" viewBox="0 0 ${device.width} ${device.height}" overflow="visible">${renderNotePointBody(device)}</svg>`
  }
  if (device.symbolId === 'group_box') {
    return renderGroupBox(
      {
        id: device.id,
        label: typeof device.meta?.label === 'string' ? device.meta.label : device.name,
        x: device.x,
        y: device.y,
        width: device.width,
        height: device.height,
        color: typeof device.meta?.color === 'string' ? device.meta.color : undefined,
      },
      true,
    )
  }

  const isTerminalStrip =
    device.symbolId === 'terminal_block' || device.symbolId === 'terminal_strip'
  const isRelayStrip = isRelayStripDevice(device)
  const isGeneric = isGenericComponent(device)
  const isPowerFlag = isPowerFlagSymbolId(device.symbolId)
  const node = deviceNode(device)
  const out: string[] = []
  const rotation = device.rotation ?? 0
  const rotateOpen =
    rotation !== 0
      ? `<g transform="rotate(${rotation} ${(device.x + device.width / 2).toFixed(2)} ${(device.y + device.height / 2).toFixed(2)})">`
      : ''
  const rotateClose = rotation !== 0 ? '</g>' : ''
  out.push(rotateOpen)

  if (device.meta?.sheetInterface === true) {
    // Interface nodes are compact terminals, not scaled-down terminal blocks:
    // show their parent port label clearly so the embedded diagram is readable.
    const port = device.ports.find((item) => !item.disabled) ?? device.ports[0]
    const label = port?.label || port?.id || device.name
    const cx = device.x + device.width / 2
    const cy = device.y + device.height / 2
    out.push(
      `<rect x="${device.x}" y="${device.y}" width="${device.width}" height="${device.height}" rx="7" fill="#ecfeff" stroke="#0d9488" stroke-width="1.6"/>`,
      `<text x="${cx.toFixed(2)}" y="${(cy + Math.min(4.2, device.height * 0.1)).toFixed(2)}" text-anchor="middle" font-size="${Math.min(10, Math.max(7, device.width * 0.28))}" font-weight="700" fill="#0f766e" font-family="${FONT_FAMILY}">${esc(truncateText(label, device.width - 8, 9))}</text>`,
    )
    out.push(renderPortMarkers(device, node, { inside: true, fontSize: 8.5 }))
    // A small tag below the node keeps identity without colliding with the label.
    out.push(
      `<text x="${cx.toFixed(2)}" y="${(device.y + device.height + 10).toFixed(2)}" text-anchor="middle" font-size="7.5" fill="#64748b" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">${esc(device.tag)}</text>`,
    )
    out.push(rotateClose)
    return out.join('')
  }

  if (isTerminalStrip && device.ports.length >= 2) {
    const svg = buildTerminalStripSvg(device)
    const inner = svg.replace(/^<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '')
    out.push(
      `<svg x="${device.x}" y="${device.y}" width="${device.width}" height="${device.height}" viewBox="0 0 ${device.width} ${device.height}">${inner}</svg>`,
    )
  } else if (isRelayStrip) {
    const svg = renderRelayStripSvg(device)
    const inner = svg.replace(/^<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '')
    out.push(
      `<svg x="${device.x}" y="${device.y}" width="${device.width}" height="${device.height}" viewBox="0 0 ${device.width} ${device.height}">${inner}</svg>`,
    )
  } else if (isGeneric) {
    out.push(
      `<svg x="${device.x}" y="${device.y}" width="${device.width}" height="${device.height}" viewBox="0 0 ${device.width} ${device.height}">${buildGenericComponentSvgBody(device)}</svg>`,
    )
  } else if (isRailBusbarDevice(device)) {
    out.push(
      `<svg x="${device.x}" y="${device.y}" width="${device.width}" height="${device.height}" viewBox="0 0 ${device.width} ${device.height}">${buildVerticalBusbarSvgBody(device)}</svg>`,
    )
  } else if (isPowerFlag) {
    const preset = getPowerFlagPreset(device.symbolId)
    const body = buildPowerFlagSvgBody(
      resolvePowerFlagText(device),
      preset?.color ?? '#334155',
      getDeviceFontSize(device, 'symbol'),
    )
    out.push(
      `<svg x="${device.x}" y="${device.y}" width="${device.width}" height="${device.height}" viewBox="0 0 ${POWER_FLAG_WIDTH} ${POWER_FLAG_HEIGHT}">${body}</svg>`,
    )
  } else {
    const symbol = resolve(device.symbolId)
    if (symbol) {
      const symbolFontSize = getDeviceFontSize(device, 'symbol')
      const body =
        symbolFontSize !== undefined
          ? applySymbolFontSize(symbol.svgBody, symbolFontSize)
          : symbol.svgBody
      out.push(
        `<svg x="${device.x}" y="${device.y}" width="${device.width}" height="${device.height}" viewBox="0 0 ${symbol.width} ${symbol.height}">${body}</svg>`,
      )
    } else {
      out.push(
        `<rect x="${device.x}" y="${device.y}" width="${device.width}" height="${device.height}" rx="4" fill="#f8fafc" stroke="#94a3b8" stroke-width="1.2" stroke-dasharray="4 3"/>`,
        `<text x="${(device.x + device.width / 2).toFixed(2)}" y="${(device.y + device.height / 2 + 4).toFixed(2)}" text-anchor="middle" font-size="10" fill="#475569" font-family="${FONT_FAMILY}">${esc(device.tag)}</text>`,
      )
    }
  }

  // Port anchors and their labels (mirrors the canvas pin-name rendering).
  const resolvedSymbol = resolve(device.symbolId)
  const portLabelsInside =
    isTerminalStrip || isGeneric || Boolean(resolvedSymbol && isBlockSymbol(resolvedSymbol))
  const portFontSize =
    (isGeneric ? undefined : getDeviceFontSize(device, 'port')) ??
    (isTerminalStrip && device.ports.length >= 2
      ? 7.5
      : isGeneric
        ? getGenericPortLabelFontSize(device)
        : 8.5)
  out.push(renderPortMarkers(device, node, { inside: portLabelsInside, fontSize: portFontSize }))

  // External tag / name labels mirror the canvas. Annotations and power flags
  // return no label kinds, so they are skipped automatically.
  const labelKinds = getVisibleDeviceLabelKinds(device)
  const cx = device.x + device.width / 2
  const hasTopPorts = device.ports.some((port) => port.side === 'top' && !port.disabled)
  const hasBottomPorts = device.ports.some((port) => port.side === 'bottom' && !port.disabled)
  if (labelKinds.includes('tag') && device.tag) {
    const tagFontSize = getDeviceFontSize(device, 'tag') ?? 10
    const tagY = device.y - (hasTopPorts ? 24 : 6) - Math.max(0, tagFontSize - 10)
    out.push(
      `<text x="${cx.toFixed(2)}" y="${tagY.toFixed(2)}" text-anchor="middle" font-size="${tagFontSize}" font-weight="700" fill="#0f172a" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">${esc(device.tag)}</text>`,
    )
  }
  if (labelKinds.includes('name') && device.name) {
    const nameFontSize = getDeviceFontSize(device, 'name') ?? 8.5
    const nameY =
      device.y + device.height + (hasBottomPorts ? 24 : 12) + Math.max(0, nameFontSize - 8.5)
    out.push(
      `<text x="${cx.toFixed(2)}" y="${nameY.toFixed(2)}" text-anchor="middle" font-size="${nameFontSize}" fill="#475569" font-family="${FONT_FAMILY}">${esc(truncateText(device.name, device.width + 36, nameFontSize))}</text>`,
    )
  }
  out.push(rotateClose)
  return out.join('')
}

/** Body-only note point markup (reuses wrapNoteText for line breaks). */
function renderNotePointBody(device: Device): string {
  const dotStyle = String(device.meta?.dotStyle ?? 'hollow')
  const fontSizeRaw = Number(device.meta?.fontSize ?? 13)
  const fontSize = Number.isFinite(fontSizeRaw) ? clamp(fontSizeRaw, 8, 48) : 13
  const color = typeof device.meta?.color === 'string' ? device.meta.color : '#334155'
  const lineHeight = Math.round(fontSize * 1.45)
  const paddingY = 4
  const dotSpace = dotStyle === 'none' ? 0 : 16
  const textX = dotSpace
  const maxWidth = Math.max(20, device.width - textX)
  const lines = wrapNoteText(device.name || '', maxWidth, fontSize)
  const out: string[] = []
  if (dotStyle === 'hollow') {
    out.push(
      `<circle cx="6" cy="${paddingY + lineHeight / 2}" r="4" fill="#ffffff" stroke="${esc(color)}" stroke-width="1.6"/>`,
    )
  } else if (dotStyle === 'solid') {
    out.push(`<circle cx="6" cy="${paddingY + lineHeight / 2}" r="3.6" fill="${esc(color)}"/>`)
  }
  lines.forEach((line, index) => {
    if (!line) return
    const baseline = paddingY + index * lineHeight + (lineHeight + fontSize * 0.72) / 2
    out.push(
      `<text x="${textX}" y="${baseline.toFixed(2)}" font-size="${fontSize}" fill="${esc(color)}" font-family="${FONT_FAMILY}" xml:space="preserve">${esc(line)}</text>`,
    )
  })
  return out.join('')
}

interface InterfaceHighlight {
  device: Device
  parentPortLabel: string
}

const viewSvgCache = new WeakMap<object, Map<string, string>>()

/**
 * Render an embedded sub-sheet view as a standalone SVG string. The inner sheet is
 * drawn read-only at a scaled-down size, with interface nodes bound to the parent's
 * ports highlighted. Nested views are rendered as placeholders (no recursion).
 */
export function buildSubsheetViewSvg(
  doc: ElecanvsDocument | undefined,
  view: Device,
  options: SubsheetViewRenderOptions = {},
): string {
  const width = Math.max(
    SUBSHEET_VIEW_MIN_WIDTH,
    Math.round(view.width || SUBSHEET_VIEW_DEFAULT_WIDTH),
  )
  const height = Math.max(
    SUBSHEET_VIEW_MIN_HEIGHT,
    Math.round(view.height || SUBSHEET_VIEW_DEFAULT_HEIGHT),
  )
  const cacheKey = `${view.id}|${width}x${height}|${view.childSheetId ?? ''}|${view.meta?.parentDeviceId ?? ''}|${view.tag}|${view.name}`
  const cacheable = Boolean(doc) && !options.resolveSymbol
  if (cacheable && doc) {
    const cached = viewSvgCache.get(doc)?.get(cacheKey)
    if (cached) return cached
  }

  const resolve = options.resolveSymbol ?? defaultResolveSymbol
  const parentId = getSubsheetViewParentDeviceId(view)
  const parent = parentId && doc ? doc.devices.find((device) => device.id === parentId) : undefined
  const targetSheetId = getSubsheetViewTargetSheetId(view)
  const sheets = doc ? getDocumentSheets(doc) : []
  const targetSheet = targetSheetId ? sheets.find((sheet) => sheet.id === targetSheetId) : undefined

  const contentX = VIEW_CONTENT_PADDING
  const contentY = VIEW_HEADER_HEIGHT + 6
  const contentW = width - VIEW_CONTENT_PADDING * 2
  const contentH = Math.max(60, height - VIEW_HEADER_HEIGHT - 6 - VIEW_FOOTER_HEIGHT)
  const innerX = contentX + 2
  const innerY = contentY + 2
  const innerW = contentW - 4
  const innerH = contentH - 4
  const clipId = `sv-clip-${String(view.id).replace(/[^a-zA-Z0-9_-]/g, '')}`

  const out: string[] = []
  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(`${view.tag} ${view.name}`)}">`,
    `<defs><clipPath id="${clipId}"><rect x="${innerX}" y="${innerY}" width="${innerW}" height="${innerH}" rx="6"/></clipPath></defs>`,
    `<rect x="0.75" y="0.75" width="${width - 1.5}" height="${height - 1.5}" rx="10" fill="#ffffff" stroke="#6366f1" stroke-width="1.5"/>`,
    `<rect x="0.75" y="0.75" width="${width - 1.5}" height="24" rx="10" fill="#eef2ff"/>`,
    `<rect x="0.75" y="14" width="${width - 1.5}" height="16.75" fill="#eef2ff"/>`,
    `<line x1="0.75" y1="30.75" x2="${width - 0.75}" y2="30.75" stroke="#c7d2fe" stroke-width="1"/>`,
    `<rect x="12" y="9" width="14" height="14" rx="3" fill="#6366f1"/>`,
    `<path d="M 16 13 H 22 M 16 16 H 22 M 16 19 H 20" stroke="#ffffff" stroke-width="1.5" stroke-linecap="round"/>`,
  )
  const title = view.name?.trim() || (parent ? `${parent.tag} · 内部图` : `${view.tag} · 内部图`)
  const subtitle = targetSheet ? `${targetSheet.id} · ${targetSheet.name}` : '未关联子图'
  const subtitleFont = 10
  const subtitleWidth = Math.min(width * 0.48, contentW - 120)
  const subtitleText = truncateText(subtitle, subtitleWidth, subtitleFont)
  out.push(
    `<text x="32" y="20" font-size="12.5" font-weight="700" fill="#3730a3" font-family="${FONT_FAMILY}">${esc(truncateText(title, contentW - 150, 12.5))}</text>`,
    `<text x="${width - 12}" y="19.5" text-anchor="end" font-size="${subtitleFont}" fill="#64748b" font-family="${FONT_FAMILY}">${esc(subtitleText)}</text>`,
    `<rect x="${contentX}" y="${contentY}" width="${contentW}" height="${contentH}" rx="6" fill="#f8fafc" stroke="#e2e8f0" stroke-width="1"/>`,
  )

  const centeredMessage = (line1: string, line2: string) => {
    const cx = contentX + contentW / 2
    const cy = contentY + contentH / 2
    return [
      `<text x="${cx.toFixed(2)}" y="${(cy - 6).toFixed(2)}" text-anchor="middle" font-size="13" font-weight="600" fill="#64748b" font-family="${FONT_FAMILY}">${esc(line1)}</text>`,
      `<text x="${cx.toFixed(2)}" y="${(cy + 14).toFixed(2)}" text-anchor="middle" font-size="10" fill="#94a3b8" font-family="${FONT_FAMILY}">${esc(line2)}</text>`,
    ].join('')
  }

  if (!doc || !targetSheet) {
    out.push(centeredMessage('目标子图不存在', '请在属性面板重新选择目标子图'))
    out.push(
      `<text x="${width - 12}" y="${height - 8}" text-anchor="end" font-size="9.5" fill="#94a3b8" font-family="${FONT_FAMILY}">内部图占位</text>`,
    )
    out.push('</svg>')
    const svg = out.join('')
    if (cacheable && doc) {
      let bucket = viewSvgCache.get(doc)
      if (!bucket) {
        bucket = new Map()
        viewSvgCache.set(doc, bucket)
      }
      bucket.set(cacheKey, svg)
    }
    return svg
  }

  const childDoc = filterDocumentBySheet(doc, targetSheetId, {
    includeCrossSheetBoundary: false,
  })
  const bounds = getEmbeddedContentBounds(childDoc)
  const contentParts: string[] = []

  // Group boxes first (background).
  for (const group of childDoc.groups ?? []) {
    contentParts.push(renderGroupBox(group, false))
  }
  // Power buses.
  for (const bus of childDoc.powerBuses ?? []) {
    contentParts.push(renderBus(bus))
  }

  const nodes = new Map<string, EmbeddedNode>()
  for (const device of childDoc.devices) nodes.set(device.id, deviceNode(device))
  for (const bus of childDoc.powerBuses ?? []) nodes.set(bus.id, busNode(bus))

  // Wires.
  for (const wire of childDoc.wires ?? []) {
    const path = resolveWirePath(nodes, wire)
    if (!path) continue
    const stroke = getWireColor(wire)
    const strokeWidth = Math.max(
      0.5,
      getWireStrokeWidth(wire, getDefaultWireStrokeWidth(childDoc.metadata)) * 0.88,
    )
    const dash = wire.shielded ? ' stroke-dasharray="5 3"' : ''
    const pointsAttr = path.points.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' ')
    contentParts.push(
      `<polyline points="${pointsAttr}" fill="none" stroke="${esc(stroke)}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round"${dash}/>`,
    )
    if (wire.labelVisible === true && wire.label) {
      const mid = pointAlongPolyline(path.points, 0.5)
      const fontSize = 8.5
      const labelW = Math.max(18, textUnits(wire.label) * fontSize + 10)
      contentParts.push(
        `<rect x="${(mid.x - labelW / 2).toFixed(2)}" y="${(mid.y - 8).toFixed(2)}" width="${labelW.toFixed(2)}" height="14" rx="3" fill="#ffffff" stroke="#cbd5e1" stroke-width="0.8"/>`,
        `<text x="${mid.x.toFixed(2)}" y="${(mid.y + 2.2).toFixed(2)}" text-anchor="middle" font-size="${fontSize}" fill="#0f172a" font-family="${FONT_FAMILY}">${esc(wire.label)}</text>`,
      )
    }
  }

  // Devices.
  for (const device of childDoc.devices) {
    if (device.id === view.id) continue
    contentParts.push(renderDevice(doc, device, resolve))
  }

  // Interface highlights: mark child interface nodes bound to the parent's ports.
  const report = resolveSubdiagramPortBindings(doc)
  const highlights: InterfaceHighlight[] = []
  for (const binding of report.bindings) {
    if (binding.childSheetId !== targetSheetId) continue
    if (parentId && binding.parentDeviceId !== parentId) continue
    const interfaceDevice = childDoc.devices.find(
      (device) =>
        device.id === binding.interfaceDeviceId ||
        (device.meta?.sheetInterface === true &&
          device.meta?.interfacePortId === binding.parentPortId &&
          device.meta?.parentDeviceId === binding.parentDeviceId),
    )
    if (!interfaceDevice) continue
    const parentDevice = doc.devices.find((device) => device.id === binding.parentDeviceId)
    const parentPort = parentDevice?.ports.find((port) => port.id === binding.parentPortId)
    highlights.push({
      device: interfaceDevice,
      parentPortLabel: parentPort?.label || binding.parentPortId,
    })
  }
  for (const highlight of highlights) {
    const d = highlight.device
    const pad = 4
    contentParts.push(
      `<rect x="${(d.x - pad).toFixed(2)}" y="${(d.y - pad).toFixed(2)}" width="${(d.width + pad * 2).toFixed(2)}" height="${(d.height + pad * 2).toFixed(2)}" rx="6" fill="#0d9488" fill-opacity="0.07" stroke="#0d9488" stroke-width="1.4" stroke-dasharray="4 2"/>`,
    )
  }

  // Cross-sheet references.
  for (const reference of childDoc.references ?? []) {
    contentParts.push(renderReference(reference))
  }

  if (bounds && contentParts.length > 0) {
    const pad = VIEW_CONTENT_PAD_PX
    const viewBox = `${(bounds.minX - pad).toFixed(2)} ${(bounds.minY - pad).toFixed(2)} ${(bounds.width + pad * 2).toFixed(2)} ${(bounds.height + pad * 2).toFixed(2)}`
    out.push(
      `<g clip-path="url(#${clipId})">`,
      `<svg x="${innerX}" y="${innerY}" width="${innerW}" height="${innerH}" viewBox="${viewBox}" preserveAspectRatio="xMidYMid meet">${contentParts.join('')}</svg>`,
      `</g>`,
    )
  } else {
    out.push(centeredMessage('子图暂无内容', '进入子图添加元件后，这里会自动显示内部接线'))
  }

  // Unbound parent ports warning.
  const unbound = report.unboundParentPorts.filter(
    (item) =>
      item.childSheetId === targetSheetId && (!parentId || item.parentDeviceId === parentId),
  )
  const footerLeft = unbound.length
    ? `未绑定接口：${unbound.map((item) => item.portId).join(' / ')}`
    : highlights.length
      ? `接口节点 ${highlights.length} 个`
      : ''
  if (footerLeft) {
    out.push(
      `<text x="${contentX + 4}" y="${height - 8}" font-size="9.5" fill="${unbound.length ? '#b45309' : '#64748b'}" font-family="${FONT_FAMILY}">${esc(truncateText(footerLeft, contentW - 120, 9.5))}</text>`,
    )
  }
  out.push(
    `<text x="${width - 12}" y="${height - 8}" text-anchor="end" font-size="9.5" fill="#64748b" font-family="${FONT_FAMILY}">双击进入子图 ↗</text>`,
  )
  out.push('</svg>')
  const svg = out.join('')
  if (cacheable) {
    let bucket = viewSvgCache.get(doc)
    if (!bucket) {
      bucket = new Map()
      viewSvgCache.set(doc, bucket)
    }
    bucket.set(cacheKey, svg)
  }
  return svg
}

export function buildSubsheetViewSvgDataUrl(
  doc: ElecanvsDocument | undefined,
  view: Device,
  options?: SubsheetViewRenderOptions,
): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(buildSubsheetViewSvg(doc, view, options))}`
}
