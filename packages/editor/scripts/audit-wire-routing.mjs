#!/usr/bin/env node
/**
 * Per-symbol wire routing audit (逐元件连线走线审计).
 *
 * Drives the real X6 graph through `harness.html` (testHarness.tsx) and, for
 * every symbol in @elecanvs/symbols, connects a pair of identical devices with
 * every enabled port-to-port wire in five relative layouts (`right`, `left`,
 * `below`, `above`, `diagonal`). Each routed polyline is measured for:
 *   - bend count (弯折数)
 *   - exit/entry direction vs. the port side (出线/进线是否朝外/朝内)
 *   - body crossing (导线穿过元件本体)
 *   - diagonal segments (非正交线段)
 *   - detour ratio vs. anchor manhattan distance (绕行比)
 *   - expected straight / two-bend route for facing port pairs
 *   - manhattan native router failure (console.warn; now served by the
 *     obstacle-aware orthogonal fallback in wireRouter.ts)
 *
 * Usage:
 *   node packages/editor/scripts/audit-wire-routing.mjs \
 *     --base-url http://127.0.0.1:4173 \
 *     --json docs/audit/wire-routing.json \
 *     --md docs/audit/wire-routing.md \
 *     [--only resistor,plc_di] [--positions right,left,below,above,diagonal] \
 *     [--gap 160] [--max-wires 160] [--assert] [--headed]
 *
 * Requires a built editor preview (harness.html) serving the current worktree.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { chromium } from '@playwright/test'
import { EXTENSION_SYMBOL_PACKS, SYMBOL_LIBRARY, createSymbolRegistry } from '@elecanvs/symbols'

const OUTWARD = {
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
  top: { x: 0, y: -1 },
  bottom: { x: 0, y: 1 },
}
const OPPOSITE = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' }

function parseArgs(argv) {
  const args = {
    baseUrl: 'http://127.0.0.1:4173',
    json: null,
    md: null,
    only: null,
    positions: ['right', 'left', 'below', 'above', 'diagonal'],
    gap: 160,
    maxWires: 160,
    timeoutMs: 30000,
    assert: false,
    headed: false,
  }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    const next = () => {
      i += 1
      if (i >= argv.length) throw new Error(`Missing value for ${arg}`)
      return argv[i]
    }
    switch (arg) {
      case '--base-url':
        args.baseUrl = next().replace(/\/+$/, '')
        break
      case '--json':
        args.json = next()
        break
      case '--md':
        args.md = next()
        break
      case '--only':
        args.only = next()
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
        break
      case '--positions':
        args.positions = next()
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
        break
      case '--gap':
        args.gap = Number(next())
        break
      case '--max-wires':
        args.maxWires = Number(next())
        break
      case '--timeout-ms':
        args.timeoutMs = Number(next())
        break
      case '--assert':
        args.assert = true
        break
      case '--headed':
        args.headed = true
        break
      case '--help':
        console.log(
          'Usage: node audit-wire-routing.mjs [--base-url URL] [--json FILE] [--md FILE] [--only a,b] [--positions right,left,below,above,diagonal] [--gap 160] [--max-wires 160] [--assert] [--headed]',
        )
        process.exit(0)
        break
      default:
        throw new Error(`Unknown argument: ${arg}`)
    }
  }
  return args
}

const args = parseArgs(process.argv.slice(2))

/** All built-in + default-extension-pack symbols. */
function listSymbols() {
  const symbols = []
  for (const sym of SYMBOL_LIBRARY) symbols.push({ symbol: sym, pack: 'built-in' })
  for (const pack of EXTENSION_SYMBOL_PACKS) {
    for (const sym of pack.symbols) symbols.push({ symbol: sym, pack: pack.id })
  }
  if (args.only) {
    const wanted = new Set(args.only)
    return symbols.filter((entry) => wanted.has(entry.symbol.id))
  }
  return symbols
}

