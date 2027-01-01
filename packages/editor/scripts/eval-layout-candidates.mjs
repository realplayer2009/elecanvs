#!/usr/bin/env node
/**
 * Reproducible, DOM-free layout candidate evaluator.
 *
 * Run from the repository root:
 *   node packages/editor/scripts/eval-layout-candidates.mjs
 *   node packages/editor/scripts/eval-layout-candidates.mjs --only traffic-light
 *   node packages/editor/scripts/eval-layout-candidates.mjs --json /tmp/layout-eval.json
 *
 * Vite is loaded only by main(), so the pure helpers can be tested with node:test.
 */
import { readdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import elkDocumentSchema from '../../ir/schema/elecanvs-document.schema.json' with { type: 'json' }
import { calculateLayoutMetrics } from './layout-corpus-metrics.mjs'

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url))
const EDITOR_DIR = path.resolve(SCRIPT_DIR, '..')
const ROOT_DIR = path.resolve(EDITOR_DIR, '..', '..')
const CORPUS_DIR = path.join(ROOT_DIR, 'examples', 'circuit-corpus')
const SAMPLE_STEP = 3
const DEFAULT_EDGE_EDGE = [24, 44, 64, 88]
const DEFAULT_TRACK_SPACINGS = [8, 12, 16, 24, 32]
const DEFAULT_CANDIDATE_SPECS = [
  'baseline=overlapWeight=1',
  'elk-24=edgeEdge=24',
  'elk-44=edgeEdge=44',
  'elk-64=edgeEdge=64',
  'elk-88=edgeEdge=88',
  'channels-off=edgeEdge=24,channel=off',
  ...[8, 12, 16, 24, 32].map(
    (spacing) => `channels-${spacing}=edgeEdge=24,channel=on,spacing=${spacing}`,
  ),
  'overlap-weight-0=edgeEdge=24,overlapWeight=0',
  'overlap-weight-4=edgeEdge=24,overlapWeight=4',
]
// Keep offline candidates aligned with the authoritative IR schema instead of
// duplicating bounds that normalizeElkLayoutSettings would otherwise clamp.
const ELK_LAYOUT_SPACING_RANGES = Object.fromEntries(
  ['nodeSpacing', 'layerSpacing', 'edgeNodeSpacing', 'edgeEdgeSpacing'].map((key) => {
    const property = elkDocumentSchema.$defs.documentElkLayoutSettings.properties[key]
    return [key, { min: property.minimum, max: property.maximum }]
  }),
)
const EDGE_EDGE_SPACING_RANGE = ELK_LAYOUT_SPACING_RANGES.edgeEdgeSpacing
const RANKING = [
  'visualCrossings + overlapWeight * overlapCrossings',
  'visualCrossings',
  'overlapCrossings',
  'crossings',
  '-compactness',
  'spanArea',
  'id',
]
const SUM_METRICS = [
  'overlaps',
  'hits',
  'endpointHits',
  'labelHits',
  'labelOverlaps',
  'crossings',
  'overlapCrossings',
  'visualCrossings',
  'labelCount',
]

function parseNumberList(value, flag, min, max) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`${flag} requires a comma-separated list of positive integers`)
  }
  const values = value.split(',').map((item) => {
    const text = item.trim()
    if (!/^\d+$/.test(text)) throw new Error(`${flag}: invalid integer "${text}"`)
    const number = Number(text)
    if (!Number.isSafeInteger(number) || number < min || number > max) {
      throw new Error(`${flag}: ${text} is outside ${min}..${max}`)
    }
    return number
  })
  return [...new Set(values)]
}

