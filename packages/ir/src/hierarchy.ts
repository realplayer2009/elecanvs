import {
  addSheet,
  countSheetItems,
  getDefaultSheetId,
  getDocumentSheets,
  removeSheetCascade,
  resolveItemSheetId,
  type SheetCascadeRemovalResult,
  type SheetPatch,
} from './sheets.js'
import type {
  Device,
  DevicePort,
  ElecanvsDocument,
  PortSide,
  Sheet,
  SheetKind,
  Wire,
} from './types.js'

export const SHEET_KINDS: readonly SheetKind[] = ['overview', 'subdiagram', 'detail']

export interface SheetTreeNode {
  sheet: Sheet
  depth: number
  pathIds: string[]
  pathNames: string[]
  parentId: string | null
  children: SheetTreeNode[]
  itemCount: number
}

export interface SheetCycleIssue {
  kind: 'sheet_parent_cycle' | 'device_child_cycle'
  cycleSheetIds: string[]
  deviceIds?: string[]
  message: string
}

export interface SubdiagramPortBinding {
  parentDeviceId: string
  parentPortId: string
  childSheetId: string
  interfaceDeviceId: string
  interfacePortId: string
}

export interface BrokenChildLink {
  deviceId: string
  tag: string
  childSheetId: string
}

export interface UnboundParentPort {
  parentDeviceId: string
  parentTag: string
  childSheetId: string
  portId: string
}

export interface OrphanInterfaceDevice {
  deviceId: string
  tag: string
  sheetId: string
  interfacePortId: string
}

export interface SubdiagramPortBindingReport {
  bindings: SubdiagramPortBinding[]
  brokenChildLinks: BrokenChildLink[]
  unboundParentPorts: UnboundParentPort[]
  orphanInterfaceDevices: OrphanInterfaceDevice[]
}

export interface WrapDevicesAsSubdiagramOptions {
  name?: string
  blockTag?: string
  blockName?: string
}

export interface WrapDevicesAsSubdiagramResult {
  ok: boolean
  document: ElecanvsDocument
  parentDeviceId?: string
  childSheetId?: string
  message: string
}

export interface EnsureSubdiagramInterfacesOptions {
  /** Child-sheet placement origin for the first new interface device when the child sheet is empty. */
  originX?: number
  originY?: number
  /** Spacing between newly created interface devices on the same side. */
  spacing?: number
}

export interface EnsuredInterfaceDevice {
  deviceId: string
  tag: string
  /** Port id on the newly created interface device. */
  portId: string
  /** Parent block port id that the new interface device is bound to. */
  parentPortId: string
}

export interface EnsureSubdiagramInterfacesResult {
  ok: boolean
  document: ElecanvsDocument
  created: EnsuredInterfaceDevice[]
  /** Number of parent ports that already had an interface device before this call. */
  existing: number
  message: string
}

function getOrderValue(sheet: Sheet): number {
  return typeof sheet.order === 'number' && Number.isFinite(sheet.order)
    ? sheet.order
    : Number.MAX_SAFE_INTEGER
}

function sortSheetsDeterministically(
  sheets: readonly Sheet[],
  indexById: Map<string, number>,
): Sheet[] {
  return [...sheets].sort((a, b) => {
    const orderDiff = getOrderValue(a) - getOrderValue(b)
    if (orderDiff !== 0) return orderDiff
    return (indexById.get(a.id) ?? 0) - (indexById.get(b.id) ?? 0)
  })
}

function buildSheetIndex(doc: ElecanvsDocument): {
  sheets: Sheet[]
  sheetById: Map<string, Sheet>
  indexById: Map<string, number>
  effectiveParentById: Map<string, string | null>
  childrenByParentId: Map<string | null, Sheet[]>
} {
  const sheets = getDocumentSheets(doc)
  const sheetById = new Map<string, Sheet>()
  const indexById = new Map<string, number>()

  sheets.forEach((sheet, idx) => {
    sheetById.set(sheet.id, sheet)
    indexById.set(sheet.id, idx)
  })

  const effectiveParentById = new Map<string, string | null>()
  const rawChildren = new Map<string | null, Sheet[]>()

  for (const sheet of sheets) {
    const rawParent = sheet.parentSheetId?.trim()
    const effectiveParent =
      rawParent && rawParent !== sheet.id && sheetById.has(rawParent) ? rawParent : null
    effectiveParentById.set(sheet.id, effectiveParent)
    const bucket = rawChildren.get(effectiveParent)
    if (bucket) {
      bucket.push(sheet)
    } else {
      rawChildren.set(effectiveParent, [sheet])
    }
  }

  const childrenByParentId = new Map<string | null, Sheet[]>()
  for (const [parentId, bucket] of rawChildren.entries()) {
    childrenByParentId.set(parentId, sortSheetsDeterministically(bucket, indexById))
  }

  return { sheets, sheetById, indexById, effectiveParentById, childrenByParentId }
}

/**
 * Build a deterministic multi-layer sheet tree.
 * - Siblings are ordered by `sheet.order ?? Number.MAX_SAFE_INTEGER`, then original index.
 * - Dangling `parentSheetId` values and self-parents are treated safely as roots.
 * - `parentSheetId` cycles are broken safely without infinite recursion; disconnected
 *   cycles still surface once in deterministic order.
 */
export function getSheetTree(doc: ElecanvsDocument): SheetTreeNode[] {
  const { sheets, indexById, childrenByParentId } = buildSheetIndex(doc)
  const visited = new Set<string>()

  const buildNode = (
    sheet: Sheet,
    depth: number,
    parentId: string | null,
    ancestorIds: string[],
    ancestorNames: string[],
  ): SheetTreeNode => {
    visited.add(sheet.id)
    const pathIds = [...ancestorIds, sheet.id]
    const pathNames = [...ancestorNames, sheet.name]
    const childSheets = childrenByParentId.get(sheet.id) ?? []
    const children: SheetTreeNode[] = []

    for (const child of childSheets) {
      if (visited.has(child.id)) continue
      children.push(buildNode(child, depth + 1, sheet.id, pathIds, pathNames))
    }

    return {
      sheet,
      depth,
      pathIds,
      pathNames,
      parentId,
      children,
      itemCount: countSheetItems(doc, sheet.id).total,
    }
  }

  const roots: SheetTreeNode[] = []
  for (const rootSheet of childrenByParentId.get(null) ?? []) {
    if (visited.has(rootSheet.id)) continue
    roots.push(buildNode(rootSheet, 0, null, [], []))
  }

  // Handle sheets stranded inside disconnected parentSheetId cycles.
  const orderedAll = sortSheetsDeterministically(sheets, indexById)
  for (const sheet of orderedAll) {
    if (visited.has(sheet.id)) continue
    roots.push(buildNode(sheet, 0, null, [], []))
  }

  return roots
}

