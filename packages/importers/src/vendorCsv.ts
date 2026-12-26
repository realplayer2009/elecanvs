import { ELECANVS_SCHEMA_VERSION, validateDocument, validateDocumentIntegrity } from '@elecanvs/ir'
import type { Device, DevicePort, ElecanvsDocument } from '@elecanvs/ir'
import { parseCsv, serializeCsv } from './csv.js'
import { createId } from '@elecanvs/ir'

export type VendorCsvKind = 'components' | 'wires' | 'terminals'
export type VendorCsvRowKind = VendorCsvKind

/** Maps canonical IR fields to exact input CSV column names. */
export interface VendorCsvColumnMapping {
  tag?: string
  name?: string
  symbolId?: string
  category?: string
  manufacturer?: string
  spec?: string
  location?: string
  sheetId?: string
  ports?: string
  wireNumber?: string
  source?: string
  sourcePin?: string
  target?: string
  targetPin?: string
  netId?: string
  gauge?: string
  color?: string
  harnessId?: string
  coreId?: string
}

export interface VendorCsvImportOptions {
  kind: VendorCsvKind
  /** Exact header names; explicit fields override detected aliases. */
  columnMap?: VendorCsvColumnMapping
  delimiter?: string
  id?: string
  title?: string
  idPrefix?: string
  vendor?: string
  strict?: boolean
  /** Default true. Set false together with strict to reject unmapped columns. */
  allowUnknownColumns?: boolean
}

export interface VendorCsvImportResult {
  document: ElecanvsDocument
  warnings: string[]
  stats: { rows: number; devices: number; wires: number; skippedRows: number }
}

const COMPONENT_ALIASES: Record<string, string[]> = {
  tag: ['TAG', 'CAT', 'INSTANCE', 'DEVICE_TAG', 'FAMILY', '设备位号', '位号', '元件标记', '位号组'],
  name: ['NAME', 'DESCRIPTION', '设备名称', '名称', '元件名称', '说明'],
  symbolId: ['SYMBOL_ID', 'SYMBOLID', 'SYMBOL', '符号', '符号ID'],
  category: ['CATEGORY', 'FAMILYNAME', 'FAMILY_NAME', '类别', '分类'],
  manufacturer: ['MANUFACTURER', 'MFG', '厂家', '制造商'],
  spec: ['SPEC', 'MODEL', 'PART_NUMBER', 'ASSEMBLY', 'CATALOG', '规格型号', '型号'],
  location: ['LOCATION', '安装位置', '位置'],
  sheetId: ['SHEET', 'SHEETID', 'SHEET_ID', 'SHEET_NAME', '图号', '图纸'],
  ports: ['PORTS', 'PORT', 'PIN', 'PINS', 'PIN_NUMBER', '引脚', '端口', '端子号'],
}

const WIRE_ALIASES: Record<string, string[]> = {
  wireNumber: ['WIRE_NUMBER', 'WIRENO', 'WIRE_NUM', 'WIRENUMBER', '线号', '导线编号'],
  source: ['SOURCE', 'FROM_DEVICE', 'FROM_COMPONENT', 'FROM_TAG', '起点元件', '源设备'],
  sourcePin: ['SOURCE_PIN', 'SOURCE_PORT', 'FROM_PIN', 'FROM_PORT', '源端口', '起点端口'],
  target: ['TARGET', 'TO_DEVICE', 'TO_COMPONENT', 'TO_TAG', '终点元件', '目标设备'],
  targetPin: ['TARGET_PIN', 'TARGET_PORT', 'TO_PIN', 'TO_PORT', '目标端口', '终点端口'],
  netId: ['NET_ID', 'NET', 'NETWORK', 'NETCODE', '网络', '网络名'],
  gauge: ['GAUGE', 'WIRE_SIZE', 'SIZE', '线径', '截面积'],
  color: ['COLOR', 'WIRE_COLOR', '颜色'],
  sheetId: ['SHEET', 'SHEETID', 'SHEET_ID', '图号', '图纸'],
  harnessId: ['HARNESS', 'CABLE', 'WIRE_HARNESS', '线束', '线缆'],
  coreId: ['CORE', 'CORENO', 'CORE_NUMBER', '芯号'],
}