export function parseArgs(argv) {
  const options = {
    only: null,
    json: null,
    edgeEdgeBetweenLayers: [...DEFAULT_EDGE_EDGE],
    trackSpacings: [...DEFAULT_TRACK_SPACINGS],
    candidates: null,
    markdown: null,
    corpusDir: CORPUS_DIR,
    auditReport: path.join(ROOT_DIR, 'docs', 'layout-corpus-report.json'),
    legacyGridRequested: false,
    help: false,
  }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    const value = () => {
      const next = argv[index + 1]
      if (next === undefined || next.startsWith('--')) throw new Error(`${arg} requires a value`)
      index += 1
      return next
    }
    if (arg === '--only') options.only = value().trim()
    else if (arg === '--json') {
      const jsonPath = value()
      if (!jsonPath.trim()) throw new Error('--json requires a non-empty path')
      options.json = path.resolve(jsonPath)
    } else if (arg === '--edge-edge') {
      options.legacyGridRequested = true
      options.edgeEdgeBetweenLayers = parseNumberList(
        value(),
        arg,
        EDGE_EDGE_SPACING_RANGE.min,
        EDGE_EDGE_SPACING_RANGE.max,
      )
    } else if (arg === '--track-spacing') {
      options.legacyGridRequested = true
      options.trackSpacings = parseNumberList(value(), arg, 1, 64)
    } else if (arg === '--candidates') {
      options.candidates ??= []
      options.candidates.push(value())
    } else if (arg === '--markdown') {
      const markdownPath = value()
      if (!markdownPath.trim()) throw new Error('--markdown requires a non-empty path')
      options.markdown = path.resolve(markdownPath)
    } else if (arg === '--corpus-dir') options.corpusDir = path.resolve(value())
    else if (arg === '--audit-report') options.auditReport = path.resolve(value())
    else if (arg === '--help' || arg === '-h') options.help = true
    else throw new Error(`unknown argument "${arg}"; use --help`)
  }
  if (options.only !== null && (options.only.trim() === '' || options.only.includes('/'))) {
    throw new Error('--only requires one corpus id, for example traffic-light')
  }
  return options
}

function candidateInteger(text, key, min, max) {
  if (!/^\d+$/.test(text)) throw new Error(`${key}: invalid integer "${text}"`)
  const value = Number(text)
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(`${key}: ${text} is outside ${min}..${max}`)
  }
  return value
}

/** Parse name=overlapWeight=1,edgeEdge=44,channel=on,spacing=16,preset=clear. */
export function parseCandidateSpec(spec) {
  if (typeof spec !== 'string') throw new Error('candidate must be a string')
  const separator = spec.indexOf('=')
  if (separator < 1) throw new Error(`candidate "${spec}" must use name=options`)
  const id = spec.slice(0, separator).trim()
  if (!/^[a-z][a-z0-9-]*$/.test(id)) throw new Error(`invalid candidate name "${id}"`)
  const candidate = {
    id,
    kind: 'elk',
    overlapWeight: 1,
    channel: false,
    layoutOptions: {},
    settings: {},
  }
  const seen = new Set()
  const body = spec.slice(separator + 1).trim()
  if (!body) throw new Error(`candidate "${id}" requires at least one option`)
  for (const item of body.split(',')) {
    const equals = item.indexOf('=')
    if (equals < 1) throw new Error(`candidate "${id}": invalid option "${item}"`)
    const key = item.slice(0, equals).trim()
    const text = item.slice(equals + 1).trim()
    if (seen.has(key)) throw new Error(`candidate "${id}": duplicate option "${key}"`)
    seen.add(key)
    if (key === 'edgeEdge')
      candidate.layoutOptions['elk.layered.spacing.edgeEdgeBetweenLayers'] = String(
        candidateInteger(text, key, EDGE_EDGE_SPACING_RANGE.min, EDGE_EDGE_SPACING_RANGE.max),
      )
    else if (key === 'preset') {
      if (!['balanced', 'compact', 'clear', 'power-vertical', 'custom'].includes(text)) {
        throw new Error(`candidate "${id}": invalid preset "${text}"`)
      }
      candidate.settings.preset = text
    } else if (key === 'direction') {
      if (!['auto', 'horizontal', 'vertical'].includes(text)) {
        throw new Error(`candidate "${id}": direction must be auto, horizontal or vertical`)
      }
      candidate.settings.direction = text
    } else if (Object.hasOwn(ELK_LAYOUT_SPACING_RANGES, key)) {
      const { min, max } = ELK_LAYOUT_SPACING_RANGES[key]
      candidate.settings[key] = candidateInteger(text, key, min, max)
    } else if (key === 'aspectRatio') {
      const value = Number(text)
      if (!Number.isFinite(value) || value < 0.4 || value > 4) {
        throw new Error(`candidate "${id}": aspectRatio is outside 0.4..4`)
      }
      candidate.settings.aspectRatio = value
    } else if (key === 'thoroughness') {
      candidate.settings.thoroughness = candidateInteger(text, key, 1, 50)
    } else if (key === 'searchPasses') {
      candidate.settings.searchPasses = candidateInteger(text, key, 1, 3)
    } else if (key === 'autoPick' || key === 'tidyWires') {
      if (!['on', 'off'].includes(text))
        throw new Error(`candidate "${id}": ${key} must be on or off`)
      candidate.settings[key] = text === 'on'
    } else if (key === 'overlapWeight')
      candidate.overlapWeight = candidateInteger(text, key, 0, 100)
    else if (key === 'channel') {
      if (!['on', 'off'].includes(text))
        throw new Error(`candidate "${id}": channel must be on or off`)
      candidate.channel = text === 'on'
    } else if (key === 'spacing') candidate.spacing = candidateInteger(text, key, 1, 64)
    else throw new Error(`candidate "${id}": unknown option "${key}"`)
  }
  if (candidate.spacing !== undefined && !candidate.channel) {
    throw new Error(`candidate "${id}": spacing requires channel=on`)
  }
  if (candidate.channel) candidate.kind = 'elk-track'
  if (Object.keys(candidate.settings).length === 0) delete candidate.settings
  return candidate
}

