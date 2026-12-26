import { ELECANVS_SCHEMA_VERSION, validateDocument, validateDocumentIntegrity } from '@elecanvs/ir'
import type {
  Device,
  DevicePort,
  DiagramDomain,
  DiagramStandard,
  ElecanvsDocument,
  Net,
  Sheet,
  Wire,
} from '@elecanvs/ir'
import { serializeCsv } from './csv.js'
import { encodeXml, parseXmlDocument, xmlChild, xmlChildren, xmlText } from './xml.js'
import type { XmlNode } from './xml.js'

export const EPLAN_OPEN_SUBSET_FORMAT = 'eplan-open-subset'
export const EPLAN_OPEN_SUBSET_VERSION = '1'

export interface EplanExchangeExportOptions {
  /** Fixed updatedAt value. Defaults to document metadata, then the Unix epoch. */
  date?: string
}

export interface EplanExchangeExportResult {
  /** Authoritative XML file content. */
  text: string
  /** XML plus deterministic CSV review tables. */
  files: Record<string, string>
  warnings: string[]
  stats: { sheets: number; devices: number; terminals: number; wires: number; nets: number }
}

export interface EplanExchangeImportOptions {
  id?: string
  title?: string
}

export interface EplanExchangeImportResult {
  document: ElecanvsDocument
  warnings: string[]
  stats: { sheets: number; devices: number; terminals: number; wires: number; nets: number }
}

const SIGNAL_TYPES = new Set([
  'dc_control',
  'ac_power',
  'ct_current',
  'vt_voltage',
  'power_24v',
  'power_gnd',
  'can_bus',
  'ethercat',
  'rs485',
  'pwm',
  'io_signal',
  'safety',
  'shield',
  'ground',
  'generic',
])
const ELECTRICAL_TYPES = new Set([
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
])
const PORT_SIDES = new Set(['top', 'bottom', 'left', 'right'])
const TERMINAL_KINDS = new Set([
  'feed_through',
  'test',
  'ground',
  'fuse',
  'disconnect',
  'double_level',
])
const PAPER_SIZES = new Set(['A4', 'A3', 'A2', 'A1', 'A0'])
const SHEET_KINDS = new Set(['overview', 'subdiagram', 'detail'])
const DOMAINS = new Set(['power-secondary', 'robotics-harness', 'hybrid'])
const STANDARDS = new Set(['GB/T 4728', 'IEC 60617', 'CUSTOM'])

function attrs(values: Record<string, string | number | boolean | undefined>): string {
  return Object.entries(values)
    .filter((entry): entry is [string, string | number | boolean] => entry[1] !== undefined)
    .map(([key, value]) => ` ${key}="${encodeXml(String(value))}"`)
    .join('')
}

function element(
  name: string,
  values: Record<string, string | number | boolean | undefined>,
  children: string[] = [],
): string {
  const opening = `<${name}${attrs(values)}`
  return children.length ? `${opening}>${children.join('')}</${name}>` : `${opening}/>`
}

function textElement(name: string, value: string | undefined): string {
  return value === undefined ? '' : `<${name}>${encodeXml(value)}</${name}>`
}

function isTerminal(device: Device): boolean {
  return (
    device.symbolId === 'terminal_block' ||
    device.symbolId === 'terminal_strip' ||
    /terminal|端子|klemme/i.test(`${device.category} ${device.name}`)
  )
}

function sheetList(doc: ElecanvsDocument): Sheet[] {
  return doc.sheets?.length ? doc.sheets : [{ id: 'S1', name: doc.title || 'Sheet 1' }]
}

