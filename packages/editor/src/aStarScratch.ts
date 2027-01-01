/**
 * Zero-dependency reusable A* scratch buffers, binary heap and sorted-axis
 * binary-search helpers shared by orthogonal wire routing.
 */

export interface HeapEntry {
  f: number
  state: number
}

export class MinHeap {
  private readonly items: HeapEntry[] = []

  get size(): number {
    return this.items.length
  }

  push(f: number, state: number): void {
    const items = this.items
    items.push({ f, state })
    let index = items.length - 1
    while (index > 0) {
      const parentIndex = (index - 1) >> 1
      if (items[parentIndex].f <= items[index].f) break
      const tmp = items[parentIndex]
      items[parentIndex] = items[index]
      items[index] = tmp
      index = parentIndex
    }
  }

  pop(): HeapEntry | undefined {
    const items = this.items
    if (items.length === 0) return undefined
    const top = items[0]
    const last = items.pop()
    if (last && items.length > 0) {
      items[0] = last
      let index = 0
      for (;;) {
        const left = index * 2 + 1
        const right = left + 1
        let smallest = index
        if (left < items.length && items[left].f < items[smallest].f) smallest = left
        if (right < items.length && items[right].f < items[smallest].f) smallest = right
        if (smallest === index) break
        const tmp = items[smallest]
        items[smallest] = items[index]
        items[index] = tmp
        index = smallest
      }
    }
    return top
  }
}

export function upperBound(values: number[], target: number): number {
  let low = 0
  let high = values.length
  while (low < high) {
    const middle = (low + high) >> 1
    if (values[middle] <= target) low = middle + 1
    else high = middle
  }
  return low
}

export function lowerBound(values: number[], target: number): number {
  let low = 0
  let high = values.length
  while (low < high) {
    const middle = (low + high) >> 1
    if (values[middle] < target) low = middle + 1
    else high = middle
  }
  return low
}

// Reusable generation-stamped A* scratch buffers eliminate megabytes of
// per-wire Float64Array / Int32Array allocations and fill() sweeps.
const MAX_SCRATCH_STATES = 60000 * 5
let scratchStamp = 1
let scratchStateStamp = new Uint32Array(0)
let scratchGScore = new Float64Array(0)
let scratchParent = new Int32Array(0)
let scratchClosed = new Uint32Array(0)

export function acquireAStarScratch(stateCount: number): {
  stamp: number
  stateStamp: Uint32Array
  gScore: Float64Array
  parent: Int32Array
  closed: Uint32Array
} {
  if (stateCount > scratchStateStamp.length && stateCount <= MAX_SCRATCH_STATES) {
    const capacity = Math.min(MAX_SCRATCH_STATES, Math.max(stateCount, 4096))
    scratchStateStamp = new Uint32Array(capacity)
    scratchGScore = new Float64Array(capacity)
    scratchParent = new Int32Array(capacity)
    scratchClosed = new Uint32Array(capacity)
    scratchStamp = 1
  }
  if (stateCount > scratchStateStamp.length) {
    return {
      stamp: 1,
      stateStamp: new Uint32Array(stateCount),
      gScore: new Float64Array(stateCount),
      parent: new Int32Array(stateCount),
      closed: new Uint32Array(stateCount),
    }
  }
  scratchStamp += 1
  if (scratchStamp >= 0xffffffff) {
    scratchStateStamp.fill(0)
    scratchClosed.fill(0)
    scratchStamp = 1
  }
  return {
    stamp: scratchStamp,
    stateStamp: scratchStateStamp,
    gScore: scratchGScore,
    parent: scratchParent,
    closed: scratchClosed,
  }
}

let scratchBlockedVerts = new Uint8Array(0)
let scratchHBlocked = new Uint8Array(0)
let scratchVBlocked = new Uint8Array(0)

export function acquireObstacleRaster(
  gridSize: number,
  hSize: number,
  vSize: number,
): { blockedVerts: Uint8Array; hBlocked: Uint8Array; vBlocked: Uint8Array } {
  if (gridSize > scratchBlockedVerts.length) scratchBlockedVerts = new Uint8Array(gridSize)
  if (hSize > scratchHBlocked.length) scratchHBlocked = new Uint8Array(hSize)
  if (vSize > scratchVBlocked.length) scratchVBlocked = new Uint8Array(vSize)
  scratchBlockedVerts.fill(0, 0, gridSize)
  scratchHBlocked.fill(0, 0, hSize)
  scratchVBlocked.fill(0, 0, vSize)
  return { blockedVerts: scratchBlockedVerts, hBlocked: scratchHBlocked, vBlocked: scratchVBlocked }
}
