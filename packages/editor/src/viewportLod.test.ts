import { describe, expect, it } from 'vitest'
import type { Device, ElecanvsDocument, PowerBus, Wire } from '@elecanvs/ir'
import {
  FULL_SCALE_THRESHOLD,
  HUGE_DIAGRAM_FULL_DETAIL_SCALE,
  HUGE_DIAGRAM_OVERVIEW_DEVICE_THRESHOLD,
  LARGE_DIAGRAM_OVERVIEW_DEVICE_THRESHOLD,
  LARGE_DIAGRAM_OVERVIEW_WIRE_THRESHOLD,
  OVERVIEW_SCALE_THRESHOLD,
  filterDocumentByViewport,
  estimateFitScale,
  fullDetailScaleThreshold,
  getDocumentBounds,
  overviewScaleThreshold,
  resolveRenderLodLevel,
  resolveViewportLodLevel,
} from './viewportLod'

function device(id: string, x: number, y: number, overrides: Partial<Device> = {}): Device {
  return {
    id,
    tag: id.toUpperCase(),
    symbolId: 'coil',
    name: `Device ${id}`,
    category: '控制器件',
    width: 80,
    height: 60,
    x,
    y,
    ports: [
      { id: 'A1', label: 'A1', side: 'left', offset: 0.5, electricalType: 'signal_io' },
      { id: 'A2', label: 'A2', side: 'right', offset: 0.5, electricalType: 'signal_io' },
    ],
    ...overrides,
  }
}

function wire(id: string, sourceId: string, targetId: string): Wire {
  return {
    id,
    label: id,
    source: { deviceId: sourceId, portId: 'A2' },
    target: { deviceId: targetId, portId: 'A1' },
    signalType: 'dc_control',
  }
}

function bus(id: string, x: number): PowerBus {
  return {
    id,
    tag: id.toUpperCase(),
    name: `Bus ${id}`,
    conductors: ['L1', 'N'],
    signalType: 'ac_power',
    x,
    y: 80,
    width: 220,
    height: 24,
  }
}

function makeDoc(overrides: Partial<ElecanvsDocument> = {}): ElecanvsDocument {
  return {
    schemaVersion: '0.1.0',
    id: 'doc-viewport-test',
    title: 'Viewport test',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    metadata: { author: 'tester' },
    devices: [],
    nets: [],
    wires: [],
    harnesses: [],
    ...overrides,
  }
}

describe('resolveRenderLodLevel', () => {
  it('stays full below the exclusive device threshold or above the scale threshold', () => {
    expect(resolveRenderLodLevel(0.4, LARGE_DIAGRAM_OVERVIEW_DEVICE_THRESHOLD)).toBe('full')
    expect(resolveRenderLodLevel(OVERVIEW_SCALE_THRESHOLD, 500)).toBe('full')
    expect(resolveRenderLodLevel(1, 500)).toBe('full')
    expect(resolveRenderLodLevel(0, 0)).toBe('full')
  })

  it('switches to overview only when large and zoomed far out', () => {
    expect(resolveRenderLodLevel(OVERVIEW_SCALE_THRESHOLD - 0.01, 500)).toBe('overview')
    expect(resolveRenderLodLevel(0.2, LARGE_DIAGRAM_OVERVIEW_DEVICE_THRESHOLD + 1)).toBe('overview')
  })
})

