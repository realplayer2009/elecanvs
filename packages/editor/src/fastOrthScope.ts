/**
 * Zero-dependency obstacle snapshot scoping for `elecanvs-fast-orth`.
 *
 * Kept separate from `wireRouter.ts` so `deferredRender.ts` and pure-Node unit
 * tests do not need to import `@antv/x6`'s `routerRegistry`.
 */

export interface FastOrthObstacleBox {
  x1: number
  y1: number
  x2: number
  y2: number
}

export interface FastOrthObstacleNodeLike {
  id: string
  shape?: string
  isVisible?: () => boolean
  getBBox: () => { x: number; y: number; width: number; height: number }
}

export interface FastOrthRawNodeBox {
  id: string
  shape: string
  x: number
  y: number
  width: number
  height: number
}

interface FastOrthObstacleScope {
  rawNodes: FastOrthRawNodeBox[] | null
  cached: Array<{
    padding: number
    excludeNodes: string[]
    excludeShapes: string[]
    boxes: FastOrthObstacleBox[]
  }>
}

const fastOrthObstacleScopes = new WeakMap<object, FastOrthObstacleScope[]>()

/**
 * Scope obstacle collection across a batch of edge routes against a static
 * graph snapshot (for example one X6 `flushJobsSync()` drain). Inside the
 * scope, node bboxes are read once instead of once per edge, turning
 * O(edges * nodes) into O(nodes + edges).
 */
export function withFastOrthObstacleScope<T>(graph: unknown, fn: () => T): T {
  if (!graph || typeof graph !== 'object') return fn()
  let stack = fastOrthObstacleScopes.get(graph)
  if (!stack) {
    stack = []
    fastOrthObstacleScopes.set(graph, stack)
  }
  const scope: FastOrthObstacleScope = { rawNodes: null, cached: [] }
  stack.push(scope)
  try {
    return fn()
  } finally {
    stack.pop()
    if (stack.length === 0) fastOrthObstacleScopes.delete(graph)
  }
}

function sameStringArray(a: readonly string[], b: readonly string[]): boolean {
  if (a === b) return true
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false
  }
  return true
}

/**
 * Return cached obstacle boxes for the active scope on `graph`, or `null` when
 * no scope is active (callers should fall back to collecting directly).
 */
export function getScopedFastOrthObstacleBoxes(
  graph: { getNodes?: () => FastOrthObstacleNodeLike[] } | undefined,
  options: { excludeNodes: string[]; excludeShapes: string[]; padding: number },
): FastOrthObstacleBox[] | null {
  const stack = graph && typeof graph === 'object' ? fastOrthObstacleScopes.get(graph) : undefined
  const scope = stack && stack.length > 0 ? stack[stack.length - 1] : undefined
  if (!scope) return null

  for (const entry of scope.cached) {
    if (
      entry.padding === options.padding &&
      sameStringArray(entry.excludeNodes, options.excludeNodes) &&
      sameStringArray(entry.excludeShapes, options.excludeShapes)
    ) {
      return entry.boxes
    }
  }

  if (!scope.rawNodes) {
    const raw: FastOrthRawNodeBox[] = []
    const nodes = graph?.getNodes?.() ?? []
    for (const node of nodes) {
      if (typeof node.isVisible === 'function' && !node.isVisible()) continue
      const bbox = node.getBBox()
      if (!bbox || bbox.width <= 0 || bbox.height <= 0) continue
      if (
        ![bbox.x, bbox.y, bbox.width, bbox.height].every(
          (coordinate) => typeof coordinate === 'number' && Number.isFinite(coordinate),
        )
      ) {
        continue
      }
      raw.push({
        id: node.id,
        shape: node.shape ?? '',
        x: bbox.x,
        y: bbox.y,
        width: bbox.width,
        height: bbox.height,
      })
    }
    scope.rawNodes = raw
  }

  const excludeSet = new Set(options.excludeNodes)
  const excludeShapesSet = new Set(options.excludeShapes)
  const padding = options.padding
  const boxes: FastOrthObstacleBox[] = []
  for (const node of scope.rawNodes) {
    if (excludeSet.has(node.id)) continue
    if (node.shape && excludeShapesSet.has(node.shape)) continue
    boxes.push({
      x1: node.x - padding,
      y1: node.y - padding,
      x2: node.x + node.width + padding,
      y2: node.y + node.height + padding,
    })
  }
  // Keep the per-scope cache bounded for pathological mixed-option renders.
  if (scope.cached.length >= 16) scope.cached.shift()
  scope.cached.push({
    padding,
    excludeNodes: options.excludeNodes,
    excludeShapes: options.excludeShapes,
    boxes,
  })
  return boxes
}
