import type { ErcIssue } from '../types.js'
import { detectSheetCycles, resolveSubdiagramPortBindings } from '../hierarchy.js'
import { getDefaultSheetId, resolveItemSheetId } from '../sheets.js'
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

/**
 * Validate hierarchical multi-layer sheets and cross-level subdiagram interface bindings:
 * - ERR_SHEET_CYCLE (error): `parentSheetId` or `device.childSheetId` cycles
 * - ERR_BROKEN_CHILD_SHEET (error): `device.childSheetId` targets a missing sheet
 * - WARN_UNBOUND_SHEET_PORT (warning): interface device claims a missing/ambiguous parent port
 * - WARN_UNBOUND_SHEET_PORT (info): parent block port lacks an interface device when the child
 *   sheet already defines at least one interface device (empty subdiagram stubs stay quiet)
 */
export function checkSheetHierarchy(ctx: ErcContext): ErcIssue[] {
  const issues: ErcIssue[] = []
  let seq = 1

  for (const cycle of detectSheetCycles(ctx.doc)) {
    issues.push({
      id: `hier_${seq++}`,
      code: 'ERR_SHEET_CYCLE',
      severity: 'error',
      message: cycle.message,
      suggestion: '调整图纸 parentSheetId 或设备的 childSheetId，消除层级循环引用。',
      deviceIds: cycle.deviceIds ? [...cycle.deviceIds] : [],
      wireIds: [],
    })
  }

  const report = resolveSubdiagramPortBindings(ctx.doc)
  for (const link of report.brokenChildLinks) {
    issues.push({
      id: `hier_${seq++}`,
      code: 'ERR_BROKEN_CHILD_SHEET',
      severity: 'error',
      message: `复合设备 ${link.tag} 的 childSheetId 指向不存在的子图「${link.childSheetId}」`,
      suggestion: '创建对应子图页，或修正/清除该设备的 childSheetId。',
      deviceIds: [link.deviceId],
      wireIds: [],
    })
  }

  for (const orphan of report.orphanInterfaceDevices) {
    issues.push({
      id: `hier_${seq++}`,
      code: 'WARN_UNBOUND_SHEET_PORT',
      severity: 'warning',
      message: `接口设备 ${orphan.tag}（图纸 ${orphan.sheetId}）声明的父图端口「${orphan.interfacePortId}」未匹配到有效的父块端口`,
      suggestion:
        '请检查父块设备的 childSheetId、对应端口 id，以及本设备的 meta.interfacePortId / meta.parentDeviceId / meta.interfaceChildPortId。',
      deviceIds: [orphan.deviceId],
      wireIds: [],
    })
  }

  const defaultSheetId = getDefaultSheetId(ctx.doc)
  const childSheetsWithInterfaces = new Set<string>()
  for (const device of ctx.doc.devices) {
    const rawPortId = device.meta?.interfacePortId
    if (typeof rawPortId === 'string' && rawPortId.trim()) {
      childSheetsWithInterfaces.add(resolveItemSheetId(device.sheetId, defaultSheetId))
    }
  }

  for (const unbound of report.unboundParentPorts) {
    if (!childSheetsWithInterfaces.has(unbound.childSheetId)) continue
    issues.push({
      id: `hier_${seq++}`,
      code: 'WARN_UNBOUND_SHEET_PORT',
      severity: 'info',
      message: `父块设备 ${unbound.parentTag} 的端口「${unbound.portId}」在子图「${unbound.childSheetId}」中尚无对应接口设备`,
      suggestion: `在子图 ${unbound.childSheetId} 中添加带 meta.interfacePortId = "${unbound.portId}" 的接口设备以建立跨层连通。`,
      deviceIds: [unbound.parentDeviceId],
      wireIds: [],
    })
  }

  return issues
}