function exportXml(
  doc: ElecanvsDocument,
  date: string,
): { text: string; stats: EplanExchangeExportResult['stats'] } {
  const sheets = sheetList(doc)
  const sheetIds = new Set(sheets.map((sheet) => sheet.id))
  const deviceIds = new Set(doc.devices.map((device) => device.id))
  const warnings: string[] = []
  let exportedWires = 0
  for (const key of ['groups', 'references', 'powerBuses', 'harnesses'] as const) {
    if (doc[key]?.length) warnings.push(`开放子集不导出 ${key}，已跳过 ${doc[key]?.length} 项`)
  }

  const metadata = doc.metadata
  const metadataXml = element(
    'Metadata',
    {
      schemaVersion: ELECANVS_SCHEMA_VERSION,
      id: doc.id,
      title: doc.title,
      domain: doc.domain,
      standard: doc.standard,
      date,
    },
    [
      textElement('Author', metadata.author),
      textElement('Project', metadata.project),
      textElement('ProjectCode', metadata.projectCode),
      textElement('Revision', metadata.revision),
      textElement('Description', metadata.description),
      metadata.revisionNumber === undefined
        ? ''
        : element('RevisionNumber', { value: metadata.revisionNumber }),
    ],
  )

  const sheetsXml = element(
    'Sheets',
    {},
    sheets.map((sheet) =>
      element('Sheet', {
        id: sheet.id,
        name: sheet.name,
        folioNumber: sheet.folioNumber,
        description: sheet.description,
        paperSize: sheet.paperSize,
        scale: sheet.scale,
        standard: sheet.standard,
        parentSheetId: sheet.parentSheetId,
        sheetKind: sheet.sheetKind,
        order: sheet.order,
      }),
    ),
  )

  const devicesXml = element(
    'Devices',
    {},
    doc.devices.map((device) => {
      if (device.sheetId && !sheetIds.has(device.sheetId)) {
        throw new Error(`设备 ${device.tag} 引用了不存在的图纸：${device.sheetId}`)
      }
      const meta = Object.entries(device.meta ?? {}).map(([name, value]) =>
        element('Meta', { name, value, type: typeof value }),
      )
      return element(
        'Device',
        {
          id: device.id,
          tag: device.tag,
          symbolId: device.symbolId,
          name: device.name,
          category: device.category,
          width: device.width,
          height: device.height,
          x: device.x,
          y: device.y,
          rotation: device.rotation,
          location: device.location,
          spec: device.spec,
          manufacturer: device.manufacturer,
          crossRefGroup: device.crossRefGroup,
          sheetId: device.sheetId,
          childSheetId: device.childSheetId,
          itemKind: device.itemKind,
        },
        [
          ...meta,
          ...device.ports.map((port) =>
            element('Port', {
              id: port.id,
              label: port.label,
              side: port.side,
              offset: port.offset,
              electricalType: port.electricalType,
              pinNumber: port.pinNumber,
              voltage: port.voltage,
              maxCurrentA: port.maxCurrentA,
              optional: port.optional,
              disabled: port.disabled,
              terminalKind: port.terminalKind,
              terminalSide: port.terminalSide,
            }),
          ),
          ...(device.bridges ?? []).map((bridge) =>
            element('Bridge', {
              fromPortId: bridge.fromPortId,
              toPortId: bridge.toPortId,
              label: bridge.label,
              kind: bridge.kind,
              groupId: bridge.groupId,
            }),
          ),
        ],
      )
    }),
  )

  const netsXml = element(
    'Nets',
    {},
    doc.nets.map((net) =>
      element('Net', {
        id: net.id,
        name: net.name,
        signalType: net.signalType,
        voltage: net.voltage,
        color: net.color,
        description: net.description,
      }),
    ),
  )

  const wireXml: string[] = []
  for (const wire of doc.wires) {
    const validSource =
      deviceIds.has(wire.source.deviceId) &&
      doc.devices
        .find((device) => device.id === wire.source.deviceId)
        ?.ports.some((port) => port.id === wire.source.portId)
    const validTarget =
      deviceIds.has(wire.target.deviceId) &&
      doc.devices
        .find((device) => device.id === wire.target.deviceId)
        ?.ports.some((port) => port.id === wire.target.portId)
    if (!validSource || !validTarget) {
      warnings.push(`导线 ${wire.id} 的端点不在开放子集内，已跳过`)
      continue
    }
    if (wire.sheetId && !sheetIds.has(wire.sheetId)) {
      throw new Error(`导线 ${wire.id} 引用了不存在的图纸：${wire.sheetId}`)
    }
    if (wire.harnessId && !doc.harnesses?.some((harness) => harness.id === wire.harnessId)) {
      warnings.push(`导线 ${wire.id} 引用的线束不在开放子集内，已清除 harnessId`)
    }
    exportedWires += 1
    wireXml.push(
      element(
        'Wire',
        {
          id: wire.id,
          label: wire.label,
          sheetId: wire.sheetId,
          netId: wire.netId,
          signalType: wire.signalType,
          sourceDeviceId: wire.source.deviceId,
          sourcePortId: wire.source.portId,
          targetDeviceId: wire.target.deviceId,
          targetPortId: wire.target.portId,
          voltage: wire.voltage,
          gauge: wire.gauge,
          color: wire.color,
          harnessId:
            wire.harnessId && doc.harnesses?.some((harness) => harness.id === wire.harnessId)
              ? wire.harnessId
              : undefined,
          coreId: wire.coreId,
          shielded: wire.shielded,
          twistedPair: wire.twistedPair,
          notes: wire.notes,
        },
        (wire.vertices ?? []).map((point) => element('Vertex', { x: point.x, y: point.y })),
      ),
    )
  }

  const text =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    `<ElecanvsExchange format="${EPLAN_OPEN_SUBSET_FORMAT}" version="${EPLAN_OPEN_SUBSET_VERSION}">\n` +
    metadataXml +
    sheetsXml +
    devicesXml +
    netsXml +
    element('Wires', {}, wireXml) +
    '\n</ElecanvsExchange>\n'
  return {
    text,
    stats: {
      sheets: sheets.length,
      devices: doc.devices.length,
      terminals: doc.devices.filter(isTerminal).length,
      wires: exportedWires,
      nets: doc.nets.length,
    },
  }
}

