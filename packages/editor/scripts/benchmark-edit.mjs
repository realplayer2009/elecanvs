#!/usr/bin/env node
// Incremental-editing benchmark (P4-5).
//
// Drives the real editor UI with Playwright/Chrome and measures the wall clock
// of the incremental editing paths on synthetic 500 / 1000 / 2000 item
// documents: single-device nudge, property edit, undo/redo, AI patch
// preview / cancel / apply and sheet switching. Results are summarised as
// median / p95 / max and checked by scripts/performance-gate.mjs.
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'
import { SAMPLE_CABINET_WIRING, validateDocumentSchema } from '@elecanvs/ir'

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url))
const EDITOR_DIR = path.resolve(SCRIPT_DIR, '..')
const ROOT_DIR = path.resolve(EDITOR_DIR, '..', '..')
const DEFAULT_OUTPUT = path.join(ROOT_DIR, 'docs', 'benchmark-edit.json')
const BASE = SAMPLE_CABINET_WIRING
const ITEMS_PER_REPLICA = BASE.devices.length + BASE.wires.length
const VIEWPORT = { width: 1440, height: 900 }
const METRICS = [
  'moveDeviceMs',
  'propertyEditMs',
  'undoMs',
  'redoMs',
  'previewMs',
  'cancelPreviewMs',
  'applyPreviewMs',
  'sheetSwitchToEmptyMs',
  'sheetSwitchBackMs',
]
// A tiny, doc-agnostic patch: rename the tag of the device the benchmark selects.
const BENCHMARK_PATCH = JSON.stringify([
  { op: 'update_device', id: 'r0_km1', changes: { tag: 'KM1X' } },
])

function usage() {
  console.log(`Usage: node packages/editor/scripts/benchmark-edit.mjs [options]
  --sizes 500,1000,2000  Target IR item counts (default: 500,1000,2000)
  --runs 5               Repetitions per size (default: 5)
  --port 4189            Port for the script-owned Vite preview server
  --base-url URL         Use an existing server instead of starting Vite preview
  --timeout-ms 60000     Per-step timeout (default: 60000)
  --headed               Show Chrome (default: headless)
  --build                Build @elecanvs/editor before starting the preview
  --json PATH            Raw result path (default: docs/benchmark-edit.json)
  --help                 Show this help`)
}

function parseArgs(argv) {
  const options = {
    sizes: [500, 1000, 2000],
    runs: 5,
    port: 4189,
    baseUrl: null,
    timeoutMs: 60_000,
    headed: false,
    build: false,
    output: DEFAULT_OUTPUT,
    help: false,
  }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    const value = () => {
      const next = argv[++i]
      if (next === undefined || next.startsWith('--')) throw new Error(`Missing value for ${arg}`)
      return next
    }
    if (arg === '--help' || arg === '-h') options.help = true
    else if (arg === '--sizes') options.sizes = value().split(',').map(Number)
    else if (arg === '--runs') options.runs = Number(value())
    else if (arg === '--port') options.port = Number(value())
    else if (arg === '--base-url') options.baseUrl = value()
    else if (arg === '--timeout-ms') options.timeoutMs = Number(value())
    else if (arg === '--headed') options.headed = true
    else if (arg === '--build') options.build = true
    else if (arg === '--json') options.output = path.resolve(value())
    else throw new Error(`Unknown option: ${arg}`)
  }
  if (options.help) return options
  if (
    options.sizes.length === 0 ||
    options.sizes.some((n) => !Number.isSafeInteger(n) || n <= 0) ||
    new Set(options.sizes).size !== options.sizes.length
  ) {
    throw new Error('--sizes must be a comma-separated list of distinct positive integers')
  }
  if (!Number.isSafeInteger(options.runs) || options.runs <= 0)
    throw new Error('--runs must be positive')
  if (!Number.isSafeInteger(options.port) || options.port < 1 || options.port > 65535) {
    throw new Error('--port must be between 1 and 65535')
  }
  if (!Number.isSafeInteger(options.timeoutMs) || options.timeoutMs <= 0)
    throw new Error('--timeout-ms must be positive')
  if (options.baseUrl) options.baseUrl = options.baseUrl.replace(/\/$/, '')
  return options
}