export function buildCandidatePlan({
  edgeEdgeBetweenLayers = DEFAULT_EDGE_EDGE,
  trackSpacings = DEFAULT_TRACK_SPACINGS,
  candidates = null,
} = {}) {
  if (candidates !== null) {
    if (!Array.isArray(candidates) || candidates.length === 0)
      throw new Error('candidates must be a non-empty array')
    const list = candidates.map(parseCandidateSpec)
    if (new Set(list.map((candidate) => candidate.id)).size !== list.length)
      throw new Error('candidate names must be unique')
    return { candidates: list }
  }
  for (const [name, values, min, max] of [
    [
      'edgeEdgeBetweenLayers',
      edgeEdgeBetweenLayers,
      EDGE_EDGE_SPACING_RANGE.min,
      EDGE_EDGE_SPACING_RANGE.max,
    ],
    ['trackSpacings', trackSpacings, 1, 64],
  ]) {
    if (!Array.isArray(values) || values.length === 0)
      throw new Error(`${name} must be a non-empty array`)
    if (values.some((value) => !Number.isSafeInteger(value) || value < min || value > max)) {
      throw new Error(`${name} values must be integers in ${min}..${max}`)
    }
  }
  const uniqueEdgeEdge = [...new Set(edgeEdgeBetweenLayers)]
  const uniqueTrackSpacings = [...new Set(trackSpacings)]
  const elk = [
    { id: 'elk-default', kind: 'elk', layoutOptions: {} },
    ...uniqueEdgeEdge.map((spacing) => ({
      id: `elk-edge-edge-${spacing}`,
      kind: 'elk',
      layoutOptions: { 'elk.layered.spacing.edgeEdgeBetweenLayers': String(spacing) },
    })),
  ]
  const tracks = uniqueTrackSpacings.map((spacing) => ({
    id: `track-spacing-${spacing}`,
    kind: 'track',
    spacing,
  }))
  return { elk, tracks, legacyGrid: true }
}

export function compareCandidates(a, b) {
  const scoreA = a.visualCrossings + (a.overlapWeight ?? 1) * a.overlapCrossings
  const scoreB = b.visualCrossings + (b.overlapWeight ?? 1) * b.overlapCrossings
  if (scoreA !== scoreB) return scoreA - scoreB
  for (const metric of ['visualCrossings', 'overlapCrossings', 'crossings']) {
    if (a[metric] !== b[metric]) return a[metric] - b[metric]
  }
  if (
    Number.isFinite(a.compactness) &&
    Number.isFinite(b.compactness) &&
    a.compactness !== b.compactness
  ) {
    return b.compactness - a.compactness
  }
  const areaA = a.spanX * a.spanY
  const areaB = b.spanX * b.spanY
  if (Number.isFinite(areaA) && Number.isFinite(areaB) && areaA !== areaB) return areaA - areaB
  return a.id.localeCompare(b.id, 'en', { numeric: true })
}

export function selectBest(candidates) {
  if (!Array.isArray(candidates) || candidates.length === 0)
    throw new Error('cannot select from zero candidates')
  return candidates.slice().sort(compareCandidates)[0]
}

