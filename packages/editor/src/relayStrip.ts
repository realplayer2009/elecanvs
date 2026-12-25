import { createId } from '@elecanvs/ir'
import type { Device, DevicePort, ElecanvsDocument, PortSide } from '@elecanvs/ir'

/**
 * 多路继电器组（relay strip）：编辑器专用的参数化图元，类似端子排。
 * 每个单元是一只 1NO/1NC 转换触点继电器，三个接线端从左到右（竖向时为从上到下）
 * 依次为 NO、COM、NC —— COM 始终位于中间，方便把多路继电器排成一排统一接线。
 * 它不进入内置符号库（保持 94 个符号的稳定计数），而是通过 IR 的 Device + meta 持久化。
 */
export const RELAY_STRIP_SYMBOL_ID = 'relay_strip'
export const RELAY_STRIP_DEFAULT_UNITS = 4
export const RELAY_STRIP_MIN_UNITS = 1
export const RELAY_STRIP_MAX_UNITS = 32
export const RELAY_STRIP_MIN_NUMBER = 1
export const RELAY_STRIP_MAX_NUMBER = 999
/** 横向排列时每个单元的宽度（px），也就是器件的宽度 / 路数。 */
export const RELAY_STRIP_UNIT_WIDTH = 96
/** 横向排列时器件高度（px）。 */
export const RELAY_STRIP_UNIT_HEIGHT = 132
/** 竖向排列时器件宽度（px）。 */
export const RELAY_STRIP_VERTICAL_WIDTH = 132
/** 竖向排列时每个单元的高度（px）。 */
export const RELAY_STRIP_VERTICAL_UNIT_HEIGHT = 96
/** 三个端口沿单元排列方向的距离（从单元起点算起），COM 在 48 = 96 的中点。 */
export const RELAY_STRIP_PORT_OFFSETS = { NO: 20, COM: 48, NC: 76 } as const
export const RELAY_STRIP_CHANNEL_KINDS = ['NO', 'COM', 'NC'] as const
export type RelayStripChannelKind = (typeof RELAY_STRIP_CHANNEL_KINDS)[number]
export type RelayStripOrientation = 'horizontal' | 'vertical'

export interface RelayStripSpec {
  /** 继电器路数 1–32 */
  unitCount: number
  /** 起始编号 1–999 */
  startNumber: number
  /** 编号前缀（1–8 个字符，默认 K） */
  prefix: string
  orientation: RelayStripOrientation
}

export interface RelayStripUnitView {
  /** 0-based index */
  index: number
  /** 通道位号，如 K1、K2 */
  tag: string
  /** 该路三个端口的 id（按 NO / COM / NC 顺序） */
  ports: Array<{ kind: RelayStripChannelKind; portId: string; label: string }>
}

export interface CreateRelayStripOptions {
  tag: string
  unitCount?: number
  startNumber?: number
  prefix?: string
  orientation?: RelayStripOrientation
  x?: number
  y?: number
  name?: string
  spec?: string
  location?: string
}

export type ConfigureRelayStripResult =
  { ok: true; document: ElecanvsDocument; relayDevice: Device } | { ok: false; error: string }

const META_KEYS = {
  unitCount: 'relayUnitCount',
  startNumber: 'relayStartNumber',
  prefix: 'relayPrefix',
  orientation: 'relayOrientation',
} as const

function metaString(value: string | number | boolean | undefined): string | undefined {
  return typeof value === 'string' ? value : undefined
}

function metaNumber(value: string | number | boolean | undefined): number | undefined {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN
  return Number.isFinite(parsed) ? parsed : undefined
}

function clampInt(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(value)))
}

export function isRelayStripDevice(
  device: Pick<Device, 'symbolId' | 'meta'> | null | undefined,
): boolean {
  if (!device) return false
  return device.symbolId === RELAY_STRIP_SYMBOL_ID || device.meta?.relayUnitCount !== undefined
}

