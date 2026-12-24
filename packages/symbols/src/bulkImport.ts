/**
 * Bulk import of external symbol libraries into elecanvs `SymbolDefinition`s.
 *
 * Supported inputs (all parsed in pure TypeScript, no Node built-ins, no DOMParser):
 *  - QElectroTech element files (`.elmt`, versions 0.80 – 0.100+)
 *  - Standalone SVG files (`.svg`)
 *  - symblr symbol packs (`.json`, `schema_version.major === 1`)
 *  - KiCad symbol libraries (`.kicad_sym`, S-expression format of KiCad 6 – 10,
 *    including KiCad 10 `.kicad_symdir` folders holding one file per symbol)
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

export type ExternalSymbolFormat = 'qet-elmt' | 'svg' | 'symblr-pack' | 'kicad-sym'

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
  /**
   * KiCad only: multi-unit symbols (e.g. quad logic gates, dual op-amps) can be imported as one
   * symbol per unit (`all`, default) or just their first unit (`first`).
   */
  kicadUnits?: 'all' | 'first'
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
// KiCad symbol libraries (`.kicad_sym`, S-expression format of KiCad 6 – 10)
// ---------------------------------------------------------------------------

type SExpr = string | SExpr[]

interface KicadSub {
  unit: number
  style: number
  nodes: SExpr[][]
}

interface KicadSymbolNode {
  name: string
  file: string
  extendsName?: string
  properties: Map<string, string>
  subs: KicadSub[]
  direct: SExpr[][]
}

interface KicadEffective {
  name: string
  file: string
  properties: Map<string, string>
  subs: KicadSub[]
  direct: SExpr[][]
}

interface KicadPin {
  x: number
  y: number
  dx: number
  dy: number
  length: number
  number: string
  name: string
  hidden: boolean
  inverted: boolean
}

interface KicadTextInfo {
  text: string
  x: number
  y: number
  angle: number
  size: number
  anchor: 'start' | 'middle' | 'end'
  hidden: boolean
}

const KICAD_GRAPHICS = new Set(['rectangle', 'circle', 'arc', 'polyline', 'bezier', 'text'])
const KICAD_BG_FILL = '#fef3c7'
const KICAD_DEFAULT_LINE_MM = 0.254
const KICAD_PIN_LINE_MM = 0.1524
const KICAD_MIN_EXTENT_MM = 1.27
const KICAD_MIN_SIDE_PX = 8
const KICAD_MAX_DEPTH = 200

/**
 * Parse an S-expression document into nested arrays of atoms (strings).
 * Quoted strings are unescaped (`\"`, `\\`, `\n`, `\t`, `\r`); `;` starts a line comment.
 * Returns null on unbalanced parentheses or an unterminated string.
 */
export function parseSExpr(input: string): SExpr[] | null {
  const text = input.replace(/^\uFEFF/, '')
  const n = text.length
  let i = 0
  const skipSpace = (): void => {
    while (i < n) {
      const ch = text[i]!
      if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') i++
      else if (ch === ';') {
        while (i < n && text[i] !== '\n') i++
      } else break
    }
  }
  const parseList = (depth: number): SExpr[] | null => {
    if (depth > KICAD_MAX_DEPTH) return null
    i++ // consume '('
    const items: SExpr[] = []
    for (;;) {
      skipSpace()
      if (i >= n) return null
      const ch = text[i]!
      if (ch === ')') {
        i++
        return items
      }
      if (ch === '(') {
        const child = parseList(depth + 1)
        if (!child) return null
        items.push(child)
        continue
      }
      if (ch === '"') {
        i++
        let buf = ''
        let closed = false
        while (i < n) {
          const c = text[i]!
          if (c === '\\') {
            const next = text[i + 1]
            if (next === undefined) {
              i++
              break
            }
            buf += next === 'n' ? '\n' : next === 't' ? '\t' : next === 'r' ? '\r' : next
            i += 2
            continue
          }
          if (c === '"') {
            i++
            closed = true
            break
          }
          buf += c
          i++
        }
        if (!closed) return null
        items.push(buf)
        continue
      }
      const start = i
      while (i < n) {
        const c = text[i]!
        if (
          c === ' ' ||
          c === '\t' ||
          c === '\n' ||
          c === '\r' ||
          c === '(' ||
          c === ')' ||
          c === ';' ||
          c === '"'
        )
          break
        i++
      }
      if (i === start) return null
      items.push(text.slice(start, i))
    }
  }
  skipSpace()
  while (i < n && text[i] !== '(') i++
  if (i >= n) return null
  return parseList(0)
}

function sxString(node: SExpr | undefined): string | undefined {
  return typeof node === 'string' ? node : undefined
}

function sxChild(node: SExpr[], name: string): SExpr[] | undefined {
  for (const child of node) {
    if (Array.isArray(child) && sxString(child[0]) === name) return child
  }
  return undefined
}

