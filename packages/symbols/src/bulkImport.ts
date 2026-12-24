/**
 * Bulk import of external symbol libraries into elecanvs `SymbolDefinition`s.
 *
 * Supported inputs (all parsed in pure TypeScript, no Node built-ins, no DOMParser):
 *  - QElectroTech element files (`.elmt`, versions 0.80 – 0.100+)
 *  - Standalone SVG files (`.svg`)
 *  - symblr symbol packs (`.json`, `schema_version.major === 1`)
 *
 * Every produced symbol is validated through `normalizeCustomSymbol` so the
 * editor can load the resulting `elecanvs-symbol-pack` JSON as-is (its
 * `symbols` array is accepted by the palette's custom-symbol importer).
 * Provenance (source file, original id, license, pack metadata) is returned
 * alongside the symbols and stored in the pack by `buildSymbolPack`.
 */
import { sha256Hex, type DevicePort } from '@elecanvs/ir'
import type { SymbolDefinition } from './index.js'
import { normalizeCustomSymbol } from './customSymbols.js'

export type ExternalSymbolFormat = 'qet-elmt' | 'svg' | 'symblr-pack'

export interface ExternalSymbolFile {
  /** Logical path (relative path or file name); drives id derivation and provenance. */
  path: string
  content: string
}

export interface SvgPortHint {
  id?: string
  label?: string
  side: DevicePort['side']
  offset: number
}

export interface SymbolImportOptions {
  /** Logical path of the file being imported (used for ids and provenance). */
  file?: string
  /** Override the id prefix (defaults: qet / svg / symblr). */
  idPrefix?: string
  /** Category label shown in the palette (default: 导入符号). */
  categoryLabel?: string
  /** Longest side of an imported symbol in editor units (default 160, min 16). */
  maxSize?: number
  /** SPDX license recorded in provenance when the file itself has none. */
  license?: string
  /** Source URL recorded in provenance. */
  sourceUrl?: string
  /** Preferred name language for QET elements (default: zh, falling back to en). */
  preferLanguage?: 'zh' | 'en'
  /** Ports used for SVG imports (SVG has no port metadata). Defaults to two side ports. */
  svgPorts?: SvgPortHint[]
  /** symblr only: keep just these disciplines (e.g. ['electrical']). */
  disciplines?: string[]
}

export interface SymbolProvenance {
  symbolId: string
  format: ExternalSymbolFormat
  file: string
  originalId?: string
  originalName?: string
  /** SHA-256 of the source file content (hex). */
  sha256?: string
  packId?: string
  packVersion?: string
  publisher?: string
  license?: string
  sourceUrl?: string
  standards?: string[]
}

export interface SymbolImportRejection {
  file: string
  originalId?: string
  code: string
  message: string
}

export interface SymbolImportResult {
  symbols: SymbolDefinition[]
  provenance: SymbolProvenance[]
  rejected: SymbolImportRejection[]
  warnings: string[]
}

export interface ElecanvsSymbolPack {
  format: 'elecanvs-symbol-pack'
  formatVersion: 1
  generator: string
  generatedAt: string
  license?: string
  sourceUrl?: string
  symbols: SymbolDefinition[]
  provenance: SymbolProvenance[]
  rejected: SymbolImportRejection[]
  warnings: string[]
}

const DEFAULT_MAX_SIZE = 160
const DEFAULT_CATEGORY = '导入符号'

// ---------------------------------------------------------------------------
// Small XML reader (tolerant, quote-aware, entity decoding)
// ---------------------------------------------------------------------------

interface XmlNode {
  name: string
  attrs: Record<string, string>
  children: XmlNode[]
  text: string
}

const XML_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
}

/** Decode XML/HTML named and numeric character references. */
export function decodeXmlEntities(input: string): string {
  return input.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]*);/g, (match, body: string) => {
    if (body.startsWith('#')) {
      const hex = body[1] === 'x' || body[1] === 'X'
      const code = hex ? Number.parseInt(body.slice(2), 16) : Number.parseInt(body.slice(1), 10)
      if (Number.isFinite(code) && code > 0 && code <= 0x10ffff) {
        try {
          return String.fromCodePoint(code)
        } catch {
          return match
        }
      }
      return match
    }
    return XML_ENTITIES[body] ?? match
  })
}

