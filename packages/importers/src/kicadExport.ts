import type {
  Device,
  DevicePort,
  ElecanvsDocument,
  ElectricalType,
  PowerBus,
  Sheet,
  Wire,
} from '@elecanvs/ir'

export interface KicadSchematicExportOptions {
  /** Export only one sheet. Multi-sheet exports otherwise return a file map. */
  sheetId?: string
  /** Canvas pixels per millimetre (default 5, matching the importer). */
  scale?: number
  /** Coordinate unit written to .kicad_sch. KiCad itself always interprets mm. */
  unit?: 'mm' | 'mil'
  /** Stable UUID namespace salt. Defaults to "elecanvs-kicad-schematic-v1". */
  seed?: string
  /** title_block date; pass a fixed value for reproducible output. Defaults to today. */
  date?: string
  /** title_block revision. */
  revision?: string
  /** Include a per-sheet vector-bus geometry extension (default true). */
  includeBuses?: boolean
  /** Non-IR annotation geometry retained from a previous KiCad import. */
  annotations?: KicadSchematicAnnotation[]
  /** Non-IR bus geometry retained from a previous KiCad import. */
  buses?: KicadSchematicBusGeometry[]
  /** Non-IR bus-entry geometry retained from a previous KiCad import. */
  busEntries?: KicadSchematicBusEntry[]
}

export interface KicadSchematicExportResult {
  /** Single-sheet .kicad_sch text. */
  text: string
  /** All generated files, keyed by safe relative filename. */
  files: Record<string, string>
  /** Items that cannot be represented natively in KiCad. */
  warnings: string[]
  stats: {
    sheets: number
    symbols: number
    wires: number
    labels: number
    skipped: number
    buses: number
    busEntries: number
  }
}

export interface KicadSchematicAnnotation {
  id: string
  kind: 'text' | 'no_connect'
  sheetId: string
  x: number
  y: number
  text?: string
  angle?: number
}

export interface KicadSchematicBusGeometry {
  id: string
  sheetId: string
  points: Array<{ x: number; y: number }>
  label?: string
  labelPosition?: { x: number; y: number }
}

export interface KicadSchematicBusEntry {
  id: string
  sheetId: string
  start: Point
  end: Point
}

/** Optional, non-IR extension returned by the KiCad importer. */
export interface KicadSchematicDocument extends ElecanvsDocument {
  kicadAnnotations?: KicadSchematicAnnotation[]
  kicadBuses?: KicadSchematicBusGeometry[]
  kicadBusEntries?: KicadSchematicBusEntry[]
}

export interface KicadSchematicExtensionMetadata {
  annotations: KicadSchematicAnnotation[]
  buses: KicadSchematicBusGeometry[]
  busEntries: KicadSchematicBusEntry[]
}

type Point = { x: number; y: number }
type SheetPlan = { sheet: Sheet; file: string; block?: Device }

const DEFAULT_SEED = 'elecanvs-kicad-schematic-v1'
const ANNOTATION_PROPERTY = 'Elecanvs Annotations'
const BUS_PROPERTY = 'Elecanvs Buses'

function quote(value: string): string {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r/g, '\\r').replace(/\n/g, '\\n')}"`
}

function num(value: number): string {
  const rounded = Math.round(value * 1e6) / 1e6
  return Object.is(rounded, -0) ? '0' : String(rounded)
}

