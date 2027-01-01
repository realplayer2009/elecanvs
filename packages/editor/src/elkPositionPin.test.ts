import { describe, expect, it } from 'vitest'
import type { Device, ElecanvsDocument } from '@elecanvs/ir'
import { planElkPositionPins, resolveElkPositionPinPositions } from './elkPositionPin'

function device(id: string, x: number, y: number): Device {
  return {
    id,
    tag: id,
    symbolId: 'terminal_block',
    name: id,
    category: 'terminal',
    x,
    y,
    width: 40,
    height: 40,
    ports: [
      { id: 'L', label: 'L', side: 'left', offset: 0.5, electricalType: 'generic', pinNumber: '1' },
      {
        id: 'R',
        label: 'R',
        side: 'right',
        offset: 0.5,
        electricalType: 'generic',
        pinNumber: '1',
      },
    ],
  }
}

function doc(devices: Device[], wires: ElecanvsDocument['wires'] = []): ElecanvsDocument {
  return {
    schemaVersion: '0.1.0',
    id: 'position-pin-test',
    title: 'position pin test',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    metadata: {},
    devices,
    wires,
    nets: [],
    groups: [],
    harnesses: [],
  }
}

function wire(id: string, from: string, to: string): ElecanvsDocument['wires'][number] {
  return {
    id,
    label: id,
    source: { deviceId: from, portId: 'R' },
    target: { deviceId: to, portId: 'L' },
    signalType: 'dc_control',
  }
}

describe('planElkPositionPins', () => {
  it('groups pinned devices on the same electrical net across a free intermediary', () => {
    const input = doc(
      [device('p1', 100, 200), device('free', 300, 400), device('p2', 500, 600)],
      [wire('w1', 'p1', 'free'), wire('w2', 'free', 'p2')],
    )

    const plan = planElkPositionPins(input, new Set(['p1', 'p2']))

    expect(plan.active).toBe(true)
    expect(plan.pinnedDeviceIds).toEqual(new Set(['p1', 'p2']))
    expect(plan.clusters).toEqual([
      { id: 'position-pin-0', deviceIds: ['p1', 'p2'], x: 100, y: 200, width: 440, height: 440 },
    ])
    expect(plan.layoutEntityIds).toEqual(new Set(['free']))
  })

  it('leaves the no-pin path inactive and keeps every entity movable', () => {
    const input = doc([device('a', 0, 0), device('b', 100, 0)], [wire('w', 'a', 'b')])

    const plan = planElkPositionPins(input, new Set())

    expect(plan).toMatchObject({ active: false, clusters: [], freeComponents: [] })
    expect(plan.layoutEntityIds).toEqual(new Set(['a', 'b']))
  })

  it('keeps electrically isolated pinned devices in separate obstacle clusters', () => {
    const input = doc([device('p1', 0, 0), device('p2', 200, 0)])

    const plan = planElkPositionPins(input, new Set(['p1', 'p2']))

    expect(plan.clusters).toEqual([
      { id: 'position-pin-0', deviceIds: ['p1'], x: 0, y: 0, width: 40, height: 40 },
      { id: 'position-pin-1', deviceIds: ['p2'], x: 200, y: 0, width: 40, height: 40 },
    ])
  })

  it('splits the free layout graph around pinned devices', () => {
    const input = doc(
      [device('p', 0, 0), device('f1', 100, 0), device('f2', 200, 0), device('f3', 300, 0)],
      [wire('w1', 'p', 'f1'), wire('w2', 'f1', 'f2')],
    )

    const plan = planElkPositionPins(input, new Set(['p']))

    expect(plan.freeComponents).toEqual([['f1', 'f2'], ['f3']])
  })
})

