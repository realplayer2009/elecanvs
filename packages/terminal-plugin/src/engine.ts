import { buildPortConnectionMap, createId, resolveWireEndpoint } from '@elecanvs/ir'
import type {
  Device,
  DevicePort,
  ElecanvsDocument,
  TerminalBridge,
  TerminalKind,
  Wire,
} from '@elecanvs/ir'
import type {
  BlockedTerminalPort,
  ConfigureTerminalStripResult,
  SetTerminalShortingsResult,
  SimpleTerminalKind,
  TerminalBridgeKind,
  TerminalCheckIssue,
  TerminalOrientation,
  TerminalShortingError,
  TerminalShortingGroup,
  TerminalShortingGroupInput,
  SetTerminalShortingsOptions,
  TerminalShortingSide,
  TerminalStripSpec,
  TerminalStripSummary,
  TerminalStripView,
  TerminalUnitView,
  TerminalWireEnd,
} from './types.js'
import {
  TERMINAL_STRIP_UNIT_PITCH,
  formatTerminalSpecText,
  parseTerminalStripFontSize,
  specToMeta,
} from './stripSpec.js'
export {
  TERMINAL_STRIP_DEFAULT_FONT_SIZE,
  TERMINAL_STRIP_MAX_FONT_SIZE,
  TERMINAL_STRIP_MIN_FONT_SIZE,
  TERMINAL_STRIP_UNIT_PITCH,
  resolveTerminalStripFontSize,
} from './stripSpec.js'

const KIND_LABELS: Record<TerminalKind, string> = {
  feed_through: '直通',
  test: '试验',
  ground: '接地',
  fuse: '熔断',
  disconnect: '断开',
  double_level: '双层',
}

export function getTerminalKindLabel(kind: TerminalKind): string {
  return KIND_LABELS[kind] ?? kind
}

export const TERMINAL_STRIP_MIN_UNIT_PITCH = 20
export const TERMINAL_STRIP_MAX_UNIT_PITCH = 500

function inferUnitNumber(port: DevicePort, fallbackIdx: number): string {
  if (port.pinNumber && port.pinNumber.trim()) return port.pinNumber.trim()
  const match = port.id.match(/^(.+?)[LR]\d*$/i)
  if (match) return match[1]
  const labelMatch = port.label.match(/^(.+?)[LR]\d*$/i)
  if (labelMatch) return labelMatch[1]
  return String(fallbackIdx)
}

function inferSide(port: DevicePort): 'internal' | 'external' {
  if (port.terminalSide) return port.terminalSide
  if (port.side === 'right' || port.side === 'bottom' || /[R]\d*$/i.test(port.id)) return 'external'
  return 'internal'
}

function inferKind(dev: Device, port: DevicePort): TerminalKind {
  if (port.terminalKind) return port.terminalKind
  const spec = (dev.spec ?? '').toUpperCase()
  const name = dev.name.toUpperCase()
  if (spec.includes('TEST') || name.includes('试验')) return 'test'
  if (spec.includes('PE') || name.includes('接地')) return 'ground'
  if (spec.includes('FUSE') || name.includes('熔断')) return 'fuse'
  return 'feed_through'
}

function isSimpleTerminalKind(v: unknown): v is SimpleTerminalKind {
  return v === 'feed_through' || v === 'test' || v === 'ground'
}

function isTerminalKind(v: unknown): v is TerminalKind {
  return (
    v === 'feed_through' ||
    v === 'test' ||
    v === 'ground' ||
    v === 'fuse' ||
    v === 'disconnect' ||
    v === 'double_level'
  )
}

function isTerminalOrientation(v: unknown): v is TerminalOrientation {
  return v === 'vertical' || v === 'horizontal'
}

function clampHoleCount(v: unknown, fallback: 1 | 2 | 3 | 4 = 1): 1 | 2 | 3 | 4 {
  const n = typeof v === 'number' ? v : Number(v)
  if (!Number.isFinite(n)) return fallback
  const clamped = Math.max(1, Math.min(4, Math.floor(n)))
  return clamped as 1 | 2 | 3 | 4
}

export function normalizeTerminalStripSpec(raw?: Partial<TerminalStripSpec>): TerminalStripSpec {
  const unitRaw = typeof raw?.unitCount === 'number' ? raw.unitCount : Number(raw?.unitCount)
  const unitCount = Number.isFinite(unitRaw) ? Math.max(1, Math.min(128, Math.floor(unitRaw))) : 4
  const pitchRaw = typeof raw?.unitPitch === 'number' ? raw.unitPitch : Number(raw?.unitPitch)
  const unitPitch = Number.isFinite(pitchRaw)
    ? Math.max(
        TERMINAL_STRIP_MIN_UNIT_PITCH,
        Math.min(TERMINAL_STRIP_MAX_UNIT_PITCH, Math.floor(pitchRaw)),
      )
    : TERMINAL_STRIP_UNIT_PITCH

  const inCount = raw?.inCount !== undefined ? clampHoleCount(raw.inCount, 1) : 1
  const outCount = raw?.outCount !== undefined ? clampHoleCount(raw.outCount, 1) : 1

  const orientation: TerminalOrientation = isTerminalOrientation(raw?.orientation)
    ? raw.orientation
    : 'vertical'

  const kind: SimpleTerminalKind = isSimpleTerminalKind(raw?.kind) ? raw.kind : 'feed_through'

  const startRaw =
    typeof raw?.numbering?.start === 'number' ? raw.numbering.start : Number(raw?.numbering?.start)
  const start = Number.isFinite(startRaw) ? Math.max(0, Math.floor(startRaw)) : 1

  const stepRaw =
    typeof raw?.numbering?.step === 'number' ? raw.numbering.step : Number(raw?.numbering?.step)
  const step = Number.isFinite(stepRaw) ? Math.max(1, Math.floor(stepRaw)) : 1

  const prefix = typeof raw?.numbering?.prefix === 'string' ? raw.numbering.prefix.trim() : ''

  const spec: TerminalStripSpec = {
    unitCount,
    unitPitch,
    inCount,
    outCount,
    orientation,
    numbering: { start, prefix, step },
    kind,
  }
  // Only attach `fontSize` when explicitly provided so existing specs keep an identical shape.
  if (raw?.fontSize !== undefined) {
    const fontSize = parseTerminalStripFontSize(raw.fontSize)
    if (fontSize !== undefined) spec.fontSize = fontSize
  }
  return spec
}

interface GroupedUnitPorts {
  number: string
  internals: DevicePort[]
  externals: DevicePort[]
}

function groupPortsByUnit(ports: DevicePort[]): GroupedUnitPorts[] {
  const order: GroupedUnitPorts[] = []
  const byNum = new Map<string, GroupedUnitPorts>()
  let fallback = 1

  for (const port of ports) {
    const num = inferUnitNumber(port, fallback++)
    let group = byNum.get(num)
    if (!group) {
      group = { number: num, internals: [], externals: [] }
      byNum.set(num, group)
      order.push(group)
    }
    if (inferSide(port) === 'internal') group.internals.push(port)
    else group.externals.push(port)
  }

  return order
}

