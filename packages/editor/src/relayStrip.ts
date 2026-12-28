import { createId, getDeviceFontSize } from '@elecanvs/ir'
import type { Device, DevicePort, ElecanvsDocument, PortSide } from '@elecanvs/ir'

/**
 * 多路继电器组（relay strip）：编辑器专用的参数化图元，类似端子排。
 * 每个单元是一只 1NO/1NC 转换触点继电器，三个接线端从左到右（竖向时为从上到下）
 * 依次为 NO、COM、NC —— COM 始终位于中间，方便把多路继电器排成一排统一接线。
 * 它不进入内置符号库（保持 94 个符号的稳定计数），而是通过 IR 的 Device + meta 持久化。
 */
export const RELAY_STRIP_SYMBOL_ID = 'relay_strip'
/** 继电器组左侧共享共地端；光耦隔离继电器模块通常只有一个公共地节点。 */
export const RELAY_STRIP_GROUND_PORT_ID = 'GND'
/** 485 控制型的电源与通信端口；4 路和 16 路都使用同一组四个端口。 */
export const RELAY_STRIP_RS485_PORT_IDS = ['VDC', 'GND', 'RS485A', 'RS485B'] as const
export const RELAY_STRIP_VDC_PORT_ID = 'VDC'
export const RELAY_STRIP_RS485_A_PORT_ID = 'RS485A'
export const RELAY_STRIP_RS485_B_PORT_ID = 'RS485B'
/** 每路线圈驱动端口的编号前缀；端口 id 为 U{路}_IN，显示标签为 IN{路}。 */
export const RELAY_STRIP_COIL_PORT_LABEL_PREFIX = 'IN'
/** 左侧控制端口列的上下留白（px）。 */
export const RELAY_STRIP_CONTROL_PORT_MARGIN = 10
/** 横向排列时左侧控制端口的最小纵向间距（px）；需大于 7.5px 端口标签高度 15.5px 并留间隙，超过时自动加高器件。 */
export const RELAY_STRIP_CONTROL_PORT_MIN_SPACING = 18
/** 左侧控制端口（GND / IN1..INn）专用留白区宽度（px），避免接地符号压住第一路单元卡片。 */
export const RELAY_STRIP_CONTROL_GUTTER = 14
export const RELAY_STRIP_DEFAULT_UNITS = 4
export const RELAY_STRIP_MIN_UNITS = 1
export const RELAY_STRIP_MAX_UNITS = 32
export const RELAY_STRIP_MIN_NUMBER = 1
export const RELAY_STRIP_MAX_NUMBER = 999
/** 继电器单元内部绘图基准尺寸（px）；渲染时按 节距 / 96 整体缩放。 */
export const RELAY_STRIP_BASE_UNIT_WIDTH = 96
export const RELAY_STRIP_BASE_UNIT_HEIGHT = 132
/** 默认节距（px）：相邻继电器的中心间距，比旧版 96px 缩小 25%。 */
export const RELAY_STRIP_DEFAULT_PITCH = 72
export const RELAY_STRIP_MIN_PITCH = 60
export const RELAY_STRIP_MAX_PITCH = 240
/** 旧版器件没有节距元数据时，按 96px 节距推断以保持已连线图纸不偏移。 */
export const RELAY_STRIP_LEGACY_PITCH = 96
/** 横向排列时每个单元的默认宽度（px），也就是默认节距。 */
export const RELAY_STRIP_UNIT_WIDTH = RELAY_STRIP_DEFAULT_PITCH
/** 横向排列时器件在默认节距下的高度（px）。 */
export const RELAY_STRIP_UNIT_HEIGHT = Math.round(
  RELAY_STRIP_BASE_UNIT_HEIGHT * (RELAY_STRIP_DEFAULT_PITCH / RELAY_STRIP_BASE_UNIT_WIDTH),
)
/** 竖向排列时器件在默认节距下的宽度（px）。 */
export const RELAY_STRIP_VERTICAL_WIDTH = RELAY_STRIP_UNIT_HEIGHT
/** 竖向排列时每个单元的默认高度（px），也就是默认节距。 */
export const RELAY_STRIP_VERTICAL_UNIT_HEIGHT = RELAY_STRIP_DEFAULT_PITCH
/** 默认节距下三个端口沿单元排列方向的偏移（NO 15 / COM 36 / NC 57），COM 位于节距中点。 */
export const RELAY_STRIP_PORT_OFFSETS = {
  NO: Math.round(20 * (RELAY_STRIP_DEFAULT_PITCH / RELAY_STRIP_BASE_UNIT_WIDTH)),
  COM: Math.round(48 * (RELAY_STRIP_DEFAULT_PITCH / RELAY_STRIP_BASE_UNIT_WIDTH)),
  NC: Math.round(76 * (RELAY_STRIP_DEFAULT_PITCH / RELAY_STRIP_BASE_UNIT_WIDTH)),
} as const
/** 基准 96px 节距下的端口偏移；实际偏移 = 基准偏移 × (节距 / 96)。 */
const RELAY_STRIP_BASE_PORT_OFFSETS = { NO: 20, COM: 48, NC: 76 } as const
export const RELAY_STRIP_CHANNEL_KINDS = ['NO', 'COM', 'NC'] as const
export type RelayStripChannelKind = (typeof RELAY_STRIP_CHANNEL_KINDS)[number]
export type RelayStripOrientation = 'horizontal' | 'vertical'
/** 左侧控制方式：逐路线圈驱动，或 RS485 总线控制。 */
export const RELAY_STRIP_CONTROL_TYPES = ['coil', 'rs485'] as const
export type RelayStripControlType = (typeof RELAY_STRIP_CONTROL_TYPES)[number]
/** 每路触点的使用方式：两路转换（NO/COM/NC）、一路常开（NO/COM）、一路常闭（NC/COM）。 */
export const RELAY_STRIP_CONTACT_MODES = ['spdt', 'spst_no', 'spst_nc'] as const
export type RelayStripContactMode = (typeof RELAY_STRIP_CONTACT_MODES)[number]
export const RELAY_STRIP_MODE_KINDS: Record<
  RelayStripContactMode,
  readonly RelayStripChannelKind[]
