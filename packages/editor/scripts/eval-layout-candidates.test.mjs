import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import {
  buildCandidatePlan,
  buildGeometry,
  buildReport,
  compareCandidates,
  evaluateCorpus,
  parseArgs,
  parseCandidateSpec,
  portAnchor,
  samplePolyline,
  selectBest,
  renderMarkdown,
} from './eval-layout-candidates.mjs'

const metrics = (overrides = {}) => ({
  overlaps: 0,
  hits: 0,
  endpointHits: 0,
  labelHits: 0,
  labelOverlaps: 0,
  crossings: 0,
  overlapCrossings: 0,
  visualCrossings: 0,
  spanX: 100,
  spanY: 100,
  compactness: 20,
  ...overrides,
})

test('argument parser supplies defaults and accepts limited sweeps', () => {
  const defaults = parseArgs([])
  assert.deepEqual(defaults.edgeEdgeBetweenLayers, [24, 44, 64, 88])
  assert.deepEqual(defaults.trackSpacings, [8, 12, 16, 24, 32])
  assert.equal(defaults.only, null)
  const limited = parseArgs([
    '--only',
    'traffic-light',
    '--json',
    '/tmp/layout-eval.json',
    '--edge-edge',
    '24,88,24',
    '--track-spacing',
    '8,16',
  ])
  assert.equal(limited.only, 'traffic-light')
  assert.deepEqual(limited.edgeEdgeBetweenLayers, [24, 88])
  assert.deepEqual(limited.trackSpacings, [8, 16])
  assert.match(limited.json, /layout-eval\.json$/)
})

test('named candidates parse ELK, overlap and channel options strictly', () => {
  const candidate = parseCandidateSpec('combo=edgeEdge=44,overlapWeight=3,channel=on,spacing=16')
  assert.deepEqual(candidate, {
    id: 'combo',
    kind: 'elk-track',
    overlapWeight: 3,
    channel: true,
    spacing: 16,
    layoutOptions: { 'elk.layered.spacing.edgeEdgeBetweenLayers': '44' },
  })
  const plan = buildCandidatePlan({
    candidates: ['a=edgeEdge=24', 'b=overlapWeight=0,channel=off'],
  })
  assert.equal(plan.candidates.length, 2)
  assert.equal(plan.candidates[1].overlapWeight, 0)
  for (const spec of [
    'x',
    'x=',
    'X=edgeEdge=1',
    'x=unknown=1',
    'x=toString=1',
    'x=edgeEdge=0',
    'x=edgeEdge=1,edgeEdge=2',
    'x=spacing=16',
    'x=channel=on,spacing=65',
    'x=channel=yes',
  ]) {
    assert.throws(() => parseCandidateSpec(spec), undefined, spec)
  }
  assert.throws(
    () => buildCandidatePlan({ candidates: ['a=edgeEdge=8', 'a=edgeEdge=16'] }),
    /unique/,
  )
  assert.throws(() => parseArgs(['--candidates', '--json', 'x']), /requires a value/)
})

test('named candidates accept persisted ELK settings and reject invalid ranges', () => {
  const candidate = parseCandidateSpec(
    'clear=preset=clear,direction=auto,nodeSpacing=96,layerSpacing=128,edgeNodeSpacing=72,edgeEdgeSpacing=32,aspectRatio=1.8,thoroughness=28,searchPasses=3,autoPick=on,tidyWires=off',
  )
  assert.deepEqual(candidate.settings, {
    preset: 'clear',
    direction: 'auto',
    nodeSpacing: 96,
    layerSpacing: 128,
    edgeNodeSpacing: 72,
    edgeEdgeSpacing: 32,
    aspectRatio: 1.8,
    thoroughness: 28,
    searchPasses: 3,
    autoPick: true,
    tidyWires: false,
  })
  for (const spec of [
    'x=preset=wide',
    'x=direction=diagonal',
    'x=nodeSpacing=0',
    'x=aspectRatio=4.1',
    'x=thoroughness=51',
    'x=searchPasses=4',
    'x=autoPick=yes',
  ]) {
    assert.throws(() => parseCandidateSpec(spec), undefined, spec)
  }
})