function inferNumberingFromUnits(units: GroupedUnitPorts[]): {
  start: number
  prefix: string
  step: number
} {
  if (units.length === 0) return { start: 1, prefix: '', step: 1 }
  const firstMatch = units[0].number.match(/^(.*?)(\d+)$/)
  if (!firstMatch) return { start: 1, prefix: '', step: 1 }

  const prefix = firstMatch[1]
  const start = Number(firstMatch[2])
  let step = 1
  if (units.length >= 2) {
    const secondMatch = units[1].number.match(/^(.*?)(\d+)$/)
    if (secondMatch && secondMatch[1] === prefix) {
      const diff = Number(secondMatch[2]) - start
      if (Number.isFinite(diff) && diff > 0) step = diff
    }
  }
  return { start, prefix, step }
}

function inferSpecKind(dev: Device): SimpleTerminalKind {
  const counts: Record<SimpleTerminalKind, number> = {
    feed_through: 0,
    test: 0,
    ground: 0,
  }
  for (const p of dev.ports) {
    if (p.terminalKind && isSimpleTerminalKind(p.terminalKind)) {
      counts[p.terminalKind] += 1
    }
  }
  const spec = (dev.spec ?? '').toUpperCase()
  const name = dev.name.toUpperCase()
  const fallback: SimpleTerminalKind =
    spec.includes('TEST') || name.includes('试验')
      ? 'test'
      : spec.includes('PE') || name.includes('接地')
        ? 'ground'
        : 'feed_through'

  const totalVotes = counts.feed_through + counts.test + counts.ground
  if (totalVotes === 0) return fallback

  if (counts.test > counts.feed_through && counts.test >= counts.ground) return 'test'
  if (counts.ground > counts.feed_through && counts.ground > counts.test) return 'ground'
  if (counts.feed_through > counts.test && counts.feed_through > counts.ground)
    return 'feed_through'
  return fallback
}

export function getTerminalStripSpec(dev: Device): TerminalStripSpec {
  const meta = dev.meta ?? {}
  const groups = groupPortsByUnit(dev.ports)

  const inferredUnitCount = Math.max(1, groups.length)
  const inferredInCount = clampHoleCount(
    groups.reduce((max, g) => Math.max(max, g.internals.length), 1),
    1,
  )
  const inferredOutCount = clampHoleCount(
    groups.reduce((max, g) => Math.max(max, g.externals.length), 1),
    1,
  )

  let horizPorts = 0
  let vertPorts = 0
  for (const p of dev.ports) {
    if (p.side === 'top' || p.side === 'bottom') horizPorts += 1
    else vertPorts += 1
  }
  const inferredOrientation: TerminalOrientation =
    horizPorts > vertPorts ? 'horizontal' : 'vertical'
  const inferredNumbering = inferNumberingFromUnits(groups)
  const inferredKind = inferSpecKind(dev)

  return normalizeTerminalStripSpec({
    unitCount: typeof meta.term_unitCount === 'number' ? meta.term_unitCount : inferredUnitCount,
    unitPitch:
      typeof meta.term_unitPitch === 'number' ? meta.term_unitPitch : TERMINAL_STRIP_UNIT_PITCH,
    inCount:
      typeof meta.term_inCount === 'number'
        ? clampHoleCount(meta.term_inCount, inferredInCount)
        : inferredInCount,
    outCount:
      typeof meta.term_outCount === 'number'
        ? clampHoleCount(meta.term_outCount, inferredOutCount)
        : inferredOutCount,
    orientation: isTerminalOrientation(meta.term_orientation)
      ? meta.term_orientation
      : inferredOrientation,
    numbering: {
      start: typeof meta.term_numStart === 'number' ? meta.term_numStart : inferredNumbering.start,
      prefix:
        typeof meta.term_numPrefix === 'string' ? meta.term_numPrefix : inferredNumbering.prefix,
      step: typeof meta.term_numStep === 'number' ? meta.term_numStep : inferredNumbering.step,
    },
    kind: isSimpleTerminalKind(meta.term_kind) ? meta.term_kind : inferredKind,
    ...(typeof meta.term_fontSize === 'number' && Number.isFinite(meta.term_fontSize)
      ? { fontSize: meta.term_fontSize }
      : {}),
  })
}

export function computeTerminalStripLayout(spec: TerminalStripSpec): {
  width: number
  height: number
  ports: DevicePort[]
} {
  const s = normalizeTerminalStripSpec(spec)
  const ports: DevicePort[] = []

  if (s.orientation === 'vertical') {
    const headerH = 24
    const padB = 10
    const rowH = Math.max(s.unitPitch, Math.max(s.inCount, s.outCount) * 18 + 10)
    const width = 128
    const height = headerH + s.unitCount * rowH + padB

    for (let i = 0; i < s.unitCount; i++) {
      const num = `${s.numbering.prefix}${s.numbering.start + i * s.numbering.step}`
      for (let k = 0; k < s.inCount; k++) {
        const id = s.inCount === 1 ? `${num}L` : `${num}L${k + 1}`
        const y = headerH + i * rowH + (rowH * (k + 1)) / (s.inCount + 1)
        ports.push({
          id,
          label: id,
          side: 'left',
          offset: Number((y / height).toFixed(4)),
          electricalType: 'terminal',
          pinNumber: num,
          terminalKind: s.kind,
          terminalSide: 'internal',
          optional: true,
        })
      }
      for (let k = 0; k < s.outCount; k++) {
        const id = s.outCount === 1 ? `${num}R` : `${num}R${k + 1}`
        const y = headerH + i * rowH + (rowH * (k + 1)) / (s.outCount + 1)
        ports.push({
          id,
          label: id,
          side: 'right',
          offset: Number((y / height).toFixed(4)),
          electricalType: 'terminal',
          pinNumber: num,
          terminalKind: s.kind,
          terminalSide: 'external',
          optional: true,
        })
      }
    }

    return { width, height, ports }
  }

  const headerW = 28
  const padR = 10
  const colW = Math.max(s.unitPitch, Math.max(s.inCount, s.outCount) * 20 + 12)
  const height = 112
  const width = headerW + s.unitCount * colW + padR

  for (let i = 0; i < s.unitCount; i++) {
    const num = `${s.numbering.prefix}${s.numbering.start + i * s.numbering.step}`
    for (let k = 0; k < s.inCount; k++) {
      const id = s.inCount === 1 ? `${num}L` : `${num}L${k + 1}`
      const x = headerW + i * colW + (colW * (k + 1)) / (s.inCount + 1)
      ports.push({
        id,
        label: id,
        side: 'top',
        offset: Number((x / width).toFixed(4)),
        electricalType: 'terminal',
        pinNumber: num,
        terminalKind: s.kind,
        terminalSide: 'internal',
        optional: true,
      })
    }
    for (let k = 0; k < s.outCount; k++) {
      const id = s.outCount === 1 ? `${num}R` : `${num}R${k + 1}`
      const x = headerW + i * colW + (colW * (k + 1)) / (s.outCount + 1)
      ports.push({
        id,
        label: id,
        side: 'bottom',
        offset: Number((x / width).toFixed(4)),
        electricalType: 'terminal',
        pinNumber: num,
        terminalKind: s.kind,
        terminalSide: 'external',
        optional: true,
      })
    }
  }

  return { width, height, ports }
}