/** Parse `name="value"` / `name='value'` pairs from the inside of a start tag. */
export function parseXmlAttributes(source: string): Record<string, string> {
  const attrs: Record<string, string> = {}
  const re = /([A-Za-z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g
  let m: RegExpExecArray | null
  while ((m = re.exec(source)) !== null) {
    attrs[m[1]!] = decodeXmlEntities(m[2] ?? m[3] ?? '')
  }
  return attrs
}

/** Parse an XML document into a lightweight tree. Returns the first element or null. */
export function parseXml(source: string): XmlNode | null {
  const root: XmlNode = { name: '#root', attrs: {}, children: [], text: '' }
  const stack: XmlNode[] = [root]
  const top = () => stack[stack.length - 1]!
  const n = source.length
  let i = 0
  while (i < n) {
    const lt = source.indexOf('<', i)
    if (lt === -1) {
      top().text += decodeXmlEntities(source.slice(i))
      break
    }
    if (lt > i) top().text += decodeXmlEntities(source.slice(i, lt))
    if (source.startsWith('<!--', lt)) {
      const end = source.indexOf('-->', lt + 4)
      i = end === -1 ? n : end + 3
      continue
    }
    if (source.startsWith('<![CDATA[', lt)) {
      const end = source.indexOf(']]>', lt + 9)
      top().text += end === -1 ? source.slice(lt + 9) : source.slice(lt + 9, end)
      i = end === -1 ? n : end + 3
      continue
    }
    if (source[lt + 1] === '?' || source[lt + 1] === '!') {
      const end = source.indexOf('>', lt + 2)
      i = end === -1 ? n : end + 1
      continue
    }
    let j = lt + 1
    let quote = ''
    while (j < n) {
      const ch = source[j]!
      if (quote) {
        if (ch === quote) quote = ''
      } else if (ch === '"' || ch === "'") quote = ch
      else if (ch === '>') break
      j++
    }
    if (j >= n) break
    const raw = source.slice(lt + 1, j)
    i = j + 1
    if (raw.startsWith('/')) {
      const name = raw.slice(1).trim()
      for (let k = stack.length - 1; k > 0; k--) {
        if (stack[k]!.name === name) {
          stack.length = k
          break
        }
      }
      continue
    }
    const selfClosing = raw.endsWith('/')
    const body = selfClosing ? raw.slice(0, -1) : raw
    const m = /^([^\s/>]+)/.exec(body)
    if (!m) continue
    const name = m[1]!
    const node: XmlNode = {
      name,
      attrs: parseXmlAttributes(body.slice(name.length)),
      children: [],
      text: '',
    }
    top().children.push(node)
    if (!selfClosing) stack.push(node)
  }
  return root.children[0] ?? null
}

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

function fmt(n: number): string {
  return String(Math.round(n * 1000) / 1000)
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n))
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function num(value: string | undefined, fallback = Number.NaN): number {
  if (value === undefined) return fallback
  const n = Number.parseFloat(value)
  return Number.isFinite(n) ? n : fallback
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/^([0-9])/, 's_$1')
}

function baseName(path: string): string {
  const clean = path.replace(/\\/g, '/')
  const base = clean.slice(clean.lastIndexOf('/') + 1)
  return base.replace(/\.[^.]+$/, '')
}

/** Short deterministic hash (djb2, 8 hex chars) used to keep path-derived ids unique. */
function shortHash(value: string): string {
  let hash = 5381
  for (let i = 0; i < value.length; i++) hash = ((hash << 5) + hash + value.charCodeAt(i)) >>> 0
  return hash.toString(16).padStart(8, '0')
}

/** Derive a valid symbol id (`^[a-z][a-z0-9_]{1,63}$`) from a prefix and a source path. */
export function deriveSymbolId(prefix: string, path: string, maxLength = 64): string {
  const cleanPrefix = slugify(prefix) || 'sym'
  const slug = slugify(baseName(path))
  let id = slug ? `${cleanPrefix}_${slug}` : cleanPrefix
  if (id.length < 2) id = `${id}_x`
  if (id.length > maxLength) id = id.slice(0, maxLength).replace(/_+$/g, '')
  return id
}

function categoryOf(options: SymbolImportOptions): string {
  return options.categoryLabel?.trim() || DEFAULT_CATEGORY
}

function maxSizeOf(options: SymbolImportOptions): number {
  const value = options.maxSize
  return typeof value === 'number' && Number.isFinite(value) && value >= 16
    ? value
    : DEFAULT_MAX_SIZE
}

function uniq(values: string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of values) {
    const v = raw.trim()
    if (v && !seen.has(v)) {
      seen.add(v)
      out.push(v)
    }
  }
  return out
}

function emptyResult(): SymbolImportResult {
  return { symbols: [], provenance: [], rejected: [], warnings: [] }
}

function reject(
  file: string,
  code: string,
  message: string,
  originalId?: string,
): SymbolImportResult {
  const result = emptyResult()
  result.rejected.push({ file, code, message, ...(originalId ? { originalId } : {}) })
  return result
}

function finalize(
  file: string,
  candidate: Record<string, unknown>,
  provenance: Omit<SymbolProvenance, 'symbolId' | 'file'>,
): SymbolImportResult {
  const checked = normalizeCustomSymbol(candidate)
  if (!checked.valid || !checked.symbol) {
    const result = emptyResult()
    for (const issue of checked.issues) {
      result.rejected.push({
        file,
        code: issue.code,
        message: `${issue.path ? `${issue.path}: ` : ''}${issue.message}`,
        ...(provenance.originalId ? { originalId: provenance.originalId } : {}),
      })
    }
    return result
  }
  const symbol = checked.symbol
  const result = emptyResult()
  result.symbols.push(symbol)
  result.provenance.push({ symbolId: symbol.id, file, ...provenance })
  return result
}

function mergeResults(target: SymbolImportResult, source: SymbolImportResult): void {
  target.symbols.push(...source.symbols)
  target.provenance.push(...source.provenance)
  target.rejected.push(...source.rejected)
  target.warnings.push(...source.warnings)
}

// ---------------------------------------------------------------------------
// QElectroTech `.elmt`
// ---------------------------------------------------------------------------

const QET_COLORS: Record<string, string> = {
  black: '#0f172a',
  noir: '#0f172a',
  white: '#ffffff',
  blanc: '#ffffff',
  red: '#dc2626',
  rouge: '#dc2626',
  green: '#16a34a',
  vert: '#16a34a',
  blue: '#2563eb',
  bleu: '#2563eb',
  yellow: '#eab308',
  jaune: '#eab308',
  cyan: '#06b6d4',
  magenta: '#d946ef',
  orange: '#f97316',
  brown: '#92400e',
  brun: '#92400e',
  gray: '#64748b',
  grey: '#64748b',
  gris: '#64748b',
  lightgray: '#cbd5e1',
  lightgrey: '#cbd5e1',
  darkgray: '#334155',
  darkgrey: '#334155',
  transparent: 'none',
  none: 'none',
}