function sxChildren(node: SExpr[], name: string): SExpr[][] {
  const out: SExpr[][] = []
  for (const child of node) {
    if (Array.isArray(child) && sxString(child[0]) === name) out.push(child)
  }
  return out
}

function sxNumber(node: SExpr | undefined): number | undefined {
  const text = sxString(node)
  if (text === undefined || text.trim() === '') return undefined
  const value = Number(text)
  return Number.isFinite(value) ? value : undefined
}

/** KiCad marks hidden items either as a bare `hide` atom or as `(hide yes)` (newer versions). */
function sxHidden(node: SExpr[] | undefined): boolean {
  if (!node) return false
  if (node.some((item) => item === 'hide')) return true
  const hide = sxChild(node, 'hide')
  if (!hide) return false
  return hide.length === 1 || hide[1] !== 'no'
}

function parseKicadNode(raw: SExpr[], file: string): KicadSymbolNode | null {
  const name = sxString(raw[1])
  if (!name) return null
  const node: KicadSymbolNode = { name, file, properties: new Map(), subs: [], direct: [] }
  for (const child of raw) {
    if (!Array.isArray(child)) continue
    const head = sxString(child[0])
    if (head === 'property') {
      const key = sxString(child[1])
      const value = sxString(child[2])
      if (key !== undefined && value !== undefined) node.properties.set(key, value)
    } else if (head === 'extends') {
      const base = sxString(child[1])
      if (base) node.extendsName = base
    } else if (head === 'symbol') {
      const subName = sxString(child[1]) ?? ''
      const match = /_(\d+)_(\d+)$/.exec(subName)
      const nodes = child.filter((grand): grand is SExpr[] => Array.isArray(grand))
      if (match) node.subs.push({ unit: Number(match[1]), style: Number(match[2]), nodes })
      else node.direct.push(...nodes)
    } else if (head && KICAD_GRAPHICS.has(head)) {
      node.direct.push(child)
    }
  }
  return node
}

function kicadPinDirection(angle: number): { dx: number; dy: number } {
  const a = (((Math.round(angle / 90) * 90) % 360) + 360) % 360
  if (a === 0) return { dx: 1, dy: 0 }
  if (a === 90) return { dx: 0, dy: 1 }
  if (a === 180) return { dx: -1, dy: 0 }
  if (a === 270) return { dx: 0, dy: -1 }
  return { dx: Math.cos((angle * Math.PI) / 180), dy: Math.sin((angle * Math.PI) / 180) }
}

function readKicadPin(node: SExpr[]): KicadPin | null {
  // (pin <electrical-type> <graphic-style> (at x y angle) (length L) (hide yes)? (name "..") (number ".."))
  const style = sxString(node[2]) ?? 'line'
  const at = sxChild(node, 'at')
  const x = sxNumber(at?.[1])
  const y = sxNumber(at?.[2])
  if (x === undefined || y === undefined) return null
  const angle = sxNumber(at?.[3]) ?? 0
  const length = sxNumber(sxChild(node, 'length')?.[1]) ?? 0
  const dir = kicadPinDirection(angle)
  return {
    x,
    y,
    dx: dir.dx,
    dy: dir.dy,
    length,
    number: (sxString(sxChild(node, 'number')?.[1]) ?? '').trim(),
    name: (sxString(sxChild(node, 'name')?.[1]) ?? '').trim(),
    hidden: sxHidden(node),
    inverted: style === 'inverted' || style === 'inverted_clock',
  }
}

function kicadTextInfo(node: SExpr[]): KicadTextInfo {
  const text = sxString(node[1]) ?? ''
  const at = sxChild(node, 'at')
  const x = sxNumber(at?.[1]) ?? 0
  const y = sxNumber(at?.[2]) ?? 0
  const angle = sxNumber(at?.[3]) ?? 0
  const effects = sxChild(node, 'effects')
  const font = effects ? sxChild(effects, 'font') : undefined
  const size = sxNumber(font ? sxChild(font, 'size')?.[1] : undefined) ?? 1.27
  const justify = effects ? sxChild(effects, 'justify') : undefined
  const words = justify ? justify.filter((v): v is string => typeof v === 'string') : []
  const anchor: 'start' | 'middle' | 'end' = words.includes('left')
    ? 'start'
    : words.includes('right')
      ? 'end'
      : 'middle'
  return { text, x, y, angle, size, anchor, hidden: sxHidden(effects) || sxHidden(node) }
}

/** Circumcircle of three points; null when the points are collinear. */
function circleFrom3Points(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
): { cx: number; cy: number; r: number } | null {
  const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by))
  if (Math.abs(d) < 1e-12) return null
  const a2 = ax * ax + ay * ay
  const b2 = bx * bx + by * by
  const c2 = cx * cx + cy * cy
  const ux = (a2 * (by - cy) + b2 * (cy - ay) + c2 * (ay - by)) / d
  const uy = (a2 * (cx - bx) + b2 * (ax - cx) + c2 * (bx - ax)) / d
  const r = Math.hypot(ax - ux, ay - uy)
  return Number.isFinite(r) && r > 1e-9 ? { cx: ux, cy: uy, r } : null
}

