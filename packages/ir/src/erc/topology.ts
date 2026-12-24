import type { ErcIssue } from '../types.js'
import type { ErcContext } from './rules.js'

/**
 * Netlist-based CAN bus termination topology check.
 * Counts distinct `can_terminator` devices attached to each active CAN net:
 * - 0 terminators -> WARN_CAN_NO_TERMINATION (warning)
 * - 1 terminator  -> INFO_CAN_SINGLE_TERMINATION (info, suggest terminating opposite end)
 * - 2 terminators -> OK
 * - >2 terminators -> WARN_CAN_EXCESS_TERMINATION (warning)
 */
export function checkCanBusTopology(ctx: ErcContext): ErcIssue[] {
  const issues: ErcIssue[] = []
  const deviceById = new Map(ctx.doc.devices.map((d) => [d.id, d]))
  let seq = 1

  for (const net of ctx.netlist.nets) {
    if (net.signalType !== 'can_bus' || net.wireIds.length === 0) continue

    const terminatorIds = new Set<string>()
    for (const port of net.ports) {
      if (port.entityKind !== 'device') continue
      const dev = deviceById.get(port.entityId)
      if (dev?.symbolId === 'can_terminator') {
        terminatorIds.add(dev.id)
      }
    }

    const count = terminatorIds.size
    if (count === 0) {
      issues.push({
        id: `can_${seq++}`,
        code: 'WARN_CAN_NO_TERMINATION',
        severity: 'warning',
        message: `检测到 CAN 总线网络「${net.name}」（${net.wireIds.length} 根导线），但未连接 120Ω 终端电阻`,
        suggestion:
          '高速 CAN 总线两端各需一个 120Ω 终端电阻（如 J_TERM1 / J_TERM2），否则易引起信号反射丢帧。',
        deviceIds: [],
        wireIds: [...net.wireIds],
      })
    } else if (count === 1) {
      issues.push({
        id: `can_${seq++}`,
        code: 'INFO_CAN_SINGLE_TERMINATION',
        severity: 'info',
        message: `CAN 总线网络「${net.name}」当前仅接入 1 个 120Ω 终端电阻，建议在总线另一端补齐第 2 个终端电阻`,
        suggestion: '标准高速 CAN 总线在物理拓扑两端各配置 1 个 120Ω 终端电阻（并联等效 60Ω）。',
        deviceIds: Array.from(terminatorIds),
        wireIds: [...net.wireIds],
      })
    } else if (count > 2) {
      issues.push({
        id: `can_${seq++}`,
        code: 'WARN_CAN_EXCESS_TERMINATION',
        severity: 'warning',
        message: `CAN 总线网络「${net.name}」接入了 ${count} 个终端电阻（超过推荐的 2 个），等效阻抗过低`,
        suggestion: '请仅保留总线最远两端的 2 个 120Ω 终端电阻，移除中间节点多余的终端电阻。',
        deviceIds: Array.from(terminatorIds),
        wireIds: [...net.wireIds],
      })
    }
  }

  return issues
}
