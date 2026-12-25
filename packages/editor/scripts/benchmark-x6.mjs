// X6 whole-drawing DOM rendering benchmark (real editor UI import + headless Chrome).
// Usage:
//   node packages/editor/scripts/benchmark-x6.mjs --sizes 500,1000,2000 --runs 3
//   node packages/editor/scripts/benchmark-x6.mjs --base-url http://127.0.0.1:4188
//   node packages/editor/scripts/benchmark-x6.mjs --build --headed --json docs/benchmark-x6.json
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
const DEFAULT_OUTPUT = path.join(ROOT_DIR, 'docs', 'benchmark-x6.json')
const BASE = SAMPLE_CABINET_WIRING
const ITEMS_PER_REPLICA = BASE.devices.length + BASE.wires.length
const VIEWPORT = { width: 1440, height: 900 }

function usage() {
  console.log(`Usage: node packages/editor/scripts/benchmark-x6.mjs [options]
  --sizes 500,1000,2000  Target IR item counts (default: 500,1000,2000)
  --runs 3               Repetitions per size (default: 3)
  --port 4188            Port for the script-owned Vite preview server
  --base-url URL         Use an existing server instead of starting Vite preview
  --timeout-ms 180000    Per-import render timeout (default: 180000)
  --headed               Show Chrome (default: headless)
  --build                Build @elecanvs/editor before starting the preview
  --json PATH            Raw result path (default: docs/benchmark-x6.json)
  --help                 Show this help`)
}

