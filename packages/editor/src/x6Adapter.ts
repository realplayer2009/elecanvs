import type {
  CrossSheetReference,
  Device,
  DocumentDiff,
  ElecanvsDocument,
  ErcIssue,
  GroupBox,
  Point,
  PowerBus,
  SignalType,
  Wire,
  WireLabelPosition,
} from '@elecanvs/ir'
import { buildDeviceSvgDataUrl, resolveSymbol } from '@elecanvs/symbols'
import { buildTerminalStripSvgDataUrl, getTerminalStripSpec } from '@elecanvs/terminal-plugin'
import {
  buildGenericComponentSvgDataUrl,
  clampGenericOffset,
  isGenericComponent,
} from './genericComponent.js'
import { localize } from './i18n.js'
import { Model, type Graph } from '@antv/x6'

const PORT_LABEL_MARKUP = [
  { tagName: 'rect', selector: 'labelBg' },
  { tagName: 'text', selector: 'text', attrs: { fill: '#334155' } },
]

function getPortLabelSize(label: string, fontSize: number) {
  const width = Math.max(
    14,
    [...label].reduce(
      (sum, char) => sum + (char.charCodeAt(0) > 255 ? fontSize : fontSize * 0.62),
      0,
    ) + 8,
  )
  return { width, height: fontSize + 8 }
}

function getPortLabelBgAttrs(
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

function getPortLabelShifts(
  layouts: Array<{
    id: string
    side: Device['ports'][number]['side']
    x: number
    y: number
    labelWidth: number
    labelHeight: number
  }>,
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
  const labelRect = (layout: (typeof layouts)[number]) => {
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

export function roundVertices(points: Array<{ x: number; y: number }>): Point[] {
  return points.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) }))
}

export function pointsEqual(a?: Point[], b?: Point[]): boolean {
  const arrA = a ?? []
  const arrB = b ?? []
  if (arrA.length !== arrB.length) return false
  for (let i = 0; i < arrA.length; i++) {
    if (arrA[i].x !== arrB[i].x || arrA[i].y !== arrB[i].y) return false
  }
  return true
}

export function getNonCollinearRoutePoints(points: Array<{ x: number; y: number }>): Point[] {
  if (points.length <= 2) return roundVertices(points)
  const result: Point[] = [{ x: Math.round(points[0].x), y: Math.round(points[0].y) }]
  for (let i = 1; i < points.length - 1; i++) {
    const prev = result[result.length - 1]
    const curr = { x: Math.round(points[i].x), y: Math.round(points[i].y) }
    const next = { x: Math.round(points[i + 1].x), y: Math.round(points[i + 1].y) }
    const cross = (curr.x - prev.x) * (next.y - prev.y) - (curr.y - prev.y) * (next.x - prev.x)
    if (cross !== 0) {
      result.push(curr)
    }
  }
  const last = points[points.length - 1]
  result.push({ x: Math.round(last.x), y: Math.round(last.y) })
  return result
}

export function normalizeWireLabelPosition(pos: unknown): WireLabelPosition | undefined {
  if (typeof pos === 'number' && Number.isFinite(pos)) {
    return { distance: Number(pos.toFixed(4)) }
  }
  if (!pos || typeof pos !== 'object') return undefined
  const raw = pos as Record<string, unknown>
  if (typeof raw.distance !== 'number' || !Number.isFinite(raw.distance)) return undefined
  const out: WireLabelPosition = {
    distance: Number(raw.distance.toFixed(4)),
  }
  if (typeof raw.offset === 'number' && Number.isFinite(raw.offset)) {
    out.offset = Number(raw.offset.toFixed(1))
  } else if (raw.offset && typeof raw.offset === 'object') {
    const off = raw.offset as Record<string, unknown>
    if (
      typeof off.x === 'number' &&
      Number.isFinite(off.x) &&
      typeof off.y === 'number' &&
      Number.isFinite(off.y)
    ) {
      out.offset = { x: Number(off.x.toFixed(1)), y: Number(off.y.toFixed(1)) }
    }
  }
  if (typeof raw.angle === 'number' && Number.isFinite(raw.angle)) {
    out.angle = Number(raw.angle.toFixed(1))
  }
  if (raw.options && typeof raw.options === 'object') {
    const opt = raw.options as Record<string, unknown>
    const cleanOpt: NonNullable<WireLabelPosition['options']> = {}
    for (const key of [
      'absoluteDistance',
      'reverseDistance',
      'absoluteOffset',
      'keepGradient',
      'ensureLegibility',
    ] as const) {
      if (typeof opt[key] === 'boolean') cleanOpt[key] = opt[key]
    }
    if (Object.keys(cleanOpt).length > 0) out.options = cleanOpt
  }
  return out
}

