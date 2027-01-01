import type { ElkLayoutSettings } from './elkLayoutSettings.js'

/** Hard ceiling protects the UI even if future presets add more candidates. */
export const ELK_LAYOUT_CANDIDATE_LIMIT = 18

export type ElkLayoutCandidateKind = 'base' | 'placement' | 'layering' | 'direction' | 'refinement'

export interface ElkLayoutCandidate {
  id: string
  pass: number
  kind: ElkLayoutCandidateKind
  /** Complete root options for this candidate, not just a delta. */
  options: Record<string, string>
}

const NUMERIC_RANGES = {
  'elk.spacing.nodeNode': [24, 160],
  'elk.layered.spacing.nodeNodeBetweenLayers': [40, 240],
  'elk.layered.spacing.edgeNodeBetweenLayers': [16, 160],
  'elk.layered.spacing.edgeEdgeBetweenLayers': [8, 128],
  'elk.aspectRatio': [0.4, 4],
  'elk.layered.thoroughness': [1, 50],
} as const

function scaled(options: Record<string, string>, key: string, factor: number): string {
  const current = Number(options[key])
  const fallback = Number(
    key === 'elk.aspectRatio' ? 1.6 : key === 'elk.layered.thoroughness' ? 20 : 0,
  )
  const value = Number.isFinite(current) ? current : fallback
  const [min, max] = NUMERIC_RANGES[key as keyof typeof NUMERIC_RANGES]
  return String(Math.round(Math.min(max, Math.max(min, value * factor)) * 100) / 100)
}

/**
 * Deterministic first-round sweep. The first candidate is the exact user
 * configuration; the others vary one strategy family at a time.
 */
export function buildElkLayoutCandidatePlan(
  baseOptions: Record<string, string>,
  settings: ElkLayoutSettings,
  automaticDirection: 'RIGHT' | 'DOWN',
): ElkLayoutCandidate[] {
  const base: ElkLayoutCandidate = {
    id: 'base',
    pass: 1,
    kind: 'base',
    options: { ...baseOptions },
  }
  if (!settings.autoPick) return [base]

  const candidates: ElkLayoutCandidate[] = [
    base,
    {
      id: 'placement-interactive',
      pass: 1,
      kind: 'placement',
      options: {
        ...baseOptions,
        'elk.layered.nodePlacement.strategy': 'INTERACTIVE',
        'elk.layered.thoroughness': scaled(baseOptions, 'elk.layered.thoroughness', 1.4),
        'elk.layered.crossingMinimization.greedySwitch.type': 'TWO_SIDED',
      },
    },
    {
      id: 'layering-coffman-graham',
      pass: 1,
      kind: 'layering',
      options: {
        ...baseOptions,
        'elk.layered.layering.strategy': 'COFFMAN_GRAHAM',
        'elk.layered.thoroughness': scaled(baseOptions, 'elk.layered.thoroughness', 0.6),
      },
    },
  ]
  if (settings.direction === 'auto') {
    candidates.push({
      id: `direction-${automaticDirection === 'RIGHT' ? 'DOWN' : 'RIGHT'}`,
      pass: 1,
      kind: 'direction',
      options: {
        ...baseOptions,
        'elk.direction': automaticDirection === 'RIGHT' ? 'DOWN' : 'RIGHT',
      },
    })
  }
  return candidates.slice(0, ELK_LAYOUT_CANDIDATE_LIMIT)
}

/**
 * Later passes are local mutations of the current winner, never a fresh global
 * sweep. Ratios change by pass so pass 3 adds information instead of repeating
 * pass 2. All values stay inside the same persisted setting ranges.
 */
export function refineElkLayoutCandidatePlan(
  bestOptions: Record<string, string>,
  pass: 2 | 3,
): ElkLayoutCandidate[] {
  const offset = pass - 2
  const make = (id: string, overrides: Record<string, string>): ElkLayoutCandidate => ({
    id: `refine-${pass}-${id}`,
    pass,
    kind: 'refinement',
    options: { ...bestOptions, ...overrides },
  })
  return [
    make('compact-spacing', {
      'elk.spacing.nodeNode': scaled(bestOptions, 'elk.spacing.nodeNode', 0.85 - offset * 0.05),
      'elk.layered.spacing.nodeNodeBetweenLayers': scaled(
        bestOptions,
        'elk.layered.spacing.nodeNodeBetweenLayers',
        0.9 - offset * 0.05,
      ),
      'elk.layered.spacing.edgeNodeBetweenLayers': scaled(
        bestOptions,
        'elk.layered.spacing.edgeNodeBetweenLayers',
        0.85,
      ),
      'elk.layered.spacing.edgeEdgeBetweenLayers': scaled(
        bestOptions,
        'elk.layered.spacing.edgeEdgeBetweenLayers',
        0.8,
      ),
    }),
    make('open-spacing', {
      'elk.spacing.nodeNode': scaled(bestOptions, 'elk.spacing.nodeNode', 1.15 + offset * 0.05),
      'elk.layered.spacing.nodeNodeBetweenLayers': scaled(
        bestOptions,
        'elk.layered.spacing.nodeNodeBetweenLayers',
        1.1 + offset * 0.05,
      ),
      'elk.layered.spacing.edgeNodeBetweenLayers': scaled(
        bestOptions,
        'elk.layered.spacing.edgeNodeBetweenLayers',
        1.15,
      ),
      'elk.layered.spacing.edgeEdgeBetweenLayers': scaled(
        bestOptions,
        'elk.layered.spacing.edgeEdgeBetweenLayers',
        1.2,
      ),
      'elk.aspectRatio': scaled(bestOptions, 'elk.aspectRatio', 1.12),
    }),
    make('aspect-layering', {
      'elk.aspectRatio': scaled(bestOptions, 'elk.aspectRatio', offset === 0 ? 0.85 : 1.2),
      'elk.layered.layering.strategy': 'STRETCH_WIDTH',
      'elk.layered.thoroughness': scaled(bestOptions, 'elk.layered.thoroughness', 1.2),
    }),
  ]
}