/** Depth-first pre-order flattening of `getSheetTree(doc)`. */
export function flattenSheetTree(doc: ElecanvsDocument): SheetTreeNode[] {
  const result: SheetTreeNode[] = []
  const visit = (nodes: SheetTreeNode[]) => {
    for (const node of nodes) {
      result.push(node)
      visit(node.children)
    }
  }
  visit(getSheetTree(doc))
  return result
}

/** Breadcrumb array `[root, ..., current]`. Cycle-safe; returns `[]` if `sheetId` is missing. */
export function getSheetAncestors(doc: ElecanvsDocument, sheetId: string): Sheet[] {
  const { sheetById, effectiveParentById } = buildSheetIndex(doc)
  const start = sheetById.get(sheetId)
  if (!start) return []

  const chain: Sheet[] = []
  const visited = new Set<string>()
  let current: Sheet | undefined = start

  while (current && !visited.has(current.id)) {
    visited.add(current.id)
    chain.push(current)
    const parentId: string | null = effectiveParentById.get(current.id) ?? null
    current = parentId ? sheetById.get(parentId) : undefined
  }

  chain.reverse()
  return chain
}

/** All descendant sheet IDs in deterministic BFS order (cycle-safe, excludes `sheetId`). */
export function getSheetDescendants(doc: ElecanvsDocument, sheetId: string): string[] {
  const { sheetById, childrenByParentId } = buildSheetIndex(doc)
  if (!sheetById.has(sheetId)) return []

  const visited = new Set<string>([sheetId])
  const descendants: string[] = []
  const queue: string[] = [sheetId]

  while (queue.length > 0) {
    const currentId = queue.shift()!
    const children = childrenByParentId.get(currentId) ?? []
    for (const child of children) {
      if (visited.has(child.id)) continue
      visited.add(child.id)
      descendants.push(child.id)
      queue.push(child.id)
    }
  }

  return descendants
}

/** Return direct child sheets for `parentSheetId` (`null` returns root sheets). */
export function getChildSheets(doc: ElecanvsDocument, parentSheetId: string | null): Sheet[] {
  const { childrenByParentId } = buildSheetIndex(doc)
  if (parentSheetId === null) {
    return childrenByParentId.get(null) ?? []
  }
  const normalized = parentSheetId.trim()
  if (!normalized) return []
  return childrenByParentId.get(normalized) ?? []
}

/** Find devices whose `childSheetId` links to the specified sheet. */
export function getParentBlockDevices(doc: ElecanvsDocument, childSheetId: string): Device[] {
  const normalized = childSheetId.trim()
  if (!normalized) return []
  return doc.devices
    .filter((device) => device.childSheetId === normalized)
    .map((device) => structuredClone(device))
}

function canonicalCycleKey(ids: readonly string[]): string {
  if (ids.length === 0) return ''
  let best = ids.join('\0')
  for (let i = 1; i < ids.length; i += 1) {
    const rotated = [...ids.slice(i), ...ids.slice(0, i)].join('\0')
    if (rotated < best) best = rotated
  }
  return best
}

/**
 * Detect both:
 * - `sheet_parent_cycle`: cycles formed by `Sheet.parentSheetId` links (including self-parent)
 * - `device_child_cycle`: ownership cycles formed by `Device.childSheetId` links across sheets
 */
export function detectSheetCycles(doc: ElecanvsDocument): SheetCycleIssue[] {
  const { sheets, sheetById } = buildSheetIndex(doc)
  const issues: SheetCycleIssue[] = []

  // 1. parentSheetId cycles
  const seenParentCycles = new Set<string>()
  const globallyVisited = new Set<string>()

  for (const sheet of sheets) {
    if (globallyVisited.has(sheet.id)) continue
    const pathIndex = new Map<string, number>()
    const path: string[] = []
    let currentId: string | undefined = sheet.id

    while (currentId && sheetById.has(currentId)) {
      const hitAt = pathIndex.get(currentId)
      if (hitAt !== undefined) {
        const cycleIds = path.slice(hitAt)
        const key = canonicalCycleKey(cycleIds)
        if (!seenParentCycles.has(key)) {
          seenParentCycles.add(key)
          issues.push({
            kind: 'sheet_parent_cycle',
            cycleSheetIds: cycleIds,
            message: `检测到图纸父子层级循环：${[...cycleIds, cycleIds[0]].join(' -> ')}`,
          })
        }
        break
      }
      if (globallyVisited.has(currentId)) break
      pathIndex.set(currentId, path.length)
      path.push(currentId)
      const parentId: string | undefined = sheetById.get(currentId)?.parentSheetId?.trim()
      currentId = parentId && sheetById.has(parentId) ? parentId : undefined
    }

    for (const id of path) {
      globallyVisited.add(id)
    }
  }

  // 2. device childSheetId ownership cycles
  const defaultSheetId = getDefaultSheetId(doc)
  const edgesBySheet = new Map<string, Array<{ toSheetId: string; deviceId: string }>>()

  for (const device of doc.devices) {
    const childSheetId = device.childSheetId?.trim()
    if (!childSheetId || !sheetById.has(childSheetId)) continue
    const ownerSheetId = resolveItemSheetId(device.sheetId, defaultSheetId)
    if (!sheetById.has(ownerSheetId)) continue
    const list = edgesBySheet.get(ownerSheetId)
    if (list) {
      list.push({ toSheetId: childSheetId, deviceId: device.id })
    } else {
      edgesBySheet.set(ownerSheetId, [{ toSheetId: childSheetId, deviceId: device.id }])
    }
  }

  const seenDeviceCycles = new Set<string>()
  const activeIndex = new Map<string, number>()
  const activeSheets: string[] = []
  const activeDevices: string[] = []
  const finished = new Set<string>()

  const dfsDeviceCycles = (sheetId: string) => {
    activeIndex.set(sheetId, activeSheets.length)
    activeSheets.push(sheetId)

    const edges = edgesBySheet.get(sheetId) ?? []
    for (const edge of edges) {
      const hitAt = activeIndex.get(edge.toSheetId)
      if (hitAt !== undefined) {
        const cycleSheetIds = activeSheets.slice(hitAt)
        const cycleDeviceIds = [...activeDevices.slice(hitAt), edge.deviceId]
        const uniqueDeviceIds = [...new Set(cycleDeviceIds)]
        const key = `${canonicalCycleKey(cycleSheetIds)}|${[...uniqueDeviceIds].sort().join(',')}`
        if (!seenDeviceCycles.has(key)) {
          seenDeviceCycles.add(key)
          issues.push({
            kind: 'device_child_cycle',
            cycleSheetIds,
            deviceIds: uniqueDeviceIds,
            message: `检测到复合设备子图引用循环：${[...cycleSheetIds, cycleSheetIds[0]].join(' -> ')}`,
          })
        }
        continue
      }
      if (finished.has(edge.toSheetId)) continue
      activeDevices.push(edge.deviceId)
      dfsDeviceCycles(edge.toSheetId)
      activeDevices.pop()
    }

    activeSheets.pop()
    activeIndex.delete(sheetId)
    finished.add(sheetId)
  }

  for (const sheet of sheets) {
    if (!finished.has(sheet.id)) {
      dfsDeviceCycles(sheet.id)
    }
  }

  return issues
}

