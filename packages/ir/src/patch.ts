import type { DocumentDiff, ElecanvsDocument, PatchOperation } from './types.js'
import { collectCellIds } from './entities.js'

export interface PatchResult {
  document: ElecanvsDocument
  applied: number
  errors: string[]
  diff: DocumentDiff
}

export function applyPatch(doc: ElecanvsDocument, ops: PatchOperation[]): PatchResult {
  const next: ElecanvsDocument = structuredClone(doc)
  const errors: string[] = []
  let applied = 0

  for (let i = 0; i < ops.length; i++) {
    const op = ops[i]
    switch (op.op) {
      case 'add_device': {
        if (collectCellIds(next).has(op.device.id)) {
          errors.push(`ops[${i}] add_device: id 已存在 (${op.device.id})`)
        } else {
          next.devices.push(structuredClone(op.device))
          applied++
        }
        break
      }
      case 'update_device': {
        const idx = next.devices.findIndex((d) => d.id === op.id)
        if (idx === -1) {
          errors.push(`ops[${i}] update_device: 未找到设备 (${op.id})`)
        } else {
          next.devices[idx] = { ...next.devices[idx], ...structuredClone(op.changes), id: op.id }
          applied++
        }
        break
      }
      case 'remove_device': {
        const idx = next.devices.findIndex((d) => d.id === op.id)
        if (idx === -1) {
          errors.push(`ops[${i}] remove_device: 未找到设备 (${op.id})`)
        } else {
          next.devices.splice(idx, 1)
          next.wires = next.wires.filter((w) => w.source.deviceId !== op.id && w.target.deviceId !== op.id)
          applied++
        }
        break
      }
      case 'add_group': {
        if (collectCellIds(next).has(op.group.id)) {
          errors.push(`ops[${i}] add_group: id 已存在 (${op.group.id})`)
        } else {
          next.groups = [...(next.groups ?? []), structuredClone(op.group)]
          applied++
        }
        break
      }
      case 'update_group': {
        const idx = next.groups?.findIndex((g) => g.id === op.id) ?? -1
        if (idx === -1) errors.push(`ops[${i}] update_group: 未找到分组框 (${op.id})`)
        else {
          next.groups![idx] = { ...next.groups![idx], ...structuredClone(op.changes), id: op.id }
          applied++
        }
        break
      }
      case 'remove_group': {
        const idx = next.groups?.findIndex((g) => g.id === op.id) ?? -1
        if (idx === -1) errors.push(`ops[${i}] remove_group: 未找到分组框 (${op.id})`)
        else {
          next.groups!.splice(idx, 1)
          applied++
        }
        break
      }
      case 'add_reference': {
        if (collectCellIds(next).has(op.reference.id)) {
          errors.push(`ops[${i}] add_reference: id 已存在 (${op.reference.id})`)
        } else {
          next.references = [...(next.references ?? []), structuredClone(op.reference)]
          applied++
        }
        break
      }
      case 'update_reference': {
        const idx = next.references?.findIndex((r) => r.id === op.id) ?? -1
        if (idx === -1) errors.push(`ops[${i}] update_reference: 未找到跨图引用 (${op.id})`)
        else {
          next.references![idx] = { ...next.references![idx], ...structuredClone(op.changes), id: op.id }
          applied++
        }
        break
      }
      case 'remove_reference': {
        const idx = next.references?.findIndex((r) => r.id === op.id) ?? -1
        if (idx === -1) errors.push(`ops[${i}] remove_reference: 未找到跨图引用 (${op.id})`)
        else {
          next.references!.splice(idx, 1)
          applied++
        }
        break
      }
      case 'add_power_bus': {
        if (collectCellIds(next).has(op.powerBus.id)) {
          errors.push(`ops[${i}] add_power_bus: id 已存在 (${op.powerBus.id})`)
        } else {
          next.powerBuses = [...(next.powerBuses ?? []), structuredClone(op.powerBus)]
          applied++
        }
        break
      }
      case 'update_power_bus': {
        const idx = next.powerBuses?.findIndex((b) => b.id === op.id) ?? -1
        if (idx === -1) errors.push(`ops[${i}] update_power_bus: 未找到电源母线 (${op.id})`)
        else {
          next.powerBuses![idx] = { ...next.powerBuses![idx], ...structuredClone(op.changes), id: op.id }
          applied++
        }
        break
      }
      case 'remove_power_bus': {
        const idx = next.powerBuses?.findIndex((b) => b.id === op.id) ?? -1
        if (idx === -1) errors.push(`ops[${i}] remove_power_bus: 未找到电源母线 (${op.id})`)
        else {
          next.powerBuses!.splice(idx, 1)
          next.wires = next.wires.filter((w) => w.source.deviceId !== op.id && w.target.deviceId !== op.id)
          applied++
        }
        break
      }
      case 'add_wire': {
        if (collectCellIds(next).has(op.wire.id)) {
          errors.push(`ops[${i}] add_wire: id 已存在 (${op.wire.id})`)
        } else {
          next.wires.push(structuredClone(op.wire))
          applied++
        }
        break
      }
      case 'update_wire': {
        const idx = next.wires.findIndex((w) => w.id === op.id)
        if (idx === -1) {
          errors.push(`ops[${i}] update_wire: 未找到导线 (${op.id})`)
        } else {
          next.wires[idx] = { ...next.wires[idx], ...structuredClone(op.changes), id: op.id }
          applied++
        }
        break
      }
      case 'remove_wire': {
        const idx = next.wires.findIndex((w) => w.id === op.id)
        if (idx === -1) {
          errors.push(`ops[${i}] remove_wire: 未找到导线 (${op.id})`)
        } else {
          next.wires.splice(idx, 1)
          applied++
        }
        break
      }
      case 'upsert_net': {
        const idx = next.nets.findIndex((n) => n.id === op.net.id)
        if (idx === -1) next.nets.push(structuredClone(op.net))
        else next.nets[idx] = structuredClone(op.net)
        applied++
        break
      }
      case 'rename_wire_label': {
        const idx = next.wires.findIndex((w) => w.id === op.id)
        if (idx === -1) {
          errors.push(`ops[${i}] rename_wire_label: 未找到导线 (${op.id})`)
        } else {
          next.wires[idx].label = op.label
          applied++
        }
        break
      }
      default: {
        errors.push(`ops[${i}] 不支持的操作类型`)
      }
    }
  }

  next.metadata = {
    ...next.metadata,
    updatedAt: new Date().toISOString(),
  }

  return {
    document: next,
    applied,
    errors,
    diff: diffDocuments(doc, next),
  }
}