function rotatePoint(entity, x, y) {
  const angle = ((entity.rotation ?? 0) * Math.PI) / 180
  if (angle === 0) return { x, y }
  const cx = entity.x + entity.width / 2
  const cy = entity.y + entity.height / 2
  const dx = x - cx
  const dy = y - cy
  return {
    x: cx + dx * Math.cos(angle) - dy * Math.sin(angle),
    y: cy + dx * Math.sin(angle) + dy * Math.cos(angle),
  }
}

export function portAnchor(entity, port) {
  if (!['top', 'right', 'bottom', 'left'].includes(port.side)) {
    throw new Error(`invalid side on port ${entity.id}::${port.id}`)
  }
  if (!Number.isFinite(port.offset) || port.offset < 0 || port.offset > 1) {
    throw new Error(`invalid offset on port ${entity.id}::${port.id}`)
  }
  let x = entity.x
  let y = entity.y
  if (port.side === 'right') x += entity.width
  if (port.side === 'bottom') y += entity.height
  if (port.side === 'left' || port.side === 'right') y += entity.height * port.offset
  else x += entity.width * port.offset
  return rotatePoint(entity, x, y)
}

function busPorts(bus) {
  if (Array.isArray(bus.ports) && bus.ports.length > 0) return bus.ports
  const conductors = bus.conductors.map((label) => label.trim()).filter(Boolean)
  const reserved = new Set(conductors)
  const used = new Set()
  return conductors.map((label, index) => {
    let id = label
    let suffix = 2
    while (used.has(id)) {
      id = `${label}${suffix++}`
      while (reserved.has(id)) id = `${label}${suffix++}`
    }
    used.add(id)
    return {
      id,
      label,
      side: 'bottom',
      offset:
        conductors.length === 1
          ? 0.5
          : Number((0.12 + (index / (conductors.length - 1)) * 0.76).toFixed(3)),
    }
  })
}

function nodeBox(entity) {
  const corners = [
    [entity.x, entity.y],
    [entity.x + entity.width, entity.y],
    [entity.x, entity.y + entity.height],
    [entity.x + entity.width, entity.y + entity.height],
  ].map(([x, y]) => rotatePoint(entity, x, y))
  const minX = Math.min(...corners.map((point) => point.x))
  const minY = Math.min(...corners.map((point) => point.y))
  const maxX = Math.max(...corners.map((point) => point.x))
  const maxY = Math.max(...corners.map((point) => point.y))
  return { id: entity.id, x: minX, y: minY, w: maxX - minX, h: maxY - minY }
}

function validPoint(point) {
  return point && Number.isFinite(point.x) && Number.isFinite(point.y)
}

function samePoint(a, b) {
  return Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9
}

export function samplePolyline(points, step = SAMPLE_STEP) {
  if (!Array.isArray(points) || points.length < 2 || points.some((point) => !validPoint(point))) {
    throw new Error('polyline requires at least two finite points')
  }
  if (!Number.isFinite(step) || step <= 0) throw new Error('sample step must be positive')
  const sampled = []
  for (let index = 1; index < points.length; index += 1) {
    const a = points[index - 1]
    const b = points[index]
    const length = Math.hypot(b.x - a.x, b.y - a.y)
    if (length === 0) continue
    if (sampled.length === 0) sampled.push({ ...a })
    for (let distance = step; distance < length; distance += step) {
      const t = distance / length
      sampled.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })
    }
    sampled.push({ ...b })
  }
  return sampled
}