export function configureTerminalStrip(
  doc: ElecanvsDocument,
  stripIdOrTag: string,
  patch: Partial<TerminalStripSpec>,
): ConfigureTerminalStripResult {
  const dev = doc.devices.find(
    (d) => isTerminalDevice(d) && (d.id === stripIdOrTag || d.tag === stripIdOrTag),
  )
  if (!dev) {
    return {
      ok: false,
      document: doc,
      spec: normalizeTerminalStripSpec(),
      message: `未找到端子排: ${stripIdOrTag}`,
    }
  }

  const currentSpec = getTerminalStripSpec(dev)
  const rawPatch = patch as Partial<Record<keyof TerminalStripSpec, unknown>>
  const clearFontSize =
    'fontSize' in patch && (rawPatch.fontSize === undefined || rawPatch.fontSize === null)
  const nextSpec = normalizeTerminalStripSpec({
    ...currentSpec,
    ...patch,
    ...(clearFontSize ? { fontSize: undefined } : {}),
    numbering: {
      ...currentSpec.numbering,
      ...patch.numbering,
    },
  })

  const oldGroups = groupPortsByUnit(dev.ports)
  const layout = computeTerminalStripLayout(nextSpec)
  const newGroups = groupPortsByUnit(layout.ports)
  const connMap = buildPortConnectionMap(doc)

  const portIdMap = new Map<string, string>()
  const blockedPorts: BlockedTerminalPort[] = []

  oldGroups.forEach((oldUnit, uIdx) => {
    const newUnit = uIdx < nextSpec.unitCount ? newGroups[uIdx] : undefined

    const handleSide = (
      oldPorts: DevicePort[],
      newPorts: DevicePort[],
      side: 'internal' | 'external',
      limit: number,
    ) => {
      oldPorts.forEach((oldPort, hIdx) => {
        if (newUnit && hIdx < limit && newPorts[hIdx]) {
          portIdMap.set(oldPort.id, newPorts[hIdx].id)
          return
        }
        const wires = connMap.get(`${dev.id}:${oldPort.id}`) ?? []
        if (wires.length > 0) {
          blockedPorts.push({
            portId: oldPort.id,
            unitNumber: oldUnit.number,
            side,
            wireIds: wires.map((w) => w.id),
            wireLabels: wires.map((w) => w.label),
          })
        }
      })
    }

    handleSide(oldUnit.internals, newUnit?.internals ?? [], 'internal', nextSpec.inCount)
    handleSide(oldUnit.externals, newUnit?.externals ?? [], 'external', nextSpec.outCount)
  })

  if (blockedPorts.length > 0) {
    const detail = blockedPorts.map((p) => `${p.portId}（${p.wireLabels.join('、')}）`).join('；')
    return {
      ok: false,
      document: doc,
      spec: currentSpec,
      blockedPorts,
      message: `阻断缩容：拟移除的端子孔仍有导线连接：${detail}`,
    }
  }

  const next = structuredClone(doc)
  const nextDev = next.devices.find((d) => d.id === dev.id)!
  nextDev.width = layout.width
  nextDev.height = layout.height
  nextDev.ports = layout.ports
  const nextDevMeta = { ...(nextDev.meta ?? {}), ...specToMeta(nextSpec) }
  if (nextSpec.fontSize === undefined) delete nextDevMeta.term_fontSize
  nextDev.meta = nextDevMeta
  delete nextDev.meta.originalWidth
  delete nextDev.meta.originalHeight
  nextDev.spec = formatTerminalSpecText(nextSpec)

  for (const w of next.wires) {
    if (w.source.deviceId === nextDev.id) {
      const mapped = portIdMap.get(w.source.portId)
      if (mapped) w.source.portId = mapped
    }
    if (w.target.deviceId === nextDev.id) {
      const mapped = portIdMap.get(w.target.portId)
      if (mapped) w.target.portId = mapped
    }
  }

  if (nextDev.bridges) {
    nextDev.bridges = nextDev.bridges
      .map((b) => {
        const fromPortId = portIdMap.get(b.fromPortId)
        const toPortId = portIdMap.get(b.toPortId)
        if (!fromPortId || !toPortId) return null
        return { ...b, fromPortId, toPortId }
      })
      .filter((b): b is TerminalBridge => b !== null)
  }

  const orientLabel = nextSpec.orientation === 'horizontal' ? '横排' : '竖排'
  return {
    ok: true,
    document: next,
    spec: nextSpec,
    stripDevice: nextDev,
    message: `已更新端子排 ${nextDev.tag}：${nextSpec.unitCount} 位 · ${nextSpec.inCount}进${nextSpec.outCount}出 · ${orientLabel} · ${getTerminalKindLabel(nextSpec.kind)}`,
  }
}

function isParameterizedTerminalStrip(dev: Device): boolean {
  if (dev.meta?.sheetInterface === true || dev.ports.length < 2) return false
  return (
    dev.symbolId === 'terminal_strip' ||
    (dev.symbolId === 'terminal_block' &&
      (typeof dev.meta?.term_unitCount === 'number' ||
        isTerminalOrientation(dev.meta?.term_orientation)))
  )
}

export function resetTerminalStripUnitPitch(
  doc: ElecanvsDocument,
  stripIdOrTag: string,
): ConfigureTerminalStripResult {
  const dev = doc.devices.find(
    (d) => isTerminalDevice(d) && (d.id === stripIdOrTag || d.tag === stripIdOrTag),
  )
  if (!dev) {
    return {
      ok: false,
      document: doc,
      spec: normalizeTerminalStripSpec(),
      message: `未找到端子排: ${stripIdOrTag}`,
    }
  }
  if (!isParameterizedTerminalStrip(dev)) {
    return {
      ok: false,
      document: doc,
      spec: getTerminalStripSpec(dev),
      message: `端子排 ${dev.tag} 不是可恢复标准节距的参数化端子排`,
    }
  }

  const result = configureTerminalStrip(doc, dev.id, {
    ...getTerminalStripSpec(dev),
    unitPitch: TERMINAL_STRIP_UNIT_PITCH,
  })
  if (!result.ok || !result.stripDevice) return result

  const nextDevice = result.document.devices.find((d) => d.id === dev.id)!
  if (nextDevice.meta) {
    delete nextDevice.meta.originalWidth
    delete nextDevice.meta.originalHeight
  }

  return {
    ...result,
    message: `已恢复端子排 ${nextDevice.tag} 的标准节距：${TERMINAL_STRIP_UNIT_PITCH}`,
  }
}

function isTerminalDevice(dev: Device): boolean {
  return dev.symbolId === 'terminal_block' || dev.symbolId === 'terminal_strip'
}