describe('resolveViewportLodLevel', () => {
  const devices = (count: number) =>
    Array.from({ length: count }, (_, index) => ({ id: `d${index}` }))
  const wires = (count: number) =>
    Array.from({ length: count }, (_, index) => ({ id: `w${index}` }))

  it('follows the zoom scale for large diagrams: overview far out, full once zoomed in', () => {
    const large = { devices: devices(LARGE_DIAGRAM_OVERVIEW_DEVICE_THRESHOLD + 1), wires: [] }
    expect(resolveViewportLodLevel(0.2, large)).toBe('overview')
    expect(resolveViewportLodLevel(OVERVIEW_SCALE_THRESHOLD - 0.01, large)).toBe('overview')
    expect(resolveViewportLodLevel(OVERVIEW_SCALE_THRESHOLD, large)).toBe('full')
    expect(resolveViewportLodLevel(1, large)).toBe('full')
  })

  it('keeps small diagrams at full detail at every zoom level', () => {
    const small = { devices: devices(LARGE_DIAGRAM_OVERVIEW_DEVICE_THRESHOLD), wires: wires(10) }
    expect(resolveViewportLodLevel(0.05, small)).toBe('full')
    expect(resolveViewportLodLevel(1, small)).toBe('full')
  })

  it('keeps wire-dense diagrams in overview regardless of zoom', () => {
    const dense = {
      devices: devices(10),
      wires: wires(LARGE_DIAGRAM_OVERVIEW_WIRE_THRESHOLD + 1),
    }
    expect(resolveViewportLodLevel(0.2, dense)).toBe('overview')
    expect(resolveViewportLodLevel(1, dense)).toBe('overview')
    expect(
      resolveViewportLodLevel(1, { ...dense, wires: wires(LARGE_DIAGRAM_OVERVIEW_WIRE_THRESHOLD) }),
    ).toBe('full')
  })

  it('keeps huge diagrams in overview until zoomed to 100%', () => {
    const huge = {
      devices: devices(HUGE_DIAGRAM_OVERVIEW_DEVICE_THRESHOLD + 1),
      wires: [],
    }
    // The 2000-item fixture fits at ~46%: still overview, unlike a merely large diagram.
    expect(resolveViewportLodLevel(0.46, huge)).toBe('overview')
    expect(resolveViewportLodLevel(HUGE_DIAGRAM_FULL_DETAIL_SCALE - 0.01, huge)).toBe('overview')
    expect(resolveViewportLodLevel(HUGE_DIAGRAM_FULL_DETAIL_SCALE, huge)).toBe('full')
    // Exactly at the device threshold the regular 45% rule still applies.
    const large = {
      devices: devices(HUGE_DIAGRAM_OVERVIEW_DEVICE_THRESHOLD),
      wires: [],
    }
    expect(resolveViewportLodLevel(0.46, large)).toBe('full')
  })

  it('keeps the previous level inside the 45%–50% hysteresis band', () => {
    const large = { devices: devices(LARGE_DIAGRAM_OVERVIEW_DEVICE_THRESHOLD + 1), wires: [] }
    const midBand = (OVERVIEW_SCALE_THRESHOLD + FULL_SCALE_THRESHOLD) / 2
    expect(resolveViewportLodLevel(midBand, large, 'overview')).toBe('overview')
    expect(resolveViewportLodLevel(midBand, large, 'full')).toBe('full')
    // Crossing the exit threshold returns to full detail, crossing the entry
    // threshold switches to overview regardless of the previous level.
    expect(resolveViewportLodLevel(FULL_SCALE_THRESHOLD, large, 'overview')).toBe('full')
    expect(resolveViewportLodLevel(OVERVIEW_SCALE_THRESHOLD - 0.01, large, 'full')).toBe('overview')
    expect(fullDetailScaleThreshold(LARGE_DIAGRAM_OVERVIEW_DEVICE_THRESHOLD)).toBe(
      FULL_SCALE_THRESHOLD,
    )
  })

  it('has no hysteresis band for huge diagrams: 100% is the only switch point', () => {
    const huge = { devices: devices(HUGE_DIAGRAM_OVERVIEW_DEVICE_THRESHOLD + 1), wires: [] }
    expect(resolveViewportLodLevel(HUGE_DIAGRAM_FULL_DETAIL_SCALE - 0.01, huge, 'full')).toBe(
      'overview',
    )
    expect(resolveViewportLodLevel(HUGE_DIAGRAM_FULL_DETAIL_SCALE, huge, 'overview')).toBe('full')
    expect(fullDetailScaleThreshold(HUGE_DIAGRAM_OVERVIEW_DEVICE_THRESHOLD + 1)).toBe(
      HUGE_DIAGRAM_FULL_DETAIL_SCALE,
    )
  })

  it('raises the overview threshold only above the huge-device threshold', () => {
    expect(overviewScaleThreshold(LARGE_DIAGRAM_OVERVIEW_DEVICE_THRESHOLD)).toBe(
      OVERVIEW_SCALE_THRESHOLD,
    )
    expect(overviewScaleThreshold(HUGE_DIAGRAM_OVERVIEW_DEVICE_THRESHOLD)).toBe(
      OVERVIEW_SCALE_THRESHOLD,
    )
    expect(overviewScaleThreshold(HUGE_DIAGRAM_OVERVIEW_DEVICE_THRESHOLD + 1)).toBe(
      HUGE_DIAGRAM_FULL_DETAIL_SCALE,
    )
  })
})

