import { buildConnectivityGraph } from './connectivity.js'
import { buildNetlist } from './netlist.js'
import { getEntityPortConnections } from './query.js'
import { getSheetContentBounds, resolveSheetZone } from './sheetFrame.js'
import { getDefaultSheetId, resolveItemSheetId } from './sheets.js'
import type { DevicePort, ElecanvsDocument } from './types.js'

export interface TerminalCardRow {
  deviceId: string
  stripId: string
  tag: string
  name: string
  position: string
  internalPorts: string
  externalPorts: string
  internalWires: string
  externalWires: string
  internalTargets: string
  externalTargets: string
  nets: string
  bridgeGroups: string
}

export type TerminalCardColumnKey = keyof TerminalCardRow

export interface TerminalCardColumn {
  key: TerminalCardColumnKey
  label: string
}

/** Optional presentation template. Every field is backward-compatible and optional. */
export interface TerminalCardTemplate {
  /** Document/card title; supports {project}, {date}. Default: 端子卡. */
  title?: string
  /** Per-strip heading; supports {tag}, {name}, {date}. */
  stripTitle?: string
  /** Columns used by custom CSV and Markdown output (and the built-in SVG renderer). */
  columns?: TerminalCardColumn[]
  /** Text before the first strip; supports {project}, {date}. */
  header?: string
  /** Text after the last strip; supports {project}, {date}. */
  footer?: string
  /** Empty-document message. Default: 本文档不含端子排。 */
  emptyMessage?: string
}

export const DEFAULT_TERMINAL_CARD_COLUMNS: TerminalCardColumn[] = [
  { key: 'position', label: '位置' },
  { key: 'internalPorts', label: '柜内侧端口' },
  { key: 'externalPorts', label: '柜外侧端口' },
  { key: 'nets', label: '网络' },
  { key: 'bridgeGroups', label: '桥接组' },
]

/** Field-ready wiring card preset showing wire labels and landing targets on both sides. */
export const FIELD_TERMINAL_CARD_COLUMNS: TerminalCardColumn[] = [
  { key: 'position', label: '位置' },
  { key: 'internalWires', label: '柜内线号' },
  { key: 'internalTargets', label: '柜内去向' },
  { key: 'externalWires', label: '柜外线号' },
  { key: 'externalTargets', label: '柜外去向' },
  { key: 'bridgeGroups', label: '桥接组' },
]

const CSV_COLUMNS: TerminalCardColumnKey[] = [
  'deviceId',
  'stripId',
  'tag',
  'name',
  'position',
  'internalPorts',
  'externalPorts',
  'nets',
  'bridgeGroups',
]

const ALLOWED_COLUMNS: TerminalCardColumnKey[] = [
  ...CSV_COLUMNS,
  'internalWires',
  'externalWires',
  'internalTargets',
  'externalTargets',
]

export function isTerminalCardDevice(device: ElecanvsDocument['devices'][number]): boolean {
  return device.symbolId === 'terminal_block' || device.symbolId === 'terminal_strip'
}