export function inspectTerminalStrip(
  doc: ElecanvsDocument,
  stripIdOrTag: string,
  sharedConnMap?: Map<string, Wire[]>,
): TerminalStripView | null {
  const dev = doc.devices.find(
    (d) => isTerminalDevice(d) && (d.id === stripIdOrTag || d.tag === stripIdOrTag),
  )
  if (!dev) return null

  const connMap = sharedConnMap ?? buildPortConnectionMap(doc)
  const bridges = dev.bridges ?? []
  const bridgedPorts = new Set<string>()
  for (const b of bridges) {
    bridgedPorts.add(b.fromPortId)
    bridgedPorts.add(b.toPortId)
  }

  const unitMap = new Map<string, TerminalUnitView>()
  let fallback = 1

  for (const port of dev.ports) {
    const num = inferUnitNumber(port, fallback++)
    const side = inferSide(port)
    const kind = inferKind(dev, port)
    let unit = unitMap.get(num)
    if (!unit) {
      unit = {
        number: num,
        internalPortIds: [],
        externalPortIds: [],
        kind,
        internalWires: [],
        externalWires: [],
        isSpare: true,
        bridged: false,
      }
      unitMap.set(num, unit)
    }
    if (side === 'internal') unit.internalPortIds.push(port.id)
    else unit.externalPortIds.push(port.id)

    if (bridgedPorts.has(port.id)) unit.bridged = true

    const wires = connMap.get(`${dev.id}:${port.id}`) ?? []
    for (const w of wires) {
      const peer = w.source.deviceId === dev.id && w.source.portId === port.id ? w.target : w.source
      const resolvedPeer = resolveWireEndpoint(doc, peer)
      const end: TerminalWireEnd = {
        wireId: w.id,
        wireLabel: w.label,
        netId: w.netId,
        peerDeviceId: peer.deviceId,
        peerTag: resolvedPeer?.tag ?? peer.deviceId,
        peerPortId: peer.portId,
        signalType: w.signalType,
        gauge: w.gauge,
        color: w.color,
        shielded: w.shielded,
      }
      if (side === 'internal') unit.internalWires.push(end)
      else unit.externalWires.push(end)
    }
  }

  const units = Array.from(unitMap.values()).sort((a, b) =>
    a.number.localeCompare(b.number, undefined, { numeric: true, sensitivity: 'base' }),
  )
  for (const u of units) {
    u.isSpare = u.internalWires.length === 0 && u.externalWires.length === 0
  }

  const spareUnits = units.filter((u) => u.isSpare).length
  const shortingGroups = deriveTerminalShortingGroups(dev, units)
  return {
    deviceId: dev.id,
    tag: dev.tag,
    name: dev.name,
    spec: dev.spec,
    location: dev.location,
    totalUnits: units.length,
    usedUnits: units.length - spareUnits,
    spareUnits,
    bridgeCount: bridges.length,
    shortingGroupCount: shortingGroups.length,
    units,
    bridges,
    shortingGroups,
  }
}

export function listTerminalStrips(doc: ElecanvsDocument): TerminalStripSummary[] {
  const strips = doc.devices.filter(isTerminalDevice)
  // Share one connectivity pass across all strip summaries.
  const connMap = strips.length > 0 ? buildPortConnectionMap(doc) : undefined
  return strips
    .map((d) => inspectTerminalStrip(doc, d.id, connMap))
    .filter((s): s is TerminalStripView => s !== null)
    .map((s) => ({
      deviceId: s.deviceId,
      tag: s.tag,
      name: s.name,
      spec: s.spec,
      location: s.location,
      totalUnits: s.totalUnits,
      usedUnits: s.usedUnits,
      spareUnits: s.spareUnits,
      bridgeCount: s.bridgeCount,
      shortingGroupCount: s.shortingGroupCount,
    }))
}

/**
 * Terminal-strip-specific Electrical Rule Check (ERC).
 */
export function checkTerminalStrips(
  doc: ElecanvsDocument,
  stripIdOrTag?: string,
): TerminalCheckIssue[] {
  const issues: TerminalCheckIssue[] = []
  let seq = 1
  const nextId = () => `term_erc_${seq++}`

  const targetDevs = doc.devices.filter(
    (d) =>
      isTerminalDevice(d) && (!stripIdOrTag || d.id === stripIdOrTag || d.tag === stripIdOrTag),
  )
  const connMap = targetDevs.length > 0 ? buildPortConnectionMap(doc) : undefined

  for (const dev of targetDevs) {
    const view = inspectTerminalStrip(doc, dev.id, connMap)
    if (!view) continue
    const portIds = new Set(dev.ports.map((p) => p.id))

    // 1. Validate bridges
    for (const b of view.bridges) {
      if (!portIds.has(b.fromPortId) || !portIds.has(b.toPortId)) {
        issues.push({
          id: nextId(),
          code: 'TERM_INVALID_BRIDGE',
          severity: 'error',
          stripTag: view.tag,
          stripDeviceId: view.deviceId,
          terminalNumber: `${b.fromPortId}-${b.toPortId}`,
          message: `端子排 ${view.tag} 的短接片引用了不存在的引脚（${b.fromPortId} ↔ ${b.toPortId}）`,
          suggestion: '移除无效短接片或重新绑定正确的端子引脚。',
        })
      }
    }

    // 2. Unit-level rules
    for (const u of view.units) {
      if (u.isSpare) continue

      const inCount = u.internalWires.length
      const outCount = u.externalWires.length
      const allWires = [...u.internalWires, ...u.externalWires]

      // Single-sided terminal (internal wired, external empty or vice versa)
      if ((inCount > 0 && outCount === 0) || (inCount === 0 && outCount > 0)) {
        if (!u.bridged) {
          const emptySide = inCount === 0 ? '柜内侧' : '柜外侧'
          issues.push({
            id: nextId(),
            code: 'TERM_SINGLE_SIDED',
            severity: 'warning',
            stripTag: view.tag,
            stripDeviceId: view.deviceId,
            terminalNumber: u.number,
            message: `端子 ${view.tag}:${u.number} 仅单侧接线，${emptySide}悬空`,
            suggestion: `核对是否漏接${emptySide}导线，或通过短接片引至相邻端子。`,
          })
        }
      }

      // Over-crimped check (>2 wires on one screw side)
      if (inCount > 2 || outCount > 2) {
        const sideText = inCount > 2 ? `柜内侧（${inCount}根）` : `柜外侧（${outCount}根）`
        issues.push({
          id: nextId(),
          code: 'TERM_OVER_CRIMPED',
          severity: 'warning',
          stripTag: view.tag,
          stripDeviceId: view.deviceId,
          terminalNumber: u.number,
          message: `端子 ${view.tag}:${u.number} ${sideText}压接导线超过 2 根，存在松动发热风险`,
          suggestion: '建议增加相邻端子并用短接片并联分配，严禁同一压线孔塞入过多线芯。',
        })
      }

      // CT current wire not using test terminal
      const hasCt = allWires.some((w) => w.signalType === 'ct_current')
      if (hasCt && u.kind !== 'test' && u.kind !== 'disconnect') {
        issues.push({
          id: nextId(),
          code: 'TERM_CT_NOT_TEST_TYPE',
          severity: 'warning',
          stripTag: view.tag,
          stripDeviceId: view.deviceId,
          terminalNumber: u.number,
          message: `端子 ${view.tag}:${u.number} 接入了 CT 电流回路，但当前类型为「${getTerminalKindLabel(u.kind)}」`,
          suggestion:
            '按 10kV 二次规范，CT 回路应使用试验/可断开型端子（如 UK-6N-TEST）以便带电校验。',
        })
      }

      // Mixed logical nets on the same terminal unit
      const netSet = new Set(allWires.map((w) => w.netId).filter(Boolean))
      if (netSet.size > 1) {
        issues.push({
          id: nextId(),
          code: 'TERM_MIXED_NETS',
          severity: 'error',
          stripTag: view.tag,
          stripDeviceId: view.deviceId,
          terminalNumber: u.number,
          message: `端子 ${view.tag}:${u.number} 混接了多个不同网络（${Array.from(netSet).join(', ')}）`,
          suggestion: '同一端子片为等电位连接，不同网络混接会导致短路或逻辑错误。',
        })
      }
    }
  }

  return issues
}

export interface CreateTerminalStripOptions {
  tag: string
  name?: string
  spec?: string
  location?: string
  unitCount: number
  kind?: TerminalKind
  inCount?: 1 | 2 | 3 | 4
  outCount?: 1 | 2 | 3 | 4
  orientation?: TerminalOrientation
  unitPitch?: number
  fontSize?: number
  numbering?: Partial<TerminalStripSpec['numbering']>
  x?: number
  y?: number
}

