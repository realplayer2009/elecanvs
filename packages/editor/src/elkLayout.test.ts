import { describe, expect, it, vi } from 'vitest'
import type { ElecanvsDocument } from '@elecanvs/ir'
import { getSymbol } from '@elecanvs/symbols'
import { CANVAS_SNAP_GRID_SIZE } from './grid.js'
import { runElkAutoLayout } from './elkLayout'
import { DEFAULT_ELK_LAYOUT_SETTINGS, ELK_LAYOUT_PRESETS } from './elkLayoutSettings'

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

function expectDeviceClearance(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
  gap: number,
) {
  expect(
    a.x + a.width + gap <= b.x ||
      b.x + b.width + gap <= a.x ||
      a.y + a.height + gap <= b.y ||
      b.y + b.height + gap <= a.y,
  ).toBe(true)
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

  it('maps every preset setting to ELK and runs one strict candidate when autoPick is false', async () => {
    const settings = {
      ...ELK_LAYOUT_PRESETS.clear,
      direction: 'vertical' as const,
      autoPick: false,
      searchPasses: 3 as const,
    }
    const onCandidate = vi.fn()
    const result = await runElkAutoLayout(layoutDoc(), { settings, onCandidate })

    expect(onCandidate).toHaveBeenCalledTimes(1)
    const info = onCandidate.mock.calls[0][0]
    expect(info.id).toBe('base')
    expect(info.options).toMatchObject({
      'elk.direction': 'DOWN',
      'elk.spacing.nodeNode': String(settings.nodeSpacing),
      'elk.layered.spacing.nodeNodeBetweenLayers': String(settings.layerSpacing),
      'elk.layered.spacing.edgeNodeBetweenLayers': String(settings.edgeNodeSpacing),
      'elk.layered.spacing.edgeEdgeBetweenLayers': String(settings.edgeEdgeSpacing),
      'elk.aspectRatio': String(settings.aspectRatio),
      'elk.layered.thoroughness': String(settings.thoroughness),
    })
    expect(result.metadata.elkLayout).toEqual(settings)
  })

  it('runs exactly one candidate for explicit layoutOptions even when autoPick searches', async () => {
    const onCandidate = vi.fn()
    await runElkAutoLayout(layoutDoc(), {
      settings: { ...DEFAULT_ELK_LAYOUT_SETTINGS, direction: 'vertical', searchPasses: 3 },
      layoutOptions: { 'elk.direction': 'RIGHT', 'elk.spacing.nodeNode': '88' },
      onCandidate,
    })

    expect(onCandidate).toHaveBeenCalledTimes(1)
    expect(onCandidate.mock.calls[0][0]).toMatchObject({
      id: 'base',
      pass: 1,
      options: { 'elk.direction': 'RIGHT', 'elk.spacing.nodeNode': '88' },
    })

    const emptyOptions = vi.fn()
    await runElkAutoLayout(layoutDoc(), {
      settings: { ...DEFAULT_ELK_LAYOUT_SETTINGS, searchPasses: 3 },
      layoutOptions: {},
      onCandidate: emptyOptions,
    })
    expect(emptyOptions).toHaveBeenCalledTimes(1)
  })

  it('preserves legacy balanced defaults and power-secondary automatic direction', async () => {
    const onCandidate = vi.fn()
    await runElkAutoLayout(layoutDoc(), { onCandidate })

    expect(onCandidate).toHaveBeenCalledTimes(7) // auto direction + two rounds of refinements
    expect(onCandidate.mock.calls[0][0].options).toMatchObject({
      'elk.direction': 'DOWN',
      'elk.spacing.nodeNode': '76',
      'elk.layered.spacing.nodeNodeBetweenLayers': '100',
      'elk.layered.spacing.edgeNodeBetweenLayers': '60',
      'elk.layered.spacing.edgeEdgeBetweenLayers': '44',
    })
  })

  it('normalizes document settings and preserves tidyWires intent on the returned document', async () => {
    const doc = layoutDoc()
    doc.metadata.elkLayout = { ...ELK_LAYOUT_PRESETS.compact, autoPick: false, tidyWires: true }
    const result = await runElkAutoLayout(doc)

    expect(result.metadata.elkLayout).toMatchObject({
      preset: 'compact',
      nodeSpacing: ELK_LAYOUT_PRESETS.compact.nodeSpacing,
      tidyWires: true,
      autoPick: false,
    })
  })

  it('adds local spacing/aspect refinements as searchPasses increases', async () => {
    const onePass = vi.fn()
    const threePasses = vi.fn()
    const settings = {
      ...DEFAULT_ELK_LAYOUT_SETTINGS,
      direction: 'horizontal' as const,
      searchPasses: 1 as const,
    }
    await runElkAutoLayout(layoutDoc(), { settings, onCandidate: onePass })
    await runElkAutoLayout(layoutDoc(), {
      settings: { ...settings, searchPasses: 3 },
      onCandidate: threePasses,
    })

    const firstInfos = onePass.mock.calls.map(([info]) => info)
    const thirdInfos = threePasses.mock.calls.map(([info]) => info)
    expect(firstInfos).toHaveLength(3) // base + 2 strategies, no refinement in pass 1
    expect(thirdInfos).toHaveLength(9) // first-round sweep + two local rounds
    expect(firstInfos.filter((info) => info.kind === 'refinement')).toHaveLength(0)
    expect(thirdInfos.filter((info) => info.kind === 'refinement')).toHaveLength(6)
    const firstRefinement = thirdInfos.find((info) => info.kind === 'refinement')
    expect(firstRefinement.options['elk.spacing.nodeNode']).not.toBe(
      thirdInfos[0].options['elk.spacing.nodeNode'],
    )
    expect(
      thirdInfos.some(
        (info) => info.options['elk.aspectRatio'] !== thirdInfos[0].options['elk.aspectRatio'],
      ),
    ).toBe(true)
    expect(thirdInfos.every((info) => Number.isFinite(info.score))).toBe(true)
    expect(thirdInfos.every((info) => info.targetAspectRatio === settings.aspectRatio)).toBe(true)
    expect(
      thirdInfos.some((info) => info.options['elk.aspectRatio'] !== String(info.targetAspectRatio)),
    ).toBe(true)
    expect(thirdInfos.at(-1)?.pass).toBe(3)
  })

  it('tries the opposite direction only when direction is auto', async () => {
    const onCandidate = vi.fn()
    await runElkAutoLayout(layoutDoc(), {
      settings: { ...DEFAULT_ELK_LAYOUT_SETTINGS, direction: 'auto', searchPasses: 1 },
      onCandidate,
    })
    const infos = onCandidate.mock.calls.map(([info]) => info)

    expect(infos[0].options['elk.direction']).toBe('DOWN')
    expect(infos.find((info) => info.kind === 'direction')?.options['elk.direction']).toBe('RIGHT')
  })

  it('keeps both locked and layoutPinned coordinates unchanged', async () => {
    const doc = layoutDoc(true)
    doc.devices[1] = { ...doc.devices[1], x: 345, y: 678, meta: { layoutPinned: true } }
    const result = await runElkAutoLayout(doc, {
      settings: { ...DEFAULT_ELK_LAYOUT_SETTINGS, autoPick: false },
    })

    expect(result.devices.find((device) => device.id === 'd1')).toMatchObject({ x: 111, y: 222 })
    expect(result.devices.find((device) => device.id === 'd2')).toMatchObject({ x: 345, y: 678 })
    expect(result.devices.find((device) => device.id === 'd3')).not.toMatchObject({ x: 0, y: 0 })
  })

  it('moves a connected free device clear of a pinned device at the same position', async () => {
    const doc = layoutDoc(true)
    for (const device of doc.devices) {
      device.x = 111
      device.y = 222
    }
    const result = await runElkAutoLayout(doc, {
      settings: { ...DEFAULT_ELK_LAYOUT_SETTINGS, autoPick: false },
    })
    const pinned = result.devices.find((device) => device.id === 'd1')!

    expect(pinned).toMatchObject({ x: 111, y: 222 })
    for (const free of result.devices.filter((device) => device.id !== 'd1')) {
      expectDeviceClearance(pinned, free, DEFAULT_ELK_LAYOUT_SETTINGS.nodeSpacing)
    }
  })

  it('anchors pinned devices on one electrical net while moving their free neighbour clear', async () => {
    const doc = layoutDoc(true)
    doc.devices[2] = {
      ...doc.devices[2],
      x: 400,
      y: 222,
      meta: { layoutPinned: true },
    }
    doc.devices[1].x = 111
    doc.devices[1].y = 222
    const result = await runElkAutoLayout(doc, {
      settings: { ...DEFAULT_ELK_LAYOUT_SETTINGS, autoPick: false },
    })
    const first = result.devices.find((device) => device.id === 'd1')!
    const second = result.devices.find((device) => device.id === 'd3')!
    const free = result.devices.find((device) => device.id === 'd2')!

    expect(first).toMatchObject({ x: 111, y: 222 })
    expect(second).toMatchObject({ x: 400, y: 222 })
    expectDeviceClearance(first, free, DEFAULT_ELK_LAYOUT_SETTINGS.nodeSpacing)
    expectDeviceClearance(second, free, DEFAULT_ELK_LAYOUT_SETTINGS.nodeSpacing)
  })

  it('treats an isolated pinned device as an obstacle for disconnected free components', async () => {
    const doc = layoutDoc(true)
    doc.wires = []
    for (const device of doc.devices) {
      device.x = 111
      device.y = 222
    }
    const result = await runElkAutoLayout(doc, {
      settings: { ...DEFAULT_ELK_LAYOUT_SETTINGS, autoPick: false },
    })
    const pinned = result.devices.find((device) => device.id === 'd1')!

    expect(pinned).toMatchObject({ x: 111, y: 222 })
    for (const free of result.devices.filter((device) => device.id !== 'd1')) {
      expectDeviceClearance(pinned, free, DEFAULT_ELK_LAYOUT_SETTINGS.nodeSpacing)
    }
    expectDeviceClearance(
      result.devices[1],
      result.devices[2],
      DEFAULT_ELK_LAYOUT_SETTINGS.nodeSpacing,
    )
  })

  it('returns an all-pinned document unchanged without asking ELK to move it', async () => {
    const doc = layoutDoc(true)
    doc.devices = doc.devices.map((device, index) => ({
      ...device,
      x: 111 + index * 200,
      y: 222,
      meta: { layoutPinned: true },
    }))
    const onCandidate = vi.fn()
    const result = await runElkAutoLayout(doc, {
      settings: { ...DEFAULT_ELK_LAYOUT_SETTINGS, autoPick: false },
      onCandidate,
    })

    expect(onCandidate).not.toHaveBeenCalled()
    expect(result.devices.map((device) => [device.id, device.x, device.y])).toEqual(
      doc.devices.map((device) => [device.id, device.x, device.y]),
    )
  })

  it('degrades large graphs to one candidate without ignoring user direction or spacing', async () => {
    const doc = layoutDoc()
    doc.devices = Array.from({ length: 61 }, (_, index) =>
      symbolDevice(`large-${index}`, 'terminal_block', { x: index * 10, y: 0 }),
    )
    doc.wires = []
    const onCandidate = vi.fn()
    const settings = {
      ...DEFAULT_ELK_LAYOUT_SETTINGS,
      direction: 'vertical' as const,
      nodeSpacing: 123,
      searchPasses: 3 as const,
    }
    await runElkAutoLayout(doc, { settings, onCandidate })

    expect(onCandidate).toHaveBeenCalledTimes(1)
    expect(onCandidate.mock.calls[0][0].options).toMatchObject({
      'elk.direction': 'DOWN',
      'elk.spacing.nodeNode': '123',
    })
  })
})
