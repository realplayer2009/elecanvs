import type { DocumentMetadata, Wire } from '@elecanvs/ir'

/**
 * Wire presentation helpers shared by the X6 adapter and the properties panel.
 *
 * `Wire.color` may hold an IEC 60757 colour abbreviation (RD, BU, GNYE, ...),
 * a hex value, or a CSS colour name. When it is absent (or not understood)
 * the wire renders in the default black ink.
 */
export const DEFAULT_WIRE_COLOR = '#0f172a'

/** Routing defaults: wider spacing between wire runs, tighter obstacle clearance. */
export const DEFAULT_WIRE_CLEARANCE = 2
export const MIN_WIRE_CLEARANCE = 0
export const MAX_WIRE_CLEARANCE = 32
export const DEFAULT_WIRE_SPACING = 16
export const MIN_WIRE_SPACING = 4
export const MAX_WIRE_SPACING = 48
export const MIN_WIRE_STROKE_WIDTH = 0.5
export const MAX_WIRE_STROKE_WIDTH = 12

function clampNumber(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, value))
}

/** Minimum clearance (px) between routed segments and unrelated devices. */
export function getWireClearance(metadata?: DocumentMetadata): number {
  return clampNumber(
    metadata?.wireClearance,
    DEFAULT_WIRE_CLEARANCE,
    MIN_WIRE_CLEARANCE,
    MAX_WIRE_CLEARANCE,
  )
}

/** Preferred grid spacing (px) between parallel wire runs. */
export function getWireSpacing(metadata?: DocumentMetadata): number {
  return clampNumber(
    metadata?.wireSpacing,
    DEFAULT_WIRE_SPACING,
    MIN_WIRE_SPACING,
    MAX_WIRE_SPACING,
  )
}

/** Document-wide default stroke width; undefined keeps legacy per-signal widths. */
export function getDefaultWireStrokeWidth(metadata?: DocumentMetadata): number | undefined {
  if (metadata?.wireStrokeWidth === undefined) return undefined
  return clampNumber(metadata.wireStrokeWidth, 1.8, MIN_WIRE_STROKE_WIDTH, MAX_WIRE_STROKE_WIDTH)
}

export interface WireSettingsPatch {
  wireClearance?: number
  wireSpacing?: number
  wireStrokeWidth?: number | null
}

/**
 * Apply a wire settings patch to document metadata. An explicit `undefined`
 * (or `null` for `wireStrokeWidth`) clears the field so the legacy default
 * applies again; numeric values are clamped to their allowed ranges.
 */
export function applyWireSettingsPatch(
  metadata: DocumentMetadata,
  patch: WireSettingsPatch,
): DocumentMetadata {
  const next: DocumentMetadata = { ...metadata }
  if ('wireClearance' in patch) {
    if (patch.wireClearance === undefined) delete next.wireClearance
    else
      next.wireClearance = clampNumber(
        patch.wireClearance,
        DEFAULT_WIRE_CLEARANCE,
        MIN_WIRE_CLEARANCE,
        MAX_WIRE_CLEARANCE,
      )
  }
  if ('wireSpacing' in patch) {
    if (patch.wireSpacing === undefined) delete next.wireSpacing
    else
      next.wireSpacing = clampNumber(
        patch.wireSpacing,
        DEFAULT_WIRE_SPACING,
        MIN_WIRE_SPACING,
        MAX_WIRE_SPACING,
      )
  }
  if ('wireStrokeWidth' in patch) {
    if (patch.wireStrokeWidth === undefined || patch.wireStrokeWidth === null) {
      delete next.wireStrokeWidth
    } else {
      next.wireStrokeWidth = clampNumber(
        patch.wireStrokeWidth,
        1.8,
        MIN_WIRE_STROKE_WIDTH,
        MAX_WIRE_STROKE_WIDTH,
      )
    }
  }
  return next
}

/** Resolve the effective stroke width of one wire. */
export function getWireStrokeWidth(
  wire: Pick<Wire, 'strokeWidth'> & { signalType?: Wire['signalType'] },
  defaultStrokeWidth?: number,
): number {
  if (wire.strokeWidth !== undefined) {
    return clampNumber(wire.strokeWidth, 1.8, MIN_WIRE_STROKE_WIDTH, MAX_WIRE_STROKE_WIDTH)
  }
  if (defaultStrokeWidth !== undefined) {
    return clampNumber(defaultStrokeWidth, 1.8, MIN_WIRE_STROKE_WIDTH, MAX_WIRE_STROKE_WIDTH)
  }
  return wire.signalType === 'power_24v' || wire.signalType === 'power_gnd' ? 2.4 : 1.8
}

export interface WireColorPreset {
  /** Stable key used for data-testid attributes. */
  key: string
  /** Chinese label, also used as an i18n key. */
  label: string
  /** Hex value written into `Wire.color` when the swatch is clicked. */
  value: string
}

/** Click-to-pick wire colours offered in the properties panel. */
export const WIRE_COLOR_PRESETS: readonly WireColorPreset[] = [
  { key: 'black', label: '黑', value: '#0f172a' },
  { key: 'red', label: '红', value: '#dc2626' },
  { key: 'blue', label: '蓝', value: '#2563eb' },
  { key: 'green', label: '绿', value: '#16a34a' },
  { key: 'orange', label: '橙', value: '#ea580c' },
  { key: 'purple', label: '紫', value: '#7c3aed' },
  { key: 'yellow', label: '黄', value: '#ca8a04' },
  { key: 'gray', label: '灰', value: '#64748b' },
]