function qetColor(value: string | undefined, fallback: string): string {
  if (!value) return fallback
  const raw = value.trim().toLowerCase()
  if (raw.startsWith('#') && /^#[0-9a-f]{3,8}$/.test(raw)) return raw
  return QET_COLORS[raw] ?? fallback
}

interface QetStyle {
  stroke: string
  fill: string
  strokeWidth: number
  dash?: string
}

function parseQetStyle(style: string | undefined): QetStyle {
  const map: Record<string, string> = {}
  for (const part of (style ?? '').split(';')) {
    const idx = part.indexOf(':')
    if (idx > 0) map[part.slice(0, idx).trim().toLowerCase()] = part.slice(idx + 1).trim()
  }
  const stroke = qetColor(map.color, '#0f172a')
  const fillRaw = (map.filling ?? 'none').toLowerCase()
  const fill = fillRaw === 'none' ? 'none' : qetColor(fillRaw, '#0f172a')
  const weightRaw = (map['line-weight'] ?? 'normal').toLowerCase()
  const strokeWidth =
    weightRaw === 'thin'
      ? 1
      : weightRaw === 'hight' || weightRaw === 'high'
        ? 2.2
        : weightRaw === 'eleve'
          ? 3
          : /^[0-9.]+$/.test(weightRaw)
            ? clamp(Number.parseFloat(weightRaw), 0.3, 12)
            : 1.4
  const lineStyle = (map['line-style'] ?? 'normal').toLowerCase()
  const dash =
    lineStyle === 'dashed'
      ? '5 3'
      : lineStyle === 'dotted'
        ? '1.2 2.4'
        : lineStyle === 'dashdotted'
          ? '6 2.5 1.2 2.5'
          : undefined
  return { stroke, fill, strokeWidth, ...(dash ? { dash } : {}) }
}

function paint(style: QetStyle, fillOverride?: string): string {
  const fill = fillOverride ?? style.fill
  return `fill="${fill}" stroke="${style.stroke}" stroke-width="${fmt(style.strokeWidth)}"${
    style.dash ? ` stroke-dasharray="${style.dash}"` : ''
  }`
}

function qetPrimitiveToSvg(node: XmlNode): string | null {
  const a = node.attrs
  const style = parseQetStyle(a.style)
  switch (node.name) {
    case 'line': {
      const x1 = num(a.x1)
      const y1 = num(a.y1)
      const x2 = num(a.x2)
      const y2 = num(a.y2)
      if (![x1, y1, x2, y2].every(Number.isFinite)) return null
      return `<line x1="${fmt(x1)}" y1="${fmt(y1)}" x2="${fmt(x2)}" y2="${fmt(y2)}" ${paint(style, 'none')}/>`
    }
    case 'rect': {
      const x = num(a.x, 0)
      const y = num(a.y, 0)
      const w = num(a.width)
      const h = num(a.height)
      if (!(w > 0) || !(h > 0)) return null
      const rx = num(a.rx, 0)
      const ry = num(a.ry, 0)
      const radius =
        rx > 0 || ry > 0 ? ` rx="${fmt(Math.max(0, rx))}" ry="${fmt(Math.max(0, ry || rx))}"` : ''
      return `<rect x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="${fmt(h)}"${radius} ${paint(style)}/>`
    }
    case 'ellipse': {
      const x = num(a.x, 0)
      const y = num(a.y, 0)
      const w = num(a.width)
      const h = num(a.height)
      if (!(w > 0) || !(h > 0)) return null
      return `<ellipse cx="${fmt(x + w / 2)}" cy="${fmt(y + h / 2)}" rx="${fmt(w / 2)}" ry="${fmt(h / 2)}" ${paint(style)}/>`
    }
    case 'circle': {
      const cx = num(a.cx)
      const cy = num(a.cy)
      const r = num(a.r)
      if (![cx, cy, r].every(Number.isFinite) || r <= 0) return null
      return `<circle cx="${fmt(cx)}" cy="${fmt(cy)}" r="${fmt(r)}" ${paint(style)}/>`
    }
    case 'polygon':
    case 'polyline': {
      const points: string[] = []
      if (node.name === 'polyline' && typeof a.points === 'string') {
        points.push(a.points.trim())
      } else {
        const pairs: string[] = []
        for (let idx = 1; idx <= 512; idx++) {
          const x = num(a[`x${idx}`])
          const y = num(a[`y${idx}`])
          if (!Number.isFinite(x) || !Number.isFinite(y)) break
          pairs.push(`${fmt(x)},${fmt(y)}`)
        }
        if (pairs.length >= 2) points.push(pairs.join(' '))
      }
      if (points.length === 0 || points[0]!.length === 0) return null
      const closed = node.name === 'polygon' && a.closed !== 'false'
      return closed
        ? `<polygon points="${escapeXml(points[0]!)}" ${paint(style)}/>`
        : `<polyline points="${escapeXml(points[0]!)}" ${paint(style, 'none')}/>`
    }
    case 'path': {
      const d = (a.d ?? '').trim()
      if (!d) return null
      return `<path d="${escapeXml(d)}" ${paint(style)}/>`
    }
    case 'arc': {
      const x = num(a.x, 0)
      const y = num(a.y, 0)
      const w = num(a.width)
      const h = num(a.height)
      if (!(w > 0) || !(h > 0)) return null
      const start = num(a.start, 0)
      const angle = num(a.angle, 0)
      if (Math.abs(angle) < 0.01) return null
      const cx = x + w / 2
      const cy = y + h / 2
      const rx = w / 2
      const ry = h / 2
      if (Math.abs(angle) >= 359.5) {
        return `<ellipse cx="${fmt(cx)}" cy="${fmt(cy)}" rx="${fmt(rx)}" ry="${fmt(ry)}" ${paint(style, 'none')}/>`
      }
      const rad = (deg: number) => (deg * Math.PI) / 180
      const px = (deg: number) => cx + rx * Math.cos(rad(deg))
      const py = (deg: number) => cy - ry * Math.sin(rad(deg))
      const x1 = px(start)
      const y1 = py(start)
      const x2 = px(start + angle)
      const y2 = py(start + angle)
      const large = Math.abs(angle) > 180 ? 1 : 0
      const sweep = angle < 0 ? 1 : 0
      const d = `M ${fmt(x1)} ${fmt(y1)} A ${fmt(rx)} ${fmt(ry)} 0 ${large} ${sweep} ${fmt(x2)} ${fmt(y2)}`
      return `<path d="${d}" ${paint(style, 'none')}/>`
    }
    case 'text': {
      const text = (a.text ?? node.text ?? '').trim()
      if (!text) return null
      const x = num(a.x, 0)
      const y = num(a.y, 0)
      const fontParts = (a.font ?? '').split(',')
      const fontSize = clamp(num(fontParts[1], 8), 2, 64)
      const fill = qetColor(a.color, style.stroke === 'none' ? '#0f172a' : style.stroke)
      const rotation = num(a.rotation, 0)
      const rotate =
        rotation !== 0 ? ` transform="rotate(${fmt(rotation)} ${fmt(x)} ${fmt(y)})"` : ''
      return `<text x="${fmt(x)}" y="${fmt(y)}" font-size="${fmt(fontSize)}" fill="${
        fill === 'none' ? '#0f172a' : fill
      }" text-anchor="middle" dominant-baseline="central" font-family="sans-serif"${rotate}>${escapeXml(text)}</text>`
    }
    default:
      return null
  }
}

const QET_PRIMITIVES = new Set([
  'line',
  'rect',
  'ellipse',
  'circle',
  'polygon',
  'polyline',
  'path',
  'arc',
  'text',
])

function collectQetNodes(
  node: XmlNode,
  out: { primitives: XmlNode[]; terminals: XmlNode[] },
): void {
  for (const child of node.children) {
    if (child.name === 'dynamic_text' || child.name === 'names' || child.name === 'informations')
      continue
    if (child.name === 'terminal') {
      out.terminals.push(child)
      continue
    }
    if (QET_PRIMITIVES.has(child.name)) {
      out.primitives.push(child)
      continue
    }
    collectQetNodes(child, out)
  }
}

function qetNames(root: XmlNode): Record<string, string> {
  const names: Record<string, string> = {}
  for (const child of root.children) {
    if (child.name !== 'names') continue
    for (const n of child.children) {
      if (n.name !== 'name') continue
      const lang = (n.attrs.lang ?? '').toLowerCase()
      const text = n.text.trim()
      if (lang && text && !names[lang]) names[lang] = text
    }
  }
  return names
}

function qetSide(orientation: string | undefined): DevicePort['side'] | null {
  const raw = (orientation ?? '').trim().toLowerCase()
  if (raw === 'n' || raw === '0' || raw === 'north' || raw === 'top') return 'top'
  if (raw === 's' || raw === '2' || raw === 'south' || raw === 'bottom') return 'bottom'
  if (raw === 'w' || raw === '3' || raw === 'west' || raw === 'left') return 'left'
  if (raw === 'e' || raw === '1' || raw === 'east' || raw === 'right') return 'right'
  return null
}

function qetPorts(
  terminals: XmlNode[],
  geometry: { width: number; height: number; hx: number; hy: number },
): { ports: DevicePort[]; fallback: boolean } {
  const { width, height, hx, hy } = geometry
  const ports: DevicePort[] = []
  const usedIds = new Set<string>()
  terminals.forEach((terminal, index) => {
    const a = terminal.attrs
    const x = num(a.x, 0) + hx
    const y = num(a.y, 0) + hy
    let side = qetSide(a.orientation)
    if (!side) {
      // No orientation: pick the nearest edge.
      const distances: Array<[DevicePort['side'], number]> = [
        ['left', Math.abs(x)],
        ['right', Math.abs(width - x)],
        ['top', Math.abs(y)],
        ['bottom', Math.abs(height - y)],
      ]
      distances.sort((p, q) => p[1] - q[1])
      side = distances[0]![0]
    }
    const rawName = (a.name ?? '').trim()
    const label = rawName || String(index + 1)
    const baseId = `T${slugify(label) || String(index + 1)}`
    let id = baseId
    let counter = 2
    while (usedIds.has(id)) id = `${baseId}_${counter++}`
    usedIds.add(id)
    const offset = clamp(side === 'left' || side === 'right' ? y / height : x / width, 0, 1)
    ports.push({
      id,
      label,
      side,
      offset: Math.round(offset * 10000) / 10000,
      electricalType: 'generic',
    })
  })
  if (ports.length > 0) return { ports, fallback: false }
  return {
    fallback: true,
    ports: [
      { id: 'P1', label: '1', side: 'left', offset: 0.5, electricalType: 'generic' },
      { id: 'P2', label: '2', side: 'right', offset: 0.5, electricalType: 'generic' },
    ],
  }
}

/**
 * Import one QElectroTech `.elmt` element (version 0.80 through 0.100+).
 * `dynamic_text` placeholders are skipped: elecanvs renders device tag/name labels itself.
 */
export function importQetElement(
  content: string,
  options: SymbolImportOptions = {},
): SymbolImportResult {
  const file = options.file ?? 'element.elmt'
  const root = parseXml(content)
  if (!root || root.name !== 'definition') {
    return reject(file, 'QET_INVALID_XML', 'Not a QElectroTech element: missing <definition> root')
  }
  const width = num(root.attrs.width)
  const height = num(root.attrs.height)
  if (!(width > 0) || !(height > 0)) {
    return reject(file, 'QET_MISSING_DIMENSIONS', 'Element has no valid width/height attributes')
  }
  const hx = num(root.attrs.hotspot_x, 0)
  const hy = num(root.attrs.hotspot_y, 0)

  const collected = { primitives: [] as XmlNode[], terminals: [] as XmlNode[] }
  collectQetNodes(root, collected)
  const shapes = collected.primitives.map(qetPrimitiveToSvg).filter((s): s is string => s !== null)
  if (shapes.length === 0) {
    return reject(file, 'QET_NO_GRAPHICS', 'Element contains no drawable primitives')
  }

  const { ports, fallback } = qetPorts(collected.terminals, { width, height, hx, hy })
  const names = qetNames(root)
  const zh = names.zh ?? names.zh_cn ?? names.zh_tw
  const en = names.en ?? names.en_us ?? names.en_gb
  const prefer = options.preferLanguage ?? 'zh'
  const primary =
    (prefer === 'zh' ? (zh ?? en) : (en ?? zh)) ?? Object.values(names)[0] ?? baseName(file)
  const nameEn = en ?? primary
  const nameZh = zh ?? primary

  const maxSize = maxSizeOf(options)
  const scale = Math.min(1, maxSize / Math.max(width, height))
  const symbolWidth = Math.max(8, Math.round(width * scale))
  const symbolHeight = Math.max(8, Math.round(height * scale))
  const inner = `<g transform="translate(${fmt(hx)} ${fmt(hy)})" fill="none" stroke-linecap="round" stroke-linejoin="round">${shapes.join(
    '',
  )}</g>`
  const svgBody = scale < 1 ? `<g transform="scale(${fmt(scale)})">${inner}</g>` : inner

  const isIec = /(?:^|[\\/])en_60617[\\/]/i.test(file) || /en_60617/i.test(file)
  const isElectric = /(?:^|[\\/])10_electric[\\/]/i.test(file) || file.includes('10_electric')
  const standard = isIec ? 'IEC 60617' : 'CUSTOM'
  const pathTokens = file
    .replace(/\\/g, '/')
    .split('/')
    .flatMap((segment) => segment.replace(/\.[^.]+$/, '').split(/[_\-\s]+/))
    .filter((token) => token.length > 2 && !/^\d+$/.test(token))

  // Basenames repeat across QET categories (11% of the upstream collection), so
  // directory-qualified paths get a short deterministic path hash suffix.
  const baseId = deriveSymbolId(options.idPrefix ?? 'qet', file)
  const id = /[\\/]/.test(file) ? `${baseId.slice(0, 55)}_${shortHash(file)}` : baseId
  const candidate: Record<string, unknown> = {
    id,
    name: primary,
    nameEn,
    defaultTagPrefix: 'U',
    category: categoryOf(options),
    domain: isElectric ? 'power-secondary' : 'hybrid',
    standard,
    ...(isIec ? { standardReference: 'IEC 60617 (QElectroTech en_60617 collection)' } : {}),
    width: symbolWidth,
    height: symbolHeight,
    accent: '#0f172a',
    svgBody,
    ports,
    descriptionZh: `从 QElectroTech 元件库导入：${nameZh}`,
    descriptionEn: `Imported from the QElectroTech element library: ${nameEn}`,
    keywords: uniq(['qet', 'qelectrotech', 'imported', nameZh, nameEn, ...pathTokens]).slice(0, 16),
    aliases: uniq([...(zh && zh !== primary ? [zh] : []), ...(en && en !== primary ? [en] : [])]),
  }

  const result = finalize(file, candidate, {
    format: 'qet-elmt',
    originalId: root.attrs.uuid ?? baseName(file),
    originalName: en ?? zh ?? primary,
    sha256: sha256Hex(content),
    ...(options.license ? { license: options.license } : {}),
    ...(options.sourceUrl ? { sourceUrl: options.sourceUrl } : {}),
    ...(isIec ? { standards: ['IEC 60617'] } : {}),
  })
  if (fallback && result.symbols.length > 0) {
    result.warnings.push(`${file}: no <terminal> found; added two fallback side ports`)
  }
  return result
}

// ---------------------------------------------------------------------------
// SVG
// ---------------------------------------------------------------------------

const SVG_ROOT_PRESENTATION = [
  'fill',
  'fill-opacity',
  'fill-rule',
  'stroke',
  'stroke-width',
  'stroke-opacity',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-miterlimit',
  'stroke-dasharray',
  'stroke-dashoffset',
  'opacity',
  'color',
  'clip-rule',
  'font-family',
  'font-size',
  'text-anchor',
] as const

function stripDangerousSvg(markup: string): string {
  return markup
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<\s*script\b[^>]*>[\s\S]*?<\s*\/\s*script\s*>/gi, '')
    .replace(/<\s*script\b[^>]*\/>/gi, '')
    .replace(/<\s*style\b[^>]*>[\s\S]*?<\s*\/\s*style\s*>/gi, '')
    .replace(/<\s*(title|desc|metadata)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '')
}

