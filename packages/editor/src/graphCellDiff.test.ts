import { describe, expect, it } from 'vitest'
import { planGraphCellUpdate, type GraphCellJson } from './graphCellDiff.js'

const cell = (id: string, extra: Record<string, unknown> = {}): GraphCellJson => ({
  id,
  ...extra,
})
const wire = (id: string, source: string, target: string): GraphCellJson => ({
  id,
  shape: 'edge',
  source: { cell: source, port: 'out' },
  target: { cell: target, port: 'in' },
})
const signatures = (cells: GraphCellJson[]) =>
  new Map(cells.map((item) => [item.id, JSON.stringify(item)]))

describe('planGraphCellUpdate', () => {
  it('treats every cell as changed on the first render', () => {
    const cells = [cell('d1'), wire('w1', 'd1', 'd2'), cell('d2')]
    const plan = planGraphCellUpdate(cells, [], undefined)
    expect(plan.changedIds).toEqual(['d1', 'w1', 'd2'])
    expect(plan.removedIds).toEqual([])
    expect(plan.reusedIds).toEqual([])
  })

  it('reuses all cells when nothing changed', () => {
    const cells = [cell('d1'), cell('d2'), wire('w1', 'd1', 'd2')]
    const plan = planGraphCellUpdate(
      cells,
      cells.map((item) => item.id),
      signatures(cells),
    )
    expect(plan.changedCells).toEqual([])
    expect(plan.removedIds).toEqual([])
    expect(plan.reusedIds).toEqual(['d1', 'd2', 'w1'])
  })

  it('updates one changed device and its connected wires only', () => {
    const previous = [
      cell('d1', { x: 0 }),
      cell('d2'),
      wire('w1', 'd1', 'd2'),
      wire('w2', 'd2', 'd3'),
      cell('d3'),
    ]
    const desired = [
      cell('d1', { x: 10 }),
      cell('d2'),
      wire('w1', 'd1', 'd2'),
      wire('w2', 'd2', 'd3'),
      cell('d3'),
    ]
    const plan = planGraphCellUpdate(
      desired,
      previous.map((item) => item.id),
      signatures(previous),
    )
    expect(plan.changedIds).toEqual(['d1', 'w1'])
    expect(plan.reusedIds).toEqual(['d2', 'w2', 'd3'])
  })

  it('propagates changes through a parent cell', () => {
    const previous = [cell('group'), cell('child', { parent: 'group', x: 0 })]
    const desired = [cell('group', { x: 20 }), cell('child', { parent: 'group', x: 0 })]
    const plan = planGraphCellUpdate(
      desired,
      previous.map((item) => item.id),
      signatures(previous),
    )
    expect(plan.changedIds).toEqual(['group', 'child'])
  })

  it('removes missing cells and refreshes a surviving edge when its endpoint is removed', () => {
    const previous = [cell('d1'), cell('d2'), wire('w1', 'd1', 'd2')]
    const desired = [cell('d1'), wire('w1', 'd1', 'd2')]
    const plan = planGraphCellUpdate(
      desired,
      previous.map((item) => item.id),
      signatures(previous),
    )
    expect(plan.removedIds).toEqual(['d2'])
    expect(plan.changedIds).toEqual(['w1'])
    expect(plan.reusedIds).toEqual(['d1'])
  })

  it('adds new cells without touching existing ones', () => {
    const previous = [cell('d1')]
    const desired = [cell('d1'), wire('w1', 'd1', 'd2'), cell('d2')]
    const plan = planGraphCellUpdate(
      desired,
      previous.map((item) => item.id),
      signatures(previous),
    )
    expect(plan.changedIds).toEqual(['w1', 'd2'])
    expect(plan.removedIds).toEqual([])
    expect(plan.reusedIds).toEqual(['d1'])
  })
})
