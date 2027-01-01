import { describe, expect, it } from 'vitest'
import { countRouteCrossings, scoreRouteLayout, scoreRoutes } from './elkRouteScore'

describe('ELK route layout score', () => {
  it('keeps the legacy scoreRoutes return shape', () => {
    expect(scoreRoutes([])).toEqual({ crossings: 0, overlap: 0 })
  })

  it('prefers a layout near the requested aspect ratio', () => {
    const balanced = scoreRouteLayout([], { width: 1600, height: 1000 }, 1.6)
    const tooWide = scoreRouteLayout([], { width: 4000, height: 1000 }, 1.6)

    expect(balanced.aspectRatioPenalty).toBeCloseTo(0, 10)
    expect(tooWide.aspectRatioPenalty).toBeGreaterThan(0)
    expect(balanced.total).toBeLessThan(tooWide.total)
  })

  it('uses the documented bounded span and compactness penalties', () => {
    const score = scoreRouteLayout(
      [],
      { width: 4000, height: 1000, nodeCount: 1, nodeArea: 10_000 },
      4,
    )

    expect(score.aspectRatioPenalty).toBeCloseTo(0, 10)
    expect(score.compactnessPenalty).toBeCloseTo((0.3 - 10_000 / 4_000_000) * 0.1, 10)
    expect(score.spanPenalty).toBeCloseTo(Math.log2(10) * 0.04, 10)
    expect(score.total).toBeCloseTo(score.compactnessPenalty + score.spanPenalty, 10)
  })

  it('caps the combined geometry penalty below one crossing even for extreme bounds', () => {
    const score = scoreRouteLayout(
      [],
      { width: 1_000_000_000, height: 1, nodeCount: 1, nodeArea: 0 },
      0.4,
    )

    expect(score.aspectRatioPenalty).toBe(0.5)
    expect(score.compactnessPenalty).toBeCloseTo(0.03, 10)
    expect(score.spanPenalty).toBe(0.2)
    expect(score.total).toBeCloseTo(0.73, 10)
    expect(score.total).toBeLessThan(1)
  })

  it('keeps crossings dominant while adding deterministic geometry terms', () => {
    const edges = [
      { id: 'a', sections: [{ startPoint: { x: 0, y: 5 }, endPoint: { x: 10, y: 5 } }] },
      { id: 'b', sections: [{ startPoint: { x: 5, y: 0 }, endPoint: { x: 5, y: 10 } }] },
    ]
    const score = scoreRouteLayout(edges, { width: 1600, height: 1000 }, 1.6)

    expect(countRouteCrossings(edges)).toBe(1)
    expect(score.total).toBe(1)
    const sparse = scoreRouteLayout(
      edges,
      { width: 4000, height: 1000, nodeCount: 2, nodeArea: 100 },
      1.6,
    )
    expect(sparse.total).toBeGreaterThan(1)
    expect(sparse.total).toBeLessThan(2)
  })
})
