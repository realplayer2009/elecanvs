// Circuit corpus layout audit: imports each example into the real editor UI, runs
// the ELK auto layout and measures the rendered canvas geometry (DOM only).
// Usage:
//   node packages/editor/scripts/audit-layout-corpus.mjs
//   node packages/editor/scripts/audit-layout-corpus.mjs --base-url http://127.0.0.1:4173 --json docs/layout-corpus-report.json
//   node packages/editor/scripts/audit-layout-corpus.mjs --only traffic-light
//   node packages/editor/scripts/audit-layout-corpus.mjs --assert
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url))
const ROOT_DIR = path.resolve(SCRIPT_DIR, '..', '..', '..')
const CORPUS_DIR = path.join(ROOT_DIR, 'examples', 'circuit-corpus')

const DEFAULT_GATE_THRESHOLDS = {
  overlaps: 0,
  hits: 0,
  endpointHits: 0,
  labelOverlaps: 0,
  manhattanFinalFallbacks: 0,
  labelHits: 0,
  visualCrossings: 40,
}

function parseArgs(argv) {
  const options = {
    baseUrl: 'http://127.0.0.1:4173',
    output: null,
    only: null,
    timeoutMs: 30_000,
    headed: false,
    assert: false,
    maxLabelHits: DEFAULT_GATE_THRESHOLDS.labelHits,
    maxVisualCrossings: DEFAULT_GATE_THRESHOLDS.visualCrossings,
  }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    const value = () => argv[++i]
    if (arg === '--base-url') options.baseUrl = value()
    else if (arg === '--json') options.output = path.resolve(value())
    else if (arg === '--only') options.only = value()
    else if (arg === '--timeout-ms') options.timeoutMs = Number(value())
    else if (arg === '--headed') options.headed = true
    else if (arg === '--assert') options.assert = true
    else if (arg === '--max-label-hits') options.maxLabelHits = Number(value())
    else if (arg === '--max-visual-crossings') options.maxVisualCrossings = Number(value())
    else if (arg === '--help' || arg === '-h') {
      console.log(
        'node packages/editor/scripts/audit-layout-corpus.mjs [--base-url URL] [--json PATH] [--only ID] [--assert] [--max-label-hits N] [--max-visual-crossings N]',
      )
      process.exit(0)
    }
  }
  return options
}

function evaluateGate(totals, thresholds) {
  const failures = []
  for (const [metric, maxAllowed] of Object.entries(thresholds)) {
    const actual = totals[metric]
    if (typeof actual !== 'number' || actual > maxAllowed) {
      failures.push(`${metric}: expected <= ${maxAllowed}, got ${String(actual)}`)
    }
  }
  return failures
}

function resolveChromeChannel() {
  if (process.env.CI) return undefined
  const candidates = [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/Program Files/Google/Chrome/Application/chrome.exe',
  ]
  return candidates.some((candidate) => existsSync(candidate)) ? 'chrome' : undefined
}