/**
 * Re-parent a sheet to `parentSheetId` (or `null` for top-level root).
 * Rejects unknown sheet, self-parent, unknown target parent, or creating a cycle.
 */
export function setSheetParent(
  doc: ElecanvsDocument,
  sheetId: string,
  parentSheetId: string | null,
): { ok: boolean; document: ElecanvsDocument; message: string } {
  const currentSheets = getDocumentSheets(doc)
  const targetIndex = currentSheets.findIndex((sheet) => sheet.id === sheetId)
  if (targetIndex < 0) {
    return {
      ok: false,
      document: doc,
      message: `未找到图纸页：${sheetId}。`,
    }
  }

  const normalizedParent = parentSheetId === null ? null : parentSheetId.trim()
  if (parentSheetId !== null && !normalizedParent) {
    return {
      ok: false,
      document: doc,
      message: '目标父图纸页 ID 不能为空。',
    }
  }

  if (normalizedParent === sheetId) {
    return {
      ok: false,
      document: doc,
      message: `无法将图纸页 ${sheetId} 设为自身的父页。`,
    }
  }

  if (normalizedParent !== null) {
    const sheetById = new Map(currentSheets.map((sheet) => [sheet.id, sheet]))
    if (!sheetById.has(normalizedParent)) {
      return {
        ok: false,
        document: doc,
        message: `未找到目标父图纸页：${normalizedParent}。`,
      }
    }

    // Walk ancestors of target parent to ensure sheetId is not already above it.
    const visited = new Set<string>()
    let cursor: string | undefined = normalizedParent
    while (cursor && !visited.has(cursor)) {
      if (cursor === sheetId) {
        return {
          ok: false,
          document: doc,
          message: `无法移动：将 ${sheetId} 挂到 ${normalizedParent} 下会形成层级循环。`,
        }
      }
      visited.add(cursor)
      const nextParent: string | undefined = sheetById.get(cursor)?.parentSheetId?.trim()
      cursor = nextParent && sheetById.has(nextParent) ? nextParent : undefined
    }
  }

  const document = structuredClone(doc)
  const sheets =
    document.sheets && document.sheets.length > 0 ? document.sheets : getDocumentSheets(doc)
  const nextSheet: Sheet = { ...sheets[targetIndex] }
  if (normalizedParent === null) {
    delete nextSheet.parentSheetId
  } else {
    nextSheet.parentSheetId = normalizedParent
  }
  sheets[targetIndex] = nextSheet
  document.sheets = sheets

  return {
    ok: true,
    document,
    message:
      normalizedParent === null
        ? `已将图纸页 ${nextSheet.name} (${nextSheet.id}) 设为顶层图纸。`
        : `已将图纸页 ${nextSheet.name} (${nextSheet.id}) 的父页设为 ${normalizedParent}。`,
  }
}

/**
 * Add a new sheet as a child of `parentSheetId` (or top-level when `null`).
 * Reuses `addSheet` and assigns `parentSheetId` and optional `sheetKind`.
 */
export function addChildSheet(
  doc: ElecanvsDocument,
  parentSheetId: string | null,
  input?: SheetPatch & { sheetKind?: SheetKind },
): { ok: boolean; document: ElecanvsDocument; sheet?: Sheet; message: string } {
  const normalizedParent = parentSheetId === null ? null : parentSheetId.trim()
  if (parentSheetId !== null) {
    if (!normalizedParent) {
      return {
        ok: false,
        document: doc,
        message: '父图纸页 ID 不能为空。',
      }
    }
    const exists = getDocumentSheets(doc).some((sheet) => sheet.id === normalizedParent)
    if (!exists) {
      return {
        ok: false,
        document: doc,
        message: `未找到父图纸页：${normalizedParent}。`,
      }
    }
  }

  const { document, sheet } = addSheet(doc, input)
  const sheets = document.sheets!
  const targetIndex = sheets.findIndex((item) => item.id === sheet.id)
  const nextSheet: Sheet = { ...sheets[targetIndex] }
  if (normalizedParent !== null) {
    nextSheet.parentSheetId = normalizedParent
  }
  if (input?.sheetKind !== undefined && SHEET_KINDS.includes(input.sheetKind)) {
    nextSheet.sheetKind = input.sheetKind
  }
  sheets[targetIndex] = nextSheet

  return {
    ok: true,
    document,
    sheet: nextSheet,
    message:
      normalizedParent === null
        ? `已新增顶层图纸页：${nextSheet.name} (${nextSheet.id})。`
        : `已在 ${normalizedParent} 下新增子图纸页：${nextSheet.name} (${nextSheet.id})。`,
  }
}

/**
 * Remove `sheetId` and all of its descendants, cascading all owned items,
 * touching wires, and incoming references, and clearing dangling `childSheetId`
 * pointers on surviving devices. Rejects if removing the subtree would leave 0 sheets.
 */
