import { validateDocumentSchema } from './schema.js'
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

  if (issues.length > 0) {
    return { valid: false, issues }
  }
  return { valid: true, issues: [], document: input as unknown as ElecanvsDocument }
}
