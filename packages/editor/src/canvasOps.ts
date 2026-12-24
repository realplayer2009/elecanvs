/**
 * Pure geometry helpers for aligning and distributing selected diagram nodes.
 * They operate on plain rectangles so they can be unit-tested and reused by
 * both the canvas toolbar and keyboard shortcuts.
 */

export type AlignMode = 'left' | 'centerH' | 'right' | 'top' | 'middleV' | 'bottom'
export type DistributeAxis = 'h' | 'v'

export interface RectLike {
  id: string
  x: number
  y: number
  width: number
  height: number
}

function snapValue(value: number, snap: number): number {
  if (snap <= 0) return Math.round(value)
  return Math.round(value / snap) * snap
}

/**
 * Align the given rectangles. Horizontal modes share the bounding box's left /
 * centre / right edge; vertical modes share top / middle / bottom. The result
 * keeps the input order and never mutates the input array.
 */
export function alignRects<T extends RectLike>(
  items: readonly T[],
  mode: AlignMode,
  snap = 10,
): T[] {
  if (items.length < 2) return [...items]
  const minX = Math.min(...items.map((r) => r.x))
  const maxX = Math.max(...items.map((r) => r.x + r.width))
  const minY = Math.min(...items.map((r) => r.y))
  const maxY = Math.max(...items.map((r) => r.y + r.height))
  return items.map((rect) => {
    switch (mode) {
      case 'left':
        return { ...rect, x: snapValue(minX, snap) }
      case 'right':
        return { ...rect, x: snapValue(maxX - rect.width, snap) }
      case 'centerH':
        return { ...rect, x: snapValue(minX + (maxX - minX - rect.width) / 2, snap) }
      case 'top':
        return { ...rect, y: snapValue(minY, snap) }
      case 'bottom':
        return { ...rect, y: snapValue(maxY - rect.height, snap) }
      case 'middleV':
        return { ...rect, y: snapValue(minY + (maxY - minY - rect.height) / 2, snap) }
      default:
        return rect
    }
  })
}

/**
 * Evenly distribute rectangles along one axis. The outermost two rectangles
 * stay anchored (by their outer edges) and the inner gaps become equal.
 * Fewer than three rectangles are returned unchanged.
 */
export function distributeRects<T extends RectLike>(
  items: readonly T[],
  axis: DistributeAxis,
  snap = 10,
): T[] {
  if (items.length < 3) return [...items]
  const pos = (r: RectLike) => (axis === 'h' ? r.x : r.y)
  const size = (r: RectLike) => (axis === 'h' ? r.width : r.height)
  const indexed = items.map((rect, index) => ({ rect, index }))
  const sorted = [...indexed].sort((a, b) => pos(a.rect) - pos(b.rect) || a.index - b.index)
  const first = sorted[0]!.rect
  const last = sorted[sorted.length - 1]!.rect
  const span = pos(last) + size(last) - pos(first)
  const totalSize = sorted.reduce((sum, { rect }) => sum + size(rect), 0)
  const gap = (span - totalSize) / (sorted.length - 1)
  let cursor = pos(first) + size(first) + gap
  const moved = new Map<number, T>()
  sorted.forEach(({ rect, index }, order) => {
    if (order === 0 || order === sorted.length - 1) return
    const value = snapValue(cursor, snap)
    moved.set(index, { ...rect, [axis === 'h' ? 'x' : 'y']: value })
    cursor += size(rect) + gap
  })
  return items.map((rect, index) => moved.get(index) ?? rect)
}

/** Result of applying a computed position back to an Elecanvs entity list. */
export interface PositionedEntity {
  id: string
  x: number
  y: number
}

export function positionsEqual(
  before: readonly PositionedEntity[],
  after: readonly PositionedEntity[],
): boolean {
  if (before.length !== after.length) return false
  const map = new Map(before.map((e) => [e.id, e]))
  return after.every((e) => {
    const prev = map.get(e.id)
    return !prev || (prev.x === e.x && prev.y === e.y)
  })
}
