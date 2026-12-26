import { describe, expect, it } from 'vitest'
import { ELECANVS_SCHEMA_VERSION } from '@elecanvs/ir'
import type { Device, DevicePort, ElecanvsDocument, GroupBox, PowerBus, Wire } from '@elecanvs/ir'
import {
  COMBO_COLOR,
  COMBO_PADDING,
  computeComboBounds,
  createComboGroup,
  expandComboSelectionIds,
  findComboForCell,
  getComboMemberDevices,
  getComboMemberWires,
  getDevicePortPoint,
  getDeviceVisualBounds,
  getWireEndpointPoint,
  getWireVisualPoints,
  isComboGroup,
  removeComboGroup,
  syncComboGeometry,
  type ComboGroup,
} from './deviceCombo'

function port(
  id: string,
  side: DevicePort['side'],
  offset: number,
  pinNumber?: string,
): DevicePort {
  return { id, label: id, side, offset, electricalType: 'power_pos', pinNumber }
}

function device(id: string, overrides: Partial<Device> = {}): Device {
  return {
    id,
    tag: id.toUpperCase(),
    symbolId: 'generic_component',
    name: id,
    category: 'test',
    x: 100,
    y: 100,
    width: 80,
    height: 40,
    ports: [
      port('L', 'left', 0.5),
      port('R', 'right', 0.5),
      port('T', 'top', 0.5),
      port('B', 'bottom', 0.5),
    ],
    ...overrides,
  }
}

function wire(id: string, source: string, target: string, extra: Partial<Wire> = {}): Wire {
  return {
    id,
    label: id,
    source: { deviceId: source, portId: 'R' },
    target: { deviceId: target, portId: 'L' },
    signalType: 'dc_control',
    ...extra,
  }
}

function comboGroup(id: string, memberIds: string[], extra: Partial<ComboGroup> = {}): ComboGroup {
  return {
    id,
    label: `组合 ${id}`,
    x: 0,
    y: 0,
    width: 10,
    height: 10,
    memberIds,
    ...extra,
  }
}

function plainGroup(id: string): GroupBox {
  return { id, label: '区域', x: 0, y: 0, width: 10, height: 10 }
}

function doc(partial: Partial<ElecanvsDocument> = {}): ElecanvsDocument {
  return {
    schemaVersion: ELECANVS_SCHEMA_VERSION,
    id: 'doc-test',
    title: 'deviceCombo test',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    metadata: {},
    devices: [],
    wires: [],
    nets: [],
    harnesses: [],
    ...partial,
  }
}

describe('deviceCombo membership helpers', () => {
  it('detects combo groups only when at least two member ids are present', () => {
    expect(isComboGroup(null)).toBe(false)
    expect(isComboGroup(undefined)).toBe(false)
    expect(isComboGroup(plainGroup('g1'))).toBe(false)
    expect(isComboGroup({ ...plainGroup('g2'), memberIds: ['d1'] })).toBe(false)
    expect(isComboGroup({ ...plainGroup('g3'), memberIds: ['d1', 'd2'] })).toBe(true)
  })

  it('finds the owning combo and resolves its member devices and wires', () => {
    const d1 = device('d1')
    const d2 = device('d2')
    const w1 = wire('w1', 'd1', 'd2')
    const combo = comboGroup('combo_1', ['d1', 'w1'])
    const base = doc({
      devices: [d1, d2],
      wires: [w1],
      groups: [plainGroup('zone'), combo],
    })

    expect(findComboForCell(base, 'd1')).toBe(combo)
    expect(findComboForCell(base, 'w1')).toBe(combo)
    expect(findComboForCell(base, 'd2')).toBeUndefined()
    expect(findComboForCell(doc(), 'd1')).toBeUndefined()
    expect(getComboMemberDevices(base, combo).map((item) => item.id)).toEqual(['d1'])
    expect(getComboMemberWires(base, combo).map((item) => item.id)).toEqual(['w1'])
  })
})