export function diffDocuments(before: ElecanvsDocument, after: ElecanvsDocument): DocumentDiff {
  const bDev = new Map(before.devices.map((d) => [d.id, JSON.stringify(d)]))
  const aDev = new Map(after.devices.map((d) => [d.id, JSON.stringify(d)]))
  const addedDeviceIds: string[] = []
  const modifiedDeviceIds: string[] = []
  const removedDeviceIds: string[] = []

  for (const [id, json] of aDev.entries()) {
    if (!bDev.has(id)) addedDeviceIds.push(id)
    else if (bDev.get(id) !== json) modifiedDeviceIds.push(id)
  }
  for (const id of bDev.keys()) {
    if (!aDev.has(id)) removedDeviceIds.push(id)
  }

  const bWire = new Map(before.wires.map((w) => [w.id, JSON.stringify(w)]))
  const aWire = new Map(after.wires.map((w) => [w.id, JSON.stringify(w)]))
  const addedWireIds: string[] = []
  const modifiedWireIds: string[] = []
  const removedWireIds: string[] = []

  for (const [id, json] of aWire.entries()) {
    if (!bWire.has(id)) addedWireIds.push(id)
    else if (bWire.get(id) !== json) modifiedWireIds.push(id)
  }
  for (const id of bWire.keys()) {
    if (!aWire.has(id)) removedWireIds.push(id)
  }

  const groupDiff = diffEntityIds(before.groups ?? [], after.groups ?? [])
  const referenceDiff = diffEntityIds(before.references ?? [], after.references ?? [])
  const powerBusDiff = diffEntityIds(before.powerBuses ?? [], after.powerBuses ?? [])

  const summary =
    `设备: +${addedDeviceIds.length} / ~${modifiedDeviceIds.length} / -${removedDeviceIds.length}；` +
    `导线: +${addedWireIds.length} / ~${modifiedWireIds.length} / -${removedWireIds.length}；` +
    `图元: +${groupDiff.added.length + referenceDiff.added.length + powerBusDiff.added.length} / ~${groupDiff.modified.length + referenceDiff.modified.length + powerBusDiff.modified.length} / -${groupDiff.removed.length + referenceDiff.removed.length + powerBusDiff.removed.length}`

  return {
    addedDeviceIds,
    modifiedDeviceIds,
    removedDeviceIds,
    addedWireIds,
    modifiedWireIds,
    removedWireIds,
    addedGroupIds: groupDiff.added,
    modifiedGroupIds: groupDiff.modified,
    removedGroupIds: groupDiff.removed,
    addedReferenceIds: referenceDiff.added,
    modifiedReferenceIds: referenceDiff.modified,
    removedReferenceIds: referenceDiff.removed,
    addedPowerBusIds: powerBusDiff.added,
    modifiedPowerBusIds: powerBusDiff.modified,
    removedPowerBusIds: powerBusDiff.removed,
    summary,
  }
}

function diffEntityIds<T extends { id: string }>(before: T[], after: T[]): { added: string[]; modified: string[]; removed: string[] } {
  const b = new Map(before.map((item) => [item.id, JSON.stringify(item)]))
  const a = new Map(after.map((item) => [item.id, JSON.stringify(item)]))
  return {
    added: Array.from(a.keys()).filter((id) => !b.has(id)),
    modified: Array.from(a.keys()).filter((id) => b.has(id) && b.get(id) !== a.get(id)),
    removed: Array.from(b.keys()).filter((id) => !a.has(id)),
  }
}