/** Build scorer input from IR only. Labels deliberately stay empty (no DOM). */
export function buildGeometry(doc) {
  if (
    !doc ||
    !Array.isArray(doc.devices) ||
    !Array.isArray(doc.wires) ||
    doc.devices.length === 0
  ) {
    throw new Error('document requires a non-empty devices array and a wires array')
  }
  const entities = [
    ...doc.devices.map((device) => ({ entity: device, ports: device.ports ?? [] })),
    ...(doc.powerBuses ?? []).map((bus) => ({ entity: bus, ports: busPorts(bus) })),
  ]
  const nodes = entities.map(({ entity }) => nodeBox(entity))
  const anchors = new Map()
  for (const { entity, ports } of entities) {
    for (const port of ports) {
      const key = `${entity.id}::${port.id}`
      if (anchors.has(key)) throw new Error(`duplicate port ${key}`)
      anchors.set(key, portAnchor(entity, port))
    }
  }
  const edges = []
  const nets = {}
  for (const wire of doc.wires) {
    const source = anchors.get(`${wire.source.deviceId}::${wire.source.portId}`)
    const target = anchors.get(`${wire.target.deviceId}::${wire.target.portId}`)
    if (!source || !target) {
      throw new Error(`wire ${wire.id} references a missing device or port`)
    }
    const vertices = (wire.vertices ?? []).map((point) => {
      if (!validPoint(point)) throw new Error(`wire ${wire.id} has a non-finite vertex`)
      return { x: point.x, y: point.y }
    })
    // Endpoints belong to ports, never to Wire.vertices. Tolerate old files that
    // duplicated them at either end without changing the source document.
    while (vertices.length > 0 && samePoint(vertices[0], source)) vertices.shift()
    while (vertices.length > 0 && samePoint(vertices[vertices.length - 1], target)) vertices.pop()
    edges.push({
      id: wire.id,
      pts: samplePolyline([source, ...vertices, target], SAMPLE_STEP),
      endpoints: [wire.source.deviceId, wire.target.deviceId],
    })
    // Match the browser audit: only declared net ids suppress same-net visual
    // crossings. Physical netlist inference is intentionally outside this scorer.
    nets[wire.id] = wire.netId ?? null
  }
  return { nodes, edges, nets }
}

function collectLabels(doc, modules) {
  if (!modules?.getVisibleDeviceLabelKinds || !modules?.getDeviceLabelRect) return []
  return doc.devices.flatMap((device) =>
    modules.getVisibleDeviceLabelKinds(device).map((kind) => {
      const rect = modules.getDeviceLabelRect(device, kind)
      return {
        id: `${device.id}__label_${kind}`,
        x: rect.x,
        y: rect.y,
        w: rect.width,
        h: rect.height,
      }
    }),
  )
}

function measure(doc, modules) {
  return calculateLayoutMetrics({ ...buildGeometry(doc), labels: collectLabels(doc, modules) })
}

function finalizeLabels(doc, modules) {
  if (!modules?.resolveLabelAvoidance || !modules?.applyLabelAvoidanceToDoc)
    return { doc, stats: null }
  const routes = buildGeometry(doc).edges.map((edge) => ({ id: edge.id, points: edge.pts }))
  const avoided = modules.resolveLabelAvoidance(doc, routes)
  return {
    doc: modules.applyLabelAvoidanceToDoc(doc, avoided.devices),
    stats: {
      moved: avoided.moved,
      remainingHits: avoided.remainingHits,
      manualSkipped: avoided.manualSkipped,
    },
  }
}

function candidateRecord(candidate, doc, metrics, trackStats = null, labelAvoidance = null) {
  return {
    ...candidate,
    devices: doc.devices.length,
    wires: doc.wires.length,
    ...metrics,
    trackStats,
    labelAvoidance,
    manhattanFinalFallbacks: null,
    manhattanFinalFallbacksReason:
      'Not measured: offline ELK IR polylines do not execute the X6 manhattan fallback.',
  }
}

async function evaluateNamedCandidate(doc, candidate, modules) {
  let laidOut = await modules.runElkAutoLayout(structuredClone(doc), {
    layoutOptions: candidate.layoutOptions,
    settings: candidate.settings,
  })
  let trackStats = null
  if (candidate.channel) {
    const assigned = modules.assignWireTracks(laidOut, {
      spacing: candidate.spacing,
      protectManualRoutes: false,
    })
    laidOut = { ...laidOut, wires: assigned.wires }
    trackStats = assigned.stats
  }
  const finalized = finalizeLabels(laidOut, modules)
  return candidateRecord(
    candidate,
    finalized.doc,
    measure(finalized.doc, modules),
    trackStats,
    finalized.stats,
  )
}