> = {
  spdt: ['NO', 'COM', 'NC'],
  spst_no: ['NO', 'COM'],
  spst_nc: ['NC', 'COM'],
}

export interface RelayStripSpec {
  /** 继电器路数 1–32 */
  unitCount: number
  /** 起始编号 1–999 */
  startNumber: number
  /** 编号前缀（1–8 个字符，默认 K） */
  prefix: string
  orientation: RelayStripOrientation
  /** 节距（px）：相邻继电器的中心间距，60–240，默认 72 */
  unitPitch: number
  /** 每路触点形式，长度与 unitCount 一致（缺省全部为两路转换 spdt） */
  channelModes: RelayStripContactMode[]
  /** 左侧控制类型；旧数据缺省为 coil */
  controlType: RelayStripControlType
  /** 显式停用的端口 id（如 U1_NC）；端口仍保留在器件上但显示为 X 且不可接线 */
  disabledPorts: string[]
}

export interface RelayStripUnitView {
  /** 0-based index */
  index: number
  /** 通道位号，如 K1、K2 */
  tag: string
  /** 该路触点形式 */
  mode: RelayStripContactMode
  /** 该路三个端口的 id（按 NO / COM / NC 顺序） */
  ports: Array<{ kind: RelayStripChannelKind; portId: string; label: string; disabled: boolean }>
}