/**
 * Import a standalone SVG file as a symbol.
 * SVG carries no port metadata: pass `svgPorts` or accept two default side ports.
 */
export function importSvgSymbol(
  content: string,
  options: SymbolImportOptions = {},
): SymbolImportResult {
  const file = options.file ?? 'symbol.svg'
  const open = /<svg\b([^>]*)>/i.exec(content)
  if (!open) return reject(file, 'SVG_INVALID', 'Missing <svg> root element')
  const rootAttrs = parseXmlAttributes(open[1] ?? '')
  const openEnd = open.index + open[0].length
  const closeIdx = content.toLowerCase().lastIndexOf('</svg>')
  if (closeIdx < openEnd) {
    return reject(file, 'SVG_INVALID', 'SVG root is empty or not closed')
  }
  const titleMatch = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(content)
  const title = titleMatch ? decodeXmlEntities(titleMatch[1]!).trim() : ''

  let viewBox: [number, number, number, number] | null = null
  const vb = (rootAttrs.viewBox ?? rootAttrs.viewbox ?? '').trim()
  if (vb) {
    const parts = vb.split(/[\s,]+/).map(Number)
    if (parts.length === 4 && parts.every(Number.isFinite) && parts[2]! > 0 && parts[3]! > 0) {
      viewBox = [parts[0]!, parts[1]!, parts[2]!, parts[3]!]
    }
  }
  if (!viewBox) {
    const w = num((rootAttrs.width ?? '').replace(/px$/i, ''))
    const h = num((rootAttrs.height ?? '').replace(/px$/i, ''))
    if (w > 0 && h > 0) viewBox = [0, 0, w, h]
  }
  if (!viewBox) {
    return reject(file, 'SVG_MISSING_VIEWBOX', 'SVG needs a viewBox or numeric width/height')
  }
  const [minX, minY, vbW, vbH] = viewBox

  let inner = content.slice(openEnd, closeIdx)
  // Keep the first <title> as the symbol name before stripping metadata.
  inner = stripDangerousSvg(inner).replace(/>\s+</g, '><').trim()
  if (!inner) return reject(file, 'SVG_EMPTY', 'SVG has no drawable content')

  const maxSize = maxSizeOf(options)
  const scale = Math.min(1, maxSize / Math.max(vbW, vbH))
  const width = clamp(Math.round(vbW * scale), 8, 2000)
  const height = clamp(Math.round(vbH * scale), 8, 2000)
  const inherited = SVG_ROOT_PRESENTATION.filter((k) => rootAttrs[k] !== undefined)
    .map((k) => `${k}="${escapeXml(rootAttrs[k]!)}"`)
    .join(' ')
  const transform = `scale(${fmt(scale)}) translate(${fmt(-minX)} ${fmt(-minY)})`
  const svgBody = `<g transform="${transform}"${inherited ? ` ${inherited}` : ''}>${inner}</g>`

  const hints = options.svgPorts
  const ports: DevicePort[] = []
  if (hints && hints.length > 0) {
    hints.forEach((hint, index) => {
      ports.push({
        id: hint.id?.trim() || `P${index + 1}`,
        label: hint.label?.trim() || String(index + 1),
        side: hint.side,
        offset: clamp(Number.isFinite(hint.offset) ? hint.offset : 0.5, 0, 1),
        electricalType: 'generic',
      })
    })
  } else {
    ports.push(
      { id: 'P1', label: '1', side: 'left', offset: 0.5, electricalType: 'generic' },
      { id: 'P2', label: '2', side: 'right', offset: 0.5, electricalType: 'generic' },
    )
  }
  const name = title || baseName(file)
  const candidate: Record<string, unknown> = {
    id: deriveSymbolId(options.idPrefix ?? 'svg', file),
    name,
    nameEn: title || undefined,
    defaultTagPrefix: 'U',
    category: categoryOf(options),
    domain: 'hybrid',
    standard: 'CUSTOM',
    width,
    height,
    accent: '#0f172a',
    svgBody,
    ports,
    descriptionZh: `从 SVG 文件导入：${name}`,
    descriptionEn: `Imported from an SVG file: ${name}`,
    keywords: uniq(['svg', 'imported', name]).slice(0, 16),
  }
  const result = finalize(file, candidate, {
    format: 'svg',
    originalName: title || baseName(file),
    sha256: sha256Hex(content),
    ...(options.license ? { license: options.license } : {}),
    ...(options.sourceUrl ? { sourceUrl: options.sourceUrl } : {}),
  })
  if (result.symbols.length > 0 && !(hints && hints.length > 0)) {
    result.warnings.push(`${file}: no svgPorts given; added two fallback side ports`)
  }
  return result
}

