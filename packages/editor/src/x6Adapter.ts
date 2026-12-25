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
import { buildDeviceSvgDataUrl, resolveSymbol, type SymbolDefinition } from '@elecanvs/symbols'
import { buildTerminalStripSvgDataUrl, getTerminalStripSpec } from '@elecanvs/terminal-plugin'
import {
  buildGenericComponentSvgDataUrl,
  clampGenericOffset,
  isGenericComponent,
} from './genericComponent.js'
import { deviceLockToX6Node, getDeviceLockId, isDeviceLocked } from './deviceLock.js'
import { buildRelayStripSvgDataUrl, isRelayStripDevice } from './relayStrip.js'
import { localize } from './i18n.js'
import { Model, type Graph } from '@antv/x6'
import { planGraphCellUpdate, type GraphCellJson } from './graphCellDiff.js'
import {
  PORT_LABEL_MARKUP,
  buildDevicePortGroups,
  getPortLabelBgAttrs,
  getPortLabelShifts,
  getPortLabelSize,
} from './portLabelLayout.js'
import {
  LARGE_DIAGRAM_ORTH_WIRE_THRESHOLD,
  LARGE_DIAGRAM_SIMPLE_CONNECTOR_THRESHOLD,
  getLargeDiagramEdgeOptions,
  hashStringList,
  type LargeDiagramEdgeOptions,
} from './edgeRenderOptions.js'
import { updateEdgeLabelsInPlace } from './edgeLabelUpdate.js'
export {
  LARGE_DIAGRAM_ORTH_WIRE_THRESHOLD,
  LARGE_DIAGRAM_SIMPLE_CONNECTOR_THRESHOLD,
  getLargeDiagramEdgeOptions,
  hashStringList,
  type LargeDiagramEdgeOptions,
}
const renderedCellSignatures = new WeakMap<Graph, Map<string, string>>()
const DEVICE_SVG_CACHE_LIMIT = 256
const deviceSvgDataUrlCache = new Map<string, string>()
/**
 * `buildDeviceSvgDataUrl` ignores tag/name and only renders size + svgBody, so
 * cache on that exact signature. Custom symbols can be re-registered with the
 * same id but a different body, and they still get a fresh data URL.
 */
function getDeviceSvgDataUrl(sym: SymbolDefinition, tag: string, name: string): string {
  const key = `${sym.width}x${sym.height}:${sym.svgBody}`
  const cached = deviceSvgDataUrlCache.get(key)
  if (cached !== undefined) {
    // Refresh recency so frequently reused symbols stay cached (LRU order).
    deviceSvgDataUrlCache.delete(key)
    deviceSvgDataUrlCache.set(key, cached)
    return cached
  }
  const dataUrl = buildDeviceSvgDataUrl(sym, tag, name)
  if (deviceSvgDataUrlCache.size >= DEVICE_SVG_CACHE_LIMIT) {
    const oldestKey = deviceSvgDataUrlCache.keys().next().value
    if (oldestKey !== undefined) deviceSvgDataUrlCache.delete(oldestKey)
  }
  deviceSvgDataUrlCache.set(key, dataUrl)
  return dataUrl
}