/** Convert a KiCad three-point arc (start → mid → end) into SVG arc parameters. */
function kicadArcGeometry(
  a: [number, number],
  m: [number, number],
  b: [number, number],
): { r: number; largeArc: 0 | 1; sweepFlag: 0 | 1; sweep: number } | null {
  const circle = circleFrom3Points(a[0], a[1], m[0], m[1], b[0], b[1])
  if (!circle) return null
  const tau = Math.PI * 2
  const norm = (v: number): number => ((v % tau) + tau) % tau
  const a0 = Math.atan2(a[1] - circle.cy, a[0] - circle.cx)
  const am = Math.atan2(m[1] - circle.cy, m[0] - circle.cx)
  const a1 = Math.atan2(b[1] - circle.cy, b[0] - circle.cx)
  const dMid = norm(am - a0)
  const dEnd = norm(a1 - a0)
  const ccw = dMid <= dEnd
  const sweep = ccw ? dEnd : tau - dEnd
  return { r: circle.r, largeArc: sweep > Math.PI ? 1 : 0, sweepFlag: ccw ? 1 : 0, sweep }
}

function kicadGraphicBounds(node: SExpr[], add: (x: number, y: number) => void): void {
  const head = sxString(node[0])
  if (head === 'rectangle') {
    const a = sxChild(node, 'start')
    const b = sxChild(node, 'end')
    const ax = sxNumber(a?.[1])
    const ay = sxNumber(a?.[2])
    const bx = sxNumber(b?.[1])
    const by = sxNumber(b?.[2])
    if (ax !== undefined && ay !== undefined && bx !== undefined && by !== undefined) {
      add(ax, ay)
      add(bx, by)
    }
  } else if (head === 'circle') {
    const c = sxChild(node, 'center')
    const cx = sxNumber(c?.[1])
    const cy = sxNumber(c?.[2])
    const r = sxNumber(sxChild(node, 'radius')?.[1]) ?? 0
    if (cx !== undefined && cy !== undefined) {
      add(cx - r, cy - r)
      add(cx + r, cy + r)
    }
  } else if (head === 'polyline' || head === 'bezier') {
    for (const p of sxChildren(sxChild(node, 'pts') ?? [], 'xy')) {
      const x = sxNumber(p[1])
      const y = sxNumber(p[2])
      if (x !== undefined && y !== undefined) add(x, y)
    }
  } else if (head === 'arc') {
    const a = sxChild(node, 'start')
    const m = sxChild(node, 'mid')
    const b = sxChild(node, 'end')
    const ax = sxNumber(a?.[1])
    const ay = sxNumber(a?.[2])
    const mx = sxNumber(m?.[1])
    const my = sxNumber(m?.[2])
    const bx = sxNumber(b?.[1])
    const by = sxNumber(b?.[2])
    if (
      ax !== undefined &&
      ay !== undefined &&
      mx !== undefined &&
      my !== undefined &&
      bx !== undefined &&
      by !== undefined
    ) {
      add(ax, ay)
      add(mx, my)
      add(bx, by)
      const arc = kicadArcGeometry([ax, ay], [mx, my], [bx, by])
      if (arc && arc.sweep > Math.PI) {
        const circle = circleFrom3Points(ax, ay, mx, my, bx, by)
        if (circle) {
          add(circle.cx - circle.r, circle.cy - circle.r)
          add(circle.cx + circle.r, circle.cy + circle.r)
        }
      }
    }
  } else if (head === 'text') {
    const t = kicadTextInfo(node)
    if (t.hidden) return
    const w = Math.max(t.text.length, 1) * t.size * 0.8
    const h = t.size * 1.3
    const quarter = Math.round((((t.angle % 360) + 360) % 360) / 90) % 2 === 1
    if (quarter) {
      add(t.x - h / 2, t.y - w / 2)
      add(t.x + h / 2, t.y + w / 2)
    } else {
      const x0 = t.anchor === 'start' ? t.x : t.anchor === 'end' ? t.x - w : t.x - w / 2
      add(x0, t.y - h / 2)
      add(x0 + w, t.y + h / 2)
    }
  }
}

function kicadDashPattern(type: string, width: number): string {
  const dash = fmt(width * 4)
  const gap = fmt(width * 2.5)
  const dot = fmt(width)
  if (type === 'dash') return `${dash} ${gap}`
  if (type === 'dot') return `${dot} ${gap}`
  if (type === 'dash_dot') return `${dash} ${gap} ${dot} ${gap}`
  if (type === 'dash_dot_dot') return `${dash} ${gap} ${dot} ${gap} ${dot} ${gap}`
  return ''
}

