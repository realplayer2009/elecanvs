import { getSheetTree, type SheetTreeNode } from './hierarchy.js'
import { buildNetlist } from './netlist.js'
import { sha256Hex } from './sha256.js'
import type { DevicePort, ElecanvsDocument, ElectricalType } from './types.js'

/**
 * 导出 KiCad 6/7/8 eeschema 可读取的 S-expression 网表（version E，通常使用 `.net`）。
 *
 * 网络直接复用 `buildNetlist`：导线、端子排 bridges 与跨层 subdiagram 端口绑定
 * 均与编辑器及其他导出器保持一致。结果可用于 KiCad 的 PCB 更新和网表对照。
 *
 * 已知边界：未配置 `meta.footprint` 的元件封装为空；不导出图形、布局、线束物理
 * 属性或真正的外层 sheet 文件结构；多页文档会扁平化为一个 `/` sheetpath。
 * 有电气端口的 `PowerBus` 会作为元件导出，以便网络节点引用保持有效。
 * 注释与无端口设备不生成元件；仅含已跳过端口的网络不输出。
 */
export interface KicadNetlistOptions {
  source?: string
  date?: string
  tool?: string
}

interface ComponentSource {
  id: string
  tag: string
  symbolId: string
  name: string
  spec?: string
  ports: DevicePort[]
  sheetId?: string
  meta?: Record<string, string | number | boolean>
}

/** Sheet-path fields KiCad writes into every component and the design sheet table. */
interface KicadSheetRef {
  /** Hierarchical path name, e.g. `/`, `/Cabinet/`, `/Cabinet/Temp/`. */
  name: string
  /** Hierarchical tstamp path, e.g. `/`, `/<uuid>/`. */
  tstamps: string
  /** Value of the `Sheetfile` property. */
  file: string
  /** Value of the design `(sheet (number …))` entry. */
  number: string
}

interface SheetPlan {
  entries: KicadSheetRef[]
  byId: Map<string, KicadSheetRef>
  root: KicadSheetRef
}

const naturalCollator = new Intl.Collator('en', { numeric: true, sensitivity: 'variant' })

function compareNatural(a: string, b: string): number {
  return naturalCollator.compare(a, b)
}

function quote(value: string): string {
  return `"${value
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')
    .replace(/\t/g, '\\t')}"`
}

function stringMeta(component: ComponentSource, key: string): string {
  const value = component.meta?.[key]
  return typeof value === 'string' ? value : ''
}

function collectComponents(doc: ElecanvsDocument): ComponentSource[] {
  const devices: ComponentSource[] = doc.devices
    .filter((device) => device.itemKind !== 'annotation' && device.ports.length > 0)
    .map((device) => ({
      id: device.id,
      tag: device.tag,
      symbolId: device.symbolId,
      name: device.name,
      ...(device.spec !== undefined ? { spec: device.spec } : {}),
      ports: device.ports,
      ...(device.sheetId !== undefined ? { sheetId: device.sheetId } : {}),
      ...(device.meta !== undefined ? { meta: device.meta } : {}),
    }))

  const buses: ComponentSource[] = (doc.powerBuses ?? [])
    .filter((bus) => (bus.ports?.length ?? 0) > 0)
    .map((bus) => ({
      id: bus.id,
      tag: bus.tag,
      symbolId: 'power_bus',
      name: bus.name,
      ports: bus.ports!,
      ...(bus.sheetId !== undefined ? { sheetId: bus.sheetId } : {}),
      ...(bus.meta !== undefined ? { meta: bus.meta } : {}),
    }))

  return [...devices, ...buses]
}

