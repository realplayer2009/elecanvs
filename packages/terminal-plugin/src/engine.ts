import { buildPortConnectionMap, resolveWireEndpoint } from '@elecanvs/ir'
import type {
  Device,
  DevicePort,
  ElecanvsDocument,
  TerminalBridge,
  TerminalKind,
} from '@elecanvs/ir'
import type {
  BlockedTerminalPort,
  ConfigureTerminalStripResult,
  SimpleTerminalKind,
  TerminalCheckIssue,
  TerminalOrientation,
  TerminalStripSpec,
  TerminalStripSummary,
  TerminalStripView,
  TerminalUnitView,
  TerminalWireEnd,
} from './types.js'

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

  return {
    unitCount,
    inCount,
    outCount,
    orientation,
    numbering: { start, prefix, step },
    kind,
  }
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
  })
}

function specToMeta(spec: TerminalStripSpec): Record<string, string | number> {
  return {
    term_unitCount: spec.unitCount,
    term_inCount: spec.inCount,
    term_outCount: spec.outCount,
    term_orientation: spec.orientation,
    term_numStart: spec.numbering.start,
    term_numPrefix: spec.numbering.prefix,
    term_numStep: spec.numbering.step,
    term_kind: spec.kind,
  }
}

function formatTerminalSpecText(spec: TerminalStripSpec): string {
  const base = spec.kind === 'test' ? 'UK-6N-TEST' : spec.kind === 'ground' ? 'USLKG-6N' : 'UK-6N'
  if (spec.inCount > 1 || spec.outCount > 1) {
    return `${base} ${spec.inCount}进${spec.outCount}出`
  }
  return base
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
    const rowH = Math.max(30, Math.max(s.inCount, s.outCount) * 18 + 10)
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
  const colW = Math.max(36, Math.max(s.inCount, s.outCount) * 20 + 12)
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
  const nextSpec = normalizeTerminalStripSpec({
    ...currentSpec,
    ...patch,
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
  nextDev.meta = { ...(nextDev.meta ?? {}), ...specToMeta(nextSpec) }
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

function isTerminalDevice(dev: Device): boolean {
  return dev.symbolId === 'terminal_block' || dev.symbolId === 'terminal_strip'
}

export function inspectTerminalStrip(
  doc: ElecanvsDocument,
  stripIdOrTag: string,
): TerminalStripView | null {
  const dev = doc.devices.find(
    (d) => isTerminalDevice(d) && (d.id === stripIdOrTag || d.tag === stripIdOrTag),
  )
  if (!dev) return null

  const connMap = buildPortConnectionMap(doc)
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
    units,
    bridges,
  }
}

export function listTerminalStrips(doc: ElecanvsDocument): TerminalStripSummary[] {
  return doc.devices
    .filter(isTerminalDevice)
    .map((d) => inspectTerminalStrip(doc, d.id))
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

  for (const dev of targetDevs) {
    const view = inspectTerminalStrip(doc, dev.id)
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

function layoutTerminalPorts(ports: DevicePort[]): { ports: DevicePort[]; height: number } {
  const internals = ports.filter((p) => inferSide(p) === 'internal')
  const externals = ports.filter((p) => inferSide(p) === 'external')
  const maxRows = Math.max(internals.length, externals.length, 1)
  const height = Math.max(88, 36 + maxRows * 26)

  const spread = (list: DevicePort[], side: 'left' | 'right') => {
    list.forEach((p, idx) => {
      p.side = side
      p.offset =
        list.length === 1 ? 0.5 : Number((0.18 + (idx / (list.length - 1)) * 0.64).toFixed(3))
    })
  }
  spread(internals, 'left')
  spread(externals, 'right')
  return { ports, height }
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
    numbering: opts.numbering ? { start: 1, prefix: '', step: 1, ...opts.numbering } : undefined,
    kind: isSimpleTerminalKind(rawKind) ? rawKind : 'feed_through',
  })

  const layout = computeTerminalStripLayout(normalizedSpec)
  const ports = isSimpleTerminalKind(rawKind)
    ? layout.ports
    : layout.ports.map((p) => ({ ...p, terminalKind: rawKind }))

  const device: Device = {
    id: `dev_term_${opts.tag.replace(/[^a-zA-Z0-9_]/g, '_')}_${Date.now()}`,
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
  kind: TerminalKind = 'feed_through',
): ElecanvsDocument {
  const next = structuredClone(doc)
  const dev = next.devices.find(
    (d) => isTerminalDevice(d) && (d.id === stripIdOrTag || d.tag === stripIdOrTag),
  )
  if (!dev) throw new Error(`未找到端子排: ${stripIdOrTag}`)

  const currentMax = dev.ports.reduce((max, p, idx) => {
    const n = Number(inferUnitNumber(p, idx + 1))
    return Number.isFinite(n) ? Math.max(max, n) : max
  }, 0)

  const addN = Math.max(1, Math.min(32, Math.floor(count)))
  for (let i = 1; i <= addN; i++) {
    const num = currentMax + i
    dev.ports.push(
      {
        id: `${num}L`,
        label: `${num}L`,
        side: 'left',
        offset: 0.5,
        electricalType: 'terminal',
        pinNumber: String(num),
        terminalKind: kind,
        terminalSide: 'internal',
        optional: true,
      },
      {
        id: `${num}R`,
        label: `${num}R`,
        side: 'right',
        offset: 0.5,
        electricalType: 'terminal',
        pinNumber: String(num),
        terminalKind: kind,
        terminalSide: 'external',
        optional: true,
      },
    )
  }

  const laidOut = layoutTerminalPorts(dev.ports)
  dev.ports = laidOut.ports
  dev.height = laidOut.height
  if (dev.meta && 'term_unitCount' in dev.meta) {
    dev.meta.term_unitCount = groupPortsByUnit(dev.ports).length
  }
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

export function autoRenumberTerminals(
  doc: ElecanvsDocument,
  stripIdOrTag: string,
): ElecanvsDocument {
  const next = structuredClone(doc)
  const dev = next.devices.find(
    (d) => isTerminalDevice(d) && (d.id === stripIdOrTag || d.tag === stripIdOrTag),
  )
  if (!dev) throw new Error(`未找到端子排: ${stripIdOrTag}`)

  const numMap = new Map<string, string>()
  let seq = 1
  for (let i = 0; i < dev.ports.length; i++) {
    const p = dev.ports[i]
    const oldNum = inferUnitNumber(p, i + 1)
    let assigned = numMap.get(oldNum)
    if (!assigned) {
      assigned = String(seq++)
      numMap.set(oldNum, assigned)
    }
    p.pinNumber = assigned
    if (p.label !== '备用') {
      const sideSuffix = inferSide(p) === 'internal' ? 'L' : 'R'
      p.label = `${assigned}${sideSuffix}`
    }
  }
  return next
}