function kicadStrokeAttrs(node: SExpr[], minStroke: number, maxStroke: number): string {
  const stroke = sxChild(node, 'stroke')
  const rawWidth = stroke ? (sxNumber(sxChild(stroke, 'width')?.[1]) ?? 0) : 0
  // Keep the KiCad relative weight but clamp the on-screen width into the elecanvs stroke range.
  const width = clamp(rawWidth > 0 ? rawWidth : KICAD_DEFAULT_LINE_MM, minStroke, maxStroke)
  const type = stroke ? (sxString(sxChild(stroke, 'type')?.[1]) ?? 'default') : 'default'
  const pattern = kicadDashPattern(type, width)
  return `stroke-width="${fmt(width)}"${pattern ? ` stroke-dasharray="${pattern}"` : ''}`
}

function kicadPaintAttrs(node: SExpr[], minStroke: number, maxStroke: number): string {
  const fill = sxChild(node, 'fill')
  const fillType = fill ? (sxString(sxChild(fill, 'type')?.[1]) ?? 'none') : 'none'
  const fillColor =
    fillType === 'outline' ? '#0f172a' : fillType === 'background' ? KICAD_BG_FILL : 'none'
  return `fill="${fillColor}" ${kicadStrokeAttrs(node, minStroke, maxStroke)}`
}

function kicadPoints(node: SExpr[]): [number, number][] {
  const points: [number, number][] = []
  for (const p of sxChildren(sxChild(node, 'pts') ?? [], 'xy')) {
    const x = sxNumber(p[1])
    const y = sxNumber(p[2])
    if (x !== undefined && y !== undefined) points.push([x, y])
  }
  return points
}

function kicadGraphicToSvg(node: SExpr[], minStroke: number, maxStroke: number): string | null {
  const head = sxString(node[0])
  if (head === 'rectangle') {
    const a = sxChild(node, 'start')
    const b = sxChild(node, 'end')
    const ax = sxNumber(a?.[1])
    const ay = sxNumber(a?.[2])
    const bx = sxNumber(b?.[1])
    const by = sxNumber(b?.[2])
    if (ax === undefined || ay === undefined || bx === undefined || by === undefined) return null
    return `<rect x="${fmt(Math.min(ax, bx))}" y="${fmt(Math.min(ay, by))}" width="${fmt(Math.abs(bx - ax))}" height="${fmt(Math.abs(by - ay))}" ${kicadPaintAttrs(node, minStroke, maxStroke)}/>`
  }
  if (head === 'circle') {
    const c = sxChild(node, 'center')
    const cx = sxNumber(c?.[1])
    const cy = sxNumber(c?.[2])
    const r = sxNumber(sxChild(node, 'radius')?.[1]) ?? 0
    if (cx === undefined || cy === undefined || !(r > 0)) return null
    return `<circle cx="${fmt(cx)}" cy="${fmt(cy)}" r="${fmt(r)}" ${kicadPaintAttrs(node, minStroke, maxStroke)}/>`
  }
  if (head === 'polyline') {
    const points = kicadPoints(node)
    if (points.length < 2) return null
    const list = points.map((p) => `${fmt(p[0])},${fmt(p[1])}`).join(' ')
    const fill = sxChild(node, 'fill')
    const fillType = fill ? (sxString(sxChild(fill, 'type')?.[1]) ?? 'none') : 'none'
    const tag = fillType !== 'none' ? 'polygon' : 'polyline'
    return `<${tag} points="${list}" ${kicadPaintAttrs(node, minStroke, maxStroke)}/>`
  }
  if (head === 'bezier') {
    const points = kicadPoints(node)
    if (points.length !== 4) return null
    const d = `M ${fmt(points[0]![0])} ${fmt(points[0]![1])} C ${fmt(points[1]![0])} ${fmt(points[1]![1])} ${fmt(points[2]![0])} ${fmt(points[2]![1])} ${fmt(points[3]![0])} ${fmt(points[3]![1])}`
    return `<path d="${d}" fill="none" ${kicadStrokeAttrs(node, minStroke, maxStroke)}/>`
  }
  if (head === 'arc') {
    const a = sxChild(node, 'start')
    const m = sxChild(node, 'mid')
    const b = sxChild(node, 'end')
    const ax = sxNumber(a?.[1])
    const ay = sxNumber(a?.[2])
    const mx = sxNumber(m?.[1])
    const my = sxNumber(m?.[2])
    const bx = sxNumber(b?.[1])
    const by = sxNumber(b?.[2])
    if (
      ax === undefined ||
      ay === undefined ||
      mx === undefined ||
      my === undefined ||
      bx === undefined ||
      by === undefined
    )
      return null
    const arc = kicadArcGeometry([ax, ay], [mx, my], [bx, by])
    if (!arc)
      return `<polyline points="${fmt(ax)},${fmt(ay)} ${fmt(mx)},${fmt(my)} ${fmt(bx)},${fmt(by)}" fill="none" ${kicadStrokeAttrs(node, minStroke, maxStroke)}/>`
    const d = `M ${fmt(ax)} ${fmt(ay)} A ${fmt(arc.r)} ${fmt(arc.r)} 0 ${arc.largeArc} ${arc.sweepFlag} ${fmt(bx)} ${fmt(by)}`
    return `<path d="${d}" fill="none" ${kicadStrokeAttrs(node, minStroke, maxStroke)}/>`
  }
  if (head === 'text') {
    const t = kicadTextInfo(node)
    if (t.hidden || !t.text) return null
    return `<text transform="translate(${fmt(t.x)} ${fmt(t.y)}) scale(1 -1) rotate(${fmt(-t.angle)})" font-size="${fmt(t.size * 1.3)}" font-family="ui-sans-serif, system-ui, sans-serif" text-anchor="${t.anchor}" fill="#0f172a" stroke="none">${escapeXml(t.text)}</text>`
  }
  return null
}

