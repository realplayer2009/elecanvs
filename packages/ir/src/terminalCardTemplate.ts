import { buildNetlist } from './netlist.js'
import type { DevicePort, ElecanvsDocument } from './types.js'

export interface TerminalCardRow {
  deviceId: string
  stripId: string
  tag: string
  name: string
  position: string
  internalPorts: string
  externalPorts: string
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

export function isTerminalCardDevice(device: ElecanvsDocument['devices'][number]): boolean {
  return device.symbolId === 'terminal_block' || device.symbolId === 'terminal_strip'
}

export function terminalCardRows(doc: ElecanvsDocument): TerminalCardRow[] {
  const netlist = buildNetlist(doc)
  const netNames = new Map(netlist.nets.map((net) => [net.id, net.name]))
  const rows: TerminalCardRow[] = []
  for (const device of doc.devices) {
    if (!isTerminalCardDevice(device)) continue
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
        internalPorts: group
          .filter(
            (port) =>
              port.terminalSide === 'internal' ||
              (!port.terminalSide &&
                port.side !== 'right' &&
                port.side !== 'bottom' &&
                !/[R]\d*$/i.test(port.id)),
          )
          .map((port) => port.id)
          .join(';'),
        externalPorts: group
          .filter(
            (port) =>
              port.terminalSide === 'external' ||
              (!port.terminalSide &&
                (port.side === 'right' || port.side === 'bottom' || /[R]\d*$/i.test(port.id))),
          )
          .map((port) => port.id)
          .join(';'),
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
    if (!CSV_COLUMNS.includes(column.key))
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
