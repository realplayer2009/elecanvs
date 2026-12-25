import {
  LARGE_DIAGRAM_OVERVIEW_DEVICE_THRESHOLD,
  LARGE_DIAGRAM_OVERVIEW_WIRE_THRESHOLD,
  type RenderLodLevel,
} from './viewportLod.js'

/**
 * Diagram-size LOD thresholds. Small/normal diagrams keep the exact manhattan +
 * jumpover rendering; only diagrams above these wire counts switch to cheaper
 * routers/connectors so interactive editing stays responsive.
 */
export const LARGE_DIAGRAM_ORTH_WIRE_THRESHOLD = 200
export const LARGE_DIAGRAM_SIMPLE_CONNECTOR_THRESHOLD = 400
export { LARGE_DIAGRAM_OVERVIEW_WIRE_THRESHOLD } from './viewportLod.js'

export interface LargeDiagramEdgeOptions {
  forceOrth: boolean
  simpleConnector: boolean
  overview: boolean
}

/**
 * Pure helper returning the LOD edge options for a diagram with `wireCount`
 * wires. Thresholds are exclusive: exactly 200 wires still uses manhattan,
 * exactly 400 wires still uses the jumpover connector and exactly 300 wires
 * still renders the full-fidelity wire labels.
 */
export function getLargeDiagramEdgeOptions(wireCount: number): LargeDiagramEdgeOptions {
  return {
    forceOrth: wireCount > LARGE_DIAGRAM_ORTH_WIRE_THRESHOLD,
    simpleConnector: wireCount > LARGE_DIAGRAM_SIMPLE_CONNECTOR_THRESHOLD,
    overview: wireCount > LARGE_DIAGRAM_OVERVIEW_WIRE_THRESHOLD,
  }
}

/**
 * Decide whether a document should use the cheap overview LOD. An explicit
 * `lod` always wins; otherwise large device or wire counts auto-switch to
 * overview so small/normal diagrams stay pixel-identical to the full render.
 */
export function shouldUseOverviewLod(
  doc: { devices: readonly unknown[]; wires: readonly unknown[] },
  lod?: RenderLodLevel,
): boolean {
  if (lod === 'overview') return true
  if (lod === 'full') return false
  return (
    doc.devices.length > LARGE_DIAGRAM_OVERVIEW_DEVICE_THRESHOLD ||
    doc.wires.length > LARGE_DIAGRAM_OVERVIEW_WIRE_THRESHOLD
  )
}

/**
 * FNV-1a 32-bit hash of the ordered string list, rendered as hex plus item
 * count. Used to fold a large `excludeNodes` array into a single signature
 * token instead of `JSON.stringify`-ing it for every edge on every render.
 */
export function hashStringList(values: readonly string[]): string {
  let hash = 0x811c9dc5
  for (const value of values) {
    for (let i = 0; i < value.length; i += 1) {
      hash ^= value.charCodeAt(i)
      hash = Math.imul(hash, 0x01000193)
    }
    // Separator so ['ab', 'c'] and ['a', 'bc'] hash differently.
    hash ^= 0x1f
    hash = Math.imul(hash, 0x01000193)
  }
  return `${(hash >>> 0).toString(16).padStart(8, '0')}-${values.length}`
}
