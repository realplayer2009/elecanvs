import { buildConnectivityGraph, type ElecanvsDocument } from '@elecanvs/ir'

export interface ElkPositionPinCluster {
  id: string
  deviceIds: string[]
  x: number
  y: number
  width: number
  height: number
}

export interface ElkPositionPinPlan {
  active: boolean
  pinnedDeviceIds: ReadonlySet<string>
  /** Devices and power buses that ELK is allowed to move. */
  layoutEntityIds: ReadonlySet<string>
  /** Frozen electrical components, expressed in their original canvas coordinates. */
  clusters: ElkPositionPinCluster[]
  /** Connected components of the free-only layout graph. */
  freeComponents: string[][]
}

export interface ElkPositionPinChild {
  id: string
  x?: number
  y?: number
  width?: number
  height?: number
  rotation?: number
}

export interface ElkPoint {
  x: number
  y: number
}

export interface ElkPositionPinResolveOptions {
  nodeSpacing: number
  offsetX: number
  offsetY: number
  gridSize: number
}

class UnionFind {
  private readonly parent = new Map<string, string>()

  add(id: string): void {
    if (!this.parent.has(id)) this.parent.set(id, id)
  }

  find(id: string): string {
    const parent = this.parent.get(id)
    if (parent === undefined || parent === id) return id
    const root = this.find(parent)
    this.parent.set(id, root)
    return root
  }

  union(a: string, b: string): void {
    const rootA = this.find(a)
    const rootB = this.find(b)
    if (rootA === rootB) return
    if (rootA < rootB) this.parent.set(rootB, rootA)
    else this.parent.set(rootA, rootB)
  }
}

function deviceBounds(device: ElecanvsDocument['devices'][number]) {
  const radians = (((device.rotation ?? 0) % 360) * Math.PI) / 180
  const width =
    Math.abs(Math.cos(radians)) * device.width + Math.abs(Math.sin(radians)) * device.height
  const height =
    Math.abs(Math.sin(radians)) * device.width + Math.abs(Math.cos(radians)) * device.height
  const centerX = device.x + device.width / 2
  const centerY = device.y + device.height / 2
  return { x: centerX - width / 2, y: centerY - height / 2, width, height }
}

/**
 * ELK layered does not guarantee that child x/y coordinates survive layout.
 * Pinned devices are therefore removed from the movable graph and grouped by
 * electrical connectivity. Their original bounds become immutable obstacles.
 */
export function planElkPositionPins(
  doc: ElecanvsDocument,
  pinnedDeviceIds: ReadonlySet<string>,
): ElkPositionPinPlan {
  const entityIds = [
    ...doc.devices.map((device) => device.id),
    ...(doc.powerBuses ?? []).map((bus) => bus.id),
  ]
  const layoutEntityIds = new Set(entityIds.filter((id) => !pinnedDeviceIds.has(id)))
  if (pinnedDeviceIds.size === 0) {
    return {
      active: false,
      pinnedDeviceIds,
      layoutEntityIds,
      clusters: [],
      freeComponents: [],
    }
  }

  const connectivity = buildConnectivityGraph(doc)
  const pinnedUnion = new UnionFind()
  const netOwner = new Map<string, string>()
  const pinnedDevices = doc.devices
    .filter((device) => pinnedDeviceIds.has(device.id))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  for (const device of pinnedDevices) {
    pinnedUnion.add(device.id)
    for (const port of device.ports) {
      const componentId = connectivity.portToComponentId[`${device.id}:${port.id}`]
      if (!componentId) continue
      const owner = netOwner.get(componentId)
      if (owner) pinnedUnion.union(owner, device.id)
      else netOwner.set(componentId, device.id)
    }
  }

  const grouped = new Map<string, ElecanvsDocument['devices']>()
  for (const device of pinnedDevices) {
    const root = pinnedUnion.find(device.id)
    const members = grouped.get(root) ?? []
    members.push(device)
    grouped.set(root, members)
  }
  const clusters = [...grouped.values()]
    .sort((a, b) => (a[0].id < b[0].id ? -1 : a[0].id > b[0].id ? 1 : 0))
    .map((members, index): ElkPositionPinCluster => {
      const bounds = members.map(deviceBounds)
      const x = Math.min(...bounds.map((bound) => bound.x))
      const y = Math.min(...bounds.map((bound) => bound.y))
      const right = Math.max(...bounds.map((bound) => bound.x + bound.width))
      const bottom = Math.max(...bounds.map((bound) => bound.y + bound.height))
      return {
        id: `position-pin-${index}`,
        deviceIds: members.map((device) => device.id),
        x,
        y,
        width: right - x,
        height: bottom - y,
      }
    })

  const freeUnion = new UnionFind()
  for (const id of layoutEntityIds) freeUnion.add(id)
  for (const wire of doc.wires) {
    if (!layoutEntityIds.has(wire.source.deviceId) || !layoutEntityIds.has(wire.target.deviceId))
      continue
    freeUnion.union(wire.source.deviceId, wire.target.deviceId)
  }
  const freeGrouped = new Map<string, string[]>()
  for (const id of [...layoutEntityIds].sort()) {
    const root = freeUnion.find(id)
    const members = freeGrouped.get(root) ?? []
    members.push(id)
    freeGrouped.set(root, members)
  }

  return {
    active: true,
    pinnedDeviceIds,
    layoutEntityIds,
    clusters,
    freeComponents: [...freeGrouped.values()],
  }
}

