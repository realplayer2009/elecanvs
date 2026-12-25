import type { Device } from '@elecanvs/ir'
import { clampGenericOffset } from './genericComponent.js'

export const PORT_LABEL_MARKUP = [
  { tagName: 'rect', selector: 'labelBg' },
  { tagName: 'text', selector: 'text', attrs: { fill: '#334155' } },
]

export function getPortLabelSize(label: string, fontSize: number) {
  const width = Math.max(
    14,
    [...label].reduce(
      (sum, char) => sum + (char.charCodeAt(0) > 255 ? fontSize : fontSize * 0.62),
      0,
    ) + 8,
  )
  return { width, height: fontSize + 8 }
}

export function getPortLabelBgAttrs(
  label: string,
  side: Device['ports'][number]['side'],
  fontSize: number,
) {
  const { width, height } = getPortLabelSize(label, fontSize)
  const x = side === 'left' ? -3 : side === 'right' ? -width + 3 : -width / 2
  return {
    x,
    y: -8,
    width,
    height,
    rx: 2,
    fill: '#ffffff',
    fillOpacity: 0.96,
    stroke: '#cbd5e1',
    strokeWidth: 0.5,
    pointerEvents: 'none',
  }
}

export interface PortLabelLayout {
  id: string
  side: Device['ports'][number]['side']
  x: number
  y: number
  labelWidth: number
  labelHeight: number
}

export function getPortLabelShifts(
  layouts: PortLabelLayout[],
  device: Pick<Device, 'width' | 'height'>,
): Map<string, { x: number; y: number }> {
  const shifts = new Map<string, { x: number; y: number }>()
  for (const side of ['top', 'bottom', 'left', 'right'] as const) {
    const horizontal = side === 'top' || side === 'bottom'
    const axis = horizontal ? 'x' : 'y'
    const sizeAxis = horizontal ? 'labelWidth' : 'labelHeight'
    const dimension = horizontal ? device.width : device.height
    const sideLayouts = layouts
      .filter((layout) => layout.side === side)
      .sort((a, b) => a[axis] - b[axis])
    if (sideLayouts.length < 2) continue

    const positions = sideLayouts.map((layout) => {
      const half = layout[sizeAxis] / 2
      return Math.min(dimension - half - 3, Math.max(half + 3, layout[axis]))
    })
    const requiredGap = (index: number) =>
      (sideLayouts[index][sizeAxis] + sideLayouts[index + 1][sizeAxis]) / 2 + 2

    for (let pass = 0; pass < 12; pass += 1) {
      for (let index = 0; index < positions.length - 1; index += 1) {
        const deficit = requiredGap(index) - (positions[index + 1] - positions[index])
        if (deficit <= 0) continue
        const leftMin = sideLayouts[index][sizeAxis] / 2 + 3
        const rightMax = dimension - sideLayouts[index + 1][sizeAxis] / 2 - 3
        const leftMove = Math.min(deficit / 2, positions[index] - leftMin)
        const rightMove = Math.min(deficit / 2, rightMax - positions[index + 1])
        positions[index] -= leftMove
        positions[index + 1] += rightMove
      }
    }

    for (let index = 1; index < positions.length; index += 1) {
      positions[index] = Math.max(positions[index], positions[index - 1] + requiredGap(index - 1))
    }
    const last = positions.length - 1
    const overflow = positions[last] - (dimension - sideLayouts[last][sizeAxis] / 2 - 3)
    if (overflow > 0) {
      for (let index = 0; index < positions.length; index += 1) positions[index] -= overflow
    }

    sideLayouts.forEach((layout, index) => {
      shifts.set(layout.id, {
        x: horizontal ? positions[index] - layout.x : 0,
        y: horizontal ? 0 : positions[index] - layout.y,
      })
    })
  }

  const horizontalLayouts = layouts.filter(
    (layout) => layout.side === 'top' || layout.side === 'bottom',
  )
  const verticalLayouts = layouts.filter(
    (layout) => layout.side === 'left' || layout.side === 'right',
  )
  const labelRect = (layout: PortLabelLayout) => {
    const shift = shifts.get(layout.id) ?? { x: 0, y: 0 }
    const horizontal = layout.side === 'top' || layout.side === 'bottom'
    const centerX = horizontal
      ? layout.x + shift.x
      : layout.side === 'left'
        ? 14 + layout.labelWidth / 2 - 3
        : device.width - 14 - layout.labelWidth / 2 + 3
    const centerY = horizontal
      ? layout.side === 'top'
        ? 14
        : device.height - 14
      : layout.y + shift.y
    return {
      x: centerX - layout.labelWidth / 2,
      y: centerY - layout.labelHeight / 2,
      width: layout.labelWidth,
      height: layout.labelHeight,
    }
  }
  const overlaps = (a: ReturnType<typeof labelRect>, b: ReturnType<typeof labelRect>) =>
    a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y

  for (let pass = 0; pass < 12; pass += 1) {
    for (const vertical of verticalLayouts) {
      for (const horizontal of horizontalLayouts) {
        const verticalRect = labelRect(vertical)
        const horizontalRect = labelRect(horizontal)
        if (!overlaps(verticalRect, horizontalRect)) continue
        const currentShift = shifts.get(vertical.id) ?? { x: 0, y: 0 }
        const currentCenter = vertical.y + currentShift.y
        const half = vertical.labelHeight / 2
        const down = horizontalRect.y + horizontalRect.height + 2 + half
        const up = horizontalRect.y - 2 - half
        const min = half + 3
        const max = device.height - half - 3
        const candidates = [down, up].filter((value) => value >= min && value <= max)
        candidates.sort((a, b) => Math.abs(a - currentCenter) - Math.abs(b - currentCenter))
        if (candidates.length > 0) {
          shifts.set(vertical.id, { x: 0, y: candidates[0] - vertical.y })
        }
      }
    }
  }

  return shifts
}

