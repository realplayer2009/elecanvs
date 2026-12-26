import type { DevicePort, ElectricalType, SignalType } from '@elecanvs/ir'

export interface CsvRow {
  /** One-based physical line where the record starts (multiline quoted cells included). */
  line: number
  cells: string[]
}

export interface CsvTable {
  headers: string[]
  rows: CsvRow[]
}

export interface CsvOptions {
  /** Single-character delimiter. Defaults to comma; semicolon and tab are detected. */
  delimiter?: string
  /** Maximum accepted input size in UTF-16 code units (default 10 MiB). */
  maxLength?: number
}

export type CsvColumnMapping = Record<string, string | readonly string[]>
export type CsvFieldValue = string | undefined

export function normalizeHeader(value: string): string {
  return value
    .trim()
    .replace(/^\uFEFF/, '')
    .toLowerCase()
    .replace(/[^a-z0-9\u3400-\u9fff]/g, '')
}

/** RFC 4180-style parser with BOM, CRLF, quoted newlines and uneven-row tolerance. */
export function parseCsv(source: string, options: CsvOptions = {}): CsvTable {
  const text = source.replace(/^\uFEFF/, '')
  const maxLength = options.maxLength ?? 10 * 1024 * 1024
  if (text.length > maxLength) {
    throw new Error(`CSV 超过大小上限（${maxLength} UTF-16 字符）`)
  }
  const delimiter = options.delimiter ?? detectDelimiter(text)
  if (delimiter.length !== 1) throw new Error('CSV delimiter 必须是单个字符')

  const records: CsvRow[] = []
  let cells: string[] = []
  let cell = ''
  let quoted = false
  let line = 1
  let rowLine = 1
  let recordStarted = false
  let index = 0

  const finishRecord = () => {
    if (!recordStarted && cells.length === 0 && cell === '') return
    records.push({ line: rowLine, cells: [...cells, cell] })
    cells = []
    cell = ''
    recordStarted = false
  }

  while (index < text.length) {
    const char = text[index]
    if (quoted) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          cell += '"'
          index += 2
          continue
        }
        quoted = false
      } else {
        if (char === '\n') line += 1
        else if (char === '\r' && text[index + 1] !== '\n') line += 1
        cell += char
      }
      index += 1
      continue
    }
    if (char === '"' && cell === '') {
      quoted = true
      recordStarted = true
    } else if (char === delimiter) {
      cells.push(cell)
      cell = ''
      recordStarted = true
    } else if (char === '\n' || char === '\r') {
      finishRecord()
      if (char === '\r' && text[index + 1] === '\n') index += 1
      line += 1
      rowLine = line
    } else {
      cell += char
      recordStarted = true
    }
    index += 1
  }
  if (quoted) throw new Error(`CSV 第 ${rowLine} 行存在未闭合的引号`)
  finishRecord()

  const headerIndex = records.findIndex((row) => row.cells.some((value) => value.trim() !== ''))
  if (headerIndex === -1) throw new Error('CSV 为空或缺少表头')
  const headers = records[headerIndex].cells.map((value) => value.trim())
  if (headers.some((header) => !header))
    throw new Error(`CSV 第 ${records[headerIndex].line} 行存在空列名`)
  const duplicate = headers.find(
    (header, idx) =>
      headers.findIndex((candidate) => normalizeHeader(candidate) === normalizeHeader(header)) <
      idx,
  )
  if (duplicate) throw new Error(`CSV 表头重复：${duplicate}`)
  return {
    headers,
    rows: records
      .slice(headerIndex + 1)
      .filter((row) => row.cells.some((value) => value.trim() !== '')),
  }
}

function detectDelimiter(text: string): ',' | ';' | '\t' {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? ''
  const candidates: Array<',' | ';' | '\t'> = [',', ';', '\t']
  let best: ',' | ';' | '\t' = ','
  let bestCount = 0
  for (const candidate of candidates) {
    let count = 0
    let quoted = false
    for (let i = 0; i < firstLine.length; i += 1) {
      if (firstLine[i] === '"') quoted = !quoted
      else if (!quoted && firstLine[i] === candidate) count += 1
    }
    if (count > bestCount) {
      best = candidate
      bestCount = count
    }
  }
  return best
}

export function serializeCsv(
  headers: readonly string[],
  rows: readonly (readonly (string | number | boolean | null | undefined)[])[],
): string {
  const encode = (value: string | number | boolean | null | undefined): string => {
    const text = value === undefined || value === null ? '' : String(value)
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
  }
  return (
    [headers.map(encode).join(','), ...rows.map((row) => row.map(encode).join(','))].join('\r\n') +
    '\r\n'
  )
}

export interface ResolvedColumns {
  indexes: Map<string, number>
  missing: string[]
  byHeader: Map<string, string>
}

