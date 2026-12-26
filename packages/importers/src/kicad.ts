import type {
  Device,
  DevicePort,
  ElectricalType,
  Net,
  PowerBus,
  Sheet,
  SignalType,
  Wire,
} from '@elecanvs/ir'
import { createId, ELECANVS_SCHEMA_VERSION, validateDocument } from '@elecanvs/ir'
import type {
  KicadSchematicAnnotation,
  KicadSchematicBusGeometry,
  KicadSchematicDocument,
  KicadSchematicExtensionMetadata,
} from './kicadExport.js'

export interface KicadImportStats {
  symbols: number
  wires: number
  labels: number
  nets: number
  powerSymbols: number
  skipped: number
  /** `(bus ...)` 总线段（仅几何，不参与电气连通）。 */
  buses: number
  /** `(bus_entry ...)` 总线入口（按两段导线参与连通）。 */
  busEntries: number
  /** 向量总线标签（如 `D[0..7]`）展开出的成员网络数。 */
  busMembers: number
  /** 通过导线成员标签归属到总线成员的 bus_entry 数。 */
  busEntryLinks: number
}

export interface KicadSchematicImportResult {
  document: KicadSchematicDocument
  /** Geometry without an IR representation; pass this back to the exporter. */
  extensions?: KicadSchematicExtensionMetadata
  warnings: string[]
  stats: KicadImportStats
}

export interface KicadSchematicImportOptions {
  id?: string
  title?: string
  scale?: number
  /**
   * 层次化图纸：键为 `(sheet ...)` 的 `Sheetfile` 属性值（或去掉目录的文件名），
   * 值为对应 .kicad_sch 文本。未提供的子图纸会跳过并给出 warning。
   */
  sheetFiles?: Record<string, string>
}

type Point = { x: number; y: number }
type Box = { minX: number; minY: number; maxX: number; maxY: number }
type ListNode = { list: SExpr[] }
type SExpr = string | ListNode

interface PinDefinition {
  x: number
  y: number
  angle: number
  length: number
  name: string
  number: string
  electricalType: ElectricalType
  hidden: boolean
}

type LibraryItem =
  { kind: 'pin'; unit: number; pin: PinDefinition } | { kind: 'shape'; unit: number; shape: SExpr }

interface RawLibrarySymbol {
  name: string
  shortName: string
  power: boolean
  extendsName?: string
  items: LibraryItem[]
}

interface LibrarySymbol extends RawLibrarySymbol {
  resolvedItems: LibraryItem[]
}

interface PlacedSymbol {
  node: ListNode
  libId: string
  at: Point
  angle: number
  mirror?: 'x' | 'y'
  unit: number
  reference: string
  value: string
  footprint?: string
  extensionKind?: string
}

interface PinEndpoint {
  point: Point
  definition: PinDefinition
  deviceId: string
  portId: string
  sheetId: string
}

interface LabelPoint {
  point: Point
  name: string
  kind: 'label' | 'global_label' | 'hierarchical_label'
  sheetId: string
}

interface PowerPoint {
  point: Point
  name: string
  mergeByName: boolean
  sheetId: string
}

interface Segment {
  start: Point
  end: Point
  sheetId: string
}

interface JunctionPoint extends Point {
  sheetId: string
}

interface SheetScope {
  id: string
  name: string
  root: ListNode
  fileKey: string
  parentSheetId?: string
  parentBlockId?: string
  parentBlockTag?: string
  parentPinPorts?: Map<string, string>
  parentPinTypes?: Map<string, ElectricalType>
  ancestorFiles: string[]
  instancePath?: string
  page?: string
}

interface ParsedSheetSymbol {
  reference?: string
  name: string
  file: string
  at: Point
  width: number
  height: number
  pins: Array<{ name: string; shape: string; point: Point }>
  uuid?: string
  page?: string
}

const EPSILON = 1e-4
const DEFAULT_SCALE = 5
const MIN_MARGIN = 80

const BUILTIN_SYMBOLS: Record<
  string,
  { width: number; height: number; portCount: number; electricalTypes?: ElectricalType[] }
> = {
  resistor: { width: 84, height: 56, portCount: 2, electricalTypes: ['generic', 'generic'] },
  capacitor: { width: 84, height: 56, portCount: 2, electricalTypes: ['generic', 'generic'] },
  pushbutton_no: {
    width: 88,
    height: 76,
    portCount: 2,
    electricalTypes: ['contact_no', 'contact_no'],
  },
  pushbutton_nc: {
    width: 88,
    height: 76,
    portCount: 2,
    electricalTypes: ['contact_nc', 'contact_nc'],
  },
  connector_6pin: {
    width: 108,
    height: 112,
    portCount: 6,
    electricalTypes: ['signal_io', 'signal_io', 'signal_io', 'signal_io', 'signal_io', 'signal_io'],
  },
  motor: {
    width: 112,
    height: 92,
    portCount: 4,
    electricalTypes: ['ac_phase', 'ac_phase', 'ac_phase', 'ground'],
  },
  relay_coil: { width: 84, height: 68, portCount: 2, electricalTypes: ['coil', 'coil'] },
  relay_module: {
    width: 144,
    height: 100,
    portCount: 8,
    electricalTypes: [
      'coil',
      'coil',
      'contact_no',
      'contact_no',
      'contact_no',
      'contact_no',
      'contact_nc',
      'contact_nc',
    ],
  },
  indicator_lamp: {
    width: 84,
    height: 68,
    portCount: 2,
    electricalTypes: ['generic', 'generic'],
  },
  fuse_fu: { width: 84, height: 60, portCount: 2, electricalTypes: ['generic', 'generic'] },
  terminal_block: {
    width: 88,
    height: 92,
    portCount: 5,
    electricalTypes: ['terminal', 'terminal', 'terminal', 'terminal', 'terminal'],
  },
}

const ELECTRICAL_TYPE_MAP: Record<string, ElectricalType> = {
  input: 'signal_io',
  output: 'signal_io',
  bidirectional: 'signal_io',
  tri_state: 'signal_io',
  passive: 'generic',
  power_in: 'power_pos',
  power_out: 'power_pos',
  open_collector: 'signal_io',
  open_emitter: 'signal_io',
  no_connect: 'generic',
}

function isList(value: SExpr | undefined): value is ListNode {
  return typeof value === 'object' && value !== undefined
}

function listName(node: ListNode): string | undefined {
  const first = node.list[0]
  return typeof first === 'string' ? first : undefined
}

function listArgs(node: ListNode): string[] {
  return node.list.slice(1).filter((item): item is string => typeof item === 'string')
}

function namedChildren(node: ListNode, name: string): ListNode[] {
  return node.list.filter((item): item is ListNode => isList(item) && listName(item) === name)
}

function namedChild(node: ListNode, name: string): ListNode | undefined {
  return node.list.find((item): item is ListNode => isList(item) && listName(item) === name)
}

function atom(node: ListNode | undefined): string | undefined {
  if (!node) return undefined
  const value = node.list[1]
  return typeof value === 'string' ? value : undefined
}

class SchematicParser {
  private position = 0
  private line = 1
  private column = 1

  constructor(private readonly tokens: Token[]) {}

  parse(): SExpr {
    if (this.tokens.length === 0) {
      throw this.error('文件为空')
    }
    const root = this.parseValue(0)
    if (this.position !== this.tokens.length) {
      throw this.error('根节点之后存在多余内容')
    }
    return root
  }

  private parseValue(depth: number): SExpr {
    if (depth > 512) {
      throw this.error('嵌套层级过深')
    }
    const token = this.tokens[this.position++]
    if (!token) {
      throw this.error('内容意外结束')
    }
    if (token.value === ')') {
      throw this.at(token, '出现了多余的右括号')
    }
    if (token.value !== '(') {
      return token.value
    }
    const list: SExpr[] = []
    while (this.position < this.tokens.length) {
      const next = this.tokens[this.position]
      if (next.value === ')') {
        this.position += 1
        return { list }
      }
      list.push(this.parseValue(depth + 1))
    }
    throw this.at(token, '左括号未闭合')
  }

  private at(token: Token, message: string): Error {
    return new Error(`Invalid KiCad schematic: 第 ${token.line} 行第 ${token.column} 列${message}`)
  }

  private error(message: string): Error {
    const token = this.tokens[this.tokens.length - 1]
    return new Error(
      `Invalid KiCad schematic: ${message}${token ? `（第 ${token.line} 行第 ${token.column} 列）` : ''}`,
    )
  }
}

interface Token {
  value: string
  line: number
  column: number
}

function tokenize(text: string): Token[] {
  const tokens: Token[] = []
  let index = 0
  let line = 1
  let column = 1

  const advance = () => {
    if (text[index] === '\n') {
      line += 1
      column = 1
    } else {
      column += 1
    }
    index += 1
  }

  while (index < text.length) {
    const char = text[index]
    if (/\s/.test(char)) {
      advance()
      continue
    }
    if (char === ';') {
      while (index < text.length && text[index] !== '\n') advance()
      continue
    }
    const startLine = line
    const startColumn = column
    if (char === '(' || char === ')') {
      tokens.push({ value: char, line: startLine, column: startColumn })
      advance()
      continue
    }
    if (char === '"') {
      advance()
      let value = ''
      let closed = false
      while (index < text.length) {
        const current = text[index]
        if (current === '"') {
          advance()
          closed = true
          break
        }
        if (current === '\\') {
          advance()
          if (index >= text.length) break
          const escaped = text[index]
          const replacements: Record<string, string> = {
            n: '\n',
            r: '\r',
            t: '\t',
            '"': '"',
            '\\': '\\',
          }
          value += replacements[escaped] ?? escaped
          advance()
          continue
        }
        value += current
        advance()
      }
      if (!closed) {
        throw new Error(
          `Invalid KiCad schematic: 第 ${startLine} 行第 ${startColumn} 列双引号字符串未闭合`,
        )
      }
      tokens.push({ value, line: startLine, column: startColumn })
      continue
    }
    let value = ''
    while (index < text.length && !/[\s();]/.test(text[index])) {
      value += text[index]
      advance()
    }
    if (!value) {
      throw new Error(`Invalid KiCad schematic: 第 ${line} 行第 ${column} 列存在无法识别的字符`)
    }
    tokens.push({ value, line: startLine, column: startColumn })
  }
  return tokens
}