export function terminalCardRows(doc: ElecanvsDocument): TerminalCardRow[] {
  const graph = buildConnectivityGraph(doc)
  const netlist = buildNetlist(doc, graph)
  const netNames = new Map(netlist.nets.map((net) => [net.id, net.name]))
  const defaultSheetId = getDefaultSheetId(doc)
  const boundsBySheet = new Map<string, ReturnType<typeof getSheetContentBounds>>()
  const deviceById = new Map(doc.devices.map((d) => [d.id, d]))
  const zoneRefOf = (entityId: string | undefined): string => {
    if (!entityId) return ''
    const dev = deviceById.get(entityId)
    if (!dev) return ''
    const sheetId = resolveItemSheetId(dev.sheetId, defaultSheetId)
    let bounds = boundsBySheet.get(sheetId)
    if (!bounds) {
      bounds = getSheetContentBounds(doc, sheetId)
      boundsBySheet.set(sheetId, bounds)
    }
    const zone = resolveSheetZone(dev, bounds).code
    return `/${sheetId}.${zone}`
  }
  const rows: TerminalCardRow[] = []
  for (const device of doc.devices) {
    if (!isTerminalCardDevice(device)) continue
    const connModel = getEntityPortConnections(doc, device.id, graph)
    const connsByPort = new Map(
      (connModel?.ports ?? []).map((p) => [
        p.portId,
        p.connections.filter((c) => c.kind === 'wire'),
      ]),
    )
    const sideOfPort = (port: DevicePort): 'internal' | 'external' =>
      port.terminalSide === 'internal' ||
      (!port.terminalSide &&
        port.side !== 'right' &&
        port.side !== 'bottom' &&
        !/[R]\d*$/i.test(port.id))
        ? 'internal'
        : 'external'
    const formatSideWires = (ports: DevicePort[]): string =>
      [
        ...new Set(
          ports.flatMap((p) =>
            (connsByPort.get(p.id) ?? []).map((c) => c.wireLabel || c.wireId || '').filter(Boolean),
          ),
        ),
      ].join(';')
    const formatSideTargets = (ports: DevicePort[]): string =>
      [
        ...new Set(
          ports.flatMap((p) =>
            (connsByPort.get(p.id) ?? []).map((c) => {
              const ref = zoneRefOf(c.targetEntityId)
              return `${c.targetTag}.${c.targetPortId}${ref ? ` (${ref})` : ''}`
            }),
          ),
        ),
      ].join(';')
    const positionGroups = new Map<string, DevicePort[]>()
    for (const port of device.ports) {
      const match = port.id.match(/^(.+?)[LR]\d*$/i)
      const position = port.pinNumber ?? match?.[1] ?? port.label.replace(/[LR]$/i, '')
      const group = positionGroups.get(position) ?? []
      group.push(port)
      positionGroups.set(position, group)
    }
    for (const [position, group] of positionGroups) {
      const portIds = new Set(group.map((port) => port.id))
      const internalList = group.filter((port) => sideOfPort(port) === 'internal')
      const externalList = group.filter((port) => sideOfPort(port) === 'external')
      const nets = group
        .map((port) => netNames.get(netlist.portToNetId[`${device.id}:${port.id}`]) ?? '')
        .filter(Boolean)
        .join(';')
      const bridges = [
        ...new Set(
          (device.bridges ?? [])
            .filter((bridge) => portIds.has(bridge.fromPortId) || portIds.has(bridge.toPortId))
            .map((bridge) => bridge.groupId ?? `${bridge.fromPortId}-${bridge.toPortId}`),
        ),
      ].join(';')
      rows.push({
        deviceId: device.id,
        stripId: device.tag,
        tag: device.tag,
        name: device.name,
        position,
        internalPorts: internalList.map((port) => port.id).join(';'),
        externalPorts: externalList.map((port) => port.id).join(';'),
        internalWires: formatSideWires(internalList),
        externalWires: formatSideWires(externalList),
        internalTargets: formatSideTargets(internalList),
        externalTargets: formatSideTargets(externalList),
        nets,
        bridgeGroups: bridges,
      })
    }
  }
  return rows
}

function expand(
  value: string,
  doc: ElecanvsDocument,
  date: string,
  device?: ElecanvsDocument['devices'][number],
): string {
  const tokens: Record<string, string> = {
    project: doc.metadata.project ?? doc.title,
    date,
    tag: device?.tag ?? '',
    name: device?.name ?? '',
  }
  return value.replace(/\{(project|date|tag|name)\}/g, (_, key: string) => tokens[key])
}

function validatedColumns(template?: TerminalCardTemplate): TerminalCardColumn[] | undefined {
  if (!template?.columns) return undefined
  if (template.columns.length === 0)
    throw new TypeError('Terminal card template columns must not be empty')
  const seen = new Set<string>()
  return template.columns.map((column) => {
    if (!ALLOWED_COLUMNS.includes(column.key))
      throw new TypeError(`Unknown terminal card column: ${String(column.key)}`)
    if (!column.label.trim())
      throw new TypeError(`Terminal card column ${column.key} requires a label`)
    if (seen.has(column.key)) throw new TypeError(`Duplicate terminal card column: ${column.key}`)
    seen.add(column.key)
    return { key: column.key, label: column.label }
  })
}

function csvCell(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value
}

export function renderTerminalCardsCsv(
  doc: ElecanvsDocument,
  template?: TerminalCardTemplate,
): string {
  const custom = validatedColumns(template)
  const columns = custom?.map((column) => column.key) ?? CSV_COLUMNS
  const labels = custom?.map((column) => column.label)
  const lines = [(labels ?? columns).map(csvCell).join(',')]
  for (const row of terminalCardRows(doc))
    lines.push(columns.map((column) => csvCell(row[column])).join(','))
  return `\uFEFF${lines.join('\n')}\n`
}

function markdownCell(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/[\r\n]+/g, ' ')
}

export function renderTerminalCardsMarkdown(
  doc: ElecanvsDocument,
  template?: TerminalCardTemplate,
  date = '1970-01-01',
): string {
  const strips = doc.devices.filter(isTerminalCardDevice)
  const custom = validatedColumns(template)
  const columns = custom ?? DEFAULT_TERMINAL_CARD_COLUMNS
  const title = expand(template?.title ?? '端子卡', doc, date)
  if (strips.length === 0) {
    const message = expand(template?.emptyMessage ?? '本文档不含端子排。', doc, date)
    return `# ${title}\n\n${message}\n`
  }
  const lines = [`# ${title}`, '']
  if (template?.header) lines.push(expand(template.header, doc, date), '')
  const rows = terminalCardRows(doc)
  for (const device of strips) {
    lines.push(`## ${expand(template?.stripTitle ?? '{tag} · {name}', doc, date, device)}`, '')
    lines.push('| ' + columns.map((column) => column.label).join(' | ') + ' |')
    lines.push('| ' + columns.map(() => '---').join(' | ') + ' |')
    for (const row of rows.filter((candidate) => candidate.deviceId === device.id)) {
      lines.push('| ' + columns.map((column) => markdownCell(row[column.key])).join(' | ') + ' |')
    }
    lines.push('')
  }
  if (template?.footer) lines.push(expand(template.footer, doc, date), '')
  return `${lines.join('\n')}\n`
}

