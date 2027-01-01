import assert from 'node:assert/strict'
import test from 'node:test'
import { calculateLayoutMetrics } from './layout-corpus-metrics.mjs'

const node = (id, x, y, w = 20, h = 20) => ({ id, x, y, w, h })
const edge = (id, points, endpoints = []) => ({ id, pts: points, endpoints })

test('layout scorer counts device overlaps and distinguishes endpoint hits', () => {
  const metrics = calculateLayoutMetrics({
    nodes: [node('a', 0, 0), node('b', 10, 10), node('c', 50, 50)],
    edges: [edge('w', [{ x: 5, y: 5 }, { x: 15, y: 15 }], ['a'])],
    labels: [],
  })
  assert.equal(metrics.overlaps, 1)
  assert.equal(metrics.endpointHits, 2)
  assert.equal(metrics.hits, 1)
  assert.equal(metrics.labelHits, 0)
})

test('layout scorer detects interior and visual crossings but ignores touching endpoints', () => {
  const metrics = calculateLayoutMetrics({
    nodes: [node('a', 0, 0), node('b', 100, 100)],
    edges: [
      edge('h', [{ x: 10, y: 50 }, { x: 90, y: 50 }]),
      edge('v', [{ x: 50, y: 10 }, { x: 50, y: 90 }]),
      edge('touch', [{ x: 10, y: 50 }, { x: 10, y: 90 }]),
    ],
    nets: {},
    labels: [],
  })
  assert.equal(metrics.crossings, 1)
  assert.equal(metrics.visualCrossings, 1)
  assert.equal(metrics.overlapCrossings, 0)
})

test('layout scorer rejects malformed and empty geometry', () => {
  assert.throws(() => calculateLayoutMetrics({ nodes: [], edges: [] }), /arrays/)
  assert.throws(() => calculateLayoutMetrics({ nodes: [], edges: [], labels: [] }), /at least one node/)
})