function parseSchematic(text: string): ListNode {
  const root = new SchematicParser(tokenize(text)).parse()
  if (!isList(root) || listName(root) !== 'kicad_sch') {
    throw new Error('Invalid KiCad schematic: 根节点应为 (kicad_sch ...)')
  }
  return root
}

function numberArg(node: ListNode | undefined, index = 0, context = '数值'): number {
  const value = atom(node)
  const parsed = value === undefined ? Number.NaN : Number(value)
  if (!Number.isFinite(parsed)) {
    throw new Error(`Invalid KiCad schematic: ${context}不是有效数字`)
  }
  return index === 0 ? parsed : numberArgFromArgs(node, index, context)
}

function numberArgFromArgs(node: ListNode | undefined, index: number, context: string): number {
  const args = node ? listArgs(node) : []
  const parsed = Number(args[index])
  if (!Number.isFinite(parsed)) {
    throw new Error(`Invalid KiCad schematic: ${context}不是有效数字`)
  }
  return parsed
}

function readAt(node: ListNode | undefined, context: string): Point {
  const args = node ? listArgs(node) : []
  const x = Number(args[0])
  const y = Number(args[1])
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    throw new Error(`Invalid KiCad schematic: ${context}缺少有效的 (at x y)`)
  }
  return { x, y }
}

function readProperty(node: ListNode, name: string): string | undefined {
  const property = namedChildren(node, 'property').find((item) => atom(item) === name)
  return property ? listArgs(property)[1] : undefined
}

function parsePin(node: ListNode, warnings: string[], context: string): PinDefinition {
  const at = namedChild(node, 'at')
  const point = readAt(at, `${context} 引脚坐标`)
  const args = listArgs(node)
  const electrical = args[0] ?? 'passive'
  const lengthNode = namedChild(node, 'length')
  const name = namedChild(node, 'name')
  const number = namedChild(node, 'number')
  const rawLength = lengthNode ? atom(lengthNode) : undefined
  const length = rawLength === undefined ? 0 : Number(rawLength)
  if (!Number.isFinite(length)) {
    throw new Error(`Invalid KiCad schematic: ${context} 引脚长度无效`)
  }
  const hideNode = namedChild(node, 'hide')
  const hidden =
    args.includes('hide') ||
    (hideNode !== undefined && (atom(hideNode) === undefined || atom(hideNode) === 'yes'))
  const pinName = name ? (atom(name) ?? '~') : '~'
  const pinNumber = number ? (atom(number) ?? '') : ''
  let electricalType = ELECTRICAL_TYPE_MAP[electrical] ?? 'generic'
  if (/GND|PE|0V/i.test(`${pinName} ${pinNumber}`)) electricalType = 'ground'
  if (hidden) warnings.push(`已跳过隐藏引脚 ${context}/${pinNumber || pinName}`)
  return {
    x: point.x,
    y: point.y,
    angle: at ? Number(listArgs(at)[2] ?? 0) : 0,
    length,
    name: pinName,
    number: pinNumber,
    electricalType,
    hidden,
  }
}

function shortSymbolName(name: string): string {
  const parts = name.split(':')
  return parts[parts.length - 1] ?? name
}