function buildDocument(targetItems) {
  const replicas = Math.ceil(targetItems / ITEMS_PER_REPLICA)
  const doc = {
    ...structuredClone(BASE),
    id: `bench-edit-${targetItems}`,
    title: `BenchEdit ${targetItems}`,
    sheets: [
      { id: 'S1', name: '主图纸', folioNumber: '01' },
      { id: 'S2', name: '空页', folioNumber: '02' },
    ],
    devices: [],
    wires: [],
    groups: [],
    references: [],
    powerBuses: [],
  }
  // Replicas are laid out on a non-overlapping grid so a device of the first
  // replica (r0_km1) stays clickable even when there are ~80 replicas.
  const minX = Math.min(...BASE.devices.map((d) => d.x))
  const minY = Math.min(...BASE.devices.map((d) => d.y))
  const maxX = Math.max(...BASE.devices.map((d) => d.x + (d.width ?? 0)))
  const maxY = Math.max(...BASE.devices.map((d) => d.y + (d.height ?? 0)))
  const columns = Math.ceil(Math.sqrt(replicas))
  const stepX = maxX - minX + 80
  const stepY = maxY - minY + 80
  for (let r = 0; r < replicas; r += 1) {
    const offsetX = (r % columns) * stepX - minX
    const offsetY = Math.floor(r / columns) * stepY - minY
    for (const device of BASE.devices) {
      doc.devices.push({
        ...structuredClone(device),
        id: `r${r}_${device.id}`,
        tag: `${device.tag}${r + 1}`,
        sheetId: 'S1',
        x: device.x + offsetX,
        y: device.y + offsetY,
      })
    }
    for (const wire of BASE.wires) {
      doc.wires.push({
        ...structuredClone(wire),
        id: `r${r}_${wire.id}`,
        source: { ...wire.source, deviceId: `r${r}_${wire.source.deviceId}` },
        target: { ...wire.target, deviceId: `r${r}_${wire.target.deviceId}` },
      })
    }
  }
  return doc
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

function percentile(values, fraction) {
  const sorted = [...values].sort((a, b) => a - b)
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(fraction * sorted.length) - 1))
  return sorted[index]
}

function round(value, digits = 2) {
  return Number(value.toFixed(digits))
}

function summarizeSamples(samples) {
  const successful = samples.filter((sample) => sample.success)
  const metrics = {}
  for (const metric of METRICS) {
    const values = successful
      .map((sample) => sample[metric])
      .filter((value) => typeof value === 'number' && Number.isFinite(value))
    metrics[metric] = values.length
      ? {
          medianMs: round(median(values)),
          p95Ms: round(percentile(values, 0.95)),
          maxMs: round(Math.max(...values)),
          minMs: round(Math.min(...values)),
        }
      : null
  }
  return {
    successfulRuns: successful.length,
    failedRuns: samples.length - successful.length,
    metrics,
  }
}