/** Test helper: drop all cached device SVG data URLs. */
export function clearDeviceSvgDataUrlCache(): void {
  deviceSvgDataUrlCache.clear()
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

export interface RenderSymbolOptions {
  resolveSymbol?: (id: string) => SymbolDefinition | undefined
  /** Terminal strip whose shorting overlay is shown on the canvas (others render clean). */
  focusedTerminalStripId?: string | null
}

export function deviceToX6Node(
  device: Device,
  options?: RenderSymbolOptions,
): Record<string, unknown> {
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
  const isRelayStrip = isRelayStripDevice(device)
  const terminalSpec = isTerminalStrip ? getTerminalStripSpec(device) : undefined
  const isHorizontalStrip = terminalSpec?.orientation === 'horizontal'
  const resolve = options?.resolveSymbol ?? resolveSymbol
  const sym = isTerminalStrip || isRelayStrip ? undefined : resolve(device.symbolId)
  const imageHref = isTerminalStrip
    ? buildTerminalStripSvgDataUrl(device, {
        showShorting: options?.focusedTerminalStripId === device.id,
      })
    : isRelayStrip
      ? buildRelayStripSvgDataUrl(device)
      : isGeneric
        ? buildGenericComponentSvgDataUrl(device)
        : sym
          ? getDeviceSvgDataUrl(sym, device.tag, device.name)
          : ''

  const portGroups = buildDevicePortGroups(
    isTerminalStrip || isRelayStrip,
    isGeneric,
    isHorizontalStrip || isRelayStrip,
  )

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

  const hasSubdiagram = Boolean(device.childSheetId && !isTerminalStrip && !isRelayStrip)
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
    ids.add(getDeviceLockId(d.id))
    if (shouldRenderDeviceLabels(d)) {
      ids.add(getDeviceLabelId(d.id, 'tag'))
      ids.add(getDeviceLabelId(d.id, 'name'))
    }
  }
  return Array.from(ids).sort()
}

