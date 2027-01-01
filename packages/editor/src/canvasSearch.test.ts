import { describe, expect, it } from 'vitest'
import { SAMPLE_CABINET_WIRING } from '@elecanvs/ir'
import { searchCanvasEntities } from './canvasSearch.js'

describe('searchCanvasEntities', () => {
  it('returns sheets when query is empty', () => {
    const hits = searchCanvasEntities(SAMPLE_CABINET_WIRING, '')
    expect(hits.length).toBeGreaterThan(0)
    expect(hits.every((hit) => hit.kind === 'sheet')).toBe(true)
  })

  it('finds devices by tag, name, or port label across sheets', () => {
    const device = SAMPLE_CABINET_WIRING.devices[0]
    const hits = searchCanvasEntities(SAMPLE_CABINET_WIRING, device.tag)
    expect(hits.some((hit) => hit.kind === 'device' && hit.id === device.id)).toBe(true)
    expect(hits[0].kind).toBe('device')
  })

  it('finds wires by label or endpoint tag and respects result limit', () => {
    const wire = SAMPLE_CABINET_WIRING.wires[0]
    const hits = searchCanvasEntities(SAMPLE_CABINET_WIRING, wire.label || wire.id, { limit: 3 })
    expect(hits.some((hit) => hit.kind === 'wire' && hit.id === wire.id)).toBe(true)
    expect(hits.length).toBeLessThanOrEqual(3)
  })

  it('returns empty when nothing matches', () => {
    expect(searchCanvasEntities(SAMPLE_CABINET_WIRING, '__nonexistent_xyz__')).toEqual([])
  })
})
