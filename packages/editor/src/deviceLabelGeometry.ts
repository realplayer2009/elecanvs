import type { Device } from '@elecanvs/ir'
import {
  deviceSupportsLabelVisibility,
  isDevicePortLabelsHidden,
  type DeviceLabelKind,
} from './deviceLabelVisibility.js'
import { PORT_LABEL_GAP } from './portLabelLayout.js'

/** Line height (px) used for explicit multi-line device labels on the X6 canvas. */
export const DEVICE_LABEL_LINE_HEIGHT = 14
const DEVICE_LABEL_BASE_HEIGHT = 20
const DEVICE_LABEL_MULTILINE_PADDING = 6

/** Normalize line endings so labels edited on any platform use the same line breaks. */
export function normalizeDeviceLabelText(text: string): string {
  return text.replace(/\r\n?/g, '\n')
}

export function getDeviceLabelId(deviceId: string, kind: DeviceLabelKind): string {
  return `${deviceId}__label_${kind}`
}

export function shouldRenderDeviceLabels(device: Device): boolean {
  return deviceSupportsLabelVisibility(device)
}

export function getDeviceLabelOffset(
  device: Device,
  kind: DeviceLabelKind,
): { dx: number; dy: number } {
  // Port labels are drawn outside the device box (PORT_LABEL_GAP + text height),
  // so the default tag / name label must clear them on the top / bottom sides.
  // Without this the name label of relay strips and generic components with
  // bottom ports was printed straight on top of the port labels.
  // When the pin names are hidden there is nothing to clear, so the tag/name
  // labels can sit close to the device again.
  const portLabelsVisible = !isDevicePortLabelsHidden(device)
  const hasTopPorts = portLabelsVisible && device.ports.some((port) => port.side === 'top')
  const hasBottomPorts = portLabelsVisible && device.ports.some((port) => port.side === 'bottom')
  // A multi-line label grows away from the device so its inner edge stays at
  // the same gap as a single-line label (the label's anchor is its center).
  const multilineShift =
    Math.max(0, getDeviceLabelSize(device, kind).height - DEVICE_LABEL_BASE_HEIGHT) / 2
  const fallbackDy =
    kind === 'tag'
      ? -device.height / 2 - (hasTopPorts ? PORT_LABEL_GAP + 21 : 14) - multilineShift
      : device.height / 2 + (hasBottomPorts ? PORT_LABEL_GAP + 21 : 16) + multilineShift
  // Manual drags write *LabelDx/Dy. Automatic avoidance (labelAvoidance.ts)
  // writes the separate *LabelAutoDx/Dy keys so a re-layout can discard its
  // own offsets without touching positions the user placed by hand.
  const dx = Number(device.meta?.[`${kind}LabelDx`] ?? device.meta?.[`${kind}LabelAutoDx`] ?? 0)
  const dy = Number(
    device.meta?.[`${kind}LabelDy`] ?? device.meta?.[`${kind}LabelAutoDy`] ?? fallbackDy,
  )
  return {
    dx: Number.isFinite(dx) ? dx : 0,
    dy: Number.isFinite(dy) ? dy : fallbackDy,
  }
}

/** True when the user (or a caller) placed this label by hand via *LabelDx/Dy. */
export function hasManualDeviceLabelOffset(device: Device, kind: DeviceLabelKind): boolean {
  return (
    device.meta?.[`${kind}LabelDx`] !== undefined || device.meta?.[`${kind}LabelDy`] !== undefined
  )
}

export function getDeviceLabelSize(
  device: Device,
  kind: DeviceLabelKind,
): { width: number; height: number } {
  const text = normalizeDeviceLabelText(kind === 'tag' ? device.tag : device.name)
  const lines = text.split('\n')
  const longestLine = lines.reduce((longest, line) => Math.max(longest, line.length), 0)
  const width = Math.max(
    kind === 'tag' ? 56 : 96,
    Math.min(260, Math.ceil(longestLine * (kind === 'tag' ? 8 : 11)) + 18),
  )
  const height =
    lines.length <= 1
      ? DEVICE_LABEL_BASE_HEIGHT
      : lines.length * DEVICE_LABEL_LINE_HEIGHT + DEVICE_LABEL_MULTILINE_PADDING
  return { width, height }
}

/** Label box in document coordinates, matching the X6 label node geometry. */
export function getDeviceLabelRect(
  device: Device,
  kind: DeviceLabelKind,
): { x: number; y: number; width: number; height: number } {
  const { width, height } = getDeviceLabelSize(device, kind)
  const { dx, dy } = getDeviceLabelOffset(device, kind)
  const centerX = device.x + device.width / 2 + dx
  const centerY = device.y + device.height / 2 + dy
  return {
    x: Math.round(centerX - width / 2),
    y: Math.round(centerY - height / 2),
    width,
    height,
  }
}