function blankDocument(id, title) {
  return {
    schemaVersion: '0.1.0',
    id,
    title,
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    metadata: {
      author: '',
      project: '',
      revision: 'v0.1',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
    sheets: [{ id: 'S1', name: '主图纸', folioNumber: '01' }],
    devices: [],
    wires: [],
    nets: [],
    harnesses: [],
    groups: [],
    references: [],
    powerBuses: [],
  }
}

function offsetForPosition(position, width, height, gap) {
  switch (position) {
    case 'right':
      return { dx: width + gap, dy: 0 }
    case 'left':
      return { dx: -(width + gap), dy: 0 }
    case 'below':
      return { dx: 0, dy: height + gap }
    case 'above':
      return { dx: 0, dy: -(height + gap) }
    case 'diagonal':
      return { dx: width + gap, dy: height + gap }
    default:
      throw new Error(`Unknown position: ${position}`)
  }
}

function buildDevices(registry, symbol, position, gap) {
  const a = registry.instantiateDevice(symbol.id, 1, 0, 0, 'zh')
  const b = registry.instantiateDevice(symbol.id, 2, 0, 0, 'zh')
  a.id = `A_${symbol.id}`
  b.id = `B_${symbol.id}`
  const { dx, dy } = offsetForPosition(position, a.width, a.height, gap)
  a.x = 0
  a.y = 0
  b.x = dx
  b.y = dy
  return { a, b }
}

function directionOf(a, b) {
  const dx = b.x - a.x
  const dy = b.y - a.y
  if (Math.abs(dx) <= 0.01 && Math.abs(dy) <= 0.01) return null
  if (Math.abs(dy) <= 0.01) return dx > 0 ? 'right' : 'left'
  if (Math.abs(dx) <= 0.01) return dy > 0 ? 'down' : 'up'
  return 'diagonal'
}

function vecOf(direction) {
  switch (direction) {
    case 'right':
      return { x: 1, y: 0 }
    case 'left':
      return { x: -1, y: 0 }
    case 'down':
      return { x: 0, y: 1 }
    case 'up':
      return { x: 0, y: -1 }
    default:
      return null
  }
}

function dedupe(points) {
  const out = []
  for (const p of points) {
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) continue
    const last = out[out.length - 1]
    if (last && Math.abs(last.x - p.x) <= 0.01 && Math.abs(last.y - p.y) <= 0.01) continue
    out.push({ x: p.x, y: p.y })
  }
  return out
}

function routePolyline(route) {
  const points = []
  const start = route.sourcePoint ?? route.sourceAnchor
  if (start) points.push(start)
  for (const p of route.routePoints ?? []) points.push(p)
  const end = route.targetPoint ?? route.targetAnchor
  if (end) points.push(end)
  return dedupe(points)
}

function segmentCrossesInterior(a, b, box, eps = 0.5) {
  const left = box.x + eps
  const right = box.x + box.width - eps
  const top = box.y + eps
  const bottom = box.y + box.height - eps
  if (left >= right || top >= bottom) return false
  const minX = Math.min(a.x, b.x)
  const maxX = Math.max(a.x, b.x)
  const minY = Math.min(a.y, b.y)
  const maxY = Math.max(a.y, b.y)
  if (Math.abs(a.y - b.y) <= 0.01) {
    // horizontal segment
    return a.y > top && a.y < bottom && maxX > left && minX < right
  }
  if (Math.abs(a.x - b.x) <= 0.01) {
    // vertical segment
    return a.x > left && a.x < right && maxY > top && minY < bottom
  }
  // diagonal segment: sample midpoints
  for (let t = 0.05; t < 1; t += 0.05) {
    const x = a.x + (b.x - a.x) * t
    const y = a.y + (b.y - a.y) * t
    if (x > left && x < right && y > top && y < bottom) return true
  }
  return false
}

function classifyExit(direction, side) {
  const outward = OUTWARD[side]
  const vec = vecOf(direction)
  if (!vec || !outward) return 'unknown'
  const dot = vec.x * outward.x + vec.y * outward.y
  if (dot > 0) return 'outward'
  if (dot < 0) return 'inward'
  return 'sideways'
}

/** Entry is correct when the wire approaches the port from outside (against the outward normal). */
function classifyEntry(direction, side) {
  const outward = OUTWARD[side]
  const vec = vecOf(direction)
  if (!vec || !outward) return 'unknown'
  const dot = vec.x * outward.x + vec.y * outward.y
  if (dot < 0) return 'outward'
  if (dot > 0) return 'inward'
  return 'sideways'
}

function facingInfo(sourcePort, targetPort, sourceAnchor, targetAnchor) {
  const sSide = sourcePort.side
  const tSide = targetPort.side
  const sOut = OUTWARD[sSide]
  const tOut = OUTWARD[tSide]
  if (!sOut || !tOut) return { facing: false, expectedBends: null }
  const vx = targetAnchor.x - sourceAnchor.x
  const vy = targetAnchor.y - sourceAnchor.y
  const sDot = sOut.x * vx + sOut.y * vy
  const tDot = tOut.x * -vx + tOut.y * -vy
  if (sDot <= 0.01 || tDot <= 0.01) return { facing: false, expectedBends: null }
  const horizontal = sOut.y === 0
  const aligned = horizontal
    ? Math.abs(sourceAnchor.y - targetAnchor.y) <= 0.51
    : Math.abs(sourceAnchor.x - targetAnchor.x) <= 0.51
  return { facing: true, aligned, expectedBends: aligned ? 0 : 2 }
}

