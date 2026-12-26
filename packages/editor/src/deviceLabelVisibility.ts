import type { Device } from '@elecanvs/ir'
import { isPowerFlagSymbolId } from '@elecanvs/symbols'
import { NOTE_POINT_SYMBOL_ID } from './notePoint.js'

/** Which of the two canvas labels of a device is being addressed. */
export type DeviceLabelKind = 'tag' | 'name'

/** Device.meta keys storing per-label visibility; absent means visible. */
export const DEVICE_LABEL_HIDDEN_META_KEYS: Record<DeviceLabelKind, string> = {
  tag: 'tagLabelHidden',
  name: 'nameLabelHidden',
}

/**
 * Symbols that draw their own text (text annotations, note points, power flags,
 * group boxes, cross-sheet references) do not get the separate tag/name label
 * cells, so they have nothing to hide.
 */
export function deviceSupportsLabelVisibility(device: Device): boolean {
  return (
    ![
      'text_annotation',
      NOTE_POINT_SYMBOL_ID,
      'group_box',
      'cross_sheet_reference',
      'subsheet_view',
    ].includes(device.symbolId) && !isPowerFlagSymbolId(device.symbolId)
  )
}

export function isDeviceLabelHidden(device: Device, kind: DeviceLabelKind): boolean {
  return device.meta?.[DEVICE_LABEL_HIDDEN_META_KEYS[kind]] === true
}

/** Return a copy of the device with the label shown (hidden=false) or hidden. */
export function withDeviceLabelHidden(
  device: Device,
  kind: DeviceLabelKind,
  hidden: boolean,
): Device {
  const key = DEVICE_LABEL_HIDDEN_META_KEYS[kind]
  const meta = { ...device.meta }
  if (hidden) meta[key] = true
  else delete meta[key]
  return { ...device, meta }
}

/** Visible tag/name label kinds for a device, in render order. */
export function getVisibleDeviceLabelKinds(device: Device): DeviceLabelKind[] {
  if (!deviceSupportsLabelVisibility(device)) return []
  return (['tag', 'name'] as const).filter((kind) => !isDeviceLabelHidden(device, kind))
}

/** Device.meta key storing per-device pin/port label visibility; absent means visible. */
export const PORT_LABELS_HIDDEN_META_KEY = 'portLabelsHidden'

/**
 * Devices whose ports are drawn by the editor (so their pin names can be
 * hidden). Symbols without ports, annotations and power flags (which draw
 * their own text) have nothing to toggle.
 */
export function deviceSupportsPortLabelVisibility(device: Device): boolean {
  return deviceSupportsLabelVisibility(device) && device.ports.length > 0
}

export function isDevicePortLabelsHidden(device: Device): boolean {
  return device.meta?.[PORT_LABELS_HIDDEN_META_KEY] === true
}

/** Return a copy of the device with its pin/port labels shown (hidden=false) or hidden. */
export function withDevicePortLabelsHidden(device: Device, hidden: boolean): Device {
  const meta = { ...device.meta }
  if (hidden) meta[PORT_LABELS_HIDDEN_META_KEY] = true
  else delete meta[PORT_LABELS_HIDDEN_META_KEY]
  return { ...device, meta }
}
