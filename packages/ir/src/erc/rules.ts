import type { DiagramDomain, ElecanvsDocument, ErcIssue, ErcSeverity, Wire } from '../types.js'
import type { NetlistDocument } from '../netlist.js'
import { findDiagramEntity, resolveWireEndpoint } from '../entities.js'
import { checkCanBusTopology, checkSheetHierarchy } from './topology.js'

export interface ErcContext {
  doc: ElecanvsDocument
  netlist: NetlistDocument
  connMap: Map<string, Wire[]>
}

export interface ErcRule {
  id: string
  severity: ErcSeverity
  domains: ReadonlyArray<DiagramDomain | '*'>
  description?: string
  check(ctx: ErcContext): ErcIssue[]
}

export interface ErcProfile {
  id: string
  description?: string
  enabledRules?: string[]
  disabledRules?: string[]
  severityOverrides?: Record<string, ErcSeverity>
}

function canReachSymbol(
  doc: ElecanvsDocument,
  connMap: Map<string, Wire[]>,
  startDeviceId: string,
  startPortId: string,
  targetSymbolId: string,
  maxDepth: number,
): boolean {
  const deviceMap = new Map(doc.devices.map((d) => [d.id, d]))
  const visitedPorts = new Set<string>([`${startDeviceId}:${startPortId}`])
  const queue: Array<{ deviceId: string; portId: string; depth: number }> = [
    { deviceId: startDeviceId, portId: startPortId, depth: 0 },
  ]

  while (queue.length > 0) {
    const curr = queue.shift()!
    if (curr.depth > maxDepth) continue
    const dev = deviceMap.get(curr.deviceId)
    if (dev?.symbolId === targetSymbolId) return true
    const wires = connMap.get(`${curr.deviceId}:${curr.portId}`) ?? []
    for (const w of wires) {
      const next =
        w.source.deviceId === curr.deviceId && w.source.portId === curr.portId ? w.target : w.source
      const key = `${next.deviceId}:${next.portId}`
      if (!visitedPorts.has(key)) {
        visitedPorts.add(key)
        queue.push({ deviceId: next.deviceId, portId: next.portId, depth: curr.depth + 1 })
        // Pass through terminal blocks automatically
        const nextDev = deviceMap.get(next.deviceId)
        if (
          nextDev &&
          (nextDev.symbolId === 'terminal_block' || nextDev.symbolId === 'terminal_strip')
        ) {
          for (const p of nextDev.ports) {
            const tpKey = `${nextDev.id}:${p.id}`
            if (!visitedPorts.has(tpKey)) {
              visitedPorts.add(tpKey)
              queue.push({ deviceId: nextDev.id, portId: p.id, depth: curr.depth + 1 })
            }
          }
        }
      }
    }
  }
  return false
}

