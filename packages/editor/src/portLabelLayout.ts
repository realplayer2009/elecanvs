import type { Device } from '@elecanvs/ir'
import { clampGenericOffset } from './genericComponent.js'

export const PORT_LABEL_MARKUP = [
  { tagName: 'rect', selector: 'labelBg' },
  { tagName: 'text', selector: 'text', attrs: { fill: '#334155' } },
]

export const PORT_LABEL_GAP = 15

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
  const x = side === 'left' ? -width + 4 : side === 'right' ? -4 : -width / 2
  return {
    x,
    y: -height / 2,
    width,
    height,
    rx: 2,
    fill: 'none',
    fillOpacity: 0,
    stroke: 'none',
    strokeWidth: 0,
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
    const sideLayouts = layouts
      .filter((layout) => layout.side === side)
      .sort((a, b) => a[axis] - b[axis])
    if (sideLayouts.length < 2) continue

    const positions = sideLayouts.map((layout) => layout[axis])
    const requiredGap = (index: number) =>
      (sideLayouts[index][sizeAxis] + sideLayouts[index + 1][sizeAxis]) / 2 + 2

    for (let index = 1; index < positions.length; index += 1) {
      positions[index] = Math.max(positions[index], positions[index - 1] + requiredGap(index - 1))
    }
    const last = positions.length - 1
    const overflow = positions[last] - sideLayouts[last][axis]
    if (overflow > 0) {
      for (let index = 0; index < positions.length; index += 1) positions[index] -= overflow / 2
    }

    sideLayouts.forEach((layout, index) => {
      shifts.set(layout.id, {
        x: horizontal ? positions[index] - layout.x : 0,
        y: horizontal ? 0 : positions[index] - layout.y,
      })
    })
  }

  // Bottom labels are the usual collision hotspot (CH5/GP21 … CH8/GP24 on a
  // controller). Axis spreading alone only centres the overflow; keep the port
  // anchors fixed and alternate crowded labels into one outward second row.
  const bottomLayouts = layouts
    .filter((layout) => layout.side === 'bottom')
    .sort((a, b) => a.x + (shifts.get(a.id)?.x ?? 0) - (b.x + (shifts.get(b.id)?.x ?? 0)))
  const bottomRequiredWidth = bottomLayouts.reduce((sum, layout) => sum + layout.labelWidth + 2, 0)
  const bottomHasCollision = bottomLayouts.length > 1 && bottomRequiredWidth > device.width
  bottomLayouts.forEach((layout, index) => {
    const current = shifts.get(layout.id) ?? { x: 0, y: 0 }
    shifts.set(layout.id, {
      ...current,
      y: bottomHasCollision && index % 2 === 1 ? layout.labelHeight + 4 : 0,
    })
  })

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
        ? -PORT_LABEL_GAP + 4 - layout.labelWidth / 2
        : device.width + PORT_LABEL_GAP - 4 + layout.labelWidth / 2
    const centerY = horizontal
      ? (layout.side === 'top' ? -PORT_LABEL_GAP : device.height + PORT_LABEL_GAP) + shift.y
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
        const candidates = [down, up]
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
  hidePortLabels = false,
  portLabelsInside = false,
  rotation = 0,
  genericFontSize = 8.5,
  fontSizeOverride?: number,
): Record<string, unknown>[] {
  const fontSize = fontSizeOverride ?? (isHorizontalStrip ? 7.5 : isGeneric ? genericFontSize : 8.5)
  const disabledMarkup = [{ tagName: 'path', selector: 'circle' }]
  const disabledCircleAttrs = {
    d: 'M -4 -4 L 4 4 M 4 -4 L -4 4',
    fill: 'none',
    stroke: '#94a3b8',
    strokeWidth: 1.5,
    strokeLinecap: 'round',
    magnet: false,
    pointerEvents: 'none',
  }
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
    return baseLayouts.map(({ port: p, id, side, x, y }) =>
      p.disabled
        ? {
            id,
            group: side,
            args: { x, y },
            markup: disabledMarkup,
            attrs: { circle: { ...disabledCircleAttrs, title: `${p.id} (未使用端口)` } },
          }
        : { id, group: side, args: { x, y } },
    )
  }
  if (hidePortLabels) {
    // Compact glyphs such as power flags draw their own label inside the SVG;
    // an extra boxed port label would cover the stem.
    return baseLayouts.map(({ port: p, id, side, x, y }) =>
      p.disabled
        ? {
            id,
            group: side,
            args: { x, y },
            markup: disabledMarkup,
            attrs: { circle: { ...disabledCircleAttrs, title: `${p.id} (未使用端口)` } },
          }
        : {
            id,
            group: side,
            args: { x, y },
            attrs: { circle: { title: `${p.id} (${p.electricalType})` } },
          },
    )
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
    const labelAngle = rotation === 0 ? 0 : -rotation
    const labelArgs = horizontal
      ? {
          x: shift.x,
          y: portLabelsInside
            ? p.side === 'top'
              ? PORT_LABEL_GAP
              : -PORT_LABEL_GAP
            : p.side === 'top'
              ? -PORT_LABEL_GAP
              : PORT_LABEL_GAP,
          attrs: { '.': { y: 0 } },
          angle: labelAngle,
        }
      : {
          x: portLabelsInside
            ? p.side === 'left'
              ? PORT_LABEL_GAP
              : -PORT_LABEL_GAP
            : p.side === 'left'
              ? -PORT_LABEL_GAP
              : PORT_LABEL_GAP,
          y: shift.y,
          attrs: { '.': { y: 0 } },
          angle: labelAngle,
        }

    const circleAttrs = p.disabled
      ? { ...disabledCircleAttrs, title: `${p.id} (未使用端口)` }
      : {
          title: `${p.id} (${p.electricalType})`,
          stroke: p.optional
            ? '#94a3b8'
            : p.electricalType === 'power_pos'
              ? '#dc2626'
              : p.electricalType === 'power_neg'
                ? '#2563eb'
                : '#0f172a',
        }
    return {
      id: p.id,
      group: p.side,
      args: { x, y },
      ...(p.disabled ? { markup: disabledMarkup } : {}),
      label: {
        position: {
          name: 'outside',
          args: labelArgs,
        },
      },
      attrs: {
        text: {
          text: displayLabel,
          y: 0,
          stroke: '#ffffff',
          strokeWidth: 2.5,
          strokeLinejoin: 'round',
          paintOrder: 'stroke',
          textAnchor: horizontal
            ? 'middle'
            : portLabelsInside
              ? p.side === 'left'
                ? 'start'
                : 'end'
              : p.side === 'left'
                ? 'end'
                : 'start',
          dominantBaseline: 'middle',
          ...(p.disabled ? { fill: '#94a3b8' } : {}),
        },
        labelBg: getPortLabelBgAttrs(displayLabel, p.side, fontSize),
        circle: circleAttrs,
      },
    }
  })
}