/** Allocate unique KiCad refs, suffixing duplicate tags by device id order. */
function allocateReferences(components: ComponentSource[]): Map<string, string> {
  const sorted = [...components].sort(
    (a, b) => compareNatural(a.tag, b.tag) || compareNatural(a.id, b.id),
  )
  const totals = new Map<string, number>()
  const reserved = new Set(components.map((component) => component.tag))
  for (const component of sorted) {
    totals.set(component.tag, (totals.get(component.tag) ?? 0) + 1)
  }

  const refs = new Map<string, string>()
  const assigned = new Set<string>()
  const suffixes = new Map<string, number>()
  for (const component of sorted) {
    let suffix = suffixes.get(component.tag) ?? 0
    if (suffix === 0 && totals.get(component.tag) === 1) {
      suffix = 1
    } else {
      suffix += 1
    }
    let ref = suffix === 1 ? component.tag : `${component.tag}_${suffix}`
    while (assigned.has(ref) || (suffix > 1 && reserved.has(ref))) {
      suffix += 1
      ref = `${component.tag}_${suffix}`
    }
    suffixes.set(component.tag, suffix)
    assigned.add(ref)
    refs.set(component.id, ref)
  }
  return refs
}

/** Stable UUID-shaped component timestamp derived only from the entity id. */
function stableTstamp(id: string): string {
  const hex = sha256Hex(`elecanvs:kicad-netlist:${id}`).slice(0, 32)
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

function mapElectricalType(type: ElectricalType): string {
  switch (type) {
    case 'power_pos':
    case 'ac_phase':
      return 'power_out'
    case 'power_neg':
    case 'ac_neutral':
    case 'ground':
      return 'power_in'
    case 'signal_io':
    case 'can_h':
    case 'can_l':
    case 'ethercat':
    case 'rs485':
      return 'bidirectional'
    case 'coil':
    case 'contact_no':
    case 'contact_nc':
    case 'ct_s1':
    case 'ct_s2':
    case 'vt_sec':
    case 'shield':
    case 'terminal':
    case 'generic':
      return 'passive'
  }
}

/** `Sheetfile` value: the parent sheet block's imported file name, else `<sheetId>.kicad_sch`. */
function sheetFileFor(doc: ElecanvsDocument, sheetId: string): string {
  const block = doc.devices.find(
    (device) => device.childSheetId === sheetId && typeof device.meta?.kicadSheetFile === 'string',
  )
  const file = block?.meta?.kicadSheetFile
  return typeof file === 'string' && file.trim() ? file.trim() : `${sheetId}.kicad_sch`
}

/**
 * Build the KiCad sheet path table from `doc.sheets`.
 * Returns `undefined` for zero/one-sheet documents so their output stays byte-identical.
 * The first root (pre-order) is the KiCad document root `/`; other roots get `/<name>/`.
 */
function buildSheetPlan(doc: ElecanvsDocument): SheetPlan | undefined {
  const sheets = doc.sheets ?? []
  if (sheets.length <= 1) return undefined

  const entries: KicadSheetRef[] = []
  const byId = new Map<string, KicadSheetRef>()
  let sequence = 0

  const visit = (
    node: SheetTreeNode,
    parentName: string,
    parentTstamps: string,
    isDocumentRoot: boolean,
  ) => {
    sequence += 1
    const name = isDocumentRoot ? '/' : `${parentName}${node.sheet.name}/`
    const tstamps = isDocumentRoot ? '/' : `${parentTstamps}${stableTstamp(node.sheet.id)}/`
    const entry: KicadSheetRef = {
      name,
      tstamps,
      file: sheetFileFor(doc, node.sheet.id),
      number: node.sheet.folioNumber?.trim() || String(sequence),
    }
    entries.push(entry)
    byId.set(node.sheet.id, entry)
    for (const child of node.children) visit(child, name, tstamps, false)
  }

  getSheetTree(doc).forEach((node, index) => visit(node, '/', '/', index === 0))
  return { entries, byId, root: entries[0] }
}

function renderComponent(component: ComponentSource, ref: string, sheet?: KicadSheetRef): string[] {
  const sheetName = sheet?.name ?? '/'
  const sheetFile = sheet?.file ?? '/'
  const sheetTstamps = sheet?.tstamps ?? '/'

  const value = component.name || component.tag
  const footprint = stringMeta(component, 'footprint')
  const datasheet = stringMeta(component, 'datasheet')
  const description = component.spec ?? component.name
  return [
    `    (comp (ref ${quote(ref)}) (value ${quote(value)}) (footprint ${quote(footprint)}) (datasheet ${quote(datasheet)})`,
    `      (description ${quote(description)})`,
    `      (fields (field (name "Footprint") (value ${quote(footprint)})))`,
    `      (libsource (lib "elecanvs") (part ${quote(component.symbolId)}) (description ${quote(description)}))`,
    `      (property (name "Sheetname") (value ${quote(sheetName)})) (property (name "Sheetfile") (value ${quote(sheetFile)}))`,
    `      (sheetpath (names ${quote(sheetName)}) (tstamps ${quote(sheetTstamps)})) (tstamps ${quote(stableTstamp(component.id))}))`,
  ]
}

/**
 * 生成确定性的 KiCad version E 网表。传入固定 `options.date` 时输出逐字节稳定。
 */
export function exportKicadNetlist(
  doc: ElecanvsDocument,
  options: KicadNetlistOptions = {},
): string {
  const components = collectComponents(doc)
  const refs = allocateReferences(components)
  const componentById = new Map(components.map((component) => [component.id, component]))
  const sortedComponents = [...components].sort(
    (a, b) => compareNatural(refs.get(a.id)!, refs.get(b.id)!) || compareNatural(a.id, b.id),
  )
  const netlist = buildNetlist(doc)
  const sortedNets = [...netlist.nets]
    .filter((net) => net.ports.some((port) => componentById.has(port.entityId)))
    .sort((a, b) => compareNatural(a.name, b.name) || compareNatural(a.id, b.id))

  const sheetPlan = buildSheetPlan(doc)
  const lines = [
    '(export (version "E")',
    '  (design',
    `    (source ${quote(options.source ?? 'elecanvs')})`,
    `    (date ${quote(options.date ?? new Date().toISOString())})`,
    `    (tool ${quote(options.tool ?? 'elecanvs 0.3.0')})`,
  ]

  const sheetEntries: KicadSheetRef[] = sheetPlan?.entries ?? [
    { name: '/', tstamps: '/', file: '/', number: '1' },
  ]
  const sheetLines = sheetEntries.map(
    (entry) =>
      `    (sheet (number ${quote(entry.number)}) (name ${quote(entry.name)}) (tstamps ${quote(entry.tstamps)}))`,
  )
  sheetLines[sheetLines.length - 1] += ')'
  lines.push(...sheetLines, '  (components')

  for (const component of sortedComponents) {
    const sheet = sheetPlan
      ? (sheetPlan.byId.get(component.sheetId ?? '') ?? sheetPlan.root)
      : undefined
    lines.push(...renderComponent(component, refs.get(component.id)!, sheet))
  }
  lines.push('  )', '  (nets')

  sortedNets.forEach((net, index) => {
    lines.push(`    (net (code ${quote(String(index + 1))}) (name ${quote(net.name)})`)
    const nodes = net.ports
      .map((port) => {
        const component = componentById.get(port.entityId)
        const ref = refs.get(port.entityId)
        const devicePort = component?.ports.find((candidate) => candidate.id === port.portId)
        if (!component || !ref || !devicePort) return undefined
        const pin = devicePort.pinNumber ?? devicePort.id
        const label = devicePort.label.trim()
        return {
          ref,
          pin,
          pinfunction: label && label !== '~' ? label : pin,
          pintype: mapElectricalType(devicePort.electricalType),
          portId: devicePort.id,
        }
      })
      .filter((node): node is NonNullable<typeof node> => node !== undefined)
      .sort(
        (a, b) =>
          compareNatural(a.ref, b.ref) ||
          compareNatural(a.pin, b.pin) ||
          compareNatural(a.portId, b.portId),
      )
    for (const node of nodes) {
      lines.push(
        `      (node (ref ${quote(node.ref)}) (pin ${quote(node.pin)}) (pinfunction ${quote(node.pinfunction)}) (pintype ${quote(node.pintype)}))`,
      )
    }
    lines.push('    )')
  })

  lines.push('  ))', '')
  return lines.join('\n')
}