function portPairKey(port: Device['ports'][number]): string {
  return port.pinNumber || port.label || port.id
}

export function getAlignedPortOffset(device: Device, port: Device['ports'][number]): number {
  const oppositeSide =
    port.side === 'left'
      ? 'right'
      : port.side === 'right'
        ? 'left'
        : port.side === 'top'
          ? 'bottom'
          : 'top'
  const peers = device.ports.filter((candidate) => candidate.side === oppositeSide)
  const paired = peers.find((candidate) => portPairKey(candidate) === portPairKey(port))
  if (paired) return Math.round(((port.offset + paired.offset) / 2) * 10000) / 10000
  const sameSide = device.ports.filter((candidate) => candidate.side === port.side)
  if (sameSide.length === 1 && peers.length === 1) {
    return Math.round(((port.offset + peers[0].offset) / 2) * 10000) / 10000
  }
  return port.offset
}

/**
 * Build the X6 `ports.items` array for a device. In overview LOD we skip all
 * label width/shift/background measuring and emit only exact anchor coords, so
 * large drawings keep identical wire endpoints without thousands of tiny SVG
 * label rects/texts and lodash `baseMerge` overhead.
 */
export function buildDevicePortItems(
  device: Device,
  isGeneric: boolean,
  isHorizontalStrip: boolean,
  overview = false,
): Record<string, unknown>[] {
  const fontSize = isHorizontalStrip ? 7.5 : 8.5
  const baseLayouts = device.ports.map((p) => {
    const offset = isGeneric ? clampGenericOffset(p.offset) : getAlignedPortOffset(device, p)
    const x =
      p.side === 'left' ? 0 : p.side === 'right' ? device.width : Math.round(device.width * offset)
    const y =
      p.side === 'top'
        ? 0
        : p.side === 'bottom'
          ? device.height
          : Math.round(device.height * offset)
    const displayLabel = isHorizontalStrip
      ? (p.label.match(/([LR]\d*)$/i)?.[1] ?? p.id.match(/([LR]\d*)$/i)?.[1] ?? p.label)
      : p.label
    return { port: p, id: p.id, side: p.side, displayLabel, x, y }
  })
  if (overview) {
    return baseLayouts.map(({ id, side, x, y }) => ({ id, group: side, args: { x, y } }))
  }
  const portLayouts = baseLayouts.map((layout) => {
    const labelSize = getPortLabelSize(layout.displayLabel, fontSize)
    return {
      ...layout,
      labelWidth: labelSize.width,
      labelHeight: labelSize.height,
    }
  })
  const labelShifts = getPortLabelShifts(portLayouts, device)
  return portLayouts.map(({ port: p, displayLabel, x, y }) => {
    const shift = labelShifts.get(p.id) ?? { x: 0, y: 0 }
    const horizontal = p.side === 'top' || p.side === 'bottom'

    return {
      id: p.id,
      group: p.side,
      args: { x, y },
      label: {
        position: {
          name: 'inside',
          args: horizontal
            ? { x: shift.x, y: p.side === 'top' ? 14 : -14 }
            : { x: p.side === 'left' ? 14 : -14, y: shift.y },
        },
      },
      attrs: {
        text: { text: displayLabel },
        labelBg: getPortLabelBgAttrs(displayLabel, p.side, fontSize),
        circle: {
          title: `${p.id} (${p.electricalType})`,
          stroke: p.optional
            ? '#94a3b8'
            : p.electricalType === 'power_pos'
              ? '#dc2626'
              : p.electricalType === 'power_neg'
                ? '#2563eb'
                : '#0f172a',
        },
      },
    }
  })
}