describe('getDocumentBounds', () => {
  it('returns null for an empty document', () => {
    expect(getDocumentBounds(makeDoc())).toBeNull()
    expect(
      getDocumentBounds(makeDoc({ devices: [], groups: [], powerBuses: [], references: [] })),
    ).toBeNull()
  })

  it('covers devices, groups, power buses and cross-sheet references', () => {
    const doc = makeDoc({
      devices: [device('d1', 100, 120)],
      groups: [{ id: 'g1', label: 'Group', x: 20, y: 10, width: 200, height: 150 }],
      powerBuses: [bus('b1', -40)],
      references: [
        {
          id: 'ref1',
          targetSheetId: 'S2',
          signal: 'A411',
          x: 500,
          y: -30,
          width: 120,
          height: 50,
        },
      ],
    })

    expect(getDocumentBounds(doc)).toEqual({
      x: -40,
      y: -30,
      width: 660,
      height: 210,
    })
  })
})

describe('filterDocumentByViewport', () => {
  it('culls offscreen entities while keeping incident wires and remote endpoints', () => {
    const visible = device('v1', 100, 100)
    const remote = device('r1', 5000, 100)
    const hidden = device('h1', 9000, 9000)
    const visibleGroup = { id: 'g1', label: 'Near group', x: 20, y: 20, width: 200, height: 200 }
    const hiddenGroup = {
      id: 'g2',
      label: 'Far group',
      x: 8000,
      y: 8000,
      width: 200,
      height: 200,
    }
    const doc = makeDoc({
      id: 'doc-filter',
      title: 'Filter',
      metadata: { author: 'keep-me' },
      sheets: [{ id: 'S1', name: 'Sheet 1' }],
      nets: [{ id: 'n1', name: 'Net 1', signalType: 'dc_control' }],
      devices: [visible, remote, hidden],
      groups: [visibleGroup, hiddenGroup],
      powerBuses: [bus('bus1', 80), bus('bus2', 6000), bus('bus3', 9000)],
      references: [
        {
          id: 'refVisible',
          targetSheetId: 'S2',
          signal: 'A1',
          x: 200,
          y: 200,
          width: 100,
          height: 40,
        },
        {
          id: 'refRemote',
          targetSheetId: 'S3',
          signal: 'A2',
          x: 7000,
          y: 200,
          width: 100,
          height: 40,
        },
      ],
      wires: [
        wire('w1', 'v1', 'r1'),
        wire('w2', 'v1', 'bus1'),
        wire('w3', 'v1', 'bus2'),
        wire('w4', 'v1', 'refRemote'),
        wire('w5', 'h1', 'r1'),
        wire('w6', 'h1', 'bus2'),
        wire('w7', 'h1', 'refRemote'),
      ],
    })

    const filtered = filterDocumentByViewport(doc, { x: 0, y: 0, width: 600, height: 400 })

    // Only the visible entity survives, plus remote endpoints pulled in by kept wires.
    expect(filtered.devices.map((d) => d.id)).toEqual(['v1', 'r1'])
    expect(filtered.groups?.map((g) => g.id)).toEqual(['g1'])
    expect(filtered.powerBuses?.map((b) => b.id)).toEqual(['bus1', 'bus2'])
    expect(filtered.references?.map((r) => r.id)).toEqual(['refVisible', 'refRemote'])
    // w5..w7 connect only offscreen entities whose neither endpoint was visible,
    // so they are culled.
    expect(filtered.wires.map((w) => w.id)).toEqual(['w1', 'w2', 'w3', 'w4'])

    // No dangling references in the kept wires.
    const nodeIds = new Set([
      ...filtered.devices.map((d) => d.id),
      ...(filtered.powerBuses ?? []).map((b) => b.id),
      ...(filtered.references ?? []).map((r) => r.id),
      ...(filtered.groups ?? []).map((g) => g.id),
    ])
    for (const kept of filtered.wires) {
      expect(nodeIds.has(kept.source.deviceId)).toBe(true)
      expect(nodeIds.has(kept.target.deviceId)).toBe(true)
    }

    // Unrelated document fields stay intact.
    expect(filtered.sheets).toEqual(doc.sheets)
    expect(filtered.nets).toEqual(doc.nets)
    expect(filtered.metadata).toEqual(doc.metadata)
    expect(filtered.id).toBe(doc.id)
    expect(filtered.title).toBe(doc.title)
  })

  it('respects the padding and keeps intersecting entities only', () => {
    const inside = device('inside', 0, 0)
    const near = device('near', 300, 0)
    const far = device('far', 2000, 0)
    const doc = makeDoc({ devices: [inside, near, far] })

    const padded = filterDocumentByViewport(doc, { x: 0, y: 0, width: 100, height: 100 }, 240)
    expect(padded.devices.map((d) => d.id)).toEqual(['inside', 'near'])

    const tight = filterDocumentByViewport(doc, { x: 0, y: 0, width: 100, height: 100 }, 10)
    expect(tight.devices.map((d) => d.id)).toEqual(['inside'])
  })

  it('preserves optional array fields when omitted in the source document', () => {
    const doc = makeDoc({ devices: [device('v1', 0, 0)] })
    const filtered = filterDocumentByViewport(doc, { x: 0, y: 0, width: 50, height: 50 })

    expect(filtered.groups).toBeUndefined()
    expect(filtered.powerBuses).toBeUndefined()
    expect(filtered.references).toBeUndefined()
    expect(filtered.devices).toHaveLength(1)
  })
})