// ---------------------------------------------------------------------------
// symblr packs
// ---------------------------------------------------------------------------

interface SymblrPort {
  id?: unknown
  x?: unknown
  y?: unknown
  nx?: unknown
  ny?: unknown
  label?: unknown
}

function symblrSide(port: SymblrPort, x: number, y: number): DevicePort['side'] {
  const nx = typeof port.nx === 'number' && Number.isFinite(port.nx) ? port.nx : 0
  const ny = typeof port.ny === 'number' && Number.isFinite(port.ny) ? port.ny : 0
  if (Math.abs(nx) > Math.abs(ny)) return nx < 0 ? 'left' : 'right'
  if (Math.abs(ny) > Math.abs(nx)) return ny < 0 ? 'top' : 'bottom'
  // Zero or diagonal normal: fall back to the nearest edge.
  const distances: Array<[DevicePort['side'], number]> = [
    ['left', x],
    ['right', 1 - x],
    ['top', y],
    ['bottom', 1 - y],
  ]
  distances.sort((p, q) => p[1] - q[1])
  return distances[0]![0]
}

/**
 * Import a symblr v1 pack JSON (`manifest` + `symbols[]`, CC0-1.0 data packs).
 * See https://github.com/ml-rust/symblr for the upstream format.
 */
export function importSymblrPack(
  content: string,
  options: SymbolImportOptions = {},
): SymbolImportResult {
  const file = options.file ?? 'pack.json'
  let parsed: unknown
  try {
    parsed = JSON.parse(content)
  } catch (error) {
    return reject(file, 'SYMBLR_INVALID_JSON', `Invalid JSON: ${(error as Error).message}`)
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return reject(file, 'SYMBLR_INVALID_PACK', 'symblr pack must be a JSON object')
  }
  const pack = parsed as Record<string, unknown>
  const manifest =
    typeof pack.manifest === 'object' && pack.manifest !== null
      ? (pack.manifest as Record<string, unknown>)
      : null
  if (!manifest || !Array.isArray(pack.symbols)) {
    return reject(
      file,
      'SYMBLR_INVALID_PACK',
      'symblr pack needs a manifest object and a symbols array',
    )
  }
  const schema = manifest.schema_version as Record<string, unknown> | undefined
  if (schema && typeof schema === 'object' && schema.major !== undefined && schema.major !== 1) {
    return reject(
      file,
      'SYMBLR_UNSUPPORTED_VERSION',
      `Unsupported symblr schema_version.major=${String(schema.major)} (only 1 is supported)`,
    )
  }
  const packId = typeof manifest.pack_id === 'string' ? manifest.pack_id : undefined
  const packVersion = typeof manifest.version === 'string' ? manifest.version : undefined
  const publisher = typeof manifest.publisher === 'string' ? manifest.publisher : undefined
  const packLicense =
    (typeof manifest.data_license === 'string' ? manifest.data_license : undefined) ??
    options.license
  const maxSize = maxSizeOf(options)
  const disciplines = options.disciplines

  const result = emptyResult()
  const packSha = sha256Hex(content)
  for (const raw of pack.symbols as unknown[]) {
    if (typeof raw !== 'object' || raw === null) {
      result.rejected.push({
        file,
        code: 'SYMBLR_INVALID_SYMBOL',
        message: 'Symbol entry is not an object',
      })
      continue
    }
    const s = raw as Record<string, unknown>
    const originalId = typeof s.id === 'string' ? s.id : undefined
    const rejectSymbol = (code: string, message: string) => {
      result.rejected.push({ file, code, message, ...(originalId ? { originalId } : {}) })
    }
    if (!originalId) {
      rejectSymbol('SYMBLR_INVALID_SYMBOL', 'Symbol is missing an id')
      continue
    }
    const discipline = typeof s.discipline === 'string' ? s.discipline : ''
    if (disciplines && disciplines.length > 0 && !disciplines.includes(discipline)) continue
    const geometry =
      typeof s.geometry === 'object' && s.geometry !== null
        ? (s.geometry as Record<string, unknown>)
        : null
    const vb =
      geometry && typeof geometry.view_box === 'object' && geometry.view_box !== null
        ? (geometry.view_box as Record<string, unknown>)
        : null
    const markup = geometry && typeof geometry.markup === 'string' ? geometry.markup.trim() : ''
    if (!vb || !markup) {
      rejectSymbol('SYMBLR_INVALID_SYMBOL', 'Symbol needs geometry.view_box and geometry.markup')
      continue
    }
    const minX = typeof vb.min_x === 'number' ? vb.min_x : 0
    const minY = typeof vb.min_y === 'number' ? vb.min_y : 0
    const vbW = typeof vb.width === 'number' ? vb.width : 0
    const vbH = typeof vb.height === 'number' ? vb.height : 0
    if (!(vbW > 0) || !(vbH > 0)) {
      rejectSymbol('SYMBLR_INVALID_SYMBOL', 'geometry.view_box width/height must be positive')
      continue
    }
    const strokeWidth =
      typeof geometry!.default_stroke_width === 'number' && geometry!.default_stroke_width > 0
        ? clamp(geometry!.default_stroke_width, 0.25, 16)
        : 1.5
    const scale = Math.min(maxSize / Math.max(vbW, vbH), 4)
    const width = clamp(Math.round(vbW * scale), 8, 2000)
    const height = clamp(Math.round(vbH * scale), 8, 2000)
    const transform = `scale(${fmt(scale)}) translate(${fmt(-minX)} ${fmt(-minY)})`
    const svgBody = `<g transform="${transform}" fill="none" stroke="#0f172a" stroke-width="${fmt(
      strokeWidth,
    )}" stroke-linecap="round" stroke-linejoin="round">${stripDangerousSvg(markup)}</g>`

    const rawPorts = Array.isArray(s.ports) ? (s.ports as SymblrPort[]) : []
    const ports: DevicePort[] = []
    const usedIds = new Set<string>()
    rawPorts.forEach((port, index) => {
      if (typeof port !== 'object' || port === null) return
      const x = clamp(typeof port.x === 'number' && Number.isFinite(port.x) ? port.x : 0.5, 0, 1)
      const y = clamp(typeof port.y === 'number' && Number.isFinite(port.y) ? port.y : 0.5, 0, 1)
      const side = symblrSide(port, x, y)
      const rawId = typeof port.id === 'string' && port.id.trim() ? port.id.trim() : `P${index + 1}`
      const baseId = `T${slugify(rawId) || String(index + 1)}`
      let id = baseId
      let counter = 2
      while (usedIds.has(id)) id = `${baseId}_${counter++}`
      usedIds.add(id)
      ports.push({
        id,
        label: typeof port.label === 'string' && port.label.trim() ? port.label.trim() : rawId,
        side,
        offset: Math.round((side === 'left' || side === 'right' ? y : x) * 10000) / 10000,
        electricalType: 'generic',
      })
    })
    if (ports.length === 0) {
      ports.push(
        { id: 'P1', label: '1', side: 'left', offset: 0.5, electricalType: 'generic' },
        { id: 'P2', label: '2', side: 'right', offset: 0.5, electricalType: 'generic' },
      )
      result.warnings.push(`${file}#${originalId}: no ports in pack; added two fallback side ports`)
    }

    const standards = Array.isArray(s.standards)
      ? (s.standards as Array<Record<string, unknown>>).filter((x) => x && typeof x === 'object')
      : []
    const standardCodes = standards.map((x) =>
      `${String(x.organization ?? '')} ${String(x.code ?? '')}`.trim(),
    )
    const isIec = standardCodes.some((code) => /IEC\s*60617/i.test(code))
    const category = typeof s.category === 'string' && s.category.trim() ? s.category.trim() : ''
    const name = typeof s.name === 'string' && s.name.trim() ? s.name.trim() : originalId
    const description = typeof s.description === 'string' ? s.description.trim() : ''
    const tags = Array.isArray(s.tags)
      ? s.tags.filter((t): t is string => typeof t === 'string')
      : []
    const candidate: Record<string, unknown> = {
      // symblr ids are usually reverse-DNS style ("vendor.series.fuse"); dots are part of the
      // name, not a file extension, so flatten them before deriving the slug.
      id: deriveSymbolId(options.idPrefix ?? 'symblr', originalId.replace(/\./g, '_')),
      name,
      nameEn: name,
      defaultTagPrefix: 'U',
      category: category ? `${categoryOf(options)} · ${category}` : categoryOf(options),
      domain: discipline === 'electrical' ? 'power-secondary' : 'hybrid',
      standard: isIec ? 'IEC 60617' : 'CUSTOM',
      ...(standards.length > 0
        ? {
            standardReference: standards
              .map((x) =>
                `${String(x.organization ?? '')} ${String(x.code ?? '')}${
                  x.clause ? ` ${String(x.clause)}` : ''
                }`.trim(),
              )
              .join('; ')
              .slice(0, 200),
          }
        : {}),
      width,
      height,
      accent: '#0f172a',
      svgBody,
      ports,
      ...(description ? { descriptionEn: description } : {}),
      keywords: uniq(['symblr', 'imported', ...tags]).slice(0, 16),
    }
    const symbolResult = finalize(file, candidate, {
      format: 'symblr-pack',
      originalId,
      originalName: name,
      sha256: packSha,
      ...(packId ? { packId } : {}),
      ...(packVersion ? { packVersion } : {}),
      ...(publisher ? { publisher } : {}),
      ...(packLicense ? { license: packLicense } : {}),
      ...(options.sourceUrl ? { sourceUrl: options.sourceUrl } : {}),
      ...(standards.length > 0 ? { standards: standardCodes } : {}),
    })
    mergeResults(result, symbolResult)
  }
  return result
}

