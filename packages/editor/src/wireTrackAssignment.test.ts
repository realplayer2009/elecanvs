import { describe, expect, it } from 'vitest'
import type { Device, ElecanvsDocument, Wire } from '@elecanvs/ir'
import { assignWireTracks } from './wireTrackAssignment'

function device(id: string, x: number, y: number): Device {
  return {
    id,
    tag: id,
    symbolId: 'generic_component',
    name: id,
    category: 'generic',
    width: 20,
    height: 20,
    x,
    y,
    ports: [
      { id: 'out', label: 'out', side: 'right', offset: 0.5, electricalType: 'generic' },
      { id: 'in', label: 'in', side: 'left', offset: 0.5, electricalType: 'generic' },
    ],
  }
}

function horizontalWire(id: string, y: number, netId: string): Wire {
  return {
    id,
    label: `${id}@${y}`,
    source: { deviceId: `s-${id}`, portId: 'out' },
    target: { deviceId: `t-${id}`, portId: 'in' },
    signalType: 'generic',
    autoRouted: true,
    netId,
  }
}

function doc(
  wires: Wire[],
  devices: Device[] = [],
  metadata: ElecanvsDocument['metadata'] = {},
): ElecanvsDocument {
  return {
    schemaVersion: '0.1.0',
    id: 'tracks',
    title: 'tracks',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    metadata,
    devices,
    nets: Array.from(
      new Set(wires.map((wire) => wire.netId).filter((id): id is string => Boolean(id))),
    ).map((id) => ({
      id,
      name: id,
      signalType: 'generic' as const,
    })),
    wires,
    harnesses: [],
  }
}