export interface CreateRelayStripOptions {
  tag: string
  unitCount?: number
  startNumber?: number
  prefix?: string
  orientation?: RelayStripOrientation
  unitPitch?: number
  channelModes?: RelayStripContactMode[]
  controlType?: RelayStripControlType
  disabledPorts?: string[]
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
  unitPitch: 'relayUnitPitch',
  channelModes: 'relayChannelModes',
  controlType: 'relayControlType',
  disabledPorts: 'relayDisabledPorts',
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

function normalizeContactMode(value: unknown): RelayStripContactMode {
  return value === 'spst_no' || value === 'spst_nc' ? value : 'spdt'
}

function normalizeControlType(value: unknown): RelayStripControlType {
  return value === 'rs485' ? 'rs485' : 'coil'
}

const PORT_ID_PATTERN = /^U(\d+)_(NO|COM|NC)$/

/** 过滤掉越界/非法端口 id 并按“路号 + NO/COM/NC”排序去重。 */
function normalizeDisabledPortList(list: unknown, unitCount: number): string[] {
  if (!Array.isArray(list)) return []
  const valid = new Set<string>()
  for (const item of list) {
    if (typeof item !== 'string') continue
    const match = PORT_ID_PATTERN.exec(item)
    if (!match) continue
    const index = Number(match[1]) - 1
    if (index < 0 || index >= unitCount) continue
    valid.add(item)
  }
  return [...valid].sort((a, b) => {
    const am = PORT_ID_PATTERN.exec(a)!
    const bm = PORT_ID_PATTERN.exec(b)!
    const diff = Number(am[1]) - Number(bm[1])
    if (diff !== 0) return diff
    return (
      RELAY_STRIP_CHANNEL_KINDS.indexOf(am[2] as RelayStripChannelKind) -
      RELAY_STRIP_CHANNEL_KINDS.indexOf(bm[2] as RelayStripChannelKind)
    )
  })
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
  const rawPitch = raw.unitPitch ?? RELAY_STRIP_DEFAULT_PITCH
  if (
    !Number.isInteger(rawPitch) ||
    rawPitch < RELAY_STRIP_MIN_PITCH ||
    rawPitch > RELAY_STRIP_MAX_PITCH
  ) {
    throw new Error(
      `节距必须是 ${RELAY_STRIP_MIN_PITCH}-${RELAY_STRIP_MAX_PITCH} 的整数（当前：${String(raw.unitPitch)}）`,
    )
  }
  const unitPitch = rawPitch
  const rawModes = Array.isArray(raw.channelModes) ? raw.channelModes : []
  const channelModes = Array.from({ length: unitCount }, (_, index) =>
    normalizeContactMode(rawModes[index]),
  )
  const controlType = normalizeControlType(raw.controlType)
  const disabledPorts = normalizeDisabledPortList(raw.disabledPorts, unitCount)
  return {
    unitCount,
    startNumber,
    prefix,
    orientation,
    unitPitch,
    channelModes,
    controlType,
    disabledPorts,
  }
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
  const metaPitch = metaNumber(meta[META_KEYS.unitPitch])
  let unitPitch: number
  if (metaPitch !== undefined) {
    unitPitch = clampInt(metaPitch, RELAY_STRIP_MIN_PITCH, RELAY_STRIP_MAX_PITCH)
  } else {
    // 旧版器件没有节距元数据：按实际尺寸推断（旧默认 96），保持已有导线端点不偏移。
    const span = orientation === 'vertical' ? device.height : device.width
    const inferred = span / unitCount
    unitPitch =
      Number.isFinite(inferred) && inferred > 0
        ? clampInt(inferred, RELAY_STRIP_MIN_PITCH, RELAY_STRIP_MAX_PITCH)
        : RELAY_STRIP_LEGACY_PITCH
  }
  const rawModes = (metaString(meta[META_KEYS.channelModes]) ?? '')
    .split(',')
    .map((mode) => mode.trim())
  const channelModes = Array.from({ length: unitCount }, (_, index) =>
    normalizeContactMode(rawModes[index]),
  )
  const controlType = normalizeControlType(meta[META_KEYS.controlType])
  const rawDisabled = (metaString(meta[META_KEYS.disabledPorts]) ?? '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean)
  const disabledPorts = normalizeDisabledPortList(rawDisabled, unitCount)
  return {
    unitCount,
    startNumber,
    prefix,
    orientation,
    unitPitch,
    channelModes,
    controlType,
    disabledPorts,
  }
}

function specToMeta(spec: RelayStripSpec): Record<string, string | number> {
  return {
    [META_KEYS.unitCount]: spec.unitCount,
    [META_KEYS.startNumber]: spec.startNumber,
    [META_KEYS.prefix]: spec.prefix,
    [META_KEYS.orientation]: spec.orientation,
    [META_KEYS.unitPitch]: spec.unitPitch,
    [META_KEYS.channelModes]: spec.channelModes.join(','),
    [META_KEYS.controlType]: spec.controlType,
    [META_KEYS.disabledPorts]: spec.disabledPorts.join(','),
  }
}

export function relayStripUnitTag(spec: RelayStripSpec, index: number): string {
  return `${spec.prefix}${spec.startNumber + index}`
}

export function relayStripPortId(index: number, kind: RelayStripChannelKind): string {
  return `U${index + 1}_${kind}`
}

/** 第 index 路（0 基）的线圈驱动端口 id，例如 U1_IN。 */
export function relayStripCoilPortId(index: number): string {
  return `U${index + 1}_IN`
}

/** 第 index 路（0 基）的线圈驱动端口显示标签，例如 IN1。 */
export function relayStripCoilPortLabel(index: number): string {
  return `${RELAY_STRIP_COIL_PORT_LABEL_PREFIX}${index + 1}`
}

export function formatRelayStripSpecText(spec: RelayStripSpec): string {
  const modes = spec.channelModes
  const spdtCount = modes.filter((mode) => mode === 'spdt').length
  const modeText =
    spdtCount === spec.unitCount
      ? '每组 NO/COM/NC'
      : spdtCount === 0 && modes.every((mode) => mode === 'spst_no')
        ? '每组一路常开 NO/COM'
        : spdtCount === 0 && modes.every((mode) => mode === 'spst_nc')
          ? '每组一路常闭 NC/COM'
          : spdtCount === 0
            ? '每组一路开关'
            : `${spdtCount} 路两路开关 / ${spec.unitCount - spdtCount} 路一路开关`
  const disabledCount = getRelayStripEffectiveDisabledPorts(spec).size
  const controlText = spec.controlType === 'rs485' ? '485 控制' : '线圈驱动'
  return `${spec.unitCount} 路 · ${controlText} · ${modeText}${disabledCount > 0 ? ` · 停用 ${disabledCount} 个端口` : ''} · ${
    spec.orientation === 'vertical' ? '竖向排列' : '横向排列'
  } · 节距 ${spec.unitPitch}px`
}

/** 结合每路触点形式与显式停用列表，得到当前所有不可用端口 id。 */
export function getRelayStripEffectiveDisabledPorts(spec: RelayStripSpec): Set<string> {
  const disabled = new Set<string>(spec.disabledPorts)
  for (let index = 0; index < spec.unitCount; index++) {
    const mode = spec.channelModes[index] ?? 'spdt'
    const allowed = RELAY_STRIP_MODE_KINDS[mode]
    for (const kind of RELAY_STRIP_CHANNEL_KINDS) {
      if (!allowed.includes(kind)) disabled.add(relayStripPortId(index, kind))
    }
  }
  return disabled
}

export interface RelayStripLayout {
  width: number
  height: number
  ports: DevicePort[]
  groundPort: DevicePort
  /** 左侧每路线圈驱动端口（IN1..INn），与 units 一一对应。 */
  coilPorts: DevicePort[]
  /** 左侧全部控制端口；coil 为 GND + IN1..INn，rs485 固定为 VDC/GND/RS485A/RS485B。 */
  controlPorts: DevicePort[]
  units: RelayStripUnitView[]
}

export function computeRelayStripLayout(input: RelayStripSpec, tag?: string): RelayStripLayout {
  const spec = normalizeRelayStripSpec(input)
  const horizontal = spec.orientation !== 'vertical'
  const scale = spec.unitPitch / RELAY_STRIP_BASE_UNIT_WIDTH
  const crossSpan = Math.round(RELAY_STRIP_BASE_UNIT_HEIGHT * scale)
  const controlPortCount =
    spec.controlType === 'rs485' ? RELAY_STRIP_RS485_PORT_IDS.length : spec.unitCount + 1
  const minControlHeight =
    RELAY_STRIP_CONTROL_PORT_MARGIN * 2 +
    (controlPortCount - 1) * RELAY_STRIP_CONTROL_PORT_MIN_SPACING
  const width = horizontal
    ? spec.unitCount * spec.unitPitch + RELAY_STRIP_CONTROL_GUTTER
    : crossSpan + RELAY_STRIP_CONTROL_GUTTER
  const height = horizontal
    ? Math.max(crossSpan, minControlHeight)
    : spec.unitCount * spec.unitPitch
  const side: PortSide = horizontal ? 'bottom' : 'right'
  const ports: DevicePort[] = []
  const units: RelayStripUnitView[] = []
  const disabledPorts = getRelayStripEffectiveDisabledPorts(spec)
  for (let index = 0; index < spec.unitCount; index++) {
    const unitTag = relayStripUnitTag(spec, index)
    const mode = spec.channelModes[index] ?? 'spdt'
    const view: RelayStripUnitView = { index, tag: unitTag, mode, ports: [] }
    for (const kind of RELAY_STRIP_CHANNEL_KINDS) {
      const portId = relayStripPortId(index, kind)
      const disabled = disabledPorts.has(portId)
      const along =
        (horizontal ? RELAY_STRIP_CONTROL_GUTTER : 0) +
        index * spec.unitPitch +
        RELAY_STRIP_BASE_PORT_OFFSETS[kind] * scale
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
        ...(disabled ? { disabled: true } : {}),
      }
      ports.push(port)
      view.ports.push({ kind, portId, label: kind, disabled })
    }
    units.push(view)
  }
  // 左侧控制列：线圈驱动型为 GND + IN1..INn；485 型固定为 VDC/GND/RS485A/RS485B。
  const controlSpan = height - RELAY_STRIP_CONTROL_PORT_MARGIN * 2
  const coilPorts: DevicePort[] = []
  if (spec.controlType === 'coil') {
    for (let index = 0; index < spec.unitCount; index++) {
      const unitTag = relayStripUnitTag(spec, index)
      const y = horizontal
        ? RELAY_STRIP_CONTROL_PORT_MARGIN + ((index + 1) * controlSpan) / (controlPortCount - 1)
        : index * spec.unitPitch + 48 * scale
      coilPorts.push({
        id: relayStripCoilPortId(index),
        label: relayStripCoilPortLabel(index),
        side: 'left',
        offset: y / height,
        electricalType: 'coil',
        pinNumber: `${unitTag}-IN`,
        optional: true,
      })
    }
  }
  const groundY =
    spec.controlType === 'rs485'
      ? RELAY_STRIP_CONTROL_PORT_MARGIN +
        (controlSpan * RELAY_STRIP_RS485_PORT_IDS.indexOf(RELAY_STRIP_GROUND_PORT_ID)) /
          (RELAY_STRIP_RS485_PORT_IDS.length - 1)
      : horizontal
        ? RELAY_STRIP_CONTROL_PORT_MARGIN
        : 12 * scale
  const groundPort: DevicePort = {
    id: RELAY_STRIP_GROUND_PORT_ID,
    label: 'GND',
    side: 'left',
    offset: groundY / height,
    electricalType: 'ground',
    pinNumber: `${tag ?? relayStripUnitTag(spec, 0)}-GND`,
    optional: true,
  }
  const rs485Ports: DevicePort[] =
    spec.controlType === 'rs485'
      ? RELAY_STRIP_RS485_PORT_IDS.filter((id) => id !== RELAY_STRIP_GROUND_PORT_ID).map((id) => {
          const y =
            RELAY_STRIP_CONTROL_PORT_MARGIN +
            (controlSpan * RELAY_STRIP_RS485_PORT_IDS.indexOf(id)) /
              (RELAY_STRIP_RS485_PORT_IDS.length - 1)
          return {
            id,
            label: id,
            side: 'left' as const,
            offset: y / height,
            electricalType:
              id === RELAY_STRIP_VDC_PORT_ID
                ? ('power_pos' as const)
                : id === RELAY_STRIP_RS485_A_PORT_ID || id === RELAY_STRIP_RS485_B_PORT_ID
                  ? ('rs485' as const)
                  : ('ground' as const),
            pinNumber: `${tag ?? relayStripUnitTag(spec, 0)}-${id}`,
            optional: true,
          }
        })
      : []
  const controlPorts =
    spec.controlType === 'rs485'
      ? [rs485Ports[0]!, groundPort, rs485Ports[1]!, rs485Ports[2]!]
      : [groundPort, ...coilPorts]
  return {
    width,
    height,
    ports:
      spec.controlType === 'rs485'
        ? [...ports, rs485Ports[0]!, groundPort, rs485Ports[1]!, rs485Ports[2]!]
        : [...ports, ...coilPorts, groundPort],
    groundPort,
    coilPorts,
    controlPorts,
    units,
  }
}

function samePortGeometry(a: DevicePort, b: DevicePort): boolean {
  return (
    a.id === b.id &&
    a.label === b.label &&
    a.side === b.side &&
    a.offset === b.offset &&
    a.electricalType === b.electricalType &&
    a.pinNumber === b.pinNumber &&
    a.optional === b.optional &&
    (a.disabled === true) === (b.disabled === true)
  )
}

/** 为旧版继电器组补齐左侧共享 GND 与每路线圈驱动节点（IN1..INn）；不修改输入对象。 */
export function ensureRelayStripControlPorts(device: Device): Device {
  if (!isRelayStripDevice(device)) return device
  const layout = computeRelayStripLayout(getRelayStripSpec(device), device.tag)
  const generatedIds = new Set(layout.ports.map((port) => port.id))
  const extras = device.ports.filter((port) => !generatedIds.has(port.id))
  const nextPorts = [...layout.ports, ...extras]
  const portsUnchanged =
    nextPorts.length === device.ports.length &&
    nextPorts.every((port, index) => samePortGeometry(port, device.ports[index]))
  if (portsUnchanged && device.width === layout.width && device.height === layout.height) {
    return device
  }
  return { ...device, width: layout.width, height: layout.height, ports: nextPorts }
}

/** 兼容旧导出名；实际同时补齐每路线圈驱动节点与 GND。 */
export const ensureRelayStripGroundPort = ensureRelayStripControlPorts

/** 文档进入编辑器时迁移旧版继电器组，使新端口可连接、可导出并参与校验。 */
export function normalizeRelayStripDocument(doc: ElecanvsDocument): ElecanvsDocument {
  let changed = false
  const devices = doc.devices.map((device) => {
    const next = ensureRelayStripControlPorts(device)
    if (next !== device) changed = true
    return next
  })
  return changed ? { ...doc, devices } : doc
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
    unitPitch: opts.unitPitch,
    channelModes: opts.channelModes,
    controlType: opts.controlType,
    disabledPorts: opts.disabledPorts,
  })
  const layout = computeRelayStripLayout(spec, tag)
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
      unitPitch: patch.unitPitch ?? oldSpec.unitPitch,
      channelModes: patch.channelModes ?? oldSpec.channelModes,
      controlType: patch.controlType ?? oldSpec.controlType,
      disabledPorts: patch.disabledPorts ?? oldSpec.disabledPorts,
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

  if (newSpec.controlType !== oldSpec.controlType) {
    const nextPortIds = new Set(
      computeRelayStripLayout(newSpec, dev.tag).ports.map((port) => port.id),
    )
    const removedControlPorts = computeRelayStripLayout(oldSpec, dev.tag).ports.filter(
      (port) =>
        port.side === 'left' && port.id !== RELAY_STRIP_GROUND_PORT_ID && !nextPortIds.has(port.id),
    )
    const wiredBeforeSwitch = getRelayStripWiredPortIds(next, dev.id)
    const wiredRemoved = removedControlPorts.find((port) => wiredBeforeSwitch.has(port.id))
    if (wiredRemoved) {
      return {
        ok: false,
        error: `${wiredRemoved.label} 端口已接线，不能切换控制类型；请先拆除该端口导线`,
      }
    }
  }

  const oldDisabled = getRelayStripEffectiveDisabledPorts(oldSpec)
  const newDisabled = getRelayStripEffectiveDisabledPorts(newSpec)
  const wiredPorts = getRelayStripWiredPortIds(next, dev.id)
  for (const portId of newDisabled) {
    if (oldDisabled.has(portId) || !wiredPorts.has(portId)) continue
    const match = PORT_ID_PATTERN.exec(portId)!
    const index = Number(match[1]) - 1
    const kind = match[2] as RelayStripChannelKind
    return {
      ok: false,
      error: `第 ${index + 1} 路（${relayStripUnitTag(oldSpec, index)}）的 ${kind} 端口已接线，不能停用；请先拆除该路导线`,
    }
  }

  const layout = computeRelayStripLayout(newSpec, dev.tag)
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

