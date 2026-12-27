import { describe, expect, it } from 'vitest'
import type { Device, ElecanvsDocument } from '@elecanvs/ir'
import { getDeviceLabelOffset, getDeviceLabelRect } from './deviceLabelGeometry.js'
import {
  resolveLabelAvoidance,
  sampleRoutePoints,
  stripAutoLabelOffsets,
} from './labelAvoidance.js'

function device(overrides: Partial<Device> = {}): Device {
  return {
    id: 'd1',
    tag: 'K1',
    symbolId: 'coil',
    name: 'Coil',
    category: 'relay',
    width: 60,
    height: 40,
    x: 100,
    y: 100,
    ports: [],
    ...overrides,
  }
}

function doc(devices: Device[]): ElecanvsDocument {
  return {
    schemaVersion: '0.1.0',
    id: 'label-avoidance-test',
    title: 'label avoidance',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    metadata: {},
    devices,
    nets: [],
    wires: [],
    harnesses: [],
  }
}

describe('sampleRoutePoints', () => {
  it('samples every segment at the requested step and keeps the vertices', () => {
    const points = sampleRoutePoints(
      [
        {
          id: 'w1',
          points: [
            { x: 0, y: 0 },
            { x: 10, y: 0 },
            { x: 10, y: 10 },
          ],
        },
        { id: 'w2', points: [] },
      ],
      2,
    )
    expect(points).toHaveLength(11)
    expect(points[0]).toEqual({ x: 0, y: 0 })
    expect(points[5]).toEqual({ x: 10, y: 0 })
    expect(points[10]).toEqual({ x: 10, y: 10 })
  })
})