function svgEscape(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function displayWidth(value: string): number {
  let units = 0
  for (const character of value) units += /[\u2e80-\u9fff\uff00-\uffef]/.test(character) ? 1 : 0.58
  return Math.max(8, units * 9 + 12)
}

/** Render template-aware terminal cards as one standalone SVG, without a plugin dependency. */
export function renderTerminalCardSvg(
  doc: ElecanvsDocument,
  options: { date?: string; template?: TerminalCardTemplate } = {},
): string {
  const date = options.date ?? '1970-01-01'
  const template = options.template
  const custom = validatedColumns(template)
  const columns = custom ?? DEFAULT_TERMINAL_CARD_COLUMNS
  const strips = doc.devices.filter(isTerminalCardDevice)
  const rows = terminalCardRows(doc)
  const title = expand(template?.title ?? '端子卡', doc, date)
  const widths = columns.map((column) =>
    Math.max(90, ...rows.map((row) => displayWidth(row[column.key])), displayWidth(column.label)),
  )
  const width = widths.reduce((sum, value) => sum + value, 0) + 40
  const sections: string[] = []
  let y = 70
  if (template?.header) {
    const lines = expand(template.header, doc, date).split(/\r?\n/)
    for (const line of lines)
      sections.push(`<text x="20" y="${y}" font-size="11" fill="#475569">${svgEscape(line)}</text>`)
    y += lines.length * 16 + 10
  }
  for (const device of strips) {
    sections.push(
      `<text x="20" y="${y}" font-size="16" font-weight="700" fill="#0f172a">${svgEscape(expand(template?.stripTitle ?? '{tag} · {name}', doc, date, device))}</text>`,
    )
    y += 16
    let x = 20
    columns.forEach((column, index) => {
      sections.push(
        `<rect x="${x}" y="${y}" width="${widths[index]}" height="24" fill="#e2e8f0" stroke="#94a3b8"/><text x="${x + 5}" y="${y + 16}" font-size="10" font-weight="700" fill="#0f172a">${svgEscape(column.label)}</text>`,
      )
      x += widths[index]
    })
    y += 24
    for (const row of rows.filter((candidate) => candidate.deviceId === device.id)) {
      x = 20
      columns.forEach((column, index) => {
        sections.push(
          `<rect x="${x}" y="${y}" width="${widths[index]}" height="22" fill="#fff" stroke="#cbd5e1"/><text x="${x + 5}" y="${y + 15}" font-size="9" fill="#334155">${svgEscape(row[column.key])}</text>`,
        )
        x += widths[index]
      })
      y += 22
    }
    y += 24
  }
  if (template?.footer) {
    for (const line of expand(template.footer, doc, date).split(/\r?\n/)) {
      sections.push(`<text x="20" y="${y}" font-size="11" fill="#475569">${svgEscape(line)}</text>`)
      y += 16
    }
  }
  if (strips.length === 0) {
    sections.push(
      `<text x="20" y="${y}" font-size="12" fill="#475569">${svgEscape(expand(template?.emptyMessage ?? '本文档不含端子排。', doc, date))}</text>`,
    )
    y += 20
  }
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${Math.max(80, y)}" viewBox="0 0 ${width} ${Math.max(80, y)}" role="img" aria-labelledby="terminal-card-title" font-family="Arial, 'PingFang SC', 'Microsoft YaHei', sans-serif">`,
    `<title id="terminal-card-title">${svgEscape(title)}</title>`,
    `<rect width="100%" height="100%" fill="#ffffff"/>`,
    `<text x="20" y="34" font-size="20" font-weight="700" fill="#0f172a">${svgEscape(title)}</text>`,
    ...sections,
    '</svg>',
  ].join('\n')
}