export function createTerminalStrip(
  doc: ElecanvsDocument,
  opts: CreateTerminalStripOptions,
): { document: ElecanvsDocument; stripDevice: Device } {
  const next = structuredClone(doc)
  const rawKind = opts.kind ?? 'feed_through'
  const normalizedSpec = normalizeTerminalStripSpec({
    unitCount: opts.unitCount,
    inCount: opts.inCount,
    outCount: opts.outCount,
    orientation: opts.orientation,
    unitPitch: opts.unitPitch,
    fontSize: opts.fontSize,
    numbering: opts.numbering ? { start: 1, prefix: '', step: 1, ...opts.numbering } : undefined,
    kind: isSimpleTerminalKind(rawKind) ? rawKind : 'feed_through',
  })

  const layout = computeTerminalStripLayout(normalizedSpec)
  const ports = isSimpleTerminalKind(rawKind)
    ? layout.ports
    : layout.ports.map((p) => ({ ...p, terminalKind: rawKind }))

  const device: Device = {
    id: createId('dev_term_' + opts.tag.replace(/[^a-zA-Z0-9_]/g, '_')),
    tag: opts.tag,
    symbolId: 'terminal_strip',
    name: opts.name ?? `${opts.tag} 端子排`,
    category: '端子与接地',
    spec: opts.spec ?? formatTerminalSpecText(normalizedSpec),
    location: opts.location ?? '=K01+TERM',
    width: layout.width,
    height: layout.height,
    x: opts.x ?? 860,
    y: opts.y ?? 140,
    ports,
    bridges: [],
    meta: specToMeta(normalizedSpec),
  }
  next.devices.push(device)
  return { document: next, stripDevice: device }
}

export function appendTerminals(
  doc: ElecanvsDocument,
  stripIdOrTag: string,
  count: number,
  kind?: TerminalKind,
): ElecanvsDocument {
  if (!Number.isInteger(count) || count < 1 || count > 32) {
    throw new Error('追加端子位数 count 必须是 1-32 的整数')
  }
  if (kind !== undefined && !isTerminalKind(kind)) {
    throw new Error(`未知端子类型: ${String(kind)}`)
  }

  const next = structuredClone(doc)
  const dev = next.devices.find(
    (d) => isTerminalDevice(d) && (d.id === stripIdOrTag || d.tag === stripIdOrTag),
  )
  if (!dev) throw new Error(`未找到端子排: ${stripIdOrTag}`)

  const spec = getTerminalStripSpec(dev)
  const addKind = kind ?? spec.kind
  const existingGroups = groupPortsByUnit(dev.ports)
  const existingNumbers = new Set(existingGroups.map((g) => g.number))
  const usedIds = new Set(dev.ports.map((p) => p.id))
  const prefix = spec.numbering.prefix
  const step = spec.numbering.step

  const numericNumbers = existingGroups
    .map((g) => g.number)
    .filter((n) => n.startsWith(prefix) && /^\d+$/.test(n.slice(prefix.length)))
    .map((n) => Number(n.slice(prefix.length)))
  let nextNumber =
    numericNumbers.length > 0
      ? Math.max(...numericNumbers) + step
      : spec.numbering.start + existingGroups.length * step

  const uniquePortId = (base: string): string => {
    if (!usedIds.has(base)) {
      usedIds.add(base)
      return base
    }
    let suffix = 2
    while (usedIds.has(`${base}_${suffix}`)) suffix += 1
    const id = `${base}_${suffix}`
    usedIds.add(id)
    return id
  }

  const newPorts: DevicePort[] = []
  for (let i = 0; i < count; i++) {
    while (existingNumbers.has(`${prefix}${nextNumber}`)) nextNumber += step
    const num = `${prefix}${nextNumber}`
    nextNumber += step
    existingNumbers.add(num)

    for (let k = 0; k < spec.inCount; k++) {
      const base = spec.inCount === 1 ? `${num}L` : `${num}L${k + 1}`
      newPorts.push({
        id: uniquePortId(base),
        label: base,
        side: 'left',
        offset: 0.5,
        electricalType: 'terminal',
        pinNumber: num,
        terminalKind: addKind,
        terminalSide: 'internal',
        optional: true,
      })
    }
    for (let k = 0; k < spec.outCount; k++) {
      const base = spec.outCount === 1 ? `${num}R` : `${num}R${k + 1}`
      newPorts.push({
        id: uniquePortId(base),
        label: base,
        side: 'right',
        offset: 0.5,
        electricalType: 'terminal',
        pinNumber: num,
        terminalKind: addKind,
        terminalSide: 'external',
        optional: true,
      })
    }
  }

  const totalUnits = existingGroups.length + count
  const layout = computeTerminalStripLayout({
    ...spec,
    unitCount: totalUnits,
    kind: spec.kind,
  })
  const layoutGroups = groupPortsByUnit(layout.ports)
  const placeGroup = (ports: DevicePort[], layoutGroup: GroupedUnitPorts | undefined) => {
    if (!layoutGroup) return
    const place = (list: DevicePort[], anchors: DevicePort[]) => {
      list.forEach((port, idx) => {
        const anchor = anchors[idx]
        if (!anchor) return
        port.side = anchor.side
        port.offset = anchor.offset
      })
    }
    place(
      ports.filter((p) => inferSide(p) === 'internal'),
      layoutGroup.internals,
    )
    place(
      ports.filter((p) => inferSide(p) === 'external'),
      layoutGroup.externals,
    )
  }
  existingGroups.forEach((group, idx) =>
    placeGroup([...group.internals, ...group.externals], layoutGroups[idx]),
  )
  const newGroups = groupPortsByUnit(newPorts)
  newGroups.forEach((group, idx) =>
    placeGroup([...group.internals, ...group.externals], layoutGroups[existingGroups.length + idx]),
  )

  dev.ports = [...dev.ports, ...newPorts]
  dev.width = layout.width
  dev.height = layout.height
  const nextMeta: Record<string, string | number | boolean> = {
    ...(dev.meta ?? {}),
    term_unitCount: totalUnits,
    term_unitPitch: spec.unitPitch,
    term_inCount: spec.inCount,
    term_outCount: spec.outCount,
    term_orientation: spec.orientation,
    term_numStart: spec.numbering.start,
    term_numPrefix: spec.numbering.prefix,
    term_numStep: spec.numbering.step,
    term_kind: spec.kind,
  }
  if (spec.fontSize !== undefined) nextMeta.term_fontSize = spec.fontSize
  else delete nextMeta.term_fontSize
  dev.meta = nextMeta
  return next
}

export function addTerminalBridge(
  doc: ElecanvsDocument,
  stripIdOrTag: string,
  fromPortId: string,
  toPortId: string,
  kind: 'jumper' | 'shorting_bar' = 'jumper',
  label?: string,
): ElecanvsDocument {
  const next = structuredClone(doc)
  const dev = next.devices.find(
    (d) => isTerminalDevice(d) && (d.id === stripIdOrTag || d.tag === stripIdOrTag),
  )
  if (!dev) throw new Error(`未找到端子排: ${stripIdOrTag}`)
  if (!dev.ports.some((p) => p.id === fromPortId) || !dev.ports.some((p) => p.id === toPortId)) {
    throw new Error(`端子排 ${dev.tag} 不存在引脚 ${fromPortId} 或 ${toPortId}`)
  }
  const bridges = dev.bridges ?? []
  const exists = bridges.some(
    (b) =>
      (b.fromPortId === fromPortId && b.toPortId === toPortId) ||
      (b.fromPortId === toPortId && b.toPortId === fromPortId),
  )
  if (!exists) {
    bridges.push({ fromPortId, toPortId, kind, label })
  }
  dev.bridges = bridges
  return next
}