export async function evaluateCorpus(doc, plan, modules) {
  if (!plan.legacyGrid) {
    const candidates = []
    for (const candidate of plan.candidates)
      candidates.push(await evaluateNamedCandidate(doc, candidate, modules))
    return {
      id: doc.id,
      devices: doc.devices.length,
      wires: doc.wires.length,
      bestCandidateId: selectBest(candidates).id,
      candidates,
    }
  }
  const elkResults = []
  const elkDocs = []
  for (const candidate of plan.elk) {
    const laidOut = await modules.runElkAutoLayout(structuredClone(doc), {
      layoutOptions: candidate.layoutOptions,
    })
    elkResults.push(candidateRecord(candidate, laidOut, measure(laidOut)))
    elkDocs.push(laidOut)
  }
  const bestElk = selectBest(elkResults)
  const bestElkDoc = elkDocs[elkResults.indexOf(bestElk)]
  const trackResults = []
  for (const candidate of plan.tracks) {
    const assigned = modules.assignWireTracks(bestElkDoc, {
      spacing: candidate.spacing,
      protectManualRoutes: false,
    })
    const trackedDoc = { ...bestElkDoc, wires: assigned.wires }
    trackResults.push(candidateRecord(candidate, trackedDoc, measure(trackedDoc), assigned.stats))
  }
  const candidates = [...elkResults, ...trackResults]
  return {
    id: doc.id,
    devices: doc.devices.length,
    wires: doc.wires.length,
    bestCandidateId: selectBest(candidates).id,
    candidates,
  }
}

function emptyTotals() {
  return {
    corpora: 0,
    ...Object.fromEntries(SUM_METRICS.map((metric) => [metric, 0])),
    movedSegments: 0,
    separatedOverlaps: 0,
    remainingOverlaps: 0,
    affectedWires: 0,
    manhattanFinalFallbacks: null,
  }
}

function totalsFor(records) {
  const totals = emptyTotals()
  const affected = new Set()
  for (const record of records) {
    totals.corpora += 1
    for (const metric of SUM_METRICS) totals[metric] += record[metric]
    if (record.trackStats) {
      totals.movedSegments += record.trackStats.movedSegments
      totals.separatedOverlaps += record.trackStats.separatedOverlaps
      totals.remainingOverlaps += record.trackStats.remainingOverlaps
      for (const id of record.trackStats.affectedWireIds)
        affected.add(`${record.corpusId ?? ''}:${id}`)
    }
  }
  totals.affectedWires = affected.size
  return totals
}

export function buildReport(results, plan, auditBaseline = null) {
  if (!Array.isArray(results) || results.length === 0)
    throw new Error('report requires at least one corpus result')
  const byId = new Map()
  const bestRecords = []
  for (const result of results) {
    const best = result.candidates.find((candidate) => candidate.id === result.bestCandidateId)
    if (!best) throw new Error(`corpus ${result.id} has no best candidate`)
    bestRecords.push({ ...best, corpusId: result.id })
    for (const candidate of result.candidates) {
      const entry = byId.get(candidate.id) ?? { candidate, records: [] }
      entry.records.push({ ...candidate, corpusId: result.id })
      byId.set(candidate.id, entry)
    }
  }
  const totalsByCandidate = [...byId.values()]
    .map(({ candidate, records }) => {
      // Span and compactness are per-document values, not additive totals.
      const metadata = {
        id: candidate.id,
        kind: candidate.kind,
        overlapWeight: candidate.overlapWeight ?? 1,
      }
      if (candidate.layoutOptions) metadata.layoutOptions = candidate.layoutOptions
      if (candidate.settings && Object.keys(candidate.settings).length > 0)
        metadata.settings = candidate.settings
      if (candidate.spacing !== undefined) metadata.spacing = candidate.spacing
      if (candidate.channel !== undefined) metadata.channel = candidate.channel
      return { ...metadata, ...totalsFor(records) }
    })
    .sort(compareCandidates)
  return {
    reportVersion: 1,
    config: {
      corpusCount: results.length,
      sampleStep: SAMPLE_STEP,
      labels: 'Visible device tag/name rectangles after offline label avoidance.',
      manhattanFinalFallbacks: null,
      ranking: RANKING,
      candidates: plan,
      auditBaseline,
      note: 'Named candidates are independent fixed configurations. Each uses runElkAutoLayout, then optional channel assignment, then the shared label geometry/avoidance. Legacy grid mode is retained for compatibility.',
    },
    results,
    totalsByCandidate,
    bestCandidateId: selectBest(totalsByCandidate).id,
    bestTotals: totalsFor(bestRecords),
  }
}