test('persisted ELK spacing candidates accept schema boundaries and reject out-of-range values', () => {
  const boundaries = {
    nodeSpacing: [24, 160],
    layerSpacing: [40, 240],
    edgeNodeSpacing: [16, 160],
    edgeEdgeSpacing: [8, 128],
  }
  for (const [index, [key, [min, max]]] of Object.entries(boundaries).entries()) {
    assert.equal(parseCandidateSpec(`min-${index}=${key}=${min}`).settings[key], min)
    assert.equal(parseCandidateSpec(`max-${index}=${key}=${max}`).settings[key], max)
    assert.throws(
      () => parseCandidateSpec(`low-${index}=${key}=${min - 1}`),
      new RegExp(`${key}: .*outside ${min}\\.\\.${max}`),
    )
    assert.throws(
      () => parseCandidateSpec(`high-${index}=${key}=${max + 1}`),
      new RegExp(`${key}: .*outside ${min}\\.\\.${max}`),
    )
  }
})

test('legacy edgeEdge candidates use the IR edgeEdgeSpacing boundaries', () => {
  assert.equal(
    parseCandidateSpec('min=edgeEdge=8').layoutOptions['elk.layered.spacing.edgeEdgeBetweenLayers'],
    '8',
  )
  assert.equal(
    parseCandidateSpec('max=edgeEdge=128').layoutOptions[
      'elk.layered.spacing.edgeEdgeBetweenLayers'
    ],
    '128',
  )
  assert.throws(() => parseCandidateSpec('low=edgeEdge=7'), /edgeEdge: 7 is outside 8\.\.128/)
  assert.throws(() => parseCandidateSpec('high=edgeEdge=129'), /edgeEdge: 129 is outside 8\.\.128/)
  assert.deepEqual(parseArgs(['--edge-edge', '8,128,8']).edgeEdgeBetweenLayers, [8, 128])
  assert.throws(() => parseArgs(['--edge-edge', '7']), /--edge-edge: 7 is outside 8\.\.128/)
  assert.throws(() => parseArgs(['--edge-edge', '129']), /--edge-edge: 129 is outside 8\.\.128/)
  const plan = buildCandidatePlan({ edgeEdgeBetweenLayers: [8, 128], trackSpacings: [8] })
  assert.deepEqual(
    plan.elk.map((candidate) => candidate.id),
    ['elk-default', 'elk-edge-edge-8', 'elk-edge-edge-128'],
  )
  assert.throws(
    () => buildCandidatePlan({ edgeEdgeBetweenLayers: [7] }),
    /edgeEdgeBetweenLayers values must be integers in 8\.\.128/,
  )
  assert.throws(
    () => buildCandidatePlan({ edgeEdgeBetweenLayers: [129] }),
    /edgeEdgeBetweenLayers values must be integers in 8\.\.128/,
  )
})

test('argument parser rejects missing, empty, unknown and illegal values', () => {
  assert.throws(() => parseArgs(['--only']), /requires a value/)
  assert.throws(() => parseArgs(['--json']), /requires a value/)
  assert.throws(() => parseArgs(['--json', '   ']), /non-empty path/)
  assert.throws(() => parseArgs(['--edge-edge', '']), /positive integers/)
  assert.throws(() => parseArgs(['--edge-edge', '24,x']), /invalid integer/)
  assert.throws(() => parseArgs(['--edge-edge', '7']), /outside 8\.\.128/)
  assert.throws(() => parseArgs(['--edge-edge', '129']), /outside 8\.\.128/)
  assert.throws(() => parseArgs(['--track-spacing', '0']), /outside/)
  assert.throws(() => parseArgs(['--track-spacing', '65']), /outside/)
  assert.throws(() => parseArgs(['--only', 'a/b']), /one corpus id/)
  assert.throws(() => parseArgs(['--bogus']), /unknown argument/)
  assert.throws(() => buildCandidatePlan({ trackSpacings: [] }), /non-empty/)
  assert.throws(() => buildCandidatePlan({ edgeEdgeBetweenLayers: [1.5] }), /integers/)
  assert.throws(() => buildCandidatePlan({ edgeEdgeBetweenLayers: [7] }), /8\.\.128/)
  assert.throws(() => buildCandidatePlan({ edgeEdgeBetweenLayers: [129] }), /8\.\.128/)
})

test('candidate plan contains ELK default, spacing overrides and track candidates', () => {
  const plan = buildCandidatePlan({ edgeEdgeBetweenLayers: [24, 44], trackSpacings: [8, 16] })
  assert.deepEqual(
    plan.elk.map((candidate) => candidate.id),
    ['elk-default', 'elk-edge-edge-24', 'elk-edge-edge-44'],
  )
  assert.deepEqual(plan.elk[1].layoutOptions, { 'elk.layered.spacing.edgeEdgeBetweenLayers': '24' })
  assert.deepEqual(
    plan.tracks.map((candidate) => candidate.id),
    ['track-spacing-8', 'track-spacing-16'],
  )
})

