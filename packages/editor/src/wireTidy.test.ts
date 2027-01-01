import type { Graph } from '@antv/x6'
import type { Device, ElecanvsDocument, Wire } from '@elecanvs/ir'
import { describe, expect, it } from 'vitest'
import { collectRenderedWirePaths, tidyLaidOutDocument } from './wireTidy'

function wire(id: string, vertices?: Wire['vertices']): Wire {
  return {
    id,
    label: id,
    source: { deviceId: 'a', portId: 'out' },
    target: { deviceId: 'b', portId: 'in' },
    signalType: 'generic',
    vertices,
  }
}

describe('collectRenderedWirePaths', () => {
  it('captures router-generated routes and removes collinear samples', () => {
    const edge = { id: 'w' }
    const graph = {
      getCellById: () => edge,
      findViewByCell: () => ({
        routePoints: [
          { x: 0, y: 0 },
          { x: 10, y: 0 },
          { x: 20, y: 0 },
          { x: 20, y: 20 },
          { x: 20, y: 30 },
        ],
      }),
    } as unknown as Graph
    expect(collectRenderedWirePaths(graph, [wire('w')])).toEqual({
      w: [
        { x: 0, y: 0 },
        { x: 20, y: 0 },
        { x: 20, y: 30 },
      ],
    })
  })

  it('leaves IR-persisted vertices authoritative', () => {
    const graph = {
      getCellById: () => ({ id: 'w' }),
      findViewByCell: () => ({
        routePoints: [
          { x: 9, y: 9 },
          { x: 10, y: 10 },
        ],
      }),
    } as unknown as Graph
    expect(collectRenderedWirePaths(graph, [wire('w', [{ x: 1, y: 2 }])])).toEqual({})
  })
})

function tidyDevice(id: string, x: number, side: 'left' | 'right'): Device {
  return {
    id,
    tag: id,
    symbolId: 'generic_component',
    name: id,
    category: 'generic',
    width: 20,
    height: 20,
    x,
    y: 40,
    ports:
      side === 'right'
        ? [
            { id: 'out-a', label: 'out-a', side, offset: 0.5, electricalType: 'generic' },
            { id: 'out-b', label: 'out-b', side, offset: 0.5, electricalType: 'generic' },
          ]
        : [
            { id: 'in-a', label: 'in-a', side, offset: 0.5, electricalType: 'generic' },
            { id: 'in-b', label: 'in-b', side, offset: 0.5, electricalType: 'generic' },
          ],
  }
}

function tidyDoc(): ElecanvsDocument {
  return {
    schemaVersion: '0.1.0',
    id: 'tidy-layout',
    title: 'tidy-layout',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    metadata: {},
    devices: [tidyDevice('source', 0, 'right'), tidyDevice('target', 100, 'left')],
    nets: [
      { id: 'N1', name: 'N1', signalType: 'generic' },
      { id: 'N2', name: 'N2', signalType: 'generic' },
    ],
    wires: [
      {
        id: 'a',
        label: 'a',
        source: { deviceId: 'source', portId: 'out-a' },
        target: { deviceId: 'target', portId: 'in-a' },
        signalType: 'generic',
        netId: 'N1',
        autoRouted: true,
      },
      {
        id: 'b',
        label: 'b',
        source: { deviceId: 'source', portId: 'out-b' },
        target: { deviceId: 'target', portId: 'in-b' },
        signalType: 'generic',
        netId: 'N2',
        autoRouted: true,
        vertices: [
          { x: 40, y: 50 },
          { x: 80, y: 50 },
        ],
      },
    ],
    harnesses: [],
  }
}

describe('tidyLaidOutDocument', () => {
  it('is a no-op when the persisted setting is disabled', () => {
    const doc = tidyDoc()
    expect(tidyLaidOutDocument(doc, false)).toEqual({ document: doc, stats: null })
  })

  it('separates overlapping automatic routes without an X6 graph', () => {
    const doc = tidyDoc()
    const result = tidyLaidOutDocument(doc, true)
    expect(result.stats?.movedSegments).toBe(1)
    expect(result.stats?.separatedOverlaps).toBeGreaterThan(0)
    expect(result.document.wires.find((wire) => wire.id === 'b')?.vertices).toContainEqual({
      x: 40,
      y: 66,
    })
    expect(result.document.wires.find((wire) => wire.id === 'b')?.autoRouted).toBe(true)
  })
})