export function removeTerminalBridge(
  doc: ElecanvsDocument,
  stripIdOrTag: string,
  fromPortId: string,
  toPortId: string,
): ElecanvsDocument {
  const next = structuredClone(doc)
  const dev = next.devices.find(
    (d) => isTerminalDevice(d) && (d.id === stripIdOrTag || d.tag === stripIdOrTag),
  )
  if (!dev) throw new Error(`未找到端子排: ${stripIdOrTag}`)
  dev.bridges = (dev.bridges ?? []).filter(
    (b) =>
      !(
        (b.fromPortId === fromPortId && b.toPortId === toPortId) ||
        (b.fromPortId === toPortId && b.toPortId === fromPortId)
      ),
  )
  return next
}

/** Synthetic group id for a legacy ungrouped bridge (pair of terminals). */
export function bridgeGroupKey(
  b: Pick<TerminalBridge, 'fromPortId' | 'toPortId' | 'groupId'>,
): string {
  return b.groupId ?? `pair:${b.fromPortId}~${b.toPortId}`
}

/**
 * Derive logical shorting groups from a terminal device's pairwise bridges.
 * Bridges sharing a `groupId` form one multi-terminal group; legacy ungrouped
 * bridges each become a 2-terminal group with a synthetic id.
 */
export function deriveTerminalShortingGroups(
  dev: Device,
  units: TerminalUnitView[],
): TerminalShortingGroup[] {
  const bridges = dev.bridges ?? []
  if (bridges.length === 0) return []

  const internalPorts = new Set<string>()
  const portUnit = new Map<string, string>()
  const unitOrder = new Map<string, number>()
  units.forEach((u, idx) => {
    unitOrder.set(u.number, idx)
    for (const pid of u.internalPortIds) {
      internalPorts.add(pid)
      portUnit.set(pid, u.number)
    }
    for (const pid of u.externalPortIds) portUnit.set(pid, u.number)
  })

  const buckets = new Map<string, TerminalBridge[]>()
  for (const b of bridges) {
    const key = bridgeGroupKey(b)
    const list = buckets.get(key)
    if (list) list.push(b)
    else buckets.set(key, [b])
  }

  const groups: TerminalShortingGroup[] = []
  for (const [groupId, list] of buckets.entries()) {
    const portByUnit = new Map<string, string>()
    let side: TerminalShortingSide = 'internal'
    let sideDecided = false
    for (const b of list) {
      for (const pid of [b.fromPortId, b.toPortId]) {
        const unitNumber = portUnit.get(pid)
        if (unitNumber === undefined) continue
        if (!portByUnit.has(unitNumber)) portByUnit.set(unitNumber, pid)
        if (!sideDecided) {
          side = internalPorts.has(pid) ? 'internal' : 'external'
          sideDecided = true
        }
      }
    }
    const orderedUnits = Array.from(portByUnit.keys()).sort(
      (a, b) => (unitOrder.get(a) ?? 0) - (unitOrder.get(b) ?? 0),
    )
    if (orderedUnits.length === 0) continue
    const first = list[0]
    const kind: TerminalBridgeKind = first.kind === 'shorting_bar' ? 'shorting_bar' : 'jumper'
    groups.push({
      groupId,
      units: orderedUnits,
      portIds: orderedUnits.map((u) => portByUnit.get(u)!),
      side,
      kind,
      ...(first.label !== undefined ? { label: first.label } : {}),
      bridges: list,
    })
  }

  groups.sort(
    (a, b) => (unitOrder.get(a.units[0] ?? '') ?? 0) - (unitOrder.get(b.units[0] ?? '') ?? 0),
  )
  return groups
}

/** Return the derived shorting groups of a strip (empty when not found). */
export function getTerminalShortingGroups(
  doc: ElecanvsDocument,
  stripIdOrTag: string,
): TerminalShortingGroup[] {
  return inspectTerminalStrip(doc, stripIdOrTag)?.shortingGroups ?? []
}

export interface ParsedTerminalShortingText {
  groups: TerminalShortingGroupInput[]
  errors: string[]
}

/**
 * Parse a human-friendly shorting specification into groups.
 *
 * Group separators: `;` `；` `/` `|` or newline. Units inside a group are separated by
 * whitespace, `,` `，` `、` `+`. Numeric or prefixed ranges such as `3-5` / `XT3-XT5`
 * expand inclusively.
 *
 * Examples: `"3 4 5; 20 21 22"` → two groups; `"3-5, 20-22"` → two groups.
 */
export function parseTerminalShortingText(text: string): ParsedTerminalShortingText {
  const groups: TerminalShortingGroupInput[] = []
  const errors: string[] = []
  const normalized = String(text ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/\s*[-~]\s*/g, '-')
    .replace(/[~～]/g, '-')
  const chunks = normalized
    .split(/[;；/|\n]+/)
    .map((c) => c.trim())
    .filter(Boolean)

  chunks.forEach((chunk, gi) => {
    const tokens = chunk.split(/[\s,，、+]+/).filter(Boolean)
    const units: string[] = []
    let bad = false
    for (const token of tokens) {
      const range = token.match(/^([^\d\s-]*)(\d+)-([^\d\s-]*)(\d+)$/)
      if (range) {
        const [, p1, aRaw, p2, bRaw] = range
        if (p2 !== '' && p2 !== p1) {
          errors.push(`第 ${gi + 1} 组片段 "${token}" 的前缀不一致，无法展开范围`)
          bad = true
          continue
        }
        const a = Number(aRaw)
        const b = Number(bRaw)
        if (!Number.isFinite(a) || !Number.isFinite(b) || a > b) {
          errors.push(`第 ${gi + 1} 组片段 "${token}" 不是有效范围（起始号不能大于结束号）`)
          bad = true
          continue
        }
        if (b - a + 1 > 128) {
          errors.push(`第 ${gi + 1} 组片段 "${token}" 范围超过 128 个端子位`)
          bad = true
          continue
        }
        for (let n = a; n <= b; n++) units.push(`${p1}${n}`)
        continue
      }
      if (token.includes('-')) {
        const parts = token.split('-')
        if (
          parts.length >= 3 &&
          parts.every((p) => /^\d+$/.test(p) || /^[A-Za-z_][A-Za-z0-9_]*$/.test(p))
        ) {
          units.push(...parts)
          continue
        }
      }
      if (/^-?\d+$/.test(token) || /^[A-Za-z_][A-Za-z0-9_]*$/.test(token)) {
        units.push(token)
        continue
      }
      errors.push(`第 ${gi + 1} 组片段 "${token}" 无法识别为端子号或范围`)
      bad = true
    }
    if (!bad) {
      if (units.length === 0) return
      groups.push({ units })
    }
  })

  return { groups, errors }
}

const SIDE_LABEL: Record<TerminalShortingSide, string> = {
  internal: '柜内侧',
  external: '柜外侧',
}