async function runCommand(command, args, cwd) {
  const child = spawn(command, args, {
    cwd,
    env: { ...process.env, CI: '' },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let output = ''
  child.stdout.on('data', (chunk) => {
    output = `${output}${chunk}`.slice(-12_000)
  })
  child.stderr.on('data', (chunk) => {
    output = `${output}${chunk}`.slice(-12_000)
  })
  const exitCode = await new Promise((resolve, reject) => {
    child.once('error', reject)
    child.once('close', resolve)
  })
  if (exitCode !== 0)
    throw new Error(`Command failed (${exitCode}): ${command} ${args.join(' ')}\n${output}`)
}

async function startPreview(port) {
  const baseUrl = `http://127.0.0.1:${port}`
  const child = spawn(
    'pnpm',
    [
      '--filter',
      '@elecanvs/editor',
      'exec',
      'vite',
      'preview',
      '--port',
      String(port),
      '--strictPort',
      '--host',
      '127.0.0.1',
    ],
    {
      cwd: ROOT_DIR,
      env: { ...process.env, CI: '' },
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  )
  let serverOutput = ''
  child.stdout.on('data', (chunk) => {
    serverOutput = `${serverOutput}${chunk}`.slice(-8000)
  })
  child.stderr.on('data', (chunk) => {
    serverOutput = `${serverOutput}${chunk}`.slice(-8000)
  })
  let spawnError = null
  child.once('error', (error) => {
    spawnError = error
  })
  const deadline = Date.now() + 30_000
  while (Date.now() < deadline) {
    if (spawnError) throw spawnError
    if (child.exitCode !== null)
      throw new Error(`Preview server exited early (${child.exitCode})\n${serverOutput}`)
    try {
      const response = await fetch(baseUrl, { signal: AbortSignal.timeout(1000) })
      if (response.ok) return { child, baseUrl }
    } catch {
      // Vite is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  await stopPreview(child)
  throw new Error(`Preview server did not become ready within 30s\n${serverOutput}`)
}

async function stopPreview(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return
  const exited = new Promise((resolve) => child.once('close', resolve))
  try {
    process.kill(-child.pid, 'SIGTERM')
  } catch {
    child.kill('SIGTERM')
  }
  const forced = setTimeout(() => {
    try {
      process.kill(-child.pid, 'SIGKILL')
    } catch {
      child.kill('SIGKILL')
    }
  }, 3000)
  await exited
  clearTimeout(forced)
}

async function openEditorPage(browser, baseUrl, timeoutMs) {
  const context = await browser.newContext({ viewport: VIEWPORT })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  await page.goto(baseUrl, { waitUntil: 'domcontentloaded', timeout: timeoutMs })
  await page.locator('.canvas-host.x6-graph').waitFor({ state: 'visible', timeout: timeoutMs })
  await page.waitForFunction(
    () => document.querySelectorAll('.canvas-host .x6-node[data-cell-id]').length > 0,
    null,
    { timeout: timeoutMs },
  )
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  )
  return { context, page, errors }
}

async function importDocument(page, doc, timeoutMs) {
  const expectedNodes = doc.devices.length * 3
  const expectedEdges = doc.wires.length
  const tab = page.getByRole('button', { name: /^(导入导出|Import \/ Export)$/ })
  if ((await tab.count()) === 0) throw new Error('Cannot find Import / Export inspector tab')
  await tab.click()
  const input = page.locator('.inspector input[type="file"][accept*=".json"]')
  await input.waitFor({ state: 'attached', timeout: timeoutMs })
  await input.setInputFiles({
    name: `${doc.id}.elecanvs.json`,
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(doc)),
  })
  await page.waitForFunction(
    ({ title, expectedNodes, expectedEdges }) => {
      const host = document.querySelector('.canvas-host')
      if (!host) return false
      return (
        document.title.startsWith(title) &&
        host.querySelectorAll('.x6-node[data-cell-id]').length === expectedNodes &&
        host.querySelectorAll('.x6-edge[data-cell-id]').length === expectedEdges
      )
    },
    { title: doc.title, expectedNodes, expectedEdges },
    { timeout: timeoutMs },
  )
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  )
}

/** Find a point inside the device node that is not covered by wires/labels. */
async function clickablePoint(page, nodeSelector) {
  const point = await page.evaluate((selector) => {
    const element = document.querySelector(selector)
    if (!element) return null
    const rect = element.getBoundingClientRect()
    // Centre first (the node can be only a few pixels wide at overview zoom),
    // then a finer grid.
    const candidates = [[0.5, 0.5]]
    for (let fy = 0.08; fy < 0.95; fy += 0.08) {
      for (let fx = 0.08; fx < 0.95; fx += 0.08) candidates.push([fx, fy])
    }
    for (const [fx, fy] of candidates) {
      const x = rect.left + rect.width * fx
      const y = rect.top + rect.height * fy
      const hit = document.elementFromPoint(x, y)
      if (hit?.closest('[data-cell-id]') === element) return { x, y }
    }
    return null
  }, nodeSelector)
  if (!point) throw new Error(`No clickable point found inside ${nodeSelector}`)
  return point
}

async function timed(fn) {
  const start = performance.now()
  await fn()
  return round(performance.now() - start)
}

async function runIncrementalSample(page, doc, timeoutMs) {
  const expectedNodes = doc.devices.length * 3
  const expectedEdges = doc.wires.length
  const nodeSelector = '.canvas-host .x6-node[data-cell-id="r0_km1"]'
  const point = await clickablePoint(page, nodeSelector)
  await page.mouse.click(point.x, point.y)
  await page.locator('.scale-value').waitFor({ state: 'visible', timeout: timeoutMs })

  const beforeTransform = await page.locator(nodeSelector).getAttribute('transform')
  const moveDeviceMs = await timed(async () => {
    await page.keyboard.press('ArrowRight')
    await page.waitForFunction(
      ({ selector, previous }) => {
        const element = document.querySelector(selector)
        return element !== null && element.getAttribute('transform') !== previous
      },
      { selector: nodeSelector, previous: beforeTransform },
      { timeout: timeoutMs },
    )
  })

  // The scale percentage is an editable number input since 1.3.x, so read its value.
  const waitForScalePercent = (percent) =>
    page.waitForFunction(
      (expected) => {
        const input = document.querySelector('[data-testid="device-scale-input"]')
        return input instanceof HTMLInputElement && input.value === expected
      },
      String(percent),
      { timeout: timeoutMs },
    )

  const propertyEditMs = await timed(async () => {
    await page.getByTitle('等比例放大').click()
    await waitForScalePercent(120)
  })

  const undoMs = await timed(async () => {
    await page.locator('.tb-btn[title="撤销"]').click()
    await waitForScalePercent(100)
  })

  const redoMs = await timed(async () => {
    await page.locator('.tb-btn[title="重做"]').click()
    await waitForScalePercent(120)
  })

  await page.locator('.tab-btn', { hasText: 'AI 补丁' }).click()
  await page.locator('.inspector textarea').fill(BENCHMARK_PATCH)

  const previewMs = await timed(async () => {
    await page.getByRole('button', { name: '预览 Diff' }).click()
    await page.locator('.pill.diff').waitFor({ state: 'visible', timeout: timeoutMs })
  })

  const cancelPreviewMs = await timed(async () => {
    await page.getByRole('button', { name: '放弃' }).click()
    await page.locator('.pill.diff').waitFor({ state: 'hidden', timeout: timeoutMs })
  })

  await page.getByRole('button', { name: '预览 Diff' }).click()
  await page.locator('.pill.diff').waitFor({ state: 'visible', timeout: timeoutMs })
  const applyPreviewMs = await timed(async () => {
    await page.getByRole('button', { name: '确认应用' }).click()
    await page.locator('.pill.diff').waitFor({ state: 'hidden', timeout: timeoutMs })
    await page.waitForFunction(
      () => document.querySelector('.canvas-host')?.textContent?.includes('KM1X') === true,
      null,
      { timeout: timeoutMs },
    )
  })

  const sheetTabs = page.locator('.sheet-bar .sheet-tab')
  const s2 = sheetTabs.filter({ has: page.locator('.sheet-id', { hasText: /^S2$/ }) })
  const s1 = sheetTabs.filter({ has: page.locator('.sheet-id', { hasText: /^S1$/ }) })
  const sheetSwitchToEmptyMs = await timed(async () => {
    await s2.click()
    await page.locator('.empty-sheet-hint').waitFor({ state: 'visible', timeout: timeoutMs })
  })
  const sheetSwitchBackMs = await timed(async () => {
    await s1.click()
    // Wait for the full re-render (devices + wires), not just the device nodes:
    // chunked rendering may still be drawing wires after the nodes appear.
    await page.waitForFunction(
      ({ nodes, edges }) =>
        document.querySelectorAll('.canvas-host .x6-node[data-cell-id]').length === nodes &&
        document.querySelectorAll('.canvas-host .x6-edge[data-cell-id]').length === edges,
      { nodes: expectedNodes, edges: expectedEdges },
      { timeout: timeoutMs },
    )
  })

  return {
    moveDeviceMs,
    propertyEditMs,
    undoMs,
    redoMs,
    previewMs,
    cancelPreviewMs,
    applyPreviewMs,
    sheetSwitchToEmptyMs,
    sheetSwitchBackMs,
    nodesAfter: await page.locator('.canvas-host .x6-node[data-cell-id]').count(),
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  if (options.help) {
    usage()
    return 0
  }
  const distIndex = path.join(EDITOR_DIR, 'dist', 'index.html')
  if (!options.baseUrl && !existsSync(distIndex) && !options.build) {
    throw new Error(
      `Missing ${distIndex}; run pnpm --filter @elecanvs/editor build or pass --build`,
    )
  }
  if (options.build) await runCommand('pnpm', ['--filter', '@elecanvs/editor', 'build'], ROOT_DIR)

  let preview = null
  let browser = null
  const rows = []
  try {
    if (options.baseUrl) {
      const response = await fetch(options.baseUrl, { signal: AbortSignal.timeout(5000) })
      if (!response.ok) throw new Error(`Existing server returned HTTP ${response.status}`)
    } else {
      preview = await startPreview(options.port)
    }
    const baseUrl = options.baseUrl ?? preview.baseUrl
    browser = await chromium.launch({ channel: 'chrome', headless: !options.headed })
    console.log(
      `Chrome ${browser.version()} · Node ${process.version} · ${baseUrl} · ${options.headed ? 'headed' : 'headless'}`,
    )

    for (const target of options.sizes) {
      const doc = buildDocument(target)
      const validation = validateDocumentSchema(doc)
      if (!validation.valid) {
        throw new Error(
          `Synthetic document failed schema validation: ${JSON.stringify(validation.issues)}`,
        )
      }
      const row = {
        target,
        items: doc.devices.length + doc.wires.length,
        devices: doc.devices.length,
        wires: doc.wires.length,
        expectedX6Nodes: doc.devices.length * 3,
        expectedX6Edges: doc.wires.length,
        replicas: Math.ceil(target / ITEMS_PER_REPLICA),
        schemaValid: validation.valid,
        jsonKB: round(Buffer.byteLength(JSON.stringify(doc)) / 1024, 1),
        samples: [],
      }
      for (let run = 1; run <= options.runs; run += 1) {
        let editor = null
        try {
          editor = await openEditorPage(browser, baseUrl, options.timeoutMs)
          await importDocument(editor.page, doc, options.timeoutMs)
          const metrics = await runIncrementalSample(editor.page, doc, options.timeoutMs)
          const sample = {
            run,
            timestamp: new Date().toISOString(),
            success: metrics.nodesAfter === doc.devices.length * 3,
            ...metrics,
            consoleErrors: editor.errors,
          }
          row.samples.push(sample)
          console.log(
            `${target} items · run ${run}/${options.runs} · ${sample.success ? 'OK' : 'FAIL'} · move ${sample.moveDeviceMs} · edit ${sample.propertyEditMs} · undo ${sample.undoMs} · redo ${sample.redoMs} · preview ${sample.previewMs} · cancel ${sample.cancelPreviewMs} · apply ${sample.applyPreviewMs} · S2 ${sample.sheetSwitchToEmptyMs} · S1 ${sample.sheetSwitchBackMs} ms`,
          )
        } catch (caught) {
          const message = caught instanceof Error ? caught.message : String(caught)
          row.samples.push({
            run,
            timestamp: new Date().toISOString(),
            success: false,
            error: message,
            consoleErrors: editor?.errors ?? [],
          })
          console.log(
            `${target} items · run ${run}/${options.runs} · FAIL · ${message.split('\n')[0]}`,
          )
        } finally {
          await editor?.context.close().catch(() => {})
        }
      }
      row.summary = summarizeSamples(row.samples)
      rows.push(row)
    }

    const report = {
      benchmark:
        'Incremental editing via editor UI (nudge / property edit / undo / redo / preview / sheet switch)',
      generatedAt: new Date().toISOString(),
      environment: {
        platform: process.platform,
        platformRelease: os.release(),
        arch: process.arch,
        cpuModel: os.cpus()[0]?.model ?? null,
        cpuCores: os.cpus().length,
        totalMemoryGB: round(os.totalmem() / 1024 / 1024 / 1024, 1),
        node: process.version,
        playwrightVersion: JSON.parse(
          await (
            await import('node:fs/promises')
          ).readFile(
            path.join(EDITOR_DIR, 'node_modules', '@playwright', 'test', 'package.json'),
            'utf8',
          ),
        ).version,
        chrome: browser.version(),
        headless: !options.headed,
        viewport: VIEWPORT,
        baseUrl: options.baseUrl ?? preview?.baseUrl,
      },
      metrics: METRICS,
      rows,
    }
    await writeFile(options.output, `${JSON.stringify(report, null, 2)}\n`)
    console.log(`\nWrote ${path.relative(ROOT_DIR, options.output)}`)
    const failed = rows.some(
      (row) => row.summary.failedRuns > 0 || row.summary.successfulRuns === 0,
    )
    if (failed) process.exitCode = 1
    return 0
  } finally {
    await browser?.close().catch(() => {})
    await stopPreview(preview?.child)
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? (error.stack ?? error.message) : String(error))
  process.exitCode = 1
})
