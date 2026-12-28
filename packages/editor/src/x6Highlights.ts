import type { DocumentDiff, ElecanvsDocument, ErcIssue } from '@elecanvs/ir'
import type { Graph } from '@antv/x6'
import { getDefaultWireStrokeWidth, getWireColor, getWireStrokeWidth } from './wireStyle.js'
import { withDeferredRender } from './deferredRender.js'
import type { RenderLodLevel } from './viewportLod.js'

interface AttrCell {
  attr(path: string): unknown
  attr(path: string, value: unknown): unknown
}

// X6's attr() setter deep-clones the value and emits change events even when
// the value is identical. Highlights run over every device and wire on each
// document change, so only write attributes that actually differ.
function setAttrIfChanged(cell: AttrCell, path: string, value: unknown): void {
  const current = cell.attr(path)
  if (current === value) return
  // The highlight pass resets every cell to the SVG defaults (`opacity: 1`,
  // `filter: none`). Those attributes are absent from freshly rendered cells;
  // writing them would dirty every view and make X6 re-route every edge again
  // for a result that looks identical, so treat "absent" as the default.
  if (current === undefined && (value === 1 || value === 'none')) return
  cell.attr(path, value)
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
  /** 当前渲染 LOD：overview 下端口不带逐端口样式，不能写默认圆点属性。 */
  lod?: RenderLodLevel
}

export function applyHighlights(graph: Graph, doc: ElecanvsDocument, hl: OverlayHighlights): void {
  // Highlights touch every device/port/wire on the sheet: defer X6's per-change
  // view updates so the affected edges are re-routed once instead of per prop.
  withDeferredRender(graph, () => applyHighlightsNow(graph, doc, hl))
}

function applyHighlightsNow(graph: Graph, doc: ElecanvsDocument, hl: OverlayHighlights): void {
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
    setAttrIfChanged(node, `${visualSelector}/opacity`, opacity)
    setAttrIfChanged(node, `${visualSelector}/filter`, filter)
    setAttrIfChanged(
      node,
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

    // Overview LOD renders terminal ports as bare `{ id, group, args }` items that
    // inherit the group's small dot (r 2). Writing the full-detail default circle
    // here would override that style and dirty every port of a huge sheet.
    if (
      hl.lod !== 'overview' &&
      (dev.symbolId === 'terminal_block' || dev.symbolId === 'terminal_strip')
    ) {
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
    let width = getWireStrokeWidth(w, getDefaultWireStrokeWidth(doc.metadata))
    let opacity = 1
    let filter = 'none'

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
    } else if (isSelected) {
      // Keep the wire's own colour while selected so colour/arrow edits are
      // visible immediately; selection adds a thicker stroke and blue glow.
      width = 3.2
      filter = 'drop-shadow(0 0 5px #2563eb)'
    } else if (inTrace || isHlTermWire) {
      stroke = '#0284c7'
      width = 3.2
    } else if (isWarn) {
      width = 2.4
    }

    setAttrIfChanged(edge, 'line/stroke', stroke)
    setAttrIfChanged(edge, 'line/strokeWidth', width)
    setAttrIfChanged(edge, 'line/opacity', opacity)
    setAttrIfChanged(edge, 'line/filter', filter)
    if (w.arrowStart) {
      setAttrIfChanged(edge, 'line/sourceMarker/fill', stroke)
      setAttrIfChanged(edge, 'line/sourceMarker/opacity', opacity)
    }
    if (w.arrowEnd) {
      setAttrIfChanged(edge, 'line/targetMarker/fill', stroke)
      setAttrIfChanged(edge, 'line/targetMarker/opacity', opacity)
    }
  }
}