function kicadTagPrefix(reference: string | undefined): string {
  const cleaned = (reference ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '')
    .replace(/^_+|_+$/g, '')
  if (!cleaned) return 'U'
  if (/^[0-9]/.test(cleaned)) return `X${cleaned}`.slice(0, 8)
  return cleaned.slice(0, 8)
}

function kicadPortId(number: string, index: number): string {
  const cleaned = number.replace(/[^A-Za-z0-9_]+/g, '_').replace(/^_+|_+$/g, '')
  return `T${cleaned || String(index + 1)}`
}

function convertKicadSymbol(
  eff: KicadEffective,
  options: SymbolImportOptions,
  sha256: string,
  baseIdOverride?: string,
): SymbolImportResult {
  const result = emptyResult()
  const file = eff.file
  const symbolName = eff.name
  const rawValue = (eff.properties.get('Value') ?? '').trim()
  const value = rawValue || symbolName
  const description = (
    eff.properties.get('Description') ??
    eff.properties.get('ki_description') ??
    ''
  ).trim()
  const keywordsRaw = (eff.properties.get('ki_keywords') ?? '').trim()
  const prefix = kicadTagPrefix(eff.properties.get('Reference'))
  const unitSet = new Set<number>()
  for (const sub of eff.subs) if (sub.unit > 0) unitSet.add(sub.unit)
  const units = unitSet.size > 0 ? [...unitSet].sort((a, b) => a - b) : [0]
  const multiUnit = units.length > 1
  const maxUnit = multiUnit ? units[units.length - 1]! : 1
  const selectedUnits = options.kicadUnits === 'first' ? units.slice(0, 1) : units
  const baseId =
    baseIdOverride ?? deriveSymbolId(options.idPrefix ?? 'kicad', symbolName.replace(/\./g, '_'))
  const maxSize = maxSizeOf(options)
  if (eff.subs.some((s) => s.style >= 2)) {
    result.warnings.push(
      `${file}#${symbolName}: alternate body style (De Morgan) graphics are not imported`,
    )
  }
  if (multiUnit && options.kicadUnits === 'first') {
    result.warnings.push(
      `${file}#${symbolName}: multi-unit symbol — only unit ${units[0]} of ${maxUnit} imported (pass kicadUnits: 'all' to import every unit)`,
    )
  }
  const provBase = {
    format: 'kicad-sym' as const,
    originalId: symbolName,
    originalName: value,
    sha256,
    ...(options.license ? { license: options.license } : {}),
    ...(options.sourceUrl ? { sourceUrl: options.sourceUrl } : {}),
  }
  for (const unit of selectedUnits) {
    const nodes: SExpr[][] = [
      ...eff.direct,
      ...eff.subs
        .filter((s) => (s.unit === 0 || s.unit === unit) && (s.style === 0 || s.style === 1))
        .flatMap((s) => s.nodes),
    ]
    const allPins: KicadPin[] = []
    for (const n of nodes) {
      if (sxString(n[0]) === 'pin') {
        const pin = readKicadPin(n)
        if (pin) allPins.push(pin)
      }
    }
    const visiblePins = allPins.filter((p) => !p.hidden)
    const hiddenCount = allPins.length - visiblePins.length
    const graphics = nodes.filter((n) => {
      const h = sxString(n[0])
      return h !== undefined && KICAD_GRAPHICS.has(h)
    })
    if (graphics.length === 0 && visiblePins.length === 0) {
      result.rejected.push({
        file,
        originalId: symbolName,
        code: 'KICAD_EMPTY_SYMBOL',
        message: `Symbol unit ${unit} has no drawable graphics or visible pins`,
      })
      continue
    }
    let minX = Number.POSITIVE_INFINITY
    let maxX = Number.NEGATIVE_INFINITY
    let minY = Number.POSITIVE_INFINITY
    let maxY = Number.NEGATIVE_INFINITY
    const add = (x: number, y: number): void => {
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
    }
    for (const g of graphics) kicadGraphicBounds(g, add)
    for (const pin of visiblePins) {
      add(pin.x, pin.y)
      add(pin.x + pin.dx * pin.length, pin.y + pin.dy * pin.length)
      if (pin.inverted && pin.length >= 0.9) {
        const bx = pin.x + pin.dx * (pin.length - 0.35)
        const by = pin.y + pin.dy * (pin.length - 0.35)
        add(bx - 0.35, by - 0.35)
        add(bx + 0.35, by + 0.35)
      }
    }
    if (
      !Number.isFinite(minX) ||
      !Number.isFinite(maxX) ||
      !Number.isFinite(minY) ||
      !Number.isFinite(maxY)
    ) {
      result.rejected.push({
        file,
        originalId: symbolName,
        code: 'KICAD_EMPTY_SYMBOL',
        message: `Symbol unit ${unit} has no measurable geometry`,
      })
      continue
    }
    // Pin-only symbols (power flags, op-amp supply units, …) can have a zero-extent box.
    if (maxX - minX < KICAD_MIN_EXTENT_MM) {
      const c = (minX + maxX) / 2
      minX = c - KICAD_MIN_EXTENT_MM / 2
      maxX = c + KICAD_MIN_EXTENT_MM / 2
    }
    if (maxY - minY < KICAD_MIN_EXTENT_MM) {
      const c = (minY + maxY) / 2
      minY = c - KICAD_MIN_EXTENT_MM / 2
      maxY = c + KICAD_MIN_EXTENT_MM / 2
    }
    let widthMm = maxX - minX
    let heightMm = maxY - minY
    let scale = maxSize / Math.max(widthMm, heightMm)
    if (widthMm * scale < KICAD_MIN_SIDE_PX) {
      const extra = KICAD_MIN_SIDE_PX / scale - widthMm
      minX -= extra / 2
      maxX += extra / 2
      widthMm = maxX - minX
    }
    if (heightMm * scale < KICAD_MIN_SIDE_PX) {
      const extra = KICAD_MIN_SIDE_PX / scale - heightMm
      minY -= extra / 2
      maxY += extra / 2
      heightMm = maxY - minY
    }
    scale = maxSize / Math.max(widthMm, heightMm)
    const symbolWidth = Math.max(KICAD_MIN_SIDE_PX, Math.round(widthMm * scale))
    const symbolHeight = Math.max(KICAD_MIN_SIDE_PX, Math.round(heightMm * scale))
    const minStroke = 1.2 / scale
    const maxStroke = 2.2 / scale
    const parts: string[] = []
    for (const g of graphics) {
      const svg = kicadGraphicToSvg(g, minStroke, maxStroke)
      if (svg) parts.push(svg)
    }
    const ports: DevicePort[] = []
    const usedIds = new Set<string>()
    const pinStroke = fmt(clamp(KICAD_PIN_LINE_MM, 1 / scale, 1.8 / scale))
    visiblePins.forEach((pin, index) => {
      const side: DevicePort['side'] =
        pin.dx > 0 ? 'left' : pin.dx < 0 ? 'right' : pin.dy > 0 ? 'bottom' : 'top'
      const rawOffset =
        side === 'left' || side === 'right' ? (maxY - pin.y) / heightMm : (pin.x - minX) / widthMm
      const offset = Math.round(clamp(rawOffset, 0, 1) * 10000) / 10000
      const px = side === 'left' ? minX : side === 'right' ? maxX : minX + offset * widthMm
      const py = side === 'top' ? maxY : side === 'bottom' ? minY : maxY - offset * heightMm
      const innerX = pin.x + pin.dx * pin.length
      const innerY = pin.y + pin.dy * pin.length
      const rawNumber = pin.number
      const basePortId = kicadPortId(rawNumber, index)
      let portId = basePortId
      let suffix = 2
      while (usedIds.has(portId)) portId = `${basePortId}_${suffix++}`
      usedIds.add(portId)
      const label = pin.name && pin.name !== '~' ? pin.name : rawNumber || String(index + 1)
      ports.push({
        id: portId,
        label,
        side,
        offset,
        electricalType: 'generic',
        ...(rawNumber ? { pinNumber: rawNumber } : {}),
      })
      let lineEndX = innerX
      let lineEndY = innerY
      if (pin.inverted && pin.length >= 0.9) {
        const r = 0.35
        const bubbleX = innerX - pin.dx * r
        const bubbleY = innerY - pin.dy * r
        lineEndX = innerX - pin.dx * 2 * r
        lineEndY = innerY - pin.dy * 2 * r
        parts.push(
          `<circle cx="${fmt(bubbleX)}" cy="${fmt(bubbleY)}" r="${fmt(r)}" fill="none" stroke-width="${pinStroke}"/>`,
        )
      }
      if (Math.hypot(lineEndX - px, lineEndY - py) > 1e-6) {
        parts.push(
          `<line x1="${fmt(px)}" y1="${fmt(py)}" x2="${fmt(lineEndX)}" y2="${fmt(lineEndY)}" stroke-width="${pinStroke}"/>`,
        )
      }
    })
    if (ports.length === 0) {
      ports.push(
        { id: 'P1', label: '1', side: 'left', offset: 0.5, electricalType: 'generic' },
        { id: 'P2', label: '2', side: 'right', offset: 0.5, electricalType: 'generic' },
      )
      result.warnings.push(`${file}#${symbolName}: no visible pins — added two fallback side ports`)
    }
    if (hiddenCount > 0) {
      result.warnings.push(`${file}#${symbolName}: skipped ${hiddenCount} hidden pin(s)`)
    }
    const svgBody = `<g transform="scale(${fmt(scale)}) translate(${fmt(-minX)} ${fmt(maxY)}) scale(1 -1)" fill="none" stroke="#0f172a" stroke-width="0.254" stroke-linecap="round" stroke-linejoin="round">${parts.join('')}</g>`
    const unitSuffix = multiUnit ? ` (unit ${unit}/${maxUnit})` : ''
    const displayName = `${value}${unitSuffix}`
    const id = unit === units[0] ? baseId : `${baseId.slice(0, 60)}_u${unit}`
    const nameTokens = value.split(/[^A-Za-z0-9]+/).filter((t) => t.length > 1)
    const keywordTokens = keywordsRaw.split(/\s+/).filter(Boolean)
    const candidate: Record<string, unknown> = {
      id,
      name: displayName,
      nameEn: displayName,
      defaultTagPrefix: prefix,
      category: categoryOf(options),
      domain: 'hybrid',
      standard: 'CUSTOM',
      width: symbolWidth,
      height: symbolHeight,
      accent: '#0f172a',
      svgBody,
      ports,
      descriptionZh: `从 KiCad 符号库导入：${value}${unitSuffix}`,
      descriptionEn: description
        ? `${description}${unitSuffix}`
        : `Imported from the KiCad symbol library: ${value}${unitSuffix}`,
      keywords: uniq(['kicad', 'imported', ...keywordTokens, ...nameTokens]).slice(0, 16),
      aliases: uniq([symbolName, value].filter((x) => x !== displayName)),
    }
    mergeResults(result, finalize(file, candidate, provBase))
  }
  return result
}

