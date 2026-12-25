import { describe, expect, it, vi } from 'vitest'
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

  it('uses supplied desiredSignatures instead of re-serializing cells', () => {
    const cells = [cell('d1'), wire('w1', 'd1', 'd2'), cell('d2')]
    const desiredSignatures = new Map([
      ['d1', 'sig-d1'],
      ['w1', 'sig-w1'],
      ['d2', 'sig-d2'],
    ])
    const unchanged = planGraphCellUpdate(
      cells,
      cells.map((item) => item.id),
      desiredSignatures,
      desiredSignatures,
    )
    expect(unchanged.changedIds).toEqual([])
    expect(unchanged.reusedIds).toEqual(['d1', 'w1', 'd2'])

    // Same object references, but an edited desired signature must force an
    // update (and propagate to the connected wire).
    const changed = new Map(desiredSignatures)
    changed.set('d1', 'sig-d1-edited')
    const plan = planGraphCellUpdate(
      cells,
      cells.map((item) => item.id),
      desiredSignatures,
      changed,
    )
    expect(plan.changedIds).toEqual(['d1', 'w1'])
    expect(plan.reusedIds).toEqual(['d2'])
  })

  it('does not call JSON.stringify when desiredSignatures is provided', () => {
    const cells = [cell('d1'), cell('d2')]
    const desiredSignatures = new Map([
      ['d1', 'sig-a'],
      ['d2', 'sig-b'],
    ])
    const spy = vi.spyOn(JSON, 'stringify')
    try {
      planGraphCellUpdate(
        cells,
        cells.map((item) => item.id),
        desiredSignatures,
        desiredSignatures,
      )
      expect(spy).not.toHaveBeenCalled()

      // Omitting desiredSignatures keeps the JSON.stringify fallback.
      planGraphCellUpdate(
        cells,
        cells.map((item) => item.id),
        desiredSignatures,
      )
      expect(spy).toHaveBeenCalledTimes(2)
    } finally {
      spy.mockRestore()
    }
  })
})