function measureWire({ wire, route, sourcePort, targetPort, boxA, boxB }) {
  const points = routePolyline(route)
  const segments = []
  for (let i = 0; i < points.length - 1; i += 1) {
    const from = points[i]
    const to = points[i + 1]
    const direction = directionOf(from, to)
    if (!direction) continue
    segments.push({
      from,
      to,
      direction,
      length: Math.abs(to.x - from.x) + Math.abs(to.y - from.y),
    })
  }
  const dirs = segments.map((s) => s.direction)
  let bends = 0
  let uturns = 0
  for (let i = 1; i < dirs.length; i += 1) {
    if (dirs[i] !== dirs[i - 1]) bends += 1
    if (dirs[i] !== 'diagonal' && dirs[i - 1] !== 'diagonal') {
      if (dirs[i] !== dirs[i - 1] && dirs[i] !== OPPOSITE[dirs[i - 1]]) {
        // 90-degree turn: bends already counted
      }
      if (dirs[i] === oppositeDirection(dirs[i - 1])) uturns += 1
    }
  }
  const diagonalSegments = dirs.filter((d) => d === 'diagonal').length
  const exitDirection = dirs[0] ?? null
  const entryDirection = dirs[dirs.length - 1] ?? null
  const exitRelation = exitDirection ? classifyExit(exitDirection, sourcePort.side) : 'unknown'
  const entryRelation = entryDirection ? classifyEntry(entryDirection, targetPort.side) : 'unknown'

  let length = 0
  for (const s of segments) length += s.length
  const sourceAnchor = route.sourceAnchor ?? points[0]
  const targetAnchor = route.targetAnchor ?? points[points.length - 1]
  const manhattan =
    sourceAnchor && targetAnchor
      ? Math.abs(targetAnchor.x - sourceAnchor.x) + Math.abs(targetAnchor.y - sourceAnchor.y)
      : 0
  const detour = manhattan > 0.01 ? length / manhattan : 1

  const crossed = []
  for (const [label, box] of [
    ['A', boxA],
    ['B', boxB],
  ]) {
    if (segments.some((s) => segmentCrossesInterior(s.from, s.to, box))) crossed.push(label)
  }

  const facing =
    sourceAnchor && targetAnchor
      ? facingInfo(sourcePort, targetPort, sourceAnchor, targetAnchor)
      : { facing: false, expectedBends: null }

  let deviation = 0
  if (facing.facing && facing.aligned) {
    const horizontal = OUTWARD[sourcePort.side].y === 0
    for (const p of points) {
      const dev = horizontal ? Math.abs(p.y - sourceAnchor.y) : Math.abs(p.x - sourceAnchor.x)
      if (dev > deviation) deviation = dev
    }
  }

  const flags = []
  if (exitRelation === 'inward' || entryRelation === 'inward') flags.push('inward')
  if (exitRelation === 'sideways' || entryRelation === 'sideways') flags.push('sideways')
  if (crossed.length > 0) flags.push('bodyCross')
  if (diagonalSegments > 0) flags.push('diagonal')
  if (uturns > 0) flags.push('uturn')
  if (facing.facing && facing.aligned && (bends > 0 || deviation > 0.75)) flags.push('notStraight')
  if (facing.facing && !facing.aligned && bends > 2) flags.push('excessBends')
  if (detour > 2.5) flags.push('longDetour')

  return {
    id: wire.id,
    from: `${wire.source.deviceId}.${wire.source.portId}`,
    to: `${wire.target.deviceId}.${wire.target.portId}`,
    fromSide: sourcePort.side,
    toSide: targetPort.side,
    bends,
    uturns,
    diagonalSegments,
    exitRelation,
    entryRelation,
    exitDirection,
    entryDirection,
    length: round(length),
    manhattan: round(manhattan),
    detour: round(detour),
    deviation: round(deviation),
    crossed,
    facing: facing.facing,
    aligned: Boolean(facing.aligned),
    expectedBends: facing.expectedBends,
    flags,
    points: points.map((p) => [round(p.x), round(p.y)]),
  }
}

function oppositeDirection(direction) {
  switch (direction) {
    case 'left':
      return 'right'
    case 'right':
      return 'left'
    case 'up':
      return 'down'
    case 'down':
      return 'up'
    default:
      return null
  }
}

