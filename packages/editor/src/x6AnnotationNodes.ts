import type { CrossSheetReference, GroupBox, PowerBus } from '@elecanvs/ir'
import {
  GROUP_LABEL_PADDING_X,
  getGroupLabelId,
  getGroupLabelLayout,
  getGroupLabelOffset,
} from '@elecanvs/ir'
import { localize } from './i18n.js'
import { getPortLabelBgAttrs, PORT_LABEL_GAP, PORT_LABEL_MARKUP } from './portLabelLayout.js'

export { getGroupLabelId, getGroupLabelOffset }

export function normalizeReferenceDirection(value: unknown): CrossSheetReference['direction'] {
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
        fill: group.color ?? '#2563eb',
        fillOpacity: 0.05,
        stroke: group.color ?? '#2563eb',
        strokeWidth: 1.4,
        strokeDasharray: '7 5',
        rx: 8,
        ry: 8,
        refWidth: '100%',
        refHeight: '100%',
      },
    },
    data: {
      kind: 'group',
      label: group.label,
      ...(Array.isArray(group.memberIds) && group.memberIds.length >= 2 ? { combo: true } : {}),
    },
  }
}

export function groupLabelToX6Node(group: GroupBox): Record<string, unknown> {
  // The label wraps inside the group frame, grows downwards as lines are added,
  // and is always black (the frame keeps its own colour).
  const layout = getGroupLabelLayout(group)
  return {
    id: getGroupLabelId(group.id),
    shape: 'rect',
    x: layout.x,
    y: layout.y,
    width: layout.width,
    height: layout.height,
    zIndex: 1000,
    selectable: false,
    movable: true,
    data: { kind: 'group_label', groupId: group.id },
    attrs: {
      body: { fill: 'transparent', stroke: 'none', refWidth: '100%', refHeight: '100%' },
      label: {
        text: layout.text,
        refX: GROUP_LABEL_PADDING_X,
        refY: '50%',
        fill: layout.color,
        fontSize: layout.fontSize,
        fontWeight: 700,
        lineHeight: layout.lineHeight,
        textAnchor: 'start',
        textVerticalAnchor: 'middle',
        fontFamily: 'Inter, system-ui, sans-serif',
      },
    },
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
        fill: ref.color ?? '#f0f9ff',
        fillOpacity: ref.color ? 0.08 : 1,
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
  const portLabel = {
    markup: PORT_LABEL_MARKUP,
    position: { name: 'outside', args: { offset: PORT_LABEL_GAP } },
  }
  const busPortGroup = (textAnchor: string) => ({
    position: { name: 'absolute' },
    label: portLabel,
    attrs: {
      circle: { r: 4, magnet: true, stroke: '#b45309', fill: '#fff' },
      text: { fontSize: 9, fill: '#92400e', textAnchor },
    },
  })
  const portGroups = {
    top: busPortGroup('middle'),
    bottom: busPortGroup('middle'),
    left: busPortGroup('end'),
    right: busPortGroup('start'),
  }
  const items = (bus.ports ?? []).map((p) => {
    const horizontal = p.side === 'top' || p.side === 'bottom'
    return {
      id: p.id,
      group: p.side,
      args: {
        x:
          p.side === 'left' ? 0 : p.side === 'right' ? bus.width : Math.round(bus.width * p.offset),
        y:
          p.side === 'top'
            ? 0
            : p.side === 'bottom'
              ? bus.height
              : Math.round(bus.height * p.offset),
      },
      label: {
        position: {
          name: 'outside',
          args: horizontal
            ? {
                x: 0,
                y: p.side === 'top' ? -PORT_LABEL_GAP : PORT_LABEL_GAP,
                attrs: { '.': { y: 0 } },
              }
            : {
                x: p.side === 'left' ? -PORT_LABEL_GAP : PORT_LABEL_GAP,
                y: 0,
                attrs: { '.': { y: 0 } },
              },
        },
      },
      attrs: {
        text: {
          text: p.label,
          y: 0,
          textAnchor: horizontal ? 'middle' : p.side === 'left' ? 'end' : 'start',
          dominantBaseline: 'middle',
        },
        labelBg: getPortLabelBgAttrs(p.label, p.side, 9),
      },
    }
  })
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
        refWidth: '100%',
        refHeight: '100%',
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
