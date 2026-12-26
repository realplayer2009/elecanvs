import { runErc } from './erc.js'
import { exportBomCsv, exportWireListCsv } from './exporters.js'
import { exportKicadNetlist } from './kicadNetlist.js'
import { buildNetlist } from './netlist.js'
import { canonicalJson } from './project.js'
import { renderSchematicSheetSvg } from './schematicSvg.js'
import { getDocumentSheets } from './sheets.js'
import { sha256Hex } from './sha256.js'
import { validateDocument, validateDocumentIntegrity } from './validate.js'
import type { DevicePort, ElecanvsDocument, ErcIssue } from './types.js'

export const DELIVERY_FORMAT = 'elecanvs-delivery'
export const DELIVERY_FORMAT_VERSION = 1
export const DELIVERY_GENERATOR = 'elecanvs-delivery-package'
export const DELIVERY_GENERATOR_VERSION = '1.0.0'
export const DEFAULT_DELIVERY_DATE = '1970-01-01'

export type TerminalCardSvgRenderer = (
  devices: ElecanvsDocument['devices'],
  options: { date: string },
) => string

export interface DeliveryPackageOptions {
  /**
   * Required reproducible date, in YYYY-MM-DD form. It is written verbatim to
   * the manifest, report and drawing title blocks; the clock is never read.
   */
  date: string
  /**
   * Optional isomorphic rendering hook. The Node CLI injects terminal-plugin's
   * buildTerminalStripSvg here; browsers can render the default CSV/MD cards.
   */
  terminalCardSvg?: TerminalCardSvgRenderer
}

export interface DeliveryFile {
  /** Relative POSIX path. */
  path: string
  content: string
  sha256: string
}

export interface DeliveryManifestEntry {
  path: string
  mediaType: string
  size: number
  sha256: string
}

export interface DeliveryStatistics {
  sheets: number
  devices: number
  terminalStrips: number
  wires: number
  nets: number
  harnesses: number
  danglingPorts: number
  bomRows: number
}

export interface DeliveryManifest {
  format: typeof DELIVERY_FORMAT
  formatVersion: typeof DELIVERY_FORMAT_VERSION
  generator: {
    name: typeof DELIVERY_GENERATOR
    version: typeof DELIVERY_GENERATOR_VERSION
  }
  date: string
  document: {
    id: string
    title: string
    schemaVersion: string
    revision: string
    sha256: string
  }
  statistics: DeliveryStatistics
  erc: Record<ErcIssue['severity'], number>
  files: DeliveryManifestEntry[]
  /** SHA-256 of canonicalJson(files); manifest.json cannot hash itself. */
  filesSha256: string
  reproducibility: 'deterministic'
}

export interface DeliveryPackage {
  files: DeliveryFile[]
  manifest: DeliveryManifest
  document: ElecanvsDocument
}

export interface DeliveryPackageErrorDetails {
  path: string
  message: string
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/
const encoder = new TextEncoder()

function assertValidDate(date: unknown): asserts date is string {
  if (typeof date !== 'string' || !DATE_PATTERN.test(date)) {
    throw new TypeError('Delivery package date must be a string in YYYY-MM-DD format')
  }
  const parsed = new Date(`${date}T00:00:00.000Z`)
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    throw new TypeError('Delivery package date must be a real calendar date in YYYY-MM-DD format')
  }
}

function utf8Size(content: string): number {
  return encoder.encode(content).byteLength
}

function mediaType(path: string): string {
  if (path.endsWith('.json')) return 'application/json'
  if (path.endsWith('.svg')) return 'image/svg+xml'
  if (path.endsWith('.html')) return 'text/html'
  if (path.endsWith('.csv')) return 'text/csv'
  if (path.endsWith('.net')) return 'text/plain'
  return 'text/markdown'
}

function safeFileStem(value: string, fallback: string): string {
  const slug = value
    .normalize('NFKC')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/^\.+$/, '')
  return slug || fallback
}

