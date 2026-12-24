import { describe, expect, it } from 'vitest'
import type { Device } from '@elecanvs/ir'
import {
  deviceLockToX6Node,
  getDeviceLockId,
  getDeviceLockPosition,
  isDeviceLocked,
} from './deviceLock'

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
    expect(isDeviceLocked(device({ meta: { locked: true } }))).toBe(true)
  })

  it('places the lock handle at the rotated top-right corner', () => {
    expect(getDeviceLockPosition(device())).toEqual({ x: 171, y: 41 })
    expect(getDeviceLockPosition(device({ rotation: 90 }))).toEqual({ x: 161, y: 31 })
  })

  it('renders a stable, non-movable X6 lock node', () => {
    const node = deviceLockToX6Node(device({ meta: { locked: true } }))
    expect(node.id).toBe(getDeviceLockId('KM1'))
    expect(node.id).toBe('lock:KM1')
    expect(node.movable).toBe(false)
    expect(node.selectable).toBe(false)
    expect(node.data).toEqual({ kind: 'device_lock', deviceId: 'KM1', locked: true })
    expect(node.attrs).toMatchObject({
      body: { 'data-lock-toggle': 'true', 'data-device-id': 'KM1', stroke: '#ea580c' },
      label: { text: '🔒', 'data-lock-toggle': 'true', 'data-device-id': 'KM1' },
    })
  })
})
