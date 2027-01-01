/**
 * Shared geometry scorer for the browser layout audit and the offline evaluator.
 *
 * Input points are already sampled in the coordinate space being measured. The
 * browser audit samples SVG paths every 3 screen px; the offline evaluator
 * samples ELK polylines every 3 document px. Keeping the definitions in one
 * module prevents the two entry points from drifting apart.
 */

export function calculateLayoutMetrics({ nodes, edges, nets = {}, labels }) {
  if (!Array.isArray(nodes) || !Array.isArray(edges) || !Array.isArray(labels)) {
    throw new Error('layout metrics require nodes, edges and labels arrays')
  }
  const boxOverlap = (a, b) =>
    a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y
  let overlaps = 0
  for (let i = 0; i < nodes.length; i += 1) {
    for (let j = i + 1; j < nodes.length; j += 1) {
      if (boxOverlap(nodes[i], nodes[j])) overlaps += 1
    }
  }

  let labelOverlaps = 0
  for (let i = 0; i < labels.length; i += 1) {
    for (let j = i + 1; j < labels.length; j += 1) {
      if (boxOverlap(labels[i], labels[j])) labelOverlaps += 1
    }
  }

  const inside = (pt, n) =>
    pt.x > n.x + 3 && pt.x < n.x + n.w - 3 && pt.y > n.y + 3 && pt.y < n.y + n.h - 3
  const hitsByEdge = {}
  const endpointHitsByEdge = {}
  let hits = 0
  let endpointHits = 0
  for (const e of edges) {
    const endpoints = e.endpoints ?? []
    for (const n of nodes) {
      let count = 0
      for (const pt of e.pts) if (inside(pt, n)) count += 1
      if (count === 0) continue
      if (endpoints.includes(n.id)) {
        endpointHits += count
        endpointHitsByEdge[e.id] = endpointHitsByEdge[e.id] ?? {}
        endpointHitsByEdge[e.id][n.id] = count
      } else {
        hits += count
        hitsByEdge[e.id] = hitsByEdge[e.id] ?? {}
        hitsByEdge[e.id][n.id] = count
      }
    }
  }

  const labelHitsByEdge = {}
  let labelHits = 0
  for (const e of edges) {
    for (const l of labels) {
      let count = 0
      for (const pt of e.pts) if (inside(pt, l)) count += 1
      if (count === 0) continue
      labelHits += count
      labelHitsByEdge[e.id] = labelHitsByEdge[e.id] ?? {}
      labelHitsByEdge[e.id][l.id] = count
    }
  }

  const cross = (a, b, c, d) => {
    const den = (a.x - b.x) * (c.y - d.y) - (a.y - b.y) * (c.x - d.x)
    if (Math.abs(den) < 1e-9) return null
    const t = ((a.x - c.x) * (c.y - d.y) - (a.y - c.y) * (c.x - d.x)) / den
    const u = -((a.x - b.x) * (a.y - c.y) - (a.y - b.y) * (a.x - c.x)) / den
    if (t <= 0.001 || t >= 0.999 || u <= 0.001 || u >= 0.999) return null
    return { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) }
  }
  // Same-net collinear parallel wires can look like repeated crossings because
  // their 3px sample phases differ. Preserve the audit's co-travel definition.
  const coTravel = (a, p, b, q) => {
    let close = 0
    for (let off = -5; off <= 5; off += 1) {
      const pa = a[p + off]
      if (!pa) continue
      let best = Infinity
      for (let k = -6; k <= 6; k += 1) {
        const pb = b[q + k]
        if (!pb) continue
        const d = Math.hypot(pa.x - pb.x, pa.y - pb.y)
        if (d < best) best = d
      }
      if (best < 2.5) close += 1
    }
    return close >= 7
  }
  let crossings = 0
  let overlapCrossings = 0
  const visualPoints = new Set()
  for (let i = 0; i < edges.length; i += 1) {
    for (let j = i + 1; j < edges.length; j += 1) {
      const seen = new Set()
      const a = edges[i].pts
      const b = edges[j].pts
      const sameNet = Boolean(nets[edges[i].id] && nets[edges[i].id] === nets[edges[j].id])
      for (let p = 0; p < a.length - 1; p += 1) {
        for (let q = 0; q < b.length - 1; q += 1) {
          const pt = cross(a[p], a[p + 1], b[q], b[q + 1])
          if (!pt) continue
          const key = `${Math.round(pt.x / 4)}:${Math.round(pt.y / 4)}`
          if (seen.has(key)) continue
          seen.add(key)
          crossings += 1
          const isOverlap = coTravel(a, p, b, q)
          if (isOverlap) overlapCrossings += 1
          else if (!sameNet) visualPoints.add(`${Math.round(pt.x / 6)}:${Math.round(pt.y / 6)}`)
        }
      }
    }
  }

  if (nodes.length === 0) throw new Error('layout metrics require at least one node')
  const minX = Math.min(...nodes.map((n) => n.x))
  const minY = Math.min(...nodes.map((n) => n.y))
  const maxX = Math.max(...nodes.map((n) => n.x + n.w))
  const maxY = Math.max(...nodes.map((n) => n.y + n.h))
  const area = nodes.reduce((sum, n) => sum + n.w * n.h, 0)
  const compactness = (area / ((maxX - minX) * (maxY - minY))) * 100
  return {
    overlaps,
    hits,
    endpointHits,
    labelHits,
    labelOverlaps,
    labelCount: labels.length,
    crossings,
    overlapCrossings,
    visualCrossings: visualPoints.size,
    spanX: Math.round(maxX - minX),
    spanY: Math.round(maxY - minY),
    compactness: Math.round(compactness * 10) / 10,
    hitsByEdge,
    endpointHitsByEdge,
    labelHitsByEdge,
  }
}