/**
 * Declaratively set shortings of a terminal strip.
 *
 * Each group lists terminal unit numbers (e.g. `[3, 4, 5]`) that should be
 * equipotential on one side; the engine generates the n-1 consecutive pairwise
 * bridges sharing a deterministic `groupId`. The default `replace` mode removes only
 * plugin-managed internal shorting bars; `merge` mode never removes existing bridges.
 * Legacy/ungrouped, external, jumper and custom-group bridges are always preserved.
 * Passing `[]` in replace mode clears only managed internal shorting bars.
 * The document is returned untouched when any group is invalid.
 */
export function setTerminalShortings(
  doc: ElecanvsDocument,
  stripIdOrTag: string,
  groups: TerminalShortingGroupInput[],
  options: SetTerminalShortingsOptions = {},
): SetTerminalShortingsResult {
  const fail = (errors: TerminalShortingError[], message: string): SetTerminalShortingsResult => ({
    ok: false,
    document: doc,
    groups: [],
    removedBridgeCount: 0,
    addedBridgeCount: 0,
    errors,
    message,
  })

  const dev = doc.devices.find(
    (d) => isTerminalDevice(d) && (d.id === stripIdOrTag || d.tag === stripIdOrTag),
  )
  if (!dev) {
    return fail(
      [
        {
          code: 'BAD_INPUT',
          groupIndex: -1,
          message: `未找到端子排: ${stripIdOrTag}`,
          suggestion: '请先调用 terminal_list 查看可用端子排位号。',
        },
      ],
      `未找到端子排: ${stripIdOrTag}`,
    )
  }
  if (!Array.isArray(groups)) {
    return fail(
      [
        {
          code: 'BAD_INPUT',
          groupIndex: -1,
          message: '短接设定必须是数组，例如 [[3,4,5],[20,21,22]]',
          suggestion: '每组至少包含 2 个端子号；取消全部短接请传空数组 []。',
        },
      ],
      '短接设定必须是数组',
    )
  }

  const unitGroups = groupPortsByUnit(dev.ports)
  const availableUnits = unitGroups.map((g) => g.number)
  const errors: TerminalShortingError[] = []
  const seenBySide = new Map<string, number>()
  const bridges: TerminalBridge[] = []
  const normalized: TerminalShortingGroup[] = []

  groups.forEach((rawGroup, gi) => {
    if (!rawGroup || typeof rawGroup !== 'object' || !Array.isArray(rawGroup.units)) {
      errors.push({
        code: 'BAD_INPUT',
        groupIndex: gi,
        message: `第 ${gi + 1} 组短接格式无效，应为 { units: [3,4,5] }`,
        suggestion: '例如 { units: [3,4,5] } 或 { units: [20,21,22], side: "external" }。',
      })
      return
    }
    const units = rawGroup.units.map((u) => String(u).trim()).filter(Boolean)
    const side: TerminalShortingSide = rawGroup.side === undefined ? 'internal' : rawGroup.side
    const kind: TerminalBridgeKind = rawGroup.kind === undefined ? 'shorting_bar' : rawGroup.kind
    if (side !== 'internal' && side !== 'external') {
      errors.push({
        code: 'BAD_SIDE',
        groupIndex: gi,
        message: `第 ${gi + 1} 组短接的 side 无效: ${String(rawGroup.side)}（应为 internal 或 external）`,
        suggestion: '柜内侧用 internal，柜外侧用 external。',
      })
      return
    }
    if (kind !== 'jumper' && kind !== 'shorting_bar') {
      errors.push({
        code: 'BAD_KIND',
        groupIndex: gi,
        message: `第 ${gi + 1} 组短接的 kind 无效: ${String(rawGroup.kind)}（应为 jumper 或 shorting_bar）`,
        suggestion: '普通短接片用 shorting_bar，跳线用 jumper。',
      })
      return
    }
    if (units.length < 2) {
      errors.push({
        code: 'GROUP_TOO_SMALL',
        groupIndex: gi,
        units,
        message: `第 ${gi + 1} 组短接至少需要 2 个端子位（当前 ${units.length} 个）`,
        suggestion: '例如 [3,4,5] 表示 3、4、5 三个端子短接。',
      })
      return
    }
    const duplicate = units.find((u, i) => units.indexOf(u) !== i)
    if (duplicate) {
      errors.push({
        code: 'DUPLICATE_UNIT',
        groupIndex: gi,
        unit: duplicate,
        units,
        message: `第 ${gi + 1} 组短接中端子号 ${duplicate} 重复`,
        suggestion: '每个端子位在一组短接中只能出现一次。',
      })
      return
    }
    const unknown = units.filter((u) => !availableUnits.includes(u))
    if (unknown.length > 0) {
      errors.push({
        code: 'UNKNOWN_UNIT',
        groupIndex: gi,
        unit: unknown[0],
        units: unknown,
        availableUnits,
        message: `第 ${gi + 1} 组短接引用了不存在的端子位: ${unknown.join(', ')}（当前端子排 ${dev.tag} 可用: ${availableUnits.join(', ')}）`,
        suggestion: `可用端子位: ${availableUnits.join(', ')}`,
      })
      return
    }
    let conflict = false
    for (const u of units) {
      const key = `${side}:${u}`
      const prev = seenBySide.get(key)
      if (prev !== undefined) {
        errors.push({
          code: 'UNIT_CONFLICT',
          groupIndex: gi,
          unit: u,
          units,
          message: `端子位 ${u}（${SIDE_LABEL[side]}）同时出现在第 ${prev + 1} 组与第 ${gi + 1} 组短接中`,
          suggestion:
            '同一端子位同一侧只能属于一组短接；请合并这些组，或把其中一组放到另一侧（side: "external"）。',
        })
        conflict = true
      }
    }
    if (conflict) return

    const portIds: string[] = []
    for (const u of units) {
      const ug = unitGroups.find((g) => g.number === u)
      const port = side === 'internal' ? ug?.internals[0] : ug?.externals[0]
      if (!port) {
        errors.push({
          code: 'UNKNOWN_UNIT',
          groupIndex: gi,
          unit: u,
          units,
          availableUnits,
          message: `端子位 ${u} 在${SIDE_LABEL[side]}没有可用孔位`,
          suggestion: `请调整 ${SIDE_LABEL[side]}孔数，或改用另一侧。`,
        })
        return
      }
      portIds.push(port.id)
    }
    for (const u of units) seenBySide.set(`${side}:${u}`, gi)

    const groupId = `sg:${side}:${units.join('-')}`
    const label =
      typeof rawGroup.label === 'string' && rawGroup.label.trim()
        ? rawGroup.label.trim()
        : undefined
    const groupBridges: TerminalBridge[] = []
    for (let i = 0; i < portIds.length - 1; i++) {
      groupBridges.push({
        fromPortId: portIds[i],
        toPortId: portIds[i + 1],
        kind,
        ...(label !== undefined ? { label } : {}),
        groupId,
      })
    }
    bridges.push(...groupBridges)
    normalized.push({
      groupId,
      units: [...units],
      portIds: [...portIds],
      side,
      kind,
      ...(label !== undefined ? { label } : {}),
      bridges: groupBridges,
    })
  })

  if (errors.length > 0) {
    return fail(errors, `短接设定无效：${errors.map((e) => e.message).join('；')}`)
  }

  const next = structuredClone(doc)
  const nextDev = next.devices.find((d) => d.id === dev.id)!
  const before = nextDev.bridges ?? []
  const merge = options.mode === 'merge'
  const preserved = merge
    ? before
    : before.filter((bridge) => !isManagedInternalShortingBar(bridge))
  const removedBridgeCount = before.length - preserved.length
  const nextBridges = [...preserved]
  let addedBridgeCount = 0
  for (const bridge of bridges) {
    if (
      nextBridges.some(
        (existing) => existing.groupId === bridge.groupId && isSameBridgePair(existing, bridge),
      )
    ) {
      continue
    }
    nextBridges.push(bridge)
    addedBridgeCount += 1
  }
  nextDev.bridges = nextBridges
  return {
    ok: true,
    document: next,
    groups: normalized,
    removedBridgeCount,
    addedBridgeCount,
    preservedBridgeCount: preserved.length,
    deletionScope: merge ? 'none' : TERMINAL_SHORTING_DELETION_SCOPE,
    errors: [],
    message: merge
      ? `已追加端子排 ${dev.tag} 短接设定：${normalized.length} 组短接（${normalized
          .map((g) => `${g.units.join('-')}${g.side === 'external' ? '·柜外侧' : ''}`)
          .join(
            '，',
          )}），新增 ${addedBridgeCount} 个短接桥；未删除任何既有桥（保留 ${preserved.length} 个）`
      : normalized.length === 0
        ? `已清空端子排 ${dev.tag} 的插件管理内部短接片（移除 ${removedBridgeCount} 个桥；保留 ${preserved.length} 个其他桥）`
        : `已更新端子排 ${dev.tag} 短接设定：${normalized.length} 组短接（${normalized
            .map((g) => `${g.units.join('-')}${g.side === 'external' ? '·柜外侧' : ''}`)
            .join(
              '，',
            )}），共 ${addedBridgeCount} 个短接桥；仅替换插件管理的内部短接片，保留 ${preserved.length} 个其他桥`,
  }
}