describe('deviceCombo geometry', () => {
  it('keeps the device box when unrotated and rotates the bounds around the center', () => {
    const plain = device('d1')
    expect(getDeviceVisualBounds(plain)).toEqual({ x: 100, y: 100, width: 80, height: 40 })
    expect(getDeviceVisualBounds({ ...plain, rotation: 360 })).toEqual({
      x: 100,
      y: 100,
      width: 80,
      height: 40,
    })

    const rotated = getDeviceVisualBounds({ ...plain, rotation: 90 })
    expect(rotated.x).toBeCloseTo(120)
    expect(rotated.y).toBeCloseTo(80)
    expect(rotated.width).toBeCloseTo(40)
    expect(rotated.height).toBeCloseTo(80)

    const negative = getDeviceVisualBounds({ ...plain, rotation: -90 })
    expect(negative.x).toBeCloseTo(120)
    expect(negative.y).toBeCloseTo(80)
    expect(negative.width).toBeCloseTo(40)
    expect(negative.height).toBeCloseTo(80)
  })

  it('computes port anchors for every side, generic and aligned offsets, and rotation', () => {
    const generic = device('d1')
    expect(getDevicePortPoint(generic, generic.ports[0])).toEqual({ x: 100, y: 120 })
    expect(getDevicePortPoint(generic, generic.ports[1])).toEqual({ x: 180, y: 120 })
    expect(getDevicePortPoint(generic, generic.ports[2])).toEqual({ x: 140, y: 100 })
    expect(getDevicePortPoint(generic, generic.ports[3])).toEqual({ x: 140, y: 140 })

    // Rotating 90° clockwise moves the left-middle anchor to the top-middle.
    const rotated = device('d2', { rotation: 90 })
    expect(getDevicePortPoint(rotated, rotated.ports[0]).x).toBeCloseTo(140)
    expect(getDevicePortPoint(rotated, rotated.ports[0]).y).toBeCloseTo(80)

    // A non-generic device with a single left port keeps its normalized offset.
    const aligned = device('d3', {
      symbolId: 'contactor',
      ports: [port('A1', 'left', 0.25)],
    })
    expect(getDevicePortPoint(aligned, aligned.ports[0])).toEqual({ x: 100, y: 110 })

    // Paired ports on opposite sides share the averaged offset.
    const paired = device('d4', {
      symbolId: 'contactor',
      ports: [port('1', 'left', 0.2, 'P1'), port('2', 'right', 0.4, 'P1')],
    })
    expect(getDevicePortPoint(paired, paired.ports[0])).toEqual({ x: 100, y: 112 })
    expect(getDevicePortPoint(paired, paired.ports[1])).toEqual({ x: 180, y: 112 })
  })

  it('resolves wire endpoints from devices, power buses and missing references', () => {
    const d1 = device('d1')
    const bus: PowerBus = {
      id: 'bus1',
      tag: 'BUS',
      name: '母线',
      conductors: ['L1', 'L2', 'L3'],
      signalType: 'ac_power',
      x: 200,
      y: 300,
      width: 100,
      height: 30,
      ports: [
        port('left', 'left', 0.5),
        port('right', 'right', 0.5),
        port('top', 'top', 0.5),
        port('bottom', 'bottom', 0.5),
        port('mid', 'left', 0.25),
      ],
    }
    const base = doc({ devices: [d1], powerBuses: [bus] })

    expect(getWireEndpointPoint(base, 'd1', 'R')).toEqual({ x: 180, y: 120 })
    expect(getWireEndpointPoint(base, 'd1', 'missing')).toBeNull()
    expect(getWireEndpointPoint(base, 'bus1', 'left')).toEqual({ x: 200, y: 315 })
    expect(getWireEndpointPoint(base, 'bus1', 'right')).toEqual({ x: 300, y: 315 })
    expect(getWireEndpointPoint(base, 'bus1', 'top')).toEqual({ x: 250, y: 300 })
    expect(getWireEndpointPoint(base, 'bus1', 'bottom')).toEqual({ x: 250, y: 330 })
    expect(getWireEndpointPoint(base, 'bus1', 'mid')).toEqual({ x: 200, y: 300 + 8 })
    expect(getWireEndpointPoint(base, 'bus1', 'missing')).toBeNull()
    expect(getWireEndpointPoint(base, 'nowhere', 'x')).toBeNull()
  })

  it('collects wire visual points from source, vertices and target', () => {
    const d1 = device('d1')
    const d2 = device('d2', { x: 300 })
    const base = doc({ devices: [d1, d2], wires: [] })

    const straight = wire('w1', 'd1', 'd2')
    expect(getWireVisualPoints(base, straight)).toEqual([
      { x: 180, y: 120 },
      { x: 300, y: 120 },
    ])

    const bent = wire('w2', 'd1', 'd2', {
      vertices: [
        { x: 220, y: 120 },
        { x: 220, y: 60 },
      ],
    })
    expect(getWireVisualPoints(base, bent)).toEqual([
      { x: 180, y: 120 },
      { x: 220, y: 120 },
      { x: 220, y: 60 },
      { x: 300, y: 120 },
    ])

    const dangling = wire('w3', 'd1', 'ghost')
    expect(getWireVisualPoints(base, dangling)).toEqual([{ x: 180, y: 120 }])
  })

  it('computes combo bounds from devices and wires with outward rounding and padding', () => {
    const d1 = device('d1')
    const d2 = device('d2', { x: 300, y: 200, width: 60, height: 30 })
    const base = doc({ devices: [d1, d2], wires: [] })

    expect(computeComboBounds(base, ['d1', 'd2'])).toEqual({
      x: 100 - COMBO_PADDING,
      y: 100 - COMBO_PADDING,
      width: 360 + COMBO_PADDING - (100 - COMBO_PADDING),
      height: 230 + COMBO_PADDING - (100 - COMBO_PADDING),
    })
    // Fractional geometry rounds outward: floor the top-left, ceil the bottom-right.
    const fractional = doc({
      devices: [device('d3', { x: 100.4, y: 100.6, width: 10.2, height: 10.4 })],
    })
    expect(computeComboBounds(fractional, ['d3'])).toEqual({
      x: Math.floor(100.4 - COMBO_PADDING),
      y: Math.floor(100.6 - COMBO_PADDING),
      width: Math.ceil(110.6 + COMBO_PADDING) - Math.floor(100.4 - COMBO_PADDING),
      height: Math.ceil(111 + COMBO_PADDING) - Math.floor(100.6 - COMBO_PADDING),
    })

    const wired = doc({
      devices: [d1, d2],
      wires: [wire('w1', 'd1', 'd2', { vertices: [{ x: 250, y: 400 }] })],
    })
    const wireBounds = computeComboBounds(wired, ['w1'])
    expect(wireBounds).not.toBeNull()
    expect(wireBounds!.y).toBe(120 - COMBO_PADDING)
    expect(wireBounds!.height).toBe(400 + COMBO_PADDING - (120 - COMBO_PADDING))
    expect(computeComboBounds(base, ['ghost'])).toBeNull()
    expect(computeComboBounds(base, [])).toBeNull()
  })
})