export function removeSheetSubtree(
  doc: ElecanvsDocument,
  sheetId: string,
): SheetCascadeRemovalResult {
  const currentSheets = getDocumentSheets(doc)
  const target = currentSheets.find((sheet) => sheet.id === sheetId)
  if (!target) {
    return {
      ok: false,
      document: doc,
      message: `未找到图纸页：${sheetId}。`,
    }
  }

  const descendantIds = getSheetDescendants(doc, sheetId)
  const toRemoveIds = new Set<string>([sheetId, ...descendantIds])

  if (currentSheets.length - toRemoveIds.size < 1) {
    return {
      ok: false,
      document: doc,
      message: '至少需要保留 1 页图纸，无法删除包含所有图纸的子树。',
    }
  }

  const defaultSheetId = getDefaultSheetId(doc)
  const inRemovedSubtree = (item: { sheetId?: string }) =>
    toRemoveIds.has(resolveItemSheetId(item.sheetId, defaultSheetId))

  const removedDevices = doc.devices.filter(inRemovedSubtree)
  const removedGroups = (doc.groups ?? []).filter(inRemovedSubtree)
  const removedRefs = (doc.references ?? []).filter(inRemovedSubtree)
  const incomingRefs = (doc.references ?? []).filter(
    (ref) => !inRemovedSubtree(ref) && toRemoveIds.has(ref.targetSheetId),
  )
  const removedPowerBuses = (doc.powerBuses ?? []).filter(inRemovedSubtree)

  const removedDeviceIds = new Set(removedDevices.map((item) => item.id))
  const removedBusIds = new Set(removedPowerBuses.map((item) => item.id))
  const touchesRemoved = (deviceId: string) =>
    removedDeviceIds.has(deviceId) || removedBusIds.has(deviceId)
  const removedWires = doc.wires.filter(
    (wire) => touchesRemoved(wire.source.deviceId) || touchesRemoved(wire.target.deviceId),
  )
  const removedWireIds = new Set(removedWires.map((item) => item.id))
  const removedGroupIds = new Set(removedGroups.map((item) => item.id))
  const removedRefIds = new Set([...removedRefs, ...incomingRefs].map((item) => item.id))

  const document = structuredClone(doc)
  document.sheets = currentSheets.filter((item) => !toRemoveIds.has(item.id))
  document.devices = document.devices
    .filter((item) => !removedDeviceIds.has(item.id))
    .map((device) => {
      if (device.childSheetId && toRemoveIds.has(device.childSheetId)) {
        const next = { ...device }
        delete next.childSheetId
        return next
      }
      return device
    })
  document.wires = document.wires.filter((item) => !removedWireIds.has(item.id))
  if (document.groups !== undefined) {
    document.groups = document.groups.filter((item) => !removedGroupIds.has(item.id))
  }
  if (document.references !== undefined) {
    document.references = document.references.filter((item) => !removedRefIds.has(item.id))
  }
  if (document.powerBuses !== undefined) {
    document.powerBuses = document.powerBuses.filter((item) => !removedBusIds.has(item.id))
  }

  return {
    ok: true,
    document,
    message: `已删除图纸子树：${target.name} (${target.id}) 及 ${descendantIds.length} 个子页，共移除 ${removedDevices.length} 个设备/注释、${removedGroups.length} 个分组、${removedPowerBuses.length} 条母线与 ${removedWires.length} 条导线。`,
    removed: {
      devices: removedDevices.length,
      groups: removedGroups.length,
      references: removedRefs.length,
      powerBuses: removedPowerBuses.length,
      wires: removedWires.length,
      incomingReferences: incomingRefs.length,
    },
  }
}

/**
 * Remove only `sheetId`, promoting its direct children to `sheet.parentSheetId`
 * (or root if `sheet.parentSheetId` is absent or invalid), and clearing dangling
 * `childSheetId` pointers on surviving devices.
 */
export function removeSheetPromoteChildren(
  doc: ElecanvsDocument,
  sheetId: string,
): SheetCascadeRemovalResult {
  const currentSheets = getDocumentSheets(doc)
  const target = currentSheets.find((sheet) => sheet.id === sheetId)
  if (!target) {
    return {
      ok: false,
      document: doc,
      message: `未找到图纸页：${sheetId}。`,
    }
  }

  const cascade = removeSheetCascade(doc, sheetId)
  if (!cascade.ok) {
    return cascade
  }

  const document = cascade.document
  const survivingIds = new Set((document.sheets ?? []).map((sheet) => sheet.id))
  const rawParent = target.parentSheetId?.trim()
  const promotedParentId =
    rawParent && rawParent !== sheetId && survivingIds.has(rawParent) ? rawParent : null

  document.sheets = (document.sheets ?? []).map((sheet) => {
    if (sheet.parentSheetId?.trim() === sheetId) {
      const next: Sheet = { ...sheet }
      if (promotedParentId !== null) {
        next.parentSheetId = promotedParentId
      } else {
        delete next.parentSheetId
      }
      return next
    }
    return sheet
  })

  document.devices = document.devices.map((device) => {
    if (device.childSheetId === sheetId) {
      const next: Device = { ...device }
      delete next.childSheetId
      return next
    }
    return device
  })

  return {
    ...cascade,
    document,
  }
}

/** Return devices placed in `childSheetId` that declare `meta.interfacePortId`. */
export function getInterfaceDevicesForChildSheet(
  doc: ElecanvsDocument,
  childSheetId: string,
): Device[] {
  const normalized = childSheetId.trim()
  if (!normalized) return []
  const defaultSheetId = getDefaultSheetId(doc)
  return doc.devices
    .filter((device) => {
      if (resolveItemSheetId(device.sheetId, defaultSheetId) !== normalized) return false
      const rawPortId = device.meta?.interfacePortId
      return typeof rawPortId === 'string' && rawPortId.trim().length > 0
    })
    .map((device) => structuredClone(device))
}

/**
 * Resolve cross-level bindings between parent block devices (`device.childSheetId`)
 * and real wireable interface port devices inside the child sheet
 * (`device.meta.interfacePortId`, optional `meta.parentDeviceId`, optional `meta.interfaceChildPortId`).
 */