function parseLibraryNode(node: ListNode): RawLibrarySymbol {
  const name = atom(node) ?? ''
  const shortName = shortSymbolName(name)
  const raw: RawLibrarySymbol = {
    name,
    shortName,
    power: namedChildren(node, 'power').length > 0,
    items: [],
  }
  const extendsNode = namedChild(node, 'extends')
  if (extendsNode) raw.extendsName = atom(extendsNode)

  const addItems = (container: ListNode, unit: number, context: string) => {
    for (const item of container.list) {
      if (!isList(item)) continue
      const itemName = listName(item)
      if (itemName === 'pin') {
        raw.items.push({ kind: 'pin', unit, pin: parsePin(item, [], context) })
      } else if (
        itemName === 'polyline' ||
        itemName === 'rectangle' ||
        itemName === 'circle' ||
        itemName === 'arc'
      ) {
        raw.items.push({ kind: 'shape', unit, shape: item })
      }
    }
  }

  addItems(node, 1, name)
  for (const child of namedChildren(node, 'symbol')) {
    const childName = atom(child) ?? ''
    const match = new RegExp(
      `^(?:${escapeRegExp(name)}|${escapeRegExp(shortName)})_(\\d+)_\\d+$`,
    ).exec(childName)
    const unit = match ? Number(match[1]) : 1
    addItems(child, unit, childName)
  }
  return raw
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function resolveLibrarySymbols(root: ListNode, warnings: string[]): Map<string, LibrarySymbol> {
  const rawSymbols: RawLibrarySymbol[] = []
  const libSymbols = namedChild(root, 'lib_symbols')
  if (libSymbols) {
    for (const node of namedChildren(libSymbols, 'symbol')) {
      rawSymbols.push(parseLibraryNode(node))
    }
  }
  const byName = new Map<string, RawLibrarySymbol>()
  for (const symbol of rawSymbols) {
    byName.set(symbol.name, symbol)
    byName.set(symbol.shortName, symbol)
  }
  const resolved = new Map<string, LibrarySymbol>()
  const resolving = new Set<string>()

  const resolve = (raw: RawLibrarySymbol): LibrarySymbol | undefined => {
    const existing = resolved.get(raw.name)
    if (existing) return existing
    if (resolving.has(raw.name)) {
      warnings.push(`库符号 ${raw.name} 的 extends 存在循环，已跳过`)
      return undefined
    }
    resolving.add(raw.name)
    let parent: LibrarySymbol | undefined
    if (raw.extendsName) {
      const parentRaw = byName.get(raw.extendsName) ?? byName.get(shortSymbolName(raw.extendsName))
      if (!parentRaw) {
        warnings.push(`库符号 ${raw.name} 继承的 ${raw.extendsName} 不存在，已跳过`)
        resolving.delete(raw.name)
        return undefined
      }
      parent = resolve(parentRaw)
      if (!parent) {
        resolving.delete(raw.name)
        return undefined
      }
    }
    const items = [...(parent?.resolvedItems ?? []), ...raw.items]
    const seenPins = new Set<string>()
    const deduplicated = items.filter((item) => {
      if (item.kind !== 'pin') return true
      const pin = item.pin
      const key = `${item.unit}|${pin.number}|${pin.x}|${pin.y}|${pin.name}`
      if (seenPins.has(key)) return false
      seenPins.add(key)
      return true
    })
    const symbol: LibrarySymbol = {
      ...raw,
      power: raw.power || (parent?.power ?? false),
      resolvedItems: deduplicated,
    }
    resolving.delete(raw.name)
    resolved.set(raw.name, symbol)
    return symbol
  }

  for (const raw of rawSymbols) resolve(raw)
  return resolved
}

function readInstanceReference(
  node: ListNode,
  unit: number,
  instancePath?: string,
): string | undefined {
  let fallback: string | undefined
  for (const instances of namedChildren(node, 'instances')) {
    const projects = namedChildren(instances, 'project')
    for (const project of projects.length > 0 ? projects : [instances]) {
      const paths = namedChildren(project, 'path')
      for (const path of paths) {
        const pathUnit = Number(atom(namedChild(path, 'unit')) ?? unit)
        if (pathUnit !== unit) continue
        const reference = atom(namedChild(path, 'reference'))
        if (!reference) continue
        const pathValue = atom(path)
        if (
          instancePath &&
          pathValue &&
          (pathValue === instancePath || pathValue.endsWith(instancePath))
        ) {
          return reference
        }
        if (fallback === undefined) fallback = reference
      }
    }
  }
  return fallback
}

function parsePlacedSymbol(
  node: ListNode,
  warnings: string[],
  index: number,
  instancePath?: string,
): PlacedSymbol | undefined {
  const libIdNode = namedChild(node, 'lib_id')
  const libId = atom(libIdNode)
  const atNode = namedChild(node, 'at')
  if (!libId || !atNode) {
    warnings.push(`第 ${index} 个放置符号缺少 lib_id 或 at，已跳过`)
    return undefined
  }
  const at = readAt(atNode, `符号 ${libId}`)
  const rawAngle = Number(listArgs(atNode)[2] ?? 0)
  const angle = ((rawAngle % 360) + 360) % 360
  if (![0, 90, 180, 270].includes(angle)) {
    warnings.push(`符号 ${libId} 使用了非直角角度 ${rawAngle}，已按 ${angle}° 处理`)
  }
  const mirrorValue = atom(namedChild(node, 'mirror'))
  const mirror = mirrorValue === 'x' || mirrorValue === 'y' ? mirrorValue : undefined
  const unit = numberArg(namedChild(node, 'unit'), 0, `符号 ${libId} 的 unit`)
  if (!Number.isInteger(unit) || unit < 1) {
    warnings.push(`符号 ${libId} 的 unit 无效，已按 1 处理`)
  }
  return {
    node,
    libId,
    at,
    angle,
    mirror,
    unit: Number.isInteger(unit) && unit > 0 ? unit : 1,
    reference:
      readInstanceReference(node, unit, instancePath) ?? readProperty(node, 'Reference') ?? '',
    value: readProperty(node, 'Value') ?? '',
    footprint: readProperty(node, 'Footprint'),
    extensionKind: readElecanvsExtension(node)?.kind,
  }
}

function readElecanvsExtension(node: ListNode): { kind?: string; id?: string } | undefined {
  const value = readProperty(node, 'Elecanvs')
  if (!value) return undefined
  try {
    const parsed = JSON.parse(value) as { kind?: string; id?: string }
    return parsed && typeof parsed === 'object' ? parsed : undefined
  } catch {
    return undefined
  }
}

function selectedLibraryItems(symbol: LibrarySymbol, unit: number): LibraryItem[] {
  return symbol.resolvedItems.filter((item) => item.unit === 0 || item.unit === unit)
}

function shapeBox(shape: ListNode): Box | undefined {
  const name = listName(shape)
  if (name === 'rectangle') {
    const start = readAt(namedChild(shape, 'start'), '矩形起点')
    const end = readAt(namedChild(shape, 'end'), '矩形终点')
    return normalizeBox(start, end)
  }
  if (name === 'circle') {
    const center = readAt(namedChild(shape, 'center'), '圆心')
    const radius = Number(atom(namedChild(shape, 'radius')))
    if (!Number.isFinite(radius)) return undefined
    return {
      minX: center.x - radius,
      minY: center.y - radius,
      maxX: center.x + radius,
      maxY: center.y + radius,
    }
  }
  if (name === 'polyline') {
    const points = namedChild(shape, 'pts')
    const coords = points
      ? namedChildren(points, 'xy').map((point) => readAt(point, '折线坐标'))
      : []
    return boxFromPoints(coords)
  }
  if (name === 'arc') {
    const start = readAt(namedChild(shape, 'start'), '圆弧起点')
    const middle = readAt(namedChild(shape, 'mid'), '圆弧中点')
    const end = readAt(namedChild(shape, 'end'), '圆弧终点')
    const points = [start, middle, end]
    const center = namedChild(shape, 'center')
    if (center) {
      const c = readAt(center, '圆弧圆心')
      points.push({ x: c.x - 1, y: c.y - 1 }, { x: c.x + 1, y: c.y + 1 })
    }
    return boxFromPoints(points)
  }
  return undefined
}

function normalizeBox(a: Point, b: Point): Box {
  return {
    minX: Math.min(a.x, b.x),
    minY: Math.min(a.y, b.y),
    maxX: Math.max(a.x, b.x),
    maxY: Math.max(a.y, b.y),
  }
}

function boxFromPoints(points: Point[]): Box | undefined {
  if (points.length === 0) return undefined
  return points.reduce<Box>(
    (box, point) => ({
      minX: Math.min(box.minX, point.x),
      minY: Math.min(box.minY, point.y),
      maxX: Math.max(box.maxX, point.x),
      maxY: Math.max(box.maxY, point.y),
    }),
    { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity },
  )
}

function libraryBox(items: LibraryItem[]): Box {
  const boxes: Box[] = []
  for (const item of items) {
    if (item.kind === 'shape') {
      const box = shapeBox(item.shape as ListNode)
      if (box) boxes.push(box)
    } else if (!item.pin.hidden) {
      const pin = item.pin
      const radians = (pin.angle * Math.PI) / 180
      boxes.push(
        normalizeBox(
          { x: pin.x, y: pin.y },
          { x: pin.x - Math.cos(radians) * pin.length, y: pin.y - Math.sin(radians) * pin.length },
        ),
      )
    }
  }
  const box = boxFromPoints(
    boxes.flatMap((item) => [
      { x: item.minX, y: item.minY },
      { x: item.maxX, y: item.maxY },
    ]),
  )
  return box ?? { minX: -3, minY: -3, maxX: 3, maxY: 3 }
}

function mirrorLibraryPoint(point: Point, mirror?: 'x' | 'y'): Point {
  // KiCad 的 mirror x 镜像 Y 轴，mirror y 镜像 X 轴（库坐标为 Y 向上）。
  return {
    x: mirror === 'y' ? -point.x : point.x,
    y: mirror === 'x' ? -point.y : point.y,
  }
}

function transformPoint(point: Point, at: Point, angle: number, mirror?: 'x' | 'y'): Point {
  const radians = (angle * Math.PI) / 180
  const cosine = Math.cos(radians)
  const sine = Math.sin(radians)
  const rotated = { x: cosine * point.x - sine * point.y, y: sine * point.x + cosine * point.y }
  const mirrored = mirrorLibraryPoint(rotated, mirror)
  return { x: at.x + mirrored.x, y: at.y - mirrored.y }
}

function portLayout(
  pins: PinDefinition[],
  box: Box,
  mirror?: 'x' | 'y',
): Array<{ side: DevicePort['side']; offset: number }> {
  const mirroredBox = normalizeBox(
    mirrorLibraryPoint({ x: box.minX, y: box.minY }, mirror),
    mirrorLibraryPoint({ x: box.maxX, y: box.maxY }, mirror),
  )
  const width = Math.max(mirroredBox.maxX - mirroredBox.minX, 0.001)
  const height = Math.max(mirroredBox.maxY - mirroredBox.minY, 0.001)
  const layout = pins.map((pin) => {
    const point = mirrorLibraryPoint({ x: pin.x, y: pin.y }, mirror)
    const y = -point.y
    const clampedX = clamp(point.x, mirroredBox.minX, mirroredBox.maxX)
    const clampedY = clamp(y, -mirroredBox.maxY, -mirroredBox.minY)
    const distances: Array<{ side: DevicePort['side']; distance: number; offset: number }> = [
      {
        side: 'left',
        distance: Math.abs(clampedX - mirroredBox.minX) / width,
        offset: (clampedY + mirroredBox.maxY) / height,
      },
      {
        side: 'right',
        distance: Math.abs(clampedX - mirroredBox.maxX) / width,
        offset: (clampedY + mirroredBox.maxY) / height,
      },
      {
        side: 'top',
        distance: Math.abs(clampedY + mirroredBox.minY) / height,
        offset: (clampedX - mirroredBox.minX) / width,
      },
      {
        side: 'bottom',
        distance: Math.abs(clampedY + mirroredBox.maxY) / height,
        offset: (clampedX - mirroredBox.minX) / width,
      },
    ]
    distances.sort((a, b) => a.distance - b.distance)
    return { side: distances[0].side, offset: clamp(distances[0].offset, 0.02, 0.98) }
  })

  for (const side of ['top', 'bottom', 'left', 'right'] as const) {
    const indices = layout
      .map((item, index) => ({ ...item, index }))
      .filter((item) => item.side === side)
      .sort((a, b) => a.offset - b.offset)
    const gap = Math.min(0.08, 0.9 / Math.max(indices.length, 1))
    let previous = -Infinity
    for (const item of indices) {
      item.offset = Math.max(item.offset, previous + gap)
      previous = item.offset
    }
    let next = Infinity
    for (let index = indices.length - 1; index >= 0; index -= 1) {
      const item = indices[index]
      item.offset = Math.min(item.offset, next - gap)
      layout[item.index].offset = clamp(item.offset, 0.02, 0.98)
      next = layout[item.index].offset
    }
  }
  return layout
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function chooseSymbol(
  placed: PlacedSymbol,
  library: LibrarySymbol,
  pins: PinDefinition[],
  scale: number,
): { symbolId: string; width: number; height: number } {
  const reference = placed.reference.replace(/^#/, '')
  const prefix = reference.match(/^[A-Za-z]+/)?.[0]?.toUpperCase() ?? ''
  const name = library.shortName.toUpperCase()
  const pinNames = pins.map((pin) => pin.name.toUpperCase())
  const pinNumbers = pins.map((pin) => pin.number.toUpperCase())
  let candidate: string | undefined
  const pinCount = pins.length

  if (/^R(?:_|$)/.test(name) && pinCount === 2) candidate = 'resistor'
  else if (/^C(?:_|$)/.test(name) && pinCount === 2) candidate = 'capacitor'
  else if (/^FUSE(?:_|$)/.test(name) && prefix === 'F' && pinCount === 2) candidate = 'fuse_fu'
  else if (
    /^MOTOR(?:_|$)/.test(name) &&
    pinCount === 4 &&
    ['U', 'V', 'W'].every((pin) => pinNames.includes(pin))
  )
    candidate = 'motor'
  else if (pinCount === 2 && prefix === 'H') candidate = 'indicator_lamp'
  else if (pinCount === 2 && pinNames.includes('A1') && pinNames.includes('A2') && prefix === 'K')
    candidate = 'relay_coil'
  else if (pinCount === 8 && prefix === 'K' && pinNames.includes('A1') && pinNames.includes('A2'))
    candidate = 'relay_module'
  else if ((pinCount === 2 || pinCount === 4) && ['SW', 'PB', 'S'].includes(prefix)) {
    candidate = pinNumbers.some((number) => number === '11' || number === '12')
      ? 'pushbutton_nc'
      : 'pushbutton_no'
  } else if (pinCount === 6 && /CONNECTOR/.test(name) && ['J', 'CN', 'P'].includes(prefix))
    candidate = 'connector_6pin'
  else if (
    pinCount === 5 &&
    prefix === 'X' &&
    pinNumbers.every((number) => ['1', '2', '3', '4', '5'].includes(number))
  )
    candidate = 'terminal_block'

  if (candidate && BUILTIN_SYMBOLS[candidate].portCount === pinCount) {
    const builtin = BUILTIN_SYMBOLS[candidate]
    return { symbolId: candidate, width: builtin.width, height: builtin.height }
  }
  const box = libraryBox(selectedLibraryItems(library, placed.unit))
  return {
    symbolId: 'functional_module',
    width: clamp((box.maxX - box.minX) * scale, 60, 180),
    height: clamp((box.maxY - box.minY) * scale, 44, 160),
  }
}

function transformedBox(box: Box, placed: PlacedSymbol): Box {
  const points = [
    { x: box.minX, y: box.minY },
    { x: box.minX, y: box.maxY },
    { x: box.maxX, y: box.minY },
    { x: box.maxX, y: box.maxY },
  ].map((point) => transformPoint(point, placed.at, placed.angle, placed.mirror))
  return boxFromPoints(points) ?? normalizeBox(placed.at, placed.at)
}

function inferSignalType(name: string): SignalType {
  const value = name.toUpperCase()
  if (/GND|PE(?:$|[^A-Z])|GROUND/.test(value)) return 'ground'
  if (/0V/.test(value)) return 'power_gnd'
  if (/24V|24VDC/.test(value)) return 'power_24v'
  if (/CAN/.test(value)) return 'can_bus'
  if (/ETHERCAT|ECAT/.test(value)) return 'ethercat'
  if (/RS[-_]?485|CAN_H|CAN_L/.test(value)) return 'rs485'
  if (/PWM/.test(value)) return 'pwm'
  if (/SAFE|ESTOP|STO/.test(value)) return 'safety'
  if (/SHIELD|SHL|PE_SHIELD/.test(value)) return 'shield'
  if (/AC|L1|L2|L3/.test(value)) return 'ac_power'
  if (/CT|CURRENT/.test(value)) return 'ct_current'
  if (/VT|VOLTAGE/.test(value)) return 'vt_voltage'
  if (/^(?:\+|-)?\d+(?:\.\d+)?V/.test(value)) return 'dc_control'
  if (/IO|DI|DO|SIG/.test(value)) return 'io_signal'
  return 'generic'
}

/** KiCad 向量总线标签最多展开的成员数（防止异常范围把文档撑爆）。 */
export const KICAD_BUS_MEMBER_LIMIT = 256

/**
 * 展开 KiCad 向量总线标签：`D[0..7]` / `DATA[7..0]`（数字顺序不影响结果）。
 * 不是向量总线（如组总线 `{A B}`、总线别名）或成员数超过上限时返回 null。
 */
export function expandKicadBusLabel(label: string): string[] | null {
  const match = /^([^\s[\]{}]+)\[(\d+)\.\.(\d+)\]$/.exec(label.trim())
  if (!match) return null
  const first = Number(match[2])
  const last = Number(match[3])
  if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last)) return null
  const low = Math.min(first, last)
  const high = Math.max(first, last)
  if (high - low + 1 > KICAD_BUS_MEMBER_LIMIT) return null
  const members: string[] = []
  for (let index = low; index <= high; index += 1) members.push(`${match[1]}${index}`)
  return members
}

class DisjointSet {
  private readonly parent = new Map<string, string>()

  add(value: string): void {
    if (!this.parent.has(value)) this.parent.set(value, value)
  }

  find(value: string): string {
    this.add(value)
    const parent = this.parent.get(value)
    if (parent === value) return value
    const root = this.find(parent as string)
    this.parent.set(value, root)
    return root
  }

  union(a: string, b: string): void {
    const rootA = this.find(a)
    const rootB = this.find(b)
    if (rootA !== rootB) this.parent.set(rootB, rootA)
  }
}

function pointKey(point: Point): string {
  return `${Math.round(point.x * 1e6)},${Math.round(point.y * 1e6)}`
}

function pointOnSegment(point: Point, segment: Segment): boolean {
  const cross =
    (point.x - segment.start.x) * (segment.end.y - segment.start.y) -
    (point.y - segment.start.y) * (segment.end.x - segment.start.x)
  if (Math.abs(cross) > EPSILON) return false
  return (
    point.x >= Math.min(segment.start.x, segment.end.x) - EPSILON &&
    point.x <= Math.max(segment.start.x, segment.end.x) + EPSILON &&
    point.y >= Math.min(segment.start.y, segment.end.y) - EPSILON &&
    point.y <= Math.max(segment.start.y, segment.end.y) + EPSILON
  )
}

function pairKey(a: PinEndpoint, b: PinEndpoint): string {
  return [a.deviceId + ':' + a.portId, b.deviceId + ':' + b.portId].sort().join('|')
}

function addBounds(bounds: Box | undefined, box: Box): Box {
  if (!bounds) return { ...box }
  return {
    minX: Math.min(bounds.minX, box.minX),
    minY: Math.min(bounds.minY, box.minY),
    maxX: Math.max(bounds.maxX, box.maxX),
    maxY: Math.max(bounds.maxY, box.maxY),
  }
}

function parseSheetSymbol(
  node: ListNode,
  warnings: string[],
  index: number,
): ParsedSheetSymbol | undefined {
  const name = readProperty(node, 'Sheetname') ?? readProperty(node, 'Sheet name') ?? ''
  const reference = readProperty(node, 'Reference')
  const file = readProperty(node, 'Sheetfile') ?? readProperty(node, 'Sheet file') ?? ''
  const atNode = namedChild(node, 'at')
  const sizeNode = namedChild(node, 'size')
  const at = atNode ? readAt(atNode, '层次图纸坐标') : undefined
  const sizeArgs = sizeNode ? listArgs(sizeNode) : []
  const width = Number(sizeArgs[0])
  const height = Number(sizeArgs[1])
  if (!at || !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    warnings.push(`第 ${index} 个层次化图纸块缺少有效的 at/size，已跳过`)
    return undefined
  }
  const pins: ParsedSheetSymbol['pins'] = []
  for (const pinNode of namedChildren(node, 'pin')) {
    const pinName = atom(pinNode) ?? ''
    const pinAt = namedChild(pinNode, 'at')
    if (!pinName || !pinAt) {
      warnings.push(`层次化图纸块「${name || file || index}」存在不完整的 sheet pin，已跳过该引脚`)
      continue
    }
    pins.push({
      name: pinName,
      shape: listArgs(pinNode)[1] ?? 'passive',
      point: readAt(pinAt, 'sheet pin 坐标'),
    })
  }
  let page: string | undefined
  for (const instances of namedChildren(node, 'instances')) {
    for (const project of namedChildren(instances, 'project')) {
      for (const path of namedChildren(project, 'path')) {
        const pageValue = atom(namedChild(path, 'page'))
        if (pageValue) {
          page = pageValue
          break
        }
      }
      if (page) break
    }
    if (page) break
  }
  return {
    reference,
    name,
    file,
    at,
    width,
    height,
    pins,
    uuid: atom(namedChild(node, 'uuid')),
    page,
  }
}

function findSheetSource(
  files: Record<string, string> | undefined,
  fileKey: string,
): string | undefined {
  if (!files) return undefined
  if (Object.prototype.hasOwnProperty.call(files, fileKey)) return files[fileKey]
  const base = fileKey.split(/[\\/]/).pop()
  for (const [key, value] of Object.entries(files)) {
    if (key === fileKey || key.split(/[\\/]/).pop() === base) return value
  }
  return undefined
}

function uniqueDeviceTag(base: string, used: Set<string>): string {
  const cleaned = base.trim() || 'SHEET'
  let candidate = cleaned
  let suffix = 1
  while (used.has(candidate)) {
    suffix += 1
    candidate = `${cleaned}_${suffix}`
  }
  used.add(candidate)
  return candidate
}

export function importKicadSchematic(
  text: string,
  options: KicadSchematicImportOptions = {},
): KicadSchematicImportResult {
  const root = parseSchematic(text)
  const warnings: string[] = []
  const requestedScale = options.scale ?? DEFAULT_SCALE
  const scale =
    Number.isFinite(requestedScale) && requestedScale > 0 ? requestedScale : DEFAULT_SCALE
  if (scale !== requestedScale) warnings.push(`scale 无效，已使用 ${DEFAULT_SCALE}`)
  const stats: KicadImportStats = {
    symbols: 0,
    wires: 0,
    labels: 0,
    nets: 0,
    powerSymbols: 0,
    skipped: 0,
    buses: 0,
    busEntries: 0,
    busMembers: 0,
    busEntryLinks: 0,
  }
  const devices: Device[] = []
  const importedPowerBuses: PowerBus[] = []
  const pins: PinEndpoint[] = []
  const powerPoints: PowerPoint[] = []
  const labels: LabelPoint[] = []
  const segments: Segment[] = []
  const busSegments: Segment[] = []
  const busEntrySegments: Segment[] = []
  const junctions: JunctionPoint[] = []
  const annotations: Array<KicadSchematicAnnotation & { rawPoint: Point }> = []
  const buses: Array<KicadSchematicBusGeometry & { rawPoints: Point[]; rawLabel?: Point }> = []
  const busEntries: Array<{ id: string; sheetId: string; start: Point; end: Point }> = []
  const unsupported: Record<string, number> = {}
  let bounds: Box | undefined
  let deviceIndex = 0
  let hiddenPinsSkipped = 0
  let pinlessPowerSymbols = 0
  const interfaceWireConnections: Wire[] = []
  let pinlessSymbols = 0
  const unknownLibraryIds = new Set<string>()
  const usedTags = new Set<string>()
  const sheets: Sheet[] = []
  const queue: SheetScope[] = []
  const importedSheetFiles = new Map<string, string>()
  let sheetSequence = 1
  const rootUuid = atom(namedChild(root, 'uuid'))
  queue.push({
    id: 'S1',
    name: 'KiCad 图纸',
    root,
    fileKey: '',
    ancestorFiles: [],
    instancePath: rootUuid ? `/${rootUuid}` : undefined,
  })

  const countUnsupported = (name: string) => {
    unsupported[name] = (unsupported[name] ?? 0) + 1
    stats.skipped += 1
  }

  for (let queueIndex = 0; queueIndex < queue.length; queueIndex += 1) {
    const scope = queue[queueIndex]
    const sheetRoot = scope.root
    const sheetId = scope.id
    sheets.push({
      id: sheetId,
      name: scope.name,
      folioNumber: scope.page ?? String(queueIndex + 1).padStart(2, '0'),
      ...(scope.parentSheetId ? { parentSheetId: scope.parentSheetId } : {}),
      ...(queueIndex === 0
        ? { sheetKind: 'overview' as const }
        : { sheetKind: 'subdiagram' as const, order: queueIndex }),
    })
    const library = resolveLibrarySymbols(sheetRoot, warnings)
    const deviceByReference = new Map<
      string,
      { device: Device; usedPortIds: Map<string, number>; units: Set<number> }
    >()
    const placedNodes = namedChildren(sheetRoot, 'symbol')
    for (let index = 0; index < placedNodes.length; index += 1) {
      const placed = parsePlacedSymbol(placedNodes[index], warnings, index + 1, scope.instancePath)
      if (!placed) {
        stats.symbols += 1
        stats.skipped += 1
        continue
      }
      stats.symbols += 1
      const symbol = library.get(placed.libId) ?? library.get(shortSymbolName(placed.libId))
      if (!symbol) {
        stats.skipped += 1
        unknownLibraryIds.add(placed.libId)
        continue
      }
      const items = selectedLibraryItems(symbol, placed.unit)
      const isPower =
        placed.reference.startsWith('#') || symbol.power || placed.libId.startsWith('power:')
      const unitPins = items
        .filter((item): item is Extract<LibraryItem, { kind: 'pin' }> => item.kind === 'pin')
        .map((item) => item.pin)
      // KiCad 电源符号常用隐藏引脚表示电气连接点；它们不显示，但必须参与网络合并。
      const powerPins = isPower ? unitPins : []
      const visiblePins = isPower ? powerPins : unitPins.filter((pin) => !pin.hidden)
      const hiddenPinCount = isPower ? 0 : unitPins.length - visiblePins.length
      stats.skipped += hiddenPinCount
      hiddenPinsSkipped += hiddenPinCount
      const box = libraryBox(items)
      const transformed = transformedBox(box, placed)
      bounds = addBounds(bounds, transformed)
      for (const pin of visiblePins) {
        bounds = addBounds(
          bounds,
          normalizeBox(
            transformPoint(pin, placed.at, placed.angle, placed.mirror),
            transformPoint(pin, placed.at, placed.angle, placed.mirror),
          ),
        )
      }
      if (isPower) {
        stats.powerSymbols += 1
        const name = placed.value || symbol.shortName
        for (const pin of powerPins) {
          const point = transformPoint(pin, placed.at, placed.angle, placed.mirror)
          powerPoints.push({
            point,
            name,
            mergeByName: !placed.reference.startsWith('#FLG'),
            sheetId,
          })
        }
        if (powerPins.length === 0) {
          stats.skipped += 1
          pinlessPowerSymbols += 1
        }
        continue
      }

      if (placed.extensionKind === 'powerBus') {
        const point = {
          x: placed.at.x,
          y: placed.at.y,
        }
        const usedPortIds = new Map<string, number>()
        const portLayouts = portLayout(visiblePins, box, placed.mirror)
        const extensionPorts: DevicePort[] = visiblePins.map((pin, index) => {
          const baseId = pin.number || `pin_${index + 1}`
          const count = (usedPortIds.get(baseId) ?? 0) + 1
          usedPortIds.set(baseId, count)
          return {
            id: count === 1 ? baseId : `${baseId}__${count}`,
            label: pin.name && pin.name !== '~' ? pin.name : pin.number,
            side: portLayouts[index].side,
            offset: portLayouts[index].offset,
            electricalType: pin.electricalType,
            pinNumber: pin.number,
          }
        })
        importedPowerBuses.push({
          id:
            readElecanvsExtension(placed.node)?.id || `power_bus_${importedPowerBuses.length + 1}`,
          tag: placed.reference,
          name: placed.value || symbol.shortName,
          conductors: visiblePins.map((pin) => pin.number).filter(Boolean),
          signalType: 'generic',
          x: point.x,
          y: point.y,
          width: (transformed.maxX - transformed.minX) * scale,
          height: (transformed.maxY - transformed.minY) * scale,
          sheetId,
          ports: extensionPorts,
        })
        visiblePins.forEach((pin, index) => {
          pins.push({
            point: transformPoint(pin, placed.at, placed.angle, placed.mirror),
            definition: pin,
            deviceId: importedPowerBuses[importedPowerBuses.length - 1].id,
            portId: extensionPorts[index].id,
            sheetId,
          })
        })
        continue
      }

      const mapping = chooseSymbol(placed, symbol, visiblePins, scale)
      const reference = placed.reference || `U?${deviceIndex + 1}`
      const aggregateKey =
        placed.reference && !placed.reference.startsWith('U?') ? placed.reference : undefined
      let accumulator = aggregateKey ? deviceByReference.get(aggregateKey) : undefined
      if (accumulator && accumulator.device.meta?.kicadLibId !== placed.libId) {
        warnings.push(
          `位号 ${reference} 被不同符号复用（${String(accumulator.device.meta?.kicadLibId)} / ${placed.libId}），按独立设备保留`,
        )
        accumulator = undefined
      }
      const usedPortIds = accumulator?.usedPortIds ?? new Map<string, number>()
      const portLayouts = portLayout(visiblePins, box, placed.mirror)
      const ports: DevicePort[] = visiblePins.map((pin, pinIndex) => {
        const baseId = pin.number || `pin_${pinIndex + 1}`
        const count = (usedPortIds.get(baseId) ?? 0) + 1
        usedPortIds.set(baseId, count)
        const portId = count === 1 ? baseId : `${baseId}__${count}`
        const layout = portLayouts[pinIndex]
        return {
          id: portId,
          label: pin.name && pin.name !== '~' ? pin.name : pin.number || `Pin ${pinIndex + 1}`,
          side: layout.side,
          offset: layout.offset,
          electricalType: pin.electricalType,
          pinNumber: pin.number,
        }
      })
      if (visiblePins.length === 0) {
        stats.skipped += 1
        pinlessSymbols += 1
      }
      let device: Device
      if (accumulator) {
        device = accumulator.device
        device.ports.push(...ports)
        accumulator.units.add(placed.unit)
        const units = [...accumulator.units].sort((a, b) => a - b)
        device.meta = {
          ...device.meta,
          kicadUnits: units.join(','),
          kicadMergedUnits: units.length,
        }
      } else {
        const deviceId = `dev_${++deviceIndex}`
        const meta: Record<string, string | number | boolean> = {
          kicadLibId: placed.libId,
          kicadSymbol: symbol.shortName,
          kicadUnit: placed.unit,
          kicadUnits: String(placed.unit),
        }
        if (placed.footprint !== undefined) meta.kicadFootprint = placed.footprint
        const center = {
          x: (transformed.minX + transformed.maxX) / 2,
          y: (transformed.minY + transformed.maxY) / 2,
        }
        device = {
          id: deviceId,
          tag: reference,
          symbolId: mapping.symbolId,
          name: placed.value || symbol.shortName,
          category: 'KiCad 导入',
          width: mapping.width,
          height: mapping.height,
          x: center.x,
          y: center.y,
          rotation: placed.angle,
          spec: placed.value || symbol.shortName,
          ports,
          meta,
          sheetId,
        }
        devices.push(device)
        usedTags.add(device.tag)
        if (aggregateKey) {
          deviceByReference.set(aggregateKey, {
            device,
            usedPortIds,
            units: new Set([placed.unit]),
          })
        }
      }
      visiblePins.forEach((pin, pinIndex) => {
        pins.push({
          point: transformPoint(pin, placed.at, placed.angle, placed.mirror),
          definition: pin,
          deviceId: device.id,
          portId: ports[pinIndex].id,
          sheetId,
        })
      })
    }
    for (const wire of namedChildren(sheetRoot, 'wire')) {
      const pts = namedChild(wire, 'pts')
      const points = pts ? namedChildren(pts, 'xy').map((point) => readAt(point, '导线坐标')) : []
      if (points.length < 2) {
        countUnsupported('wire')
        warnings.push('已跳过坐标点不足的导线')
        continue
      }
      stats.wires += 1
      for (let index = 0; index < points.length - 1; index += 1) {
        segments.push({ start: points[index], end: points[index + 1], sheetId })
        bounds = addBounds(bounds, normalizeBox(points[index], points[index + 1]))
      }
    }

    // 总线只记录几何（供标签识别与边界），不并入电气连通：KiCad 的总线是一束网络。
    for (const bus of namedChildren(sheetRoot, 'bus')) {
      const pts = namedChild(bus, 'pts')
      const points = pts ? namedChildren(pts, 'xy').map((point) => readAt(point, '总线坐标')) : []
      if (points.length < 2) {
        countUnsupported('bus')
        warnings.push('已跳过坐标点不足的总线')
        continue
      }
      stats.buses += 1
      for (let index = 0; index < points.length - 1; index += 1) {
        busSegments.push({ start: points[index], end: points[index + 1], sheetId })
        bounds = addBounds(bounds, normalizeBox(points[index], points[index + 1]))
      }
    }

    // 总线入口 (at x y) + (size dx dy)：连接导线端与总线端的斜线，按导线线段参与连通。
    for (const entry of namedChildren(sheetRoot, 'bus_entry')) {
      const at = readAt(namedChild(entry, 'at'), 'bus_entry 坐标')
      const sizeArgs = listArgs(namedChild(entry, 'size') ?? { list: [] })
      const dx = Number(sizeArgs[0])
      const dy = Number(sizeArgs[1])
      if (!Number.isFinite(dx) || !Number.isFinite(dy) || (dx === 0 && dy === 0)) {
        countUnsupported('bus_entry')
        warnings.push('已跳过缺少有效 size 的 bus_entry')
        continue
      }
      const end = { x: at.x + dx, y: at.y + dy }
      stats.busEntries += 1
      segments.push({ start: at, end, sheetId })
      busEntrySegments.push({ start: at, end, sheetId })
      busEntries.push({
        id: atom(namedChild(entry, 'uuid')) ?? `bus_entry_${busEntries.length + 1}`,
        sheetId,
        start: at,
        end,
      })
      bounds = addBounds(bounds, normalizeBox(at, end))
    }

    for (const junction of namedChildren(sheetRoot, 'junction')) {
      const point = readAt(namedChild(junction, 'at'), 'junction 坐标')
      junctions.push({ ...point, sheetId })
      bounds = addBounds(bounds, normalizeBox(point, point))
    }

    for (const kind of ['label', 'global_label', 'hierarchical_label'] as const) {
      for (const label of namedChildren(sheetRoot, kind)) {
        const point = readAt(namedChild(label, 'at'), `${kind} 坐标`)
        const name = atom(label) ?? ''
        stats.labels += 1
        bounds = addBounds(bounds, normalizeBox(point, point))
        if (name) labels.push({ point, name, kind, sheetId })
      }
    }

    for (const noConnect of namedChildren(sheetRoot, 'no_connect')) {
      const point = readAt(namedChild(noConnect, 'at'), 'no_connect 坐标')
      annotations.push({
        id: atom(namedChild(noConnect, 'uuid')) ?? `no_connect_${annotations.length + 1}`,
        kind: 'no_connect',
        sheetId,
        x: point.x,
        y: point.y,
        rawPoint: point,
      })
      // Kept as a non-IR annotation extension; still counted for compatibility.
      countUnsupported('no_connect')
    }
    for (const text of namedChildren(sheetRoot, 'text')) {
      const point = readAt(namedChild(text, 'at'), 'text 坐标')
      const atArgs = listArgs(namedChild(text, 'at') ?? { list: [] })
      annotations.push({
        id: atom(namedChild(text, 'uuid')) ?? `text_${annotations.length + 1}`,
        kind: 'text',
        sheetId,
        x: point.x,
        y: point.y,
        text: atom(text) ?? '',
        angle: Number(atArgs[2] ?? 0),
        rawPoint: point,
      })
      countUnsupported('text')
    }
    for (const kind of ['polyline', 'arc']) {
      const count = namedChildren(sheetRoot, kind).length
      if (count > 0) countUnsupported(kind)
    }
    // elecanvs writes exact bus/bus_entry geometry in a namespaced property so
    // it survives a round trip without pretending a KiCad bus is one net.
    const busExtension = readProperty(sheetRoot, 'Elecanvs Buses')
    if (busExtension) {
      try {
        const parsed = JSON.parse(busExtension) as Array<{
          id: string
          points: Point[]
          label?: string
          labelPosition?: Point
        }>
        for (const bus of parsed) {
          if (!bus.id || !Array.isArray(bus.points) || bus.points.length < 2) continue
          const rawPoints = bus.points
          buses.push({
            id: bus.id,
            sheetId,
            points: rawPoints.map((point) => ({ ...point })),
            label: bus.label,
            labelPosition: bus.labelPosition,
            rawPoints,
            rawLabel: bus.labelPosition,
          })
        }
      } catch {
        warnings.push('Elecanvs Buses 扩展不是有效 JSON，已忽略')
      }
    }

    // 层次化图纸：父图纸中的 (sheet ...) 符号 → 块设备 + 子图纸入队递归导入。
    const sheetNodes = namedChildren(sheetRoot, 'sheet')
    for (let sheetNodeIndex = 0; sheetNodeIndex < sheetNodes.length; sheetNodeIndex += 1) {
      const parsedSheet = parseSheetSymbol(sheetNodes[sheetNodeIndex], warnings, sheetNodeIndex + 1)
      if (!parsedSheet) {
        stats.skipped += 1
        continue
      }
      const sheetName = parsedSheet.name.trim() || `子图纸 ${sheetSequence + 1}`
      const fileKey = parsedSheet.file.trim()
      if (!fileKey) {
        warnings.push(`层次化图纸块「${sheetName}」缺少 Sheetfile 属性，已跳过`)
        stats.skipped += 1
        continue
      }
      if (scope.ancestorFiles.includes(fileKey) || scope.fileKey === fileKey) {
        warnings.push(
          `层次化图纸存在循环引用「${[...scope.ancestorFiles, fileKey].join(' → ')}」，已跳过`,
        )
        stats.skipped += 1
        continue
      }
      const repeatedSheetId = importedSheetFiles.get(fileKey)
      if (repeatedSheetId) {
        warnings.push(
          `子图纸文件「${fileKey}」被多次引用（已作为 ${repeatedSheetId} 导入），重复的层次化图纸块「${sheetName}」已跳过`,
        )
        stats.skipped += 1
        continue
      }
      const childText = findSheetSource(options.sheetFiles, fileKey)
      if (childText === undefined) {
        warnings.push(
          `未提供子图纸「${fileKey}」的内容（请通过 sheetFiles 传入），层次化图纸块「${sheetName}」已跳过`,
        )
        stats.skipped += 1
        continue
      }
      let childRoot: ListNode
      try {
        childRoot = parseSchematic(childText)
      } catch (error) {
        warnings.push(
          `子图纸「${fileKey}」解析失败：${error instanceof Error ? error.message : String(error)}`,
        )
        stats.skipped += 1
        continue
      }
      const childId = `S${sheetSequence + 1}`
      sheetSequence += 1
      importedSheetFiles.set(fileKey, childId)
      const blockPorts: DevicePort[] = []
      const pinPorts: Array<{ pin: ParsedSheetSymbol['pins'][number]; portId: string }> = []
      const usedPortIds = new Set<string>()
      for (const pin of parsedSheet.pins) {
        let portId = pin.name
        let suffix = 1
        while (usedPortIds.has(portId)) {
          suffix += 1
          portId = `${pin.name}__${suffix}`
        }
        usedPortIds.add(portId)
        const distances = [
          { side: 'left' as const, distance: Math.abs(pin.point.x - parsedSheet.at.x) },
          {
            side: 'right' as const,
            distance: Math.abs(pin.point.x - (parsedSheet.at.x + parsedSheet.width)),
          },
          { side: 'top' as const, distance: Math.abs(pin.point.y - parsedSheet.at.y) },
          {
            side: 'bottom' as const,
            distance: Math.abs(pin.point.y - (parsedSheet.at.y + parsedSheet.height)),
          },
        ]
        distances.sort((a, b) => a.distance - b.distance)
        const side = distances[0].side
        const rawOffset =
          side === 'left' || side === 'right'
            ? (pin.point.y - parsedSheet.at.y) / parsedSheet.height
            : (pin.point.x - parsedSheet.at.x) / parsedSheet.width
        const offset = Number(Math.min(0.98, Math.max(0.02, rawOffset)).toFixed(4))
        blockPorts.push({
          id: portId,
          label: pin.name,
          side,
          offset,
          electricalType: ELECTRICAL_TYPE_MAP[pin.shape] ?? 'generic',
        })
        pinPorts.push({ pin, portId })
      }
      const blockId = `dev_${++deviceIndex}`
      const blockTag = uniqueDeviceTag(parsedSheet.reference || sheetName, usedTags)
      devices.push({
        id: blockId,
        tag: blockTag,
        symbolId: 'generic_component',
        name: sheetName,
        category: 'KiCad 层次图纸',
        width: parsedSheet.width * scale,
        height: parsedSheet.height * scale,
        x: parsedSheet.at.x + parsedSheet.width / 2,
        y: parsedSheet.at.y + parsedSheet.height / 2,
        sheetId,
        childSheetId: childId,
        ports: blockPorts,
        meta: { kicadSheetFile: fileKey },
      })
      for (const { pin, portId } of pinPorts) {
        pins.push({
          point: pin.point,
          definition: {
            x: pin.point.x,
            y: pin.point.y,
            angle: 0,
            length: 0,
            name: pin.name,
            number: portId,
            electricalType: ELECTRICAL_TYPE_MAP[pin.shape] ?? 'generic',
            hidden: false,
          },
          deviceId: blockId,
          portId,
          sheetId,
        })
      }
      const childUuid = parsedSheet.uuid
      queue.push({
        id: childId,
        name: sheetName,
        root: childRoot,
        fileKey,
        parentSheetId: sheetId,
        parentBlockId: blockId,
        parentBlockTag: blockTag,
        parentPinPorts: new Map(pinPorts.map(({ pin, portId }) => [pin.name, portId])),
        parentPinTypes: new Map(
          pinPorts.map(({ pin, portId }) => [portId, ELECTRICAL_TYPE_MAP[pin.shape] ?? 'generic']),
        ),
        ancestorFiles: [...scope.ancestorFiles, fileKey],
        instancePath:
          scope.instancePath && childUuid
            ? `${scope.instancePath}/${childUuid}`
            : scope.instancePath,
        page: parsedSheet.page,
      })
      bounds = addBounds(
        bounds,
        normalizeBox(parsedSheet.at, {
          x: parsedSheet.at.x + parsedSheet.width,
          y: parsedSheet.at.y + parsedSheet.height,
        }),
      )
    }

    // 子图纸的 hierarchical_label 与父图纸 sheet pin 同名 → 建立跨层接口设备（meta.sheetInterface）。
    if (scope.parentBlockId && scope.parentPinPorts) {
      const hierarchicalLabels = labels.filter(
        (label) => label.sheetId === sheetId && label.kind === 'hierarchical_label',
      )
      const labelByName = new Map<string, LabelPoint>()
      for (const label of hierarchicalLabels) {
        if (!labelByName.has(label.name)) labelByName.set(label.name, label)
      }
      for (const [pinName, portId] of scope.parentPinPorts) {
        const label = labelByName.get(pinName)
        if (!label) {
          warnings.push(
            `子图纸「${scope.name}」缺少与 sheet pin「${pinName}」同名的 hierarchical_label，该端口未连接`,
          )
          continue
        }
        const ifaceSize = 36
        const ifaceId = `dev_${++deviceIndex}`
        const ifaceTag = uniqueDeviceTag(
          `IF_${scope.parentBlockTag ?? 'SHEET'}_${pinName}`,
          usedTags,
        )
        const interfaceType = scope.parentPinTypes?.get(portId) ?? 'signal_io'
        devices.push({
          id: ifaceId,
          tag: ifaceTag,
          symbolId: 'terminal_block',
          name: `${scope.parentBlockTag ?? scope.name}.${pinName}`,
          category: 'terminal',
          width: ifaceSize,
          height: ifaceSize,
          // Device.x/y 是外框左上角；左端口锚点必须落在 hierarchical_label 上。
          x: label.point.x,
          y: label.point.y - ifaceSize / 2 / scale,
          sheetId,
          ports: [
            {
              id: '1',
              label: pinName,
              side: 'left',
              offset: 0.5,
              electricalType: interfaceType,
            },
          ],
          meta: {
            sheetInterface: true,
            interfacePortId: portId,
            parentDeviceId: scope.parentBlockId,
          },
        })
        pins.push({
          point: label.point,
          definition: {
            x: label.point.x,
            y: label.point.y,
            angle: 0,
            length: 0,
            name: pinName,
            number: '1',
            electricalType: interfaceType,
            hidden: false,
          },
          deviceId: ifaceId,
          portId: '1',
          sheetId,
        })
        // KiCad 允许 hierarchical_label 与元件引脚同点直连；IR 的连通模型只读 Wire，
        // 因此把这类同点连接固化为接口设备到引脚的显式导线，避免导出往返后丢失跨层网络。
        for (const pin of pins) {
          if (
            pin.deviceId !== ifaceId &&
            pin.sheetId === sheetId &&
            Math.abs(pin.point.x - label.point.x) < 1e-6 &&
            Math.abs(pin.point.y - label.point.y) < 1e-6
          ) {
            interfaceWireConnections.push({
              id: `w_iface_${ifaceId}_${pin.deviceId}_${pin.portId}`,
              label: '',
              source: { deviceId: ifaceId, portId: '1' },
              target: { deviceId: pin.deviceId, portId: pin.portId },
              signalType: 'generic',
              sheetId,
            })
          }
        }
      }
      for (const label of hierarchicalLabels) {
        if (!scope.parentPinPorts.has(label.name)) {
          warnings.push(
            `子图纸「${scope.name}」的 hierarchical_label「${label.name}」在父图纸没有同名 sheet pin，已按本页标签处理`,
          )
        }
      }
    }
  }

  if (hiddenPinsSkipped > 0) {
    warnings.push(`已跳过 ${hiddenPinsSkipped} 个隐藏引脚（隐藏电源/使能引脚不参与布线）`)
  }
  if (pinlessPowerSymbols > 0) {
    warnings.push(`${pinlessPowerSymbols} 个电源符号没有可见引脚，已忽略`)
  }
  if (pinlessSymbols > 0) {
    warnings.push(`${pinlessSymbols} 个符号在所选 unit 中没有可见引脚`)
  }
  if (unknownLibraryIds.size > 0) {
    warnings.push(
      `${unknownLibraryIds.size} 个库符号未定义，相关实例已跳过：${[...unknownLibraryIds].join('、')}`,
    )
  }
  if (Object.keys(unsupported).length > 0) {
    warnings.push(
      `已忽略不支持的图纸图元：${Object.entries(unsupported)
        .map(([name, count]) => `${name}×${count}`)
        .join('、')}`,
    )
  }
  if (stats.symbols === 0 && segments.length === 0) {
    warnings.push('图纸中未找到符号或导线，已生成空文档')
  } else if (segments.length > 0 && pins.length === 0) {
    warnings.push('导线未连接任何设备引脚，未生成网络')
  }

  const nets: Net[] = []
  const wires: Wire[] = []
  wires.push(...interfaceWireConnections)
  let autoNetIndex = 0
  let wireIndex = 0
  for (const sheet of sheets) {
    const sheetId = sheet.id
    const sheetPins = pins.filter((pin) => pin.sheetId === sheetId)
    const sheetLabels = labels.filter((label) => label.sheetId === sheetId)
    const sheetPowers = powerPoints.filter((power) => power.sheetId === sheetId)
    const sheetSegments = segments.filter((segment) => segment.sheetId === sheetId)
    const sheetJunctions = junctions.filter((junction) => junction.sheetId === sheetId)
    const sheetBuses = busSegments.filter((bus) => bus.sheetId === sheetId)
    const sheetBusEntries = busEntrySegments.filter((entry) => entry.sheetId === sheetId)
    const dsu = new DisjointSet()
    const allPoints = new Map<string, Point>()
    const addPoint = (point: Point) => {
      const key = pointKey(point)
      allPoints.set(key, point)
      dsu.add(key)
      return key
    }
    sheetSegments.forEach((segment, index) => {
      const startKey = addPoint(segment.start)
      const endKey = addPoint(segment.end)
      const segmentKey = `segment_${index}`
      dsu.add(segmentKey)
      dsu.union(segmentKey, startKey)
      dsu.union(segmentKey, endKey)
    })
    const pinPointKeys = sheetPins.map((pin) => addPoint(pin.point))
    const powerPointKeys = sheetPowers.map((power) => addPoint(power.point))
    const labelPointKeys = sheetLabels.map((label) => addPoint(label.point))
    sheetJunctions.forEach(addPoint)

    // 落在导线中部的引脚、接 junction、标签和另一条导线端点都合并到该线段。
    for (const [key, point] of allPoints) {
      sheetSegments.forEach((segment, index) => {
        if (pointOnSegment(point, segment)) dsu.union(key, `segment_${index}`)
      })
    }

    const connectedLabels = sheetLabels
      .map((label, index) => ({ ...label, index, key: labelPointKeys[index] }))
      .filter((label) => sheetSegments.some((segment) => pointOnSegment(label.point, segment)))
    // 落在总线上的标签（如 D[0..7]）是总线名，不展开为网络，也不算孤立标签。
    const busLabels = sheetLabels.filter(
      (label) =>
        !sheetSegments.some((segment) => pointOnSegment(label.point, segment)) &&
        sheetBuses.some((segment) => pointOnSegment(label.point, segment)),
    )
    const labelsByName = new Map<string, string>()
    connectedLabels.forEach((label) => {
      const existing = labelsByName.get(label.name)
      if (existing === undefined) labelsByName.set(label.name, label.key)
      else dsu.union(existing, label.key)
    })
    const orphanLabels = sheetLabels.length - connectedLabels.length - busLabels.length
    if (orphanLabels > 0) {
      warnings.push(`${orphanLabels} 个标签未落在任何导线上，已忽略`)
    }

    // ---- 向量总线成员展开（P4-4）：总线标签 D[0..7] 展开为成员网络 D0…D7 ----
    // 总线段按几何连通聚成总线组：共享端点或端点落在另一段上视为同一条总线。
    const busDsu = new DisjointSet()
    sheetBuses.forEach((segment, index) => {
      const key = `bus_${index}`
      busDsu.add(key)
      busDsu.union(key, `buspt_${pointKey(segment.start)}`)
      busDsu.union(key, `buspt_${pointKey(segment.end)}`)
    })
    for (let left = 0; left < sheetBuses.length; left += 1) {
      for (let right = left + 1; right < sheetBuses.length; right += 1) {
        const a = sheetBuses[left]
        const b = sheetBuses[right]
        if (
          pointOnSegment(a.start, b) ||
          pointOnSegment(a.end, b) ||
          pointOnSegment(b.start, a) ||
          pointOnSegment(b.end, a)
        ) {
          busDsu.union(`bus_${left}`, `bus_${right}`)
        }
      }
    }
    const busRootAtPoint = (point: Point): string | null => {
      for (let index = 0; index < sheetBuses.length; index += 1) {
        if (pointOnSegment(point, sheetBuses[index])) return busDsu.find(`bus_${index}`)
      }
      return null
    }
    const busMembersByRoot = new Map<string, Set<string>>()
    const busLabelByRoot = new Map<string, string>()
    for (const label of busLabels) {
      const root = busRootAtPoint(label.point)
      if (root === null) continue
      const members = expandKicadBusLabel(label.name)
      if (!members) continue
      const existing = busMembersByRoot.get(root) ?? new Set<string>()
      for (const member of members) existing.add(member)
      busMembersByRoot.set(root, existing)
      if (!busLabelByRoot.has(root)) busLabelByRoot.set(root, label.name)
    }
    const memberNetIds = new Map<string, string>()
    for (const members of busMembersByRoot.values()) {
      for (const member of members) {
        if (memberNetIds.has(member)) continue
        const netId = `net_${nets.length + 1}`
        nets.push({ id: netId, name: member, signalType: inferSignalType(member) })
        memberNetIds.set(member, netId)
        stats.nets += 1
        stats.busMembers += 1
      }
    }
    // bus_entry 一端落在总线上时，按另一端导线上的成员标签归属到总线成员。
    for (const entry of sheetBusEntries) {
      const startRoot = busRootAtPoint(entry.start)
      const endRoot = busRootAtPoint(entry.end)
      const busRoot = startRoot ?? endRoot
      if (busRoot === null) continue
      const members = busMembersByRoot.get(busRoot)
      if (!members || members.size === 0) continue
      const offBus = [entry.start, entry.end].filter((point) => busRootAtPoint(point) === null)
      const candidates = offBus.length > 0 ? offBus : [entry.start, entry.end]
      const attachedNames = new Set<string>()
      for (const point of candidates) {
        const componentRoot = dsu.find(pointKey(point))
        for (const label of connectedLabels) {
          if (dsu.find(label.key) === componentRoot) attachedNames.add(label.name)
        }
      }
      const matched = [...attachedNames].filter((name) => members.has(name))
      if (matched.length > 0) {
        stats.busEntryLinks += 1
      } else {
        const busLabel = busLabelByRoot.get(busRoot) ?? '?'
        const preview = [...members].slice(0, 8).join('、') + (members.size > 8 ? '…' : '')
        warnings.push(
          `bus_entry 连接的导线没有匹配总线 ${busLabel} 的成员标签（成员：${preview}），未归属到总线成员`,
        )
      }
    }

    const connectedPowerPoints = sheetPowers
      .map((power, index) => ({ power, index }))
      .filter(({ power }) => sheetSegments.some((segment) => pointOnSegment(power.point, segment)))
    const powersByName = new Map<string, string>()
    connectedPowerPoints.forEach(({ power, index }) => {
      const key = powerPointKeys[index]
      if (!power.mergeByName) return
      const existing = powersByName.get(power.name)
      if (existing === undefined) powersByName.set(power.name, key)
      else dsu.union(existing, key)
    })

    const pinsByPoint = new Map<string, PinEndpoint[]>()
    sheetPins.forEach((pin, index) => {
      const key = pinPointKeys[index]
      const list = pinsByPoint.get(key) ?? []
      list.push(pin)
      pinsByPoint.set(key, list)
    })
    const directPairs = new Set<string>()
    sheetSegments.forEach((segment) => {
      const startPins = pinsByPoint.get(pointKey(segment.start)) ?? []
      const endPins = pinsByPoint.get(pointKey(segment.end)) ?? []
      for (const start of startPins) {
        for (const end of endPins) directPairs.add(pairKey(start, end))
      }
    })

    const componentPins = new Map<string, Array<{ pin: PinEndpoint; key: string }>>()
    sheetPins.forEach((pin, index) => {
      const key = pinPointKeys[index]
      const rootKey = dsu.find(key)
      const component = componentPins.get(rootKey) ?? []
      component.push({ pin, key })
      componentPins.set(rootKey, component)
    })

    const componentOrder = [...componentPins.entries()].sort(([a], [b]) => a.localeCompare(b))
    for (const [componentKey, component] of componentOrder) {
      if (component.length < 2) continue
      const attachedLabels = connectedLabels.filter((label) => dsu.find(label.key) === componentKey)
      attachedLabels.sort((a, b) => labelPriority(a.kind) - labelPriority(b.kind))
      const attachedPowers = sheetPowers
        .map((power, index) => ({ ...power, key: powerPointKeys[index] }))
        .filter((power) => dsu.find(power.key) === componentKey)
      attachedPowers.sort((a, b) => a.name.localeCompare(b.name))
      let name = attachedLabels[0]?.name ?? attachedPowers[0]?.name ?? `N$${++autoNetIndex}`
      if (!attachedLabels[0] && attachedPowers[0]) name = attachedPowers[0].name
      const namedSources = [
        ...attachedLabels.map((label) => label.name),
        ...attachedPowers.map((power) => power.name),
      ]
      const distinctNames = [...new Set(namedSources)]
      if (distinctNames.length > 1) {
        warnings.push(`网络 ${name} 存在多个名称（${distinctNames.join('、')}），已按优先级选择`)
      }
      const memberNetId = memberNetIds.get(name)
      const netId = memberNetId ?? `net_${nets.length + 1}`
      const signalType = inferSignalType(name)
      if (memberNetId === undefined) {
        nets.push({ id: netId, name, signalType })
        stats.nets += 1
      }
      const localParent = component.map((_, index) => index)
      const localFind = (value: number): number => {
        let root = value
        while (localParent[root] !== root) root = localParent[root]
        let cursor = value
        while (localParent[cursor] !== cursor) {
          const next = localParent[cursor]
          localParent[cursor] = root
          cursor = next
        }
        return root
      }
      const localUnion = (a: number, b: number) => {
        const rootA = localFind(a)
        const rootB = localFind(b)
        if (rootA !== rootB) localParent[rootB] = rootA
      }
      const pushWire = (from: PinEndpoint, to: PinEndpoint) => {
        if (from.deviceId === to.deviceId) {
          warnings.push(`设备 ${from.deviceId} 的不同引脚在同一网络 ${name} 中，已生成短接导线`)
        }
        wires.push({
          id: `w_${++wireIndex}`,
          label: name,
          source: { deviceId: from.deviceId, portId: from.portId },
          target: { deviceId: to.deviceId, portId: to.portId },
          signalType,
          netId,
          routeMode: 'orth',
          sheetId,
        })
      }
      // 直接脚对脚导线是物理事实，必须逐一保留；不能因为它们已经连通就丢弃。
      for (let left = 0; left < component.length; left += 1) {
        for (let right = left + 1; right < component.length; right += 1) {
          if (!directPairs.has(pairKey(component[left].pin, component[right].pin))) continue
          localUnion(left, right)
          pushWire(component[left].pin, component[right].pin)
        }
      }
      // 其余引脚用星形拓扑补齐，保证每个网络的逻辑连通性可重建。
      const hub = component[0].pin
      for (let index = 1; index < component.length; index += 1) {
        if (localFind(0) === localFind(index)) continue
        localUnion(0, index)
        pushWire(hub, component[index].pin)
      }
    }
  }

  const min = bounds ?? { minX: 0, minY: 0, maxX: 0, maxY: 0 }
  const originX = Number(readProperty(root, 'Elecanvs Origin X'))
  const originY = Number(readProperty(root, 'Elecanvs Origin Y'))
  const toCanvas = (point: Point): Point => ({
    x: Number.isFinite(originX)
      ? point.x * scale + originX
      : (point.x - min.minX) * scale + MIN_MARGIN,
    y: Number.isFinite(originY)
      ? point.y * scale + originY
      : (point.y - min.minY) * scale + MIN_MARGIN,
  })
  for (const device of devices) {
    const point = toCanvas(device)
    device.x = point.x - device.width / 2
    device.y = point.y - device.height / 2
  }
  for (const bus of importedPowerBuses) {
    const point = toCanvas(bus)
    bus.x = point.x
    bus.y = point.y
  }

  const titleBlock = namedChild(root, 'title_block')
  const importedTitle = titleBlock ? atom(namedChild(titleBlock, 'title')) : undefined
  const revision = titleBlock ? atom(namedChild(titleBlock, 'rev')) : undefined
  const document: KicadSchematicDocument = {
    schemaVersion: ELECANVS_SCHEMA_VERSION,
    id: options.id ?? createId('kicad'),
    title: importedTitle || options.title || 'KiCad 导入图纸',
    domain: 'hybrid',
    standard: 'IEC 60617',
    metadata: {
      project: 'KiCad Import',
      description: 'Imported from KiCad schematic (.kicad_sch)',
      ...(revision !== undefined ? { revision } : {}),
      updatedAt: new Date().toISOString(),
    },
    sheets,
    devices,
    wires,
    nets,
    harnesses: [],
    ...(importedPowerBuses.length > 0 ? { powerBuses: importedPowerBuses } : {}),
  }
  const extensions: KicadSchematicExtensionMetadata | undefined =
    annotations.length > 0 || buses.length > 0 || busEntries.length > 0
      ? {
          annotations: annotations.map(({ rawPoint, ...annotation }) => ({
            ...annotation,
            x: toCanvas(rawPoint).x,
            y: toCanvas(rawPoint).y,
          })),
          buses: buses.map(({ rawPoints, rawLabel, ...bus }) => ({
            ...bus,
            points: rawPoints.map(toCanvas),
            ...(rawLabel ? { labelPosition: toCanvas(rawLabel) } : {}),
          })),
          busEntries: busEntries.map((entry) => ({
            ...entry,
            start: toCanvas(entry.start),
            end: toCanvas(entry.end),
          })),
        }
      : undefined
  const validation = validateDocument(document)
  if (!validation.valid) {
    const details = validation.issues.map((issue) => `${issue.path}: ${issue.message}`).join('；')
    throw new Error(`Invalid KiCad schematic: 导入结果未通过 IR 校验（${details}）`)
  }
  return { document, ...(extensions ? { extensions } : {}), warnings, stats }
}

function labelPriority(kind: LabelPoint['kind']): number {
  if (kind === 'global_label') return 0
  if (kind === 'label') return 1
  return 2
}