export function normalizeRelayStripSpec(
  input: Partial<RelayStripSpec> | undefined,
): RelayStripSpec {
  const raw = input ?? {}
  const unitCount = raw.unitCount ?? RELAY_STRIP_DEFAULT_UNITS
  if (
    !Number.isInteger(unitCount) ||
    unitCount < RELAY_STRIP_MIN_UNITS ||
    unitCount > RELAY_STRIP_MAX_UNITS
  ) {
    throw new Error(
      `路数必须是 ${RELAY_STRIP_MIN_UNITS}-${RELAY_STRIP_MAX_UNITS} 的整数（当前：${String(unitCount)}）`,
    )
  }
  const startNumber = raw.startNumber ?? 1
  if (
    !Number.isInteger(startNumber) ||
    startNumber < RELAY_STRIP_MIN_NUMBER ||
    startNumber > RELAY_STRIP_MAX_NUMBER
  ) {
    throw new Error(
      `起始编号必须是 ${RELAY_STRIP_MIN_NUMBER}-${RELAY_STRIP_MAX_NUMBER} 的整数（当前：${String(startNumber)}）`,
    )
  }
  const prefix = (raw.prefix ?? 'K').trim()
  if (prefix.length < 1 || prefix.length > 8) {
    throw new Error('编号前缀应为 1-8 个字符')
  }
  if (/[\s<>"&]/.test(prefix)) {
    throw new Error('编号前缀不能包含空白或特殊字符')
  }
  const orientation: RelayStripOrientation =
    raw.orientation === 'vertical' ? 'vertical' : 'horizontal'
  return { unitCount, startNumber, prefix, orientation }
}

export function getRelayStripSpec(device: Device): RelayStripSpec {
  const meta = device.meta ?? {}
  const comPorts = device.ports.filter((p) => /_COM$/.test(p.id)).length
  const inferredUnits = Math.max(
    1,
    comPorts || Math.floor(device.ports.length / 3) || RELAY_STRIP_DEFAULT_UNITS,
  )
  const unitCount = clampInt(
    metaNumber(meta[META_KEYS.unitCount]) ?? inferredUnits,
    RELAY_STRIP_MIN_UNITS,
    RELAY_STRIP_MAX_UNITS,
  )
  const startNumber = clampInt(
    metaNumber(meta[META_KEYS.startNumber]) ?? 1,
    RELAY_STRIP_MIN_NUMBER,
    RELAY_STRIP_MAX_NUMBER,
  )
  const rawPrefix = (metaString(meta[META_KEYS.prefix]) ?? 'K').trim()
  const prefix = rawPrefix.length >= 1 && rawPrefix.length <= 8 ? rawPrefix : 'K'
  const orientation: RelayStripOrientation =
    meta[META_KEYS.orientation] === 'vertical' ? 'vertical' : 'horizontal'
  return { unitCount, startNumber, prefix, orientation }
}

function specToMeta(spec: RelayStripSpec): Record<string, string | number> {
  return {
    [META_KEYS.unitCount]: spec.unitCount,
    [META_KEYS.startNumber]: spec.startNumber,
    [META_KEYS.prefix]: spec.prefix,
    [META_KEYS.orientation]: spec.orientation,
  }
}

export function relayStripUnitTag(spec: RelayStripSpec, index: number): string {
  return `${spec.prefix}${spec.startNumber + index}`
}

export function relayStripPortId(index: number, kind: RelayStripChannelKind): string {
  return `U${index + 1}_${kind}`
}

export function formatRelayStripSpecText(spec: RelayStripSpec): string {
  return `${spec.unitCount} 路 · 每组 NO/COM/NC · ${spec.orientation === 'vertical' ? '竖向排列' : '横向排列'}`
}

export interface RelayStripLayout {
  width: number
  height: number
  ports: DevicePort[]
  units: RelayStripUnitView[]
}

export function computeRelayStripLayout(spec: RelayStripSpec): RelayStripLayout {
  const horizontal = spec.orientation !== 'vertical'
  const width = horizontal ? spec.unitCount * RELAY_STRIP_UNIT_WIDTH : RELAY_STRIP_VERTICAL_WIDTH
  const height = horizontal
    ? RELAY_STRIP_UNIT_HEIGHT
    : spec.unitCount * RELAY_STRIP_VERTICAL_UNIT_HEIGHT
  const unitSpan = horizontal ? RELAY_STRIP_UNIT_WIDTH : RELAY_STRIP_VERTICAL_UNIT_HEIGHT
  const side: PortSide = horizontal ? 'bottom' : 'right'
  const ports: DevicePort[] = []
  const units: RelayStripUnitView[] = []
  for (let index = 0; index < spec.unitCount; index++) {
    const unitTag = relayStripUnitTag(spec, index)
    const view: RelayStripUnitView = { index, tag: unitTag, ports: [] }
    for (const kind of RELAY_STRIP_CHANNEL_KINDS) {
      const portId = relayStripPortId(index, kind)
      const along = index * unitSpan + RELAY_STRIP_PORT_OFFSETS[kind]
      const offset = horizontal ? along / width : along / height
      const port: DevicePort = {
        id: portId,
        label: kind,
        side,
        offset,
        electricalType: kind === 'NO' ? 'contact_no' : kind === 'NC' ? 'contact_nc' : 'generic',
        pinNumber: `${unitTag}-${kind}`,
        // 多路继电器常有多余触点未用；标记为可选避免未用通道刷屏 ERC 悬空告警。
        optional: true,
      }
      ports.push(port)
      view.ports.push({ kind, portId, label: kind })
    }
    units.push(view)
  }
  return { width, height, ports, units }
}

export function listRelayStrips(doc: ElecanvsDocument): Device[] {
  return doc.devices.filter((device) => isRelayStripDevice(device))
}

export function suggestRelayStripTag(doc: ElecanvsDocument): string {
  const used = new Set(doc.devices.map((device) => device.tag))
  for (let n = 1; n < 10000; n++) {
    const candidate = `KA${n}`
    if (!used.has(candidate)) return candidate
  }
  return `KA${Date.now()}`
}

export function createRelayStrip(
  doc: ElecanvsDocument,
  opts: CreateRelayStripOptions,
): { document: ElecanvsDocument; relayDevice: Device } {
  const tag = opts.tag.trim()
  if (!tag) throw new Error('位号不能为空')
  if (doc.devices.some((device) => device.tag === tag)) {
    throw new Error(`位号 ${tag} 已存在`)
  }
  const spec = normalizeRelayStripSpec({
    unitCount: opts.unitCount,
    startNumber: opts.startNumber,
    prefix: opts.prefix,
    orientation: opts.orientation,
  })
  const layout = computeRelayStripLayout(spec)
  const next = structuredClone(doc)
  const device: Device = {
    id: createId('dev_relay_' + tag.replace(/[^a-zA-Z0-9_]/g, '_')),
    tag,
    symbolId: RELAY_STRIP_SYMBOL_ID,
    name: opts.name ?? `${tag} 多路继电器组 (${spec.unitCount}路)`,
    category: '控制与保护',
    spec: opts.spec ?? formatRelayStripSpecText(spec),
    location: opts.location ?? '=K01+REL',
    width: layout.width,
    height: layout.height,
    x: opts.x ?? 860,
    y: opts.y ?? 160,
    ports: layout.ports,
    meta: specToMeta(spec),
  }
  next.devices.push(device)
  return { document: next, relayDevice: device }
}

function findWiredRemovedUnit(
  doc: ElecanvsDocument,
  deviceId: string,
  removedUnitIndexes: Set<number>,
): number | null {
  for (const wire of doc.wires) {
    for (const endpoint of [wire.source, wire.target]) {
      if (endpoint.deviceId !== deviceId) continue
      const match = /^U(\d+)_/.exec(endpoint.portId)
      if (!match) continue
      const unitIndex = Number(match[1]) - 1
      if (removedUnitIndexes.has(unitIndex)) return unitIndex
    }
  }
  return null
}

export function configureRelayStrip(
  doc: ElecanvsDocument,
  deviceIdOrTag: string,
  patch: Partial<RelayStripSpec> & { name?: string; spec?: string },
): ConfigureRelayStripResult {
  const next = structuredClone(doc)
  const dev = next.devices.find(
    (device) =>
      isRelayStripDevice(device) && (device.id === deviceIdOrTag || device.tag === deviceIdOrTag),
  )
  if (!dev) return { ok: false, error: `未找到多路继电器组: ${deviceIdOrTag}` }

  const oldSpec = getRelayStripSpec(dev)
  let newSpec: RelayStripSpec
  try {
    newSpec = normalizeRelayStripSpec({
      unitCount: patch.unitCount ?? oldSpec.unitCount,
      startNumber: patch.startNumber ?? oldSpec.startNumber,
      prefix: patch.prefix ?? oldSpec.prefix,
      orientation: patch.orientation ?? oldSpec.orientation,
    })
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }

  if (newSpec.unitCount < oldSpec.unitCount) {
    const removed = new Set<number>()
    for (let i = newSpec.unitCount; i < oldSpec.unitCount; i++) removed.add(i)
    const wiredIndex = findWiredRemovedUnit(next, dev.id, removed)
    if (wiredIndex !== null) {
      return {
        ok: false,
        error: `第 ${wiredIndex + 1} 路（${relayStripUnitTag(oldSpec, wiredIndex)}）已接线，不能减少路数；请先拆除该路导线`,
      }
    }
  }

  const layout = computeRelayStripLayout(newSpec)
  const autoOldName = `${dev.tag} 多路继电器组 (${oldSpec.unitCount}路)`
  dev.width = layout.width
  dev.height = layout.height
  dev.ports = layout.ports
  dev.meta = { ...(dev.meta ?? {}), ...specToMeta(newSpec) }
  dev.spec = patch.spec ?? formatRelayStripSpecText(newSpec)
  if (patch.name !== undefined) {
    dev.name = patch.name
  } else if (dev.name === autoOldName) {
    dev.name = `${dev.tag} 多路继电器组 (${newSpec.unitCount}路)`
  }
  return { ok: true, document: next, relayDevice: dev }
}

/** 每路当前是否已有导线接入（用于面板预览与提示）。 */
export function getRelayStripWiredPortIds(doc: ElecanvsDocument, deviceId: string): Set<string> {
  const wired = new Set<string>()
  for (const wire of doc.wires) {
    for (const endpoint of [wire.source, wire.target]) {
      if (endpoint.deviceId === deviceId) wired.add(endpoint.portId)
    }
  }
  return wired
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

const FONT_FAMILY = "'Noto Sans SC','PingFang SC','Microsoft YaHei',Arial,sans-serif"

function renderHorizontalUnit(unit: RelayStripUnitView, ox: number): string {
  const { NO, COM, NC } = RELAY_STRIP_PORT_OFFSETS
  const tag = escapeXml(unit.tag)
  const lines: string[] = []
  lines.push(
    `<g class="relay-unit" data-unit-index="${unit.index + 1}" data-unit-tag="${tag}">`,
    `<rect x="${ox + 3}" y="4" width="90" height="124" rx="6" fill="#ffffff" stroke="#94a3b8" stroke-width="1.2"/>`,
    `<rect x="${ox + 3}" y="4" width="90" height="22" rx="6" fill="#eef2f7"/>`,
    `<rect x="${ox + 3}" y="18" width="90" height="8" fill="#eef2f7"/>`,
    `<line x1="${ox + 3}" y1="26" x2="${ox + 93}" y2="26" stroke="#cbd5e1" stroke-width="1"/>`,
    `<text x="${ox + 48}" y="19" text-anchor="middle" font-family="${FONT_FAMILY}" font-size="10.5" font-weight="700" fill="#0f172a">${tag}</text>`,
    // 线圈（IEC 矩形符号）
    `<rect class="relay-coil" x="${ox + 34}" y="36" width="28" height="20" rx="2" fill="#f8fafc" stroke="#334155" stroke-width="1.4"/>`,
    // 线圈到触点的机械联动（虚线）
    `<line x1="${ox + 48}" y1="56" x2="${ox + 48}" y2="88" stroke="#94a3b8" stroke-width="1" stroke-dasharray="2 3"/>`,
  )
  // 三根端子引线：上端到 y=106（给端口文字留白），下端 y=124 到器件底边
  for (const x of [NO, COM, NC]) {
    lines.push(
      `<line x1="${ox + x}" y1="124" x2="${ox + x}" y2="132" stroke="#475569" stroke-width="1.6"/>`,
    )
  }
  lines.push(
    // NC 常闭（左）：失电时动触点与它闭合
    `<line x1="${ox + NC}" y1="106" x2="${ox + NC}" y2="78" stroke="#475569" stroke-width="1.4"/>`,
    `<line x1="${ox + NC - 4}" y1="78" x2="${ox + NC + 4}" y2="78" stroke="#334155" stroke-width="1.6"/>`,
    // NO 常开（右）：与动触点留出间隙
    `<line x1="${ox + NO}" y1="106" x2="${ox + NO}" y2="78" stroke="#475569" stroke-width="1.4"/>`,
    `<line x1="${ox + NO - 4}" y1="78" x2="${ox + NO + 4}" y2="78" stroke="#334155" stroke-width="1.6"/>`,
    // COM 公共端（中）
    `<line x1="${ox + COM}" y1="106" x2="${ox + COM}" y2="92" stroke="#475569" stroke-width="1.4"/>`,
    `<circle cx="${ox + COM}" cy="92" r="2.2" fill="#334155"/>`,
    // 动触点：从 COM 支点指向左侧 NC 常闭触点
    `<line x1="${ox + COM}" y1="92" x2="${ox + NC + 2}" y2="79" stroke="#0f172a" stroke-width="1.8" stroke-linecap="round"/>`,
    `</g>`,
  )
  return lines.join('')
}

function renderVerticalUnit(unit: RelayStripUnitView, oy: number): string {
  const { NO, COM, NC } = RELAY_STRIP_PORT_OFFSETS
  const tag = escapeXml(unit.tag)
  const lines: string[] = []
  lines.push(
    `<g class="relay-unit" data-unit-index="${unit.index + 1}" data-unit-tag="${tag}">`,
    `<rect x="4" y="${oy + 3}" width="124" height="90" rx="6" fill="#ffffff" stroke="#94a3b8" stroke-width="1.2"/>`,
    `<rect x="4" y="${oy + 3}" width="124" height="22" rx="6" fill="#eef2f7"/>`,
    `<rect x="4" y="${oy + 17}" width="124" height="8" fill="#eef2f7"/>`,
    `<line x1="4" y1="${oy + 25}" x2="128" y2="${oy + 25}" stroke="#cbd5e1" stroke-width="1"/>`,
    `<text x="12" y="${oy + 18}" text-anchor="start" font-family="${FONT_FAMILY}" font-size="10.5" font-weight="700" fill="#0f172a">${tag}</text>`,
    `<rect class="relay-coil" x="12" y="${oy + 34}" width="26" height="28" rx="2" fill="#f8fafc" stroke="#334155" stroke-width="1.4"/>`,
    `<line x1="38" y1="${oy + 48}" x2="62" y2="${oy + 48}" stroke="#94a3b8" stroke-width="1" stroke-dasharray="2 3"/>`,
    // 右边缘的端子焊盘（端口圆点由 X6 绘制在右边界上）
    `<line x1="126" y1="${oy + NO}" x2="132" y2="${oy + NO}" stroke="#475569" stroke-width="1.6"/>`,
    `<line x1="126" y1="${oy + COM}" x2="132" y2="${oy + COM}" stroke="#475569" stroke-width="1.6"/>`,
    `<line x1="126" y1="${oy + NC}" x2="132" y2="${oy + NC}" stroke="#475569" stroke-width="1.6"/>`,
    // 三路水平引线：右端在 x=104 结束，给端口文字（x≈118）留白
    `<line x1="104" y1="${oy + NO}" x2="80" y2="${oy + NO}" stroke="#475569" stroke-width="1.4"/>`,
    `<line x1="80" y1="${oy + NO - 4}" x2="80" y2="${oy + NO + 4}" stroke="#334155" stroke-width="1.6"/>`,
    `<line x1="104" y1="${oy + NC}" x2="80" y2="${oy + NC}" stroke="#475569" stroke-width="1.4"/>`,
    `<line x1="80" y1="${oy + NC - 4}" x2="80" y2="${oy + NC + 4}" stroke="#334155" stroke-width="1.6"/>`,
    `<line x1="104" y1="${oy + COM}" x2="64" y2="${oy + COM}" stroke="#475569" stroke-width="1.4"/>`,
    `<circle cx="64" cy="${oy + COM}" r="2.2" fill="#334155"/>`,
    `<line x1="64" y1="${oy + COM}" x2="81" y2="${oy + NC - 2}" stroke="#0f172a" stroke-width="1.8" stroke-linecap="round"/>`,
    `</g>`,
  )
  return lines.join('')
}

/** 生成多路继电器组的 SVG（与端子排一样作为 X6 image 节点底图；端口由 X6 叠加）。 */
export function renderRelayStripSvg(device: Device): string {
  const spec = getRelayStripSpec(device)
  const horizontal = spec.orientation !== 'vertical'
  const width = horizontal ? spec.unitCount * RELAY_STRIP_UNIT_WIDTH : RELAY_STRIP_VERTICAL_WIDTH
  const height = horizontal
    ? RELAY_STRIP_UNIT_HEIGHT
    : spec.unitCount * RELAY_STRIP_VERTICAL_UNIT_HEIGHT
  const units: string[] = []
  for (let index = 0; index < spec.unitCount; index++) {
    const unit: RelayStripUnitView = {
      index,
      tag: relayStripUnitTag(spec, index),
      ports: RELAY_STRIP_CHANNEL_KINDS.map((kind) => ({
        kind,
        portId: relayStripPortId(index, kind),
        label: kind,
      })),
    }
    units.push(
      horizontal
        ? renderHorizontalUnit(unit, index * RELAY_STRIP_UNIT_WIDTH)
        : renderVerticalUnit(unit, index * RELAY_STRIP_VERTICAL_UNIT_HEIGHT),
    )
  }
  const label = escapeXml(`${device.tag} ${device.name}`)
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${label}">`,
    `<g class="relay-strip" data-units="${spec.unitCount}" data-orientation="${spec.orientation}">`,
    ...units,
    `</g>`,
    `</svg>`,
  ].join('')
}

/**
 * 找一个不与现有元件/分组重叠、且在默认视野内的落点。
 * 优先从左上开始按 20px 网格扫描；图纸排满时回退到旧的默认落点。
 */
export function findRelayStripSpawnPosition(
  doc: ElecanvsDocument,
  spec: Pick<RelayStripSpec, 'unitCount' | 'orientation'>,
  options: { gap?: number; minX?: number; minY?: number; maxX?: number; maxY?: number } = {},
): { x: number; y: number } {
  const normalized = normalizeRelayStripSpec({
    unitCount: spec.unitCount,
    orientation: spec.orientation,
  })
  const layout = computeRelayStripLayout(normalized)
  const gap = options.gap ?? 20
  const minX = options.minX ?? 120
  const minY = options.minY ?? 120
  const maxX = options.maxX ?? 1400
  const maxY = options.maxY ?? 860
  const obstacles = [
    ...doc.devices.map((d) => ({ x: d.x, y: d.y, width: d.width, height: d.height })),
    ...(doc.groups ?? []).map((g) => ({ x: g.x, y: g.y, width: g.width, height: g.height })),
    ...(doc.references ?? []).map((r) => ({ x: r.x, y: r.y, width: r.width, height: r.height })),
  ]
  const collides = (x: number, y: number) =>
    obstacles.some(
      (o) =>
        x < o.x + o.width + gap &&
        x + layout.width + gap > o.x &&
        y < o.y + o.height + gap &&
        y + layout.height + gap > o.y,
    )
  for (let y = minY; y + layout.height <= maxY; y += 20) {
    for (let x = minX; x + layout.width <= maxX; x += 20) {
      if (!collides(x, y)) return { x, y }
    }
  }
  return { x: 860, y: 160 }
}

export function buildRelayStripSvgDataUrl(device: Device): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(renderRelayStripSvg(device))}`
}