function normalizeHeader(value: string): string {
  return value
    .replace(/^\uFEFF/, '')
    .toUpperCase()
    .replace(/[^A-Z0-9\u3400-\u9fff]/g, '')
}

function detectColumns(headers: string[], kind: VendorCsvKind): VendorCsvColumnMapping {
  const normalized = new Map(headers.map((header) => [normalizeHeader(header), header]))
  const aliases = kind === 'wires' ? WIRE_ALIASES : COMPONENT_ALIASES
  const map: VendorCsvColumnMapping = {}
  for (const [field, names] of Object.entries(aliases)) {
    const match = names.map(normalizeHeader).find((candidate) => normalized.has(candidate))
    if (match) (map as Record<string, string>)[field] = normalized.get(match)!
  }
  return map
}

function resolveColumns(
  headers: string[],
  options: VendorCsvImportOptions,
): VendorCsvColumnMapping {
  const mapping = { ...detectColumns(headers, options.kind), ...options.columnMap }
  const mapped = new Set(Object.values(mapping).filter((value): value is string => Boolean(value)))
  const required = new Set(options.kind === 'wires' ? ['wireNumber', 'source', 'target'] : ['tag'])
  const missingExplicit = Object.entries(options.columnMap ?? {}).filter(
    ([field, header]) => required.has(field) && header && !headers.includes(header),
  )
  if (missingExplicit.length) {
    throw new Error(
      `columnMap 指定了不存在的 CSV 列：${missingExplicit.map(([field, header]) => `${field}=${header}`).join('，')}`,
    )
  }
  if (options.strict && options.allowUnknownColumns === false) {
    const unknown = headers.filter((header) => !mapped.has(header))
    if (unknown.length) throw new Error(`CSV 含未映射列：${unknown.join('，')}`)
  }
  return mapping
}

function field(
  row: Record<string, string>,
  map: VendorCsvColumnMapping,
  key: keyof VendorCsvColumnMapping,
): string | undefined {
  const header = map[key]
  return header ? row[header]?.trim() || undefined : undefined
}

function makePorts(raw: string | undefined, kind: VendorCsvKind): DevicePort[] {
  if (!raw) {
    return [
      { id: 'P1', label: '1', side: 'left', offset: 0.5, electricalType: 'generic' },
      { id: 'P2', label: '2', side: 'right', offset: 0.5, electricalType: 'generic' },
    ]
  }
  const values = raw
    .split(/[;,|/]+/)
    .map((value) => value.trim())
    .filter(Boolean)
  const ports = values.map((value, index) => ({
    id: `P${index + 1}`,
    label: value,
    pinNumber: value,
    side: (index % 2 ? 'right' : 'left') as DevicePort['side'],
    offset: 0.5,
    electricalType: kind === 'terminals' ? ('terminal' as const) : ('generic' as const),
  }))
  return ports.length ? ports : makePorts(undefined, kind)
}

function makeDevice(
  options: VendorCsvImportOptions,
  row: Record<string, string>,
  map: VendorCsvColumnMapping,
  index: number,
): Device {
  const tag = field(row, map, 'tag')!
  const positions = 80 + (index % 8) * 140
  return {
    id: createId(options.idPrefix ?? 'vendor'),
    tag,
    symbolId: field(row, map, 'symbolId') ?? 'generic_component',
    name: field(row, map, 'name') ?? tag,
    category: field(row, map, 'category') ?? (options.kind === 'terminals' ? '端子' : '其他'),
    manufacturer: field(row, map, 'manufacturer'),
    spec: field(row, map, 'spec'),
    location: field(row, map, 'location'),
    sheetId: field(row, map, 'sheetId'),
    width: 80,
    height: 40,
    x: options.kind === 'terminals' ? 80 : positions,
    y: options.kind === 'terminals' ? 80 + index * 60 : 80,
    ports: makePorts(field(row, map, 'ports'), options.kind),
  }
}