export interface RemoveTerminalShortingResult {
  ok: boolean
  document: ElecanvsDocument
  removedBridgeCount: number
  message: string
  code?: 'STRIP_NOT_FOUND' | 'SHORTING_NOT_FOUND'
  suggestion?: string
}

/**
 * Cancel one shorting group, addressed by `groupId` (from inspect) or by the
 * terminal `units` it spans. Other groups are preserved.
 */
export function removeTerminalShorting(
  doc: ElecanvsDocument,
  stripIdOrTag: string,
  ref: { groupId?: string; units?: Array<string | number>; side?: TerminalShortingSide },
): RemoveTerminalShortingResult {
  const view = inspectTerminalStrip(doc, stripIdOrTag)
  if (!view) {
    return {
      ok: false,
      document: doc,
      removedBridgeCount: 0,
      message: `未找到端子排: ${stripIdOrTag}`,
      code: 'STRIP_NOT_FOUND',
      suggestion: '请先调用 terminal_list 查看可用端子排位号。',
    }
  }
  let target: TerminalShortingGroup | undefined
  if (ref.groupId) {
    target = view.shortingGroups.find((g) => g.groupId === ref.groupId)
  } else if (Array.isArray(ref.units) && ref.units.length > 0) {
    const wanted = ref.units
      .map((u) => String(u).trim())
      .filter(Boolean)
      .sort()
    target = view.shortingGroups.find((g) => {
      if (ref.side && g.side !== ref.side) return false
      const have = [...g.units].sort()
      return have.length === wanted.length && have.every((u, i) => u === wanted[i])
    })
  }
  if (!target) {
    const existing = view.shortingGroups
      .map((g) => `${g.units.join('-')}${g.side === 'external' ? '·柜外侧' : ''} [${g.groupId}]`)
      .join('；')
    return {
      ok: false,
      document: doc,
      removedBridgeCount: 0,
      message: ref.groupId
        ? `端子排 ${view.tag} 不存在短接组 ${ref.groupId}`
        : `端子排 ${view.tag} 不存在短接组 ${(ref.units ?? []).map(String).join('-')}`,
      code: 'SHORTING_NOT_FOUND',
      suggestion: existing
        ? `现有短接组: ${existing}`
        : '该端子排当前没有任何短接；可用 terminal_inspect 查看 shortingGroups。',
    }
  }
  const next = structuredClone(doc)
  const nextDev = next.devices.find((d) => d.id === view.deviceId)!
  const before = nextDev.bridges ?? []
  nextDev.bridges = before.filter((b) => bridgeGroupKey(b) !== target.groupId)
  const removed = before.length - nextDev.bridges.length
  return {
    ok: true,
    document: next,
    removedBridgeCount: removed,
    message: `已取消端子排 ${view.tag} 的短接组 ${target.units.join('-')}（移除 ${removed} 个短接桥）`,
  }
}

/** Deletion scope shared by `setTerminalShortings` and `clearTerminalShortings`. */
export const TERMINAL_SHORTING_DELETION_SCOPE = 'managed_internal_shorting_bars' as const

const MANAGED_INTERNAL_SHORTING_GROUP_PREFIX = 'sg:internal:'

function isManagedInternalShortingBar(bridge: TerminalBridge): boolean {
  return (
    bridge.kind === 'shorting_bar' &&
    bridge.groupId?.startsWith(MANAGED_INTERNAL_SHORTING_GROUP_PREFIX) === true
  )
}

function isSameBridgePair(a: TerminalBridge, b: TerminalBridge): boolean {
  return (
    (a.fromPortId === b.fromPortId && a.toPortId === b.toPortId) ||
    (a.fromPortId === b.toPortId && a.toPortId === b.fromPortId)
  )
}

/**
 * Cancel only plugin-managed internal shorting bars (`sg:internal:*`).
 * Legacy/ungrouped bridges, external groups, jumpers and custom group ids are preserved.
 * Throws when the strip is unknown.
 */
export function clearTerminalShortings(
  doc: ElecanvsDocument,
  stripIdOrTag: string,
): ElecanvsDocument {
  const next = structuredClone(doc)
  const dev = next.devices.find(
    (d) => isTerminalDevice(d) && (d.id === stripIdOrTag || d.tag === stripIdOrTag),
  )
  if (!dev) throw new Error(`未找到端子排: ${stripIdOrTag}`)
  dev.bridges = (dev.bridges ?? []).filter((bridge) => !isManagedInternalShortingBar(bridge))
  return next
}

export function autoRenumberTerminals(
  doc: ElecanvsDocument,
  stripIdOrTag: string,
): ElecanvsDocument {
  const next = structuredClone(doc)
  const dev = next.devices.find(
    (d) => isTerminalDevice(d) && (d.id === stripIdOrTag || d.tag === stripIdOrTag),
  )
  if (!dev) throw new Error(`未找到端子排: ${stripIdOrTag}`)

  const spec = getTerminalStripSpec(dev)
  const groups = groupPortsByUnit(dev.ports)
  groups.forEach((group, index) => {
    const assigned = `${spec.numbering.prefix}${spec.numbering.start + index * spec.numbering.step}`
    for (const port of [...group.internals, ...group.externals]) {
      port.pinNumber = assigned
      // Keep custom labels (e.g. "备用" / "PE") and all port ids stable.
      // Only auto-generated labels such as 1L / 1R2 follow the new logical number.
      if (port.label.startsWith(group.number)) {
        const suffix = port.label.slice(group.number.length)
        if (/^[LR]\d*$/.test(suffix)) port.label = `${assigned}${suffix}`
      }
    }
  })
  dev.meta = {
    ...(dev.meta ?? {}),
    term_unitCount: groups.length,
    term_numStart: spec.numbering.start,
    term_numPrefix: spec.numbering.prefix,
    term_numStep: spec.numbering.step,
  }
  return next
}