interface Bounds {
  x: number
  y: number
  width: number
  height: number
}

function finite(value: number | undefined, fallback = 0): number {
  return value !== undefined && Number.isFinite(value) ? value : fallback
}

function childBounds(child: ElkPositionPinChild, x: number, y: number): Bounds {
  const width = Math.max(0, finite(child.width))
  const height = Math.max(0, finite(child.height))
  const radians = (finite(child.rotation) * Math.PI) / 180
  const rotatedWidth = Math.abs(Math.cos(radians)) * width + Math.abs(Math.sin(radians)) * height
  const rotatedHeight = Math.abs(Math.sin(radians)) * width + Math.abs(Math.cos(radians)) * height
  return {
    x: x + (width - rotatedWidth) / 2,
    y: y + (height - rotatedHeight) / 2,
    width: rotatedWidth,
    height: rotatedHeight,
  }
}

function unionBounds(bounds: Bounds[]): Bounds {
  const x = Math.min(...bounds.map((bound) => bound.x))
  const y = Math.min(...bounds.map((bound) => bound.y))
  const right = Math.max(...bounds.map((bound) => bound.x + bound.width))
  const bottom = Math.max(...bounds.map((bound) => bound.y + bound.height))
  return { x, y, width: right - x, height: bottom - y }
}

function overlaps(a: Bounds, b: Bounds, clearance: number): boolean {
  const epsilon = 1e-7
  return (
    a.x < b.x + b.width + clearance - epsilon &&
    a.x + a.width + clearance > b.x + epsilon &&
    a.y < b.y + b.height + clearance - epsilon &&
    a.y + a.height + clearance > b.y + epsilon
  )
}

/**
 * Translate each free ELK component as a rigid unit until it clears every
 * frozen component. Translation (rather than restoring individual pinned
 * nodes) preserves ELK's spacing guarantee even though layered ignores x/y.
 */