// ---------------------------------------------------------------------------
// Batch entry points
// ---------------------------------------------------------------------------

/** Import a single external file, dispatching on its extension. */
export function importSymbolFile(
  file: ExternalSymbolFile,
  options: SymbolImportOptions = {},
): SymbolImportResult {
  const ext = (/\.[^.\\/]+$/.exec(file.path)?.[0] ?? '').toLowerCase()
  const opts: SymbolImportOptions = { ...options, file: file.path }
  if (ext === '.elmt') return importQetElement(file.content, opts)
  if (ext === '.svg') return importSvgSymbol(file.content, opts)
  if (ext === '.json') return importSymblrPack(file.content, opts)
  return reject(
    file.path,
    'UNSUPPORTED_FORMAT',
    `Unsupported file extension "${ext || '(none)'}" (supported: .elmt, .svg, .json symblr pack)`,
  )
}

/**
 * Import many files. Symbols whose derived id collides with an earlier symbol
 * are rejected with `DUPLICATE_ID` so the caller can rename and retry.
 */
export function importSymbolFiles(
  files: ExternalSymbolFile[],
  options: SymbolImportOptions = {},
): SymbolImportResult {
  const result = emptyResult()
  const seen = new Map<string, string>()
  for (const file of files) {
    const one = importSymbolFile(file, options)
    const accepted: SymbolImportResult = emptyResult()
    for (let i = 0; i < one.symbols.length; i++) {
      const symbol = one.symbols[i]!
      const provenance = one.provenance[i]
      const previous = seen.get(symbol.id)
      if (previous !== undefined) {
        result.rejected.push({
          file: file.path,
          originalId: provenance?.originalId,
          code: 'DUPLICATE_ID',
          message: `Symbol id "${symbol.id}" was already imported from ${previous}`,
        })
        continue
      }
      seen.set(symbol.id, file.path)
      accepted.symbols.push(symbol)
      if (provenance) accepted.provenance.push(provenance)
    }
    mergeResults(result, accepted)
    result.rejected.push(...one.rejected)
    result.warnings.push(...one.warnings)
  }
  return result
}

/** Wrap an import result into the `elecanvs-symbol-pack` JSON consumed by the editor palette. */
export function buildSymbolPack(
  result: SymbolImportResult,
  meta: {
    generatedAt?: string
    generator?: string
    license?: string
    sourceUrl?: string
  } = {},
): ElecanvsSymbolPack {
  return {
    format: 'elecanvs-symbol-pack',
    formatVersion: 1,
    generator: meta.generator ?? 'elecanvs-symbol-import',
    generatedAt: meta.generatedAt ?? new Date().toISOString(),
    ...(meta.license ? { license: meta.license } : {}),
    ...(meta.sourceUrl ? { sourceUrl: meta.sourceUrl } : {}),
    symbols: result.symbols,
    provenance: result.provenance,
    rejected: result.rejected,
    warnings: result.warnings,
  }
}
