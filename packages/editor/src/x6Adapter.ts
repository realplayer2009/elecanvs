import type {
  CrossSheetReference,
  Device,
  ElecanvsDocument,
  GroupBox,
  Point,
  PowerBus,
  SignalType,
  Wire,
  WireLabelPosition,
} from '@elecanvs/ir'
import {
  buildDeviceSvgDataUrl,
  buildPowerFlagSvgDataUrl,
  isBlockSymbol,
  isPowerFlagSymbolId,
  resolveSymbol,
  type SymbolDefinition,
} from '@elecanvs/symbols'
import { buildTerminalStripSvgDataUrl, getTerminalStripSpec } from '@elecanvs/terminal-plugin'
import { buildGenericComponentSvgDataUrl, isGenericComponent } from './genericComponent.js'
import { isDeviceLocked } from './deviceLock.js'
import { buildRelayStripSvgDataUrl, isRelayStripDevice } from './relayStrip.js'
import { buildSubsheetViewSvgDataUrl, isSubsheetViewDevice } from './subsheetView.js'
import { NOTE_POINT_SYMBOL_ID, buildNotePointSvgDataUrl, isNotePointDevice } from './notePoint.js'
import {
  deviceSupportsLabelVisibility,
  getVisibleDeviceLabelKinds,
  isDeviceLabelHidden,
  isDevicePortLabelsHidden,
  type DeviceLabelKind,
} from './deviceLabelVisibility.js'
import { localize } from './i18n.js'
import { getWireColor, getWireLineAttrs } from './wireStyle.js'
import { captureNodeBBoxes, refreshEdgesAfterNodeMove } from './wireRedraw.js'
import { withDeferredRender } from './deferredRender.js'
import { Graph, Model } from '@antv/x6'
import { planGraphCellUpdate, type GraphCellJson } from './graphCellDiff.js'
import {
  OVERVIEW_PORT_LABEL_LAYOUT,
  PORT_LABEL_GAP,
  PORT_LABEL_MARKUP,
  buildDevicePortGroups,
  buildDevicePortItems,
  getPortLabelBgAttrs,
} from './portLabelLayout.js'

// The overview LOD hides port labels but still needs magnetable ports. X6's
// stock label layouts deep-merge option objects for every port on every layout
// pass (≈7 s for the 2000-item benchmark), so overview ports use this no-op
// layout instead.
Graph.registerPortLabelLayout(
  OVERVIEW_PORT_LABEL_LAYOUT,
  () => ({ position: { x: 0, y: 0 }, angle: 0, attrs: {} }),
  true,
)
export { getAlignedPortOffset } from './portLabelLayout.js'
import {
  getLargeDiagramEdgeOptions,
  hashStringList,
  shouldUseOverviewLod,
} from './edgeRenderOptions.js'
import type { RenderLodLevel } from './viewportLod.js'
export {
  LARGE_DIAGRAM_ORTH_WIRE_THRESHOLD,
  LARGE_DIAGRAM_SIMPLE_CONNECTOR_THRESHOLD,
  LARGE_DIAGRAM_OVERVIEW_WIRE_THRESHOLD,
  getLargeDiagramEdgeOptions,
  hashStringList,
  shouldUseOverviewLod,
  type LargeDiagramEdgeOptions,
} from './edgeRenderOptions.js'
export type { RenderLodLevel } from './viewportLod.js'
import { updateEdgeLabelsInPlace } from './edgeLabelUpdate.js'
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

export { getWireColor }

export type { DeviceLabelKind } from './deviceLabelVisibility.js'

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
  const fallbackDy =
    kind === 'tag'
      ? -device.height / 2 - (hasTopPorts ? PORT_LABEL_GAP + 21 : 14)
      : device.height / 2 + (hasBottomPorts ? PORT_LABEL_GAP + 21 : 16)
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
  return getVisibleDeviceLabelKinds(device).map((kind) => deviceLabelToX6Node(device, kind))
}

export interface RenderSymbolOptions {
  resolveSymbol?: (id: string) => SymbolDefinition | undefined
  /** Keep the current X6 selection across an in-place document sync. */
  preserveSelection?: boolean
  /** Optional LOD override; `overview` drops port label markup for large drawings. */
  lod?: RenderLodLevel
  /** Full document, required by cross-sheet renderers such as embedded sub-sheet views. */
  sourceDoc?: ElecanvsDocument
}