export function resolveSubdiagramPortBindings(doc: ElecanvsDocument): SubdiagramPortBindingReport {
  const sheets = getDocumentSheets(doc)
  const sheetIds = new Set(sheets.map((sheet) => sheet.id))
  const defaultSheetId = getDefaultSheetId(doc)

  const bindings: SubdiagramPortBinding[] = []
  const brokenChildLinks: BrokenChildLink[] = []
  const unboundParentPorts: UnboundParentPort[] = []
  const orphanInterfaceDevices: OrphanInterfaceDevice[] = []

  const parentBlocksByChildSheet = new Map<string, Device[]>()
  for (const device of doc.devices) {
    const childSheetId = device.childSheetId?.trim()
    if (!childSheetId) continue
    if (!sheetIds.has(childSheetId)) {
      brokenChildLinks.push({
        deviceId: device.id,
        tag: device.tag,
        childSheetId,
      })
      continue
    }
    const bucket = parentBlocksByChildSheet.get(childSheetId)
    if (bucket) bucket.push(device)
    else parentBlocksByChildSheet.set(childSheetId, [device])
  }

  const boundParentPortKeys = new Set<string>()

  for (const device of doc.devices) {
    const rawInterfacePortId = device.meta?.interfacePortId
    if (typeof rawInterfacePortId !== 'string') continue
    const interfacePortId = rawInterfacePortId.trim()
    if (!interfacePortId) continue

    const sheetId = resolveItemSheetId(device.sheetId, defaultSheetId)
    const rawChildPortId = device.meta?.interfaceChildPortId
    const childPortId =
      typeof rawChildPortId === 'string' && rawChildPortId.trim()
        ? rawChildPortId.trim()
        : device.ports[0]?.id

    const hasChildPort = Boolean(childPortId && device.ports.some((p) => p.id === childPortId))
    if (!hasChildPort || !childPortId) {
      orphanInterfaceDevices.push({
        deviceId: device.id,
        tag: device.tag,
        sheetId,
        interfacePortId,
      })
      continue
    }

    const candidates = parentBlocksByChildSheet.get(sheetId) ?? []
    const rawParentDeviceId = device.meta?.parentDeviceId
    const explicitParentId =
      typeof rawParentDeviceId === 'string' && rawParentDeviceId.trim()
        ? rawParentDeviceId.trim()
        : undefined

    let matchedParent: Device | undefined
    if (explicitParentId !== undefined) {
      const explicit = candidates.find(
        (candidate) =>
          candidate.id === explicitParentId ||
          candidate.meta?.subsheetSourceDeviceId === explicitParentId,
      )
      if (explicit && explicit.ports.some((p) => p.id === interfacePortId)) {
        matchedParent = explicit
      }
    } else {
      const matching = candidates.filter((candidate) =>
        candidate.ports.some((p) => p.id === interfacePortId),
      )
      if (matching.length === 1) {
        matchedParent = matching[0]
      }
    }

    if (!matchedParent) {
      orphanInterfaceDevices.push({
        deviceId: device.id,
        tag: device.tag,
        sheetId,
        interfacePortId,
      })
      continue
    }

    bindings.push({
      parentDeviceId: matchedParent.id,
      parentPortId: interfacePortId,
      childSheetId: sheetId,
      interfaceDeviceId: device.id,
      interfacePortId: childPortId,
    })
    boundParentPortKeys.add(`${matchedParent.id}:${interfacePortId}`)

    // A subsheet component created from an embedded view keeps its own ports while
    // sharing the child sheet interface devices of its source block.
    const sourceModuleId =
      typeof matchedParent.meta?.subsheetSourceDeviceId === 'string'
        ? matchedParent.meta.subsheetSourceDeviceId
        : matchedParent.id
    for (const candidate of candidates) {
      if (candidate.id === matchedParent.id) continue
      if (candidate.meta?.subsheetSourceDeviceId !== sourceModuleId) continue
      if (!candidate.ports.some((p) => p.id === interfacePortId)) continue
      bindings.push({
        parentDeviceId: candidate.id,
        parentPortId: interfacePortId,
        childSheetId: sheetId,
        interfaceDeviceId: device.id,
        interfacePortId: childPortId,
      })
      boundParentPortKeys.add(`${candidate.id}:${interfacePortId}`)
    }
  }

  for (const [childSheetId, parents] of parentBlocksByChildSheet.entries()) {
    for (const parent of parents) {
      for (const port of parent.ports) {
        if (!boundParentPortKeys.has(`${parent.id}:${port.id}`)) {
          unboundParentPorts.push({
            parentDeviceId: parent.id,
            parentTag: parent.tag,
            childSheetId,
            portId: port.id,
          })
        }
      }
    }
  }

  return {
    bindings,
    brokenChildLinks,
    unboundParentPorts,
    orphanInterfaceDevices,
  }
}

function oppositePortSide(side: PortSide): PortSide {
  switch (side) {
    case 'left':
      return 'right'
    case 'right':
      return 'left'
    case 'top':
      return 'bottom'
    case 'bottom':
      return 'top'
  }
}

function uniqueId(base: string, used: Set<string>): string {
  if (!used.has(base)) {
    used.add(base)
    return base
  }
  let idx = 2
  while (used.has(`${base}_${idx}`)) idx += 1
  const next = `${base}_${idx}`
  used.add(next)
  return next
}

function uniqueIndexedTag(prefix: string, usedTags: Set<string>): string {
  let idx = 1
  while (usedTags.has(`${prefix}${idx}`)) idx += 1
  const next = `${prefix}${idx}`
  usedTags.add(next)
  return next
}

function cloneWireBase(
  wire: Wire,
  nextId: string,
  source: Wire['source'],
  target: Wire['target'],
): Wire {
  const next: Wire = {
    id: nextId,
    label: wire.label,
    source,
    target,
    signalType: wire.signalType,
  }
  if (wire.netId !== undefined) next.netId = wire.netId
  if (wire.voltage !== undefined) next.voltage = wire.voltage
  if (wire.gauge !== undefined) next.gauge = wire.gauge
  if (wire.color !== undefined) next.color = wire.color
  if (wire.strokeWidth !== undefined) next.strokeWidth = wire.strokeWidth
  if (wire.arrowStart !== undefined) next.arrowStart = wire.arrowStart
  if (wire.arrowEnd !== undefined) next.arrowEnd = wire.arrowEnd
  if (wire.shielded !== undefined) next.shielded = wire.shielded
  if (wire.twistedPair !== undefined) next.twistedPair = wire.twistedPair
  if (wire.harnessId !== undefined) next.harnessId = wire.harnessId
  if (wire.routeMode !== undefined) next.routeMode = wire.routeMode
  if (wire.notes !== undefined) next.notes = wire.notes
  return next
}

/**
 * Wrap a same-sheet selection of devices into a new child `subdiagram` sheet,
 * replacing them on the source sheet with a `generic_component` block device
 * and splitting every boundary wire across matching interface terminal devices.
 */