export function wireToX6Edge(
  wire: Wire,
  options?: {
    excludeNodes?: string[]
    forceOrth?: boolean
    simpleConnector?: boolean
  },
): Record<string, unknown> {
  const color = getWireColor(wire)
  const hasManualVertices = Boolean(wire.vertices && wire.vertices.length > 0)
  const useManualOrth = Boolean(wire.manualRoute && hasManualVertices)
  // X6's ER router routes between bounding-box centers instead of port anchors,
  // which can create diagonal first/last segments. Keep legacy `er` documents
  // and the compatibility option on a strictly orthogonal router.
  const routerName = wire.routeMode === 'er' ? 'orth' : (wire.routeMode ?? 'manhattan')
  const router =
    useManualOrth || options?.forceOrth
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
    connector: options?.simpleConnector
      ? { name: 'normal' }
      : {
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
                visibility: wire.labelVisible === false ? 'hidden' : 'visible',
                fontSize: 10,
                fontWeight: 600,
                fill: '#0f172a',
                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
              },
              body: {
                visibility: wire.labelVisible === false ? 'hidden' : 'visible',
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

/**
 * Signature for an X6 edge cell. Manhattan edges carry the diagram-wide
 * `excludeNodes` array nested in `router.args`; replace it with the compact
 * `excludeNodesHash` so signatures stay accurate without stringifying a large
 * array per edge. The actual edge cell passed to X6 is never mutated.
 */
function edgeSignature(cell: GraphCellJson, excludeNodesHash: string): string {
  const router = cell.router
  if (!router || typeof router !== 'object') return JSON.stringify(cell)
  const routerRecord = router as Record<string, unknown>
  const args = routerRecord.args
  if (!args || typeof args !== 'object' || !('excludeNodes' in args)) {
    return JSON.stringify(cell)
  }
  const { excludeNodes: _excludeNodes, ...restArgs } = args as Record<string, unknown>
  return JSON.stringify({
    ...cell,
    router: {
      ...routerRecord,
      args: { ...restArgs, excludeNodesHash },
    },
  })
}

export function renderDocumentToGraph(
  graph: Graph,
  doc: ElecanvsDocument,
  options?: RenderSymbolOptions,
): void {
  const groups = (doc.groups ?? []).map(groupBoxToX6Node)
  const buses = (doc.powerBuses ?? []).map(powerBusToX6Node)
  const references = (doc.references ?? []).map(crossSheetReferenceToX6Node)
  const nodes = doc.devices.map((device) => ({
    ...deviceToX6Node(device, options),
    movable: !isDeviceLocked(device),
  }))
  const labels = doc.devices.flatMap(getDeviceLabelNodes)
  const locks = doc.devices.map(deviceLockToX6Node)
  const edgeOptions = getLargeDiagramEdgeOptions(doc.wires.length)
  // Large diagrams switch to the `orth` router, which ignores `excludeNodes`;
  // skip building the per-device exclude list entirely there.
  const excludeNodes = edgeOptions.forceOrth ? [] : getManhattanExcludeNodes(doc)
  const excludeNodesHash = hashStringList(excludeNodes)
  const edges = doc.wires.map((wire) => wireToX6Edge(wire, { excludeNodes, ...edgeOptions }))
  const desiredCells: GraphCellJson[] = [
    ...groups,
    ...labels,
    ...buses,
    ...references,
    ...nodes,
    ...locks,
    ...edges,
  ].map((cell) => cell as GraphCellJson)
  const nextSignatures = new Map<string, string>()
  for (const cell of desiredCells) {
    nextSignatures.set(
      cell.id,
      cell.shape === 'edge' ? edgeSignature(cell, excludeNodesHash) : JSON.stringify(cell),
    )
  }
  const plan = planGraphCellUpdate(
    desiredCells,
    graph.getCells().map((cell) => cell.id),
    renderedCellSignatures.get(graph),
    nextSignatures,
  )
  if (plan.changedIds.length === 0 && plan.removedIds.length === 0) return

  const schedule = (graph.renderer as unknown as { schedule?: { queue?: { clearJobs(): void } } })
    .schedule
  schedule?.queue?.clearJobs()
  const batchGraph = graph as unknown as {
    startBatch?: (name?: string) => void
    stopBatch?: (name?: string) => void
    addCells?: (cells: unknown) => void
  }
  batchGraph.startBatch?.('elecanvs-render')
  try {
    const staleIds = new Set(plan.removedIds)
    const staleEdges = graph.getEdges().filter((edge) => staleIds.has(edge.id))
    const staleNodes = graph.getNodes().filter((node) => staleIds.has(node.id))
    if (staleEdges.length > 0) graph.removeCells(staleEdges)
    if (staleNodes.length > 0) graph.removeCells(staleNodes)
    const cellsToAdd: GraphCellJson[] = []
    for (const desired of plan.changedCells) {
      const existing = graph.getCellById(desired.id)
      if (existing && existing.shape === desired.shape) {
        if (existing.isNode()) {
          // Node geometry lives in `position` / `size`; setting top-level x/y/width/height
          // through Cell.setProp does not update X6's geometry store or connected views.
          if (typeof desired.width === 'number' && typeof desired.height === 'number') {
            existing.setSize(desired.width, desired.height)
          }
          if (typeof desired.x === 'number' && typeof desired.y === 'number') {
            existing.setPosition(desired.x, desired.y)
          }
        }
        for (const [key, value] of Object.entries(desired)) {
          if (key === 'id' || key === 'shape' || key === 'x' || key === 'y') continue
          if (key === 'width' || key === 'height') continue
          if (key === 'labels' && existing.isEdge()) {
            if (!updateEdgeLabelsInPlace(existing, value)) {
              existing.setLabels(value as Parameters<typeof existing.setLabels>[0])
            }
            continue
          }
          existing.setProp(key, value)
        }
      } else {
        if (existing) graph.removeCell(existing)
        cellsToAdd.push(desired)
      }
    }
    if (cellsToAdd.length > 0) {
      const nextCells = Model.fromJSON({ cells: cellsToAdd })
      if (typeof batchGraph.addCells === 'function') {
        batchGraph.addCells(nextCells)
      } else {
        nextCells.forEach((cell) => graph.addCell(cell))
      }
    }
  } finally {
    batchGraph.stopBatch?.('elecanvs-render')
  }
  // Preserve the previous full-render behavior: document updates end the graph
  // selection so X6's selection box does not cover freshly updated cells.
  if (plan.changedIds.length > 0 || plan.removedIds.length > 0) {
    graph.cleanSelection()
  }
  renderedCellSignatures.set(graph, nextSignatures)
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
