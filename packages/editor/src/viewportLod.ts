/**
 * Pure, browser-safe viewport/LOD helpers. No X6 or DOM imports so these stay
 * cheap to call from render paths and unit tests.
 */
import type { ElecanvsDocument } from '@elecanvs/ir'

export interface DocumentBounds {
  x: number
  y: number
  width: number
  height: number
}

/** Below this zoom scale a large diagram switches to the cheap overview LOD. */
export const OVERVIEW_SCALE_THRESHOLD = 0.45
/**
 * Once in overview, a large diagram only returns to full detail at or above
 * this scale. The [OVERVIEW_SCALE_THRESHOLD, FULL_SCALE_THRESHOLD) band keeps
 * the LOD stable while zooming around the threshold.
 */
export const FULL_SCALE_THRESHOLD = 0.5
/** Diagrams with more devices than this may use the overview LOD when zoomed out. */
export const LARGE_DIAGRAM_OVERVIEW_DEVICE_THRESHOLD = 120
/**
 * Diagrams above this device count stay in overview until the user zooms to
 * 100%: the 2000-item fixture fits at ~46% where full detail (port labels,
 * wire pills) costs ~20 s to render while overview takes ~1 s.
 */
export const HUGE_DIAGRAM_OVERVIEW_DEVICE_THRESHOLD = 400
/** Zoom scale at which even a huge diagram is allowed to render full detail. */
export const HUGE_DIAGRAM_FULL_DETAIL_SCALE = 1
/** Wire-dense diagrams keep the overview LOD at every zoom level. */
export const LARGE_DIAGRAM_OVERVIEW_WIRE_THRESHOLD = 300

export type RenderLodLevel = 'full' | 'overview'

export interface ViewportSize {
  width: number
  height: number
}

/**
 * Zoom threshold below which a diagram with `deviceCount` devices uses the
 * overview LOD. Large diagrams switch at 45%, huge ones only at 100%.
 */
export function overviewScaleThreshold(deviceCount: number): number {
  return deviceCount > HUGE_DIAGRAM_OVERVIEW_DEVICE_THRESHOLD
    ? HUGE_DIAGRAM_FULL_DETAIL_SCALE
    : OVERVIEW_SCALE_THRESHOLD
}

/**
 * Zoom threshold at or above which a diagram returns to full detail. Large
 * diagrams wait for 50% (hysteresis against `overviewScaleThreshold`); huge
 * diagrams have no hysteresis band and return at 100%.
 */
export function fullDetailScaleThreshold(deviceCount: number): number {
  return deviceCount > HUGE_DIAGRAM_OVERVIEW_DEVICE_THRESHOLD
    ? HUGE_DIAGRAM_FULL_DETAIL_SCALE
    : FULL_SCALE_THRESHOLD
}

/**
 * Estimate the zoom scale X6 `zoomToFit({ padding, maxScale })` will pick for
 * a document in a viewport of the given size. Used to choose the LOD for the
 * very first render of a freshly loaded diagram, before zoomToFit emits its
 * `scale` event (otherwise a large diagram renders full detail once and then
 * re-renders in overview).
 *
 * Returns `null` when the document has no bounds or the viewport is too small
 * after padding.
 */
export function estimateFitScale(
  doc: ElecanvsDocument,
  viewport: ViewportSize,
  padding = 48,
  maxScale = 1,
): number | null {
  const bounds = getDocumentBounds(doc)
  if (!bounds) return null
  const availableWidth = viewport.width - padding * 2
  const availableHeight = viewport.height - padding * 2
  if (availableWidth <= 0 || availableHeight <= 0) return null
  const contentWidth = Math.max(bounds.width, 1)
  const contentHeight = Math.max(bounds.height, 1)
  return Math.min(availableWidth / contentWidth, availableHeight / contentHeight, maxScale)
}

/**
 * Pure LOD decision: only large diagrams (device count above the exclusive
 * threshold) that are also zoomed out (scale below the exclusive threshold)
 * drop to the overview LOD.
 */
export function resolveRenderLodLevel(scale: number, deviceCount: number): RenderLodLevel {
  return deviceCount > LARGE_DIAGRAM_OVERVIEW_DEVICE_THRESHOLD && scale < OVERVIEW_SCALE_THRESHOLD
    ? 'overview'
    : 'full'
}

/**
 * Viewport-aware LOD decision used by the live canvas: large diagrams follow
 * the current zoom scale (overview while zoomed far out, full detail once the
 * user zooms in past the threshold), while wire-dense diagrams stay in
 * overview at every scale because their edge labels dominate the render cost.
 *
 * `previous` enables the hysteresis band: inside
 * [overviewScaleThreshold, fullDetailScaleThreshold) the previous level is
 * kept, so small zoom jitter around the threshold does not flip LOD back and
 * forth. Without `previous` the band resolves to full detail.
 */
