import type { Device } from '@elecanvs/ir'

export const MIN_DEVICE_SCALE = 0.25
export const MAX_DEVICE_SCALE = 4

export interface DeviceSize {
  width: number
  height: number
}

function positiveNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback
}

export function clampDeviceScale(scale: number): number {
  return Math.min(MAX_DEVICE_SCALE, Math.max(MIN_DEVICE_SCALE, scale))
}

export function getDeviceBaseSize(device: Device): DeviceSize {
  return {
    width: positiveNumber(device.meta?.originalWidth, device.width),
    height: positiveNumber(device.meta?.originalHeight, device.height),
  }
}

export function getDeviceScale(device: Device): number {
  const base = getDeviceBaseSize(device)
  return device.width / base.width
}

function resizeDeviceToScale(device: Device, scale: number): Device {
  const base = getDeviceBaseSize(device)
  const nextScale = clampDeviceScale(scale)
  const width = Math.max(1, Math.round(base.width * nextScale))
  const height = Math.max(1, Math.round(base.height * nextScale))
  const centerX = device.x + device.width / 2
  const centerY = device.y + device.height / 2
  const roundPosition = (value: number) => Math.round(value * 10) / 10
  return {
    ...device,
    x: roundPosition(centerX - width / 2),
    y: roundPosition(centerY - height / 2),
    width,
    height,
    meta: {
      ...device.meta,
      originalWidth: base.width,
      originalHeight: base.height,
    },
  }
}

export function scaleDevice(device: Device, factor: number): Device {
  if (!Number.isFinite(factor) || factor <= 0) return device
  return resizeDeviceToScale(device, getDeviceScale(device) * factor)
}

/** Set an absolute scale (1 = original size), clamped to the supported range. */
export function setDeviceScale(device: Device, scale: number): Device {
  if (!Number.isFinite(scale) || scale <= 0) return device
  return resizeDeviceToScale(device, scale)
}

export function resetDeviceSize(device: Device): Device {
  return resizeDeviceToScale(device, 1)
}