/** Resolve aliases, with explicit columnMapping entries taking precedence over defaults. */
export function resolveCsvColumns(
  headers: readonly string[],
  aliases: Record<string, readonly string[]>,
  mapping?: CsvColumnMapping,
): ResolvedColumns {
  const normalized = headers.map(normalizeHeader)
  const indexes = new Map<string, number>()
  const byHeader = new Map<string, string>()
  const missing: string[] = []
  for (const [field, defaults] of Object.entries(aliases)) {
    const requested = mapping?.[field]
    const candidates = (requested === undefined ? defaults : [requested].flat()).map(
      normalizeHeader,
    )
    const index = candidates
      .map((candidate) => normalized.indexOf(candidate))
      .find((candidate) => candidate >= 0)
    if (index === undefined || index < 0) missing.push(field)
    else {
      indexes.set(field, index)
      byHeader.set(headers[index], field)
    }
  }
  return { indexes, missing, byHeader }
}

export function csvValue(row: CsvRow, columns: ResolvedColumns, field: string): CsvFieldValue {
  const index = columns.indexes.get(field)
  return index === undefined ? undefined : row.cells[index]?.trim()
}

export function parseFiniteNumber(
  value: string | undefined,
  label: string,
  line: number,
  options: { min?: number; max?: number; integer?: boolean } = {},
): number | undefined {
  if (value === undefined || value === '') return undefined
  const number = Number(value)
  if (
    !Number.isFinite(number) ||
    (options.integer && !Number.isInteger(number)) ||
    (options.min !== undefined && number < options.min) ||
    (options.max !== undefined && number > options.max)
  ) {
    throw new Error(`CSV 第 ${line} 行 ${label} 数值无效：${value}`)
  }
  return number
}

export function inferSignalType(value: string | undefined): SignalType {
  const hint = (value ?? '').trim().toLowerCase()
  if (/(^|[^a-z])(pe|gnd|ground|erre)([^a-z]|$)/.test(hint)) return 'ground'
  if (/(^|[^a-z])(can|canbus|can[-_ ]?bus)([^a-z]|$)/.test(hint)) return 'can_bus'
  if (hint.includes('ethercat')) return 'ethercat'
  if (/(^|[^a-z])(rs[-_ ]?485|modbus)([^a-z]|$)/.test(hint)) return 'rs485'
  if (/(^|[^a-z])(ct|current)([^a-z]|$)/.test(hint)) return 'ct_current'
  if (/(^|[^a-z])(vt|voltage)([^a-z]|$)/.test(hint)) return 'vt_voltage'
  if (hint.includes('pwm')) return 'pwm'
  if (/(^|[^a-z])(safety|emergency|estop|notaus)([^a-z]|$)/.test(hint)) return 'safety'
  if (hint.includes('shield') || hint.includes('schirm')) return 'shield'
  if (/24\s*v(?:dc)?/.test(hint) || hint.includes('24vdc')) return 'power_24v'
  if (/(^|[^a-z])0\s*v([^a-z]|$)/.test(hint)) return 'power_gnd'
  if (
    /(^|[^a-z])(l[123]|n)([^a-z]|$)/.test(hint) ||
    /\b(ac|power|220|230|380|400|415)\b/.test(hint)
  )
    return 'ac_power'
  if (/(^|[^a-z])(io|input|output|sensor|signal)([^a-z]|$)/.test(hint)) return 'io_signal'
  if (/(^|[^a-z])(dc|control|steuerung)([^a-z]|$)/.test(hint)) return 'dc_control'
  return 'generic'
}

export function parseElectricalType(value: string | undefined): ElectricalType | undefined {
  if (!value) return undefined
  const normalized = value
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_')
  const allowed: ElectricalType[] = [
    'power_pos',
    'power_neg',
    'ac_phase',
    'ac_neutral',
    'ct_s1',
    'ct_s2',
    'vt_sec',
    'coil',
    'contact_no',
    'contact_nc',
    'signal_io',
    'can_h',
    'can_l',
    'ethercat',
    'rs485',
    'shield',
    'ground',
    'terminal',
    'generic',
  ]
  return allowed.includes(normalized as ElectricalType) ? (normalized as ElectricalType) : undefined
}

/** Terminal/component CSV pin lists use `1|2|3`; `;` is also accepted inside a cell. */
export function portsFromCsv(
  names: string | undefined,
  count: string | undefined,
  line: number,
  kind: 'terminal' | 'component' = 'component',
): DevicePort[] {
  const explicit =
    names
      ?.split(/[|;]/)
      .map((name) => name.trim())
      .filter(Boolean) ?? []
  const numericCount = count === undefined || count === '' ? 0 : Number(count)
  if (!Number.isInteger(numericCount) || numericCount < 0 || numericCount > 256) {
    throw new Error(`CSV 第 ${line} 行 引脚数量无效：${count}`)
  }
  const total = Math.max(explicit.length, numericCount)
  if (explicit.length > 1 && numericCount > explicit.length) {
    throw new Error(`CSV 第 ${line} 行 引脚数量与引脚名称数量不一致`)
  }
  return Array.from({ length: total }, (_, index) => {
    const id = explicit[index] ?? String(index + 1)
    return {
      id,
      label: id,
      pinNumber: id,
      side: index % 2 === 0 ? 'left' : 'right',
      offset: total === 1 ? 0.5 : Number((0.15 + (index / (total - 1)) * 0.7).toFixed(4)),
      electricalType: kind === 'terminal' ? 'terminal' : 'generic',
    }
  })
}
