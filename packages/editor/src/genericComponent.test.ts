import { describe, expect, it } from 'vitest'
import type { Device, DevicePort } from '@elecanvs/ir'
import {
  appendGenericPort,
  buildGenericComponentSvgBody,
  canAddGenericPort,
  canSetGenericMinPortSpacing,
  createGenericPort,
  createSymbolFromGenericComponent,
  distributeGenericPorts,
  enforceGenericPortSpacing,
  getGenericMinPortSpacing,
  getGenericPortCapacity,
  getGenericPortLabelFontSize,
  getGenericPortOffsetForMove,
  resizeGenericComponent,
} from './genericComponent'

function port(id: string, side: DevicePort['side'], offset: number): DevicePort {
  return { id, label: id, side, offset, electricalType: 'generic' }
}

function device(overrides: Partial<Device> = {}): Device {
  return {
    id: 'dev1',
    tag: 'CU1',
    symbolId: 'generic_component',
    name: 'Custom Component',
    category: '柜内通用图元',
    width: 200,
    height: 120,
    x: 0,
    y: 0,
    ports: [],
    ...overrides,
  }
}

describe('generic component port spacing', () => {
  it('defaults to 32px and derives side capacity from the usable span', () => {
    const current = device({
      height: 160,
      meta: { genericMinPortSpacing: 40 },
      ports: [port('L1', 'left', 0.1), port('L2', 'left', 0.9)],
    })

    expect(getGenericMinPortSpacing(current)).toBe(40)
    expect(getGenericPortCapacity(current, 'left')).toBe(3)
    expect(getGenericPortCapacity(current, 'top')).toBe(4)
    expect(canAddGenericPort(current, 'left', current.ports)).toBe(true)
    expect(canAddGenericPort(current, 'left', [...current.ports, port('L3', 'left', 0.5)])).toBe(
      false,
    )
  })

  it('adds a port at the nearest legal offset instead of overlapping its neighbours', () => {
    const current = device({
      height: 200,
      meta: { genericMinPortSpacing: 40 },
      ports: [port('L1', 'left', 0.25), port('L2', 'left', 0.75)],
    })

    const added = createGenericPort('left', current.ports, current)
    expect(added.id).toBe('L3')
    expect(added.offset).toBe(0.5)
  })

  it('snaps a moved port to the closest offset that preserves minimum spacing', () => {
    const current = device({
      height: 200,
      meta: { genericMinPortSpacing: 40 },
      ports: [port('L1', 'left', 0.25), port('L2', 'left', 0.75)],
    })

    expect(getGenericPortOffsetForMove(current, current.ports, 'L1', 0.7)).toBe(0.55)
    expect(getGenericPortOffsetForMove(current, current.ports, 'L1', 0.05)).toBe(0.1)
  })

  it('distributes ports inside the configured edge padding', () => {
    const current = device({ height: 200, meta: { genericMinPortSpacing: 40 } })
    const distributed = distributeGenericPorts(
      [port('L1', 'left', 0.2), port('L2', 'left', 0.4), port('L3', 'left', 0.6)],
      current,
    )

    expect(distributed.map((item) => item.offset)).toEqual([0.2333, 0.5, 0.7667])
  })

  it('puts two ports at the centers of the two halves instead of the edges', () => {
    const current = device({ height: 160, meta: { genericMinPortSpacing: 32 } })
    const distributed = distributeGenericPorts(
      [port('L1', 'left', 0.1), port('L2', 'left', 0.9)],
      current,
    )

    expect(distributed.map((item) => item.offset)).toEqual([0.3, 0.7])
    expect(distributed.map((item) => item.offset * 160)).toEqual([48, 112])
  })

  it('grows a resized component enough to keep every side legally spaced', () => {
    const current = device({
      height: 120,
      meta: { genericMinPortSpacing: 40 },
      ports: [
        port('L1', 'left', 0.1),
        port('L2', 'left', 0.5),
        port('L3', 'left', 0.9),
        port('T1', 'top', 0.1),
        port('T2', 'top', 0.5),
        port('T3', 'top', 0.9),
      ],
    })

    const resized = resizeGenericComponent(current, 100, 100)
    expect(resized.width).toBe(160)
    expect(resized.height).toBe(160)
  })

  it('rejects a spacing increase when the current port count no longer fits', () => {
    const current = device({
      height: 200,
      meta: { genericMinPortSpacing: 40 },
      ports: [port('L1', 'left', 0.1), port('L2', 'left', 0.5), port('L3', 'left', 0.9)],
    })

    expect(canSetGenericMinPortSpacing(current, 40)).toBe(true)
    expect(canSetGenericMinPortSpacing(current, 60)).toBe(false)
  })

  it('redistributes ports when resizing would break their pixel spacing', () => {
    const current = device({
      height: 200,
      meta: { genericMinPortSpacing: 40 },
      ports: [port('L1', 'left', 0.3), port('L2', 'left', 0.5)],
    })

    const resized = resizeGenericComponent(current, 200, 120)
    expect(
      (resized.ports[1].offset - resized.ports[0].offset) * resized.height,
    ).toBeGreaterThanOrEqual(39.99)
  })

  it('redistributes ports when a larger minimum spacing is applied', () => {
    const current = device({
      height: 200,
      meta: { genericMinPortSpacing: 40 },
      ports: [port('L1', 'left', 0.3), port('L2', 'left', 0.5)],
    })

    const next = enforceGenericPortSpacing({
      ...current,
      meta: { genericMinPortSpacing: 60 },
    })
    expect((next.ports[1].offset - next.ports[0].offset) * next.height).toBeGreaterThanOrEqual(
      59.99,
    )
  })

  it('persists minimum spacing in saved symbols and their identity', () => {
    const current = device({
      height: 200,
      meta: { genericMinPortSpacing: 40 },
      ports: [port('L1', 'left', 0.25)],
    })
    const first = createSymbolFromGenericComponent(current)
    const second = createSymbolFromGenericComponent({
      ...current,
      meta: { genericMinPortSpacing: 60 },
    })

    expect(first.minPortSpacing).toBe(40)
    expect(second.minPortSpacing).toBe(60)
    expect(second.id).not.toBe(first.id)
  })

  it('draws only the component name without a CUSTOM PORTS caption', () => {
    const body = buildGenericComponentSvgBody(
      device({ name: '自定义端子箱', width: 180, height: 120 }),
    )

    expect(body).toContain('自定义端子箱')
    expect(body).not.toContain('CUSTOM PORTS')
  })

  it('draws a clearly visible outer frame', () => {
    const body = buildGenericComponentSvgBody(device({ name: '功能模块', width: 180, height: 120 }))

    expect(body).toContain('stroke="#0f172a" stroke-width="1.5"')
    expect(body).not.toContain('#cbd5e1')
  })

  it('renders explicit line breaks as centered text rows', () => {
    const body = buildGenericComponentSvgBody(
      device({ name: '第一行\n第二行', width: 200, height: 120 }),
    )
    const rows = [...body.matchAll(/<tspan[^>]*dy="([^"]+)"[^>]*>(.*?)<\/tspan>/g)]

    expect(rows.map((row) => row[2])).toEqual(['第一行', '第二行'])
    expect(Number(rows[0]?.[1])).toBe(0)
    expect(Number(rows[1]?.[1])).toBeGreaterThan(0)
  })

  it('auto-wraps long names within the component width', () => {
    const name = '这是一个很长的通用元件名称用于自动换行'
    const body = buildGenericComponentSvgBody(device({ name, width: 120, height: 120 }))
    const rows = [...body.matchAll(/<tspan[^>]*>(.*?)<\/tspan>/g)]

    expect(rows.length).toBeGreaterThan(1)
    expect(rows.map((row) => row[1]).join('')).toBe(name)
  })

  it('keeps Latin words intact when wrapping the component name', () => {
    const body = buildGenericComponentSvgBody(
      device({ name: 'Configurable Custom Component', width: 220, height: 160 }),
    )
    const rows = [...body.matchAll(/<tspan[^>]*>(.*?)<\/tspan>/g)].map((row) => row[1])

    expect(rows).toEqual(['Configurable', 'Custom Component'])
  })

  it('escapes XML characters and falls back to the default name', () => {
    const escaped = buildGenericComponentSvgBody(
      device({ name: 'A & B <C> "D"', width: 200, height: 120 }),
    )
    const fallback = buildGenericComponentSvgBody(device({ name: '', width: 300, height: 120 }))

    expect(escaped).toContain('A &amp; B &lt;C&gt; &quot;D&quot;')
    expect(fallback).toContain('CUSTOM COMPONENT')
  })

  it('auto-arranges a side evenly when adding a port and reports the configured label font size', () => {
    const base = device({
      height: 160,
      ports: [port('L1', 'left', 0.2), port('L2', 'left', 0.9)],
      meta: { genericPortLabelFontSize: 13.7 },
    })
    const next = appendGenericPort(base, 'left')
    expect(next.ports).toHaveLength(3)
    const offsets = next.ports.map((item) => item.offset).sort((a, b) => a - b)
    expect(offsets[0]).toBeCloseTo(offsets[1] - (offsets[2] - offsets[1]), 5)
    expect(offsets[0]).toBeGreaterThanOrEqual(0)
    expect(offsets[2]).toBeLessThanOrEqual(1)
    expect(base.ports).toHaveLength(2)
    expect(getGenericPortLabelFontSize(base)).toBe(13.5)
    expect(getGenericPortLabelFontSize(device())).toBe(8.5)
    expect(getGenericPortLabelFontSize(device({ meta: { genericPortLabelFontSize: 99 } }))).toBe(20)
    expect(getGenericPortLabelFontSize(device({ meta: { genericPortLabelFontSize: 1 } }))).toBe(6)
  })
})