/** IEC 60757 colour abbreviations (also common WireViz codes) → hex. */
const IEC_COLORS: Record<string, string> = {
  BK: '#0f172a',
  BN: '#92400e',
  RD: '#dc2626',
  OG: '#ea580c',
  YE: '#ca8a04',
  GN: '#16a34a',
  BU: '#2563eb',
  VT: '#7c3aed',
  GY: '#64748b',
  WH: '#cbd5e1',
  PK: '#db2777',
  TQ: '#0891b2',
  GNYE: '#15803d',
  GNYEL: '#15803d',
  PE: '#16a34a',
  L: '#92400e',
  N: '#2563eb',
}

const CSS_NAMED_COLORS = new Set([
  'black',
  'white',
  'red',
  'green',
  'blue',
  'yellow',
  'orange',
  'purple',
  'violet',
  'gray',
  'grey',
  'brown',
  'pink',
  'cyan',
  'teal',
  'magenta',
  'lime',
  'navy',
  'olive',
  'maroon',
  'silver',
  'gold',
  'indigo',
  'crimson',
  'coral',
  'tomato',
  'steelblue',
  'darkred',
  'darkgreen',
  'darkblue',
  'darkorange',
  'darkviolet',
])

const HEX_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i
const FUNC_COLOR_RE = /^(?:rgb|rgba|hsl|hsla)\(\s*[0-9.%\s,/deg+-]+\)$/i

/**
 * Normalise a user supplied colour into a CSS colour string.
 * Returns `null` when the value is empty or not recognised.
 */
export function resolveWireColor(color?: string): string | null {
  const raw = color?.trim()
  if (!raw) return null
  if (HEX_RE.test(raw)) return raw
  if (FUNC_COLOR_RE.test(raw)) return raw
  const lower = raw.toLowerCase()
  if (CSS_NAMED_COLORS.has(lower)) return lower
  const iec = raw.toUpperCase().replace(/[\s_\-/]+/g, '')
  return IEC_COLORS[iec] ?? null
}

/** Effective stroke colour of a wire; defaults to black when unset. */
export function getWireColor(wire: Pick<Wire, 'color'>): string {
  return resolveWireColor(wire.color) ?? DEFAULT_WIRE_COLOR
}

/** True when the given colour string resolves to the same colour as `preset`. */
export function isWireColorActive(wireColor: string | undefined, presetValue: string): boolean {
  return getWireColor({ color: wireColor }).toLowerCase() === presetValue.toLowerCase()
}

export interface WireArrowMarkers {
  sourceMarker: { name: 'block'; width: number; height: number; fill: string } | null
  targetMarker: { name: 'block'; width: number; height: number; fill: string } | null
}

/**
 * Directional arrowheads for a wire. Both ends are off by default; enabling
 * `arrowStart`/`arrowEnd` puts a filled arrowhead at that end, pointing
 * outwards along the wire (start = tail / reverse, end = head / forward).
 */
export function getWireArrowMarkers(
  wire: Pick<Wire, 'color' | 'arrowStart' | 'arrowEnd'>,
): WireArrowMarkers {
  const fill = getWireColor(wire)
  const marker = { name: 'block' as const, width: 5, height: 4, fill }
  return {
    sourceMarker: wire.arrowStart ? { ...marker } : null,
    targetMarker: wire.arrowEnd ? { ...marker } : null,
  }
}

/** X6 `line` attributes for a wire: ink colour, weight, shield dash and arrowheads. */
export interface WireLineAttrs {
  stroke: string
  strokeWidth: number
  strokeDasharray: string | undefined
  sourceMarker: WireArrowMarkers['sourceMarker']
  targetMarker: WireArrowMarkers['targetMarker']
  'marker-start'?: null
  'marker-end'?: null
}

export function getWireLineAttrs(
  wire: Pick<Wire, 'color' | 'arrowStart' | 'arrowEnd' | 'shielded'> & {
    signalType?: Wire['signalType']
    strokeWidth?: number
  },
  defaultStrokeWidth?: number,
): WireLineAttrs {
  const markers = getWireArrowMarkers(wire)
  // X6 v3 cannot clear a marker once rendered by passing `sourceMarker: null`:
  // the rejected special-attr value falls through to the kebab-cased key
  // `source-marker` and the original SVG `marker-start` stays on the path.
  // Explicitly null the SVG attribute when an arrow is switched off.
  return {
    stroke: getWireColor(wire),
    strokeWidth: getWireStrokeWidth(wire, defaultStrokeWidth),
    strokeDasharray: wire.shielded ? '6 3' : undefined,
    sourceMarker: markers.sourceMarker,
    targetMarker: markers.targetMarker,
    ...(markers.sourceMarker ? {} : { 'marker-start': null }),
    ...(markers.targetMarker ? {} : { 'marker-end': null }),
  }
}

/** Pick a readable foreground (check mark) colour for a swatch background. */
export function swatchForeground(hex: string): string {
  const raw = hex.replace('#', '')
  const full =
    raw.length === 3
      ? raw
          .split('')
          .map((c) => c + c)
          .join('')
      : raw
  const r = parseInt(full.slice(0, 2), 16) || 0
  const g = parseInt(full.slice(2, 4), 16) || 0
  const b = parseInt(full.slice(4, 6), 16) || 0
  const linear = (channel: number) => {
    const c = channel / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  const luminance = 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
  // WCAG contrast crossover between white and near-black ink is ~0.179.
  return luminance > 0.179 ? '#0f172a' : '#ffffff'
}