/** Deterministic UUID-shaped id, deliberately independent of crypto/Node APIs. */
export function stableKicadUuid(value: string, seed = DEFAULT_SEED): string {
  let a = 0x811c9dc5
  let b = 0x9e3779b9
  for (let index = 0; index < `${seed}\0${value}`.length; index += 1) {
    const code = `${seed}\0${value}`.charCodeAt(index)
    a = Math.imul(a ^ code, 0x01000193) >>> 0
    b = Math.imul(b ^ code, 0x85ebca6b) >>> 0
    b = (b ^ (b >>> 13)) >>> 0
  }
  const hex = `${a.toString(16).padStart(8, '0')}${b.toString(16).padStart(8, '0')}${((a ^ b) >>> 0).toString(16).padStart(8, '0')}${(((a >>> 16) ^ (b >>> 8) ^ 0x4000) >>> 0).toString(16).padStart(8, '0')}`
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

function cleanFilePart(value: string): string {
  return value.replace(/[^A-Za-z0-9_.-]+/g, '_').replace(/^_+|_+$/g, '') || 'sheet'
}

function sheetPlans(doc: ElecanvsDocument): SheetPlan[] {
  const sheets = doc.sheets?.length
    ? doc.sheets
    : [{ id: 'S1', name: doc.title || 'Sheet 1' } as Sheet]
  const byParent = new Map<string | undefined, Sheet[]>()
  for (const sheet of sheets) {
    const key = sheet.parentSheetId
    byParent.set(key, [...(byParent.get(key) ?? []), sheet])
  }
  const ordered: SheetPlan[] = []
  const visited = new Set<string>()
  const visit = (parent: string | undefined, prefix: string) => {
    for (const sheet of byParent.get(parent) ?? []) {
      if (visited.has(sheet.id)) continue
      visited.add(sheet.id)
      const block = doc.devices.find((device) => device.childSheetId === sheet.id)
      const preferred = block?.meta?.kicadSheetFile
      const file = String(preferred || `${prefix}${cleanFilePart(sheet.name)}.kicad_sch`)
      const plan = { sheet, file: file.replace(/\\/g, '/'), block }
      ordered.push(plan)
      visit(sheet.id, '')
    }
  }
  visit(undefined, '')
  // Cyclic sheet metadata must not silently drop drawings.
  for (const sheet of sheets) {
    if (visited.has(sheet.id)) continue
    ordered.push({
      sheet,
      file: `${cleanFilePart(sheet.name)}_${cleanFilePart(sheet.id)}.kicad_sch`,
    })
  }
  const used = new Set<string>()
  return ordered.map((plan) => {
    let file = plan.file
    let suffix = 2
    while (used.has(file)) {
      const dot = file.lastIndexOf('.')
      file = `${file.slice(0, dot)}_${suffix++}${file.slice(dot)}`
    }
    used.add(file)
    return { ...plan, file }
  })
}

function portPoint(device: Device, port: DevicePort): Point {
  const localX =
    port.side === 'left' ? 0 : port.side === 'right' ? device.width : device.width * port.offset
  const localY =
    port.side === 'top' ? 0 : port.side === 'bottom' ? device.height : device.height * port.offset
  const dx = localX - device.width / 2
  const dy = localY - device.height / 2
  const radians = ((device.rotation ?? 0) * Math.PI) / 180
  return {
    x: device.x + device.width / 2 + dx * Math.cos(radians) - dy * Math.sin(radians),
    y: device.y + device.height / 2 + dx * Math.sin(radians) + dy * Math.cos(radians),
  }
}

function wirePoints(wire: Wire, anchors: Map<string, Point>): Point[] | undefined {
  const source = anchors.get(`${wire.source.deviceId}:${wire.source.portId}`)
  const target = anchors.get(`${wire.target.deviceId}:${wire.target.portId}`)
  if (!source || !target) return undefined
  return [source, ...(wire.vertices ?? []), target]
}

function junctionPoints(paths: Point[][]): Point[] {
  const degree = new Map<string, { point: Point; count: number }>()
  const add = (point: Point) => {
    const key = `${num(point.x)},${num(point.y)}`
    const entry = degree.get(key)
    degree.set(key, { point, count: (entry?.count ?? 0) + 1 })
  }
  for (const path of paths) {
    path.forEach(add)
    for (let index = 1; index < path.length; index += 1) add(path[index - 1])
  }
  return [...degree.values()].filter((entry) => entry.count >= 3).map((entry) => entry.point)
}

const PIN_TYPES: Record<ElectricalType, string> = {
  power_pos: 'power_out',
  power_neg: 'power_in',
  ac_phase: 'power_out',
  ac_neutral: 'power_in',
  ct_s1: 'passive',
  ct_s2: 'passive',
  vt_sec: 'passive',
  coil: 'passive',
  contact_no: 'passive',
  contact_nc: 'passive',
  signal_io: 'bidirectional',
  can_h: 'bidirectional',
  can_l: 'bidirectional',
  ethercat: 'bidirectional',
  rs485: 'bidirectional',
  shield: 'passive',
  ground: 'power_in',
  terminal: 'passive',
  generic: 'passive',
}

const SHEET_PIN_TYPES: Record<string, string> = {
  input: 'input',
  output: 'output',
  bidirectional: 'bidirectional',
  tri_state: 'tri_state',
  passive: 'passive',
}

function symbolLibrary(
  device: Device,
  file: string,
  seed: string,
  scale: number,
): { libId: string; text: string } {
  const uuid = stableKicadUuid(`${file}:symbol:${device.id}`, seed)
  const libId = `Elecanvs:${cleanFilePart(device.tag)}_${uuid.slice(0, 8)}`
  const halfW = device.width / scale / 2
  const halfH = device.height / scale / 2
  const radians = ((device.rotation ?? 0) * Math.PI) / 180
  const cosine = Math.cos(radians)
  const sine = Math.sin(radians)
  const libraryPoint = (point: Point) => {
    const dx = point.x - device.x - device.width / 2
    const dy = point.y - device.y - device.height / 2
    return { x: (cosine * dx - sine * dy) / scale, y: (sine * dx + cosine * dy) / scale }
  }
  const lines = [`  (symbol ${quote(libId)}`]
  if ((device.rotation ?? 0) % 360 === 0) {
    lines.push(
      `    (rectangle (start ${num(-halfW)} ${num(-halfH)}) (end ${num(halfW)} ${num(halfH)}))`,
    )
  } else {
    const corners = [
      { x: device.x, y: device.y },
      { x: device.x + device.width, y: device.y },
      { x: device.x + device.width, y: device.y + device.height },
      { x: device.x, y: device.y + device.height },
    ].map(libraryPoint)
    lines.push(
      `    (polyline (pts ${corners.map((point) => `(xy ${num(point.x)} ${num(point.y)})`).join(' ')}) (stroke (width 0) (type default)) (fill (type none)))`,
    )
  }
  device.ports.forEach((port, index) => {
    const point = libraryPoint(portPoint(device, port))
    const x = point.x
    const y = point.y
    const length = Math.min(2.54, Math.max(0.5, Math.min(halfW, halfH) * 0.4))
    // The pin endpoint is the anchor; its line points into the body.
    const dx = -x
    const dy = -y
    const angle = ((Math.atan2(-dy, dx) * 180) / Math.PI + 360) % 360
    const pinNumber = port.pinNumber || port.id || String(index + 1)
    lines.push(
      `    (pin ${PIN_TYPES[port.electricalType] ?? 'passive'} line (at ${num(x)} ${num(y)} ${num(angle)}) (length ${num(length)})`,
      `      (name ${quote(port.label || pinNumber)}) (number ${quote(pinNumber)}))`,
    )
  })
  lines.push('  )')
  return { libId, text: lines.join('\n') }
}

function placedSymbol(
  device: Device,
  libId: string,
  file: string,
  seed: string,
  scale: number,
  kind: 'device' | 'sheet' | 'powerBus' = 'device',
): string {
  const rotation = (((device.rotation ?? 0) % 360) + 360) % 360
  const extension = JSON.stringify({ version: 1, kind, id: device.id })
  return [
    `  (symbol (lib_id ${quote(libId)}) (at ${num(device.x / scale + device.width / scale / 2)} ${num(device.y / scale + device.height / scale / 2)} ${num(rotation)}) (unit 1)`,
    `    (uuid ${quote(stableKicadUuid(`${file}:placed:${device.id}`, seed))})`,
    `    (property "Reference" ${quote(device.tag || 'U?')})`,
    `    (property "Value" ${quote(device.name || device.spec || device.symbolId)})`,
    `    (property "Footprint" ${quote(String(device.meta?.footprint ?? device.meta?.kicadFootprint ?? ''))})`,
    `    (property "Elecanvs" ${quote(extension)})`,
    '  )',
  ].join('\n')
}

function serializeSheet(
  doc: ElecanvsDocument,
  plan: SheetPlan,
  plans: SheetPlan[],
  options: KicadSchematicExportOptions,
  seed: string,
  scale: number,
  annotations: KicadSchematicAnnotation[],
  buses: KicadSchematicBusGeometry[],
  busEntries: KicadSchematicBusEntry[],
  warnings: string[],
  origin: { x: number; y: number },
): string {
  const { sheet, file } = plan
  const devices = doc.devices.filter(
    (device) => (device.sheetId ?? doc.sheets?.[0]?.id ?? 'S1') === sheet.id,
  )
  const childBlocks = (doc.sheets ?? [{ id: 'S1', name: doc.title || 'Sheet 1' } as Sheet])
    .filter((child) => child.parentSheetId === sheet.id)
    .map((child) => ({
      child,
      file:
        plans.find((item) => item.sheet.id === child.id)?.file ??
        `${cleanFilePart(child.name)}.kicad_sch`,
      block: doc.devices.find(
        (device) =>
          device.childSheetId === child.id &&
          (device.sheetId ?? doc.sheets?.[0]?.id ?? 'S1') === sheet.id,
      ),
    }))
    .filter((item): item is { child: Sheet; file: string; block: Device } => Boolean(item.block))
  const electrical = devices.filter(
    (device) =>
      device.itemKind !== 'annotation' &&
      device.meta?.sheetInterface !== true &&
      !devices.some(
        (block) =>
          block.id === device.id &&
          block.childSheetId &&
          (block.sheetId ?? doc.sheets?.[0]?.id ?? 'S1') === sheet.id,
      ),
  )
  for (const bus of doc.powerBuses ?? []) {
    if ((bus.sheetId ?? doc.sheets?.[0]?.id ?? 'S1') !== sheet.id || !bus.ports?.length) continue
    if (electrical.some((device) => device.id === bus.id)) continue
    electrical.push(kicadPowerBusDevice(bus))
  }
  const libraries: Array<{ libId: string; text: string }> = []
  const symbols: string[] = []
  const anchors = new Map<string, Point>()
  for (const device of electrical) {
    const library = symbolLibrary(device, file, seed, scale)
    libraries.push(library)
    const kind = doc.powerBuses?.some((bus) => bus.id === device.id) ? 'powerBus' : 'device'
    symbols.push(placedSymbol(device, library.libId, file, seed, scale, kind))
    device.ports.forEach((port) => anchors.set(`${device.id}:${port.id}`, portPoint(device, port)))
  }
  for (const { child, file: childFile, block } of childBlocks) {
    libraries.push({
      libId: `Elecanvs:Sheet_${stableKicadUuid(block.id, seed).slice(0, 8)}`,
      text: `  (symbol ${quote(`Elecanvs:Sheet_${stableKicadUuid(block.id, seed).slice(0, 8)}`)}\n  )`,
    })
    symbols.push(
      [
        `  (sheet (at ${num(block.x / scale)} ${num(block.y / scale)}) (size ${num(block.width / scale)} ${num(block.height / scale)})`,
        `    (uuid ${quote(stableKicadUuid(`${file}:sheet:${block.id}`, seed))})`,
        `    (property "Sheetname" ${quote(child.name)})`,
        `    (property "Reference" ${quote(block.tag)})`,
        `    (property "Sheetfile" ${quote(childFile)})`,
        `    (property "Elecanvs" ${quote(JSON.stringify({ version: 1, kind: 'sheet', id: block.id }))})`,
        ...block.ports.map((port, index) => {
          const point = portPoint(block, port)
          const angle =
            port.side === 'left' ? 180 : port.side === 'right' ? 0 : port.side === 'top' ? 270 : 90
          return `    (pin ${quote(port.label || port.id)} ${SHEET_PIN_TYPES.bidirectional} (at ${num(point.x / scale)} ${num(point.y / scale)} ${angle}) (effects (font (size 1.27 1.27))) (uuid ${quote(stableKicadUuid(`${file}:sheetpin:${block.id}:${port.id}:${index}`, seed))}))`
        }),
        '  )',
      ].join('\n'),
    )
    block.ports.forEach((port) => anchors.set(`${block.id}:${port.id}`, portPoint(block, port)))
  }
  devices
    .filter((device) => device.meta?.sheetInterface === true)
    .forEach((device) =>
      device.ports.forEach((port) =>
        anchors.set(`${device.id}:${port.id}`, portPoint(device, port)),
      ),
    )
  const interfaceNodes = devices
    .filter((device) => device.meta?.sheetInterface === true)
    .flatMap((device) => {
      const parent = doc.devices.find((item) => item.id === device.meta?.parentDeviceId)
      return device.ports.map((port, index) => {
        const parentPort = parent?.ports.find((item) => item.id === device.meta?.interfacePortId)
        const name = parentPort?.label || parentPort?.id || port.label || port.id
        const point = portPoint(device, port)
        const angle =
          port.side === 'left' ? 180 : port.side === 'right' ? 0 : port.side === 'top' ? 270 : 90
        return `  (hierarchical_label ${quote(name)} (at ${num(point.x / scale)} ${num(point.y / scale)} ${num(angle)}) (effects (font (size 1.27 1.27))) (uuid ${quote(stableKicadUuid(`${file}:interface:${device.id}:${port.id}:${index}`, seed))}))`
      })
    })
  const paths: Point[][] = []
  const wireNodes: string[] = []
  const labelNodes: string[] = []
  for (const wire of doc.wires.filter(
    (item) => (item.sheetId ?? doc.sheets?.[0]?.id ?? 'S1') === sheet.id,
  )) {
    const points = wirePoints(wire, anchors)
    if (!points) {
      warnings.push(`导线 ${wire.id} 跨图或找不到对端端口，已跳过`)
      continue
    }
    paths.push(points)
    wireNodes.push(
      `  (wire (pts ${points.map((point) => `(xy ${num(point.x / scale)} ${num(point.y / scale)})`).join(' ')}) (stroke (width 0) (type default)) (uuid ${quote(stableKicadUuid(`${file}:wire:${wire.id}`, seed))}))`,
    )
    if (wire.label) {
      const segment = points.length > 1 ? [points[0], points[1]] : [points[0], points[0]]
      const point = { x: (segment[0].x + segment[1].x) / 2, y: (segment[0].y + segment[1].y) / 2 }
      labelNodes.push(
        `  (label ${quote(wire.label)} (at ${num(point.x / scale)} ${num(point.y / scale)} 0) (effects (font (size 1.27 1.27))) (uuid ${quote(stableKicadUuid(`${file}:label:${wire.id}`, seed))}))`,
      )
    }
  }
  const junctions = junctionPoints(paths).map(
    (point, index) =>
      `  (junction (at ${num(point.x / scale)} ${num(point.y / scale)}) (diameter 0) (color 0 0 0 0) (uuid ${quote(stableKicadUuid(`${file}:junction:${index}`, seed))}))`,
  )
  const busNodes = (
    options.includeBuses === false ? [] : buses.filter((bus) => bus.sheetId === sheet.id)
  ).flatMap((bus) =>
    bus.points
      .slice(1)
      .map((point, index) => {
        const start = bus.points[index]
        return `  (bus (at ${num(start.x / scale)} ${num(start.y / scale)}) (size ${num((point.x - start.x) / scale)} ${num((point.y - start.y) / scale)}) (stroke (width 0) (type default)) (uuid ${quote(stableKicadUuid(`${file}:bus:${bus.id}:${index}`, seed))}))`
      })
      .concat(
        bus.label && bus.labelPosition
          ? [
              `  (label ${quote(bus.label)} (at ${num(bus.labelPosition.x / scale)} ${num(bus.labelPosition.y / scale)} 0) (effects (font (size 1.27 1.27))))`,
            ]
          : [],
      ),
  )
  const entryNodes = (options.includeBuses === false ? [] : busEntries)
    .filter((entry) => entry.sheetId === sheet.id)
    .map(
      (entry, index) =>
        `  (bus_entry (at ${num(entry.start.x / scale)} ${num(entry.start.y / scale)}) (size ${num((entry.end.x - entry.start.x) / scale)} ${num((entry.end.y - entry.start.y) / scale)}) (stroke (width 0) (type default)) (uuid ${quote(stableKicadUuid(`${file}:busentry:${entry.id}:${index}`, seed))}))`,
    )
  const annotationNodes = annotations
    .filter((item) => item.sheetId === sheet.id)
    .map((item, index) =>
      item.kind === 'no_connect'
        ? `  (no_connect (at ${num(item.x / scale)} ${num(item.y / scale)}) (uuid ${quote(stableKicadUuid(`${file}:nc:${item.id}:${index}`, seed))}))`
        : `  (text ${quote(item.text ?? '')} (at ${num(item.x / scale)} ${num(item.y / scale)} ${num(item.angle ?? 0)}) (effects (font (size 1.27 1.27)) (justify left bottom)) (uuid ${quote(stableKicadUuid(`${file}:text:${item.id}:${index}`, seed))}))`,
    )
  const rootUuid = stableKicadUuid(`${file}:root`, seed)
  const children = plans.filter((candidate) => candidate.sheet.parentSheetId === sheet.id)
  const title =
    children.length === 0 && sheet.id === doc.sheets?.[0]?.id ? doc.title : plan.sheet.name
  const header = [
    `  (uuid ${quote(rootUuid)})`,
    '  (paper "A3")',
    `  (title_block (title ${quote(title || 'elecanvs')}) (date ${quote(options.date ?? new Date().toISOString().slice(0, 10))}) (rev ${quote(options.revision ?? doc.metadata.revision ?? '')}) (company ${quote(doc.metadata.project ?? '')}) (comment 1 ${quote(doc.metadata.description ?? 'Exported by elecanvs')}))`,
    `  (property "Elecanvs Origin X" ${quote(String(origin.x))})`,
    `  (property "Elecanvs Origin Y" ${quote(String(origin.y))})`,
  ].join('\n')
  const extensions = [
    annotations.some((item) => item.sheetId === sheet.id)
      ? `  (property ${quote(ANNOTATION_PROPERTY)} ${quote(JSON.stringify(annotations.filter((item) => item.sheetId === sheet.id)))})`
      : '',
    busNodes.length > 0
      ? `  (property ${quote(BUS_PROPERTY)} ${quote(JSON.stringify(buses.filter((bus) => bus.sheetId === sheet.id)))})`
      : '',
  ]
    .filter(Boolean)
    .join('\n')
  return [
    '(kicad_sch (version 20211123) (generator "elecanvs") (generator_version "0.9.0")',
    header,
    `  (lib_symbols\n${libraries.map((library) => library.text).join('\n')}\n  )`,
    ...symbols,
    ...wireNodes,
    ...junctions,
    ...labelNodes,
    ...busNodes,
    ...entryNodes,
    ...annotationNodes,
    ...interfaceNodes,
    extensions,
    ')',
  ]
    .filter(Boolean)
    .join('\n')
}

/** Export IR to native KiCad 6–10 S-expressions plus deterministic metadata extensions. */
export function exportKicadSchematic(
  doc: ElecanvsDocument,
  options: KicadSchematicExportOptions = {},
): KicadSchematicExportResult {
  const scale =
    options.scale && Number.isFinite(options.scale) && options.scale > 0 ? options.scale : 5
  const seed = options.seed ?? DEFAULT_SEED
  const unit = options.unit ?? 'mm'
  const conversion = scale / (unit === 'mil' ? 1000 / 25.4 : 1)
  const allPlans = sheetPlans(doc)
  const selected = options.sheetId
    ? allPlans.filter((plan) => plan.sheet.id === options.sheetId)
    : allPlans
  if (selected.length === 0) throw new Error(`未知图纸 sheetId: ${String(options.sheetId)}`)
  const source = doc as KicadSchematicDocument
  const annotations: KicadSchematicAnnotation[] =
    options.annotations ?? source.kicadAnnotations ?? []
  const buses: KicadSchematicBusGeometry[] = options.buses ?? source.kicadBuses ?? []
  const busEntries: KicadSchematicBusEntry[] = options.busEntries ?? source.kicadBusEntries ?? []
  const originPoints: Point[] = [
    ...doc.devices.flatMap((device) =>
      [
        { x: device.x, y: device.y },
        { x: device.x + device.width, y: device.y },
        { x: device.x + device.width, y: device.y + device.height },
        { x: device.x, y: device.y + device.height },
      ].map((point) => {
        const radians = ((device.rotation ?? 0) * Math.PI) / 180
        const dx = point.x - device.x - device.width / 2
        const dy = point.y - device.y - device.height / 2
        return {
          x: device.x + device.width / 2 + dx * Math.cos(radians) - dy * Math.sin(radians),
          y: device.y + device.height / 2 + dx * Math.sin(radians) + dy * Math.cos(radians),
        }
      }),
    ),
    ...doc.wires.flatMap((wire) => wire.vertices ?? []),
    ...annotations,
    ...buses.flatMap((bus) => bus.points),
    ...busEntries.flatMap((entry) => [entry.start, entry.end]),
    ...(doc.powerBuses ?? []).flatMap((bus) => [{ x: bus.x, y: bus.y }]),
  ]
  const origin = {
    x: originPoints.length ? Math.min(...originPoints.map((point) => point.x)) : 0,
    y: originPoints.length ? Math.min(...originPoints.map((point) => point.y)) : 0,
  }
  const convertPoint = (point: Point): Point => ({
    x: (point.x - origin.x) / conversion,
    y: (point.y - origin.y) / conversion,
  })
  // Convert once to the requested coordinate system, then render with scale=1.
  const converted: ElecanvsDocument = {
    ...doc,
    devices: doc.devices.map((device) => ({
      ...device,
      x: (device.x - origin.x) / conversion,
      y: (device.y - origin.y) / conversion,
      width: device.width / conversion,
      height: device.height / conversion,
      ports: device.ports.map((port) => ({ ...port })),
    })),
    powerBuses: doc.powerBuses?.map((bus) => ({
      ...bus,
      x: (bus.x - origin.x) / conversion,
      y: (bus.y - origin.y) / conversion,
      width: bus.width / conversion,
      height: bus.height / conversion,
      ports: bus.ports?.map((port) => ({ ...port })),
    })),
    wires: doc.wires.map((wire) => ({
      ...wire,
      vertices: wire.vertices?.map(convertPoint),
    })),
  }
  const warnings: string[] = []
  if (options.includeBuses === false) {
    warnings.push('includeBuses=false：已跳过 bus / bus_entry 几何导出')
  }
  const files: Record<string, string> = {}
  let symbolCount = 0
  let wireCount = 0
  let labelCount = 0
  for (const plan of selected) {
    files[plan.file] = serializeSheet(
      converted,
      plan,
      allPlans,
      options,
      seed,
      1,
      annotations.map((item) => ({
        ...item,
        ...convertPoint(item),
      })),
      buses.map((bus) => ({
        ...bus,
        points: bus.points.map(convertPoint),
        labelPosition: bus.labelPosition ? convertPoint(bus.labelPosition) : undefined,
      })),
      busEntries.map((entry) => ({
        ...entry,
        start: convertPoint(entry.start),
        end: convertPoint(entry.end),
      })),
      warnings,
      origin,
    )
    symbolCount +=
      converted.devices.filter(
        (device) =>
          (device.sheetId ?? doc.sheets?.[0]?.id ?? 'S1') === plan.sheet.id &&
          device.meta?.sheetInterface !== true &&
          device.itemKind !== 'annotation' &&
          !converted.devices.some(
            (block) =>
              block.childSheetId &&
              (block.sheetId ?? doc.sheets?.[0]?.id ?? 'S1') === plan.sheet.id,
          ),
      ).length +
      converted.devices.filter(
        (device) =>
          device.childSheetId && (device.sheetId ?? doc.sheets?.[0]?.id ?? 'S1') === plan.sheet.id,
      ).length
    wireCount += doc.wires.filter(
      (wire) => (wire.sheetId ?? doc.sheets?.[0]?.id ?? 'S1') === plan.sheet.id,
    ).length
    labelCount += doc.wires.filter(
      (wire) => (wire.sheetId ?? doc.sheets?.[0]?.id ?? 'S1') === plan.sheet.id && wire.label,
    ).length
  }
  if (unit === 'mil')
    warnings.push(
      'mil 输出用于单位换算验证；KiCad 原生 .kicad_sch 坐标始终按 mm 解释，请优先使用 mm',
    )
  return {
    text: files[selected[0].file],
    files,
    warnings,
    stats: {
      sheets: selected.length,
      symbols: symbolCount,
      wires: wireCount,
      labels: labelCount,
      skipped: warnings.filter((warning) => warning.startsWith('导线 ')).length,
      buses: options.includeBuses === false ? 0 : buses.length,
      busEntries: options.includeBuses === false ? 0 : busEntries.length,
    },
  }
}

/** PowerBus helper retained for callers constructing custom KiCad exports. */
export function kicadPowerBusDevice(bus: PowerBus): Device {
  return {
    id: bus.id,
    tag: bus.tag,
    symbolId: 'functional_module',
    name: bus.name,
    category: 'power_bus',
    width: bus.width,
    height: bus.height,
    x: bus.x,
    y: bus.y,
    sheetId: bus.sheetId,
    ports: bus.ports ?? [],
    meta: { powerBus: true },
  }
}