/** 基准坐标下的字号：显式字号按屏幕像素给出，除以单元缩放系数换算回基准坐标。 */
function relayUnitFontSizes(scale: number, symbolFontSize?: number): { tag: number; coil: number } {
  const tag = symbolFontSize !== undefined && scale > 0 ? symbolFontSize / scale : 10.5
  return { tag: Math.round(tag * 100) / 100, coil: Math.round(tag * (7 / 10.5) * 100) / 100 }
}

function renderHorizontalUnit(
  unit: RelayStripUnitView,
  ox: number,
  scale: number,
  totalHeight: number,
  controlType: RelayStripControlType,
  symbolFontSize?: number,
): string {
  // 单元内部按 96×132 基准坐标绘制，整体由外层 <g transform="translate() scale()"> 缩放。
  const { NO, COM, NC } = RELAY_STRIP_BASE_PORT_OFFSETS
  const fonts = relayUnitFontSizes(scale, symbolFontSize)
  const tag = escapeXml(unit.tag)
  const disabled = new Set(unit.ports.filter((port) => port.disabled).map((port) => port.kind))
  const hasNo = unit.mode !== 'spst_nc'
  const hasNc = unit.mode !== 'spst_no'
  // 常开单触点（SPST-NO）在失电静止位置必须保持断开：动触点片朝 NO 方向倾斜，
  // 但停在固定触点之前留出明显间隙，不能像常闭/转换触点那样画成已经接触。
  const noOnly = unit.mode === 'spst_no'
  const movingTargetX = noOnly ? NO + 8 : NC + 2
  const movingTargetY = noOnly ? 82 : 79
  // 路数较多时器件会为左侧控制端口加高；单元卡片同步拉伸到底边，触点引线在卡片内延伸。
  const baseHeight = Math.max(RELAY_STRIP_BASE_UNIT_HEIGHT, totalHeight / scale)
  const lines: string[] = []
  lines.push(
    `<g class="relay-unit" data-unit-index="${unit.index + 1}" data-unit-tag="${tag}" data-mode="${unit.mode}" transform="translate(${ox} 0) scale(${scale})">`,
    `<rect x="3" y="4" width="90" height="${baseHeight - 8}" rx="6" fill="#ffffff" stroke="#94a3b8" stroke-width="1.2"/>`,
    `<rect x="3" y="4" width="90" height="22" rx="6" fill="#eef2f7"/>`,
    `<rect x="3" y="18" width="90" height="8" fill="#eef2f7"/>`,
    `<line x1="3" y1="26" x2="93" y2="26" stroke="#cbd5e1" stroke-width="1"/>`,
    `<text x="48" y="19" text-anchor="middle" font-family="${FONT_FAMILY}" font-size="${fonts.tag}" font-weight="700" fill="#0f172a">${tag}</text>`,
    // 线圈驱动端标记：与左侧 IN{n} 端口一一对应，提示该路继电器由哪个节点驱动。
    `<text class="relay-coil-input" x="48" y="33" text-anchor="middle" font-family="${FONT_FAMILY}" font-size="${fonts.coil}" font-weight="600" fill="#64748b">${controlType === 'rs485' ? 'RS485' : escapeXml(relayStripCoilPortLabel(unit.index))}</text>`,
    // 线圈（IEC 矩形符号）
    `<rect class="relay-coil" x="34" y="36" width="28" height="20" rx="2" fill="#f8fafc" stroke="#334155" stroke-width="1.4"/>`,
    // 线圈到触点的机械联动（虚线）
    `<line x1="48" y1="56" x2="48" y2="88" stroke="#94a3b8" stroke-width="1" stroke-dasharray="2 3"/>`,
  )
  // 三根端子引线：上端到 y=106（给端口文字留白），下端 y=124 到器件底边；停用端口画成浅色虚线
  for (const kind of RELAY_STRIP_CHANNEL_KINDS) {
    const x = kind === 'NO' ? NO : kind === 'COM' ? COM : NC
    const off = disabled.has(kind)
    lines.push(
      `<line x1="${x}" y1="124" x2="${x}" y2="132" stroke="${off ? '#cbd5e1' : '#475569'}" stroke-width="${off ? '1.2' : '1.6'}"${off ? ' stroke-dasharray="2 2"' : ''}/>`,
    )
  }
  if (hasNc) {
    lines.push(
      // NC 常闭（右）：失电时动触点与它闭合
      `<line x1="${NC}" y1="106" x2="${NC}" y2="78" stroke="#475569" stroke-width="1.4"/>`,
      `<line x1="${NC - 4}" y1="78" x2="${NC + 4}" y2="78" stroke="#334155" stroke-width="1.6"/>`,
    )
  }
  if (hasNo) {
    lines.push(
      // NO 常开（左）：与动触点留出间隙
      `<line x1="${NO}" y1="106" x2="${NO}" y2="78" stroke="#475569" stroke-width="1.4"/>`,
      `<line x1="${NO - 4}" y1="78" x2="${NO + 4}" y2="78" stroke="#334155" stroke-width="1.6"/>`,
    )
  }
  lines.push(
    // COM 公共端（中）
    `<line x1="${COM}" y1="106" x2="${COM}" y2="92" stroke="#475569" stroke-width="1.4"/>`,
    `<circle cx="${COM}" cy="92" r="2.2" fill="#334155"/>`,
    // 动触点：一路常开时朝 NO 倾斜但留间隙（常开），其余与 NC 接触（常闭/转换）
    `<line x1="${COM}" y1="92" x2="${movingTargetX}" y2="${movingTargetY}" stroke="#0f172a" stroke-width="1.8" stroke-linecap="round"/>`,
    `</g>`,
  )
  return lines.join('')
}