export function resolveViewportLodLevel(
  scale: number,
  doc: { devices: readonly unknown[]; wires: readonly unknown[] },
  previous?: RenderLodLevel,
): RenderLodLevel {
  const deviceCount = doc.devices.length
  if (deviceCount > LARGE_DIAGRAM_OVERVIEW_DEVICE_THRESHOLD) {
    if (scale < overviewScaleThreshold(deviceCount)) return 'overview'
    if (scale >= fullDetailScaleThreshold(deviceCount)) return 'full'
    return previous ?? 'full'
  }
  return doc.wires.length > LARGE_DIAGRAM_OVERVIEW_WIRE_THRESHOLD ? 'overview' : 'full'
}

function intersects(a: DocumentBounds, b: DocumentBounds): boolean {
  return (
    a.x <= b.x + b.width && a.x + a.width >= b.x && a.y <= b.y + b.height && a.y + a.height >= b.y
  )
}

/**
 * Axis-aligned bounds covering every device, group, power bus and cross-sheet
 * reference in the document. Returns `null` for an empty drawing.
 */
export function getDocumentBounds(doc: ElecanvsDocument): DocumentBounds | null {
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  let count = 0

  const include = (entity: DocumentBounds) => {
    count += 1
    minX = Math.min(minX, entity.x)
    minY = Math.min(minY, entity.y)
    maxX = Math.max(maxX, entity.x + entity.width)
    maxY = Math.max(maxY, entity.y + entity.height)
  }

  for (const device of doc.devices ?? []) include(device)
  for (const group of doc.groups ?? []) include(group)
  for (const bus of doc.powerBuses ?? []) include(bus)
  for (const reference of doc.references ?? []) include(reference)

  if (count === 0) return null
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY }
}

/**
 * Pure viewport culling: keep only entities intersecting the padded viewport,
 * wires whose source OR target is visible, and the remote endpoint
 * devices/powerBuses/references of those kept wires so no edge dangles. Sheets,
 * nets, metadata and other document fields are preserved intact.
 */
export function filterDocumentByViewport(
  doc: ElecanvsDocument,
  viewport: DocumentBounds,
  padding = 240,
): ElecanvsDocument {
  const padded: DocumentBounds = {
    x: viewport.x - padding,
    y: viewport.y - padding,
    width: viewport.width + padding * 2,
    height: viewport.height + padding * 2,
  }

  const visibleDevices = (doc.devices ?? []).filter((device) => intersects(device, padded))
  const visibleGroups = (doc.groups ?? []).filter((group) => intersects(group, padded))
  const visibleBuses = (doc.powerBuses ?? []).filter((bus) => intersects(bus, padded))
  const visibleReferences = (doc.references ?? []).filter((ref) => intersects(ref, padded))

  const visibleIds = new Set<string>()
  for (const device of visibleDevices) visibleIds.add(device.id)
  for (const group of visibleGroups) visibleIds.add(group.id)
  for (const bus of visibleBuses) visibleIds.add(bus.id)
  for (const reference of visibleReferences) visibleIds.add(reference.id)

  const wires = (doc.wires ?? []).filter(
    (wire) => visibleIds.has(wire.source.deviceId) || visibleIds.has(wire.target.deviceId),
  )

  const neededIds = new Set<string>()
  for (const wire of wires) {
    if (!visibleIds.has(wire.source.deviceId)) neededIds.add(wire.source.deviceId)
    if (!visibleIds.has(wire.target.deviceId)) neededIds.add(wire.target.deviceId)
  }

  const devices = [...visibleDevices]
  const groups = [...visibleGroups]
  const powerBuses = [...visibleBuses]
  const references = [...visibleReferences]
  if (neededIds.size > 0) {
    const present = new Set<string>(devices.map((device) => device.id))
    for (const device of doc.devices ?? []) {
      if (neededIds.has(device.id) && !present.has(device.id)) {
        devices.push(device)
        present.add(device.id)
      }
    }
    for (const bus of doc.powerBuses ?? []) {
      if (neededIds.has(bus.id) && !present.has(bus.id)) {
        powerBuses.push(bus)
        present.add(bus.id)
      }
    }
    for (const reference of doc.references ?? []) {
      if (neededIds.has(reference.id) && !present.has(reference.id)) {
        references.push(reference)
        present.add(reference.id)
      }
    }
  }

  return {
    ...doc,
    devices,
    ...(doc.groups ? { groups } : {}),
    ...(doc.powerBuses ? { powerBuses } : {}),
    ...(doc.references ? { references } : {}),
    wires,
  }
}
