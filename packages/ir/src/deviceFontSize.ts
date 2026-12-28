import type { Device } from './types.js'

/** Shared range (px) for every per-device text-size override. */
export const DEVICE_FONT_SIZE_MIN = 6
export const DEVICE_FONT_SIZE_MAX = 48

/** Effective sizes (px) used when a device has no explicit override. */
export const DEVICE_TAG_FONT_SIZE_DEFAULT = 11.5
export const DEVICE_NAME_FONT_SIZE_DEFAULT = 10.5
export const DEVICE_PORT_LABEL_FONT_SIZE_DEFAULT = 8.5

/**
 * Device.meta keys holding the user-chosen font size of each text layer:
 * - `tag`    → external tag label (位号)
 * - `name`   → external name label (名称)
 * - `port`   → pin names drawn next to the ports (引脚名称)
 * - `symbol` → text baked into the symbol body (符号内文字)
 */
export const DEVICE_FONT_SIZE_META_KEYS = {
  tag: 'tagFontSize',
  name: 'nameFontSize',
  port: 'portLabelFontSize',
  symbol: 'symbolFontSize',
} as const

export type DeviceFontTarget = keyof typeof DEVICE_FONT_SIZE_META_KEYS

/** Clamp to the supported range and snap to half pixels. */
export function clampDeviceFontSize(value: number): number {
  return Math.round(Math.min(DEVICE_FONT_SIZE_MAX, Math.max(DEVICE_FONT_SIZE_MIN, value)) * 2) / 2
}

/** Parse a raw meta value; returns undefined when unset or not numeric. */
export function normalizeDeviceFontSize(value: unknown): number | undefined {
  const parsed =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim() !== ''
        ? Number(value)
        : NaN
  return Number.isFinite(parsed) ? clampDeviceFontSize(parsed) : undefined
}

/** Explicit override for one text layer, or undefined to keep the built-in default. */
export function getDeviceFontSize(
  device: Pick<Device, 'meta'>,
  target: DeviceFontTarget,
): number | undefined {
  return normalizeDeviceFontSize(device.meta?.[DEVICE_FONT_SIZE_META_KEYS[target]])
}

export function getDeviceTagFontSize(device: Pick<Device, 'meta'>): number {
  return getDeviceFontSize(device, 'tag') ?? DEVICE_TAG_FONT_SIZE_DEFAULT
}

export function getDeviceNameFontSize(device: Pick<Device, 'meta'>): number {
  return getDeviceFontSize(device, 'name') ?? DEVICE_NAME_FONT_SIZE_DEFAULT
}