/** Export a documented, deterministic EPLAN-style open XML/CSV subset (not EPLAN's private format). */
export function exportEplanExchange(
  doc: ElecanvsDocument,
  options: EplanExchangeExportOptions = {},
): EplanExchangeExportResult {
  const date = options.date ?? doc.metadata.updatedAt ?? '1970-01-01T00:00:00.000Z'
  const { text, stats } = exportXml(doc, date)
  const sheets = sheetList(doc)
  const validEndpoints = deviceIdsAndPorts(doc)
  const files: Record<string, string> = {
    'eplan-exchange.xml': text,
    'sheets.csv': serializeCsv(
      ['SHEET_ID', 'NAME', 'FOLIO', 'PARENT_SHEET_ID', 'DESCRIPTION'],
      sheets.map((sheet) => [
        sheet.id,
        sheet.name,
        sheet.folioNumber ?? '',
        sheet.parentSheetId ?? '',
        sheet.description ?? '',
      ]),
    ),
    'devices.csv': serializeCsv(
      ['DEVICE_ID', 'TAG', 'SYMBOL_ID', 'NAME', 'CATEGORY', 'MANUFACTURER', 'SPEC', 'SHEET_ID'],
      doc.devices.map((device) => [
        device.id,
        device.tag,
        device.symbolId,
        device.name,
        device.category,
        device.manufacturer ?? '',
        device.spec ?? '',
        device.sheetId ?? '',
      ]),
    ),
    'terminals.csv': serializeCsv(
      ['TERMINAL_ID', 'TAG', 'NAME', 'MANUFACTURER', 'SPEC', 'SHEET_ID', 'PORTS'],
      doc.devices
        .filter(isTerminal)
        .map((device) => [
          device.id,
          device.tag,
          device.name,
          device.manufacturer ?? '',
          device.spec ?? '',
          device.sheetId ?? '',
          device.ports.map((port) => port.pinNumber ?? port.id).join('|'),
        ]),
    ),
    'wires.csv': serializeCsv(
      [
        'WIRE_ID',
        'WIRE_NUMBER',
        'NET_ID',
        'SOURCE_DEVICE',
        'SOURCE_PORT',
        'TARGET_DEVICE',
        'TARGET_PORT',
        'GAUGE',
        'COLOR',
      ],
      doc.wires
        .filter(
          (wire) =>
            validEndpoints.has(`${wire.source.deviceId}:${wire.source.portId}`) &&
            validEndpoints.has(`${wire.target.deviceId}:${wire.target.portId}`),
        )
        .map((wire) => [
          wire.id,
          wire.label,
          wire.netId ?? '',
          wire.source.deviceId,
          wire.source.portId,
          wire.target.deviceId,
          wire.target.portId,
          wire.gauge ?? '',
          wire.color ?? '',
        ]),
    ),
  }
  const warnings: string[] = []
  for (const key of ['groups', 'references', 'powerBuses', 'harnesses'] as const) {
    if (doc[key]?.length) warnings.push(`开放子集不导出 ${key}，已跳过 ${doc[key]?.length} 项`)
  }
  const invalidWires = doc.wires.length - stats.wires
  if (invalidWires > 0) warnings.push(`${invalidWires} 根导线的端点不在开放子集内，已跳过`)
  return { text, files, warnings, stats }
}