describe('syncComboGeometry', () => {
  it('returns the same document when there are no combo groups', () => {
    const plain = doc({ groups: [plainGroup('zone')] })
    expect(syncComboGeometry(plain)).toBe(plain)
    const noGroups = doc()
    expect(syncComboGeometry(noGroups)).toBe(noGroups)
  })

  it('keeps an already fitted combo unchanged (same reference) and refits stale frames', () => {
    const d1 = device('d1')
    const d2 = device('d2', { x: 300, y: 200, width: 60, height: 30 })
    const bounds = computeComboBounds(doc({ devices: [d1, d2] }), ['d1', 'd2'])!
    const fitted = doc({
      devices: [d1, d2],
      groups: [plainGroup('zone'), comboGroup('combo_1', ['d1', 'd2'], bounds)],
    })
    expect(syncComboGeometry(fitted)).toBe(fitted)

    const stale = doc({
      devices: [d1, d2],
      groups: [comboGroup('combo_1', ['d1', 'd2'], { x: 0, y: 0, width: 1, height: 1 })],
    })
    const next = syncComboGeometry(stale)
    expect(next).not.toBe(stale)
    const group = next.groups![0] as ComboGroup
    expect(group).toMatchObject(bounds)
    expect(group.memberIds).toEqual(['d1', 'd2'])
  })

  it('drops missing or duplicate members, removes empty combos and leaves plain groups alone', () => {
    const d1 = device('d1')
    const d2 = device('d2')
    const d3 = device('d3')
    const base = doc({
      devices: [d1, d2, d3],
      groups: [
        plainGroup('zone'),
        comboGroup('combo_1', ['d1', 'd1', 'ghost', 'd2']),
        comboGroup('combo_2', ['ghost', 'd3']),
        comboGroup('combo_3', ['d1', 'd3']),
      ],
    })
    const next = syncComboGeometry(base)
    expect(next).not.toBe(base)
    const combos = next.groups!.filter(isComboGroup)
    expect(combos.map((group) => group.id)).toEqual(['combo_1'])
    expect(combos[0].memberIds).toEqual(['d1', 'd2'])
    expect(next.groups!.some((group) => group.id === 'zone')).toBe(true)
  })

  it('lets the first combo claim a shared member and drops the overlapping one', () => {
    const d1 = device('d1')
    const d2 = device('d2')
    const d3 = device('d3')
    const base = doc({
      devices: [d1, d2, d3],
      groups: [comboGroup('combo_1', ['d1', 'd2']), comboGroup('combo_2', ['d2', 'd3'])],
    })
    const next = syncComboGeometry(base)
    const combos = next.groups!.filter(isComboGroup)
    expect(combos.map((group) => group.id)).toEqual(['combo_1'])
    expect(combos[0].memberIds).toEqual(['d1', 'd2'])
  })
})

