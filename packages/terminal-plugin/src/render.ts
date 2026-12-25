import type { Device, DevicePort } from '@elecanvs/ir'
import {
  deriveTerminalShortingGroups,
  getTerminalKindLabel,
  getTerminalStripSpec,
  resolveTerminalStripFontSize,
} from './engine.js'
import type {
  SimpleTerminalKind,
  TerminalShortingGroup,
  TerminalStripView,
  TerminalUnitView,
} from './types.js'

function esc(s: string | undefined): string {
  return (s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

const KIND_PALETTE: Record<
  SimpleTerminalKind,
  { stroke: string; fill: string; header: string; sub: string }
> = {
  feed_through: { stroke: '#475569', fill: '#f8fafc', header: '#1e293b', sub: '#cbd5e1' },
  test: { stroke: '#d97706', fill: '#fef3c7', header: '#b45309', sub: '#fde68a' },
  ground: { stroke: '#15803d', fill: '#dcfce7', header: '#15803d', sub: '#bbf7d0' },
}

interface CanvasUnitGroup {
  number: string
  internals: DevicePort[]
  externals: DevicePort[]
}

function groupCanvasPorts(ports: DevicePort[]): CanvasUnitGroup[] {
  const order: CanvasUnitGroup[] = []
  const byNum = new Map<string, CanvasUnitGroup>()
  let fallback = 1

  for (const port of ports) {
    const rawNum =
      port.pinNumber?.trim() ||
      port.id.match(/^(.+?)[LR]\d*$/i)?.[1] ||
      port.label.match(/^(.+?)[LR]\d*$/i)?.[1] ||
      String(fallback++)
    let group = byNum.get(rawNum)
    if (!group) {
      group = { number: rawNum, internals: [], externals: [] }
      byNum.set(rawNum, group)
      order.push(group)
    }
    const isExternal =
      port.terminalSide === 'external' ||
      (!port.terminalSide &&
        (port.side === 'right' || port.side === 'bottom' || /R\d*$/i.test(port.id)))
    if (isExternal) group.externals.push(port)
    else group.internals.push(port)
  }

  return order
}

/** Shorting links are black, like a wire drawn between the shorted terminals. */
const SHORTING_LINK_COLOR = '#0f172a'

/**
 * Shorting overlay for the canvas terminal strip: one thick black wire through the middle of
 * the strip linking the terminal-number labels of the shorted units ("1 2 3" → a bold line
 * passing through labels 1, 2 and 3). The line is drawn on top of the unit wiring and the
 * covered number labels are re-drawn afterwards (see buildTerminalStripSvg), so the wire
 * appears to pass behind the labels. Several groups use parallel lanes that step slightly
 * to the right (vertical strips) or downwards (horizontal strips).
 */
function renderCanvasShortingOverlay(
  groups: TerminalShortingGroup[],
  unitCenters: Map<string, { x: number; y: number }>,
  orientation: 'vertical' | 'horizontal',
): string[] {
  const out: string[] = []
  if (groups.length === 0) return out
  const isVertical = orientation === 'vertical'
  // Every group sits on the centre line (lane 0). Only a group whose label range overlaps
  // an already placed group steps into the next lane, so independent groups such as
  // 1-2 and 3-4 all stay perfectly centred on the strip.
  const placed: { group: TerminalShortingGroup; pts: { x: number; y: number }[]; lane: number }[] =
    []
  for (const group of groups) {
    const pts = group.units
      .map((unit) => unitCenters.get(unit))
      .filter((p): p is { x: number; y: number } => p !== undefined)
      .sort((a, b) => (isVertical ? a.y - b.y : a.x - b.x))
    if (pts.length < 2) continue
    const start = isVertical ? pts[0].y : pts[0].x
    const end = isVertical ? pts[pts.length - 1].y : pts[pts.length - 1].x
    let lane = 0
    while (
      placed.some((p) => {
        if (p.lane !== lane) return false
        const pStart = isVertical ? p.pts[0].y : p.pts[0].x
        const pEnd = isVertical ? p.pts[p.pts.length - 1].y : p.pts[p.pts.length - 1].x
        return start < pEnd && pStart < end
      })
    ) {
      lane += 1
    }
    placed.push({ group, pts, lane })
  }
  for (const { group, pts, lane } of placed) {
    const offset = lane * 4.5
    const strokeW = group.units.length > 2 ? 3.2 : 2.8
    const first = pts[0]
    const last = pts[pts.length - 1]
    const line = isVertical
      ? `<line x1="${first.x + offset}" y1="${first.y}" x2="${last.x + offset}" y2="${last.y}" stroke="${SHORTING_LINK_COLOR}" stroke-width="${strokeW}" stroke-linecap="round"/>`
      : `<line x1="${first.x}" y1="${first.y + offset}" x2="${last.x}" y2="${last.y + offset}" stroke="${SHORTING_LINK_COLOR}" stroke-width="${strokeW}" stroke-linecap="round"/>`
    out.push(
      `<g class="term-short-group" data-group-id="${esc(group.groupId)}" data-units="${esc(group.units.join(','))}" data-side="${group.side}" data-kind="${group.kind}">${line}</g>`,
    )
  }
  return out
}

/**
 * Dynamically render the canvas-ready SVG for a parameterized terminal strip Device.
 * Hole circles strictly align 1:1 with each port's normalized `offset`.
 */
export function buildTerminalStripSvg(dev: Device, options?: { showShorting?: boolean }): string {
  const spec = getTerminalStripSpec(dev)
  const palette =
    dev.meta?.term_style === 'monochrome'
      ? { stroke: '#374151', fill: '#ffffff', header: '#111827', sub: '#e5e7eb' }
      : KIND_PALETTE[spec.kind]
  const width = Math.max(40, dev.width)
  const height = Math.max(40, dev.height)
  const units = groupCanvasPorts(dev.ports)
  const labelFontSize = resolveTerminalStripFontSize(spec)
  const pillH = Math.max(16, Math.round(labelFontSize * 1.45))
  const pillPadX = Math.max(10, Math.round(labelFontSize * 0.9))
  const headerFontSize = Math.min(13, Math.max(9.5, Number((labelFontSize * 0.85).toFixed(1))))
  const subtitle = `${spec.unitCount}位 · ${spec.inCount}进${spec.outCount}出`
  const unitViews: TerminalUnitView[] = units.map((u) => ({
    number: u.number,
    internalPortIds: u.internals.map((p) => p.id),
    externalPortIds: u.externals.map((p) => p.id),
    kind: 'feed_through',
    internalWires: [],
    externalWires: [],
    isSpare: false,
    bridged: false,
  }))
  // Shorting links are a selection-time aid: the editor only shows them on the terminal
  // strip the user clicked, while exports keep the default (show all groups).
  const shortingGroups =
    options?.showShorting === false ? [] : deriveTerminalShortingGroups(dev, unitViews)
  /** Unit-number label centres, filled while units are drawn; consumed by the shorting overlay. */
  const unitCenters = new Map<string, { x: number; y: number }>()
  /** Pill markup per unit (rect + number), re-drawn on top of shorting links so labels stay readable. */
  const pillLayers: string[][] = []
  const unitIndex = new Map<string, number>()
  units.forEach((u, idx) => unitIndex.set(u.number, idx))

  const lines: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="-apple-system, 'PingFang SC', 'Microsoft YaHei', sans-serif">`,
    // DIN-rail backing plate
    `<rect x="0.75" y="0.75" width="${width - 1.5}" height="${height - 1.5}" rx="4" fill="#e2e8f0" stroke="${palette.stroke}" stroke-width="1.5"/>`,
  ]

  if (spec.orientation === 'vertical') {
    const headerH = 24
    const padB = 10
    const computedRowH = Math.max(30, Math.max(spec.inCount, spec.outCount) * 18 + 10)
    const exactMatch = Math.abs(height - (headerH + units.length * computedRowH + padB)) < 1
    const rowH = exactMatch ? computedRowH : (height - headerH - padB) / Math.max(units.length, 1)

    // Header bar
    lines.push(
      `<rect x="1.5" y="1.5" width="${width - 3}" height="${headerH - 1.5}" rx="3" fill="${palette.header}"/>`,
    )
    lines.push(
      `<text x="${width / 2}" y="11" text-anchor="middle" font-size="${headerFontSize}" font-weight="700" fill="#f8fafc">${esc(dev.tag)}</text>`,
    )
    lines.push(
      `<text x="${width / 2}" y="20.5" text-anchor="middle" font-size="7.5" fill="${palette.sub}">${esc(subtitle)}</text>`,
    )

    // DIN rail center channel
    lines.push(
      `<rect x="3" y="${headerH + 1}" width="${width - 6}" height="${Math.max(4, height - headerH - padB - 1)}" fill="${palette.fill}" stroke="#cbd5e1" stroke-width="0.75"/>`,
    )

    const centerX = width / 2
    const leftHoleX = 11
    const rightHoleX = width - 11

    units.forEach((u, idx) => {
      const y0 = headerH + idx * rowH
      const y1 = y0 + rowH
      const cy = (y0 + y1) / 2
      unitCenters.set(u.number, { x: centerX, y: cy })

      if (idx > 0) {
        lines.push(
          `<line x1="3" y1="${y0.toFixed(2)}" x2="${width - 3}" y2="${y0.toFixed(2)}" stroke="${palette.stroke}" stroke-opacity="0.35" stroke-width="1"/>`,
        )
      }

      const internalYs = u.internals.map((p) => Number((p.offset * height).toFixed(2)))
      const externalYs = u.externals.map((p) => Number((p.offset * height).toFixed(2)))

      // Equipotential internal bus within this unit
      if (internalYs.length > 1) {
        const minY = Math.min(...internalYs)
        const maxY = Math.max(...internalYs)
        lines.push(
          `<line x1="${leftHoleX + 12}" y1="${minY}" x2="${leftHoleX + 12}" y2="${maxY}" stroke="${palette.stroke}" stroke-width="1.2"/>`,
        )
      }
      if (externalYs.length > 1) {
        const minY = Math.min(...externalYs)
        const maxY = Math.max(...externalYs)
        lines.push(
          `<line x1="${rightHoleX - 12}" y1="${minY}" x2="${rightHoleX - 12}" y2="${maxY}" stroke="${palette.stroke}" stroke-width="1.2"/>`,
        )
      }
      if (internalYs.length > 0 && externalYs.length > 0) {
        lines.push(
          `<line x1="${leftHoleX + 12}" y1="${cy.toFixed(2)}" x2="${rightHoleX - 12}" y2="${cy.toFixed(2)}" stroke="${palette.stroke}" stroke-width="1.2"/>`,
        )
      } else if (internalYs.length > 0) {
        lines.push(
          `<line x1="${leftHoleX + 12}" y1="${cy.toFixed(2)}" x2="${centerX}" y2="${cy.toFixed(2)}" stroke="${palette.stroke}" stroke-width="1.2"/>`,
        )
      } else if (externalYs.length > 0) {
        lines.push(
          `<line x1="${centerX}" y1="${cy.toFixed(2)}" x2="${rightHoleX - 12}" y2="${cy.toFixed(2)}" stroke="${palette.stroke}" stroke-width="1.2"/>`,
        )
      }

      // Draw internal ports
      u.internals.forEach((p, i) => {
        const py = internalYs[i]
        const px =
          p.side === 'right'
            ? rightHoleX
            : p.side === 'bottom'
              ? Number((p.offset * width).toFixed(2))
              : leftHoleX
        if (p.side === 'bottom') {
          const by = height - 8
          lines.push(
            `<line x1="${px}" y1="${height}" x2="${px}" y2="${by}" stroke="${palette.stroke}" stroke-width="1.2"/>`,
          )
          lines.push(
            `<circle cx="${px}" cy="${by}" r="3.4" fill="#ffffff" stroke="${palette.stroke}" stroke-width="1.4" data-port-id="${esc(p.id)}"/>`,
          )
        } else {
          lines.push(
            `<line x1="0" y1="${py}" x2="${px}" y2="${py}" stroke="${palette.stroke}" stroke-width="1.2"/>`,
          )
          lines.push(
            `<line x1="${px}" y1="${py}" x2="${px + 12}" y2="${py}" stroke="${palette.stroke}" stroke-width="1.2"/>`,
          )
          lines.push(
            `<circle cx="${px}" cy="${py}" r="3.6" fill="#ffffff" stroke="${palette.stroke}" stroke-width="1.4" data-port-id="${esc(p.id)}"/>`,
          )
          lines.push(
            `<line x1="${px - 1.8}" y1="${py - 1.8}" x2="${px + 1.8}" y2="${py + 1.8}" stroke="${palette.stroke}" stroke-width="0.9"/>`,
          )
        }
      })

      // Draw external ports
      u.externals.forEach((p, i) => {
        const py = externalYs[i]
        lines.push(
          `<line x1="${rightHoleX - 12}" y1="${py}" x2="${rightHoleX}" y2="${py}" stroke="${palette.stroke}" stroke-width="1.2"/>`,
        )
        lines.push(
          `<line x1="${rightHoleX}" y1="${py}" x2="${width}" y2="${py}" stroke="${palette.stroke}" stroke-width="1.2"/>`,
        )
        lines.push(
          `<circle cx="${rightHoleX}" cy="${py}" r="3.6" fill="#ffffff" stroke="${palette.stroke}" stroke-width="1.4" data-port-id="${esc(p.id)}"/>`,
        )
        lines.push(
          `<line x1="${rightHoleX - 1.8}" y1="${py - 1.8}" x2="${rightHoleX + 1.8}" y2="${py + 1.8}" stroke="${palette.stroke}" stroke-width="0.9"/>`,
        )
      })

      // Centered terminal number pill
      const badgeW = Math.max(
        24,
        Math.min(width - 28, Math.round(u.number.length * labelFontSize * 0.68 + pillPadX)),
      )
      const pillRect = `<rect x="${(centerX - badgeW / 2).toFixed(2)}" y="${(cy - pillH / 2).toFixed(2)}" width="${badgeW}" height="${pillH}" rx="3" fill="${palette.fill}" stroke="${palette.stroke}" stroke-opacity="0.35" stroke-width="0.8"/>`
      const pillText = `<text x="${centerX}" y="${(cy + labelFontSize * 0.34).toFixed(2)}" text-anchor="middle" font-size="${labelFontSize}" font-weight="700" fill="#0f172a">${esc(u.number)}</text>`
      lines.push(pillRect, pillText)
      pillLayers[idx] = [pillRect, pillText]
    })
  } else {
    const headerW = 28
    const padR = 10
    const computedColW = Math.max(36, Math.max(spec.inCount, spec.outCount) * 20 + 12)
    const exactMatch = Math.abs(width - (headerW + units.length * computedColW + padR)) < 1
    const colW = exactMatch ? computedColW : (width - headerW - padR) / Math.max(units.length, 1)

    // Left header bar
    lines.push(
      `<rect x="1.5" y="1.5" width="${headerW - 1.5}" height="${height - 3}" rx="3" fill="${palette.header}"/>`,
    )
    lines.push(
      `<text transform="translate(11.5 ${height / 2}) rotate(-90)" text-anchor="middle" font-size="${headerFontSize}" font-weight="700" fill="#f8fafc">${esc(dev.tag)}</text>`,
    )
    lines.push(
      `<text transform="translate(21.5 ${height / 2}) rotate(-90)" text-anchor="middle" font-size="7" fill="${palette.sub}">${esc(subtitle)}</text>`,
    )

    // DIN rail channel
    lines.push(
      `<rect x="${headerW + 1}" y="3" width="${Math.max(4, width - headerW - padR - 1)}" height="${height - 6}" fill="${palette.fill}" stroke="#cbd5e1" stroke-width="0.75"/>`,
    )

    const centerY = height / 2
    const topHoleY = 11
    const bottomHoleY = height - 11

    units.forEach((u, idx) => {
      const x0 = headerW + idx * colW
      const x1 = x0 + colW
      const cx = (x0 + x1) / 2
      unitCenters.set(u.number, { x: cx, y: centerY })

      if (idx > 0) {
        lines.push(
          `<line x1="${x0.toFixed(2)}" y1="3" x2="${x0.toFixed(2)}" y2="${height - 3}" stroke="${palette.stroke}" stroke-opacity="0.35" stroke-width="1"/>`,
        )
      }

      const internalXs = u.internals.map((p) => Number((p.offset * width).toFixed(2)))
      const externalXs = u.externals.map((p) => Number((p.offset * width).toFixed(2)))

      // Equipotential internal bus within this unit
      if (internalXs.length > 1) {
        const minX = Math.min(...internalXs)
        const maxX = Math.max(...internalXs)
        lines.push(
          `<line x1="${minX}" y1="${topHoleY + 12}" x2="${maxX}" y2="${topHoleY + 12}" stroke="${palette.stroke}" stroke-width="1.2"/>`,
        )
      }
      if (externalXs.length > 1) {
        const minX = Math.min(...externalXs)
        const maxX = Math.max(...externalXs)
        lines.push(
          `<line x1="${minX}" y1="${bottomHoleY - 12}" x2="${maxX}" y2="${bottomHoleY - 12}" stroke="${palette.stroke}" stroke-width="1.2"/>`,
        )
      }
      if (internalXs.length > 0 && externalXs.length > 0) {
        lines.push(
          `<line x1="${cx.toFixed(2)}" y1="${topHoleY + 12}" x2="${cx.toFixed(2)}" y2="${bottomHoleY - 12}" stroke="${palette.stroke}" stroke-width="1.2"/>`,
        )
      } else if (internalXs.length > 0) {
        lines.push(
          `<line x1="${cx.toFixed(2)}" y1="${topHoleY + 12}" x2="${cx.toFixed(2)}" y2="${centerY}" stroke="${palette.stroke}" stroke-width="1.2"/>`,
        )
      } else if (externalXs.length > 0) {
        lines.push(
          `<line x1="${cx.toFixed(2)}" y1="${centerY}" x2="${cx.toFixed(2)}" y2="${bottomHoleY - 12}" stroke="${palette.stroke}" stroke-width="1.2"/>`,
        )
      }

      // Draw internal (top) ports
      u.internals.forEach((p, i) => {
        const px = internalXs[i]
        lines.push(
          `<line x1="${px}" y1="0" x2="${px}" y2="${topHoleY}" stroke="${palette.stroke}" stroke-width="1.2"/>`,
        )
        lines.push(
          `<line x1="${px}" y1="${topHoleY}" x2="${px}" y2="${topHoleY + 12}" stroke="${palette.stroke}" stroke-width="1.2"/>`,
        )
        lines.push(
          `<circle cx="${px}" cy="${topHoleY}" r="3.6" fill="#ffffff" stroke="${palette.stroke}" stroke-width="1.4" data-port-id="${esc(p.id)}"/>`,
        )
        lines.push(
          `<line x1="${px - 1.8}" y1="${topHoleY - 1.8}" x2="${px + 1.8}" y2="${topHoleY + 1.8}" stroke="${palette.stroke}" stroke-width="0.9"/>`,
        )
      })

      // Draw external (bottom) ports
      u.externals.forEach((p, i) => {
        const px = externalXs[i]
        lines.push(
          `<line x1="${px}" y1="${bottomHoleY - 12}" x2="${px}" y2="${bottomHoleY}" stroke="${palette.stroke}" stroke-width="1.2"/>`,
        )
        lines.push(
          `<line x1="${px}" y1="${bottomHoleY}" x2="${px}" y2="${height}" stroke="${palette.stroke}" stroke-width="1.2"/>`,
        )
        lines.push(
          `<circle cx="${px}" cy="${bottomHoleY}" r="3.6" fill="#ffffff" stroke="${palette.stroke}" stroke-width="1.4" data-port-id="${esc(p.id)}"/>`,
        )
        lines.push(
          `<line x1="${px - 1.8}" y1="${bottomHoleY - 1.8}" x2="${px + 1.8}" y2="${bottomHoleY + 1.8}" stroke="${palette.stroke}" stroke-width="0.9"/>`,
        )
      })

      // Centered terminal number pill
      const badgeW = Math.max(
        22,
        Math.min(colW - 6, Math.round(u.number.length * labelFontSize * 0.68 + pillPadX)),
      )
      const pillRect = `<rect x="${(cx - badgeW / 2).toFixed(2)}" y="${(centerY - pillH / 2).toFixed(2)}" width="${badgeW}" height="${pillH}" rx="3" fill="${palette.fill}" stroke="${palette.stroke}" stroke-opacity="0.35" stroke-width="0.8"/>`
      const pillText = `<text x="${cx.toFixed(2)}" y="${(centerY + labelFontSize * 0.34).toFixed(2)}" text-anchor="middle" font-size="${labelFontSize}" font-weight="700" fill="#0f172a">${esc(u.number)}</text>`
      lines.push(pillRect, pillText)
      pillLayers[idx] = [pillRect, pillText]
    })
  }

  // Thick black shorting links through the middle of the strip (linking the number labels),
  // with the covered labels re-drawn on top so the wire passes behind them.
  lines.push(...renderCanvasShortingOverlay(shortingGroups, unitCenters, spec.orientation))
  const coveredRows = new Set<number>()
  for (const group of shortingGroups) {
    const rows = group.units
      .map((unit) => unitIndex.get(unit))
      .filter((r): r is number => r !== undefined)
    if (rows.length < 2) continue
    for (let r = Math.min(...rows); r <= Math.max(...rows); r++) coveredRows.add(r)
  }
  for (const r of [...coveredRows].sort((a, b) => a - b)) {
    lines.push(...(pillLayers[r] ?? []))
  }

  lines.push(`</svg>`)
  return lines.join('\n')
}

export function buildTerminalStripSvgDataUrl(
  dev: Device,
  options?: { showShorting?: boolean },
): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(buildTerminalStripSvg(dev, options))}`
}

/**
 * Render an EPLAN-style graphical DIN-rail terminal strip diagram as standalone SVG.
 * Shows: 柜内侧 (Internal) | 短接片 (Bridge) | 端子号 & 类型 | 柜外侧 (External).
 */
export function renderTerminalStripSvg(
  strip: TerminalStripView,
  options?: { highlightedUnitNumber?: string },
): string {
  const rowH = 44
  const topPad = 82
  const botPad = 24
  const width = 760
  const height = topPad + Math.max(strip.units.length, 1) * rowH + botPad
  const highlightedUnitNumber = options?.highlightedUnitNumber

  const bridgeColor = SHORTING_LINK_COLOR
  const lines: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="-apple-system, 'PingFang SC', 'Microsoft YaHei', sans-serif">`,
    `<style>.term-unit-row:hover .term-unit-bg{fill:#f0f9ff}</style>`,
    `<rect x="0" y="0" width="${width}" height="${height}" fill="#ffffff"/>`,
    `<rect x="12" y="10" width="${width - 24}" height="50" rx="6" fill="#0f172a"/>`,
    `<text x="26" y="31" font-size="14" font-weight="700" fill="#f8fafc">端子排 ${esc(strip.tag)} — ${esc(strip.name)}</text>`,
    `<text x="26" y="49" font-size="10.5" fill="#94a3b8">${esc(strip.location)} · ${esc(strip.spec)} · 共 ${strip.totalUnits} 位（已用 ${strip.usedUnits} / 备用 ${strip.spareUnits} / 短接 ${strip.shortingGroupCount} 组）</text>`,
    // Column headers
    `<text x="160" y="${topPad - 7}" text-anchor="middle" font-size="11" font-weight="700" fill="#334155">柜内侧 (Internal)</text>`,
    `<text x="380" y="${topPad - 7}" text-anchor="middle" font-size="11" font-weight="700" fill="#0f172a">DIN 导轨端子</text>`,
    `<text x="600" y="${topPad - 7}" text-anchor="middle" font-size="11" font-weight="700" fill="#334155">柜外侧 (External)</text>`,
    // DIN rail vertical spine
    `<rect x="336" y="${topPad}" width="88" height="${Math.max(strip.units.length, 1) * rowH}" fill="#f1f5f9" stroke="#cbd5e1" stroke-width="1"/>`,
  ]

  // Map portId -> row index for drawing jumper bridges
  const portRow = new Map<string, number>()
  strip.units.forEach((u, idx) => {
    const y = topPad + idx * rowH
    const cy = y + rowH / 2
    const allPortIds = [...u.internalPortIds, ...u.externalPortIds]
    for (const pid of allPortIds) portRow.set(pid, idx)

    const isHighlighted = highlightedUnitNumber !== undefined && highlightedUnitNumber === u.number
    const fill = u.isSpare
      ? '#f8fafc'
      : u.kind === 'test'
        ? '#fef3c7'
        : u.kind === 'ground'
          ? '#dcfce7'
          : '#ffffff'
    const stroke = u.kind === 'test' ? '#d97706' : u.kind === 'ground' ? '#15803d' : '#475569'
    const bodyStroke = isHighlighted ? '#0284c7' : stroke
    const bodyStrokeWidth = isHighlighted ? '2.2' : '1.6'

    lines.push(
      `<g class="term-unit-row" data-strip-device-id="${esc(strip.deviceId)}" data-unit-number="${esc(u.number)}" data-port-ids="${esc(allPortIds.join(','))}"${isHighlighted ? ' data-highlighted="true"' : ''} style="cursor:pointer">`,
    )

    // Row highlight / hover hit background
    if (isHighlighted) {
      lines.push(
        `<rect x="12" y="${y + 1}" width="${width - 24}" height="${rowH - 2}" rx="4" fill="#e0f2fe" stroke="#0284c7" stroke-width="1.5"/>`,
      )
    } else {
      lines.push(
        `<rect class="term-unit-bg" x="12" y="${y + 1}" width="${width - 24}" height="${rowH - 2}" rx="4" fill="transparent"/>`,
      )
    }

    // Terminal body block
    lines.push(
      `<rect x="342" y="${y + 5}" width="76" height="${rowH - 10}" rx="4" fill="${fill}" stroke="${bodyStroke}" stroke-width="${bodyStrokeWidth}"/>`,
    )
    lines.push(
      `<circle cx="352" cy="${cy}" r="3.2" fill="#fff" stroke="${stroke}" stroke-width="1.4"/>`,
    )
    lines.push(
      `<circle cx="408" cy="${cy}" r="3.2" fill="#fff" stroke="${stroke}" stroke-width="1.4"/>`,
    )
    lines.push(
      `<text x="380" y="${cy - 1}" text-anchor="middle" font-size="12" font-weight="700" fill="#0f172a">${esc(u.number)}</text>`,
    )
    lines.push(
      `<text x="380" y="${cy + 12}" text-anchor="middle" font-size="8.5" fill="#64748b">${esc(u.isSpare ? '备用' : getTerminalKindLabel(u.kind))}</text>`,
    )

    // Internal wires (left side)
    if (u.internalWires.length === 0) {
      lines.push(
        `<line x1="342" y1="${cy}" x2="290" y2="${cy}" stroke="#cbd5e1" stroke-dasharray="3 3"/>`,
      )
      lines.push(
        `<text x="282" y="${cy + 4}" text-anchor="end" font-size="10" fill="#94a3b8">— 空 —</text>`,
      )
    } else {
      u.internalWires.forEach((w, wi) => {
        const wy = cy + (wi - (u.internalWires.length - 1) / 2) * 14
        lines.push(
          `<line x1="342" y1="${wy}" x2="260" y2="${wy}" stroke="#0f172a" stroke-width="1.5"/>`,
        )
        lines.push(
          `<rect x="196" y="${wy - 8}" width="62" height="16" rx="3" fill="#eff6ff" stroke="#2563eb" stroke-width="0.9"/>`,
        )
        lines.push(
          `<text x="227" y="${wy + 3.5}" text-anchor="middle" font-size="9.5" font-weight="700" fill="#1d4ed8">${esc(w.wireLabel)}</text>`,
        )
        lines.push(
          `<text x="188" y="${wy + 3.5}" text-anchor="end" font-size="10.5" fill="#0f172a">${esc(w.peerTag)}.${esc(w.peerPortId)}${w.gauge ? ` (${esc(w.gauge)})` : ''}</text>`,
        )
      })
    }

    // External wires (right side)
    if (u.externalWires.length === 0) {
      lines.push(
        `<line x1="418" y1="${cy}" x2="470" y2="${cy}" stroke="#cbd5e1" stroke-dasharray="3 3"/>`,
      )
      lines.push(
        `<text x="478" y="${cy + 4}" text-anchor="start" font-size="10" fill="#94a3b8">— 空 —</text>`,
      )
    } else {
      u.externalWires.forEach((w, wi) => {
        const wy = cy + (wi - (u.externalWires.length - 1) / 2) * 14
        lines.push(
          `<line x1="418" y1="${wy}" x2="500" y2="${wy}" stroke="#0f172a" stroke-width="1.5"/>`,
        )
        lines.push(
          `<rect x="502" y="${wy - 8}" width="62" height="16" rx="3" fill="#f0fdf4" stroke="#16a34a" stroke-width="0.9"/>`,
        )
        lines.push(
          `<text x="533" y="${wy + 3.5}" text-anchor="middle" font-size="9.5" font-weight="700" fill="#15803d">${esc(w.wireLabel)}</text>`,
        )
        lines.push(
          `<text x="572" y="${wy + 3.5}" text-anchor="start" font-size="10.5" fill="#0f172a">${esc(w.peerTag)}.${esc(w.peerPortId)}${w.gauge ? ` (${esc(w.gauge)})` : ''}</text>`,
        )
      })
    }

    lines.push(`</g>`)
  })

  // Shorting links: one thick black wire through the middle of the terminal bodies, linking
  // the number labels of the shorted units ("1 2 3" → a bold line through labels 1, 2, 3).
  // The covered labels are re-drawn on top with a white halo so the digits stay readable.
  const rowOfUnit = new Map<string, number>()
  strip.units.forEach((u, idx) => rowOfUnit.set(u.number, idx))
  const coveredRows = new Set<number>()
  // Independent groups (e.g. 1-2 and 3-4) all stay on the centre line; only groups whose row
  // ranges overlap an already placed group step into the next lane.
  const placedGroups: { group: TerminalShortingGroup; rows: number[]; lane: number }[] = []
  for (const group of strip.shortingGroups) {
    const rows = group.units
      .map((unit) => rowOfUnit.get(unit))
      .filter((r): r is number => r !== undefined)
      .sort((a, b) => a - b)
    if (rows.length < 2) continue
    let lane = 0
    while (
      placedGroups.some(
        (p) =>
          p.lane === lane &&
          rows[0] < p.rows[p.rows.length - 1] &&
          p.rows[0] < rows[rows.length - 1],
      )
    ) {
      lane += 1
    }
    placedGroups.push({ group, rows, lane })
  }
  for (const { group, rows, lane } of placedGroups) {
    const axisX = 380 + lane * 5
    const yTop = topPad + rows[0] * rowH + rowH / 2
    const yBottom = topPad + rows[rows.length - 1] * rowH + rowH / 2
    const strokeW = group.units.length > 2 ? 4 : 3.4
    lines.push(
      `<g class="term-short-group" data-group-id="${esc(group.groupId)}" data-units="${esc(group.units.join(','))}" data-side="${group.side}" data-kind="${group.kind}"><line x1="${axisX}" y1="${yTop}" x2="${axisX}" y2="${yBottom}" stroke="${bridgeColor}" stroke-width="${strokeW}" stroke-linecap="round"/></g>`,
    )
    for (let r = rows[0]; r <= rows[rows.length - 1]; r++) coveredRows.add(r)
  }
  for (const r of [...coveredRows].sort((a, b) => a - b)) {
    const u = strip.units[r]
    const cy = topPad + r * rowH + rowH / 2
    lines.push(
      `<text x="380" y="${cy - 1}" text-anchor="middle" font-size="12" font-weight="700" fill="#0f172a" stroke="#ffffff" stroke-width="3" paint-order="stroke" stroke-linejoin="round">${esc(u.number)}</text>`,
    )
    lines.push(
      `<text x="380" y="${cy + 12}" text-anchor="middle" font-size="8.5" fill="#64748b" stroke="#ffffff" stroke-width="2.5" paint-order="stroke" stroke-linejoin="round">${esc(u.isSpare ? '备用' : getTerminalKindLabel(u.kind))}</text>`,
    )
  }

  lines.push(`</svg>`)
  return lines.join('\n')
}

export function renderTerminalStripMarkdown(strip: TerminalStripView): string {
  const header = [
    `### 端子排 ${strip.tag} — ${strip.name}`,
    `> 位置：${strip.location ?? '-'} | 规格：${strip.spec ?? '-'} | 共 ${strip.totalUnits} 位（已用 ${strip.usedUnits} / 备用 ${strip.spareUnits} / 短接 ${strip.shortingGroupCount} 组）`,
    '',
    '| 端子号 | 类型 | 柜内侧（线号 / 对端 / 线径） | 短接 | 柜外侧（线号 / 对端 / 线径） |',
    '| :---: | :---: | :--- | :---: | :--- |',
  ]
  const fmt = (wires: TerminalStripView['units'][number]['internalWires']) =>
    wires.length === 0
      ? '*(空)*'
      : wires
          .map(
            (w) =>
              `\`${w.wireLabel}\` ${w.peerTag}.${w.peerPortId}${w.gauge ? ` (${w.gauge})` : ''}`,
          )
          .join('<br>')
  const rows = strip.units.map(
    (u) =>
      `| **${u.number}** | ${u.isSpare ? '备用' : getTerminalKindLabel(u.kind)} | ${fmt(u.internalWires)} | ${u.bridged ? '⚡' : ''} | ${fmt(u.externalWires)} |`,
  )
  const groups =
    strip.shortingGroups.length === 0
      ? []
      : [
          '',
          '**短接设定**',
          ...strip.shortingGroups.map(
            (g) =>
              `- ${g.units.join('-')}（${g.side === 'external' ? '柜外侧' : '柜内侧'}，${g.kind === 'shorting_bar' ? '短接片' : '跳线'}${g.label ? `，${g.label}` : ''}）`,
          ),
        ]
  return [...header, ...rows, ...groups].join('\n')
}

export function renderTerminalStripCsv(strip: TerminalStripView): string {
  const q = (v: string) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)
  const fmt = (wires: TerminalStripView['units'][number]['internalWires']) =>
    wires
      .map((w) => `${w.wireLabel}:${w.peerTag}.${w.peerPortId}${w.gauge ? `(${w.gauge})` : ''}`)
      .join(' ; ')
  const groupOfUnit = new Map<string, string>()
  for (const g of strip.shortingGroups) {
    const text = `${g.units.join('-')}${g.side === 'external' ? '(柜外侧)' : ''}`
    for (const unit of g.units) {
      const prev = groupOfUnit.get(unit)
      groupOfUnit.set(unit, prev ? `${prev} / ${text}` : text)
    }
  }
  const lines = ['端子排,端子号,类型,短接,短接组,柜内侧接线,柜外侧接线,状态']
  for (const u of strip.units) {
    lines.push(
      [
        strip.tag,
        u.number,
        getTerminalKindLabel(u.kind),
        u.bridged ? '是' : '否',
        groupOfUnit.get(u.number) ?? '',
        fmt(u.internalWires),
        fmt(u.externalWires),
        u.isSpare ? '备用' : '在用',
      ]
        .map(q)
        .join(','),
    )
  }
  return lines.join('\n')
}

export function renderTerminalStripHtml(strip: TerminalStripView): string {
  const svg = renderTerminalStripSvg(strip)
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <title>端子排接线卡 — ${esc(strip.tag)}</title>
  <style>
    body { font-family: -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif; margin: 24px; background: #f8fafc; }
    .card { display: inline-block; background: #fff; border: 1px solid #cbd5e1; border-radius: 10px; padding: 16px; box-shadow: 0 4px 14px rgba(15,23,42,.08); }
    @media print { body { margin: 0; background: #fff; } .card { border: none; box-shadow: none; } }
  </style>
</head>
<body>
  <div class="card">${svg}</div>
</body>
</html>`
}