function deviceIdsAndPorts(doc: ElecanvsDocument): Set<string> {
  return new Set(
    doc.devices.flatMap((device) => device.ports.map((port) => `${device.id}:${port.id}`)),
  )
}

function required(node: XmlNode | undefined, path: string): XmlNode {
  if (!node) throw new Error(`EPLAN 开放交换 XML 缺少 ${path}`)
  return node
}

function requiredAttr(node: XmlNode, name: string, path: string): string {
  const value = node.attrs[name]
  if (value === undefined || value.trim() === '')
    throw new Error(`EPLAN 开放交换 XML ${path} 缺少 ${name}`)
  return value
}

/** The IR validator rejects present-but-undefined object properties. */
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

function optionalAttr(node: XmlNode, name: string): string | undefined {
  const value = node.attrs[name]
  return value === undefined || value === '' ? undefined : value
}

function numberAttr(
  node: XmlNode,
  name: string,
  path: string,
  fallback?: number | null,
): number | undefined {
  const value = node.attrs[name]
  if (value === undefined || value.trim() === '') {
    if (fallback !== undefined) return fallback ?? undefined
    throw new Error(`EPLAN 开放交换 XML ${path} 缺少 ${name}`)
  }
  const parsed = Number(value)
  if (!Number.isFinite(parsed))
    throw new Error(`EPLAN 开放交换 XML ${path}.${name} 不是有限数值：${value}`)
  return parsed
}

function boolAttr(node: XmlNode, name: string): boolean | undefined {
  const value = node.attrs[name]
  if (value === undefined || value === '') return undefined
  if (value !== 'true' && value !== 'false')
    throw new Error(`EPLAN 开放交换 XML ${name} 必须是 true/false`)
  return value === 'true'
}

function enumAttr<T extends string>(
  node: XmlNode,
  name: string,
  allowed: Set<string>,
  fallback?: T,
): T | undefined {
  const value = optionalAttr(node, name)
  if (value === undefined) return fallback
  if (!allowed.has(value)) throw new Error(`EPLAN 开放交换 XML ${name} 值无效：${value}`)
  return value as T
}

function parsePort(node: XmlNode, deviceTag: string): DevicePort {
  const path = `设备 ${deviceTag} 的端口`
  const id = requiredAttr(node, 'id', path)
  const label = optionalAttr(node, 'label') ?? id
  const side = enumAttr(node, 'side', PORT_SIDES, 'left')!
  const offset = numberAttr(node, 'offset', path, 0.5)!
  if (offset < 0 || offset > 1)
    throw new Error(`EPLAN 开放交换 XML ${path} ${id} 的 offset 必须在 0..1`)
  const maxCurrentA = numberAttr(node, 'maxCurrentA', path, null)
  if (maxCurrentA !== undefined && maxCurrentA < 0)
    throw new Error(`EPLAN 开放交换 XML ${path} ${id} 的 maxCurrentA 不能为负`)
  return {
    id,
    label,
    side,
    offset,
    electricalType: enumAttr(node, 'electricalType', ELECTRICAL_TYPES, 'generic')!,
    pinNumber: optionalAttr(node, 'pinNumber'),
    voltage: optionalAttr(node, 'voltage'),
    maxCurrentA,
    optional: boolAttr(node, 'optional'),
    disabled: boolAttr(node, 'disabled'),
    terminalKind: enumAttr(node, 'terminalKind', TERMINAL_KINDS),
    terminalSide: optionalAttr(node, 'terminalSide') as DevicePort['terminalSide'],
  }
}

