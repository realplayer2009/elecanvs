import { describe, expect, it } from 'vitest'
import type { Device } from '@elecanvs/ir'
import { isDeviceLocked } from './deviceLock'

function device(overrides: Partial<Device> = {}): Device {
  return {
    id: 'KM1',
    tag: 'KM1',
    name: '风机接触器线圈',
    type: 'contactor_coil',
    symbolId: 'contactor_coil',
    x: 100,
    y: 50,
    width: 80,
    height: 60,
    rotation: 0,
    ports: [],
    properties: {},
    meta: {},
    ...overrides,
  } as Device
}

describe('device lock', () => {
  it('reads the persisted lock state from device metadata', () => {
    expect(isDeviceLocked()).toBe(false)
    expect(isDeviceLocked(device())).toBe(false)
    expect(isDeviceLocked(device({ meta: { locked: false } }))).toBe(false)
    expect(isDeviceLocked(device({ meta: { locked: 'true' } }))).toBe(false)
    expect(isDeviceLocked(device({ meta: { locked: true } }))).toBe(true)
  })
})
