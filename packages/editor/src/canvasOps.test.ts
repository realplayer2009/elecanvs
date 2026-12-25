import { describe, expect, it } from 'vitest'
import { alignRects, distributeRects, positionsEqual, type RectLike } from './canvasOps.js'

const rects: RectLike[] = [
  { id: 'a', x: 13, y: 27, width: 40, height: 20 },
  { id: 'b', x: 81, y: 63, width: 60, height: 30 },
  { id: 'c', x: 205, y: 12, width: 30, height: 50 },
]

describe('canvasOps alignRects', () => {
  it('aligns left/right/centerH without mutating the input', () => {
    const snapshot = structuredClone(rects)
    expect(alignRects(rects, 'left', 0).map((r) => r.x)).toEqual([13, 13, 13])
    expect(alignRects(rects, 'right', 0).map((r) => r.x)).toEqual([195, 175, 205])
    expect(alignRects(rects, 'centerH', 0).map((r) => r.x)).toEqual([104, 94, 109])
    expect(rects).toEqual(snapshot)
  })

  it('aligns top/middleV/bottom and keeps ids', () => {
    expect(alignRects(rects, 'top', 0).map((r) => r.y)).toEqual([12, 12, 12])
    expect(alignRects(rects, 'bottom', 0).map((r) => r.y)).toEqual([73, 63, 43])
    expect(alignRects(rects, 'middleV', 0).map((r) => r.y)).toEqual([43, 38, 28])
    expect(alignRects(rects, 'left', 0).map((r) => r.id)).toEqual(['a', 'b', 'c'])
  })

  it('returns a copy for fewer than two items', () => {
    const single = [rects[0]!]
    const result = alignRects(single, 'left', 0)
    expect(result).toEqual(single)
    expect(result).not.toBe(single)
  })
})

describe('canvasOps distributeRects', () => {
  it('anchors outer edges and equalizes horizontal gaps', () => {
    const result = distributeRects(rects, 'h', 0)
    expect(result[0]!.x).toBe(13)
    expect(result[2]!.x).toBe(205)
    // span 222, total widths 130, gap 46 → middle starts at 13+40+46=99
    expect(result[1]!.x).toBe(99)
  })

  it('equalizes vertical gaps and keeps original array order', () => {
    const result = distributeRects(rects, 'v', 0)
    expect(result.map((r) => r.id)).toEqual(['a', 'b', 'c'])
    // Vertical order is c(12,h50) → a(27,h20) → b(63,h30); only the middle moves.
    expect(result[0]!.y).toBe(53)
    expect(result[2]!.y).toBe(12)
    expect(result[1]!.y).toBe(63)
  })

  it('returns unchanged copies for fewer than three items', () => {
    const two = rects.slice(0, 2)
    const result = distributeRects(two, 'h', 0)
    expect(result).toEqual(two)
    expect(result).not.toBe(two)
  })
})

describe('canvasOps positionsEqual', () => {
  it('detects moved, missing and added entities by id', () => {
    const before = [
      { id: 'a', x: 1, y: 2 },
      { id: 'b', x: 3, y: 4 },
    ]
    expect(positionsEqual(before, structuredClone(before))).toBe(true)
    expect(
      positionsEqual(before, [
        { id: 'a', x: 1, y: 2 },
        { id: 'b', x: 3, y: 5 },
      ]),
    ).toBe(false)
    expect(positionsEqual(before, before.slice(0, 1))).toBe(false)
    expect(positionsEqual(before, [...before, { id: 'c', x: 0, y: 0 }])).toBe(false)
  })
})