export function resolveElkPositionPinPositions(
  children: readonly ElkPositionPinChild[],
  plan: ElkPositionPinPlan,
  options: ElkPositionPinResolveOptions,
): { positions: Map<string, ElkPoint>; translations: Map<string, ElkPoint> } {
  const positions = new Map<string, ElkPoint>()
  const translations = new Map<string, ElkPoint>()
  const snap = (value: number, offset: number) =>
    Math.round((value + offset) / options.gridSize) * options.gridSize
  if (!plan.active) {
    for (const child of children) {
      positions.set(child.id, {
        x: snap(finite(child.x), options.offsetX),
        y: snap(finite(child.y), options.offsetY),
      })
    }
    return { positions, translations }
  }

  const byId = new Map(children.map((child) => [child.id, child]))
  const clearance = Math.max(options.nodeSpacing, options.gridSize * 2, 24)
  const placed: Bounds[] = []
  for (const componentIds of plan.freeComponents) {
    const component = componentIds
      .map((id) => byId.get(id))
      .filter((child): child is ElkPositionPinChild => Boolean(child))
    if (component.length !== componentIds.length) {
      throw new Error('ELK omitted a device from a free layout component')
    }
    const rawBounds = unionBounds(
      component.map((child) => childBounds(child, finite(child.x), finite(child.y))),
    )
    const desired = {
      x: snap(rawBounds.x, options.offsetX),
      y: snap(rawBounds.y, options.offsetY),
    }
    const candidateTranslations: ElkPoint[] = [
      { x: desired.x - rawBounds.x, y: desired.y - rawBounds.y },
    ]
    for (const obstacle of [...plan.clusters, ...placed]) {
      candidateTranslations.push(
        { x: obstacle.x + obstacle.width + clearance - rawBounds.x, y: obstacle.y - rawBounds.y },
        { x: obstacle.x - rawBounds.width - clearance - rawBounds.x, y: obstacle.y - rawBounds.y },
        { x: obstacle.x - rawBounds.x, y: obstacle.y + obstacle.height + clearance - rawBounds.y },
        { x: obstacle.x - rawBounds.x, y: obstacle.y - rawBounds.height - clearance - rawBounds.y },
      )
    }
    const all = [...plan.clusters, ...placed]
    if (all.length > 0) {
      const right = Math.max(...all.map((bound) => bound.x + bound.width)) + clearance
      const left = Math.min(...all.map((bound) => bound.x)) - rawBounds.width - clearance
      const bottom = Math.max(...all.map((bound) => bound.y + bound.height)) + clearance
      const top = Math.min(...all.map((bound) => bound.y)) - rawBounds.height - clearance
      candidateTranslations.push(
        { x: right - rawBounds.x, y: desired.y - rawBounds.y },
        { x: left - rawBounds.x, y: desired.y - rawBounds.y },
        { x: desired.x - rawBounds.x, y: bottom - rawBounds.y },
        { x: desired.x - rawBounds.x, y: top - rawBounds.y },
      )
    }

    let winner: { positions: Map<string, ElkPoint>; bounds: Bounds; distance: number } | undefined
    for (const translation of candidateTranslations) {
      const candidate = new Map<string, ElkPoint>()
      for (const child of component) {
        candidate.set(child.id, {
          x: snap(finite(child.x) + translation.x, options.offsetX),
          y: snap(finite(child.y) + translation.y, options.offsetY),
        })
      }
      const bounds = unionBounds(
        component.map((child) => {
          const position = candidate.get(child.id)!
          return childBounds(child, position.x, position.y)
        }),
      )
      if ([...plan.clusters, ...placed].some((obstacle) => overlaps(bounds, obstacle, clearance)))
        continue
      const distance = (bounds.x - desired.x) ** 2 + (bounds.y - desired.y) ** 2
      if (
        !winner ||
        distance < winner.distance - 1e-7 ||
        (Math.abs(distance - winner.distance) <= 1e-7 &&
          (bounds.y < winner.bounds.y ||
            (bounds.y === winner.bounds.y && bounds.x < winner.bounds.x)))
      ) {
        winner = { positions: candidate, bounds, distance }
      }
    }
    // The global right-of-all candidate is always collision-free; this is a
    // defensive fallback for malformed geometry rather than a normal path.
    if (!winner) throw new Error('Unable to place free layout component around pinned devices')
    for (const [id, position] of winner.positions) {
      const raw = byId.get(id)!
      positions.set(id, position)
      translations.set(id, { x: position.x - finite(raw.x), y: position.y - finite(raw.y) })
    }
    placed.push(winner.bounds)
  }
  return { positions, translations }
}