export function labelPositionsEqual(a?: WireLabelPosition, b?: WireLabelPosition): boolean {
  if (!a && !b) return true
  if (!a || !b) return false
  return JSON.stringify(a) === JSON.stringify(b)
}

export const SIGNAL_COLORS: Record<SignalType, string> = {
  dc_control: '#dc2626',
  ac_power: '#0f172a',
  ct_current: '#059669',
  vt_voltage: '#0284c7',
  power_24v: '#dc2626',
  power_gnd: '#334155',
  can_bus: '#7c3aed',
  ethercat: '#0891b2',
  rs485: '#d97706',
  pwm: '#db2777',
  io_signal: '#2563eb',
  safety: '#ea580c',
  shield: '#64748b',
  ground: '#15803d',
  generic: '#475569',
}

export function getWireColor(wire: Wire): string {
  return SIGNAL_COLORS[wire.signalType] ?? '#334155'
}

export type DeviceLabelKind = 'tag' | 'name'

export function getDeviceLabelId(deviceId: string, kind: DeviceLabelKind): string {
  return `${deviceId}__label_${kind}`
}

export function shouldRenderDeviceLabels(device: Device): boolean {
  return !['text_annotation', 'group_box', 'cross_sheet_reference'].includes(device.symbolId)
}

export function getDeviceLabelOffset(
  device: Device,
  kind: DeviceLabelKind,
): { dx: number; dy: number } {
  const fallbackDy = kind === 'tag' ? -device.height / 2 - 14 : device.height / 2 + 16
  const dx = Number(device.meta?.[`${kind}LabelDx`] ?? 0)
  const dy = Number(device.meta?.[`${kind}LabelDy`] ?? fallbackDy)
  return {
    dx: Number.isFinite(dx) ? dx : 0,
    dy: Number.isFinite(dy) ? dy : fallbackDy,
  }
}

export function deviceLabelToX6Node(
  device: Device,
  kind: DeviceLabelKind,
): Record<string, unknown> {
  const text = kind === 'tag' ? device.tag : device.name
  const fontSize = kind === 'tag' ? 11.5 : 10.5
  const width = Math.max(
    kind === 'tag' ? 56 : 96,
    Math.min(260, Math.ceil(text.length * (kind === 'tag' ? 8 : 11)) + 18),
  )
  const height = 20
  const { dx, dy } = getDeviceLabelOffset(device, kind)
  const centerX = device.x + device.width / 2 + dx
  const centerY = device.y + device.height / 2 + dy
  return {
    id: getDeviceLabelId(device.id, kind),
    shape: 'rect',
    x: Math.round(centerX - width / 2),
    y: Math.round(centerY - height / 2),
    width,
    height,
    zIndex: 0,
    selectable: false,
    movable: true,
    data: { kind: 'device_label', deviceId: device.id, labelKind: kind },
    attrs: {
      body: { fill: 'transparent', stroke: 'none' },
      label: {
        text,
        fill: kind === 'tag' ? '#0f172a' : '#475569',
        fontSize,
        fontWeight: kind === 'tag' ? 700 : 500,
        textAnchor: 'middle',
        textVerticalAnchor: 'middle',
        fontFamily:
          kind === 'tag'
            ? 'ui-monospace, SFMono-Regular, Menlo, monospace'
            : 'Inter, system-ui, sans-serif',
        textWrap: { width: width - 10, height: height - 2, ellipsis: true },
      },
    },
    label: { position: { name: 'center' } },
  }
}