function renderVerticalUnit(
  unit: RelayStripUnitView,
  oy: number,
  scale: number,
  controlType: RelayStripControlType,
  symbolFontSize?: number,
): string {
  const { NO, COM, NC } = RELAY_STRIP_BASE_PORT_OFFSETS
  const fonts = relayUnitFontSizes(scale, symbolFontSize)
  const tag = escapeXml(unit.tag)
  const disabled = new Set(unit.ports.filter((port) => port.disabled).map((port) => port.kind))
  const hasNo = unit.mode !== 'spst_nc'
  const hasNc = unit.mode !== 'spst_no'
  // 常开单触点（SPST-NO）保持断开：动触点片朝 NO 倾斜但停在固定触点之前留出间隙。
  const noOnly = unit.mode === 'spst_no'
  const movingTargetX = noOnly ? 76 : 81
  const movingTargetY = noOnly ? NO + 7 : NC - 2
  const lines: string[] = []
  lines.push(
    `<g class="relay-unit" data-unit-index="${unit.index + 1}" data-unit-tag="${tag}" data-mode="${unit.mode}" transform="translate(${RELAY_STRIP_CONTROL_GUTTER} ${oy}) scale(${scale})">`,
    `<rect x="4" y="3" width="124" height="90" rx="6" fill="#ffffff" stroke="#94a3b8" stroke-width="1.2"/>`,
    `<rect x="4" y="3" width="124" height="22" rx="6" fill="#eef2f7"/>`,
    `<rect x="4" y="17" width="124" height="8" fill="#eef2f7"/>`,
    `<line x1="4" y1="25" x2="128" y2="25" stroke="#cbd5e1" stroke-width="1"/>`,
    `<text x="12" y="18" text-anchor="start" font-family="${FONT_FAMILY}" font-size="${fonts.tag}" font-weight="700" fill="#0f172a">${tag}</text>`,
    `<text class="relay-coil-input" x="12" y="30" text-anchor="start" font-family="${FONT_FAMILY}" font-size="${fonts.coil}" font-weight="600" fill="#64748b">${controlType === 'rs485' ? 'RS485' : escapeXml(relayStripCoilPortLabel(unit.index))}</text>`,
    `<rect class="relay-coil" x="12" y="34" width="26" height="28" rx="2" fill="#f8fafc" stroke="#334155" stroke-width="1.4"/>`,
    `<line x1="38" y1="48" x2="62" y2="48" stroke="#94a3b8" stroke-width="1" stroke-dasharray="2 3"/>`,
    // 右边缘的端子焊盘（端口圆点由 X6 绘制在右边界上）；停用端口画成浅色虚线
    ...RELAY_STRIP_CHANNEL_KINDS.map((kind) => {
      const y = kind === 'NO' ? NO : kind === 'COM' ? COM : NC
      const off = disabled.has(kind)
      return `<line x1="126" y1="${y}" x2="132" y2="${y}" stroke="${off ? '#cbd5e1' : '#475569'}" stroke-width="${off ? '1.2' : '1.6'}"${off ? ' stroke-dasharray="2 2"' : ''}/>`
    }),
  )
  if (hasNc) {
    // 三路水平引线：右端在 x=104 结束，给端口文字（x≈118）留白
    lines.push(
      `<line x1="104" y1="${NC}" x2="80" y2="${NC}" stroke="#475569" stroke-width="1.4"/>`,
      `<line x1="80" y1="${NC - 4}" x2="80" y2="${NC + 4}" stroke="#334155" stroke-width="1.6"/>`,
    )
  }
  if (hasNo) {
    lines.push(
      `<line x1="104" y1="${NO}" x2="80" y2="${NO}" stroke="#475569" stroke-width="1.4"/>`,
      `<line x1="80" y1="${NO - 4}" x2="80" y2="${NO + 4}" stroke="#334155" stroke-width="1.6"/>`,
    )
  }
  lines.push(
    `<line x1="104" y1="${COM}" x2="64" y2="${COM}" stroke="#475569" stroke-width="1.4"/>`,
    `<circle cx="64" cy="${COM}" r="2.2" fill="#334155"/>`,
    `<line x1="64" y1="${COM}" x2="${movingTargetX}" y2="${movingTargetY}" stroke="#0f172a" stroke-width="1.8" stroke-linecap="round"/>`,
    `</g>`,
  )
  return lines.join('')
}