export const BUILTIN_ERC_RULES: readonly ErcRule[] = [
  {
    id: 'invalid-endpoint',
    severity: 'error',
    domains: ['*'],
    description: '检查导线是否指向不存在的设备、母线或引脚',
    check(ctx) {
      const issues: ErcIssue[] = []
      for (const w of ctx.doc.wires) {
        const src = resolveWireEndpoint(ctx.doc, w.source)
        const dst = resolveWireEndpoint(ctx.doc, w.target)
        if (!src || !src.port || !dst || !dst.port) {
          issues.push({
            id: `invalid-endpoint_${issues.length + 1}`,
            code: 'ERR_INVALID_ENDPOINT',
            severity: 'error',
            message: `导线 ${w.label || w.id} 指向不存在的设备或引脚（${w.source.deviceId}.${w.source.portId} → ${w.target.deviceId}.${w.target.portId}）`,
            suggestion: '修正或删除该悬空导线。',
            deviceIds: [w.source.deviceId, w.target.deviceId].filter((id) =>
              Boolean(findDiagramEntity(ctx.doc, id)),
            ),
            wireIds: [w.id],
          })
        }
      }
      return issues
    },
  },
  {
    id: 'dc-short',
    severity: 'error',
    domains: ['*'],
    description: '检测电源正负极直连短路风险',
    check(ctx) {
      const issues: ErcIssue[] = []
      for (const w of ctx.doc.wires) {
        const src = resolveWireEndpoint(ctx.doc, w.source)
        const dst = resolveWireEndpoint(ctx.doc, w.target)
        if (!src || !dst) continue
        const isDirectDcShort =
          (src.port.electricalType === 'power_pos' && dst.port.electricalType === 'power_neg') ||
          (src.port.electricalType === 'power_neg' && dst.port.electricalType === 'power_pos')
        if (isDirectDcShort) {
          issues.push({
            id: `dc-short_${issues.length + 1}`,
            code: 'ERR_DC_SHORT',
            severity: 'error',
            message: `检测到电源正负极直连短路风险：${src.tag}.${src.port.id} —[${w.label || w.id}]— ${dst.tag}.${dst.port.id}`,
            suggestion: '在正负极之间必须串联负载、继电器线圈或保护器件，请立即核查接线。',
            deviceIds: [src.id, dst.id],
            wireIds: [w.id],
          })
        }
      }
      return issues
    },
  },
  {
    id: 'missing-gauge',
    severity: 'warning',
    domains: ['*'],
    description: '检查导线是否缺少线径/截面积规格',
    check(ctx) {
      const issues: ErcIssue[] = []
      for (const w of ctx.doc.wires) {
        const src = resolveWireEndpoint(ctx.doc, w.source)
        const dst = resolveWireEndpoint(ctx.doc, w.target)
        if (!src || !dst) continue
        if (!w.gauge) {
          issues.push({
            id: `missing-gauge_${issues.length + 1}`,
            code: 'WARN_MISSING_GAUGE',
            severity: 'warning',
            message: `导线 ${w.label || w.id}（${src.tag}.${src.port.id} → ${dst.tag}.${dst.port.id}）缺少线径/截面积规格`,
            suggestion: '补充线径（如 1.5mm²、2.5mm² 或 20AWG）以便生成完整接线表和载流校核。',
            deviceIds: [src.id, dst.id],
            wireIds: [w.id],
          })
        }
      }
      return issues
    },
  },
  {
    id: 'unassigned-net',
    severity: 'info',
    domains: ['*'],
    description: '提示未绑定逻辑网络（netId）的导线',
    check(ctx) {
      const issues: ErcIssue[] = []
      for (const w of ctx.doc.wires) {
        const src = resolveWireEndpoint(ctx.doc, w.source)
        const dst = resolveWireEndpoint(ctx.doc, w.target)
        if (!src || !dst) continue
        if (!w.netId) {
          issues.push({
            id: `unassigned-net_${issues.length + 1}`,
            code: 'INFO_UNASSIGNED_NET',
            severity: 'info',
            message: `导线 ${w.label || w.id} 未绑定逻辑网络（netId）`,
            suggestion: '绑定 netId 可提升 AI 追踪与跨页校核准确度。',
            deviceIds: [src.id, dst.id],
            wireIds: [w.id],
          })
        }
      }
      return issues
    },
  },
  {
    id: 'duplicate-wire-label',
    severity: 'warning',
    domains: ['*'],
    description: '检查跨不同网络重复使用的线号',
    check(ctx) {
      const issues: ErcIssue[] = []
      const labelToNets = new Map<string, { nets: Set<string>; wireIds: string[] }>()
      for (const w of ctx.doc.wires) {
        const label = w.label.trim()
        if (!label) continue
        const entry = labelToNets.get(label) ?? { nets: new Set<string>(), wireIds: [] }
        entry.nets.add(w.netId ?? `__none__:${w.id}`)
        entry.wireIds.push(w.id)
        labelToNets.set(label, entry)
      }
      for (const [label, info] of labelToNets.entries()) {
        if (info.wireIds.length > 1 && info.nets.size > 1) {
          issues.push({
            id: `duplicate-wire-label_${issues.length + 1}`,
            code: 'WARN_DUPLICATE_WIRE_LABEL',
            severity: 'warning',
            message: `线号「${label}」出现在多个不同网络中（涉及 ${info.wireIds.length} 根导线）`,
            suggestion: '同一控制/信号图内不同等电位回路应使用唯一线号，避免现场接线混淆。',
            deviceIds: [],
            wireIds: info.wireIds,
          })
        }
      }
      return issues
    },
  },
  {
    id: 'ct-open-circuit',
    severity: 'warning',
    domains: ['*'],
    description: '检查 10kV CT 二次侧开路风险',
    check(ctx) {
      const issues: ErcIssue[] = []
      for (const dev of ctx.doc.devices) {
        for (const port of dev.ports) {
          const wires = ctx.connMap.get(`${dev.id}:${port.id}`) ?? []
          if (
            wires.length === 0 &&
            (port.electricalType === 'ct_s1' || port.electricalType === 'ct_s2')
          ) {
            issues.push({
              id: `ct-open-circuit_${issues.length + 1}`,
              code: 'WARN_CT_OPEN_CIRCUIT',
              severity: 'warning',
              message: `10kV CT 二次侧 ${dev.tag}.${port.id}（${port.label}）存在开路风险！`,
              suggestion: 'CT 运行中二次侧严禁开路，请接入保护/测量回路或通过试验端子短接。',
              deviceIds: [dev.id],
              wireIds: [],
            })
          }
        }
      }
      return issues
    },
  },
  {
    id: 'dangling-pin',
    severity: 'warning',
    domains: ['*'],
    description: '检查设备及母线上非可选的悬空引脚',
    check(ctx) {
      const issues: ErcIssue[] = []
      for (const dev of ctx.doc.devices) {
        for (const port of dev.ports) {
          const wires = ctx.connMap.get(`${dev.id}:${port.id}`) ?? []
          if (
            wires.length === 0 &&
            port.electricalType !== 'ct_s1' &&
            port.electricalType !== 'ct_s2' &&
            !port.optional
          ) {
            issues.push({
              id: `dangling-pin_${issues.length + 1}`,
              code: 'WARN_DANGLING_PIN',
              severity: 'warning',
              message: `引脚悬空：${dev.tag}.${port.id}（${port.label}）未连接任何导线`,
              suggestion: '请连接该引脚，或在属性中将其标记为备用/可选（optional）。',
              deviceIds: [dev.id],
              wireIds: [],
            })
          }
        }
      }
      for (const bus of ctx.doc.powerBuses ?? []) {
        for (const port of bus.ports ?? []) {
          const wires = ctx.connMap.get(`${bus.id}:${port.id}`) ?? []
          if (wires.length === 0 && !port.optional) {
            issues.push({
              id: `dangling-pin_${issues.length + 1}`,
              code: 'WARN_DANGLING_PIN',
              severity: 'warning',
              message: `母线引脚悬空：${bus.tag}.${port.id}（${port.label}）未连接任何导线`,
              suggestion: '请连接该母线引脚，或在属性中将其标记为备用/可选（optional）。',
              deviceIds: [bus.id],
              wireIds: [],
            })
          }
        }
      }
      return issues
    },
  },
  {
    id: 'ct-ungrounded',
    severity: 'warning',
    domains: ['*'],
    description: '检查 CT 二次侧 S2 是否具备一点接地路径',
    check(ctx) {
      const issues: ErcIssue[] = []
      for (const dev of ctx.doc.devices) {
        const ctS2 = dev.ports.find((p) => p.electricalType === 'ct_s2')
        if (ctS2 && !canReachSymbol(ctx.doc, ctx.connMap, dev.id, ctS2.id, 'ground_symbol', 4)) {
          issues.push({
            id: `ct-ungrounded_${issues.length + 1}`,
            code: 'WARN_CT_UNGROUNDED',
            severity: 'warning',
            message: `CT 二次侧 ${dev.tag}.${ctS2.id} 未检测到可靠一点接地路径`,
            suggestion: '按 GB/T 50062 / 二次规范，CT 二次回路应在保护屏/开关柜处一点接地。',
            deviceIds: [dev.id],
            wireIds: [],
          })
        }
      }
      return issues
    },
  },
  {
    id: 'can-termination',
    severity: 'warning',
    domains: ['*'],
    description: '基于 Netlist 检查 CAN 总线终端电阻拓扑（0 / 1 / 2 / >2）',
    check: checkCanBusTopology,
  },
  {
    id: 'sheet-hierarchy',
    severity: 'error',
    domains: ['*'],
    description: '检查多层级图纸循环、失效子图链接与跨层接口端口绑定',
    check: checkSheetHierarchy,
  },
  {
    id: 'cross-sheet-reference',
    severity: 'warning',
    domains: ['*'],
    description: '检查多页图纸跨图引用完整性',
    check(ctx) {
      const issues: ErcIssue[] = []
      const sheetIds = new Set((ctx.doc.sheets ?? []).map((s) => s.id))
      for (const ref of ctx.doc.references ?? []) {
        if (!ref.signal.trim()) {
          issues.push({
            id: `cross-sheet-reference_${issues.length + 1}`,
            code: 'ERR_INVALID_ENDPOINT',
            severity: 'error',
            message: `跨图引用 ${ref.id} 缺少信号/电位标识`,
            suggestion: '补充线号、电位或设备信号名称，避免跨页连接含义不清。',
            deviceIds: [],
            wireIds: [],
          })
        }
        if (sheetIds.size > 0 && !sheetIds.has(ref.targetSheetId)) {
          issues.push({
            id: `cross-sheet-reference_${issues.length + 1}`,
            code: 'WARN_REFERENCE_TARGET_SHEET',
            severity: 'warning',
            message: `跨图引用 ${ref.id}（${ref.signal || '未命名'}）指向不存在的目标图纸「${ref.targetSheetId}」`,
            suggestion: '在文档 sheets 中补充目标图纸，或修正 targetSheetId。',
            deviceIds: [],
            wireIds: [],
          })
        }
      }
      return issues
    },
  },
]