describe('estimateFitScale', () => {
  it('returns null for an empty document or an unusable viewport', () => {
    expect(estimateFitScale(makeDoc({ devices: [] }), { width: 1200, height: 800 })).toBeNull()
    const doc = makeDoc({ devices: [device('d1', 0, 0)] })
    expect(estimateFitScale(doc, { width: 96, height: 800 })).toBeNull()
    expect(estimateFitScale(doc, { width: 1200, height: 0 })).toBeNull()
  })

  it('fits a large diagram below the overview threshold', () => {
    const devices = Array.from({ length: 144 }, (_, index) =>
      device(`d${index}`, 40 + (index % 16) * 180, 40 + Math.floor(index / 16) * 140),
    )
    const scale = estimateFitScale(makeDoc({ devices }), { width: 950, height: 700 })
    expect(scale).not.toBeNull()
    expect(scale as number).toBeLessThan(OVERVIEW_SCALE_THRESHOLD)
  })

  it('never upscales past maxScale and accounts for padding', () => {
    const doc = makeDoc({ devices: [device('d1', 0, 0)] })
    expect(estimateFitScale(doc, { width: 1200, height: 800 })).toBe(1)
    const wide = makeDoc({
      devices: [device('a', 0, 0, { width: 500, height: 300 })],
    })
    // 600x400 viewport minus 48 px padding on both sides: width ratio (600-96)/500 = 1.008 → capped at 1.
    expect(estimateFitScale(wide, { width: 600, height: 400 })).toBe(1)
    // 400x300 viewport: width (400-96)/500 = 0.608 is tighter than height (300-96)/300 = 0.68.
    expect(estimateFitScale(wide, { width: 400, height: 300 })).toBeCloseTo((400 - 96) / 500, 5)
    expect(estimateFitScale(wide, { width: 600, height: 400 }, 0, 0.5)).toBe(0.5)
  })
})
