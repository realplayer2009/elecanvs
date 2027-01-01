import type { DocumentElkLayoutSettings } from '@elecanvs/ir'

export type ElkLayoutPreset = NonNullable<DocumentElkLayoutSettings['preset']>
export type ElkLayoutDirection = NonNullable<DocumentElkLayoutSettings['direction']>

export interface ElkLayoutSettings {
  preset: ElkLayoutPreset
  direction: ElkLayoutDirection
  nodeSpacing: number
  layerSpacing: number
  edgeNodeSpacing: number
  edgeEdgeSpacing: number
  aspectRatio: number
  thoroughness: number
  searchPasses: number
  autoPick: boolean
  tidyWires: boolean
}

export const ELK_LAYOUT_PRESETS: Record<Exclude<ElkLayoutPreset, 'custom'>, ElkLayoutSettings> = {
  balanced: {
    preset: 'balanced',
    // Keep the pre-settings auto-layout defaults; selecting horizontal is opt-in.
    direction: 'auto',
    nodeSpacing: 76,
    layerSpacing: 100,
    edgeNodeSpacing: 60,
    edgeEdgeSpacing: 44,
    aspectRatio: 1.6,
    thoroughness: 20,
    searchPasses: 2,
    autoPick: true,
    tidyWires: false,
  },
  compact: {
    preset: 'compact',
    direction: 'horizontal',
    nodeSpacing: 48,
    layerSpacing: 72,
    edgeNodeSpacing: 36,
    edgeEdgeSpacing: 16,
    aspectRatio: 1.2,
    thoroughness: 16,
    searchPasses: 2,
    autoPick: true,
    tidyWires: false,
  },
  clear: {
    preset: 'clear',
    direction: 'horizontal',
    nodeSpacing: 96,
    layerSpacing: 128,
    edgeNodeSpacing: 72,
    edgeEdgeSpacing: 32,
    aspectRatio: 1.8,
    thoroughness: 28,
    searchPasses: 3,
    autoPick: true,
    tidyWires: true,
  },
  'power-vertical': {
    preset: 'power-vertical',
    direction: 'vertical',
    nodeSpacing: 72,
    layerSpacing: 120,
    edgeNodeSpacing: 56,
    edgeEdgeSpacing: 24,
    aspectRatio: 0.7,
    thoroughness: 20,
    searchPasses: 2,
    autoPick: true,
    tidyWires: false,
  },
}

export const DEFAULT_ELK_LAYOUT_SETTINGS: ElkLayoutSettings = { ...ELK_LAYOUT_PRESETS.balanced }

function numberInRange(value: unknown, fallback: number, min: number, max: number): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(max, Math.max(min, value))
    : fallback
}

/** Clamp persisted or untrusted input into the supported editor setting range. */
export function normalizeElkLayoutSettings(
  input?: DocumentElkLayoutSettings | null,
): ElkLayoutSettings {
  const value = input ?? {}
  const hasPersistedValues = input != null && Object.keys(input).length > 0
  const preset =
    value.preset && value.preset in ELK_LAYOUT_PRESETS
      ? value.preset
      : hasPersistedValues
        ? 'custom'
        : 'balanced'
  const base = preset === 'custom' ? DEFAULT_ELK_LAYOUT_SETTINGS : ELK_LAYOUT_PRESETS[preset]
  return {
    preset,
    direction:
      value.direction === 'auto' ||
      value.direction === 'horizontal' ||
      value.direction === 'vertical'
        ? value.direction
        : base.direction,
    nodeSpacing: numberInRange(value.nodeSpacing, base.nodeSpacing, 24, 160),
    layerSpacing: numberInRange(value.layerSpacing, base.layerSpacing, 40, 240),
    edgeNodeSpacing: numberInRange(value.edgeNodeSpacing, base.edgeNodeSpacing, 16, 160),
    edgeEdgeSpacing: numberInRange(value.edgeEdgeSpacing, base.edgeEdgeSpacing, 8, 128),
    aspectRatio: numberInRange(value.aspectRatio, base.aspectRatio, 0.4, 4),
    thoroughness: Math.round(numberInRange(value.thoroughness, base.thoroughness, 1, 50)),
    searchPasses: Math.round(numberInRange(value.searchPasses, base.searchPasses, 1, 3)),
    autoPick: typeof value.autoPick === 'boolean' ? value.autoPick : base.autoPick,
    tidyWires: typeof value.tidyWires === 'boolean' ? value.tidyWires : base.tidyWires,
  }
}

export function getElkLayoutPreset(preset: Exclude<ElkLayoutPreset, 'custom'>): ElkLayoutSettings {
  return { ...ELK_LAYOUT_PRESETS[preset] }
}