function parseDevice(node: XmlNode): Device {
  const path = 'Devices/Device'
  const id = requiredAttr(node, 'id', path)
  const tag = requiredAttr(node, 'tag', path)
  const ports = xmlChildren(node, 'Port').map((port) => parsePort(port, tag))
  const meta: Record<string, string | number | boolean> = {}
  for (const entry of xmlChildren(node, 'Meta')) {
    const name = requiredAttr(entry, 'name', `${path}/Meta`)
    const value = requiredAttr(entry, 'value', `${path}/Meta`)
    const type = optionalAttr(entry, 'type') ?? 'string'
    if (type === 'number') {
      const parsed = Number(value)
      if (!Number.isFinite(parsed)) throw new Error(`设备 ${tag} 的 Meta ${name} 数值无效`)
      meta[name] = parsed
    } else if (type === 'boolean') {
      if (value !== 'true' && value !== 'false')
        throw new Error(`设备 ${tag} 的 Meta ${name} 布尔值无效`)
      meta[name] = value === 'true'
    } else meta[name] = value
  }
  const width = numberAttr(node, 'width', path)!
  const height = numberAttr(node, 'height', path)!
  if (width <= 0 || height <= 0) throw new Error(`设备 ${tag} 的宽度和高度必须大于 0`)
  return {
    id,
    tag,
    symbolId: requiredAttr(node, 'symbolId', path),
    name: requiredAttr(node, 'name', path),
    category: requiredAttr(node, 'category', path),
    width,
    height,
    x: numberAttr(node, 'x', path)!,
    y: numberAttr(node, 'y', path)!,
    rotation: numberAttr(node, 'rotation', path, null),
    location: optionalAttr(node, 'location'),
    spec: optionalAttr(node, 'spec'),
    manufacturer: optionalAttr(node, 'manufacturer'),
    crossRefGroup: optionalAttr(node, 'crossRefGroup'),
    sheetId: optionalAttr(node, 'sheetId'),
    childSheetId: optionalAttr(node, 'childSheetId'),
    itemKind: enumAttr(node, 'itemKind', new Set(['electrical', 'annotation'])),
    ports,
    bridges: xmlChildren(node, 'Bridge').length
      ? xmlChildren(node, 'Bridge').map((bridge) => ({
          fromPortId: requiredAttr(bridge, 'fromPortId', `${path}/Bridge`),
          toPortId: requiredAttr(bridge, 'toPortId', `${path}/Bridge`),
          label: optionalAttr(bridge, 'label'),
          kind: optionalAttr(bridge, 'kind') as 'jumper' | 'shorting_bar',
          groupId: optionalAttr(bridge, 'groupId'),
        }))
      : undefined,
    meta: Object.keys(meta).length ? meta : undefined,
  }
}

