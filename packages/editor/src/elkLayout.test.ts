import { describe, expect, it } from 'vitest'
import type { ElecanvsDocument } from '@elecanvs/ir'
import { getSymbol } from '@elecanvs/symbols'
import { CANVAS_SNAP_GRID_SIZE } from './grid.js'
import { runElkAutoLayout } from './elkLayout'

function symbolDevice(id: string, symbolId: string, overrides: Record<string, unknown> = {}) {
  const symbol = getSymbol(symbolId)
  if (!symbol) throw new Error(`missing built-in symbol: ${symbolId}`)
  return {
    id,
    tag: `${symbol.defaultTagPrefix}${id.replace(/[^0-9]/g, '') || '1'}`,
    symbolId,
    name: symbol.name,
    category: symbol.category,
    width: symbol.width,
    height: symbol.height,
    x: 0,
    y: 0,
    ports: symbol.ports.map((port) => ({ ...port })),
    ...overrides,
  }
}

function layoutDoc(lockedDevice = false): ElecanvsDocument {
  const coil = symbolDevice('d1', 'coil', {
    tag: 'KM1',
    x: 111,
    y: 222,
    ...(lockedDevice ? { meta: { locked: true } } : {}),
  })
  const contact = symbolDevice('d2', 'contact_no', {
    tag: 'KM1',
    x: 0,
    y: 0,
  })
  const terminal = symbolDevice('d3', 'terminal_block', {
    tag: 'X1',
    x: 0,
    y: 0,
  })
  return {
    schemaVersion: '0.1.0',
    id: 'elk-layout-test',
    title: 'ELK layout test',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    metadata: {},
    devices: [coil, contact, terminal],
    groups: [{ id: 'g1', label: 'Group', x: 0, y: 0, width: 400, height: 300 }],
    nets: [],
    wires: [
      {
        id: 'w1',
        label: '101',
        source: { deviceId: 'd1', portId: 'A1' },
        target: { deviceId: 'd3', portId: '1L' },
        signalType: 'dc_control',
        manualRoute: true,
        vertices: [{ x: 10, y: 10 }],
        labelPosition: { distance: 0.5 },
      },
      {
        id: 'w2',
        label: '102',
        source: { deviceId: 'd3', portId: '1R' },
        target: { deviceId: 'd2', portId: '13' },
        signalType: 'dc_control',
      },
    ],
    harnesses: [],
  }
}

describe('runElkAutoLayout', () => {
  it('lays out a multi-device document through the lazy Node fallback', async () => {
    // Node has no Worker, so runElkAutoLayout dynamically imports the main-thread
    // ELK engine and caches the instance across calls.
    const result = await runElkAutoLayout(layoutDoc())

    for (const device of result.devices) {
      expect(Number.isFinite(device.x)).toBe(true)
      expect(Number.isFinite(device.y)).toBe(true)
      expect(Number.isInteger(device.x)).toBe(true)
      expect(Number.isInteger(device.y)).toBe(true)
    }
    // Devices placed by ELK should be snapped to the configured grid and not left at 0,0.
    expect(result.devices.some((device) => device.x !== 0 || device.y !== 0)).toBe(true)
    for (const device of result.devices) {
      expect(device.x % CANVAS_SNAP_GRID_SIZE).toBe(0)
      expect(device.y % CANVAS_SNAP_GRID_SIZE).toBe(0)
    }
    // Hand-locked routing hints are cleared by auto layout; ELK may attach
    // autoRouted orthogonal trunk vertices (cleared automatically on move).
    for (const wire of result.wires) {
      expect(wire.manualRoute).toBeUndefined()
      expect(wire.labelPosition).toBeUndefined()
      if (wire.autoRouted) {
        expect(Array.isArray(wire.vertices) && wire.vertices.length > 0).toBe(true)
      } else {
        expect(wire.vertices).toBeUndefined()
      }
    }
    // Group box is fitted around its member devices.
    expect(result.groups?.[0].width).toBeGreaterThan(0)
    expect(result.groups?.[0].height).toBeGreaterThan(0)
  })

  it('keeps locked devices at their existing coordinates', async () => {
    const result = await runElkAutoLayout(layoutDoc(true))
    const locked = result.devices.find((device) => device.id === 'd1')

    expect(locked?.x).toBe(111)
    expect(locked?.y).toBe(222)
    // Other devices still get laid out.
    expect(result.devices.some((device) => device.id !== 'd1' && device.x !== 0)).toBe(true)
  })

  it('supports a second call reusing the cached fallback engine promise', async () => {
    const [first, second] = await Promise.all([
      runElkAutoLayout(layoutDoc()),
      runElkAutoLayout(layoutDoc()),
    ])
    expect(first.devices.map((device) => [device.id, device.x, device.y])).toEqual(
      second.devices.map((device) => [device.id, device.x, device.y]),
    )
  })
})