/**
 * Tolerant, browser-safe vendor CSV importer for component/terminal lists and wire tables.
 * Missing optional cells are preserved as undefined; invalid rows are reported with line numbers.
 */
export function importVendorCsv(
  source: string,
  options: VendorCsvImportOptions,
): VendorCsvImportResult {
  const parsed = parseCsv(source, { delimiter: options.delimiter })
  if (!parsed.headers.length) throw new Error('CSV 缺少表头')
  const headers = parsed.headers.map((header) => header.replace(/^\uFEFF/, '').trim())
  if (new Set(headers.map(normalizeHeader)).size !== headers.length)
    throw new Error('CSV 含重复表头')
  const map = resolveColumns(headers, options)
  const requiredFields: (keyof VendorCsvColumnMapping)[] =
    options.kind === 'wires' ? ['wireNumber', 'source', 'target'] : ['tag']
  for (const key of requiredFields) {
    if (!map[key]) throw new Error(`CSV 缺少 ${key} 对应列（可用 columnMap 指定）`)
  }
  const errors: string[] = []
  const warnings: string[] = []
  const validRows: { row: Record<string, string>; index: number }[] = []
  parsed.rows.forEach(({ cells, line }, index) => {
    if (options.strict && cells.length !== headers.length) {
      errors.push(`第 ${line} 行列数不匹配：${cells.length} != ${headers.length}`)
      return
    }
    if (cells.length < headers.length)
      warnings.push(`第 ${line} 行缺少 ${headers.length - cells.length} 个末尾字段，已按空值处理`)
    const row: Record<string, string> = {}
    headers.forEach((header, column) => {
      row[header] = cells[column]?.trim() ?? ''
    })
    const missing = requiredFields.filter((key) => !field(row, map, key))
    if (missing.length) {
      const message = `第 ${line} 行缺少 ${missing.join('/')}，已跳过`
      if (options.strict) errors.push(message)
      else warnings.push(message)
      return
    }
    validRows.push({ row, index })
  })
  if (errors.length) throw new Error(`CSV 导入失败：${errors.join('；')}`)

  const devices: Device[] = []
  const deviceByTag = new Map<string, Device>()
  let skippedRows = parsed.rows.length - validRows.length
  if (options.kind !== 'wires') {
    for (const { row, index } of validRows) {
      const device = makeDevice(options, row, map, index)
      devices.push(device)
      if (deviceByTag.has(device.tag)) {
        if (options.strict) throw new Error(`CSV 第 ${index + 2} 行元件位号重复：${device.tag}`)
        warnings.push(`第 ${index + 2} 行元件位号重复：${device.tag}，已保留首项并跳过重复项`)
        skippedRows += 1
        devices.pop()
      } else deviceByTag.set(device.tag, device)
    }
  } else {
    for (const { row, index } of validRows) {
      for (const key of ['source', 'target'] as const) {
        const tag = field(row, map, key)!
        if (!deviceByTag.has(tag)) {
          const device = makeDevice(options, row, { ...map, tag: map[key] }, index)
          deviceByTag.set(tag, device)
          devices.push(device)
        }
      }
    }
  }
  const wires: ElecanvsDocument['wires'] = []
  if (options.kind === 'wires') {
    for (const { row, index } of validRows) {
      const source = deviceByTag.get(field(row, map, 'source')!)!
      const target = deviceByTag.get(field(row, map, 'target')!)!
      const sourcePin = field(row, map, 'sourcePin')
      const targetPin = field(row, map, 'targetPin')
      if (sourcePin) ensurePin(source, sourcePin)
      if (targetPin) ensurePin(target, targetPin)
      const sourcePort = sourcePin
        ? source.ports.find((port) => port.pinNumber === sourcePin || port.id === sourcePin)
        : source.ports[0]
      const targetPort = targetPin
        ? target.ports.find((port) => port.pinNumber === targetPin || port.id === targetPin)
        : target.ports[0]
      if (!sourcePort || !targetPort) {
        const message = `第 ${index + 2} 行端口不存在：${source.tag}.${sourcePin ?? '?'} → ${target.tag}.${targetPin ?? '?'}`
        if (options.strict) throw new Error(`CSV 导入失败：${message}`)
        warnings.push(`${message}，已跳过该导线`)
        skippedRows += 1
        continue
      }
      wires.push({
        id: createId(options.idPrefix ?? 'vendor'),
        label: field(row, map, 'wireNumber')!,
        signalType: 'io_signal',
        source: { deviceId: source.id, portId: sourcePort.id },
        target: { deviceId: target.id, portId: targetPort.id },
        netId: field(row, map, 'netId'),
        gauge: field(row, map, 'gauge'),
        color: field(row, map, 'color'),
        sheetId: field(row, map, 'sheetId'),
        harnessId: field(row, map, 'harnessId'),
        coreId: field(row, map, 'coreId'),
      })
    }
  }
  const sheets = [
    ...new Set(
      validRows
        .map(({ row }) => field(row, map, 'sheetId'))
        .filter((id): id is string => Boolean(id)),
    ),
  ].map((id) => ({ id, name: `Sheet ${id}` }))
  const nets =
    options.kind === 'wires'
      ? [
          ...new Set(
            validRows
              .map(({ row }) => field(row, map, 'netId'))
              .filter((id): id is string => Boolean(id)),
          ),
        ].map((id) => ({ id, name: id, signalType: 'io_signal' as const }))
      : []
  const document: ElecanvsDocument = {
    schemaVersion: ELECANVS_SCHEMA_VERSION,
    id: options.id ?? 'vendor_csv',
    title: options.title ?? `${options.vendor ?? '厂商'} CSV 导入图纸`,
    domain: 'hybrid',
    standard: 'IEC 60617',
    metadata: options.vendor ? { project: options.vendor } : {},
    sheets: sheets.length ? sheets : undefined,
    devices,
    nets,
    wires,
    harnesses: [],
  }
  const compact = definedOnly(document)
  const validation = validateDocument(compact)
  if (!validation.valid)
    throw new Error(
      `CSV 文档校验失败：${validation.issues.map((issue) => `${issue.path} ${issue.message}`).join('；')}`,
    )
  const integrity = validateDocumentIntegrity(compact)
  if (!integrity.valid)
    throw new Error(
      `CSV 引用校验失败：${integrity.issues.map((issue) => `${issue.path} ${issue.message}`).join('；')}`,
    )
  return {
    document: compact,
    warnings,
    stats: { rows: parsed.rows.length, devices: devices.length, wires: wires.length, skippedRows },
  }
}

function definedOnly<T>(value: T): T {
  if (Array.isArray(value)) return value.map((item) => definedOnly(item)) as T
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .filter((entry) => entry[1] !== undefined)
        .map(([key, item]) => [key, definedOnly(item)]),
    ) as T
  }
  return value
}

function ensurePin(device: Device, pin: string): void {
  if (device.ports.some((port) => port.id === pin || port.pinNumber === pin)) return
  const index = device.ports.length
  device.ports.push({
    id: pin,
    label: pin,
    pinNumber: pin,
    side: index % 2 ? 'right' : 'left',
    offset: 0.5,
    electricalType: 'generic',
  })
}

/** Re-export canonical CSV serialization for vendor report round-trips. */
export function serializeVendorCsv(
  headers: string[],
  rows: (string | number | boolean | null | undefined)[][],
): string {
  return serializeCsv(headers, rows)
}