test('ranking prioritizes visual, overlap and raw crossings before compactness', () => {
  const visual = { id: 'a', ...metrics({ visualCrossings: 1, crossings: 0 }) }
  const raw = { id: 'b', ...metrics({ visualCrossings: 2, crossings: 0 }) }
  assert.ok(compareCandidates(visual, raw) < 0)
  const overlap = { id: 'a', ...metrics({ overlapCrossings: 1, crossings: 0 }) }
  assert.ok(compareCandidates(overlap, raw) < 0)
  const compact = { id: 'a', ...metrics({ crossings: 1, compactness: 30 }) }
  const large = { id: 'b', ...metrics({ crossings: 1, compactness: 10 }) }
  assert.ok(compareCandidates(compact, large) < 0)
  assert.equal(selectBest([raw, visual]).id, 'a')
  assert.throws(() => selectBest([]), /zero candidates/)
})

test('geometry rotates device bounds and port anchors and derives power-bus ports', () => {
  const doc = {
    id: 'geometry',
    devices: [
      {
        id: 'd',
        x: 0,
        y: 0,
        width: 20,
        height: 10,
        rotation: 90,
        ports: [{ id: 'p', side: 'right', offset: 0.5 }],
      },
    ],
    powerBuses: [{ id: 'bus', x: 100, y: 0, width: 10, height: 30, conductors: ['L', 'N'] }],
    wires: [
      {
        id: 'w',
        source: { deviceId: 'd', portId: 'p' },
        target: { deviceId: 'bus', portId: 'L' },
        // Legacy duplicate endpoints must not become interior vertices.
        vertices: [
          { x: 10, y: 15 },
          { x: 50, y: 15 },
          { x: 101.2, y: 30 },
        ],
      },
    ],
  }
  const anchor = portAnchor(doc.devices[0], doc.devices[0].ports[0])
  assert.ok(Math.abs(anchor.x - 10) < 1e-9)
  assert.ok(Math.abs(anchor.y - 15) < 1e-9)
  const geometry = buildGeometry(doc)
  assert.deepEqual(geometry.nodes[0], { id: 'd', x: 5, y: -5, w: 10, h: 20 })
  assert.equal(geometry.edges[0].pts[0].x, 10)
  assert.equal(geometry.edges[0].pts[0].y, 15)
  assert.equal(geometry.edges[0].pts.at(-1).x, 101.2)
  assert.equal(geometry.edges[0].pts.at(-1).y, 30)
  assert.deepEqual(geometry.edges[0].endpoints, ['d', 'bus'])
  assert.deepEqual(geometry.nodes[1], { id: 'bus', x: 100, y: 0, w: 10, h: 30 })
})

test('sampling is deterministic and invalid geometry fails clearly', () => {
  const sampled = samplePolyline(
    [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
    ],
    3,
  )
  assert.deepEqual(sampled, [
    { x: 0, y: 0 },
    { x: 3, y: 0 },
    { x: 6, y: 0 },
    { x: 9, y: 0 },
    { x: 10, y: 0 },
  ])
  assert.throws(() => samplePolyline([], 3), /at least two/)
  assert.throws(
    () =>
      samplePolyline(
        [
          { x: 0, y: 0 },
          { x: NaN, y: 1 },
        ],
        3,
      ),
    /finite/,
  )
  assert.throws(
    () =>
      samplePolyline(
        [
          { x: 0, y: 0 },
          { x: 1, y: 1 },
        ],
        0,
      ),
    /positive/,
  )
  assert.throws(() => buildGeometry({ devices: [], wires: [] }), /non-empty/)
  assert.throws(
    () =>
      buildGeometry({
        devices: [{ id: 'd', x: 0, y: 0, width: 10, height: 10, ports: [] }],
        wires: [
          {
            id: 'w',
            source: { deviceId: 'd', portId: 'missing' },
            target: { deviceId: 'd', portId: 'missing' },
          },
        ],
      }),
    /missing device or port/,
  )
})