export function wrapDevicesAsSubdiagram(
  doc: ElecanvsDocument,
  deviceIds: readonly string[],
  opts: WrapDevicesAsSubdiagramOptions = {},
): WrapDevicesAsSubdiagramResult {
  const uniqueDeviceIds: string[] = []
  const seen = new Set<string>()
  for (const rawId of deviceIds) {
    const id = rawId.trim()
    if (!id || seen.has(id)) continue
    seen.add(id)
    uniqueDeviceIds.push(id)
  }

  if (uniqueDeviceIds.length === 0) {
    return {
      ok: false,
      document: doc,
      message: '请至少选择 1 个设备后再封装为子图。',
    }
  }

  const deviceById = new Map(doc.devices.map((device) => [device.id, device]))
  const missingIds = uniqueDeviceIds.filter((id) => !deviceById.has(id))
  if (missingIds.length > 0) {
    return {
      ok: false,
      document: doc,
      message: `未找到以下设备：${missingIds.join(', ')}。`,
    }
  }

  const defaultSheetId = getDefaultSheetId(doc)
  const selectedDevices = uniqueDeviceIds.map((id) => deviceById.get(id)!)
  const sourceSheetIds = new Set(
    selectedDevices.map((device) => resolveItemSheetId(device.sheetId, defaultSheetId)),
  )
  if (sourceSheetIds.size > 1) {
    return {
      ok: false,
      document: doc,
      message: '只能封装同一张图纸内的设备，当前选择跨越了多个图纸页。',
    }
  }

  const sourceSheetId = Array.from(sourceSheetIds)[0]
  const usedCellIds = new Set<string>([
    ...doc.devices.map((d) => d.id),
    ...(doc.powerBuses ?? []).map((b) => b.id),
    ...(doc.groups ?? []).map((g) => g.id),
    ...(doc.references ?? []).map((r) => r.id),
    ...doc.wires.map((w) => w.id),
  ])
  const usedTags = new Set<string>(doc.devices.map((d) => d.tag))
  const usedNetIds = new Set<string>(doc.nets.map((n) => n.id))

  const blockTag = opts.blockTag?.trim() ? opts.blockTag.trim() : uniqueIndexedTag('SUB', usedTags)
  usedTags.add(blockTag)

  const sheetName = opts.name?.trim() || opts.blockName?.trim() || `${blockTag} 子图`
  const blockName = opts.blockName?.trim() || sheetName

  const childRes = addChildSheet(doc, sourceSheetId, {
    name: sheetName,
    sheetKind: 'subdiagram',
  })
  if (!childRes.ok || !childRes.sheet) {
    return {
      ok: false,
      document: doc,
      message: childRes.message,
    }
  }

  const document = childRes.document
  const childSheetId = childRes.sheet.id
  const parentDeviceId = uniqueId(`blk_${childSheetId.toLowerCase()}`, usedCellIds)

  // Compute centroid & bounding box of selected devices
  let sumX = 0
  let sumY = 0
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY

  for (const device of selectedDevices) {
    sumX += device.x + device.width / 2
    sumY += device.y + device.height / 2
    minX = Math.min(minX, device.x)
    minY = Math.min(minY, device.y)
    maxX = Math.max(maxX, device.x + device.width)
    maxY = Math.max(maxY, device.y + device.height)
  }

  const cx = sumX / selectedDevices.length
  const cy = sumY / selectedDevices.length
  const selectedSet = new Set(uniqueDeviceIds)

  const entityCenterById = new Map<string, { x: number; y: number }>()
  for (const device of document.devices) {
    entityCenterById.set(device.id, {
      x: device.x + device.width / 2,
      y: device.y + device.height / 2,
    })
  }
  for (const bus of document.powerBuses ?? []) {
    entityCenterById.set(bus.id, {
      x: bus.x + bus.width / 2,
      y: bus.y + bus.height / 2,
    })
  }

  // Move selected devices to the child sheet
  for (const device of document.devices) {
    if (selectedSet.has(device.id)) {
      device.sheetId = childSheetId
    }
  }

  // Identify boundary wires and plan side/offset for each port
  interface BoundaryPlan {
    wire: Wire
    externalIsSource: boolean
    externalEndpoint: Wire['source']
    internalEndpoint: Wire['source']
    side: PortSide
    sortCoord: number
  }

  const boundaryPlans: BoundaryPlan[] = []
  const unaffectedWires: Wire[] = []

  for (const wire of document.wires) {
    const srcInside = selectedSet.has(wire.source.deviceId)
    const dstInside = selectedSet.has(wire.target.deviceId)
    if (srcInside === dstInside) {
      unaffectedWires.push(wire)
      continue
    }

    const externalIsSource = !srcInside
    const externalEndpoint = externalIsSource ? wire.source : wire.target
    const internalEndpoint = externalIsSource ? wire.target : wire.source
    const peerCenter = entityCenterById.get(externalEndpoint.deviceId)

    let side: PortSide
    let sortCoord: number
    if (peerCenter) {
      const dx = peerCenter.x - cx
      const dy = peerCenter.y - cy
      if (Math.abs(dx) >= Math.abs(dy)) {
        side = dx < 0 ? 'left' : 'right'
        sortCoord = peerCenter.y
      } else {
        side = dy < 0 ? 'top' : 'bottom'
        sortCoord = peerCenter.x
      }
    } else {
      side = externalIsSource ? 'left' : 'right'
      const internalCenter = entityCenterById.get(internalEndpoint.deviceId)
      sortCoord = internalCenter?.y ?? 0
    }

    boundaryPlans.push({
      wire,
      externalIsSource,
      externalEndpoint,
      internalEndpoint,
      side,
      sortCoord,
    })
  }

  const plansBySide: Record<PortSide, BoundaryPlan[]> = {
    left: [],
    right: [],
    top: [],
    bottom: [],
  }
  for (const plan of boundaryPlans) {
    plansBySide[plan.side].push(plan)
  }
  for (const side of ['left', 'right', 'top', 'bottom'] as const) {
    plansBySide[side].sort(
      (a, b) => a.sortCoord - b.sortCoord || a.wire.id.localeCompare(b.wire.id),
    )
  }

  const maxVertPorts = Math.max(plansBySide.left.length, plansBySide.right.length, 0)
  const maxHorizPorts = Math.max(plansBySide.top.length, plansBySide.bottom.length, 0)
  const blockWidth = Math.max(140, 48 + maxHorizPorts * 32)
  const blockHeight = Math.max(84, 36 + maxVertPorts * 26)

  const parentPorts: DevicePort[] = []
  const interfaceDevices: Device[] = []
  const splitWires: Wire[] = []
  const harnessWireReplacements = new Map<string, [string, string]>()

  const ifaceSize = 36
  const ifaceGap = 52
  let portSeq = 1

  for (const side of ['left', 'right', 'top', 'bottom'] as const) {
    const plans = plansBySide[side]
    plans.forEach((plan, index) => {
      const portId = `P${portSeq++}`
      const portLabel = plan.wire.label.trim() || portId
      const offset = (index + 1) / (plans.length + 1)

      parentPorts.push({
        id: portId,
        label: portLabel,
        side,
        offset,
        electricalType: 'terminal',
      })

      const ifaceDeviceId = uniqueId(
        `if_${childSheetId.toLowerCase()}_${portId.toLowerCase()}`,
        usedCellIds,
      )
      const ifaceTag = uniqueIndexedTag(`IF_${blockTag}_`, usedTags)

      let ifaceX: number
      let ifaceY: number
      if (side === 'left') {
        ifaceX = Math.round(minX - 96)
        ifaceY = Math.round(
          cy - ((plans.length - 1) * ifaceGap) / 2 + index * ifaceGap - ifaceSize / 2,
        )
      } else if (side === 'right') {
        ifaceX = Math.round(maxX + 60)
        ifaceY = Math.round(
          cy - ((plans.length - 1) * ifaceGap) / 2 + index * ifaceGap - ifaceSize / 2,
        )
      } else if (side === 'top') {
        ifaceX = Math.round(
          cx - ((plans.length - 1) * ifaceGap) / 2 + index * ifaceGap - ifaceSize / 2,
        )
        ifaceY = Math.round(minY - 84)
      } else {
        ifaceX = Math.round(
          cx - ((plans.length - 1) * ifaceGap) / 2 + index * ifaceGap - ifaceSize / 2,
        )
        ifaceY = Math.round(maxY + 48)
      }

      const ifacePortId = '1'
      interfaceDevices.push({
        id: ifaceDeviceId,
        tag: ifaceTag,
        symbolId: 'terminal_block',
        name: `${blockTag}.${portLabel}`,
        category: 'terminal',
        width: ifaceSize,
        height: ifaceSize,
        x: ifaceX,
        y: ifaceY,
        sheetId: childSheetId,
        ports: [
          {
            id: ifacePortId,
            label: portLabel,
            side: oppositePortSide(side),
            offset: 0.5,
            electricalType: 'terminal',
          },
        ],
        meta: {
          sheetInterface: true,
          interfacePortId: portId,
          parentDeviceId,
        },
      })

      const extWireId = uniqueId(`${plan.wire.id}_ext`, usedCellIds)
      const intWireId = uniqueId(`${plan.wire.id}_int`, usedCellIds)

      // Ensure labeled boundary wires share a netId so splitting does not trigger duplicate-label warnings.
      let sharedNetId = plan.wire.netId
      if (!sharedNetId && plan.wire.label.trim()) {
        sharedNetId = uniqueId(`net_wrap_${plan.wire.id}`, usedNetIds)
        document.nets.push({
          id: sharedNetId,
          name: plan.wire.label.trim(),
          signalType: plan.wire.signalType,
          ...(plan.wire.voltage !== undefined ? { voltage: plan.wire.voltage } : {}),
          ...(plan.wire.color !== undefined ? { color: plan.wire.color } : {}),
        })
      }

      const baseWire =
        sharedNetId && !plan.wire.netId ? { ...plan.wire, netId: sharedNetId } : plan.wire

      const extWire = plan.externalIsSource
        ? cloneWireBase(baseWire, extWireId, plan.externalEndpoint, {
            deviceId: parentDeviceId,
            portId,
          })
        : cloneWireBase(
            baseWire,
            extWireId,
            { deviceId: parentDeviceId, portId },
            plan.externalEndpoint,
          )

      const intWire = plan.externalIsSource
        ? cloneWireBase(
            baseWire,
            intWireId,
            { deviceId: ifaceDeviceId, portId: ifacePortId },
            plan.internalEndpoint,
          )
        : cloneWireBase(baseWire, intWireId, plan.internalEndpoint, {
            deviceId: ifaceDeviceId,
            portId: ifacePortId,
          })

      splitWires.push(extWire, intWire)
      harnessWireReplacements.set(plan.wire.id, [extWireId, intWireId])
    })
  }

  const parentDevice: Device = {
    id: parentDeviceId,
    tag: blockTag,
    symbolId: 'generic_component',
    name: blockName,
    category: 'subsystem',
    width: blockWidth,
    height: blockHeight,
    x: Math.round(cx - blockWidth / 2),
    y: Math.round(cy - blockHeight / 2),
    sheetId: sourceSheetId,
    childSheetId,
    ports: parentPorts,
  }

  document.devices.push(parentDevice, ...interfaceDevices)
  document.wires = [...unaffectedWires, ...splitWires]

  if (harnessWireReplacements.size > 0) {
    document.harnesses = document.harnesses.map((harness) => {
      const nextWireIds: string[] = []
      for (const wireId of harness.wireIds) {
        const replacement = harnessWireReplacements.get(wireId)
        if (replacement) nextWireIds.push(...replacement)
        else nextWireIds.push(wireId)
      }
      return { ...harness, wireIds: nextWireIds }
    })
  }

  return {
    ok: true,
    document,
    parentDeviceId,
    childSheetId,
    message: `已将 ${selectedDevices.length} 个设备封装为子图「${sheetName}」（${childSheetId}），并生成 ${boundaryPlans.length} 个跨层接口端口。`,
  }
}

