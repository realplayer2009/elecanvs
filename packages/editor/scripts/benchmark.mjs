// Synthetic performance benchmark for Phase 2 / Task 2.4.
// Generates 500 / 1000 / 2000-item drawings by replicating the cabinet-wiring
// sample, then measures validation, summarisation, ERC and ELK layered layout.
// Usage: node packages/editor/scripts/benchmark.mjs [--json out.json]
import { performance } from 'node:perf_hooks'
import { writeFileSync } from 'node:fs'
import ELK from 'elkjs/lib/elk.bundled.js'
import { SAMPLE_CABINET_WIRING, runErc, summarizeDocument, validateDocument } from '@elecanvs/ir'

const elk = new ELK()
const TARGETS = [500, 1000, 2000]
const BASE = SAMPLE_CABINET_WIRING
const ITEMS_PER_REPLICA = BASE.devices.length + BASE.wires.length
const SIDES = { top: 'NORTH', bottom: 'SOUTH', left: 'WEST', right: 'EAST' }

function buildDocument(targetItems) {
  const replicas = Math.ceil(targetItems / ITEMS_PER_REPLICA)
  const doc = {
    ...structuredClone(BASE),
    id: `bench-${targetItems}`,
    title: `Benchmark ${targetItems}`,
    sheets: [{ id: 'S1', name: '主图纸', folioNumber: '01' }],
    devices: [],
    wires: [],
    groups: [],
    references: [],
    powerBuses: [],
  }
  for (let r = 0; r < replicas; r += 1) {
    for (const d of BASE.devices) {
      doc.devices.push({
        ...structuredClone(d),
        id: `r${r}_${d.id}`,
        tag: `${d.tag}${r + 1}`,
        sheetId: 'S1',
        x: d.x + (r % 16) * 60,
        y: d.y + Math.floor(r / 16) * 40,
      })
    }
    for (const w of BASE.wires) {
      doc.wires.push({
        ...structuredClone(w),
        id: `r${r}_${w.id}`,
        label: w.label ? `${w.label}` : w.label,
        source: { ...w.source, deviceId: `r${r}_${w.source.deviceId}` },
        target: { ...w.target, deviceId: `r${r}_${w.target.deviceId}` },
      })
    }
  }
  return doc
}

function buildElkGraph(doc) {
  return {
    id: doc.id,
    layoutOptions: {
      'elk.algorithm': 'layered',
      'elk.direction': 'DOWN',
      'elk.edgeRouting': 'ORTHOGONAL',
      'elk.spacing.nodeNode': '76',
      'elk.layered.spacing.nodeNodeBetweenLayers': '100',
      'elk.layered.spacing.edgeNodeBetweenLayers': '44',
      'elk.portConstraints': 'FIXED_SIDE',
    },
    children: doc.devices.map((d) => ({
      id: d.id,
      width: d.width,
      height: d.height,
      ports: (d.ports ?? []).map((p) => ({
        id: `${d.id}::${p.id}`,
        width: 8,
        height: 8,
        layoutOptions: { 'elk.port.side': SIDES[p.side] ?? 'EAST' },
      })),
    })),
    edges: doc.wires.map((w) => ({
      id: w.id,
      sources: [`${w.source.deviceId}::${w.source.portId}`],
      targets: [`${w.target.deviceId}::${w.target.portId}`],
    })),
  }
}

function measure(fn) {
  const t0 = performance.now()
  const result = fn()
  return { ms: Number((performance.now() - t0).toFixed(2)), result }
}

const rows = []
for (const target of TARGETS) {
  const doc = buildDocument(target)
  const items = doc.devices.length + doc.wires.length
  const validate = measure(() => validateDocument(doc))
  const summarize = measure(() => summarizeDocument(doc))
  const erc = measure(() => runErc(doc))
  const jsonBytes = Buffer.byteLength(JSON.stringify(doc))
  const graph = buildElkGraph(doc)
  const t0 = performance.now()
  const laidOut = await elk.layout(graph)
  const elkMs = Number((performance.now() - t0).toFixed(2))
  const row = {
    target,
    items,
    devices: doc.devices.length,
    wires: doc.wires.length,
    replicas: Math.ceil(target / ITEMS_PER_REPLICA),
    validateValid: validate.result.valid,
    validateMs: validate.ms,
    summarizeMs: summarize.ms,
    ercMs: erc.ms,
    ercIssues: erc.result?.issues?.length ?? erc.issues?.length ?? null,
    elkMs,
    laidOutNodes: laidOut.children?.length ?? 0,
    jsonKB: Number((jsonBytes / 1024).toFixed(1)),
  }
  rows.push(row)
  console.log(
    `items=${row.items} (devices=${row.devices}, wires=${row.wires}) validate=${row.validateMs}ms valid=${row.validateValid} summarize=${row.summarizeMs}ms erc=${row.ercMs}ms elk=${row.elkMs}ms json=${row.jsonKB}KB`,
  )
}

const jsonFlag = process.argv.indexOf('--json')
if (jsonFlag >= 0 && process.argv[jsonFlag + 1]) {
  writeFileSync(
    process.argv[jsonFlag + 1],
    JSON.stringify({ generatedAt: new Date().toISOString(), node: process.version, rows }, null, 2),
  )
  console.log('written', process.argv[jsonFlag + 1])
}