test('evaluation applies tracks to the winning ELK document and records stats', async () => {
  const calls = []
  const validDoc = {
    id: 'tiny',
    devices: [{ id: 'd', x: 0, y: 0, width: 10, height: 10, ports: [] }],
    wires: [],
  }
  const plan = buildCandidatePlan({ edgeEdgeBetweenLayers: [24], trackSpacings: [16] })
  const result = await evaluateCorpus(validDoc, plan, {
    async runElkAutoLayout(input, options) {
      calls.push(options.layoutOptions)
      const marker =
        options.layoutOptions['elk.layered.spacing.edgeEdgeBetweenLayers'] === '24'
          ? 'winner'
          : 'default'
      return {
        ...input,
        marker,
        devices: input.devices.map((device) =>
          marker === 'winner' ? { ...device, width: 5 } : device,
        ),
      }
    },
    assignWireTracks(input, options) {
      assert.equal(input.marker, 'winner')
      assert.equal(options.spacing, 16)
      return {
        wires: input.wires,
        stats: {
          movedSegments: 2,
          separatedOverlaps: 1,
          remainingOverlaps: 0,
          affectedWireIds: ['w'],
        },
      }
    },
  })
  assert.equal(calls.length, 2)
  assert.equal(result.bestCandidateId, 'elk-edge-edge-24')
  assert.equal(result.candidates.at(-1).trackStats.movedSegments, 2)
})

test('named evaluation is deterministic and reports unavailable manhattan fallback', async () => {
  const doc = {
    id: 'tiny',
    devices: [{ id: 'd', x: 0, y: 0, width: 10, height: 10, ports: [] }],
    wires: [],
  }
  const plan = buildCandidatePlan({
    candidates: ['baseline=overlapWeight=1', 'track=edgeEdge=24,channel=on,spacing=16'],
  })
  const modules = {
    async runElkAutoLayout(input) {
      return structuredClone(input)
    },
    assignWireTracks(input) {
      return {
        wires: input.wires,
        stats: {
          movedSegments: 0,
          separatedOverlaps: 0,
          remainingOverlaps: 0,
          affectedWireIds: [],
        },
      }
    },
  }
  const first = await evaluateCorpus(doc, plan, modules)
  const second = await evaluateCorpus(doc, plan, modules)
  assert.deepEqual(first, second)
  assert.equal(first.candidates.length, 2)
  assert.equal(first.candidates[0].manhattanFinalFallbacks, null)
  assert.match(first.candidates[0].manhattanFinalFallbacksReason, /do not execute/)
  assert.ok(
    first.candidates.every((candidate) => 'labelHits' in candidate && 'endpointHits' in candidate),
  )
})

test('named evaluation passes semantic ELK settings to the layout engine', async () => {
  const doc = {
    id: 'tiny',
    devices: [{ id: 'd', x: 0, y: 0, width: 10, height: 10, ports: [] }],
    wires: [],
  }
  const plan = buildCandidatePlan({
    candidates: ['clear=preset=clear,direction=auto,nodeSpacing=96,searchPasses=3'],
  })
  const calls = []
  const result = await evaluateCorpus(doc, plan, {
    async runElkAutoLayout(input, options) {
      calls.push(options)
      return structuredClone(input)
    },
  })
  assert.deepEqual(calls[0].settings, {
    preset: 'clear',
    direction: 'auto',
    nodeSpacing: 96,
    searchPasses: 3,
  })
  assert.equal(result.candidates[0].settings.preset, 'clear')
})

test('named evaluation measures visible label boxes instead of leaving labelHits as a placeholder', async () => {
  const doc = {
    id: 'labels',
    devices: [{ id: 'd', x: 0, y: 0, width: 10, height: 10, ports: [] }],
    wires: [
      {
        id: 'w',
        source: { deviceId: 'd', portId: 'p' },
        target: { deviceId: 'd', portId: 'p' },
        vertices: [{ x: 50, y: 50 }],
      },
    ],
  }
  doc.devices[0].ports = [{ id: 'p', side: 'right', offset: 0.5 }]
  const result = await evaluateCorpus(
    doc,
    buildCandidatePlan({ candidates: ['baseline=overlapWeight=1'] }),
    {
      async runElkAutoLayout(input) {
        return structuredClone(input)
      },
      getVisibleDeviceLabelKinds() {
        return ['tag']
      },
      getDeviceLabelRect() {
        return { x: 20, y: 20, width: 20, height: 20 }
      },
      resolveLabelAvoidance(input) {
        return { devices: input.devices, moved: 0, remainingHits: 1, manualSkipped: 0 }
      },
      applyLabelAvoidanceToDoc(input) {
        return input
      },
    },
  )
  assert.ok(result.candidates[0].labelHits > 0)
  assert.equal(result.candidates[0].labelCount, 1)
  assert.equal(result.candidates[0].labelAvoidance.remainingHits, 1)
})

