import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Graph } from '@antv/x6'
import type { Device, ElecanvsDocument } from '@elecanvs/ir'

const { renderDocumentToGraph, resetRenderedCellCache } = vi.hoisted(() => ({
  renderDocumentToGraph: vi.fn(),
  resetRenderedCellCache: vi.fn(),
}))
vi.mock('./x6Adapter.js', () => ({ renderDocumentToGraph, resetRenderedCellCache }))

import {
  CHUNKED_RENDER_DEVICES_PER_BATCH,
  CHUNKED_RENDER_MIN_ENTITIES,
  CHUNKED_RENDER_WIRES_PER_BATCH,
  isChunkedRenderActive,
  renderDocumentToGraphChunked,
  shouldChunkDocumentRender,
} from './chunkedRender.js'

function device(index: number): Device {
  return {
    id: `d${index}`,
    tag: `K${index}`,
    symbolId: 'coil',
    name: 'Coil',
    category: 'relay',
    width: 60,
    height: 40,
    x: index * 10,
    y: 0,
    ports: [],
  }
}

function doc(deviceCount: number, wireCount = 0): ElecanvsDocument {
  return {
    schemaVersion: '0.1.0',
    id: 'chunked-render-test',
    title: 'chunked render',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    metadata: {},
    devices: Array.from({ length: deviceCount }, (_, index) => device(index)),
    nets: [],
    wires: Array.from({ length: wireCount }, (_, index) => ({
      id: `w${index}`,
      source: { deviceId: 'd0', portId: 'p1' },
      target: { deviceId: 'd1', portId: 'p1' },
    })) as ElecanvsDocument['wires'],
    harnesses: [],
  }
}

function fakeGraph() {
  return { clearCells: vi.fn() } as unknown as Graph
}

async function flushChunks(rounds = 40): Promise<void> {
  for (let i = 0; i < rounds; i += 1) await new Promise((resolve) => setTimeout(resolve, 0))
}

describe('shouldChunkDocumentRender', () => {
  it('keeps small documents on the synchronous render path', () => {
    expect(shouldChunkDocumentRender(null, doc(10, 20))).toBe(false)
    expect(CHUNKED_RENDER_MIN_ENTITIES).toBeGreaterThan(10)
  })

  it('chunks large imports without a previous document', () => {
    expect(shouldChunkDocumentRender(null, doc(200, 200))).toBe(true)
  })

  it('does not chunk incremental edits of the same document', () => {
    const previous = doc(200, 200)
    expect(shouldChunkDocumentRender(previous, doc(201, 201))).toBe(false)
  })

  it('chunks when most devices are new', () => {
    const previous = doc(20, 20)
    expect(shouldChunkDocumentRender(previous, doc(200, 200))).toBe(true)
  })

  it('chunks when the device count more than doubles even with known ids', () => {
    const previous = doc(60, 60)
    expect(shouldChunkDocumentRender(previous, doc(200, 100))).toBe(true)
  })
})

describe('renderDocumentToGraphChunked', () => {
  beforeEach(() => {
    renderDocumentToGraph.mockClear()
    resetRenderedCellCache.mockClear()
  })

  it('renders device batches then wire batches and calls onDone once', async () => {
    const graph = fakeGraph()
    const document = doc(
      CHUNKED_RENDER_DEVICES_PER_BATCH * 2 + 10,
      CHUNKED_RENDER_WIRES_PER_BATCH + 50,
    )
    const onDone = vi.fn()
    renderDocumentToGraphChunked(graph, document, undefined, onDone)
    expect(isChunkedRenderActive()).toBe(true)
    await flushChunks()
    expect(onDone).toHaveBeenCalledTimes(1)
    expect(isChunkedRenderActive()).toBe(false)
    expect(graph.clearCells).toHaveBeenCalledTimes(1)
    expect(resetRenderedCellCache).toHaveBeenCalledWith(graph)
    expect(renderDocumentToGraph).toHaveBeenCalledTimes(5)
    const slices = renderDocumentToGraph.mock.calls.map((call) => call[3])
    expect(slices).toEqual([
      { deviceStart: 0, deviceEnd: CHUNKED_RENDER_DEVICES_PER_BATCH, wireStart: 0, wireEnd: 0 },
      {
        deviceStart: CHUNKED_RENDER_DEVICES_PER_BATCH,
        deviceEnd: CHUNKED_RENDER_DEVICES_PER_BATCH * 2,
        wireStart: 0,
        wireEnd: 0,
      },
      {
        deviceStart: CHUNKED_RENDER_DEVICES_PER_BATCH * 2,
        deviceEnd: document.devices.length,
        wireStart: 0,
        wireEnd: 0,
      },
      {
        deviceStart: document.devices.length,
        deviceEnd: document.devices.length,
        wireStart: 0,
        wireEnd: CHUNKED_RENDER_WIRES_PER_BATCH,
      },
      {
        deviceStart: document.devices.length,
        deviceEnd: document.devices.length,
        wireStart: CHUNKED_RENDER_WIRES_PER_BATCH,
        wireEnd: document.wires.length,
      },
    ])
    for (const call of renderDocumentToGraph.mock.calls) expect(call[1]).toBe(document)
  })

  it('stops after cancel and never calls onDone', async () => {
    const graph = fakeGraph()
    const onDone = vi.fn()
    const handle = renderDocumentToGraphChunked(graph, doc(600, 100), undefined, onDone)
    handle.cancel()
    await flushChunks()
    expect(onDone).not.toHaveBeenCalled()
    expect(isChunkedRenderActive()).toBe(false)
    expect(renderDocumentToGraph).toHaveBeenCalledTimes(1)
  })

  it('releases the active flag when a chunk throws', async () => {
    const graph = fakeGraph()
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    renderDocumentToGraph.mockImplementationOnce(() => {
      throw new Error('boom')
    })
    const onDone = vi.fn()
    renderDocumentToGraphChunked(graph, doc(300), undefined, onDone)
    await flushChunks()
    expect(onDone).not.toHaveBeenCalled()
    expect(isChunkedRenderActive()).toBe(false)
    expect(errorSpy).toHaveBeenCalledTimes(1)
    errorSpy.mockRestore()
  })
})