function round(value, digits = 1) {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

async function auditOne(browser, baseUrl, file, options) {
  const doc = JSON.parse(readFileSync(file, 'utf8'))
  const id = path.basename(file).replace(/\.elecanvs\.json$/, '')
  const deviceIds = doc.devices.map((device) => device.id)
  const wireIds = doc.wires.map((wire) => wire.id)
  const deviceDims = Object.fromEntries(
    doc.devices.map((device) => [device.id, [device.width, device.height]]),
  )
  const wireEnds = Object.fromEntries(
    doc.wires.map((wire) => [wire.id, [wire.source.deviceId, wire.target.deviceId]]),
  )
  const wireNets = Object.fromEntries(doc.wires.map((wire) => [wire.id, wire.netId ?? null]))

  const context = await browser.newContext({
    viewport: { width: 1600, height: 1000 },
    locale: 'zh-CN',
  })
  const page = await context.newPage()
  const warnings = []
  page.on('console', (message) => {
    if (message.type() === 'warning' || message.type() === 'error') warnings.push(message.text())
  })
  try {
    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' })
    await page.locator('.canvas-host .x6-node').first().waitFor({ timeout: options.timeoutMs })
    await page.locator('.tab-btn', { hasText: /导入导出|Import/ }).click()
    const input = page.locator('.io-file-button input[type="file"]')
    await input.setInputFiles(file)
    const discard = page.getByRole('button', { name: /放弃并继续|Discard/ })
    if ((await discard.count()) > 0 && (await discard.isVisible())) await discard.click()
    await page
      .locator(`.canvas-host .x6-node[data-cell-id="${deviceIds[0]}"]`)
      .waitFor({ timeout: options.timeoutMs })
    await page.getByRole('button', { name: /更多操作|More actions/ }).click()
    await page.getByRole('menuitem', { name: /ELK/ }).click()
    await page
      .locator('.statusbar')
      .filter({
        hasText:
          /自动正交布局完成|已自动调整 \d+ 个标签|automatic orthogonal layout complete|Moved \d+ label/,
      })
      .waitFor({ timeout: options.timeoutMs })
    await page.waitForTimeout(700)

    const metrics = await page.evaluate(
      ({ deviceIds: ids, wireIds: wids, deviceDims: dims, wireEnds: ends, wireNets: nets }) => {
        const nodes = []
        for (const id of ids) {
          const el = document.querySelector(`.canvas-host .x6-node[data-cell-id="${id}"]`)
          if (!el) continue
          const ctm = el.getScreenCTM()
          const [w, h] = dims[id]
          const p0 = new DOMPoint(0, 0).matrixTransform(ctm)
          const p1 = new DOMPoint(w, h).matrixTransform(ctm)
          nodes.push({ id, x: p0.x, y: p0.y, w: p1.x - p0.x, h: p1.y - p0.y })
        }
        const edges = []
        for (const id of wids) {
          const el = document.querySelector(`.canvas-host .x6-edge[data-cell-id="${id}"]`)
          if (!el) continue
          const paths = [...el.querySelectorAll('path')]
          const visible =
            paths.find((p) => p.getAttribute('stroke') !== 'transparent') ?? paths[paths.length - 1]
          const ctm = visible.getScreenCTM()
          const total = visible.getTotalLength()
          const pts = []
          for (let dist = 0; dist <= total; dist += 3) {
            const pt = visible.getPointAtLength(dist)
            pts.push({
              x: pt.x * ctm.a + pt.y * ctm.c + ctm.e,
              y: pt.x * ctm.b + pt.y * ctm.d + ctm.f,
            })
          }
          edges.push({ id, pts })
        }
        const boxOverlap = (a, b) =>
          a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y
        let overlaps = 0
        for (let i = 0; i < nodes.length; i += 1)
          for (let j = i + 1; j < nodes.length; j += 1)
            if (boxOverlap(nodes[i], nodes[j])) overlaps += 1

        // Device tag/name labels and group labels are separate X6 nodes
        // (…__label_tag / …__label_name / …__label). Measure them in the same
        // screen space as the device boxes and wire samples.
        const labels = []
        for (const el of document.querySelectorAll('.canvas-host .x6-node')) {
          const cellId = el.getAttribute('data-cell-id') ?? ''
          if (!cellId.includes('__label')) continue
          const body = el.querySelector('rect')
          if (!body) continue
          const bbox = body.getBBox()
          const ctm = body.getScreenCTM()
          const p0 = new DOMPoint(bbox.x, bbox.y).matrixTransform(ctm)
          const p1 = new DOMPoint(bbox.x + bbox.width, bbox.y + bbox.height).matrixTransform(ctm)
          labels.push({ id: cellId, x: p0.x, y: p0.y, w: p1.x - p0.x, h: p1.y - p0.y })
        }
        let labelOverlaps = 0
        for (let i = 0; i < labels.length; i += 1)
          for (let j = i + 1; j < labels.length; j += 1)
            if (boxOverlap(labels[i], labels[j])) labelOverlaps += 1

        const inside = (pt, n) =>
          pt.x > n.x + 3 && pt.x < n.x + n.w - 3 && pt.y > n.y + 3 && pt.y < n.y + n.h - 3
        const hitsByEdge = {}
        const endpointHitsByEdge = {}
        let hits = 0
        let endpointHits = 0
        for (const e of edges) {
          const endpoints = ends[e.id] ?? []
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
        // 同网导线共线并行时，3px 采样点相位不同会让两条折线在同一段路径上反复「相交」。
        // 交点附近（±5 个采样点 ≈ ±15px）若两条导线始终贴在一起（最近距离 < 2.5px 的采样点 ≥ 7 个），
        // 记为重叠而非交叉。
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
                else if (!sameNet) {
                  visualPoints.add(`${Math.round(pt.x / 6)}:${Math.round(pt.y / 6)}`)
                }
              }
            }
          }
        }
        const visualCrossings = visualPoints.size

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
          visualCrossings,
          spanX: Math.round(maxX - minX),
          spanY: Math.round(maxY - minY),
          compactness: Math.round(compactness * 10) / 10,
          hitsByEdge,
          endpointHitsByEdge,
          labelHitsByEdge,
        }
      },
      { deviceIds, wireIds, deviceDims, wireEnds, wireNets },
    )
    const layoutFallbackWarnings = warnings.filter((w) => w.includes('manhattan')).length
    // X6 updates views synchronously for node position changes (PRIOR priority
    // bypasses the async queue), so while the layout is applied the edges are
    // re-routed against a half-moved diagram and X6 logs transient "Unable to
    // execute manhattan algorithm, use orth instead" warnings. They do not
    // survive the settled state. Measure that state by forcing a full re-route:
    // switch the router to orth and back to manhattan once the layout is done.
    const beforeReroute = warnings.length
    const routeSelect = page.locator('select.route-select')
    await routeSelect.selectOption('orth')
    await page.waitForTimeout(150)
    await routeSelect.selectOption('manhattan')
    await page.waitForTimeout(150)
    const finalFallbacks = warnings
      .slice(beforeReroute)
      .filter((w) => w.includes('manhattan')).length
    return {
      id,
      devices: doc.devices.length,
      wires: doc.wires.length,
      ...metrics,
      manhattanFallbacks: layoutFallbackWarnings,
      manhattanFinalFallbacks: finalFallbacks,
      warnings: warnings.length,
    }
  } finally {
    await context.close()
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  let files = readdirSync(CORPUS_DIR)
    .filter((name) => name.endsWith('.elecanvs.json'))
    .sort()
  if (options.only) files = files.filter((name) => name.includes(options.only))
  const browser = await chromium.launch({
    headless: !options.headed,
    ...(resolveChromeChannel() ? { channel: resolveChromeChannel() } : {}),
  })
  const results = []
  try {
    for (const name of files) {
      const result = await auditOne(browser, options.baseUrl, path.join(CORPUS_DIR, name), options)
      results.push(result)
      console.log(
        `${result.id.padEnd(24)} overlap ${String(result.overlaps).padStart(2)}  hit ${String(result.hits).padStart(4)}  labelHit ${String(result.labelHits).padStart(4)}  labelOverlap ${String(result.labelOverlaps).padStart(2)}  cross ${String(result.crossings).padStart(3)}  visCross ${String(result.visualCrossings).padStart(2)}  span ${result.spanX}x${result.spanY}  compact ${result.compactness}%  manhattanFallback ${result.manhattanFallbacks}  finalFallback ${result.manhattanFinalFallbacks}`,
      )
    }
  } finally {
    await browser.close()
  }
  const summary = {
    generatedAt: new Date().toISOString(),
    baseUrl: options.baseUrl,
    results,
    totals: {
      corpora: results.length,
      overlaps: results.reduce((sum, r) => sum + r.overlaps, 0),
      hits: results.reduce((sum, r) => sum + r.hits, 0),
      endpointHits: results.reduce((sum, r) => sum + r.endpointHits, 0),
      labelHits: results.reduce((sum, r) => sum + r.labelHits, 0),
      labelOverlaps: results.reduce((sum, r) => sum + r.labelOverlaps, 0),
      corporaWithLabelHits: results.filter((r) => r.labelHits > 0).length,
      crossings: results.reduce((sum, r) => sum + r.crossings, 0),
      overlapCrossings: results.reduce((sum, r) => sum + r.overlapCrossings, 0),
      visualCrossings: results.reduce((sum, r) => sum + r.visualCrossings, 0),
      corporaWithHits: results.filter((r) => r.hits > 0).length,
      manhattanFallbacks: results.reduce((sum, r) => sum + r.manhattanFallbacks, 0),
      manhattanFinalFallbacks: results.reduce((sum, r) => sum + r.manhattanFinalFallbacks, 0),
    },
  }
  if (options.output) {
    await writeFile(options.output, `${JSON.stringify(summary, null, 2)}\n`, 'utf8')
    console.log(`\nwrote ${options.output}`)
  }
  console.log(JSON.stringify(summary.totals))
  if (options.assert) {
    const thresholds = {
      ...DEFAULT_GATE_THRESHOLDS,
      labelHits: options.maxLabelHits,
      visualCrossings: options.maxVisualCrossings,
    }
    const failures = evaluateGate(summary.totals, thresholds)
    if (failures.length > 0) {
      console.error(`\nLayout corpus gate failed (${failures.length}):`)
      for (const failure of failures) console.error(`  - ${failure}`)
      process.exitCode = 1
    } else {
      console.log(
        `\nLayout corpus gate passed (overlaps=0, hits=0, endpointHits=0, labelOverlaps=0, manhattanFinalFallbacks=0, labelHits<=${thresholds.labelHits}, visualCrossings<=${thresholds.visualCrossings}).`,
      )
    }
  }
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