test('JSON report structure aggregates candidates and per-corpus winners', () => {
  const candidates = [
    { id: 'elk-default', kind: 'elk', ...metrics({ crossings: 3, visualCrossings: 2 }) },
    {
      id: 'track-spacing-16',
      kind: 'track',
      ...metrics({ crossings: 1 }),
      trackStats: {
        movedSegments: 2,
        separatedOverlaps: 1,
        remainingOverlaps: 0,
        affectedWireIds: ['w'],
      },
    },
  ]
  const report = buildReport(
    [{ id: 'one', devices: 2, wires: 1, bestCandidateId: 'track-spacing-16', candidates }],
    buildCandidatePlan({ edgeEdgeBetweenLayers: [24], trackSpacings: [16] }),
  )
  assert.equal(report.reportVersion, 1)
  assert.equal(report.config.sampleStep, 3)
  assert.match(report.config.labels, /Visible device tag\/name/)
  assert.equal(report.results.length, 1)
  assert.equal(report.totalsByCandidate.length, 2)
  assert.equal(
    report.totalsByCandidate.some((candidate) => 'spanX' in candidate),
    false,
  )
  assert.equal(report.bestCandidateId, 'track-spacing-16')
  assert.equal(report.bestTotals.crossings, 1)
  assert.equal(report.bestTotals.movedSegments, 2)
  assert.equal(report.bestTotals.affectedWires, 1)
  assert.equal(JSON.parse(JSON.stringify(report)).results[0].candidates.length, 2)
})

test('Markdown includes every required metric and the scorer contract', () => {
  const candidate = {
    id: 'elk-default',
    kind: 'elk',
    ...metrics({ crossings: 3, visualCrossings: 2 }),
    manhattanFinalFallbacks: null,
  }
  const report = buildReport(
    [{ id: 'one', devices: 2, wires: 1, bestCandidateId: candidate.id, candidates: [candidate] }],
    buildCandidatePlan(),
  )
  const markdown = renderMarkdown(report)
  for (const metric of [
    'crossings',
    'overlapCrossings',
    'visualCrossings',
    'labelHits',
    'overlaps',
    'hits',
    'endpointHits',
    'manhattanFinalFallbacks',
  ]) {
    assert.ok(markdown.includes(metric), metric)
  }
  assert.match(markdown, /评分器契约/)
  assert.equal(renderMarkdown(report), markdown)
})

test('CLI fails non-zero for bad candidates and missing corpus without starting evaluation', () => {
  const script = new URL('./eval-layout-candidates.mjs', import.meta.url).pathname
  const help = spawnSync(process.execPath, [script, '--help'], { encoding: 'utf8' })
  assert.equal(help.status, 0)
  assert.match(help.stdout, /--edge-edge.*8\.\.128/)
  const bad = spawnSync(process.execPath, [script, '--candidates', 'x=spacing=16'], {
    encoding: 'utf8',
  })
  assert.equal(bad.status, 1)
  assert.match(bad.stderr, /spacing requires channel=on/)
  for (const [spec, message] of [
    ['x=nodeSpacing=23', /nodeSpacing: 23 is outside 24\.\.160/],
    ['x=layerSpacing=241', /layerSpacing: 241 is outside 40\.\.240/],
    ['x=edgeNodeSpacing=15', /edgeNodeSpacing: 15 is outside 16\.\.160/],
    ['x=edgeEdgeSpacing=129', /edgeEdgeSpacing: 129 is outside 8\.\.128/],
    ['x=edgeEdge=7', /edgeEdge: 7 is outside 8\.\.128/],
    ['x=edgeEdge=129', /edgeEdge: 129 is outside 8\.\.128/],
  ]) {
    const invalid = spawnSync(process.execPath, [script, '--candidates', spec], {
      encoding: 'utf8',
    })
    assert.equal(invalid.status, 1)
    assert.match(invalid.stderr, message)
  }
  for (const [value, message] of [
    ['7', /--edge-edge: 7 is outside 8\.\.128/],
    ['129', /--edge-edge: 129 is outside 8\.\.128/],
  ]) {
    const invalid = spawnSync(process.execPath, [script, '--edge-edge', value], {
      encoding: 'utf8',
    })
    assert.equal(invalid.status, 1)
    assert.match(invalid.stderr, message)
  }
  const missing = spawnSync(
    process.execPath,
    [script, '--corpus-dir', '/definitely-missing-elecanvs-corpus'],
    { encoding: 'utf8' },
  )
  assert.equal(missing.status, 1)
  assert.match(missing.stderr, /cannot read corpus directory/)
})