function parseArgs(argv) {
  const options = {
    sizes: [500, 1000, 2000],
    runs: 3,
    port: 4188,
    baseUrl: null,
    timeoutMs: 180_000,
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
  if (!Number.isSafeInteger(options.timeoutMs) || options.timeoutMs <= 0) {
    throw new Error('--timeout-ms must be positive')
  }
  if (options.baseUrl) options.baseUrl = options.baseUrl.replace(/\/$/, '')
  return options
}

// Same synthetic-document scale as scripts/benchmark.mjs: replicate the
// 8-device / 18-wire cabinet sample, retaining device + wire = target item count.
function buildDocument(targetItems) {
  const replicas = Math.ceil(targetItems / ITEMS_PER_REPLICA)
  const doc = {
    ...structuredClone(BASE),
    id: `bench-x6-${targetItems}`,
    title: `Benchmark ${targetItems}`,
    sheets: [{ id: 'S1', name: '主图纸', folioNumber: '01' }],
    devices: [],
    wires: [],
    groups: [],
    references: [],
    powerBuses: [],
  }
  for (let r = 0; r < replicas; r += 1) {
    for (const device of BASE.devices) {
      doc.devices.push({
        ...structuredClone(device),
        id: `r${r}_${device.id}`,
        tag: `${device.tag}${r + 1}`,
        sheetId: 'S1',
        x: device.x + (r % 16) * 60,
        y: device.y + Math.floor(r / 16) * 40,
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

function round(value, digits = 2) {
  return Number(value.toFixed(digits))
}

function summarizeSamples(samples) {
  const successful = samples.filter((sample) => sample.success)
  const ms = successful.map((sample) => sample.renderMs)
  return {
    successfulRuns: successful.length,
    failedRuns: samples.length - successful.length,
    renderMedianMs: ms.length ? round(median(ms)) : null,
    renderMinMs: ms.length ? round(Math.min(...ms)) : null,
    renderMaxMs: ms.length ? round(Math.max(...ms)) : null,
    domNodesMedian: successful.length
      ? round(median(successful.map((sample) => sample.dom.canvasNodes)))
      : null,
    longTaskCountMedian: successful.length
      ? median(successful.map((sample) => sample.longTasks?.length ?? 0))
      : null,
    longestLongTaskMedianMs: successful.length
      ? round(median(successful.map((sample) => sample.longestLongTaskMs ?? 0)))
      : null,
    usedJSHeapMedianMB: successful.length
      ? round(median(successful.map((sample) => sample.jsHeap?.usedMB ?? 0)))
      : null,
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
    () => document.querySelectorAll('.canvas-host .x6-node').length > 0,
    null,
    {
      timeout: timeoutMs,
    },
  )
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  )
  return { context, page, errors }
}

async function selectImportPanel(page) {
  const tab = page.getByRole('button', { name: /^(导入导出|Import \/ Export)$/ })
  if ((await tab.count()) === 0) throw new Error('Cannot find Import / Export inspector tab')
  await tab.click()
  const input = page.locator('.inspector input[type="file"][accept*=".json"]')
  await input.waitFor({ state: 'attached' })
  return input
}

async function measureImport(page, input, doc, timeoutMs) {
  // X6 renders 3 nodes per device: the device itself + tag/name labels (the
  // lock badge node was removed when locks became invisible, v0.4.1).
  const expectedNodes = doc.devices.length * 3
  const expectedEdges = doc.wires.length
  const payload = {
    name: `${doc.id}.elecanvs.json`,
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(doc)),
  }
  await page.evaluate(() => {
    const round = (value, digits = 2) => Number(value.toFixed(digits))
    const state = {
      start: performance.now(),
      longTasks: [],
      observer: null,
    }
    window.__elecanvsBenchmark = state
    try {
      state.observer = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          state.longTasks.push({
            startMs: round(entry.startTime),
            durationMs: round(entry.duration),
          })
        }
      })
      state.observer.observe({ entryTypes: ['longtask'] })
    } catch {
      state.observer = null
    }
  })
  const nodeStart = performance.now()
  let dispatchedMs = null
  let error = null
  try {
    await input.setInputFiles(payload)
    dispatchedMs = round(performance.now() - nodeStart)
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
    // X6 can enqueue follow-up renderer jobs; require two quiet animation frames.
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    )
  } catch (caught) {
    error = caught instanceof Error ? caught.message : String(caught)
  }
  const browserElapsedMs = await page.evaluate(() => {
    const round = (value, digits = 2) => Number(value.toFixed(digits))
    const state = window.__elecanvsBenchmark
    state?.observer?.disconnect()
    const memory = performance.memory
    const host = document.querySelector('.canvas-host')
    const end = performance.now()
    return {
      renderMs: round(end - state.start),
      observedAtMs: round(end),
      dom: {
        totalPageNodes: document.querySelectorAll('*').length,
        canvasNodes: host?.querySelectorAll('*').length ?? 0,
        x6Nodes: host?.querySelectorAll('.x6-node[data-cell-id]').length ?? 0,
        x6Edges: host?.querySelectorAll('.x6-edge[data-cell-id]').length ?? 0,
        cellsWithDataId: host?.querySelectorAll('[data-cell-id]').length ?? 0,
        x6Ports: host?.querySelectorAll('.x6-port').length ?? 0,
        svgElements: host?.querySelectorAll('svg *').length ?? 0,
        images: host?.querySelectorAll('image').length ?? 0,
      },
      longTasks: state?.longTasks ?? [],
      jsHeap: memory
        ? {
            usedMB: round(memory.usedJSHeapSize / 1024 / 1024),
            totalMB: round(memory.totalJSHeapSize / 1024 / 1024),
            limitMB: round(memory.jsHeapSizeLimit / 1024 / 1024),
          }
        : null,
      title: document.title,
      importStatus: document.querySelector('.statusbar')?.textContent ?? null,
    }
  })
  const longTasks = browserElapsedMs.longTasks.filter((task) => task.startMs >= 0)
  const success =
    !error &&
    browserElapsedMs.dom.x6Nodes === expectedNodes &&
    browserElapsedMs.dom.x6Edges === expectedEdges
  return {
    run: 0,
    timestamp: new Date().toISOString(),
    success,
    renderMs: browserElapsedMs.renderMs,
    nodeProtocolElapsedMs: round(performance.now() - nodeStart),
    inputDispatchMs: dispatchedMs,
    expectedNodes,
    expectedEdges,
    ...browserElapsedMs,
    longestLongTaskMs: longTasks.length ? Math.max(...longTasks.map((task) => task.durationMs)) : 0,
    error,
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
    const browserVersion = browser.version()
    console.log(
      `Chrome ${browserVersion} · Node ${process.version} · ${baseUrl} · ${options.headed ? 'headed' : 'headless'}`,
    )

    for (const target of options.sizes) {
      const doc = buildDocument(target)
      const validation = validateDocumentSchema(doc)
      if (!validation.valid) {
        throw new Error(
          `Synthetic document failed schema validation: ${JSON.stringify(validation.issues)}`,
        )
      }
      const jsonBytes = Buffer.byteLength(JSON.stringify(doc))
      const row = {
        target,
        items: doc.devices.length + doc.wires.length,
        devices: doc.devices.length,
        wires: doc.wires.length,
        expectedX6Nodes: doc.devices.length * 3,
        expectedX6Edges: doc.wires.length,
        replicas: Math.ceil(target / ITEMS_PER_REPLICA),
        schemaValid: validation.valid,
        jsonKB: round(jsonBytes / 1024, 1),
        samples: [],
      }
      for (let run = 1; run <= options.runs; run += 1) {
        let editor = null
        try {
          editor = await openEditorPage(browser, baseUrl, options.timeoutMs)
          const input = await selectImportPanel(editor.page)
          const sample = await measureImport(editor.page, input, doc, options.timeoutMs)
          sample.run = run
          sample.consoleErrors = editor.errors
          row.samples.push(sample)
          console.log(
            `${target} items · run ${run}/${options.runs} · ${sample.success ? 'OK' : 'FAIL'} · ${sample.renderMs} ms · ${sample.dom.x6Nodes} nodes · ${sample.dom.x6Edges} edges${sample.error ? ` · ${sample.error.split('\n')[0]}` : ''}`,
          )
        } catch (caught) {
          const message = caught instanceof Error ? caught.message : String(caught)
          row.samples.push({
            run,
            timestamp: new Date().toISOString(),
            success: false,
            renderMs: null,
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
      benchmark: 'X6 whole-drawing DOM rendering via editor UI import',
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
      options: {
        sizes: options.sizes,
        runs: options.runs,
        timeoutMs: options.timeoutMs,
        build: options.build,
      },
      method: {
        source: 'SAMPLE_CABINET_WIRING replicated exactly as packages/editor/scripts/benchmark.mjs',
        itemsPerReplica: ITEMS_PER_REPLICA,
        itemDefinition: 'devices + wires',
        timerStart:
          'Immediately before input[type=file].setInputFiles() dispatches the in-memory JSON file',
        timerEnd:
          'After exact .x6-node and .x6-edge DOM counts plus two requestAnimationFrame callbacks',
        domNodeDefinition:
          'All descendant elements inside .canvas-host; X6 creates 3 nodes per device (device, tag label, name label) and 1 edge per wire',
        isolation:
          'Fresh browser context and page per run; initial cabinet sample loads before timing',
        limitations: [
          'Headless system Chrome on this machine; not a cross-browser guarantee',
          'UI import includes file reading, JSON parse, IR validation, React state updates, ERC and X6 rendering',
          'Synthetic replicated cabinet topology is not representative of every real project',
          'performance.memory and longtask availability depends on browser build and flags',
        ],
      },
      success: rows.every((row) => row.summary.failedRuns === 0),
      rows,
    }
    await writeFile(options.output, `${JSON.stringify(report, null, 2)}\n`)
    console.log('\n目标图元  设备/导线  DOM节点  DOM边  中位ms    最小ms    最大ms    长任务数中位')
    for (const row of rows) {
      const s = row.summary
      console.log(
        `${String(row.target).padStart(6)}  ${String(row.devices).padStart(4)}/${String(row.wires).padEnd(5)}  ${String(s.domNodesMedian ?? '-').padStart(6)}  ${String(row.wires).padStart(5)}  ${String(s.renderMedianMs ?? '-').padStart(8)}  ${String(s.renderMinMs ?? '-').padStart(8)}  ${String(s.renderMaxMs ?? '-').padStart(8)}  ${String(s.longTaskCountMedian ?? '-').padStart(8)}`,
      )
    }
    console.log(`\nRaw result: ${options.output}`)
    return report.success ? 0 : 1
  } finally {
    await browser?.close().catch(() => {})
    await stopPreview(preview?.child)
  }
}

main()
  .then((code) => {
    process.exitCode = code
  })
  .catch((error) => {
    console.error(error.stack ?? error)
    process.exitCode = 1
  })
