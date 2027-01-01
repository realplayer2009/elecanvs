import { describe, expect, it, vi } from 'vitest'
import {
  getScopedFastOrthObstacleBoxes,
  withFastOrthObstacleScope,
  type FastOrthObstacleNodeLike,
} from './fastOrthScope.js'

describe('withFastOrthObstacleScope', () => {
  it('returns null when no scope is active', () => {
    const graph = { getNodes: () => [] }
    expect(
      getScopedFastOrthObstacleBoxes(graph, { excludeNodes: [], excludeShapes: [], padding: 2 }),
    ).toBeNull()
  })

  it('scans node bboxes once per scope and reuses cached boxes for equal options', () => {
    const getBBoxA = vi.fn(() => ({ x: 10, y: 20, width: 40, height: 30 }))
    const getBBoxLabel = vi.fn(() => ({ x: 10, y: 0, width: 20, height: 10 }))
    const nodes: FastOrthObstacleNodeLike[] = [
      { id: 'd1', shape: 'image', getBBox: getBBoxA },
      { id: 'd1__label', shape: 'rect', getBBox: getBBoxLabel },
    ]
    const graph = { getNodes: vi.fn(() => nodes) }

    withFastOrthObstacleScope(graph, () => {
      const first = getScopedFastOrthObstacleBoxes(graph, {
        excludeNodes: ['d1__label'],
        excludeShapes: [],
        padding: 7,
      })
      // Cloned excludeNodes array with identical content must still hit cache.
      const second = getScopedFastOrthObstacleBoxes(graph, {
        excludeNodes: ['d1__label'],
        excludeShapes: [],
        padding: 7,
      })
      expect(first).toEqual([{ x1: 3, y1: 13, x2: 57, y2: 57 }])
      expect(second).toBe(first)
      expect(graph.getNodes).toHaveBeenCalledTimes(1)
      expect(getBBoxA).toHaveBeenCalledTimes(1)
      expect(getBBoxLabel).toHaveBeenCalledTimes(1)

      // Different padding reuses rawNodes without re-reading bboxes.
      const padded = getScopedFastOrthObstacleBoxes(graph, {
        excludeNodes: ['d1__label'],
        excludeShapes: [],
        padding: 2,
      })
      expect(padded).toEqual([{ x1: 8, y1: 18, x2: 52, y2: 52 }])
      expect(graph.getNodes).toHaveBeenCalledTimes(1)
      expect(getBBoxA).toHaveBeenCalledTimes(1)
    })

    // Scope is cleared on exit so later edits always observe fresh geometry.
    expect(
      getScopedFastOrthObstacleBoxes(graph, {
        excludeNodes: ['d1__label'],
        excludeShapes: [],
        padding: 7,
      }),
    ).toBeNull()
  })

  it('isolates nested scopes and cleans up on thrown errors', () => {
    let x = 0
    const graph = {
      getNodes: () => [{ id: 'd1', getBBox: () => ({ x, y: 0, width: 10, height: 10 }) }],
    }
    expect(() =>
      withFastOrthObstacleScope(graph, () => {
        const outer = getScopedFastOrthObstacleBoxes(graph, {
          excludeNodes: [],
          excludeShapes: [],
          padding: 0,
        })
        expect(outer).toEqual([{ x1: 0, y1: 0, x2: 10, y2: 10 }])
        x = 50
        withFastOrthObstacleScope(graph, () => {
          const inner = getScopedFastOrthObstacleBoxes(graph, {
            excludeNodes: [],
            excludeShapes: [],
            padding: 0,
          })
          expect(inner).toEqual([{ x1: 50, y1: 0, x2: 60, y2: 10 }])
        })
        throw new Error('boom')
      }),
    ).toThrow('boom')
    expect(
      getScopedFastOrthObstacleBoxes(graph, { excludeNodes: [], excludeShapes: [], padding: 0 }),
    ).toBeNull()
  })
})