describe('resolveLabelAvoidance', () => {
  it('moves a label crossed by a wire and stores the offset in *LabelAutoDx/Dy', () => {
    const original = device()
    const tagBefore = getDeviceLabelRect(original, 'tag')
    const routes = [
      {
        id: 'w1',
        points: [
          { x: 130, y: 40 },
          { x: 130, y: 120 },
        ],
      },
    ]
    const outcome = resolveLabelAvoidance(doc([original]), routes)
    expect(outcome.moved).toBe(1)
    expect(outcome.remainingHits).toBe(0)
    const updated = outcome.devices[0]
    expect(updated).not.toBe(original)
    expect(updated.meta?.tagLabelAutoDx).toBeTypeOf('number')
    expect(updated.meta?.tagLabelAutoDy).toBeTypeOf('number')
    // Device geometry itself is untouched.
    expect(updated.x).toBe(original.x)
    expect(updated.y).toBe(original.y)
    const tagAfter = getDeviceLabelRect(updated, 'tag')
    expect(tagAfter).not.toEqual(tagBefore)
    expect(getDeviceLabelOffset(updated, 'tag')).toEqual({
      dx: updated.meta?.tagLabelAutoDx,
      dy: updated.meta?.tagLabelAutoDy,
    })
    // The moved label must not cover the wire any more (with the 2px margin).
    for (const p of sampleRoutePoints(routes, 2)) {
      const inside =
        p.x > tagAfter.x - 2 &&
        p.x < tagAfter.x + tagAfter.width + 2 &&
        p.y > tagAfter.y - 2 &&
        p.y < tagAfter.y + tagAfter.height + 2
      expect(inside).toBe(false)
    }
  })

  it('leaves labels alone when no wire crosses them', () => {
    const original = device()
    const outcome = resolveLabelAvoidance(doc([original]), [
      {
        id: 'w1',
        points: [
          { x: 500, y: 500 },
          { x: 500, y: 600 },
        ],
      },
    ])
    expect(outcome.moved).toBe(0)
    expect(outcome.remainingHits).toBe(0)
    expect(outcome.devices[0]).toBe(original)
    expect(outcome.devices[0].meta).toBeUndefined()
  })

  it('never moves a label the user placed by hand', () => {
    const original = device({ meta: { tagLabelDx: 0, tagLabelDy: -34 } })
    const outcome = resolveLabelAvoidance(doc([original]), [
      {
        id: 'w1',
        points: [
          { x: 130, y: 40 },
          { x: 130, y: 120 },
        ],
      },
    ])
    expect(outcome.moved).toBe(0)
    expect(outcome.manualSkipped).toBe(1)
    expect(outcome.remainingHits).toBe(1)
    expect(outcome.devices[0]).toBe(original)
  })

  it('keeps the moved label clear of device bodies and other labels', () => {
    const target = device()
    const neighbour = device({ id: 'd2', x: 180, y: 100 })
    const routes = [
      {
        id: 'w1',
        points: [
          { x: 130, y: 40 },
          { x: 130, y: 120 },
        ],
      },
    ]
    const outcome = resolveLabelAvoidance(doc([target, neighbour]), routes)
    expect(outcome.moved).toBe(1)
    const moved = outcome.devices[0]
    const rect = getDeviceLabelRect(moved, 'tag')
    for (const other of outcome.devices) {
      const body = { x: other.x, y: other.y, width: other.width, height: other.height }
      const overlap =
        rect.x < body.x + body.width &&
        rect.x + rect.width > body.x &&
        rect.y < body.y + body.height &&
        rect.y + rect.height > body.y
      expect(overlap).toBe(false)
    }
    const neighbourName = getDeviceLabelRect(neighbour, 'name')
    const overlapsName =
      rect.x < neighbourName.x + neighbourName.width &&
      rect.x + rect.width > neighbourName.x &&
      rect.y < neighbourName.y + neighbourName.height &&
      rect.y + rect.height > neighbourName.y
    expect(overlapsName).toBe(false)
  })

  it('falls back to the wider window only when the primary window is completely blocked', () => {
    const original = device()
    // Block the entire primary ±120×±70 window around the tag label (default y=66..86)
    // with dense horizontal wires while leaving space just outside (y < -40).
    const routes = []
    for (let y = -30; y <= 200; y += 4) {
      routes.push({
        id: `h${y}`,
        points: [
          { x: -100, y },
          { x: 400, y },
        ],
      })
    }
    const outcome = resolveLabelAvoidance(doc([original]), routes)
    expect(outcome.moved).toBeGreaterThanOrEqual(1)
    expect(outcome.remainingHits).toBe(0)
    const moved = outcome.devices[0]
    expect(Math.abs(Number(moved.meta?.tagLabelAutoDy ?? 0))).toBeGreaterThan(70)
  })

  it('leaves a label in place when no candidate position within range is free', () => {
    // A dense grid of horizontal wires covers both the primary and fallback search ranges.
    const original = device()
    const routes = []
    for (let y = -220; y <= 420; y += 4) {
      routes.push({
        id: `h${y}`,
        points: [
          { x: -120, y },
          { x: 520, y },
        ],
      })
    }
    const outcome = resolveLabelAvoidance(doc([original]), routes)
    expect(outcome.moved).toBe(0)
    expect(outcome.devices[0]).toBe(original)
    expect(outcome.remainingHits).toBeGreaterThan(0)
  })
})

describe('auto label offset helpers', () => {
  it('prefers the manual offset over the automatic one', () => {
    const withAuto = device({ meta: { tagLabelAutoDx: 30, tagLabelAutoDy: -34 } })
    expect(getDeviceLabelOffset(withAuto, 'tag')).toEqual({ dx: 30, dy: -34 })
    const withBoth = device({
      meta: { tagLabelAutoDx: 30, tagLabelAutoDy: -34, tagLabelDx: 5, tagLabelDy: 6 },
    })
    expect(getDeviceLabelOffset(withBoth, 'tag')).toEqual({ dx: 5, dy: 6 })
  })

  it('strips automatic offsets without touching manual ones', () => {
    const withAuto = device({
      meta: { tagLabelAutoDx: 30, tagLabelAutoDy: -34, nameLabelDx: 1, nameLabelDy: 2 },
    })
    const stripped = stripAutoLabelOffsets(withAuto)
    expect(stripped.meta).toEqual({ nameLabelDx: 1, nameLabelDy: 2 })
    const plain = device()
    expect(stripAutoLabelOffsets(plain)).toBe(plain)
  })
})