export function renderMarkdown(report) {
  const lines = [
    '# 离线布局候选评估',
    '',
    `语料：${report.config.corpusCount}；采样：${report.config.sampleStep} 文档 px；候选：${report.totalsByCandidate.length}。`,
    '',
    '> 本报告来自 ELK IR 折线与共享几何评分器，不是 X6 DOM 终验。`manhattanFinalFallbacks=null` 表示离线入口不执行 manhattan 回退，不能解释为 0。',
    '',
    '## 候选汇总',
    '',
    '| 候选 | score | crossings | overlapCrossings | visualCrossings | labelHits | labelOverlaps | overlaps | hits | endpointHits | manhattanFinalFallbacks |',
    '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |',
  ]
  for (const candidate of report.totalsByCandidate) {
    const score = candidate.visualCrossings + candidate.overlapWeight * candidate.overlapCrossings
    lines.push(
      `| ${candidate.id} | ${score} | ${candidate.crossings} | ${candidate.overlapCrossings} | ${candidate.visualCrossings} | ${candidate.labelHits} | ${candidate.labelOverlaps} | ${candidate.overlaps} | ${candidate.hits} | ${candidate.endpointHits} | null |`,
    )
  }
  lines.push(
    '',
    `固定候选最佳：**${report.bestCandidateId}**。`,
    '',
    '## 逐图最佳',
    '',
    '| 语料 | 最佳候选 | crossings | overlapCrossings | visualCrossings | labelHits |',
    '| --- | --- | ---: | ---: | ---: | ---: |',
  )
  for (const result of report.results) {
    const best = result.candidates.find((candidate) => candidate.id === result.bestCandidateId)
    lines.push(
      `| ${result.id} | ${best.id} | ${best.crossings} | ${best.overlapCrossings} | ${best.visualCrossings} | ${best.labelHits} |`,
    )
  }
  lines.push(
    '',
    '## 评分器契约',
    '',
    '- 同一输入、候选、语料与 Node/elkjs 版本下，JSON 与 Markdown 必须逐字节稳定。',
    '- 交叉与 overlap 使用共享 `calculateLayoutMetrics()`；ELK 使用 `runElkAutoLayout()`；分轨使用 `assignWireTracks()`。',
    '- 外部演化器只提交候选参数并读取 JSON；不得修改语料、写入 IR 或依赖服务器/模型。',
    '- 标签使用编辑器同一几何函数并在离线执行同一避让；仍不能替代浏览器 DOM 审计。',
    '',
  )
  return `${lines.join('\n')}\n`
}

async function loadModules() {
  const { createServer } = await import('vite')
  const server = await createServer({
    root: EDITOR_DIR,
    configFile: false,
    appType: 'custom',
    logLevel: 'error',
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
  })
  try {
    const elk = await server.ssrLoadModule('/src/elkLayout.ts')
    const track = await server.ssrLoadModule('/src/wireTrackAssignment.ts')
    const labels = await server.ssrLoadModule('/src/deviceLabelGeometry.ts')
    const visibility = await server.ssrLoadModule('/src/deviceLabelVisibility.ts')
    const avoidance = await server.ssrLoadModule('/src/labelAvoidance.ts')
    return {
      runElkAutoLayout: elk.runElkAutoLayout,
      assignWireTracks: track.assignWireTracks,
      getDeviceLabelRect: labels.getDeviceLabelRect,
      getVisibleDeviceLabelKinds: visibility.getVisibleDeviceLabelKinds,
      resolveLabelAvoidance: avoidance.resolveLabelAvoidance,
      applyLabelAvoidanceToDoc: avoidance.applyLabelAvoidanceToDoc,
      server,
    }
  } catch (error) {
    await server.close()
    throw error
  }
}