function csvCell(value: unknown): string {
  const text = value === undefined || value === null ? '' : String(value)
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

interface TerminalCardRow {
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

function isTerminalDevice(device: ElecanvsDocument['devices'][number]): boolean {
  return device.symbolId === 'terminal_block' || device.symbolId === 'terminal_strip'
}

function terminalCardsRows(doc: ElecanvsDocument): TerminalCardRow[] {
  const netlist = buildNetlist(doc)
  const netNames = new Map(netlist.nets.map((net) => [net.id, net.name]))
  const rows: TerminalCardRow[] = []
  for (const device of doc.devices) {
    if (!isTerminalDevice(device)) continue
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

function terminalCardsCsv(doc: ElecanvsDocument): string {
  const columns: Array<keyof TerminalCardRow> = [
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
  const lines = [columns.join(',')]
  for (const row of terminalCardsRows(doc)) {
    lines.push(columns.map((column) => csvCell(row[column])).join(','))
  }
  return `\uFEFF${lines.join('\n')}\n`
}

function markdownCell(value: unknown): string {
  return String(value ?? '')
    .replace(/\|/g, '\\|')
    .replace(/[\r\n]+/g, ' ')
}

function terminalCardsMarkdown(doc: ElecanvsDocument): string {
  const strips = doc.devices.filter(isTerminalDevice)
  if (strips.length === 0) return '# 端子卡\n\n本文档不含端子排。\n'
  const lines = ['# 端子卡', '']
  const rows = terminalCardsRows(doc)
  for (const device of strips) {
    lines.push(`## ${device.tag} · ${device.name}`, '')
    lines.push(`端子排：${device.tag}`, '')
    lines.push(
      '| 位置 | 柜内侧端口 | 柜外侧端口 | 网络 | 桥接组 |',
      '| --- | --- | --- | --- | --- |',
    )
    for (const row of rows.filter((row) => row.deviceId === device.id)) {
      lines.push(
        `| ${markdownCell(row.position)} | ${markdownCell(row.internalPorts)} | ${markdownCell(row.externalPorts)} | ${markdownCell(row.nets)} | ${markdownCell(row.bridgeGroups)} |`,
      )
    }
    lines.push('')
  }
  return `${lines.join('\n')}\n`
}

function ercSummary(issues: ErcIssue[]): Record<ErcIssue['severity'], number> {
  const summary = { error: 0, warning: 0, info: 0 }
  for (const issue of issues) summary[issue.severity] += 1
  return summary
}

function renderReport(
  doc: ElecanvsDocument,
  date: string,
  stats: DeliveryStatistics,
  issues: ErcIssue[],
): string {
  const summary = ercSummary(issues)
  const lines = [
    '# 电气交付包报告',
    '',
    `- 项目：${doc.title}`,
    `- 文档 ID：${doc.id}`,
    `- 固定日期：${date}`,
    `- 版本：${doc.metadata.revision ?? '-'}`,
    `- 图纸：${stats.sheets} 页；设备：${stats.devices} 个；端子排：${stats.terminalStrips} 个`,
    `- 导线：${stats.wires} 根；网络：${stats.nets} 个；线束：${stats.harnesses} 个；BOM：${stats.bomRows} 行`,
    `- ERC：错误 ${summary.error}，警告 ${summary.warning}，提示 ${summary.info}`,
    '',
    '## ERC 明细',
    '',
  ]
  if (issues.length === 0) lines.push('未发现 ERC 问题。', '')
  else {
    lines.push('| 级别 | 代码 | 说明 | 建议 |', '| --- | --- | --- | --- |')
    for (const issue of issues) {
      lines.push(
        `| ${issue.severity} | ${markdownCell(issue.code)} | ${markdownCell(issue.message)} | ${markdownCell(issue.suggestion)} |`,
      )
    }
    lines.push('')
  }
  lines.push(
    '## 可复现性',
    '',
    '本报告及交付包中的日期、网表与图纸均由调用方提供的固定 date 生成；不读取系统时间，不使用随机值。',
    'manifest.json 列出除自身外每个文件的 UTF-8 字节数与 SHA-256，并以 filesSha256 汇总文件清单。',
    '',
  )
  return lines.join('\n')
}

function renderPrintableHtml(svgs: string[], title: string): string {
  return [
    '<!doctype html>',
    '<html lang="zh-CN">',
    '<head>',
    '<meta charset="utf-8">',
    `<title>${title.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</title>`,
    '<style>@page{size:A3 landscape;margin:8mm}html,body{margin:0;background:#fff}.sheet{break-after:page;page-break-after:always;height:100vh;display:flex;align-items:center;justify-content:center}.sheet:last-child{break-after:auto;page-break-after:auto}svg{display:block;max-width:100%;max-height:100vh}</style>',
    '</head>',
    '<body>',
    ...svgs.map((svg) => `<section class="sheet">${svg}</section>`),
    '</body>',
    '</html>',
    '',
  ].join('\n')
}

/**
 * Build a deterministic delivery package entirely in memory. No filesystem,
 * current time, random value or platform-specific API is used.
 *
 * Throws on invalid IR or an invalid/missing fixed date. Arrays in the input
 * document retain their order, so equivalent canonical JSON produces identical
 * UTF-8 file bytes on every platform.
 */
export function buildDeliveryPackage(
  input: ElecanvsDocument,
  options: DeliveryPackageOptions,
): DeliveryPackage {
  assertValidDate(options?.date)
  const schemaValidation = validateDocument(input)
  if (!schemaValidation.valid) {
    const first = schemaValidation.issues[0]
    throw new TypeError(
      `Invalid Elecanvs document at ${first?.path || '<root>'}: ${first?.message ?? 'schema validation failed'}`,
    )
  }
  const validation = validateDocumentIntegrity(input)
  if (!validation.valid) {
    const details: DeliveryPackageErrorDetails = {
      path: validation.issues[0]?.path ?? '',
      message: validation.issues[0]?.message ?? 'Invalid Elecanvs document',
    }
    throw new TypeError(
      `Invalid Elecanvs document at ${details.path || '<root>'}: ${details.message}`,
    )
  }
  const doc = JSON.parse(canonicalJson(input)) as ElecanvsDocument
  const date = options.date
  const documentJson = canonicalJson(doc)
  const sheets = getDocumentSheets(doc)
  const netlist = buildNetlist(doc)
  const issues = runErc(doc)
  const terminalDevices = doc.devices.filter(isTerminalDevice)
  const stats: DeliveryStatistics = {
    sheets: sheets.length,
    devices: doc.devices.length,
    terminalStrips: terminalDevices.length,
    wires: doc.wires.length,
    nets: netlist.nets.length,
    harnesses: doc.harnesses.length,
    danglingPorts: netlist.danglingPorts.length,
    bomRows: Math.max(0, exportBomCsv(doc).trimEnd().split('\n').length - 1),
  }
  const files = new Map<string, string>()
  const add = (path: string, content: string) => {
    if (files.has(path)) throw new Error(`Duplicate delivery file path: ${path}`)
    files.set(path, content)
  }

  add('document.json', `${documentJson}\n`)
  add('bom.csv', exportBomCsv(doc))
  add('wirelist.csv', exportWireListCsv(doc))
  add('terminal-cards.csv', terminalCardsCsv(doc))
  add('terminal-cards.md', terminalCardsMarkdown(doc))
  add('netlist.net', exportKicadNetlist(doc, { date }))
  add('report.md', renderReport(doc, date, stats, issues))

  const svgPages: string[] = []
  for (const [index, sheet] of sheets.entries()) {
    const svg = renderSchematicSheetSvg(doc, sheet, { date })
    svgPages.push(svg)
    if (index === 0) add('schematic.svg', svg)
    add(`sheets/sheet-${String(index + 1).padStart(2, '0')}.svg`, svg)
  }
  add('schematic.html', renderPrintableHtml(svgPages, doc.title))

  if (terminalDevices.length > 0) {
    if (options.terminalCardSvg) {
      for (const [index, device] of terminalDevices.entries()) {
        const base = safeFileStem(device.tag, `terminal-${index + 1}`)
        let stem = base
        let suffix = 2
        while (files.has(`terminals/${stem}.svg`)) {
          stem = `${base}-${suffix}`
          suffix += 1
        }
        const content = options.terminalCardSvg([device], { date })
        if (typeof content !== 'string' || !content.includes('<svg')) {
          throw new TypeError(`Terminal card renderer did not return SVG for ${device.id}`)
        }
        add(`terminals/${stem}.svg`, content)
      }
    } else {
      // One card per strip, without depending on the terminal-plugin package.
      for (const [index, device] of terminalDevices.entries()) {
        const base = safeFileStem(device.tag, `terminal-${index + 1}`)
        let stem = base
        let suffix = 2
        while (files.has(`terminals/${stem}.md`)) {
          stem = `${base}-${suffix}`
          suffix += 1
        }
        add(
          `terminals/${stem}.md`,
          `# ${device.tag} · ${device.name}\n\n固定日期：${date}\n\n${terminalCardsMarkdown({
            ...doc,
            devices: [device],
          })
            .split('\n')
            .slice(1)
            .join('\n')}`,
        )
      }
    }
  }

  const orderedFiles = [...files.entries()]
    .map(([path, content]) => ({ path, content }))
    .sort((left, right) => (left.path < right.path ? -1 : left.path > right.path ? 1 : 0))
  const entries: DeliveryManifestEntry[] = orderedFiles.map((file) => ({
    path: file.path,
    mediaType: mediaType(file.path),
    size: utf8Size(file.content),
    sha256: sha256Hex(file.content),
  }))
  const manifest: DeliveryManifest = {
    format: DELIVERY_FORMAT,
    formatVersion: DELIVERY_FORMAT_VERSION,
    generator: { name: DELIVERY_GENERATOR, version: DELIVERY_GENERATOR_VERSION },
    date,
    document: {
      id: doc.id,
      title: doc.title,
      schemaVersion: doc.schemaVersion,
      revision: doc.metadata.revision ?? '',
      sha256: sha256Hex(`${documentJson}\n`),
    },
    statistics: stats,
    erc: ercSummary(issues),
    files: entries,
    filesSha256: sha256Hex(canonicalJson(entries)),
    reproducibility: 'deterministic',
  }
  const manifestContent = `${canonicalJson(manifest)}\n`
  return {
    files: [
      ...orderedFiles.map((file) => ({
        ...file,
        sha256: sha256Hex(file.content),
      })),
      { path: 'manifest.json', content: manifestContent, sha256: sha256Hex(manifestContent) },
    ],
    manifest,
    document: doc,
  }
}
