import { describe, expect, it, vi } from 'vitest'
import type { Edge } from '@antv/x6'
import { updateEdgeLabelsInPlace } from './edgeLabelUpdate.js'

describe('updateEdgeLabelsInPlace', () => {
  it('returns false when label count changes so caller falls back to setLabels', () => {
    const setPropByPath = vi.fn()
    const edge = {
      getLabels: () => [{ attrs: { label: { text: '101' } } }],
      setPropByPath,
    } as unknown as Edge
    expect(updateEdgeLabelsInPlace(edge, [])).toBe(false)
    expect(setPropByPath).not.toHaveBeenCalled()
  })

  it('updates nested attrs and scalar keys in place without replacing the labels array', () => {
    const setPropByPath = vi.fn()
    const edge = {
      getLabels: () => [{ attrs: { label: { text: '101' } }, position: 0.5 }],
      setPropByPath,
    } as unknown as Edge
    const ok = updateEdgeLabelsInPlace(edge, [
      {
        position: 0.7,
        attrs: { label: { text: '102', fill: '#000' }, body: { stroke: '#dc2626' } },
      },
    ])
    expect(ok).toBe(true)
    expect(setPropByPath).toHaveBeenCalledWith('labels/0/position', 0.7)
    expect(setPropByPath).toHaveBeenCalledWith('labels/0/attrs/label/text', '102')
    expect(setPropByPath).toHaveBeenCalledWith('labels/0/attrs/label/fill', '#000')
    expect(setPropByPath).toHaveBeenCalledWith('labels/0/attrs/body/stroke', '#dc2626')
  })
})