interface PlacementRect {
  x: number
  y: number
  width: number
  height: number
}

function placementRectsOverlap(a: PlacementRect, b: PlacementRect, margin = 8): boolean {
  return (
    a.x < b.x + b.width + margin &&
    a.x + a.width + margin > b.x &&
    a.y < b.y + b.height + margin &&
    a.y + a.height + margin > b.y
  )
}

/**
 * Ensure every port of a parent block (`device.childSheetId`) has a wireable
 * interface device on the child sheet. Existing bindings are kept untouched;
 * only missing ports get a new `terminal_block` interface device carrying
 * `meta.sheetInterface`, `meta.interfacePortId` and `meta.parentDeviceId`, so
 * `resolveSubdiagramPortBindings` / cross-level connectivity pick them up.
 */
export function ensureSubdiagramInterfaceDevices(
  doc: ElecanvsDocument,
  parentDeviceId: string,
  options: EnsureSubdiagramInterfacesOptions = {},
): EnsureSubdiagramInterfacesResult {
  const parent = doc.devices.find((device) => device.id === parentDeviceId)
  if (!parent) {
    return {
      ok: false,
      document: doc,
      created: [],
      existing: 0,
      message: `未找到父模块：${parentDeviceId}。`,
    }
  }
  const childSheetId = parent.childSheetId?.trim()
  if (!childSheetId) {
    return {
      ok: false,
      document: doc,
      created: [],
      existing: 0,
      message: `模块 ${parent.tag} 尚未关联内部子图。`,
    }
  }
  if (!getDocumentSheets(doc).some((sheet) => sheet.id === childSheetId)) {
    return {
      ok: false,
      document: doc,
      created: [],
      existing: 0,
      message: `目标子图「${childSheetId}」不存在。`,
    }
  }

  const report = resolveSubdiagramPortBindings(doc)
  const boundParentPorts = new Set(
    report.bindings
      .filter((binding) => binding.parentDeviceId === parent.id)
      .map((binding) => binding.parentPortId),
  )
  const pendingPorts = parent.ports.filter((port) => !boundParentPorts.has(port.id))
  if (pendingPorts.length === 0) {
    return {
      ok: true,
      document: doc,
      created: [],
      existing: boundParentPorts.size,
      message: `${parent.tag} 的 ${boundParentPorts.size} 个端口均已绑定接口节点。`,
    }
  }

  const nextDoc = structuredClone(doc)
  const nextParent = nextDoc.devices.find((device) => device.id === parent.id)!
  const defaultSheetId = getDefaultSheetId(nextDoc)
  const usedIds = new Set<string>([
    ...nextDoc.devices.map((device) => device.id),
    ...(nextDoc.powerBuses ?? []).map((bus) => bus.id),
    ...(nextDoc.groups ?? []).map((group) => group.id),
    ...(nextDoc.references ?? []).map((reference) => reference.id),
    ...nextDoc.wires.map((wire) => wire.id),
  ])
  const usedTags = new Set<string>(nextDoc.devices.map((device) => device.tag))

  const sheetDevices = nextDoc.devices.filter(
    (device) => resolveItemSheetId(device.sheetId, defaultSheetId) === childSheetId,
  )
  const occupied: PlacementRect[] = sheetDevices.map((device) => ({
    x: device.x,
    y: device.y,
    width: device.width,
    height: device.height,
  }))

  const ifaceSize = 36
  const gap = Math.max(40, options.spacing ?? 52)
  const originX = options.originX ?? 80
  const originY = options.originY ?? 80

  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  for (const device of sheetDevices) {
    minX = Math.min(minX, device.x)
    minY = Math.min(minY, device.y)
    maxX = Math.max(maxX, device.x + device.width)
    maxY = Math.max(maxY, device.y + device.height)
  }
  const hasContent = sheetDevices.length > 0
  const centerX = hasContent ? (minX + maxX) / 2 : originX
  const centerY = hasContent ? (minY + maxY) / 2 : originY

  const countsBySide: Record<PortSide, number> = { left: 0, right: 0, top: 0, bottom: 0 }
  for (const port of pendingPorts) countsBySide[port.side] += 1
  const indexBySide: Record<PortSide, number> = { left: 0, right: 0, top: 0, bottom: 0 }

  const created: EnsuredInterfaceDevice[] = []
  for (const port of pendingPorts) {
    const side = port.side
    const sideIndex = indexBySide[side]++
    const sideCount = countsBySide[side]
    let x: number
    let y: number
    let verticalStack: boolean
    if (!hasContent) {
      x = originX + sideIndex * (ifaceSize + 16)
      y = originY
      verticalStack = false
    } else if (side === 'left') {
      x = Math.round(minX - ifaceSize - 56)
      y = Math.round(centerY - ((sideCount - 1) * gap) / 2 + sideIndex * gap - ifaceSize / 2)
      verticalStack = true
    } else if (side === 'right') {
      x = Math.round(maxX + 56)
      y = Math.round(centerY - ((sideCount - 1) * gap) / 2 + sideIndex * gap - ifaceSize / 2)
      verticalStack = true
    } else if (side === 'top') {
      x = Math.round(centerX - ((sideCount - 1) * gap) / 2 + sideIndex * gap - ifaceSize / 2)
      y = Math.round(minY - ifaceSize - 44)
      verticalStack = false
    } else {
      x = Math.round(centerX - ((sideCount - 1) * gap) / 2 + sideIndex * gap - ifaceSize / 2)
      y = Math.round(maxY + 44)
      verticalStack = false
    }

    // Nudge away from any existing device so auto-created interface nodes never overlap the sheet.
    const step = ifaceSize + 14
    for (let attempt = 0; attempt < 80; attempt += 1) {
      const candidate: PlacementRect = { x, y, width: ifaceSize, height: ifaceSize }
      if (!occupied.some((rect) => placementRectsOverlap(candidate, rect))) break
      if (verticalStack) y += step
      else x += step
    }

    const ifaceDeviceId = uniqueId(
      `if_${childSheetId.toLowerCase()}_${port.id.toLowerCase()}`,
      usedIds,
    )
    const ifaceTag = uniqueIndexedTag(`IF_${nextParent.tag}_`, usedTags)
    const ifacePortId = '1'
    const ifaceDevice: Device = {
      id: ifaceDeviceId,
      tag: ifaceTag,
      symbolId: 'terminal_block',
      name: `${nextParent.tag}.${port.label || port.id}`,
      category: 'terminal',
      width: ifaceSize,
      height: ifaceSize,
      x,
      y,
      sheetId: childSheetId,
      ports: [
        {
          id: ifacePortId,
          label: port.label || port.id,
          side: oppositePortSide(port.side),
          offset: 0.5,
          electricalType: 'terminal',
        },
      ],
      meta: {
        sheetInterface: true,
        interfacePortId: port.id,
        parentDeviceId: nextParent.id,
      },
    }
    nextDoc.devices.push(ifaceDevice)
    occupied.push({ x, y, width: ifaceSize, height: ifaceSize })
    created.push({
      deviceId: ifaceDeviceId,
      tag: ifaceTag,
      portId: ifacePortId,
      parentPortId: port.id,
    })
  }

  return {
    ok: true,
    document: nextDoc,
    created,
    existing: boundParentPorts.size,
    message: `已为 ${nextParent.tag} 在子图「${childSheetId}」补齐 ${created.length} 个接口节点：${created.map((item) => item.tag).join('、')}。`,
  }
}