function printResult(result) {
  console.log(`\n${result.id} (${result.devices} devices, ${result.wires} wires)`)
  console.log(
    'candidate                 cross overlap visual labelHits endpointHits overlaps span       compact track(moved/separated/remaining)',
  )
  for (const candidate of result.candidates) {
    const track = candidate.trackStats
      ? `${candidate.trackStats.movedSegments}/${candidate.trackStats.separatedOverlaps}/${candidate.trackStats.remainingOverlaps}`
      : '-'
    console.log(
      `${candidate.id.padEnd(25)} ${String(candidate.crossings).padStart(5)} ${String(candidate.overlapCrossings).padStart(7)} ${String(candidate.visualCrossings).padStart(6)} ${String(candidate.labelHits).padStart(9)} ${String(candidate.endpointHits).padStart(12)} ${String(candidate.overlaps).padStart(8)} ${`${candidate.spanX}x${candidate.spanY}`.padEnd(10)} ${String(candidate.compactness).padStart(7)} ${track}`,
    )
  }
  console.log(`best: ${result.bestCandidateId}`)
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  if (options.help) {
    console.log('Usage: node packages/editor/scripts/eval-layout-candidates.mjs [options]')
    console.log('  --only ID                 exact corpus id (default: all 17)')
    console.log('  --json PATH               write the full JSON report')
    console.log(
      `  --edge-edge LIST          ELK edgeEdgeBetweenLayers candidates (${EDGE_EDGE_SPACING_RANGE.min}..${EDGE_EDGE_SPACING_RANGE.max})`,
    )
    console.log('  --track-spacing 8,12,16    track spacing candidates on the best ELK result')
    console.log(
      '  --candidates NAME=OPTIONS  independent candidate; repeatable (see docs/WIRE_OPTIMIZATION.md)',
    )
    console.log('  --markdown PATH            write the Markdown report')
    return
  }
  const plan = options.candidates
    ? buildCandidatePlan({ candidates: options.candidates })
    : options.legacyGridRequested
      ? buildCandidatePlan(options)
      : buildCandidatePlan({ candidates: DEFAULT_CANDIDATE_SPECS })
  let files
  try {
    files = (await readdir(options.corpusDir))
      .filter((name) => name.endsWith('.elecanvs.json'))
      .sort()
  } catch (error) {
    throw new Error(`cannot read corpus directory ${options.corpusDir}: ${error.message}`, {
      cause: error,
    })
  }
  if (options.only) files = files.filter((name) => name === `${options.only}.elecanvs.json`)
  if (files.length === 0)
    throw new Error(`corpus id "${options.only}" not found in ${options.corpusDir}`)
  for (const output of [options.json, options.markdown].filter(Boolean)) {
    const relative = path.relative(options.corpusDir, output)
    if (
      relative === '' ||
      (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative))
    ) {
      throw new Error(`report output must not overwrite corpus files: ${output}`)
    }
    if (output === options.auditReport)
      throw new Error(`report output must not overwrite the audit baseline: ${output}`)
  }
  let auditBaseline = null
  try {
    const audit = JSON.parse(await readFile(options.auditReport, 'utf8'))
    if (!audit.totals || !Array.isArray(audit.results)) throw new Error('missing results/totals')
    auditBaseline = {
      source: path.relative(ROOT_DIR, options.auditReport),
      generatedAt: audit.generatedAt,
      totals: audit.totals,
      comparability:
        'Reference only: browser SVG screen coordinates and DOM labels differ from offline ELK document coordinates.',
    }
  } catch (error) {
    throw new Error(`cannot read audit baseline ${options.auditReport}: ${error.message}`, {
      cause: error,
    })
  }
  const modules = await loadModules()
  const results = []
  try {
    for (const file of files) {
      let doc
      try {
        doc = JSON.parse(await readFile(path.join(options.corpusDir, file), 'utf8'))
        if (doc.id !== path.basename(file, '.elecanvs.json'))
          throw new Error('document id does not match filename')
        const result = await evaluateCorpus(doc, plan, modules)
        results.push(result)
        printResult(result)
      } catch (error) {
        throw new Error(`${file}: ${error instanceof Error ? error.message : String(error)}`, {
          cause: error,
        })
      }
    }
  } finally {
    await modules.server.close()
  }
  const report = buildReport(results, plan, auditBaseline)
  if (options.json) {
    await writeFile(options.json, `${JSON.stringify(report, null, 2)}\n`, 'utf8')
    console.log(`\nwrote ${options.json}`)
  }
  if (options.markdown) {
    await writeFile(options.markdown, renderMarkdown(report), 'utf8')
    console.log(`wrote ${options.markdown}`)
  }
  console.log('\nTotals by candidate:')
  for (const total of report.totalsByCandidate) {
    console.log(
      `${total.id.padEnd(25)} cross ${String(total.crossings).padStart(3)}  overlap ${String(total.overlapCrossings).padStart(3)}  visual ${String(total.visualCrossings).padStart(2)}  hits ${total.hits}  overlaps ${total.overlaps}  affectedWires ${total.affectedWires}`,
    )
  }
  console.log(`\nBest aggregate candidate: ${report.bestCandidateId}`)
  console.log(`Per-corpus best totals: ${JSON.stringify(report.bestTotals)}`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(`eval:layout: ${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 1
  })
}