describe('assignWireTracks', () => {
  it('separates two overlapping horizontal wires into distinct lanes', () => {
    const wires = [horizontalWire('a', 50, 'N1'), horizontalWire('b', 50, 'N2')]
    const paths = {
      a: [
        { x: 0, y: 50 },
        { x: 100, y: 50 },
      ],
      b: [
        { x: 0, y: 50 },
        { x: 100, y: 50 },
      ],
    }
    const result = assignWireTracks(doc(wires), { paths })
    const a = result.wires.find((wire) => wire.id === 'a')!
    const b = result.wires.find((wire) => wire.id === 'b')!
    const bLane = b.vertices?.find((point) => point.y !== 50)?.y
    expect(a.vertices ?? []).toEqual([])
    expect(bLane).toBeDefined()
    expect(bLane).toBe(66)
    expect(result.stats.movedSegments).toBe(1)
    expect(result.stats.separatedOverlaps).toBe(1)
    expect(result.stats.remainingOverlaps).toBe(0)
    expect(result.stats.affectedWireIds).toEqual(['b'])
  })

  it('keeps manual routes fixed while moving automatic wires around them', () => {
    const wires = [
      { ...horizontalWire('a', 50, 'N1'), manualRoute: true, vertices: [{ x: 50, y: 50 }] },
      horizontalWire('b', 50, 'N2'),
    ]
    const paths = {
      a: [
        { x: 0, y: 50 },
        { x: 50, y: 50 },
        { x: 100, y: 50 },
      ],
      b: [
        { x: 0, y: 50 },
        { x: 100, y: 50 },
      ],
    }
    const result = assignWireTracks(doc(wires), { paths })
    expect(result.wires.find((wire) => wire.id === 'a')).toBe(wires[0])
    expect(result.wires.find((wire) => wire.id === 'b')?.vertices).toContainEqual({ x: 0, y: 66 })
    expect(result.stats.affectedWireIds).toEqual(['b'])
    expect(result.stats.remainingOverlaps).toBe(0)
  })

  it('does not separate wires that belong to the same canonical network', () => {
    const wires = [horizontalWire('a', 50, 'N1'), horizontalWire('b', 50, 'N1')]
    const paths = {
      a: [
        { x: 0, y: 50 },
        { x: 100, y: 50 },
      ],
      b: [
        { x: 0, y: 50 },
        { x: 100, y: 50 },
      ],
    }
    const result = assignWireTracks(doc(wires), { paths })
    expect(result.wires).toEqual(wires)
    expect(result.stats.movedSegments).toBe(0)
    expect(result.stats.remainingOverlaps).toBe(0)
  })

  it('tries the next lane when the nearest lane crosses a device body', () => {
    const wires = [horizontalWire('a', 50, 'N1'), horizontalWire('b', 50, 'N2')]
    const paths = {
      a: [
        { x: 0, y: 50 },
        { x: 100, y: 50 },
      ],
      b: [
        { x: 0, y: 50 },
        { x: 100, y: 50 },
      ],
    }
    const result = assignWireTracks(doc(wires, [device('obstacle', 40, 60)]), { paths })
    const b = result.wires.find((wire) => wire.id === 'b')!
    expect(b.vertices).toContainEqual({ x: 0, y: 82 })
    expect(result.stats.remainingOverlaps).toBe(0)
  })

  it('ignores non-orthogonal paths and is deterministic', () => {
    const wires = [horizontalWire('a', 50, 'N1'), horizontalWire('b', 50, 'N2')]
    const paths = {
      a: [
        { x: 0, y: 50 },
        { x: 100, y: 50 },
      ],
      b: [
        { x: 0, y: 50 },
        { x: 60, y: 80 },
        { x: 100, y: 50 },
      ],
    }
    const first = assignWireTracks(doc(wires), { paths })
    const second = assignWireTracks(doc(wires), { paths })
    expect(first).toEqual(second)
    expect(first.wires).toEqual(wires)
    expect(first.stats.movedSegments).toBe(0)
  })

  it('reuses the minimum number of lanes for three staggered intervals', () => {
    const wires = [
      horizontalWire('a', 50, 'N1'),
      horizontalWire('b', 50, 'N2'),
      horizontalWire('c', 50, 'N3'),
    ]
    const paths = {
      a: [
        { x: 0, y: 50 },
        { x: 40, y: 50 },
      ],
      b: [
        { x: 30, y: 50 },
        { x: 70, y: 50 },
      ],
      c: [
        { x: 60, y: 50 },
        { x: 100, y: 50 },
      ],
    }
    const result = assignWireTracks(doc(wires), { paths })
    const lanes = result.wires.map(
      (wire) => wire.vertices?.find((point) => point.y !== 50)?.y ?? 50,
    )
    expect(new Set(lanes).size).toBe(2)
    expect(result.stats.movedSegments).toBe(1)
    expect(result.stats.remainingOverlaps).toBe(0)
  })

  it('uses three lanes when all three intervals mutually overlap', () => {
    const wires = [
      horizontalWire('a', 50, 'N1'),
      horizontalWire('b', 50, 'N2'),
      horizontalWire('c', 50, 'N3'),
    ]
    const paths = {
      a: [
        { x: 0, y: 50 },
        { x: 60, y: 50 },
      ],
      b: [
        { x: 40, y: 50 },
        { x: 100, y: 50 },
      ],
      c: [
        { x: 20, y: 50 },
        { x: 80, y: 50 },
      ],
    }
    const result = assignWireTracks(doc(wires), { paths })
    const lanes = result.wires.map(
      (wire) => wire.vertices?.find((point) => point.y !== 50)?.y ?? 50,
    )
    expect(new Set(lanes).size).toBe(3)
    expect(result.stats.remainingOverlaps).toBe(0)
  })

  it('keeps endpoint anchors and existing internal bends fixed', () => {
    const wire: Wire = {
      ...horizontalWire('a', 50, 'N1'),
      vertices: [
        { x: 20, y: 50 },
        { x: 80, y: 50 },
      ],
    }
    const path = [
      { x: 0, y: 50 },
      { x: 20, y: 50 },
      { x: 80, y: 50 },
      { x: 100, y: 50 },
    ]
    const paths = {
      a: path,
      b: [
        { x: 0, y: 50 },
        { x: 100, y: 50 },
      ],
    }
    const result = assignWireTracks(doc([wire, horizontalWire('b', 50, 'N2')]), { paths })
    const moved = result.wires[0]!
    expect(moved.source).toEqual(wire.source)
    expect(moved.target).toEqual(wire.target)
    expect(moved.vertices?.slice(0, 2)).toEqual(wire.vertices)
    expect(moved.vertices).toContainEqual({ x: 80, y: 50 })
    expect(moved.vertices).not.toContainEqual({ x: 0, y: 50 })
    expect(moved.vertices).not.toContainEqual({ x: 100, y: 50 })
    expect(paths.a).toEqual(path)
  })

  it('separates overlapping vertical segments as well', () => {
    const wires = [horizontalWire('a', 50, 'N1'), horizontalWire('b', 50, 'N2')]
    const paths = {
      a: [
        { x: 50, y: 0 },
        { x: 50, y: 100 },
      ],
      b: [
        { x: 50, y: 0 },
        { x: 50, y: 100 },
      ],
    }
    const result = assignWireTracks(doc(wires), { paths })
    expect(result.wires[1]?.vertices).toContainEqual({ x: 66, y: 0 })
    expect(result.stats.remainingOverlaps).toBe(0)
  })

  it('keeps the overlap when every candidate lane is blocked', () => {
    const wires = [horizontalWire('a', 50, 'N1'), horizontalWire('b', 50, 'N2')]
    const paths = {
      a: [
        { x: 0, y: 50 },
        { x: 100, y: 50 },
      ],
      b: [
        { x: 0, y: 50 },
        { x: 100, y: 50 },
      ],
    }
    const obstacle = { x: -10, y: 40, width: 120, height: 160 }
    const result = assignWireTracks(doc(wires), { paths, obstacles: [obstacle] })
    expect(result.wires).toEqual(wires)
    expect(result.stats.movedSegments).toBe(0)
    expect(result.stats.remainingOverlaps).toBe(1)
  })

  it.each([
    [undefined, {}, 16],
    [undefined, { wireSpacing: 24 }, 24],
    [8, { wireSpacing: 24 }, 8],
    [1000, {}, 64],
  ] as const)('resolves spacing %s with metadata %j to %i px', (spacing, metadata, expected) => {
    const wires = [horizontalWire('a', 50, 'N1'), horizontalWire('b', 50, 'N2')]
    const paths = {
      a: [
        { x: 0, y: 50 },
        { x: 100, y: 50 },
      ],
      b: [
        { x: 0, y: 50 },
        { x: 100, y: 50 },
      ],
    }
    const result = assignWireTracks(doc(wires, [], metadata), { paths, spacing })
    expect(result.wires[1]?.vertices).toContainEqual({ x: 0, y: 50 + expected })
  })

  it('clusters near-collinear segments within the configurable tolerance', () => {
    const wires = [horizontalWire('a', 50, 'N1'), horizontalWire('b', 50.5, 'N2')]
    const paths = {
      a: [
        { x: 0, y: 50 },
        { x: 100, y: 50 },
      ],
      b: [
        { x: 0, y: 50.5 },
        { x: 100, y: 50.5 },
      ],
    }
    const separated = assignWireTracks(doc(wires), { paths, tolerance: 0.5 })
    const untouched = assignWireTracks(doc(wires), { paths, tolerance: 0 })
    expect(separated.stats.remainingOverlaps).toBe(0)
    expect(untouched.wires).toEqual(wires)
    expect(untouched.stats.remainingOverlaps).toBe(0)
  })

  it('processes manualRoute wires without user vertices by default', () => {
    const wires = [
      { ...horizontalWire('a', 50, 'N1'), manualRoute: true },
      horizontalWire('b', 50, 'N2'),
    ]
    const paths = {
      a: [
        { x: 0, y: 50 },
        { x: 100, y: 50 },
      ],
      b: [
        { x: 0, y: 50 },
        { x: 100, y: 50 },
      ],
    }
    const result = assignWireTracks(doc(wires), { paths })
    expect(result.stats.remainingOverlaps).toBe(0)
    expect(result.wires[1]?.vertices).toBeDefined()
  })

  it('returns empty and single-segment inputs unchanged', () => {
    expect(assignWireTracks(doc([]))).toEqual({
      wires: [],
      stats: { movedSegments: 0, separatedOverlaps: 0, remainingOverlaps: 0, affectedWireIds: [] },
    })
    const wire = horizontalWire('a', 50, 'N1')
    const result = assignWireTracks(doc([wire]), {
      paths: {
        a: [
          { x: 0, y: 50 },
          { x: 100, y: 50 },
        ],
      },
    })
    expect(result.wires[0]).toBe(wire)
    expect(result.stats.movedSegments).toBe(0)
  })

  it('bounds work and lanes for graphs larger than the segment budget', () => {
    const wires = Array.from({ length: 2001 }, (_, index) =>
      horizontalWire(`w-${index}`, 50, `N-${index}`),
    )
    const paths = Object.fromEntries(
      wires.map((wire) => [
        wire.id,
        [
          { x: 0, y: 50 },
          { x: 100, y: 50 },
        ],
      ]),
    )
    const result = assignWireTracks(doc(wires), { paths, maxPasses: 1 })
    expect(result.wires).toHaveLength(2001)
    expect(result.stats.movedSegments).toBeLessThanOrEqual(64)
    expect(result.stats.remainingOverlaps).toBeGreaterThan(0)
  })
})
