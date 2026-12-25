import type { Edge } from '@antv/x6'

/** Update existing edge labels without replacing the labels array or its views. */
export function updateEdgeLabelsInPlace(edge: Edge, value: unknown): boolean {
  const nextLabels = Array.isArray(value) ? (value as Array<Record<string, unknown>>) : []
  if (edge.getLabels().length !== nextLabels.length) return false

  nextLabels.forEach((label, index) => {
    for (const [labelKey, labelValue] of Object.entries(label)) {
      if (labelKey === 'attrs' && labelValue && typeof labelValue === 'object') {
        for (const [selector, attrs] of Object.entries(labelValue as Record<string, unknown>)) {
          if (!attrs || typeof attrs !== 'object') continue
          for (const [attrKey, attrValue] of Object.entries(attrs as Record<string, unknown>)) {
            edge.setPropByPath(`labels/${index}/attrs/${selector}/${attrKey}`, attrValue)
          }
        }
      } else {
        edge.setPropByPath(`labels/${index}/${labelKey}`, labelValue)
      }
    }
  })
  return true
}