describe('createComboGroup', () => {
  it('rejects selections with fewer than two existing members', () => {
    const base = doc({ devices: [device('d1')] })
    expect(createComboGroup(base, []).reason).toBe('not-enough')
    expect(createComboGroup(base, ['d1', 'd1', 'ghost']).reason).toBe('not-enough')
    expect(createComboGroup(base, ['ghost', 'nope']).reason).toBe('not-enough')
    expect(createComboGroup(base, ['d1']).doc).toBe(base)
  })

  it('rejects members that already belong to another combo', () => {
    const base = doc({
      devices: [device('d1'), device('d2'), device('d3')],
      groups: [comboGroup('combo_1', ['d1', 'd2'])],
    })
    const result = createComboGroup(base, ['d2', 'd3'])
    expect(result.reason).toBe('already-grouped')
    expect(result.doc).toBe(base)
    expect(result.group).toBeUndefined()
  })

  it('creates a fitted, numbered and coloured combo with unique members', () => {
    const d1 = device('d1', { sheetId: 'sheet-2' })
    const d2 = device('d2', { x: 300, y: 200 })
    const base = doc({ devices: [d1, d2], wires: [wire('w1', 'd1', 'd2')] })

    const result = createComboGroup(base, ['d1', 'd1', 'ghost', 'd2', 'w1'])
    expect(result.reason).toBeUndefined()
    const group = result.group!
    expect(group.id).toBe('combo_1')
    expect(group.label).toBe('组合 1')
    expect(group.memberIds).toEqual(['d1', 'd2', 'w1'])
    expect(group.color).toBe(COMBO_COLOR)
    expect(group.zIndex).toBe(-1)
    expect(group.sheetId).toBe('sheet-2')
    expect(group.x).toBe(84)
    expect(group.y).toBe(84)
    expect(result.doc.devices).toHaveLength(2)
    expect(result.doc.groups).toHaveLength(1)
    // Input document is not mutated.
    expect(base.groups).toBeUndefined()
  })

  it('uses custom labels, advances numbering and avoids id collisions', () => {
    const base = doc({
      devices: [device('d1'), device('d2'), device('combo_2'), device('d3')],
      groups: [comboGroup('combo_1', ['d1', 'd2'], { label: '组合 2' })],
    })
    const result = createComboGroup(base, ['d3', device('d4').id], '  我的组合  ')
    // d4 does not exist -> only one member is usable.
    expect(result.reason).toBe('not-enough')

    const withD4 = doc({
      ...base,
      devices: [...base.devices, device('d4')],
    })
    const ok = createComboGroup(withD4, ['d3', 'd4'], '  我的组合  ')
    expect(ok.group?.label).toBe('我的组合')
    expect(ok.group?.id).toBe('combo_3')
    expect(ok.doc.groups?.filter(isComboGroup)).toHaveLength(2)
  })

  it('falls back to the next free id when combo_N is already taken', () => {
    const base = doc({
      devices: [device('d1'), device('d2'), device('combo_1'), device('combo_2')],
    })
    const result = createComboGroup(base, ['d1', 'd2'])
    expect(result.group?.id).toBe('combo_3')
    expect(result.group?.label).toBe('组合 1')
  })
})

describe('removeComboGroup and expandComboSelectionIds', () => {
  it('removes only combo frames and keeps members intact', () => {
    const base = doc({
      devices: [device('d1'), device('d2')],
      groups: [plainGroup('zone'), comboGroup('combo_1', ['d1', 'd2'])],
    })
    const next = removeComboGroup(base, 'combo_1')
    expect(next.groups!.map((group) => group.id)).toEqual(['zone'])
    expect(next.devices).toEqual(base.devices)
    expect(removeComboGroup(base, 'zone')).toBe(base)
    expect(removeComboGroup(base, 'missing')).toBe(base)
    expect(removeComboGroup(doc(), 'combo_1')).toEqual(doc())
  })

  it('returns the same selection when nothing is grouped or touched', () => {
    const noGroups = doc({ devices: [device('d1')] })
    const ids = ['d1']
    expect(expandComboSelectionIds(noGroups, ids)).toBe(ids)

    const base = doc({
      devices: [device('d1'), device('d2'), device('d3')],
      groups: [comboGroup('combo_1', ['d1', 'd2'])],
    })
    const untouched = ['d3']
    expect(expandComboSelectionIds(base, untouched)).toBe(untouched)
    expect(expandComboSelectionIds(base, [])).toEqual([])
  })

  it('expands a member or the frame itself to all members without the frame id', () => {
    const base = doc({
      devices: [device('d1'), device('d2'), device('d3')],
      groups: [comboGroup('combo_1', ['d1', 'd2'])],
    })
    expect(expandComboSelectionIds(base, ['d2'])).toEqual(['d2', 'd1'])
    expect(expandComboSelectionIds(base, ['combo_1'])).toEqual(['d1', 'd2'])
    expect(expandComboSelectionIds(base, ['d3', 'combo_1'])).toEqual(['d3', 'd1', 'd2'])
    // Already fully expanded -> original reference.
    const full = ['d1', 'd2']
    expect(expandComboSelectionIds(base, full)).toBe(full)
    // Duplicate ids are collapsed when expanding.
    expect(expandComboSelectionIds(base, ['d1', 'd1'])).toEqual(['d1', 'd1', 'd2'])
  })
})