/** 生成多路继电器组的 SVG（与端子排一样作为 X6 image 节点底图；端口由 X6 叠加）。 */
export function renderRelayStripSvg(device: Device): string {
  const spec = getRelayStripSpec(device)
  const layout = computeRelayStripLayout(spec)
  const horizontal = spec.orientation !== 'vertical'
  const width = layout.width
  const height = layout.height
  const scale = spec.unitPitch / RELAY_STRIP_BASE_UNIT_WIDTH
  const crossSpan = Math.round(RELAY_STRIP_BASE_UNIT_HEIGHT * scale)
  const units: string[] = []
  const leadExtensions: string[] = []
  const coilLeads: string[] = []
  const symbolFontSize = getDeviceFontSize(device, 'symbol')
  for (const unit of layout.units) {
    units.push(
      horizontal
        ? renderHorizontalUnit(
            unit,
            RELAY_STRIP_CONTROL_GUTTER + unit.index * spec.unitPitch,
            scale,
            height,
            spec.controlType,
            symbolFontSize,
          )
        : renderVerticalUnit(
            unit,
            unit.index * spec.unitPitch,
            scale,
            spec.controlType,
            symbolFontSize,
          ),
    )
    if (horizontal && height > crossSpan) {
      // 路数较多时左侧控制列把器件加高；单元仍贴顶绘制，触点引线向下延伸到器件底边。
      for (const kind of RELAY_STRIP_CHANNEL_KINDS) {
        const baseOffset = kind === 'NO' ? 20 : kind === 'COM' ? 48 : 76
        const x = RELAY_STRIP_CONTROL_GUTTER + unit.index * spec.unitPitch + baseOffset * scale
        const disabled = unit.ports.some((port) => port.kind === kind && port.disabled)
        leadExtensions.push(
          `<line class="relay-lead-extension" data-unit-index="${unit.index + 1}" data-kind="${kind}" x1="${x}" y1="${crossSpan}" x2="${x}" y2="${height}" stroke="${disabled ? '#cbd5e1' : '#475569'}" stroke-width="${disabled ? '1.2' : '1.6'}"${disabled ? ' stroke-dasharray="2 2"' : ''}/>`,
        )
      }
    }
    if (!horizontal && spec.controlType === 'coil') {
      // 竖向排列时左侧 IN 与单元线圈中心同高，直接画一段引线接入线圈左端。
      const y = unit.index * spec.unitPitch + 48 * scale
      coilLeads.push(
        `<line class="relay-coil-lead" data-port-id="${relayStripCoilPortId(unit.index)}" x1="0" y1="${y}" x2="${RELAY_STRIP_CONTROL_GUTTER + 12 * scale}" y2="${y}" stroke="#475569" stroke-width="1.4"/>`,
      )
    }
  }
  const groundY = layout.groundPort.offset * height
  const ground = horizontal
    ? `<g class="relay-ground" data-port-id="${RELAY_STRIP_GROUND_PORT_ID}"><line x1="0" y1="${groundY}" x2="10" y2="${groundY}" stroke="#475569" stroke-width="1.4"/><line x1="10" y1="${groundY}" x2="10" y2="${groundY + 5}" stroke="#475569" stroke-width="1.4"/><line x1="6" y1="${groundY + 5}" x2="14" y2="${groundY + 5}" stroke="#334155" stroke-width="1.4"/><line x1="8" y1="${groundY + 8}" x2="12" y2="${groundY + 8}" stroke="#334155" stroke-width="1.4"/></g>`
    : `<g class="relay-ground" data-port-id="${RELAY_STRIP_GROUND_PORT_ID}"><line x1="0" y1="${groundY}" x2="6" y2="${groundY}" stroke="#475569" stroke-width="1.4"/><line x1="6" y1="${groundY}" x2="6" y2="${groundY + 4}" stroke="#475569" stroke-width="1.4"/><line x1="3" y1="${groundY + 4}" x2="9" y2="${groundY + 4}" stroke="#334155" stroke-width="1.4"/><line x1="4.5" y1="${groundY + 6}" x2="7.5" y2="${groundY + 6}" stroke="#334155" stroke-width="1.4"/></g>`
  const label = escapeXml(`${device.tag} ${device.name}`)
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${label}">`,
    `<g class="relay-strip" data-units="${spec.unitCount}" data-orientation="${spec.orientation}" data-pitch="${spec.unitPitch}" data-control-type="${spec.controlType}">`,
    ...units,
    ...leadExtensions,
    ...coilLeads,
    ground,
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
  spec: Pick<RelayStripSpec, 'unitCount' | 'orientation'> &
    Partial<Pick<RelayStripSpec, 'controlType' | 'unitPitch'>>,
  options: { gap?: number; minX?: number; minY?: number; maxX?: number; maxY?: number } = {},
): { x: number; y: number } {
  const normalized = normalizeRelayStripSpec({
    unitCount: spec.unitCount,
    orientation: spec.orientation,
    unitPitch: spec.unitPitch,
    controlType: spec.controlType,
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