/**
 * No-op port label layout used by the overview LOD (see x6Adapter's
 * `registerPortLabelLayout` call). Overview hides port labels, and X6's stock
 * layouts deep-merge option objects for every port on every layout pass, which
 * dominates import time on large diagrams.
 */
export const OVERVIEW_PORT_LABEL_LAYOUT = 'elecanvs-overview'

export function buildDevicePortGroups(
  isTerminalStrip: boolean,
  isGeneric: boolean,
  isHorizontalStrip: boolean,
  overview = false,
  genericFontSize = 8.5,
  fontSizeOverride?: number,
): Record<string, unknown> {
  if (overview) {
    const minimalGroup = () => ({
      position: { name: 'absolute' },
      label: { position: { name: OVERVIEW_PORT_LABEL_LAYOUT } },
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
  const portLabel = {
    markup: PORT_LABEL_MARKUP,
    position: { name: 'outside', args: { offset: PORT_LABEL_GAP } },
  }
  if (isTerminalStrip || isGeneric) {
    const hFont = fontSizeOverride ?? (isHorizontalStrip ? 7.5 : isGeneric ? genericFontSize : 8.5)
    const vFont = fontSizeOverride ?? (isGeneric ? genericFontSize : 8.5)
    return {
      top: {
        position: { name: 'absolute' },
        attrs: {
          circle: { r: 4, magnet: true, stroke: '#2563eb', strokeWidth: 1.5, fill: '#fff' },
          text: { fontSize: hFont, fill: '#475569', textAnchor: 'middle' },
        },
        label: portLabel,
      },
      bottom: {
        position: { name: 'absolute' },
        attrs: {
          circle: { r: 4, magnet: true, stroke: '#2563eb', strokeWidth: 1.5, fill: '#fff' },
          text: { fontSize: hFont, fill: '#475569', textAnchor: 'middle' },
        },
        label: portLabel,
      },
      left: {
        position: { name: 'absolute' },
        attrs: {
          circle: { r: 4, magnet: true, stroke: '#2563eb', strokeWidth: 1.5, fill: '#fff' },
          text: { fontSize: vFont, fill: '#334155', textAnchor: 'end' },
        },
        label: portLabel,
      },
      right: {
        position: { name: 'absolute' },
        attrs: {
          circle: { r: 4, magnet: true, stroke: '#2563eb', strokeWidth: 1.5, fill: '#fff' },
          text: {
            fontSize: vFont,
            fill: '#334155',
            textAnchor: 'start',
          },
        },
        label: portLabel,
      },
    }
  }
  const hFont = fontSizeOverride ?? 9
  const vFont = fontSizeOverride ?? 8.5
  return {
    top: {
      position: { name: 'absolute' },
      attrs: {
        circle: { r: 4, magnet: true, stroke: '#2563eb', strokeWidth: 1.5, fill: '#fff' },
        text: { fontSize: hFont, fill: '#475569', textAnchor: 'middle' },
      },
      label: portLabel,
    },
    bottom: {
      position: { name: 'absolute' },
      attrs: {
        circle: { r: 4, magnet: true, stroke: '#2563eb', strokeWidth: 1.5, fill: '#fff' },
        text: { fontSize: hFont, fill: '#475569', textAnchor: 'middle' },
      },
      label: portLabel,
    },
    left: {
      position: { name: 'absolute' },
      attrs: {
        circle: { r: 4, magnet: true, stroke: '#2563eb', strokeWidth: 1.5, fill: '#fff' },
        text: { fontSize: vFont, fill: '#334155', textAnchor: 'end' },
      },
      label: portLabel,
    },
    right: {
      position: { name: 'absolute' },
      attrs: {
        circle: { r: 4, magnet: true, stroke: '#2563eb', strokeWidth: 1.5, fill: '#fff' },
        text: { fontSize: vFont, fill: '#334155', textAnchor: 'start' },
      },
      label: portLabel,
    },
  }
}
