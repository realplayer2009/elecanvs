import { describe, expect, it } from 'vitest'
import type { Device } from '@elecanvs/ir'
import {
  MAX_DEVICE_SCALE,
  MIN_DEVICE_SCALE,
  getDeviceScale,
  resetDeviceSize,
  scaleDevice,
  setDeviceScale,
} from './deviceScale.js'

function device(overrides: Partial<Device> = {}): Device {
  return {
    id: 'd1',
    tag: 'K1',
    symbolId: 'coil',
    name: 'Coil',
    category: '控制',
    width: 100,
    height: 50,
    x: 10,
    y: 20,
    ports: [],
    ...overrides,
  }
}

describe('deviceScale', () => {
  it('sets an absolute scale from a percentage and clamps to 25%–400%', () => {
    const base = device()
    const scaled = setDeviceScale(base, 1.5)
    expect(scaled.width).toBe(150)
    expect(scaled.height).toBe(75)
    // Scales around the device centre and remembers the original size.
    expect(scaled.x).toBe(-15)
    expect(scaled.y).toBe(7.5)
    expect(scaled.meta).toMatchObject({ originalWidth: 100, originalHeight: 50 })
    expect(getDeviceScale(scaled)).toBe(1.5)
    // Absolute, not cumulative: setting 50% after 150% yields the original half.
    expect(setDeviceScale(scaled, 0.5).width).toBe(50)
    expect(setDeviceScale(scaled, 0.1).width).toBe(Math.round(100 * MIN_DEVICE_SCALE))
    expect(setDeviceScale(scaled, 10).width).toBe(Math.round(100 * MAX_DEVICE_SCALE))
    expect(MIN_DEVICE_SCALE).toBe(0.25)
    expect(MAX_DEVICE_SCALE).toBe(4)
  })

  it('ignores invalid scales and resets to the original size', () => {
    const base = device()
    expect(setDeviceScale(base, Number.NaN)).toBe(base)
    expect(setDeviceScale(base, 0)).toBe(base)
    const scaled = scaleDevice(base, 1.2)
    expect(scaled.width).toBe(120)
    expect(resetDeviceSize(scaled).width).toBe(100)
  })
})
