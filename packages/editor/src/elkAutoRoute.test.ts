import { describe, expect, it } from 'vitest'
import type { Wire } from '@elecanvs/ir'
import { clearAutoRoutedWiresForDevices } from './elkAutoRoute.js'

function wire(overrides: Partial<Wire> = {}): Wire {
  return {
    id: 'w1',
    label: '101',
    source: { deviceId: 'd1', portId: 'A1' },
    target: { deviceId: 'd2', portId: '13' },
    signalType: 'dc_control',
    ...overrides,
  }
}

describe('clearAutoRoutedWiresForDevices', () => {
  it('returns the same array when nothing changed', () => {
    const wires = [
      wire({ manualRoute: true, vertices: [{ x: 10, y: 20 }] }),
      wire({ id: 'w2', autoRouted: true, vertices: [{ x: 30, y: 40 }] }),
    ]
    expect(clearAutoRoutedWiresForDevices(wires, new Set(['d3']))).toBe(wires)
    expect(clearAutoRoutedWiresForDevices(wires, new Set())).toBe(wires)
  })

  it('clears autoRouted wires attached to a moved device and preserves manualRoute wires', () => {
    const manual = wire({ id: 'w1', manualRoute: true, vertices: [{ x: 10, y: 20 }] })
    const elk = wire({ id: 'w2', autoRouted: true, vertices: [{ x: 30, y: 40 }] })
    const untouched = wire({
      id: 'w3',
      source: { deviceId: 'd3', portId: '1' },
      target: { deviceId: 'd4', portId: '2' },
      autoRouted: true,
      vertices: [{ x: 50, y: 60 }],
    })
    const result = clearAutoRoutedWiresForDevices([manual, elk, untouched], new Set(['d1']))
    expect(result[0]).toBe(manual)
    expect(result[1]).toMatchObject({ id: 'w2', autoRouted: undefined, vertices: undefined })
    expect(result[2]).toBe(untouched)
  })

  it('preserves ELK routes when both endpoints move together and preservePairsWhereBothMoved is set', () => {
    const elk = wire({ id: 'w1', autoRouted: true, vertices: [{ x: 30, y: 40 }] })
    const result = clearAutoRoutedWiresForDevices([elk], new Set(['d1', 'd2']), {
      preservePairsWhereBothMoved: true,
    })
    expect(result).toHaveLength(1)
    expect(result[0]).toBe(elk)
  })
})