/** Import the documented elecanvs EPLAN-style open subset; rejects malformed data and bad references. */
export function importEplanExchange(
  source: string,
  options: EplanExchangeImportOptions = {},
): EplanExchangeImportResult {
  const root = parseXmlDocument(source)
  if (root.name !== 'ElecanvsExchange' || root.attrs.format !== EPLAN_OPEN_SUBSET_FORMAT) {
    throw new Error('不是受支持的 EPLAN 风格开放交换 XML（format 必须为 eplan-open-subset）')
  }
  if (root.attrs.version !== EPLAN_OPEN_SUBSET_VERSION) {
    throw new Error(`不支持的 EPLAN 开放子集版本：${root.attrs.version ?? '(missing)'}`)
  }
  const metadata = required(xmlChild(root, 'Metadata'), 'Metadata')
  const sheets: Sheet[] = xmlChildren(xmlChild(root, 'Sheets'), 'Sheet').map((node) => ({
    id: requiredAttr(node, 'id', 'Sheets/Sheet'),
    name: requiredAttr(node, 'name', 'Sheets/Sheet'),
    folioNumber: optionalAttr(node, 'folioNumber'),
    description: optionalAttr(node, 'description'),
    paperSize: enumAttr(node, 'paperSize', PAPER_SIZES) as Sheet['paperSize'],
    scale: optionalAttr(node, 'scale'),
    standard: enumAttr(node, 'standard', STANDARDS) as Sheet['standard'],
    parentSheetId: optionalAttr(node, 'parentSheetId'),
    sheetKind: enumAttr(node, 'sheetKind', SHEET_KINDS) as Sheet['sheetKind'],
    order: numberAttr(node, 'order', 'Sheets/Sheet', null),
  }))
  const devices = xmlChildren(xmlChild(root, 'Devices'), 'Device').map(parseDevice)
  const nets: Net[] = xmlChildren(xmlChild(root, 'Nets'), 'Net').map((node) => ({
    id: requiredAttr(node, 'id', 'Nets/Net'),
    name: requiredAttr(node, 'name', 'Nets/Net'),
    signalType: enumAttr(node, 'signalType', SIGNAL_TYPES, 'generic')!,
    voltage: optionalAttr(node, 'voltage'),
    color: optionalAttr(node, 'color'),
    description: optionalAttr(node, 'description'),
  }))
  const deviceMap = new Map(devices.map((device) => [device.id, device]))
  const wires: Wire[] = xmlChildren(xmlChild(root, 'Wires'), 'Wire').map((node) => {
    const path = 'Wires/Wire'
    const id = requiredAttr(node, 'id', path)
    const sourceDeviceId = requiredAttr(node, 'sourceDeviceId', path)
    const sourcePortId = requiredAttr(node, 'sourcePortId', path)
    const targetDeviceId = requiredAttr(node, 'targetDeviceId', path)
    const targetPortId = requiredAttr(node, 'targetPortId', path)
    const source = deviceMap.get(sourceDeviceId)
    const target = deviceMap.get(targetDeviceId)
    if (!source?.ports.some((port) => port.id === sourcePortId)) {
      throw new Error(`导线 ${id} 的源端口不存在：${sourceDeviceId}.${sourcePortId}`)
    }
    if (!target?.ports.some((port) => port.id === targetPortId)) {
      throw new Error(`导线 ${id} 的目标端口不存在：${targetDeviceId}.${targetPortId}`)
    }
    return {
      id,
      label: requiredAttr(node, 'label', path),
      sheetId: optionalAttr(node, 'sheetId'),
      netId: optionalAttr(node, 'netId'),
      signalType: enumAttr(node, 'signalType', SIGNAL_TYPES, 'generic')!,
      source: { deviceId: sourceDeviceId, portId: sourcePortId },
      target: { deviceId: targetDeviceId, portId: targetPortId },
      voltage: optionalAttr(node, 'voltage'),
      gauge: optionalAttr(node, 'gauge'),
      color: optionalAttr(node, 'color'),
      harnessId: optionalAttr(node, 'harnessId'),
      coreId: optionalAttr(node, 'coreId'),
      shielded: boolAttr(node, 'shielded'),
      twistedPair: boolAttr(node, 'twistedPair'),
      notes: optionalAttr(node, 'notes'),
      vertices: xmlChildren(node, 'Vertex').length
        ? xmlChildren(node, 'Vertex').map((point) => ({
            x: numberAttr(point, 'x', `${path}/Vertex`)!,
            y: numberAttr(point, 'y', `${path}/Vertex`)!,
          }))
        : undefined,
    }
  })
  const revisionNumber = Number(
    xmlChild(metadata, 'RevisionNumber')?.attrs.value ??
      xmlText(xmlChild(metadata, 'RevisionNumber')),
  )
  const document: ElecanvsDocument = {
    schemaVersion: ELECANVS_SCHEMA_VERSION,
    id: options.id ?? optionalAttr(metadata, 'id') ?? 'eplan_import',
    title: options.title ?? optionalAttr(metadata, 'title') ?? 'EPLAN 开放子集导入图纸',
    domain: enumAttr(metadata, 'domain', DOMAINS, 'hybrid') as DiagramDomain,
    standard: enumAttr(metadata, 'standard', STANDARDS, 'IEC 60617') as DiagramStandard,
    metadata: {
      author: xmlText(xmlChild(metadata, 'Author')) || undefined,
      project: xmlText(xmlChild(metadata, 'Project')) || undefined,
      projectCode: xmlText(xmlChild(metadata, 'ProjectCode')) || undefined,
      revision: xmlText(xmlChild(metadata, 'Revision')) || undefined,
      revisionNumber: Number.isFinite(revisionNumber) ? revisionNumber : undefined,
      updatedAt: optionalAttr(metadata, 'date'),
      description: xmlText(xmlChild(metadata, 'Description')) || undefined,
    },
    sheets: sheets.length ? sheets : undefined,
    devices,
    nets,
    wires,
    harnesses: [],
  }
  const compact = definedOnly(document)
  const validation = validateDocument(compact)
  if (!validation.valid) {
    throw new Error(
      `EPLAN 开放交换 XML 导入文档校验失败：${validation.issues.map((issue) => `${issue.path} ${issue.message}`).join('；')}`,
    )
  }
  const integrity = validateDocumentIntegrity(compact)
  if (!integrity.valid) {
    throw new Error(
      `EPLAN 开放交换 XML 引用校验失败：${integrity.issues.map((issue) => `${issue.path} ${issue.message}`).join('；')}`,
    )
  }
  const known = new Set(['Metadata', 'Sheets', 'Devices', 'Nets', 'Wires'])
  const warnings = root.children
    .filter((node) => !known.has(node.name))
    .map((node) => `已忽略未支持的 XML 区段：${node.name}`)
  return {
    document: compact,
    warnings,
    stats: {
      sheets: sheets.length,
      devices: devices.length,
      terminals: devices.filter(isTerminal).length,
      wires: wires.length,
      nets: nets.length,
    },
  }
}