function round(value, digits = 2) {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

function emptyStats() {
  return {
    wires: 0,
    bends: { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0, '5+': 0 },
    maxBends: 0,
    sumBends: 0,
    inward: 0,
    sideways: 0,
    bodyCross: 0,
    diagonal: 0,
    uturn: 0,
    notStraight: 0,
    excessBends: 0,
    longDetour: 0,
    fallbackWarnings: 0,
    maxDetour: 0,
    sumDetour: 0,
    straightPairs: 0,
    straightPairsWired: 0,
  }
}

function addWire(stats, wire, chunkFallback) {
  stats.wires += 1
  const bucket = wire.bends >= 5 ? '5+' : String(wire.bends)
  stats.bends[bucket] = (stats.bends[bucket] ?? 0) + 1
  stats.maxBends = Math.max(stats.maxBends, wire.bends)
  stats.sumBends += wire.bends
  stats.sumDetour += wire.detour
  stats.maxDetour = Math.max(stats.maxDetour, wire.detour)
  if (wire.flags.includes('inward')) stats.inward += 1
  if (wire.flags.includes('sideways')) stats.sideways += 1
  if (wire.flags.includes('bodyCross')) stats.bodyCross += 1
  if (wire.flags.includes('diagonal')) stats.diagonal += 1
  if (wire.flags.includes('uturn')) stats.uturn += 1
  if (wire.flags.includes('notStraight')) stats.notStraight += 1
  if (wire.flags.includes('excessBends')) stats.excessBends += 1
  if (wire.flags.includes('longDetour')) stats.longDetour += 1
  if (wire.expectedBends === 0) stats.straightPairs += 1
  if (wire.expectedBends === 0 && !wire.flags.includes('notStraight')) stats.straightPairsWired += 1
  if (chunkFallback) stats.fallbackWarnings += 1
}

function finalizeStats(stats) {
  return {
    ...stats,
    avgBends: stats.wires ? round(stats.sumBends / stats.wires) : 0,
    avgDetour: stats.wires ? round(stats.sumDetour / stats.wires) : 0,
    maxDetour: round(stats.maxDetour),
    issueCount:
      stats.inward +
      stats.sideways +
      stats.bodyCross +
      stats.diagonal +
      stats.uturn +
      stats.notStraight +
      stats.excessBends +
      stats.longDetour,
  }
}

async function installFallbackCounter(page) {
  await page.addInitScript(() => {
    const state = { count: 0 }
    window.__manhattanFallbacks = state
    const original = console.warn
    console.warn = (...messages) => {
      if (
        messages.some(
          (message) =>
            typeof message === 'string' &&
            message.includes('Unable to execute manhattan algorithm'),
        )
      ) {
        state.count += 1
      }
      return original.apply(console, messages)
    }
  })
}

async function waitForHarness(page) {
  await page.goto(`${args.baseUrl}/harness.html`, { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(
    () => Boolean(window.__elecanvsHarness && window.__elecanvsHarness.routes),
    undefined,
    { timeout: 30000 },
  )
}

async function renderChunk(page, doc, expectedWireIds) {
  return page.evaluate(
    async ({ nextDoc, expectedWireIds, timeoutMs }) => {
      const api = window.__elecanvsHarness
      const fallbackState = window.__manhattanFallbacks
      const beforeFallback = fallbackState?.count ?? 0
      const beforeSync = api.syncCount()
      api.render(nextDoc, { lod: 'full' })
      const deadline = performance.now() + timeoutMs
      while (true) {
        const routes = api.routes()
        const byId = new Map(routes.map((route) => [route.id, route]))
        const ready = expectedWireIds.every((id) => {
          const route = byId.get(id)
          return route && Array.isArray(route.routePoints) && route.sourcePoint && route.targetPoint
        })
        if (api.syncCount() > beforeSync && ready) {
          return {
            routes: routes.filter((route) => expectedWireIds.includes(route.id)),
            devices: api.devices(),
            fallback: (fallbackState?.count ?? 0) - beforeFallback,
            timedOut: false,
          }
        }
        if (performance.now() > deadline) {
          return {
            routes: routes.filter((route) => expectedWireIds.includes(route.id)),
            devices: api.devices(),
            fallback: (fallbackState?.count ?? 0) - beforeFallback,
            timedOut: true,
            missing: expectedWireIds.filter((id) => {
              const route = byId.get(id)
              return !(
                route &&
                Array.isArray(route.routePoints) &&
                route.sourcePoint &&
                route.targetPoint
              )
            }),
          }
        }
        await new Promise((resolve) => requestAnimationFrame(resolve))
      }
    },
    { nextDoc: doc, expectedWireIds, timeoutMs: args.timeoutMs },
  )
}

/**
 * X6's manhattan router logs a console warning when it gives up and falls back
 * to orth, but the warning does not say which edge failed. Re-render subsets of
 * the chunk (binary search) to attribute the fallback to the exact wires.
 */
async function findFallbackWireIds(page, doc, wires) {
  const failing = new Set()
  async function search(subset) {
    if (subset.length === 0) return
    if (subset.length === 1) {
      failing.add(subset[0].id)
      return
    }
    const mid = Math.ceil(subset.length / 2)
    for (const part of [subset.slice(0, mid), subset.slice(mid)]) {
      if (part.length === 0) continue
      // Rendering a subset of the previous graph leaves unchanged edges untouched
      // (no re-route, no warning). Clear the wires first so every edge in the
      // subset is created fresh and routed again.
      await renderChunk(page, { ...doc, wires: [] }, [])
      const partDoc = { ...doc, wires: part }
      const result = await renderChunk(
        page,
        partDoc,
        part.map((wire) => wire.id),
      )
      if (result.fallback > 0) await search(part)
    }
  }
  // Start from a clean graph as well.
  await renderChunk(page, { ...doc, wires: [] }, [])
  await search(wires)
  return failing
}

async function main() {
  const registry = createSymbolRegistry()
  // Extension-pack symbols live outside SYMBOL_MAP; register them as custom
  // symbols so instantiateDevice() can build devices for every library symbol.
  for (const pack of EXTENSION_SYMBOL_PACKS) {
    for (const sym of pack.symbols) registry.register(sym)
  }
  const entries = listSymbols()
  if (entries.length === 0) throw new Error('No symbols matched')

  const browser = await chromium.launch({ headless: !args.headed })
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  const pageErrors = []
  page.on('pageerror', (error) => pageErrors.push(error.message))
  await installFallbackCounter(page)
  await waitForHarness(page)

  const startedAt = new Date()
  const symbolReports = []
  const allWires = []
  const skipped = []

  try {
    for (const entry of entries) {
      const symbol = entry.symbol
      const enabledPorts = symbol.ports.filter((port) => !port.disabled)
      if (enabledPorts.length === 0) {
        skipped.push({ symbolId: symbol.id, name: symbol.name, reason: 'no enabled ports' })
        continue
      }
      const report = {
        symbolId: symbol.id,
        name: symbol.name,
        nameEn: symbol.nameEn ?? symbol.name,
        pack: entry.pack,
        width: symbol.width,
        height: symbol.height,
        portCount: enabledPorts.length,
        ports: enabledPorts.map((port) => ({ id: port.id, side: port.side, offset: port.offset })),
        scenarios: {},
        stats: emptyStats(),
      }

      for (const position of args.positions) {
        const { a, b } = buildDevices(registry, symbol, position, args.gap)
        const boxA = { x: a.x, y: a.y, width: a.width, height: a.height }
        const boxB = { x: b.x, y: b.y, width: b.width, height: b.height }
        const scenarioStats = emptyStats()
        const scenarioWires = []
        const pairs = []
        for (const sourcePort of enabledPorts) {
          for (const targetPort of enabledPorts) {
            pairs.push({ sourcePort, targetPort })
          }
        }
        for (let offset = 0; offset < pairs.length; offset += args.maxWires) {
          const chunk = pairs.slice(offset, offset + args.maxWires)
          const wires = chunk.map(({ sourcePort, targetPort }, index) => ({
            id: `w_${symbol.id}_${position}_${offset + index}`,
            label: '',
            source: { deviceId: a.id, portId: sourcePort.id },
            target: { deviceId: b.id, portId: targetPort.id },
            signalType: 'dc_control',
          }))
          const doc = blankDocument(
            `audit_${symbol.id}_${position}_${offset}`,
            `${symbol.id} ${position}`,
          )
          doc.devices = [a, b]
          doc.wires = wires
          const expectedIds = wires.map((wire) => wire.id)
          const result = await renderChunk(page, doc, expectedIds)
          if (result.timedOut) {
            console.warn(
              `[warn] ${symbol.id} ${position} chunk ${offset}: render timed out (${result.missing?.length ?? 0} routes missing)`,
            )
          }
          const routesById = new Map(result.routes.map((route) => [route.id, route]))
          const fallbackWireIds =
            result.fallback > 0 ? await findFallbackWireIds(page, doc, wires) : new Set()
          for (let i = 0; i < chunk.length; i += 1) {
            const { sourcePort, targetPort } = chunk[i]
            const wire = wires[i]
            const route = routesById.get(wire.id)
            if (!route) continue
            const measured = measureWire({
              wire,
              route,
              sourcePort,
              targetPort,
              boxA,
              boxB,
            })
            measured.symbolId = symbol.id
            measured.scenario = position
            const wireFallback = fallbackWireIds.has(wire.id)
            measured.fallback = wireFallback
            if (wireFallback) measured.flags.push('fallback')
            addWire(scenarioStats, measured, wireFallback)
            addWire(report.stats, measured, wireFallback)
            scenarioWires.push(measured)
            allWires.push(measured)
          }
        }
        report.scenarios[position] = {
          stats: finalizeStats(scenarioStats),
          wires: scenarioWires,
        }
      }
      report.stats = finalizeStats(report.stats)
      // keep only the most interesting wires in the report (all wires stay in JSON)
      report.worstWires = [...allWires]
        .filter((w) => w.symbolId === symbol.id)
        .sort((x, y) => scoreWire(y) - scoreWire(x))
        .slice(0, 5)
      symbolReports.push(report)
      const stats = report.stats
      console.log(
        `[audit] ${symbol.id.padEnd(28)} ports=${String(report.portCount).padStart(2)} wires=${String(stats.wires).padStart(3)} bends=${stats.avgBends} inward=${stats.inward} sideways=${stats.sideways} cross=${stats.bodyCross} notStraight=${stats.notStraight} excess=${stats.excessBends} fallback=${stats.fallbackWarnings}`,
      )
    }
  } finally {
    await browser.close().catch(() => {})
  }

  const total = finalizeStats(
    symbolReports.reduce((acc, report) => {
      for (const key of [
        'wires',
        'inward',
        'sideways',
        'bodyCross',
        'diagonal',
        'uturn',
        'notStraight',
        'excessBends',
        'longDetour',
        'fallbackWarnings',
        'straightPairs',
        'straightPairsWired',
      ]) {
        acc[key] += report.stats[key]
      }
      acc.maxBends = Math.max(acc.maxBends, report.stats.maxBends)
      acc.sumBends += report.stats.sumBends
      acc.sumDetour += report.stats.sumDetour
      acc.maxDetour = Math.max(acc.maxDetour, report.stats.maxDetour)
      for (const [bucket, count] of Object.entries(report.stats.bends)) {
        acc.bends[bucket] = (acc.bends[bucket] ?? 0) + count
      }
      return acc
    }, emptyStats()),
  )

  const result = {
    generatedAt: startedAt.toISOString(),
    baseUrl: args.baseUrl,
    gap: args.gap,
    maxWiresPerRender: args.maxWires,
    positions: args.positions,
    symbolsAudited: symbolReports.length,
    skipped,
    total,
    pageErrors,
    symbols: symbolReports,
    wires: allWires,
  }

  if (args.json) {
    const out = resolve(args.json)
    mkdirSync(dirname(out), { recursive: true })
    writeFileSync(out, JSON.stringify(result, null, 2))
    console.log(`[audit] JSON → ${out}`)
  }
  if (args.md) {
    const out = resolve(args.md)
    mkdirSync(dirname(out), { recursive: true })
    writeFileSync(out, renderMarkdown(result))
    console.log(`[audit] Markdown → ${out}`)
  }

  console.log(
    `[audit] done: ${result.symbolsAudited} symbols, ${total.wires} wires, bends 0/1/2/3/4+/5+=${total.bends[0]}/${total.bends[1]}/${total.bends[2]}/${total.bends[3]}/${total.bends[4]}/${total.bends['5+']}, inward=${total.inward}, sideways=${total.sideways}, bodyCross=${total.bodyCross}, diagonal=${total.diagonal}, notStraight=${total.notStraight}, excessBends=${total.excessBends}, fallback=${total.fallbackWarnings}`,
  )

  if (args.assert) {
    const failures = []
    for (const key of [
      'inward',
      'sideways',
      'bodyCross',
      'diagonal',
      'uturn',
      'notStraight',
      'excessBends',
      'longDetour',
    ]) {
      if (total[key] > 0) failures.push(`${key}=${total[key]}`)
    }
    // A native manhattan failure is not a defect by itself: the obstacle-aware
    // fallback router in wireRouter.ts takes over and its output is checked by
    // the metrics above.
    if (pageErrors.length > 0) failures.push(`pageErrors=${pageErrors.length}`)
    if (failures.length > 0) {
      console.error(`[audit] ASSERT FAILED: ${failures.join(', ')}`)
      process.exitCode = 1
    }
  }
}

function scoreWire(wire) {
  let score = wire.bends * 2 + Math.max(0, wire.detour - 1) * 10
  if (wire.flags.includes('inward')) score += 50
  if (wire.flags.includes('sideways')) score += 20
  if (wire.flags.includes('bodyCross')) score += 60
  if (wire.flags.includes('diagonal')) score += 40
  if (wire.flags.includes('uturn')) score += 30
  if (wire.flags.includes('notStraight')) score += 25
  if (wire.flags.includes('excessBends')) score += 15
  if (wire.flags.includes('longDetour')) score += 10
  if (wire.flags.includes('fallback')) score += 5
  return score
}

function renderMarkdown(result) {
  const t = result.total
  const lines = []
  lines.push('# 逐元件连线走线审计报告')
  lines.push('')
  lines.push(`- 生成时间：${result.generatedAt}`)
  lines.push(
    `- 审计入口：${result.baseUrl}/harness.html（真实 X6 图引擎，manhattan 路由 padding=2、step=16）`,
  )
  const positionLabels = { right: '右', left: '左', below: '下', above: '上', diagonal: '右下' }
  lines.push(
    `- 场景：每个符号取同型 A/B 两元件，B 位于 A 的 ${result.positions.map((p) => positionLabels[p] ?? p).join(' / ')}（间距 ${result.gap}px），把 A 的每个可用端口与 B 的每个可用端口逐一连线`,
  )
  lines.push(`- 符号：参与 ${result.symbolsAudited} 个，跳过 ${result.skipped.length} 个（无端口）`)
  lines.push(`- 连线总数：${t.wires}（每批 ≤ ${result.maxWiresPerRender} 条，保持 manhattan 路由）`)
  lines.push('')
  lines.push('## 总览')
  lines.push('')
  lines.push('| 指标 | 数量 |')
  lines.push('| --- | ---: |')
  lines.push(`| 连线总数 | ${t.wires} |`)
  lines.push(`| 0 折（直连） | ${t.bends[0]} |`)
  lines.push(`| 1 折 | ${t.bends[1]} |`)
  lines.push(`| 2 折 | ${t.bends[2]} |`)
  lines.push(`| 3 折 | ${t.bends[3]} |`)
  lines.push(`| 4 折 | ${t.bends[4]} |`)
  lines.push(`| 5+ 折 | ${t.bends['5+']} |`)
  lines.push(`| 最大折数 | ${t.maxBends} |`)
  lines.push(`| 平均折数 | ${t.avgBends} |`)
  lines.push(`| 出/入线朝内（inward） | ${t.inward} |`)
  lines.push(`| 出/入线侧滑（sideways） | ${t.sideways} |`)
  lines.push(`| 穿越元件本体 | ${t.bodyCross} |`)
  lines.push(`| 对角线段 | ${t.diagonal} |`)
  lines.push(`| 掉头（uturn） | ${t.uturn} |`)
  lines.push(`| 朝向相对且对齐但未直连 | ${t.notStraight} |`)
  lines.push(`| 朝向相对但超过 2 折 | ${t.excessBends} |`)
  lines.push(`| 长绕行（绕行比 > 2.5） | ${t.longDetour} |`)
  lines.push(`| manhattan 原生失败（走自定义正交回退） | ${t.fallbackWarnings} |`)
  lines.push(`| 对齐朝向对总数 / 已直连 | ${t.straightPairs} / ${t.straightPairsWired} |`)
  lines.push('')
  lines.push('## 问题最多的符号')
  lines.push('')
  lines.push('| 符号 | 名称 | 端口 | 连线 | 平均折数 | 最大折数 | 问题数 | 主要问题 |')
  lines.push('| --- | --- | ---: | ---: | ---: | ---: | ---: | --- |')
  const ranked = [...result.symbols].sort(
    (a, b) => b.stats.issueCount - a.stats.issueCount || b.stats.wires - a.stats.wires,
  )
  for (const report of ranked) {
    if (report.stats.issueCount === 0) continue
    lines.push(
      `| ${report.symbolId} | ${report.name} | ${report.portCount} | ${report.stats.wires} | ${report.stats.avgBends} | ${report.stats.maxBends} | ${report.stats.issueCount} | ${describeIssues(report.stats)} |`,
    )
  }
  if (ranked.every((r) => r.stats.issueCount === 0)) {
    lines.push('| — | 无问题 | — | — | — | — | 0 | — |')
  }
  lines.push('')
  lines.push('## 逐符号结果')
  lines.push('')
  lines.push(
    '| 符号 | 名称 | 端口 | 连线 | 0折 | 1折 | 2折 | 3折 | 4折+ | 内/侧 | 穿体 | 未直连 | 超折 | 回退 | 平均绕行比 | 判定 |',
  )
  lines.push(
    '| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |',
  )
  for (const report of [...result.symbols].sort((a, b) => a.symbolId.localeCompare(b.symbolId))) {
    const s = report.stats
    const verdict = s.issueCount === 0 ? '通过' : '有问题'
    lines.push(
      `| ${report.symbolId} | ${report.name} | ${report.portCount} | ${s.wires} | ${s.bends[0]} | ${s.bends[1]} | ${s.bends[2]} | ${s.bends[3]} | ${s.bends[4] + s.bends['5+']} | ${s.inward}/${s.sideways} | ${s.bodyCross} | ${s.notStraight} | ${s.excessBends} | ${s.fallbackWarnings} | ${s.avgDetour} | ${verdict} |`,
    )
  }
  if (result.skipped.length > 0) {
    lines.push('')
    lines.push('### 跳过的符号（无可用端口）')
    lines.push('')
    for (const item of result.skipped)
      lines.push(`- ${item.symbolId}（${item.name}）：${item.reason}`)
  }
  lines.push('')
  lines.push('## 典型问题连线（每符号最多 5 条）')
  lines.push('')
  for (const report of ranked) {
    if (report.stats.issueCount === 0) continue
    const wires = report.worstWires.filter((w) => w.flags.length > 0).slice(0, 5)
    if (wires.length === 0) continue
    lines.push(`### ${report.symbolId}（${report.name}）`)
    lines.push('')
    lines.push(
      '| 连线 | 场景 | 端口方向 | 折数 | 出/入 | 绕行比 | 穿体 | 期望折数 | 标记 | 路径点 |',
    )
    lines.push('| --- | --- | --- | ---: | --- | ---: | --- | ---: | --- | --- |')
    for (const w of wires) {
      lines.push(
        `| ${w.from} → ${w.to} | ${w.scenario} | ${w.fromSide}→${w.toSide} | ${w.bends} | ${w.exitRelation}/${w.entryRelation} | ${w.detour} | ${w.crossed.join(',') || '—'} | ${w.expectedBends ?? '—'} | ${w.flags.join(', ')} | ${w.points.map((p) => `(${p[0]},${p[1]})`).join(' → ')} |`,
      )
    }
    lines.push('')
  }
  lines.push('## 指标定义')
  lines.push('')
  lines.push('- 折数：走线折线上方向发生变化（含掉头）的次数。')
  lines.push(
    '- 出线/进线关系：相对端口所在边，首段/末段朝外（outward）、朝内（inward）或沿边（sideways）。',
  )
  lines.push('- 穿体：任一线段穿过 A 或 B 元件矩形内部。')
  lines.push(
    '- 朝向相对且对齐：A 端口朝外方向与 B 端口朝外方向相对，且两锚点在垂直于走线方向对齐（±0.51px）；此时理想走线为 0 折直线。',
  )
  lines.push('- 绕行比：走线长度 ÷ 两端锚点曼哈顿距离。')
  lines.push(
    '- 回退：X6 manhattan 原生路由失败时会输出 console.warn 并调用回退路由器；当前回退为 `wireRouter.ts` 的避障正交路由器（按批次统计，不计入问题数）。',
  )
  lines.push('')
  if (result.pageErrors.length > 0) {
    lines.push('## 页面错误')
    lines.push('')
    for (const err of result.pageErrors) lines.push(`- ${err}`)
    lines.push('')
  }
  return lines.join('\n')
}

function describeIssues(stats) {
  const parts = []
  if (stats.inward > 0) parts.push(`朝内 ${stats.inward}`)
  if (stats.sideways > 0) parts.push(`侧滑 ${stats.sideways}`)
  if (stats.bodyCross > 0) parts.push(`穿体 ${stats.bodyCross}`)
  if (stats.diagonal > 0) parts.push(`对角 ${stats.diagonal}`)
  if (stats.uturn > 0) parts.push(`掉头 ${stats.uturn}`)
  if (stats.notStraight > 0) parts.push(`未直连 ${stats.notStraight}`)
  if (stats.excessBends > 0) parts.push(`超折 ${stats.excessBends}`)
  if (stats.longDetour > 0) parts.push(`长绕行 ${stats.longDetour}`)
  return parts.join('、') || '—'
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
