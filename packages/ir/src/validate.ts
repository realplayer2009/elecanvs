import { validateDocumentSchema } from './schema.js'
import { detectSheetCycles } from './hierarchy.js'
import { validateHarnessSemantics } from './harnessValidation.js'
import type { ElecanvsDocument } from './types.js'

export interface ValidationIssue {
  path: string
  message: string
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function validateDocument(input: unknown): {
  valid: boolean
  issues: ValidationIssue[]
  document?: ElecanvsDocument
} {
  if (!isRecord(input)) {
    return { valid: false, issues: [{ path: '$', message: '文档必须是 JSON 对象' }] }
  }

  const schemaResult = validateDocumentSchema(input)
  const issues: ValidationIssue[] = schemaResult.issues.map(({ path, message }) => ({
    path,
    message,
  }))
  const seenPaths = new Set(issues.map((issue) => `${issue.path}::${issue.message}`))

  const pushIssue = (path: string, message: string) => {
    const key = `${path}::${message}`
    if (!seenPaths.has(key)) {
      seenPaths.add(key)
      issues.push({ path, message })
    }
  }

  // Semantic checks (uniqueness, finite coordinates, and human-readable invariants)
  const cellIds = new Set<string>()
  const claimCellId = (id: unknown, path: string, label: string) => {
    if (typeof id !== 'string' || !id.trim()) {
      pushIssue(path, `${label} id 为空或重复: ${String(id)}`)
      return
    }
    if (cellIds.has(id)) {
      pushIssue(path, `${label} id 为空或重复: ${id}`)
    }
    cellIds.add(id)
  }

  if (Array.isArray(input.devices)) {
    input.devices.forEach((rawDevice, idx) => {
      if (!isRecord(rawDevice)) return
      const label =
        typeof rawDevice.tag === 'string' && rawDevice.tag
          ? rawDevice.tag
          : String(rawDevice.id ?? idx)
      claimCellId(rawDevice.id, `devices[${idx}].id`, '设备')
      if (!Array.isArray(rawDevice.ports)) {
        return
      }
      const portIds = new Set<string>()
      rawDevice.ports.forEach((rawPort, pIdx) => {
        if (!isRecord(rawPort)) return
        if (typeof rawPort.id !== 'string' || !rawPort.id.trim() || portIds.has(rawPort.id)) {
          pushIssue(
            `devices[${idx}].ports[${pIdx}].id`,
            `设备 ${label} 引脚 id 为空或重复: ${String(rawPort.id)}`,
          )
        }
        if (typeof rawPort.id === 'string' && rawPort.id) {
          portIds.add(rawPort.id)
        }
      })
    })
  }

  if (Array.isArray(input.wires)) {
    input.wires.forEach((rawWire, idx) => {
      if (!isRecord(rawWire)) return
      const wireLabel =
        typeof rawWire.label === 'string' && rawWire.label
          ? rawWire.label
          : String(rawWire.id ?? idx)
      claimCellId(rawWire.id, `wires[${idx}].id`, '导线')
      if (rawWire.manualRoute !== undefined && typeof rawWire.manualRoute !== 'boolean') {
        pushIssue(`wires[${idx}].manualRoute`, `导线 ${wireLabel} manualRoute 必须是布尔值`)
      }
      if (rawWire.autoRouted !== undefined && typeof rawWire.autoRouted !== 'boolean') {
        pushIssue(`wires[${idx}].autoRouted`, `导线 ${wireLabel} autoRouted 必须是布尔值`)
      }
      if (rawWire.vertices !== undefined && Array.isArray(rawWire.vertices)) {
        rawWire.vertices.forEach((pt, pIdx) => {
          if (!isRecord(pt) || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) {
            pushIssue(`wires[${idx}].vertices[${pIdx}]`, `导线 ${wireLabel} 折点坐标无效`)
          }
        })
      }
      if (rawWire.labelPosition !== undefined) {
        const lp = rawWire.labelPosition
        if (!isRecord(lp) || !Number.isFinite(lp.distance)) {
          pushIssue(
            `wires[${idx}].labelPosition`,
            `导线 ${wireLabel} labelPosition.distance 必须是有限数值`,
          )
        } else if (lp.offset !== undefined) {
          const validNum = typeof lp.offset === 'number' && Number.isFinite(lp.offset)
          const validPt =
            isRecord(lp.offset) && Number.isFinite(lp.offset.x) && Number.isFinite(lp.offset.y)
          if (!validNum && !validPt) {
            pushIssue(
              `wires[${idx}].labelPosition.offset`,
              `导线 ${wireLabel} labelPosition.offset 无效`,
            )
          }
        }
      }
    })
  }

  if (Array.isArray(input.groups)) {
    input.groups.forEach((rawGroup, idx) => {
      if (!isRecord(rawGroup)) return
      claimCellId(rawGroup.id, `groups[${idx}].id`, '分组框')
      if (typeof rawGroup.label !== 'string' || !rawGroup.label.trim()) {
        pushIssue(`groups[${idx}].label`, '分组框缺少名称')
      }
      if (
        ![rawGroup.x, rawGroup.y, rawGroup.width, rawGroup.height].every(
          (val) => typeof val === 'number' && Number.isFinite(val),
        ) ||
        (rawGroup.width as number) <= 0 ||
        (rawGroup.height as number) <= 0
      ) {
        pushIssue(`groups[${idx}]`, '分组框位置或尺寸无效')
      }
      if (rawGroup.memberIds !== undefined) {
        const members = rawGroup.memberIds
        if (
          !Array.isArray(members) ||
          members.length < 2 ||
          members.some((id) => typeof id !== 'string' || !id.trim()) ||
          new Set(members).size !== members.length
        ) {
          pushIssue(`groups[${idx}].memberIds`, '组合框成员必须是至少 2 个不重复的非空 id')
        }
      }
    })
  }

  if (Array.isArray(input.references)) {
    input.references.forEach((rawRef, idx) => {
      if (!isRecord(rawRef)) return
      claimCellId(rawRef.id, `references[${idx}].id`, '跨图引用')
      if (typeof rawRef.targetSheetId !== 'string' || !rawRef.targetSheetId.trim()) {
        pushIssue(`references[${idx}].targetSheetId`, '跨图引用缺少目标图纸')
      }
      if (typeof rawRef.signal !== 'string' || !rawRef.signal.trim()) {
        pushIssue(`references[${idx}].signal`, '跨图引用缺少信号/电位标识')
      }
      if (
        ![rawRef.x, rawRef.y, rawRef.width, rawRef.height].every(
          (val) => typeof val === 'number' && Number.isFinite(val),
        ) ||
        (rawRef.width as number) <= 0 ||
        (rawRef.height as number) <= 0
      ) {
        pushIssue(`references[${idx}]`, '跨图引用位置或尺寸无效')
      }
    })
  }

  if (Array.isArray(input.powerBuses)) {
    input.powerBuses.forEach((rawBus, idx) => {
      if (!isRecord(rawBus)) return
      const busLabel =
        typeof rawBus.tag === 'string' && rawBus.tag ? rawBus.tag : String(rawBus.id ?? idx)
      claimCellId(rawBus.id, `powerBuses[${idx}].id`, '电源母线')
      if (
        typeof rawBus.tag !== 'string' ||
        !rawBus.tag.trim() ||
        typeof rawBus.name !== 'string' ||
        !rawBus.name.trim()
      ) {
        pushIssue(`powerBuses[${idx}]`, '电源母线缺少位号或名称')
      }
      if (!Array.isArray(rawBus.conductors) || rawBus.conductors.length === 0) {
        pushIssue(`powerBuses[${idx}].conductors`, '电源母线至少需要一根导体标识')
      }
      if (
        ![rawBus.x, rawBus.y, rawBus.width, rawBus.height].every(
          (val) => typeof val === 'number' && Number.isFinite(val),
        ) ||
        (rawBus.width as number) <= 0 ||
        (rawBus.height as number) <= 0
      ) {
        pushIssue(`powerBuses[${idx}]`, '电源母线位置或尺寸无效')
      }
      if (Array.isArray(rawBus.ports)) {
        const portIds = new Set<string>()
        rawBus.ports.forEach((rawPort, pIdx) => {
          if (!isRecord(rawPort)) return
          if (typeof rawPort.id !== 'string' || !rawPort.id.trim() || portIds.has(rawPort.id)) {
            pushIssue(
              `powerBuses[${idx}].ports[${pIdx}].id`,
              `电源母线 ${busLabel} 引脚 id 为空或重复: ${String(rawPort.id)}`,
            )
          }
          if (typeof rawPort.id === 'string' && rawPort.id) {
            portIds.add(rawPort.id)
          }
        })
      }
    })
  }

  validateHarnessSemantics(input, pushIssue)

  if (issues.length > 0) {
    return { valid: false, issues }
  }
  return { valid: true, issues: [], document: input as unknown as ElecanvsDocument }
}

/**
 * Check cross-entity references that are not expressible in JSON Schema.
 * The input is treated as read-only; callers should run schema validation first
 * when shape validation is required.
 */
export function validateDocumentIntegrity(input: unknown): {
  valid: boolean
  issues: ValidationIssue[]
} {
  if (!isRecord(input)) {
    return { valid: false, issues: [{ path: '$', message: '文档必须是 JSON 对象' }] }
  }

  const issues: ValidationIssue[] = []
  const portsByEntityId = new Map<string, Set<string>>()
  const disabledPortsByEntityId = new Map<string, Set<string>>()
  const addEntityPorts = (entity: unknown) => {
    if (!isRecord(entity) || typeof entity.id !== 'string' || !Array.isArray(entity.ports)) return
    const portRecords = entity.ports.filter((port): port is Record<string, unknown> =>
      isRecord(port),
    )
    portsByEntityId.set(
      entity.id,
      new Set(
        portRecords.map((port) => port.id).filter((id): id is string => typeof id === 'string'),
      ),
    )
    const disabled = portRecords
      .filter((port) => port.disabled === true)
      .map((port) => port.id)
      .filter((id): id is string => typeof id === 'string')
    if (disabled.length > 0) disabledPortsByEntityId.set(entity.id, new Set(disabled))
  }

  if (Array.isArray(input.devices)) input.devices.forEach(addEntityPorts)
  if (Array.isArray(input.powerBuses)) input.powerBuses.forEach(addEntityPorts)

  const wireIds = new Set<string>()
  if (Array.isArray(input.wires)) {
    for (const wire of input.wires) {
      if (isRecord(wire) && typeof wire.id === 'string') wireIds.add(wire.id)
    }
  }
  const deviceIds = new Set<string>()
  if (Array.isArray(input.devices)) {
    for (const device of input.devices) {
      if (isRecord(device) && typeof device.id === 'string') deviceIds.add(device.id)
    }
  }
  const harnessIds = new Set<string>()
  if (Array.isArray(input.harnesses)) {
    for (const harness of input.harnesses) {
      if (isRecord(harness) && typeof harness.id === 'string') harnessIds.add(harness.id)
    }
  }
  const netIds = new Set<string>()
  if (Array.isArray(input.nets)) {
    for (const net of input.nets) {
      if (isRecord(net) && typeof net.id === 'string') netIds.add(net.id)
    }
  }

  const sheetEntries = (
    Array.isArray(input.sheets) && input.sheets.length > 0 ? input.sheets : [{ id: 'S1' }]
  )
    .map((sheet, index) => ({ sheet, index }))
    .filter((entry): entry is { sheet: Record<string, unknown>; index: number } =>
      isRecord(entry.sheet),
    )
  const sheetIds = new Set(
    sheetEntries.map(({ sheet }) => sheet.id).filter((id): id is string => typeof id === 'string'),
  )
  const sheetIndexById = new Map(
    sheetEntries.map(({ sheet, index }) => [String(sheet.id), index] as const),
  )

  for (const { sheet, index } of sheetEntries) {
    if (typeof sheet.parentSheetId === 'string' && !sheetIds.has(sheet.parentSheetId)) {
      issues.push({
        path: `sheets[${index}].parentSheetId`,
        message: `图纸引用了不存在的父图纸: ${sheet.parentSheetId}`,
      })
    }
  }

  const checkSheetOwnership = (
    item: unknown,
    path: string,
    label: string,
    key: 'sheetId' | 'childSheetId' = 'sheetId',
  ) => {
    if (!isRecord(item)) return
    const sheetId = item[key]
    if (typeof sheetId === 'string' && !sheetIds.has(sheetId)) {
      issues.push({
        path: `${path}.${key}`,
        message: `${label}引用了不存在的图纸: ${sheetId}`,
      })
    }
  }

  if (Array.isArray(input.devices)) {
    input.devices.forEach((device, index) => {
      checkSheetOwnership(device, `devices[${index}]`, '设备')
      checkSheetOwnership(device, `devices[${index}]`, '设备', 'childSheetId')
    })
  }
  if (Array.isArray(input.groups)) {
    input.groups.forEach((group, index) => checkSheetOwnership(group, `groups[${index}]`, '分组框'))
  }

  const memberOwner = new Map<string, string>()
  if (Array.isArray(input.groups)) {
    input.groups.forEach((group, index) => {
      if (!isRecord(group) || group.memberIds === undefined) return
      if (!Array.isArray(group.memberIds)) return
      const groupId = typeof group.id === 'string' ? group.id : `groups[${index}]`
      const seen = new Set<string>()
      group.memberIds.forEach((memberId, memberIndex) => {
        if (typeof memberId !== 'string') return
        const exists = deviceIds.has(memberId) || wireIds.has(memberId)
        if (!exists) {
          issues.push({
            path: `groups[${index}].memberIds[${memberIndex}]`,
            message: `组合「${groupId}」引用了不存在的成员: ${memberId}`,
          })
          return
        }
        if (seen.has(memberId)) {
          issues.push({
            path: `groups[${index}].memberIds[${memberIndex}]`,
            message: `组合「${groupId}」重复引用成员: ${memberId}`,
          })
          return
        }
        seen.add(memberId)
        const owner = memberOwner.get(memberId)
        if (owner && owner !== groupId) {
          issues.push({
            path: `groups[${index}].memberIds[${memberIndex}]`,
            message: `成员 ${memberId} 同时属于组合「${owner}」与「${groupId}」`,
          })
        } else {
          memberOwner.set(memberId, groupId)
        }
      })
    })
  }
  if (Array.isArray(input.powerBuses)) {
    input.powerBuses.forEach((bus, index) =>
      checkSheetOwnership(bus, `powerBuses[${index}]`, '电源母线'),
    )
  }

  const referenceEntries = Array.isArray(input.references)
    ? input.references
        .map((reference, index) => ({ reference, index }))
        .filter((entry): entry is { reference: Record<string, unknown>; index: number } =>
          isRecord(entry.reference),
        )
    : []
  const linkCounts = new Map<string, number>()
  for (const { reference, index } of referenceEntries) {
    checkSheetOwnership(reference, `references[${index}]`, '跨图引用')
    if (typeof reference.linkId === 'string') {
      linkCounts.set(reference.linkId, (linkCounts.get(reference.linkId) ?? 0) + 1)
    }
  }

  const parentBlocksByChildSheet = new Map<string, Array<{ portIds: Set<string> }>>()
  if (Array.isArray(input.devices)) {
    for (const device of input.devices) {
      if (!isRecord(device) || typeof device.childSheetId !== 'string') continue
      const blocks = parentBlocksByChildSheet.get(device.childSheetId) ?? []
      blocks.push({
        portIds: portsByEntityId.get(String(device.id)) ?? new Set<string>(),
      })
      parentBlocksByChildSheet.set(device.childSheetId, blocks)
    }
  }

  for (const { reference, index } of referenceEntries) {
    if (typeof reference.targetSheetId === 'string' && !sheetIds.has(reference.targetSheetId)) {
      issues.push({
        path: `references[${index}].targetSheetId`,
        message: `跨图引用引用了不存在的目标图纸: ${reference.targetSheetId}`,
      })
    }
    if (typeof reference.interfacePortId === 'string') {
      const blocks = parentBlocksByChildSheet.get(String(reference.targetSheetId)) ?? []
      if (!blocks.some((block) => block.portIds.has(reference.interfacePortId as string))) {
        issues.push({
          path: `references[${index}].interfacePortId`,
          message: `跨图引用引用了不存在的父块接口端口: ${reference.interfacePortId}`,
        })
      }
    }
    if (typeof reference.linkId === 'string' && (linkCounts.get(reference.linkId) ?? 0) < 2) {
      issues.push({
        path: `references[${index}].linkId`,
        message: `跨图引用的 linkId 未配对: ${reference.linkId}`,
      })
    }
  }

  if (
    Array.isArray(input.devices) &&
    input.devices.every((device) => isRecord(device)) &&
    sheetEntries.every(({ sheet }) => typeof sheet.id === 'string')
  ) {
    for (const cycle of detectSheetCycles(input as unknown as ElecanvsDocument)) {
      if (cycle.kind === 'sheet_parent_cycle') {
        const sheetId = cycle.cycleSheetIds[0]
        const index = sheetIndexById.get(sheetId)
        if (index !== undefined) {
          issues.push({ path: `sheets[${index}].parentSheetId`, message: cycle.message })
        }
      } else {
        const deviceId = cycle.deviceIds?.[0]
        const index = Array.isArray(input.devices)
          ? input.devices.findIndex((device) => isRecord(device) && device.id === deviceId)
          : -1
        if (index >= 0) {
          issues.push({ path: `devices[${index}].childSheetId`, message: cycle.message })
        }
      }
    }
  }

  if (Array.isArray(input.devices)) {
    input.devices.forEach((device, deviceIndex) => {
      if (!isRecord(device) || !Array.isArray(device.bridges)) return
      const portIds = portsByEntityId.get(String(device.id)) ?? new Set<string>()
      const disabledPortIds = disabledPortsByEntityId.get(String(device.id)) ?? new Set<string>()
      device.bridges.forEach((bridge, bridgeIndex) => {
        if (!isRecord(bridge)) return
        for (const key of ['fromPortId', 'toPortId'] as const) {
          const portId = bridge[key]
          if (typeof portId === 'string' && !portIds.has(portId)) {
            issues.push({
              path: `devices[${deviceIndex}].bridges[${bridgeIndex}].${key}`,
              message: `设备 ${String(device.id)} 的短接桥引用了不存在的端口: ${portId}`,
            })
          } else if (typeof portId === 'string' && disabledPortIds.has(portId)) {
            issues.push({
              path: `devices[${deviceIndex}].bridges[${bridgeIndex}].${key}`,
              message: `设备 ${String(device.id)} 的短接桥引用了已停用的端口: ${portId}`,
            })
          }
        }
      })
    })
  }

  if (Array.isArray(input.harnesses)) {
    input.harnesses.forEach((harness, harnessIndex) => {
      if (!isRecord(harness) || !Array.isArray(harness.wireIds)) return
      harness.wireIds.forEach((wireId, wireIndex) => {
        if (typeof wireId === 'string' && !wireIds.has(wireId)) {
          issues.push({
            path: `harnesses[${harnessIndex}].wireIds[${wireIndex}]`,
            message: `线束引用了不存在的导线: ${wireId}`,
          })
        }
      })
    })
  }

  if (Array.isArray(input.wires)) {
    input.wires.forEach((wire, index) => {
      if (!isRecord(wire)) return
      checkSheetOwnership(wire, `wires[${index}]`, '导线')
      for (const side of ['source', 'target'] as const) {
        const endpoint = wire[side]
        const endpointPath = `wires[${index}].${side}`
        if (!isRecord(endpoint)) continue
        if (typeof endpoint.deviceId === 'string') {
          const portIds = portsByEntityId.get(endpoint.deviceId)
          if (!portIds) {
            issues.push({
              path: `${endpointPath}.deviceId`,
              message: `导线引用了不存在的设备或母线: ${endpoint.deviceId}`,
            })
          } else if (typeof endpoint.portId === 'string' && !portIds.has(endpoint.portId)) {
            issues.push({
              path: `${endpointPath}.portId`,
              message: `导线引用了不存在的端口: ${endpoint.deviceId}.${endpoint.portId}`,
            })
          } else if (
            typeof endpoint.portId === 'string' &&
            disabledPortsByEntityId.get(endpoint.deviceId)?.has(endpoint.portId)
          ) {
            issues.push({
              path: `${endpointPath}.portId`,
              message: `导线引用了已停用的端口: ${endpoint.deviceId}.${endpoint.portId}`,
            })
          }
        }
      }
      if (typeof wire.harnessId === 'string' && !harnessIds.has(wire.harnessId)) {
        issues.push({
          path: `wires[${index}].harnessId`,
          message: `导线引用了不存在的线束: ${wire.harnessId}`,
        })
      }
      if (typeof wire.netId === 'string' && !netIds.has(wire.netId)) {
        issues.push({
          path: `wires[${index}].netId`,
          message: `导线引用了不存在的网络: ${wire.netId}`,
        })
      }
    })
  }

  return { valid: issues.length === 0, issues }
}