describe('resolveElkPositionPinPositions', () => {
  it('moves a free component away from an overlapping pinned obstacle', () => {
    const input = doc([device('p', 100, 100), device('f', 100, 100)])
    const plan = planElkPositionPins(input, new Set(['p']))

    const result = resolveElkPositionPinPositions(
      [{ id: 'f', x: 100, y: 100, width: 40, height: 40 }],
      plan,
      { nodeSpacing: 24, offsetX: 0, offsetY: 0, gridSize: 1 },
    )
    const position = result.positions.get('f')!

    expect(position).toBeDefined()
    expect(
      position.x >= 100 + 40 + 24 ||
        position.x + 40 + 24 <= 100 ||
        position.y >= 100 + 40 + 24 ||
        position.y + 40 + 24 <= 100,
    ).toBe(true)
    expect(result.positions.has('p')).toBe(false)
  })

  it('uses the rotated bounds of a free device when avoiding pinned obstacles', () => {
    const input = doc([device('p', 100, 100), device('f', 100, 100)])
    const plan = planElkPositionPins(input, new Set(['p']))

    const result = resolveElkPositionPinPositions(
      [{ id: 'f', x: 100, y: 100, width: 100, height: 20, rotation: 90 }],
      plan,
      { nodeSpacing: 24, offsetX: 0, offsetY: 0, gridSize: 1 },
    )
    const position = result.positions.get('f')!
    const rotated = { x: position.x + 40, y: position.y - 40, width: 20, height: 100 }
    const pinned = { x: 100, y: 100, width: 40, height: 40 }

    expect(
      rotated.x + rotated.width + 24 <= pinned.x ||
        pinned.x + pinned.width + 24 <= rotated.x ||
        rotated.y + rotated.height + 24 <= pinned.y ||
        pinned.y + pinned.height + 24 <= rotated.y,
    ).toBe(true)
  })

  it('translates a connected free component rigidly around a pinned obstacle', () => {
    const input = doc(
      [device('p', 0, 0), device('a', 100, 100), device('b', 200, 100)],
      [wire('ab', 'a', 'b')],
    )
    const plan = planElkPositionPins(input, new Set(['p']))
    const result = resolveElkPositionPinPositions(
      [
        { id: 'a', x: 100, y: 100, width: 40, height: 40 },
        { id: 'b', x: 200, y: 100, width: 40, height: 40 },
      ],
      plan,
      { nodeSpacing: 24, offsetX: 0, offsetY: 0, gridSize: 1 },
    )
    const a = result.positions.get('a')!
    const b = result.positions.get('b')!

    expect(b.x - a.x).toBe(100)
    expect(b.y - a.y).toBe(0)
    expect(result.translations.get('a')).toEqual(result.translations.get('b'))
  })

  it('keeps separate free components clear of each other and the pinned obstacle', () => {
    const input = doc([device('p', 100, 100), device('a', 100, 100), device('b', 100, 100)])
    const plan = planElkPositionPins(input, new Set(['p']))
    const result = resolveElkPositionPinPositions(
      [
        { id: 'a', x: 100, y: 100, width: 40, height: 40 },
        { id: 'b', x: 100, y: 100, width: 40, height: 40 },
      ],
      plan,
      { nodeSpacing: 24, offsetX: 0, offsetY: 0, gridSize: 1 },
    )
    const a = result.positions.get('a')!
    const b = result.positions.get('b')!
    const pinned = { x: 100, y: 100, width: 40, height: 40 }
    const aBounds = { ...a, width: 40, height: 40 }
    const bBounds = { ...b, width: 40, height: 40 }
    const clear = (left: typeof aBounds, right: typeof aBounds) =>
      left.x + 64 <= right.x ||
      right.x + 64 <= left.x ||
      left.y + 64 <= right.y ||
      right.y + 64 <= left.y

    expect(clear(aBounds, pinned)).toBe(true)
    expect(clear(bBounds, pinned)).toBe(true)
    expect(clear(aBounds, bBounds)).toBe(true)
  })

  it('keeps the original snapping path when no device is pinned', () => {
    const input = doc([device('a', 12, 18)])
    const plan = planElkPositionPins(input, new Set())
    const result = resolveElkPositionPinPositions(
      [{ id: 'a', x: 12, y: 18, width: 40, height: 40 }],
      plan,
      { nodeSpacing: 24, offsetX: 60, offsetY: 40, gridSize: 10 },
    )

    expect(result.positions.get('a')).toEqual({ x: 70, y: 60 })
    expect(result.translations.size).toBe(0)
  })

  it('fails safely instead of leaving an omitted free device at an overlapping position', () => {
    const input = doc([device('p', 100, 100), device('a', 100, 100), device('b', 100, 100)])
    const plan = planElkPositionPins(input, new Set(['p']))

    expect(() =>
      resolveElkPositionPinPositions([{ id: 'a', x: 100, y: 100, width: 40, height: 40 }], plan, {
        nodeSpacing: 24,
        offsetX: 0,
        offsetY: 0,
        gridSize: 1,
      }),
    ).toThrow('ELK omitted a device')
  })
})