function kicadGroupKey(path: string): string | null {
  if (!/\.kicad_sym$/i.test(path)) return null
  const clean = path.replace(/\\/g, '/')
  const slash = clean.lastIndexOf('/')
  return slash >= 0 ? clean.slice(0, slash) : '.'
}

function importKicadGroup(
  files: ExternalSymbolFile[],
  options: SymbolImportOptions,
): SymbolImportResult {
  const result = emptyResult()
  const nodes = new Map<string, KicadSymbolNode>()
  const order: string[] = []
  const shas = new Map<string, string>()
  files.forEach((file, index) => {
    const text = file.content.replace(/^\uFEFF/, '')
    if (/^\s*EESchema-LIBRARY/i.test(text)) {
      result.rejected.push({
        file: file.path,
        code: 'KICAD_LEGACY_FORMAT',
        message:
          'Legacy KiCad 5 .lib format is not supported; open and re-save the library with KiCad 6+ to get .kicad_sym',
      })
      return
    }
    const root = parseSExpr(text)
    if (!root) {
      result.rejected.push({
        file: file.path,
        code: 'KICAD_INVALID_SEXPR',
        message:
          'Not a valid S-expression document (unbalanced parentheses or unterminated string)',
      })
      return
    }
    const head = sxString(root[0])
    let rawSymbols: SExpr[][]
    if (head === 'kicad_symbol_lib') rawSymbols = sxChildren(root, 'symbol')
    else if (head === 'symbol') rawSymbols = [root]
    else {
      result.rejected.push({
        file: file.path,
        code: 'KICAD_INVALID_LIBRARY',
        message: `Expected a (kicad_symbol_lib ...) root, found (${head ?? '?'} ...)`,
      })
      return
    }
    if (rawSymbols.length === 0) {
      result.rejected.push({
        file: file.path,
        code: 'KICAD_NO_SYMBOLS',
        message: 'Library contains no (symbol ...) entries',
      })
      return
    }
    shas.set(file.path, sha256Hex(file.content))
    for (const raw of rawSymbols) {
      const parsed = parseKicadNode(raw, file.path)
      if (!parsed) continue
      let key = parsed.name
      if (nodes.has(key)) key = `${parsed.name}#${index}`
      nodes.set(key, parsed)
      order.push(key)
    }
  })
  // `extends` refers to a parent symbol, either fully qualified ("Device:R") or by short name.
  const alias = new Map<string, string>()
  for (const key of order) {
    const node = nodes.get(key)!
    if (!alias.has(node.name)) alias.set(node.name, key)
    const idx = node.name.lastIndexOf(':')
    if (idx >= 0) {
      const short = node.name.slice(idx + 1)
      if (!alias.has(short)) alias.set(short, key)
    }
  }
  type Resolved =
    KicadEffective | { error: 'KICAD_UNRESOLVED_EXTENDS' | 'KICAD_EXTENDS_CYCLE'; missing?: string }
  const memo = new Map<string, Resolved>()
  const resolve = (key: string, stack: string[]): Resolved => {
    const cached = memo.get(key)
    if (cached) return cached
    const node = nodes.get(key)
    if (!node) return { error: 'KICAD_UNRESOLVED_EXTENDS', missing: key }
    if (stack.includes(key)) return { error: 'KICAD_EXTENDS_CYCLE' }
    let base: KicadEffective | undefined
    if (node.extendsName) {
      const parentKey =
        alias.get(node.extendsName) ?? alias.get(node.extendsName.replace(/^.*:/, ''))
      if (!parentKey) {
        const res: Resolved = { error: 'KICAD_UNRESOLVED_EXTENDS', missing: node.extendsName }
        memo.set(key, res)
        return res
      }
      const parent = resolve(parentKey, [...stack, key])
      if ('error' in parent) {
        memo.set(key, parent)
        return parent
      }
      base = parent
    }
    const effective: KicadEffective = {
      name: node.name,
      file: node.file,
      properties: new Map([...(base?.properties ?? []), ...node.properties]),
      subs: [...(base?.subs ?? []), ...node.subs],
      direct: [...(base?.direct ?? []), ...node.direct],
    }
    memo.set(key, effective)
    return effective
  }
  // Some KiCad names differ only by characters the id slug drops (e.g. "D_Bridge_+AA-" vs
  // "D_Bridge_-AA+"); give the later one a deterministic hash suffix instead of colliding.
  const usedBaseIds = new Set<string>()
  for (const key of order) {
    const node = nodes.get(key)!
    const resolved = resolve(key, [])
    if ('error' in resolved) {
      const inDir = /\.kicad_symdir[\\/]/i.test(node.file)
      const message =
        resolved.error === 'KICAD_EXTENDS_CYCLE'
          ? `Circular extends chain detected for "${node.name}"`
          : `Symbol "${node.name}" extends "${resolved.missing ?? '?'}", which is not available${inDir ? ' (import the whole .kicad_symdir directory)' : ''}`
      result.rejected.push({
        file: node.file,
        originalId: node.name,
        code: resolved.error,
        message,
      })
      continue
    }
    const sha = shas.get(node.file) ?? ''
    let baseId = deriveSymbolId(options.idPrefix ?? 'kicad', resolved.name.replace(/\./g, '_'))
    if (usedBaseIds.has(baseId)) baseId = `${baseId.slice(0, 55)}_${shortHash(resolved.name)}`
    usedBaseIds.add(baseId)
    mergeResults(result, convertKicadSymbol(resolved, options, sha, baseId))
  }
  return result
}