export function deviceToX6Node(
  device: Device,
  options?: RenderSymbolOptions,
): Record<string, unknown> {
  if (isSubsheetViewDevice(device)) {
    return subsheetViewToX6Node(device, options)
  }
  if (device.symbolId === 'text_annotation') {
    return textAnnotationToX6Node(device)
  }
  if (isNotePointDevice(device)) {
    return notePointToX6Node(device)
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
  const isPowerFlag = isPowerFlagSymbolId(device.symbolId)
  const terminalSpec = isTerminalStrip ? getTerminalStripSpec(device) : undefined
  const isHorizontalStrip = terminalSpec?.orientation === 'horizontal'
  const resolve = options?.resolveSymbol ?? resolveSymbol
  const sym = isTerminalStrip || isRelayStrip ? undefined : resolve(device.symbolId)
  const portLabelsInside = isTerminalStrip || isGeneric || Boolean(sym && isBlockSymbol(sym))
  const imageHref = isTerminalStrip
    ? // Shorting bars are real electrical data, not a selection highlight: always draw them.
      buildTerminalStripSvgDataUrl(device)
    : isRelayStrip
      ? buildRelayStripSvgDataUrl(device)
      : isGeneric
        ? buildGenericComponentSvgDataUrl(device)
        : isPowerFlag
          ? buildPowerFlagSvgDataUrl(device)
          : sym
            ? getDeviceSvgDataUrl(sym, device.tag, device.name)
            : ''

  const overview = options?.lod === 'overview'
  const portGroups = buildDevicePortGroups(
    isTerminalStrip || isRelayStrip,
    isGeneric,
    isHorizontalStrip || isRelayStrip,
    overview,
  )
  const hidePortLabels = isPowerFlag || isDevicePortLabelsHidden(device)
  if (hidePortLabels) {
    // Power flags draw their own text and devices can turn pin names off;
    // drop the boxed port-label markup from every group so no label node can
    // appear around the ports.
    for (const group of Object.values(portGroups)) {
      if (group && typeof group === 'object') delete (group as Record<string, unknown>).label
    }
  }
  const items = buildDevicePortItems(
    device,
    isGeneric,
    isHorizontalStrip,
    overview,
    hidePortLabels,
    portLabelsInside,
    device.rotation ?? 0,
  )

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

/**
 * Embedded sub-sheet view: a read-only image of the target sheet drawn inside a
 * framed panel. It is a single image cell (no ports, no labels), so dragging it
 * moves the whole panel and double-clicking can drill into the real sub-sheet.
 */
export function subsheetViewToX6Node(
  device: Device,
  options?: RenderSymbolOptions,
): Record<string, unknown> {
  const imageHref = buildSubsheetViewSvgDataUrl(options?.sourceDoc, device, {
    resolveSymbol: options?.resolveSymbol,
  })
  return {
    id: device.id,
    shape: 'image',
    x: device.x,
    y: device.y,
    width: device.width,
    height: device.height,
    zIndex: 2,
    imageUrl: imageHref,
    attrs: {
      body: { fill: 'transparent' },
      image: {
        'xlink:href': imageHref,
        width: device.width,
        height: device.height,
      },
    },
    ports: { groups: {}, items: [] },
    data: {
      kind: 'device',
      tag: device.tag,
      name: device.name,
      symbolId: device.symbolId,
      childSheetId: device.childSheetId,
      parentDeviceId: device.meta?.parentDeviceId,
    },
  }
}

export function textAnnotationToX6Node(device: Device): Record<string, unknown> {
  const fontSize = Number(device.meta?.fontSize ?? 14)
  const color = String(device.meta?.color ?? '#334155')
  const showBackground = device.meta?.showBackground === true
  return {
    id: device.id,
    shape: 'rect',
    x: device.x,
    y: device.y,
    width: device.width,
    height: device.height,
    zIndex: 3,
    attrs: {
      body: showBackground
        ? {
            fill: '#ffffff',
            fillOpacity: 0.96,
            stroke: '#cbd5e1',
            strokeWidth: 1,
            rx: 6,
            ry: 6,
          }
        : {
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

/**
 * “说明点”标注：一个可选圆点 + 自动折行的说明文字，由 SVG 图片节点承载。
 * 它没有端口、不参与电气连通，也不显示位号/名称标签。
 */
export function notePointToX6Node(device: Device): Record<string, unknown> {
  const imageHref = buildNotePointSvgDataUrl(device)
  return {
    id: device.id,
    shape: 'image',
    x: device.x,
    y: device.y,
    width: device.width,
    height: device.height,
    zIndex: 3,
    imageUrl: imageHref,
    attrs: {
      body: { fill: 'transparent' },
      image: {
        'xlink:href': imageHref,
        width: device.width,
        height: device.height,
      },
    },
    data: { kind: 'device', symbolId: NOTE_POINT_SYMBOL_ID },
  }
}

export function getManhattanExcludeNodes(doc: ElecanvsDocument): string[] {
  const ids = new Set<string>()
  for (const g of doc.groups ?? []) {
    ids.add(g.id)
    ids.add(getGroupLabelId(g.id))
  }
  for (const d of doc.devices) {
    // Free-text annotations and note points are purely visual. X6's manhattan
    // router treats every non-excluded node as an obstacle, so list them here
    // (just like group boxes) to let wires run straight through their boxes.
    if (isRoutingNeutralDevice(d)) {
      ids.add(d.id)
      continue
    }
    if (d.symbolId === 'group_box') ids.add(d.id)
    if (shouldRenderDeviceLabels(d)) {
      // Hidden labels are not on the canvas, so wires must not detour around them.
      if (!isDeviceLabelHidden(d, 'tag')) ids.add(getDeviceLabelId(d.id, 'tag'))
      if (!isDeviceLabelHidden(d, 'name')) ids.add(getDeviceLabelId(d.id, 'name'))
    }
  }
  return Array.from(ids).sort()
}

/**
 * Visual-only annotations (free text and note points) never act as routing
 * obstacles and moving them must not redraw unrelated wires.
 */
export function isRoutingNeutralDevice(
  device: Pick<Device, 'symbolId'> | null | undefined,
): boolean {
  return device?.symbolId === 'text_annotation' || device?.symbolId === NOTE_POINT_SYMBOL_ID
}

export function wireToX6Edge(
  wire: Wire,
  options?: {
    excludeNodes?: string[]
    forceOrth?: boolean
    simpleConnector?: boolean
    overview?: boolean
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
              padding: 4,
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
      // X6's built-in edge shape puts `connection: true` on the shared `lines`
      // group (and a wide invisible `wrap` hit area). The document sync replaces
      // a changed cell's `attrs` wholesale, so these defaults must be part of
      // every generated edge JSON: without `connection` the view keeps
      // recomputing routes (view.routePoints) but never writes the new `d` to
      // the path, leaving the drawn wire stale after e.g. ELK layout.
      lines: { connection: true, strokeLinejoin: 'round' },
      wrap: { strokeWidth: 10 },
      line: getWireLineAttrs(wire),
    },
    labels: wire.label
      ? [
          {
            position: labelPosition,
            attrs: {
              label: {
                text: wire.label,
                visibility: wire.labelVisible === true ? 'visible' : 'hidden',
                fontSize: 10,
                fontWeight: 600,
                fill: '#0f172a',
                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
              },
              body: {
                visibility: wire.labelVisible === true ? 'visible' : 'hidden',
                fill: '#ffffff',
                stroke: color,
                strokeWidth: 0.8,
                rx: 4,
                ry: 4,
                // Overview LOD skips the reference-sized pill so X6 never runs
                // getBBox() on hundreds/thousands of tiny wire labels.
                ...(options?.overview ? {} : { refWidth: 6, refHeight: 2 }),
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
  const overview = shouldUseOverviewLod(doc, options?.lod)
  const nodeOptions: RenderSymbolOptions = {
    ...options,
    sourceDoc: options?.sourceDoc ?? doc,
    lod: overview ? 'overview' : 'full',
  }
  const groups = (doc.groups ?? []).map(groupBoxToX6Node)
  const groupLabels = (doc.groups ?? []).map(groupLabelToX6Node)
  const buses = (doc.powerBuses ?? []).map(powerBusToX6Node)
  const references = (doc.references ?? []).map(crossSheetReferenceToX6Node)
  const nodes = doc.devices.map((device) => ({
    ...deviceToX6Node(device, nodeOptions),
    movable: !isDeviceLocked(device),
  }))
  const labels = doc.devices.flatMap(getDeviceLabelNodes)
  const edgeOptions = getLargeDiagramEdgeOptions(doc.wires.length)
  // Large diagrams switch to the `orth` router, which ignores `excludeNodes`;
  // skip building the per-device exclude list entirely there.
  const excludeNodes = edgeOptions.forceOrth ? [] : getManhattanExcludeNodes(doc)
  const excludeNodesHash = hashStringList(excludeNodes)
  const edges = doc.wires.map((wire) =>
    wireToX6Edge(wire, { excludeNodes, ...edgeOptions, overview }),
  )
  const desiredCells: GraphCellJson[] = [
    ...groups,
    ...labels,
    ...buses,
    ...references,
    ...nodes,
    ...edges,
    ...groupLabels,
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

  const movedNodeIds = plan.changedCells
    .filter((cell) => {
      if (cell.shape === 'edge') return false
      const data = cell.data as { kind?: string; symbolId?: string } | undefined
      // Text annotations / note points are not obstacles: adding, moving or
      // resizing them must leave every wire's route untouched.
      if (isRoutingNeutralDevice({ symbolId: data?.symbolId ?? '' })) return false
      const kind = data?.kind
      return kind !== 'device_label' && kind !== 'group_label' && kind !== 'group'
    })
    .map((cell) => cell.id)
  const previousNodeBBoxes = captureNodeBBoxes(graph, movedNodeIds)
  const schedule = (
    graph.renderer as unknown as {
      schedule?: { queue?: { clearJobs(): void; flushJobsSync(): void } }
    }
  ).schedule
  schedule?.queue?.clearJobs()
  const batchGraph = graph as unknown as {
    startBatch?: (name?: string) => void
    stopBatch?: (name?: string) => void
    addCells?: (cells: unknown) => void
  }
  // X6 is created with `async: false`, so every `setProp` on a changed cell
  // flushes synchronously: it re-renders that cell plus every edge attached to
  // its terminals. A LOD switch touches ~170 cells and each flush re-routes the
  // connected edges again (11k manhattan routes for one LD-B10 load). Keep the
  // async queue (jobs dedupe by cell id) for the mutation loop and drain it once.
  withDeferredRender(graph, () => {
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
        // X6's job queue dedupes by cell id. While rendering is deferred, the
        // removal jobs queued above are still pending when a cell with the same
        // id is added again (removing a node also removes its connected wires,
        // and the new document may re-use those wire ids). The new render job
        // would replace the pending removal callback and leave the stale view
        // in the DOM — duplicate edges after importing a document. Drain the
        // removal jobs before adding the replacement cells.
        schedule?.queue?.flushJobsSync()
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
  })
  if (movedNodeIds.length > 0) {
    refreshEdgesAfterNodeMove(graph, movedNodeIds, previousNodeBBoxes)
  }
  // Preserve the previous full-render behavior: document updates end the graph
  // selection so X6's selection box does not cover freshly updated cells.
  if (!options?.preserveSelection && (plan.changedIds.length > 0 || plan.removedIds.length > 0)) {
    graph.cleanSelection()
  }
  renderedCellSignatures.set(graph, nextSignatures)
  for (const group of doc.groups ?? []) {
    const label = graph.getCellById(getGroupLabelId(group.id))
    if (label && typeof label.toFront === 'function') label.toFront()
  }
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

export function getGroupLabelId(groupId: string): string {
  return `${groupId}__label`
}

export function getGroupLabelOffset(group: GroupBox): { dx: number; dy: number } {
  const dx = Number(group.labelDx ?? 10)
  const dy = Number(group.labelDy ?? 2)
  return {
    dx: Number.isFinite(dx) ? dx : 10,
    dy: Number.isFinite(dy) ? dy : 2,
  }
}

export function groupLabelToX6Node(group: GroupBox): Record<string, unknown> {
  const { dx, dy } = getGroupLabelOffset(group)
  const width = Math.max(80, Math.min(320, Math.ceil(group.label.length * 12) + 20))
  const height = 20
  return {
    id: getGroupLabelId(group.id),
    shape: 'rect',
    x: Math.round(group.x + dx),
    y: Math.round(group.y + dy),
    width,
    height,
    zIndex: 1000,
    selectable: false,
    movable: true,
    data: { kind: 'group_label', groupId: group.id },
    attrs: {
      body: { fill: 'transparent', stroke: 'none' },
      label: {
        text: group.label,
        fill: group.color ?? '#1d4ed8',
        fontSize: 12,
        fontWeight: 700,
        textAnchor: 'middle',
        textVerticalAnchor: 'middle',
        fontFamily: 'Inter, system-ui, sans-serif',
        textWrap: { width: width - 10, height: height - 2, ellipsis: true },
      },
    },
    label: { position: { name: 'center' } },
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
export { applyHighlights, type OverlayHighlights } from './x6Highlights.js'
