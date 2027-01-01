import { describe, expect, it } from 'vitest'
import { DEFAULT_ELK_LAYOUT_SETTINGS } from './elkLayoutSettings'
import {
  buildElkLayoutCandidatePlan,
  ELK_LAYOUT_CANDIDATE_LIMIT,
  refineElkLayoutCandidatePlan,
} from './elkLayoutSearch'

const baseOptions = {
  'elk.direction': 'RIGHT',
  'elk.spacing.nodeNode': '72',
  'elk.layered.spacing.nodeNodeBetweenLayers': '100',
  'elk.layered.spacing.edgeNodeBetweenLayers': '56',
  'elk.layered.spacing.edgeEdgeBetweenLayers': '24',
  'elk.aspectRatio': '1.6',
  'elk.layered.thoroughness': '20',
  'elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX',
}

describe('ELK candidate planning', () => {
  it('is deterministic and stays below the hard candidate ceiling', () => {
    const settings = { ...DEFAULT_ELK_LAYOUT_SETTINGS, direction: 'auto' as const }
    const first = buildElkLayoutCandidatePlan(baseOptions, settings, 'RIGHT')
    const second = buildElkLayoutCandidatePlan(baseOptions, settings, 'RIGHT')

    expect(first).toEqual(second)
    expect(first).toHaveLength(4)
    expect(first.length).toBeLessThanOrEqual(ELK_LAYOUT_CANDIDATE_LIMIT)
    expect(first[0].options).toEqual(baseOptions)
  })

  it('refines the current winner and clamps local numeric mutations', () => {
    const winner = { ...baseOptions, 'elk.direction': 'DOWN', 'elk.spacing.nodeNode': '160' }
    const refinements = refineElkLayoutCandidatePlan(winner, 2)

    expect(refinements).toHaveLength(3)
    for (const candidate of refinements) {
      expect(candidate.options['elk.direction']).toBe('DOWN')
      expect(candidate.options['elk.layered.nodePlacement.strategy']).toBe('NETWORK_SIMPLEX')
      expect(Number(candidate.options['elk.spacing.nodeNode'])).toBeLessThanOrEqual(160)
      expect(Number(candidate.options['elk.spacing.nodeNode'])).toBeGreaterThanOrEqual(24)
    }
    expect(refinements[0].options['elk.spacing.nodeNode']).toBe('136')
  })
})
