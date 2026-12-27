import type { Wire } from '@elecanvs/ir'

/**
 * Clear ELK-generated orthogonal trunk routes attached to any moved, resized or
 * rotated entity so the wire immediately falls back to orthogonal `manhattan`
 * routing instead of turning diagonal.
 *
 * When `preservePairsWhereBothMoved` is true (e.g. a multi-selection or combo
 * drag translating both endpoints by the same delta), wires whose source and
 * target both moved keep their translated vertices intact.
 *
 * Returns the original array reference when nothing changes.
 */
export function clearAutoRoutedWiresForDevices(
  wires: Wire[],
  movedEntityIds: ReadonlySet<string>,
  options?: { preservePairsWhereBothMoved?: boolean },
): Wire[] {
  if (movedEntityIds.size === 0) return wires
  const preservePairs = Boolean(options?.preservePairsWhereBothMoved)
  let changed = false
  const next = wires.map((wire) => {
    if (!wire.autoRouted) return wire
    const sourceMoved = movedEntityIds.has(wire.source.deviceId)
    const targetMoved = movedEntityIds.has(wire.target.deviceId)
    if (!sourceMoved && !targetMoved) return wire
    if (preservePairs && sourceMoved && targetMoved) return wire
    changed = true
    return {
      ...wire,
      autoRouted: undefined,
      vertices: undefined,
    }
  })
  return changed ? next : wires
}