export function getDeviceLabelNodes(device: Device): Array<Record<string, unknown>> {
  if (!shouldRenderDeviceLabels(device)) return []
  return [deviceLabelToX6Node(device, 'tag'), deviceLabelToX6Node(device, 'name')]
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

export function deviceToX6Node(device: Device): Record<string, unknown> {
  if (device.symbolId === 'text_annotation') {
    return textAnnotationToX6Node(device)
  }
  if (
    device.symbolId === 'group_box' ||
    (device.itemKind === 'annotation' && device.symbolId === 'group_box')
  ) {
    return groupBoxToX6Node({
      id: device.id,
      label: device.meta?.label ? String(device.meta.label) : device.name,
      description: device.meta?.description ? String(device.meta.description) : undefined,
      x: device.x,
      y: device.y,
      width: device.width,
      height: device.height,
      color: device.meta?.color ? String(device.meta.color) : undefined,
    })
  }
  if (device.symbolId === 'cross_sheet_reference') {
    return crossSheetReferenceToX6Node({
      id: device.id,
      targetSheetId: device.meta?.targetSheetId ? String(device.meta.targetSheetId) : '',
      signal: device.meta?.signal ? String(device.meta.signal) : device.name,
      targetRef: device.meta?.targetRef ? String(device.meta.targetRef) : undefined,
      direction: normalizeDirection(device.meta?.direction),
      x: device.x,
      y: device.y,
      width: device.width,
      height: device.height,
      color: device.meta?.color ? String(device.meta.color) : undefined,
    })
  }
  const isTerminalStrip =
    device.symbolId === 'terminal_block' || device.symbolId === 'terminal_strip'
  const isGeneric = isGenericComponent(device)
  const terminalSpec = isTerminalStrip ? getTerminalStripSpec(device) : undefined
  const isHorizontalStrip = terminalSpec?.orientation === 'horizontal'
  const sym = isTerminalStrip ? undefined : resolveSymbol(device.symbolId)
  const imageHref = isTerminalStrip
    ? buildTerminalStripSvgDataUrl(device)
    : isGeneric
      ? buildGenericComponentSvgDataUrl(device)
      : sym
        ? buildDeviceSvgDataUrl(sym, device.tag, device.name)
        : ''

  const portGroups =
    isTerminalStrip || isGeneric
      ? {
          top: {
            position: { name: 'absolute' },
            attrs: {
              circle: { r: 4, magnet: true, stroke: '#2563eb', strokeWidth: 1.5, fill: '#fff' },
              text: {
                fontSize: isHorizontalStrip ? 7.5 : 8.5,
                fill: '#475569',
                textAnchor: 'middle',
              },
            },
            label: {
              markup: PORT_LABEL_MARKUP,
              position: { name: 'inside', args: { offset: 14 } },
            },
          },
          bottom: {
            position: { name: 'absolute' },
            attrs: {
              circle: { r: 4, magnet: true, stroke: '#2563eb', strokeWidth: 1.5, fill: '#fff' },
              text: {
                fontSize: isHorizontalStrip ? 7.5 : 8.5,
                fill: '#475569',
                textAnchor: 'middle',
              },
            },
            label: {
              markup: PORT_LABEL_MARKUP,
              position: { name: 'inside', args: { offset: 14 } },
            },
          },
          left: {
            position: { name: 'absolute' },
            attrs: {
              circle: { r: 4, magnet: true, stroke: '#2563eb', strokeWidth: 1.5, fill: '#fff' },
              text: { fontSize: 8.5, fill: '#334155', textAnchor: 'start' },
            },
            label: {
              markup: PORT_LABEL_MARKUP,
              position: { name: 'inside', args: { offset: 14 } },
            },
          },
          right: {
            position: { name: 'absolute' },
            attrs: {
              circle: { r: 4, magnet: true, stroke: '#2563eb', strokeWidth: 1.5, fill: '#fff' },
              text: { fontSize: 8.5, fill: '#334155', textAnchor: 'end' },
            },
            label: {
              markup: PORT_LABEL_MARKUP,
              position: { name: 'inside', args: { offset: 14 } },
            },
          },
        }
      : {
          top: {
            position: { name: 'absolute' },
            attrs: {
              circle: { r: 4, magnet: true, stroke: '#2563eb', strokeWidth: 1.5, fill: '#fff' },
              text: { fontSize: 9, fill: '#475569', textAnchor: 'middle' },
            },
            label: {
              markup: PORT_LABEL_MARKUP,
              position: { name: 'inside', args: { offset: 14 } },
            },
          },
          bottom: {
            position: { name: 'absolute' },
            attrs: {
              circle: { r: 4, magnet: true, stroke: '#2563eb', strokeWidth: 1.5, fill: '#fff' },
              text: { fontSize: 9, fill: '#475569', textAnchor: 'middle' },
            },
            label: {
              markup: PORT_LABEL_MARKUP,
              position: { name: 'inside', args: { offset: 14 } },
            },
          },
          left: {
            position: { name: 'absolute' },
            attrs: {
              circle: { r: 4, magnet: true, stroke: '#2563eb', strokeWidth: 1.5, fill: '#fff' },
              text: { fontSize: 8.5, fill: '#334155', textAnchor: 'start' },
            },
            label: {
              markup: PORT_LABEL_MARKUP,
              position: { name: 'inside', args: { offset: 14 } },
            },
          },
          right: {
            position: { name: 'absolute' },
            attrs: {
              circle: { r: 4, magnet: true, stroke: '#2563eb', strokeWidth: 1.5, fill: '#fff' },
              text: { fontSize: 8.5, fill: '#334155', textAnchor: 'end' },
            },
            label: {
              markup: PORT_LABEL_MARKUP,
              position: { name: 'inside', args: { offset: 14 } },
            },
          },
        }

  const portLayouts = device.ports.map((p) => {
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
    const labelSize = getPortLabelSize(displayLabel, isHorizontalStrip ? 7.5 : 8.5)

    return {
      port: p,
      id: p.id,
      side: p.side,
      displayLabel,
      x,
      y,
      labelWidth: labelSize.width,
      labelHeight: labelSize.height,
    }
  })
  const labelShifts = getPortLabelShifts(portLayouts, device)
  const items = portLayouts.map(({ port: p, displayLabel, x, y }) => {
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
        labelBg: getPortLabelBgAttrs(displayLabel, p.side, isHorizontalStrip ? 7.5 : 8.5),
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

  const hasSubdiagram = Boolean(device.childSheetId && !isTerminalStrip)
  const badgeX = device.width - 10
  const badgeY = -7

  return {
    id: device.id,
    shape: 'image',
    x: device.x,
    y: device.y,
    width: device.width,
    height: device.height,
    angle: device.rotation ?? 0,
    zIndex: 2,
    imageUrl: imageHref,
    ...(hasSubdiagram
      ? {
          markup: [
            { tagName: 'rect', selector: 'subdiagramFrame' },
            { tagName: 'image', selector: 'image' },
            { tagName: 'rect', selector: 'subdiagramBadgeBg' },
            { tagName: 'path', selector: 'subdiagramBadgeIcon' },
            { tagName: 'text', selector: 'label' },
          ],
        }
      : {}),
    attrs: {
      body: {
        fill: 'transparent',
      },
      image: {
        'xlink:href': imageHref,
        width: device.width,
        height: device.height,
      },
      ...(hasSubdiagram
        ? {
            subdiagramFrame: {
              x: -3,
              y: -3,
              width: device.width + 6,
              height: device.height + 6,
              rx: 4,
              ry: 4,
              fill: 'rgba(13, 148, 136, 0.04)',
              stroke: '#0d9488',
              strokeWidth: 1.5,
              strokeDasharray: '5 3',
              pointerEvents: 'none',
              'data-child-sheet-id': device.childSheetId,
            },
            subdiagramBadgeBg: {
              x: badgeX,
              y: badgeY,
              width: 14,
              height: 14,
              rx: 3,
              ry: 3,
              fill: '#0d9488',
              stroke: '#ffffff',
              strokeWidth: 1,
              pointerEvents: 'none',
            },
            subdiagramBadgeIcon: {
              d: `M ${badgeX + 4} ${badgeY + 10} L ${badgeX + 10} ${badgeY + 4} M ${badgeX + 5.5} ${badgeY + 4} L ${badgeX + 10} ${badgeY + 4} L ${badgeX + 10} ${badgeY + 8.5}`,
              fill: 'none',
              stroke: '#ffffff',
              strokeWidth: 1.5,
              strokeLinecap: 'round',
              strokeLinejoin: 'round',
              pointerEvents: 'none',
            },
          }
        : {}),
      label: {
        text: '',
        refX: '50%',
        refY: -16,
        textAnchor: 'middle',
        fontSize: 11.5,
        fontWeight: 700,
        fill: '#0f172a',
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
      },
    },
    ports: {
      groups: portGroups,
      items,
    },
    data: {
      kind: 'device',
      tag: device.tag,
      name: device.name,
      symbolId: device.symbolId,
      childSheetId: device.childSheetId,
    },
  }
}

export function textAnnotationToX6Node(device: Device): Record<string, unknown> {
  const fontSize = Number(device.meta?.fontSize ?? 14)
  const color = String(device.meta?.color ?? '#334155')
  return {
    id: device.id,
    shape: 'rect',
    x: device.x,
    y: device.y,
    width: device.width,
    height: device.height,
    zIndex: 3,
    attrs: {
      body: {
        fill: 'transparent',
        stroke: 'none',
      },
      label: {
        text: device.name,
        fill: color,
        fontSize: Number.isFinite(fontSize) ? fontSize : 14,
        fontWeight: 500,
        textAnchor: 'middle',
        textVerticalAnchor: 'middle',
        fontFamily: 'Inter, system-ui, sans-serif',
        textWrap: {
          width: Math.max(40, device.width - 16),
          height: Math.max(20, device.height - 8),
          ellipsis: false,
        },
      },
    },
    label: { position: { name: 'center' } },
    data: { kind: 'device', symbolId: 'text_annotation' },
  }
}

export function getManhattanExcludeNodes(doc: ElecanvsDocument): string[] {
  const ids = new Set<string>()
  for (const g of doc.groups ?? []) ids.add(g.id)
  for (const d of doc.devices) {
    if (d.symbolId === 'group_box') ids.add(d.id)
    if (shouldRenderDeviceLabels(d)) {
      ids.add(getDeviceLabelId(d.id, 'tag'))
      ids.add(getDeviceLabelId(d.id, 'name'))
    }
  }
  return Array.from(ids).sort()
}

export function wireToX6Edge(
  wire: Wire,
  options?: { excludeNodes?: string[] },
): Record<string, unknown> {
  const color = getWireColor(wire)
  const hasManualVertices = Boolean(wire.vertices && wire.vertices.length > 0)
  const useManualOrth = Boolean(wire.manualRoute && hasManualVertices)
  const routerName = wire.routeMode ?? 'manhattan'
  const router = useManualOrth
    ? {
        name: 'orth',
        args: {
          padding: 16,
        },
      }
    : routerName === 'manhattan'
      ? {
          name: 'manhattan',
          args: {
            padding: 12,
            step: 10,
            maxDirectionChange: 90,
            maxLoopCount: 4000,
            ...(options?.excludeNodes?.length ? { excludeNodes: options.excludeNodes } : {}),
          },
        }
      : {
          name: routerName,
          args: {
            padding: 16,
          },
        }
  const labelPosition = wire.labelPosition ? structuredClone(wire.labelPosition) : 0.5
  return {
    id: wire.id,
    shape: 'edge',
    source: { cell: wire.source.deviceId, port: wire.source.portId },
    target: { cell: wire.target.deviceId, port: wire.target.portId },
    router,
    connector: {
      name: 'jumpover',
      args: {
        type: 'arc',
        size: 5,
        radius: 4,
      },
    },
    vertices: wire.vertices ? wire.vertices.map((p) => ({ x: p.x, y: p.y })) : [],
    attrs: {
      line: {
        stroke: color,
        strokeWidth: wire.signalType === 'power_24v' || wire.signalType === 'power_gnd' ? 2.4 : 1.8,
        strokeDasharray: wire.shielded ? '6 3' : undefined,
        targetMarker: { name: 'block', width: 5, height: 4, fill: color },
      },
    },
    labels: wire.label
      ? [
          {
            position: labelPosition,
            attrs: {
              label: {
                text: wire.label,
                fontSize: 10,
                fontWeight: 600,
                fill: '#0f172a',
                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
              },
              body: {
                fill: '#ffffff',
                stroke: color,
                strokeWidth: 0.8,
                rx: 4,
                ry: 4,
                refWidth: 6,
                refHeight: 2,
                refX: -3,
                refY: -1,
              },
            },
          },
        ]
      : [],
    data: {
      kind: 'wire',
      label: wire.label,
      signalType: wire.signalType,
      manualRoute: Boolean(wire.manualRoute),
    },
  }
}

export function renderDocumentToGraph(graph: Graph, doc: ElecanvsDocument): void {
  const groups = (doc.groups ?? []).map(groupBoxToX6Node)
  const buses = (doc.powerBuses ?? []).map(powerBusToX6Node)
  const references = (doc.references ?? []).map(crossSheetReferenceToX6Node)
  const nodes = doc.devices.map(deviceToX6Node)
  const labels = doc.devices.flatMap(getDeviceLabelNodes)
  const excludeNodes = getManhattanExcludeNodes(doc)
  const edges = doc.wires.map((wire) => wireToX6Edge(wire, { excludeNodes }))
  const schedule = (graph.renderer as unknown as { schedule?: { queue?: { clearJobs(): void } } })
    .schedule
  schedule?.queue?.clearJobs()
  graph.removeCells(graph.getEdges())
  graph.removeCells(graph.getNodes())
  const nextCells = Model.fromJSON({
    cells: [...groups, ...labels, ...buses, ...references, ...nodes, ...edges],
  })
  nextCells.forEach((cell) => graph.addCell(cell))
}

export function groupBoxToX6Node(group: GroupBox): Record<string, unknown> {
  return {
    id: group.id,
    shape: 'rect',
    x: group.x,
    y: group.y,
    width: group.width,
    height: group.height,
    zIndex: -1,
    attrs: {
      body: {
        fill: `${group.color ?? '#2563eb'}0d`,
        stroke: group.color ?? '#2563eb',
        strokeWidth: 1.4,
        strokeDasharray: '7 5',
        rx: 8,
        ry: 8,
      },
      label: {
        text: group.label,
        fill: group.color ?? '#1d4ed8',
        fontSize: 12,
        fontWeight: 700,
        refY: 10,
      },
    },
    data: { kind: 'group', label: group.label },
  }
}

export function crossSheetReferenceToX6Node(ref: CrossSheetReference): Record<string, unknown> {
  const direction = ref.direction ?? 'right'
  const w = ref.width
  const h = ref.height
  const points = referenceArrowPoints(direction, w, h)
  const text = `${ref.signal}${ref.targetSheetId ? `\n${localize('至：{id}', { id: ref.targetSheetId })}` : ''}${ref.targetRef ? ` · ${ref.targetRef}` : ''}`
  return {
    id: ref.id,
    shape: 'path',
    x: ref.x,
    y: ref.y,
    width: w,
    height: h,
    path: points,
    attrs: {
      body: {
        fill: ref.color ? `${ref.color}14` : '#f0f9ff',
        stroke: ref.color ?? '#0284c7',
        strokeWidth: 1.6,
      },
      label: {
        text,
        fill: ref.color ?? '#075985',
        fontSize: 10.5,
        fontWeight: 600,
        textAnchor: 'middle',
      },
    },
    data: { kind: 'reference', signal: ref.signal, targetSheetId: ref.targetSheetId },
  }
}

export function powerBusToX6Node(bus: PowerBus): Record<string, unknown> {
  const portGroups = {
    top: {
      position: { name: 'absolute' },
      label: { markup: PORT_LABEL_MARKUP, position: { name: 'inside', args: { offset: 14 } } },
      attrs: {
        circle: { r: 4, magnet: true, stroke: '#b45309', fill: '#fff' },
        text: { fontSize: 9, fill: '#92400e' },
      },
    },
    bottom: {
      position: { name: 'absolute' },
      label: { markup: PORT_LABEL_MARKUP, position: { name: 'inside', args: { offset: 14 } } },
      attrs: {
        circle: { r: 4, magnet: true, stroke: '#b45309', fill: '#fff' },
        text: { fontSize: 9, fill: '#92400e' },
      },
    },
    left: {
      position: { name: 'absolute' },
      label: { markup: PORT_LABEL_MARKUP, position: { name: 'inside', args: { offset: 14 } } },
      attrs: {
        circle: { r: 4, magnet: true, stroke: '#b45309', fill: '#fff' },
        text: { fontSize: 9, fill: '#92400e' },
      },
    },
    right: {
      position: { name: 'absolute' },
      label: { markup: PORT_LABEL_MARKUP, position: { name: 'inside', args: { offset: 14 } } },
      attrs: {
        circle: { r: 4, magnet: true, stroke: '#b45309', fill: '#fff' },
        text: { fontSize: 9, fill: '#92400e' },
      },
    },
  }
  const items = (bus.ports ?? []).map((p) => ({
    id: p.id,
    group: p.side,
    args: {
      x: p.side === 'left' ? 0 : p.side === 'right' ? bus.width : Math.round(bus.width * p.offset),
      y:
        p.side === 'top' ? 0 : p.side === 'bottom' ? bus.height : Math.round(bus.height * p.offset),
    },
    attrs: { text: { text: p.label }, labelBg: getPortLabelBgAttrs(p.label, p.side, 9) },
  }))
  return {
    id: bus.id,
    shape: 'rect',
    x: bus.x,
    y: bus.y,
    width: bus.width,
    height: bus.height,
    zIndex: 1,
    attrs: {
      body: {
        fill: '#fffbeb',
        stroke: bus.color ?? '#b45309',
        strokeWidth: 2,
        rx: 6,
        ry: 6,
      },
      label: {
        text: `${bus.tag}  ${bus.name}\n${bus.conductors.join(' / ')}`,
        fill: '#92400e',
        fontSize: 11,
        fontWeight: 700,
      },
    },
    data: { kind: 'power-bus', tag: bus.tag, conductors: bus.conductors },
    ports: { groups: portGroups, items },
  }
}

function normalizeDirection(value: unknown): CrossSheetReference['direction'] {
  return value === 'left' || value === 'right' || value === 'up' || value === 'down'
    ? value
    : 'right'
}

function referenceArrowPoints(
  direction: NonNullable<CrossSheetReference['direction']>,
  w: number,
  h: number,
): string {
  const tip = Math.min(18, w * 0.18)
  if (direction === 'left') return `M ${w} 0 L ${tip} 0 L 0 ${h / 2} L ${tip} ${h} L ${w} ${h} Z`
  if (direction === 'up') return `M 0 ${h} L 0 ${tip} L ${w / 2} 0 L ${w} ${tip} L ${w} ${h} Z`
  if (direction === 'down')
    return `M 0 0 L ${w / 2} ${h} L ${w} 0 L ${w} ${h - tip} L 0 ${h - tip} Z`
  return `M 0 0 L ${w - tip} 0 L ${w} ${h / 2} L ${w - tip} ${h} L 0 ${h} Z`
}

export interface OverlayHighlights {
  selectedId?: string | null
  crossRefIds?: Set<string>
  traceDeviceIds?: Set<string>
  traceWireIds?: Set<string>
  ercIssues?: ErcIssue[]
  diff?: DocumentDiff | null
  highlightedTerminalDeviceId?: string | null
  highlightedTerminalPortIds?: Set<string>
}

export function applyHighlights(graph: Graph, doc: ElecanvsDocument, hl: OverlayHighlights): void {
  const hasTrace = (hl.traceDeviceIds?.size ?? 0) > 0 || (hl.traceWireIds?.size ?? 0) > 0
  const errDev = new Set<string>()
  const warnDev = new Set<string>()
  const errWire = new Set<string>()
  const warnWire = new Set<string>()
  const hlTermDevId = hl.highlightedTerminalDeviceId ?? null
  const hlTermPortIds = hl.highlightedTerminalPortIds
  const hlTermWireIds = new Set<string>()

  if (hlTermDevId && hlTermPortIds && hlTermPortIds.size > 0) {
    for (const w of doc.wires) {
      if (
        (w.source.deviceId === hlTermDevId && hlTermPortIds.has(w.source.portId)) ||
        (w.target.deviceId === hlTermDevId && hlTermPortIds.has(w.target.portId))
      ) {
        hlTermWireIds.add(w.id)
      }
    }
  }

  for (const issue of hl.ercIssues ?? []) {
    if (issue.severity === 'error') {
      issue.deviceIds.forEach((id) => errDev.add(id))
      issue.wireIds.forEach((id) => errWire.add(id))
    } else if (issue.severity === 'warning') {
      issue.deviceIds.forEach((id) => warnDev.add(id))
      issue.wireIds.forEach((id) => warnWire.add(id))
    }
  }

  const diffAddDev = new Set(hl.diff?.addedDeviceIds ?? [])
  const diffModDev = new Set(hl.diff?.modifiedDeviceIds ?? [])
  const diffAddGroup = new Set(hl.diff?.addedGroupIds ?? [])
  const diffModGroup = new Set(hl.diff?.modifiedGroupIds ?? [])
  const diffAddRef = new Set(hl.diff?.addedReferenceIds ?? [])
  const diffModRef = new Set(hl.diff?.modifiedReferenceIds ?? [])
  const diffAddBus = new Set(hl.diff?.addedPowerBusIds ?? [])
  const diffModBus = new Set(hl.diff?.modifiedPowerBusIds ?? [])
  const diffAddWire = new Set(hl.diff?.addedWireIds ?? [])
  const diffModWire = new Set(hl.diff?.modifiedWireIds ?? [])
  const diffAddNodeIds = new Set([...diffAddDev, ...diffAddGroup, ...diffAddRef, ...diffAddBus])
  const diffModNodeIds = new Set([...diffModDev, ...diffModGroup, ...diffModRef, ...diffModBus])

  const applyNodeHighlight = (
    id: string,
    baseLabelColor: string,
    options: { inTrace?: boolean; dimWhenTraced?: boolean } = {},
  ) => {
    const node = graph.getCellById(id)
    if (!node || !node.isNode()) return
    const isDiffAdd = diffAddNodeIds.has(id)
    const isDiffMod = diffModNodeIds.has(id)
    const isSelected = hl.selectedId === id
    const isCrossRef = !isSelected && (hl.crossRefIds?.has(id) ?? false)
    const isErr = errDev.has(id)
    const isWarn = warnDev.has(id)
    const inTrace = options.inTrace ?? false

    let opacity = 1
    if (options.dimWhenTraced && hasTrace && !inTrace) opacity = 0.25

    let filter = 'none'
    if (isDiffAdd) filter = 'drop-shadow(0 0 6px #16a34a)'
    else if (isDiffMod) filter = 'drop-shadow(0 0 6px #f59e0b)'
    else if (isSelected) filter = 'drop-shadow(0 0 5px #2563eb)'
    else if (isCrossRef) filter = 'drop-shadow(0 0 6px #a855f7)'
    else if (inTrace) filter = 'drop-shadow(0 0 6px #0ea5e9)'
    else if (isErr) filter = 'drop-shadow(0 0 5px #dc2626)'
    else if (isWarn) filter = 'drop-shadow(0 0 4px #d97706)'

    const visualSelector = node.shape === 'image' ? 'image' : 'body'
    node.attr(`${visualSelector}/opacity`, opacity)
    node.attr(`${visualSelector}/filter`, filter)
    node.attr(
      'label/fill',
      isDiffAdd
        ? '#15803d'
        : isErr
          ? '#dc2626'
          : isSelected
            ? '#2563eb'
            : isCrossRef
              ? '#9333ea'
              : baseLabelColor,
    )
  }

  for (const dev of doc.devices) {
    const node = graph.getCellById(dev.id)
    if (!node || !node.isNode()) continue
    const inTrace = hl.traceDeviceIds?.has(dev.id) ?? false
    const baseLabelColor =
      dev.symbolId === 'group_box'
        ? String(dev.meta?.color ?? '#1d4ed8')
        : dev.symbolId === 'cross_sheet_reference'
          ? String(dev.meta?.color ?? '#075985')
          : '#0f172a'
    applyNodeHighlight(dev.id, baseLabelColor, { inTrace, dimWhenTraced: true })

    if (dev.symbolId === 'terminal_block' || dev.symbolId === 'terminal_strip') {
      const isStripHl = dev.id === hlTermDevId && Boolean(hlTermPortIds && hlTermPortIds.size > 0)
      for (const p of dev.ports) {
        const isPortHl = isStripHl && (hlTermPortIds?.has(p.id) ?? false)
        const defaultStroke = p.optional
          ? '#94a3b8'
          : p.electricalType === 'power_pos'
            ? '#dc2626'
            : p.electricalType === 'power_neg'
              ? '#2563eb'
              : '#0f172a'
        const cur = node.getPortProp<Record<string, unknown> | undefined>(p.id, 'attrs/circle')
        if (isPortHl) {
          const alreadyHl =
            cur?.r === 6 &&
            cur?.fill === '#bae6fd' &&
            cur?.stroke === '#0284c7' &&
            cur?.strokeWidth === 2.6
          if (!alreadyHl) {
            node.setPortProp(p.id, 'attrs/circle', {
              ...(cur ?? {}),
              r: 6,
              fill: '#bae6fd',
              stroke: '#0284c7',
              strokeWidth: 2.6,
            })
          }
        } else {
          const alreadyDefault =
            (cur?.r === undefined || cur.r === 4) &&
            (cur?.fill === undefined || cur.fill === '#fff') &&
            (cur?.strokeWidth === undefined || cur.strokeWidth === 1.5) &&
            cur?.stroke === defaultStroke
          if (!alreadyDefault) {
            node.setPortProp(p.id, 'attrs/circle', {
              ...(cur ?? {}),
              r: 4,
              fill: '#fff',
              strokeWidth: 1.5,
              stroke: defaultStroke,
            })
          }
        }
      }
    }
  }

  for (const group of doc.groups ?? []) {
    applyNodeHighlight(group.id, group.color ?? '#1d4ed8')
  }
  for (const reference of doc.references ?? []) {
    applyNodeHighlight(reference.id, reference.color ?? '#075985')
  }
  for (const bus of doc.powerBuses ?? []) {
    applyNodeHighlight(bus.id, '#92400e', { inTrace: hl.traceDeviceIds?.has(bus.id) ?? false })
  }

  for (const w of doc.wires) {
    const edge = graph.getCellById(w.id)
    if (!edge || !edge.isEdge()) continue
    const baseColor = getWireColor(w)
    const inTrace = hl.traceWireIds?.has(w.id) ?? false
    const isHlTermWire = hlTermWireIds.has(w.id)
    const isDiffAdd = diffAddWire.has(w.id)
    const isDiffMod = diffModWire.has(w.id)
    const isSelected = hl.selectedId === w.id
    const isErr = errWire.has(w.id)
    const isWarn = warnWire.has(w.id)

    let stroke = baseColor
    let width = w.signalType === 'power_24v' || w.signalType === 'power_gnd' ? 2.4 : 1.8
    let opacity = 1

    if (hasTrace && !inTrace) {
      opacity = 0.18
    } else if (isDiffAdd) {
      stroke = '#16a34a'
      width = 3.2
    } else if (isDiffMod) {
      stroke = '#d97706'
      width = 3
    } else if (isErr) {
      stroke = '#dc2626'
      width = 3
    } else if (isSelected || inTrace || isHlTermWire) {
      stroke = '#0284c7'
      width = 3.2
    } else if (isWarn) {
      width = 2.4
    }

    edge.attr('line/stroke', stroke)
    edge.attr('line/strokeWidth', width)
    edge.attr('line/opacity', opacity)
  }
}