export function buildDevicePortGroups(
  isTerminalStrip: boolean,
  isGeneric: boolean,
  isHorizontalStrip: boolean,
  overview = false,
): Record<string, unknown> {
  if (overview) {
    const minimalGroup = () => ({
      position: { name: 'absolute' },
      attrs: {
        circle: { r: 2, magnet: true, stroke: '#64748b', strokeWidth: 0.8, fill: '#fff' },
      },
    })
    return {
      top: minimalGroup(),
      bottom: minimalGroup(),
      left: minimalGroup(),
      right: minimalGroup(),
    }
  }
  const insideLabel = {
    markup: PORT_LABEL_MARKUP,
    position: { name: 'inside', args: { offset: 14 } },
  }
  if (isTerminalStrip || isGeneric) {
    const hFont = isHorizontalStrip ? 7.5 : 8.5
    return {
      top: {
        position: { name: 'absolute' },
        attrs: {
          circle: { r: 4, magnet: true, stroke: '#2563eb', strokeWidth: 1.5, fill: '#fff' },
          text: { fontSize: hFont, fill: '#475569', textAnchor: 'middle' },
        },
        label: insideLabel,
      },
      bottom: {
        position: { name: 'absolute' },
        attrs: {
          circle: { r: 4, magnet: true, stroke: '#2563eb', strokeWidth: 1.5, fill: '#fff' },
          text: { fontSize: hFont, fill: '#475569', textAnchor: 'middle' },
        },
        label: insideLabel,
      },
      left: {
        position: { name: 'absolute' },
        attrs: {
          circle: { r: 4, magnet: true, stroke: '#2563eb', strokeWidth: 1.5, fill: '#fff' },
          text: { fontSize: 8.5, fill: '#334155', textAnchor: 'start' },
        },
        label: insideLabel,
      },
      right: {
        position: { name: 'absolute' },
        attrs: {
          circle: { r: 4, magnet: true, stroke: '#2563eb', strokeWidth: 1.5, fill: '#fff' },
          text: { fontSize: 8.5, fill: '#334155', textAnchor: 'end' },
        },
        label: insideLabel,
      },
    }
  }
  return {
    top: {
      position: { name: 'absolute' },
      attrs: {
        circle: { r: 4, magnet: true, stroke: '#2563eb', strokeWidth: 1.5, fill: '#fff' },
        text: { fontSize: 9, fill: '#475569', textAnchor: 'middle' },
      },
      label: insideLabel,
    },
    bottom: {
      position: { name: 'absolute' },
      attrs: {
        circle: { r: 4, magnet: true, stroke: '#2563eb', strokeWidth: 1.5, fill: '#fff' },
        text: { fontSize: 9, fill: '#475569', textAnchor: 'middle' },
      },
      label: insideLabel,
    },
    left: {
      position: { name: 'absolute' },
      attrs: {
        circle: { r: 4, magnet: true, stroke: '#2563eb', strokeWidth: 1.5, fill: '#fff' },
        text: { fontSize: 8.5, fill: '#334155', textAnchor: 'start' },
      },
      label: insideLabel,
    },
    right: {
      position: { name: 'absolute' },
      attrs: {
        circle: { r: 4, magnet: true, stroke: '#2563eb', strokeWidth: 1.5, fill: '#fff' },
        text: { fontSize: 8.5, fill: '#334155', textAnchor: 'end' },
      },
      label: insideLabel,
    },
  }
}