function htmlEscape(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/**
 * Render a self-contained A4 printable HTML terminal wiring card booklet for
 * field assembly and commissioning. Each terminal strip starts on its own page
 * with checkboxes, wire labels, landing targets + zone coordinates, and a
 * technician sign-off line.
 */
export function renderTerminalCardPrintHtml(
  doc: ElecanvsDocument,
  options: { date?: string; template?: TerminalCardTemplate; stripDeviceId?: string } = {},
): string {
  const date = options.date ?? '1970-01-01'
  const template = options.template
  const columns = validatedColumns(template) ?? FIELD_TERMINAL_CARD_COLUMNS
  const allStrips = doc.devices.filter(isTerminalCardDevice)
  const strips = options.stripDeviceId
    ? allStrips.filter((d) => d.id === options.stripDeviceId)
    : allStrips
  const rows = terminalCardRows(doc)
  const title = expand(template?.title ?? `${doc.title} — 现场端子接线卡`, doc, date)

  const sections: string[] = []
  if (strips.length === 0) {
    sections.push(
      `<section class="card"><h1>${htmlEscape(title)}</h1><p class="empty">${htmlEscape(
        expand(template?.emptyMessage ?? '本文档不含端子排。', doc, date),
      )}</p></section>`,
    )
  } else {
    for (const device of strips) {
      const stripRows = rows.filter((row) => row.deviceId === device.id)
      const stripHeading = expand(template?.stripTitle ?? '{tag} · {name}', doc, date, device)
      const thead = `<tr><th class="col-pos-check">核对</th>${columns
        .map((c) => `<th>${htmlEscape(c.label)}</th>`)
        .join('')}</tr>`
      const tbody = stripRows
        .map(
          (row) =>
            `<tr><td class="col-pos-check"><span class="box" aria-hidden="true"></span></td>${columns
              .map((c) => `<td class="cell-${c.key}">${htmlEscape(row[c.key] || '-')}</td>`)
              .join('')}</tr>`,
        )
        .join('\n')
      sections.push(
        `<section class="card">`,
        `<header class="card-head">`,
        `<div><h1>${htmlEscape(stripHeading)}</h1><div class="sub">${htmlEscape(title)}</div></div>`,
        `<div class="meta"><div>位置：${htmlEscape(device.location ?? '-')}</div><div>端子数：${stripRows.length} · 日期：${htmlEscape(date)}</div></div>`,
        `</header>`,
        template?.header
          ? `<p class="note">${htmlEscape(expand(template.header, doc, date, device))}</p>`
          : '',
        `<table><thead>${thead}</thead><tbody>${tbody}</tbody></table>`,
        template?.footer
          ? `<p class="note">${htmlEscape(expand(template.footer, doc, date, device))}</p>`
          : '',
        `<footer class="signoff">接线人：______________ &nbsp;&nbsp; 复核人：______________ &nbsp;&nbsp; 日期：______________</footer>`,
        `</section>`,
      )
    }
  }

  return [
    '<!doctype html>',
    '<html lang="zh-CN">',
    '<head>',
    '<meta charset="utf-8">',
    `<title>${htmlEscape(title)}</title>`,
    '<style>',
    '@page{size:A4 landscape;margin:10mm}',
    '*{box-sizing:border-box}',
    'body{margin:0;padding:12px;font-family:-apple-system,"PingFang SC","Microsoft YaHei",Arial,sans-serif;color:#0f172a;background:#f8fafc}',
    '.card{background:#fff;border:1px solid #cbd5e1;border-radius:6px;padding:14px 16px;margin:0 auto 14px;max-width:1120px;break-after:page;page-break-after:always}',
    '.card:last-child{break-after:auto;page-break-after:auto;margin-bottom:0}',
    '.card-head{display:flex;justify-content:space-between;align-items:flex-end;gap:12px;padding-bottom:8px;border-bottom:2px solid #0f172a;margin-bottom:10px}',
    'h1{margin:0;font-size:18px;line-height:1.2}',
    '.sub,.meta,.note,.signoff,.empty{font-size:11px;color:#475569}',
    '.meta{text-align:right;white-space:nowrap;font-family:ui-monospace,SFMono-Regular,Menlo,monospace}',
    'table{width:100%;border-collapse:collapse;font-size:11px}',
    'th,td{border:1px solid #94a3b8;padding:5px 7px;text-align:left;vertical-align:middle}',
    'th{background:#e2e8f0;font-weight:700;color:#0f172a;white-space:nowrap}',
    'tbody tr:nth-child(even){background:#f8fafc}',
    '.col-pos-check{width:42px;text-align:center}',
    '.box{display:inline-block;width:12px;height:12px;border:1.4px solid #334155;border-radius:2px}',
    '.cell-position,.cell-internalWires,.cell-externalWires,.cell-bridgeGroups{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;white-space:nowrap}',
    '.signoff{margin-top:12px;padding-top:8px;border-top:1px dashed #cbd5e1;text-align:right}',
    '@media print{body{padding:0;background:#fff}.card{border:0;border-radius:0;padding:0;max-width:none;margin:0}}',
    '</style>',
    '</head>',
    '<body>',
    ...sections.filter(Boolean),
    '</body>',
    '</html>',
    '',
  ].join('\n')
}