/**
 * Import a KiCad 6 – 10 symbol library (`.kicad_sym`): either a classic multi-symbol file
 * or a single-symbol file from a KiCad 10 `.kicad_symdir` folder. Multi-unit symbols become
 * one elecanvs symbol per unit unless `options.kicadUnits === 'first'`.
 */
export function importKicadSymbolLib(
  content: string,
  options: SymbolImportOptions = {},
): SymbolImportResult {
  const file = options.file ?? 'library.kicad_sym'
  return importKicadGroup([{ path: file, content }], options)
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
  if (ext === '.kicad_sym') return importKicadSymbolLib(file.content, opts)
  return reject(
    file.path,
    'UNSUPPORTED_FORMAT',
    `Unsupported file extension "${ext || '(none)'}" (supported: .elmt, .svg, .json symblr pack, .kicad_sym)`,
  )
}

/**
 * Import many files. Symbols whose derived id collides with an earlier symbol
 * are rejected with `DUPLICATE_ID` so the caller can rename and retry. KiCad
 * files are resolved per directory so `extends` can cross files inside a
 * KiCad 10 `.kicad_symdir` folder.
 */
export function importSymbolFiles(
  files: ExternalSymbolFile[],
  options: SymbolImportOptions = {},
): SymbolImportResult {
  const result = emptyResult()
  const seen = new Map<string, string>()
  const absorb = (filePath: string, one: SymbolImportResult): void => {
    const accepted: SymbolImportResult = emptyResult()
    for (let i = 0; i < one.symbols.length; i++) {
      const symbol = one.symbols[i]!
      const provenance = one.provenance[i]
      const previous = seen.get(symbol.id)
      if (previous !== undefined) {
        result.rejected.push({
          file: provenance?.file ?? filePath,
          originalId: provenance?.originalId,
          code: 'DUPLICATE_ID',
          message: `Symbol id "${symbol.id}" was already imported from ${previous}`,
        })
        continue
      }
      seen.set(symbol.id, provenance?.file ?? filePath)
      accepted.symbols.push(symbol)
      if (provenance) accepted.provenance.push(provenance)
    }
    mergeResults(result, accepted)
    result.rejected.push(...one.rejected)
    result.warnings.push(...one.warnings)
  }
  const groups = new Map<string, ExternalSymbolFile[]>()
  for (const file of files) {
    const key = kicadGroupKey(file.path)
    if (key === null) {
      absorb(file.path, importSymbolFile(file, options))
      continue
    }
    const list = groups.get(key)
    if (list) list.push(file)
    else groups.set(key, [file])
  }
  for (const group of groups.values()) {
    absorb(group[0]!.path, importKicadGroup(group, options))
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
