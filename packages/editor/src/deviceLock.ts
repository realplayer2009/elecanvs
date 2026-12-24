import type { Device, Point } from '@elecanvs/ir'

export const DEVICE_LOCK_SIZE = 18

export function isDeviceLocked(device?: Device): boolean {
  return device?.meta?.locked === true
}

export function getDeviceLockId(deviceId: string): string {
  return `lock:${deviceId}`
}

export function getDeviceLockPositionFromBox(box: {
  x: number
  y: number
  width: number
  height: number
}): Point {
  return {
    x: Math.round(box.x + box.width - DEVICE_LOCK_SIZE / 2),
    y: Math.round(box.y - DEVICE_LOCK_SIZE / 2),
  }
}

export function getDeviceLockPosition(device: Device): Point {
  const radians = ((device.rotation ?? 0) * Math.PI) / 180
  const cos = Math.abs(Math.cos(radians))
  const sin = Math.abs(Math.sin(radians))
  const width = device.width * cos + device.height * sin
  const height = device.width * sin + device.height * cos
  const centerX = device.x + device.width / 2
  const centerY = device.y + device.height / 2
  return getDeviceLockPositionFromBox({
    x: centerX - width / 2,
    y: centerY - height / 2,
    width,
    height,
  })
}

export function deviceLockToX6Node(device: Device): Record<string, unknown> {
  const locked = isDeviceLocked(device)
  const position = getDeviceLockPosition(device)
  return {
    id: getDeviceLockId(device.id),
    shape: 'rect',
    x: position.x,
    y: position.y,
    width: DEVICE_LOCK_SIZE,
    height: DEVICE_LOCK_SIZE,
    zIndex: 30,
    selectable: false,
    movable: false,
    rotatable: false,
    attrs: {
      body: {
        fill: locked ? '#fff7ed' : '#ffffff',
        stroke: locked ? '#ea580c' : '#94a3b8',
        strokeWidth: 1,
        rx: 4,
        ry: 4,
        cursor: 'pointer',
        'data-lock-toggle': 'true',
        'data-device-id': device.id,
      },
      label: {
        text: locked ? '🔒' : '🔓',
        fontSize: 11,
        fill: locked ? '#c2410c' : '#64748b',
        textAnchor: 'middle',
        textVerticalAnchor: 'middle',
        'data-lock-toggle': 'true',
        'data-device-id': device.id,
      },
    },
    label: { position: { name: 'center' } },
    data: { kind: 'device_lock', deviceId: device.id, locked },
  }
}
