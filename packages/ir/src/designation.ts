import type { Device, DevicePort, ElecanvsDocument, Sheet } from './types.js'

export type DesignationLevel = 'function' | 'location' | 'product'
export type DesignationPrefix = '=' | '+' | '-'

export interface DesignationSegment {
  level: DesignationLevel
  prefix: DesignationPrefix
  value: string
}

export type ParsedDesignation =
  { kind: 'single'; product: string } | { kind: 'structured'; segments: DesignationSegment[] }

export type DesignationErrorCode =
  | 'DESIGNATION_EMPTY'
  | 'DESIGNATION_TOO_LONG'
  | 'DESIGNATION_INVALID_CHARACTER'
  | 'DESIGNATION_MISSING_VALUE'
  | 'DESIGNATION_INVALID_VALUE_START'
  | 'DESIGNATION_DUPLICATE_LEVEL'
  | 'DESIGNATION_LEVEL_ORDER'

export interface DesignationError {
  code: DesignationErrorCode
  message: string
  index: number
}

export type DesignationParseResult =
  { ok: true; designation: ParsedDesignation } | { ok: false; errors: DesignationError[] }

const LEVEL_BY_PREFIX: Record<DesignationPrefix, DesignationLevel> = {
  '=': 'function',
  '+': 'location',
  '-': 'product',
}
const LEVEL_ORDER: DesignationLevel[] = ['function', 'location', 'product']
const VALUE_PATTERN = /^[A-Za-z_][A-Za-z0-9_.-]*$/
const MAX_DESIGNATION_LENGTH = 128

/** Parse a structured IEC 81346 / GB/T 5094 reference designation without trimming input. */
export function parseDesignation(input: string): DesignationParseResult {
  const errors: DesignationError[] = []
  const fail = (code: DesignationErrorCode, message: string, index: number) => {
    errors.push({ code, message, index })
  }

  if (typeof input !== 'string' || input.length === 0) {
    return {
      ok: false,
      errors: [{ code: 'DESIGNATION_EMPTY', message: '代号不能为空', index: 0 }],
    }
  }
  if (input.length > MAX_DESIGNATION_LENGTH) {
    return {
      ok: false,
      errors: [
        {
          code: 'DESIGNATION_TOO_LONG',
          message: `代号不能超过 ${MAX_DESIGNATION_LENGTH} 个字符`,
          index: MAX_DESIGNATION_LENGTH,
        },
      ],
    }
  }
  if (!/^[A-Za-z0-9_=+.-]+$/.test(input)) {
    const index = [...input].findIndex((char) => !/[A-Za-z0-9_=+.-]/.test(char))
    return {
      ok: false,
      errors: [
        {
          code: 'DESIGNATION_INVALID_CHARACTER',
          message: `代号包含非法字符: ${input[index]}`,
          index,
        },
      ],
    }
  }

  const hasPrefix = /^[=+-]/.test(input)
  if (!hasPrefix) {
    if (!VALUE_PATTERN.test(input)) {
      return {
        ok: false,
        errors: [
          {
            code: 'DESIGNATION_INVALID_VALUE_START',
            message: '代号须以字母或下划线开始',
            index: 0,
          },
        ],
      }
    }
    return { ok: true, designation: { kind: 'single', product: input } }
  }

  const segments: DesignationSegment[] = []
  const seen = new Set<DesignationLevel>()
  let lastLevelIndex = -1
  let segmentIndex = 0
  while (segmentIndex < input.length) {
    const prefix = input[segmentIndex] as DesignationPrefix
    const level = LEVEL_BY_PREFIX[prefix]
    const levelIndex = LEVEL_ORDER.indexOf(level)
    const valueStart = segmentIndex + 1
    let valueEnd = valueStart
    while (valueEnd < input.length && !'=+-'.includes(input[valueEnd])) valueEnd += 1
    const value = input.slice(valueStart, valueEnd)

    if (!value) {
      fail('DESIGNATION_MISSING_VALUE', `${prefix} 后缺少代号内容`, segmentIndex)
    } else if (!VALUE_PATTERN.test(value)) {
      fail(
        'DESIGNATION_INVALID_VALUE_START',
        `${prefix} 后的代号须以字母或下划线开始，仅含字母、数字、_、.、-`,
        valueStart,
      )
    }
    if (seen.has(level)) {
      fail('DESIGNATION_DUPLICATE_LEVEL', `代号层级 ${level} 重复`, segmentIndex)
    }
    if (levelIndex < lastLevelIndex) {
      fail('DESIGNATION_LEVEL_ORDER', '层级顺序须为 =功能面、+位置、-产品', segmentIndex)
    }
    seen.add(level)
    lastLevelIndex = Math.max(lastLevelIndex, levelIndex)
    if (value) segments.push({ level, prefix, value })
    segmentIndex = valueEnd
  }

  if (errors.length > 0) return { ok: false, errors }
  return { ok: true, designation: { kind: 'structured', segments } }
}

/** Format a parsed designation back to its canonical prefixed representation. */
export function formatDesignation(designation: ParsedDesignation): string {
  if (designation.kind === 'single') return designation.product
  return designation.segments.map((segment) => `${segment.prefix}${segment.value}`).join('')
}

export type DesignationIssueCode =
  | 'INVALID_DESIGNATION'
  | 'DUPLICATE_DESIGNATION'
  | 'MISSING_CROSS_REFERENCE_GROUP'
  | 'MISSING_SHEET_REFERENCE'

export interface DesignationIssue {
  code: DesignationIssueCode
  severity: 'error' | 'warning'
  path: string
  message: string
  deviceId?: string
  sheetId?: string
}

/**
 * Opt-in standards checks. Existing documents with legacy tags remain valid when
 * those tags use the single-level product form (for example `K1`).
 */
export function validateDesignations(doc: ElecanvsDocument): DesignationIssue[] {
  const issues: DesignationIssue[] = []
  const electricalDevices = doc.devices
    .map((device, index) => ({ device, index }))
    .filter(({ device }) => device.itemKind !== 'annotation')
  const tags = new Set<string>()
  electricalDevices.forEach(({ device }) => {
    const parsed = parseDesignation(device.tag)
    if (parsed.ok) {
      const product = productDesignation(device)
      if (product) tags.add(product.toUpperCase())
    }
    if (device.tag.trim()) tags.add(device.tag.trim().toUpperCase())
  })
  const seenTags = new Map<string, string>()
  const sheetIds = new Set(
    (doc.sheets && doc.sheets.length > 0 ? doc.sheets : [{ id: 'S1' }]).map((sheet) => sheet.id),
  )

  electricalDevices.forEach(({ device, index }) => {
    const path = `devices[${index}].tag`
    const parsed = parseDesignation(device.tag)
    if (!parsed.ok) {
      issues.push({
        code: 'INVALID_DESIGNATION',
        severity: 'error',
        path,
        message: `设备 ${device.id} 的代号无效: ${parsed.errors.map((error) => error.message).join('；')}`,
        deviceId: device.id,
      })
    }

    const key = device.tag.trim().toUpperCase()
    if (key) {
      const firstDeviceId = seenTags.get(key)
      if (firstDeviceId !== undefined) {
        issues.push({
          code: 'DUPLICATE_DESIGNATION',
          severity: 'error',
          path,
          message: `代号 ${device.tag} 重复，首次用于设备 ${firstDeviceId}`,
          deviceId: device.id,
        })
      } else {
        seenTags.set(key, device.id)
      }
    }

    const group = device.crossRefGroup?.trim()
    if (group && !tags.has(group.toUpperCase())) {
      issues.push({
        code: 'MISSING_CROSS_REFERENCE_GROUP',
        severity: 'warning',
        path: `devices[${index}].crossRefGroup`,
        message: `互引组 ${group} 没有对应的设备代号`,
        deviceId: device.id,
      })
    }

    for (const sheetId of [device.sheetId, device.childSheetId]) {
      if (sheetId && !sheetIds.has(sheetId)) {
        issues.push({
          code: 'MISSING_SHEET_REFERENCE',
          severity: 'error',
          path: `devices[${index}].${sheetId === device.sheetId ? 'sheetId' : 'childSheetId'}`,
          message: `设备 ${device.tag || device.id} 引用了不存在的图纸: ${sheetId}`,
          deviceId: device.id,
          sheetId,
        })
      }
    }
  })
  return issues
}

export type DrawingIssueCode =
  | 'DRAWING_FIELD_MISSING'
  | 'DRAWING_FIELD_INVALID'
  | 'DRAWING_FOLIO_INVALID'
  | 'DRAWING_FOLIO_DUPLICATE'
  | 'DRAWING_SCALE_INVALID'

export interface DrawingConventionIssue {
  code: DrawingIssueCode
  severity: 'error' | 'warning'
  path: string
  message: string
  sheetId?: string
}

const FOLIO_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/
const SCALE_PATTERN = /^\d+(?:\.\d+)?:\d+(?:\.\d+)?$/
const PAPER_SIZES = new Set(['A4', 'A3', 'A2', 'A1', 'A0'])

/**
 * Lightweight IEC 61082 title-block/profile checks. This is deliberately not a
 * full compliance audit: it checks the fields already representable in the IR.
 */
export function validateDrawingConventions(doc: ElecanvsDocument): DrawingConventionIssue[] {
  const issues: DrawingConventionIssue[] = []
  const requireText = (value: unknown, path: string, label: string, sheetId?: string) => {
    if (typeof value !== 'string' || !value.trim()) {
      issues.push({
        code: 'DRAWING_FIELD_MISSING',
        severity: 'error',
        path,
        message: `${label}不能为空`,
        sheetId,
      })
      return false
    }
    return true
  }

  requireText(doc.title, 'title', '图纸标题')
  requireText(doc.metadata?.project, 'metadata.project', '工程名称')
  requireText(doc.metadata?.projectCode, 'metadata.projectCode', '工程/图号')
  if (
    typeof doc.metadata?.revisionNumber !== 'number' ||
    !Number.isInteger(doc.metadata.revisionNumber) ||
    doc.metadata.revisionNumber < 0
  ) {
    issues.push({
      code: 'DRAWING_FIELD_INVALID',
      severity: 'error',
      path: 'metadata.revisionNumber',
      message: 'revisionNumber 必须是非负整数',
    })
  }

  const sheets: Sheet[] =
    doc.sheets && doc.sheets.length > 0
      ? doc.sheets
      : [{ id: 'S1', name: '主图纸', folioNumber: '01' }]
  const seenFolios = new Map<string, string>()
  sheets.forEach((sheet, index) => {
    const basePath = `sheets[${index}]`
    requireText(sheet.name, `${basePath}.name`, '图纸页名称', sheet.id)
    requireText(sheet.folioNumber, `${basePath}.folioNumber`, '图号/页号', sheet.id)
    requireText(sheet.paperSize, `${basePath}.paperSize`, '图纸幅面', sheet.id)
    requireText(sheet.scale, `${basePath}.scale`, '绘图比例', sheet.id)

    const folio = sheet.folioNumber?.trim()
    if (folio && !FOLIO_PATTERN.test(folio)) {
      issues.push({
        code: 'DRAWING_FOLIO_INVALID',
        severity: 'error',
        path: `${basePath}.folioNumber`,
        message: `页号 ${sheet.folioNumber} 只能含字母、数字、_、.、-，且不能含空白或路径分隔符`,
        sheetId: sheet.id,
      })
    } else if (folio) {
      const previousSheetId = seenFolios.get(folio.toUpperCase())
      if (previousSheetId !== undefined) {
        issues.push({
          code: 'DRAWING_FOLIO_DUPLICATE',
          severity: 'error',
          path: `${basePath}.folioNumber`,
          message: `页号 ${folio} 与图纸 ${previousSheetId} 重复`,
          sheetId: sheet.id,
        })
      } else {
        seenFolios.set(folio.toUpperCase(), sheet.id)
      }
    }

    if (sheet.paperSize && !PAPER_SIZES.has(sheet.paperSize)) {
      issues.push({
        code: 'DRAWING_FIELD_INVALID',
        severity: 'error',
        path: `${basePath}.paperSize`,
        message: `不支持的图纸幅面: ${sheet.paperSize}`,
        sheetId: sheet.id,
      })
    }

    if (sheet.scale) {
      const [numerator, denominator] = sheet.scale.split(':')
      if (!SCALE_PATTERN.test(sheet.scale) || Number(numerator) <= 0 || Number(denominator) <= 0) {
        issues.push({
          code: 'DRAWING_SCALE_INVALID',
          severity: 'error',
          path: `${basePath}.scale`,
          message: `绘图比例 ${sheet.scale} 无效，须为正数形式的 n:m`,
          sheetId: sheet.id,
        })
      }
    }
  })
  return issues
}

export interface CrossReferenceSheet {
  sheetId: string
  folioNumber: string
  title: string
}

export interface ContactTerminalPair {
  kind: string
  terminals: string
  unitTag?: string
}

export interface ContactCrossReference {
  deviceId: string
  designation: string
  sheet: CrossReferenceSheet
  contactPairs: ContactTerminalPair[]
  label: string
}

export interface CoilCrossReference {
  deviceId: string
  designation: string
  sheet: CrossReferenceSheet
  label: string
}

export interface DeviceCrossReferences {
  coils: CoilCrossReference[]
  contacts: ContactCrossReference[]
}

export type CrossReferenceMap = Record<string, DeviceCrossReferences>

export const CROSS_REFERENCES_META_KEY = 'iecCrossReferences'
export const CROSS_REFERENCES_VERSION_META_KEY = 'iecCrossReferencesVersion'
export const CROSS_REFERENCES_VERSION = '1'

function productDesignation(device: Device): string | undefined {
  const parsed = parseDesignation(device.tag)
  if (!parsed.ok) return undefined
  if (parsed.designation.kind === 'single') return parsed.designation.product
  const product = parsed.designation.segments.find((segment) => segment.level === 'product')
  return product?.value
}

function documentSheets(doc: ElecanvsDocument): Sheet[] {
  return doc.sheets && doc.sheets.length > 0
    ? doc.sheets
    : [{ id: 'S1', name: '主图纸', folioNumber: '01' }]
}

function sheetReference(device: Device, sheets: Sheet[]): CrossReferenceSheet {
  const sheet = sheets.find((candidate) => candidate.id === device.sheetId) ?? sheets[0]
  return {
    sheetId: sheet.id,
    folioNumber: sheet.folioNumber ?? sheet.id,
    title: sheet.name,
  }
}

function formatReferenceLocation(sheet: CrossReferenceSheet): string {
  return `${sheet.folioNumber} ${sheet.title}`
}

function portLabel(port: DevicePort): string {
  return port.label || port.pinNumber || port.id
}

function relayContactPairs(device: Device): ContactTerminalPair[] {
  const meta = device.meta ?? {}
  const disabledPorts = new Set(
    String(meta.relayDisabledPorts ?? '')
      .split(',')
      .map((portId) => portId.trim())
      .filter(Boolean),
  )
  const prefix = typeof meta.relayPrefix === 'string' && meta.relayPrefix ? meta.relayPrefix : 'K'
  const startNumber =
    typeof meta.relayStartNumber === 'number' && Number.isInteger(meta.relayStartNumber)
      ? meta.relayStartNumber
      : 1
  const channelModes = String(meta.relayChannelModes ?? '')
    .split(',')
    .map((mode) => mode.trim())
  const units = new Map<number, DevicePort[]>()
  device.ports.forEach((port) => {
    const match = /^U(\d+)_(NO|COM|NC)$/.exec(port.id)
    if (!match || port.disabled || disabledPorts.has(port.id)) return
    const unitNumber = Number(match[1])
    const unitPorts = units.get(unitNumber) ?? []
    unitPorts.push(port)
    units.set(unitNumber, unitPorts)
  })

  return [...units.entries()]
    .sort(([left], [right]) => left - right)
    .map(([unitNumber, ports]) => {
      const mode = channelModes[unitNumber - 1] || 'spdt'
      const kinds = new Set(ports.map((port) => port.id.split('_')[1]))
      const no = kinds.has('NO')
      const nc = kinds.has('NC')
      const com = kinds.has('COM')
      const terminals =
        mode === 'spst_no'
          ? 'COM-NO'
          : mode === 'spst_nc'
            ? 'COM-NC'
            : com && no && nc
              ? 'COM-NO/NC'
              : no
                ? 'COM-NO'
                : 'COM-NC'
      return { kind: mode, terminals, unitTag: `${prefix}${startNumber + unitNumber - 1}` }
    })
}

function ordinaryContactPairs(device: Device): ContactTerminalPair[] {
  const contactPorts = device.ports.filter(
    (port) => port.electricalType === 'contact_no' || port.electricalType === 'contact_nc',
  )
  const pairs: ContactTerminalPair[] = []
  for (let index = 0; index + 1 < contactPorts.length; index += 2) {
    const first = contactPorts[index]
    const second = contactPorts[index + 1]
    pairs.push({
      kind: first.electricalType ?? second.electricalType ?? 'contact',
      terminals: `${portLabel(first)}-${portLabel(second)}`,
    })
  }
  return pairs
}

function canonicalGroupDesignation(members: Device[]): string {
  const coil = members.find((device) => device.ports.some((port) => port.electricalType === 'coil'))
  if (!coil) {
    const explicitGroup = members
      .find((device) => device.crossRefGroup?.trim())
      ?.crossRefGroup?.trim()
    if (explicitGroup) return explicitGroup
  }
  const preferred = coil ?? members[0]
  const product = productDesignation(preferred)
  const parsed = parseDesignation(preferred.tag)
  if (product && parsed.ok) {
    if (parsed.designation.kind === 'single' || parsed.designation.segments.length === 1)
      return product
    return formatDesignation(parsed.designation)
  }
  const explicitGroup = members
    .find((device) => device.crossRefGroup?.trim())
    ?.crossRefGroup?.trim()
  return explicitGroup || preferred.tag
}

/**
 * Generate coil/contact and contact/contact references. Grouping prefers
 * `crossRefGroup`; otherwise the IEC product designation (for example `K1`) is
 * shared. Invalid/blank tags, annotations and isolated devices are ignored.
 */
export function generateCrossReferences(doc: ElecanvsDocument): CrossReferenceMap {
  const groups = new Map<string, Device[]>()
  doc.devices.forEach((device) => {
    if (device.itemKind === 'annotation') return
    if (!parseDesignation(device.tag).ok) return
    const key = device.crossRefGroup?.trim() || productDesignation(device) || device.tag.trim()
    if (!key) return
    const normalized = key.toUpperCase()
    const members = groups.get(normalized) ?? []
    members.push(device)
    groups.set(normalized, members)
  })

  const sheets = documentSheets(doc)
  const references: CrossReferenceMap = {}
  groups.forEach((members) => {
    const coils = members.filter((device) =>
      device.ports.some((port) => port.electricalType === 'coil'),
    )
    const contacts = members.filter(
      (device) =>
        device.symbolId === 'relay_strip' ||
        device.ports.some(
          (port) => port.electricalType === 'contact_no' || port.electricalType === 'contact_nc',
        ),
    )
    if (!((coils.length > 0 && contacts.length > 0) || contacts.length > 1)) return

    const designation = canonicalGroupDesignation(members)
    const contactReferences = contacts.map((device) => {
      const sheet = sheetReference(device, sheets)
      const contactPairs =
        device.symbolId === 'relay_strip' ? relayContactPairs(device) : ordinaryContactPairs(device)
      return {
        deviceId: device.id,
        designation,
        sheet,
        contactPairs,
        label: `${designation}:${contactPairs.map((pair) => pair.terminals).join(',')} (${formatReferenceLocation(sheet)})`,
      }
    })
    const coilReferences = coils.map((device) => {
      const sheet = sheetReference(device, sheets)
      return {
        deviceId: device.id,
        designation,
        sheet,
        label: `${designation} (${formatReferenceLocation(sheet)})`,
      }
    })

    members.forEach((device) => {
      const deviceCoils = coilReferences.filter((reference) => reference.deviceId !== device.id)
      const deviceContacts = contactReferences.filter(
        (reference) => reference.deviceId !== device.id,
      )
      if (deviceCoils.length > 0 || deviceContacts.length > 0) {
        references[device.id] = { coils: deviceCoils, contacts: deviceContacts }
      }
    })
  })
  return references
}

/** Immutably write generated references into namespaced device meta fields. */
export function applyCrossReferences(
  doc: ElecanvsDocument,
  references: CrossReferenceMap = generateCrossReferences(doc),
): ElecanvsDocument {
  let changed = false
  const devices = doc.devices.map((device) => {
    const reference = references[device.id]
    const nextMeta: NonNullable<Device['meta']> = { ...device.meta }
    delete nextMeta[CROSS_REFERENCES_META_KEY]
    delete nextMeta[CROSS_REFERENCES_VERSION_META_KEY]
    if (reference) {
      nextMeta[CROSS_REFERENCES_META_KEY] = JSON.stringify(reference)
      nextMeta[CROSS_REFERENCES_VERSION_META_KEY] = CROSS_REFERENCES_VERSION
    }
    const previousSerialized = device.meta?.[CROSS_REFERENCES_META_KEY]
    const nextSerialized = nextMeta[CROSS_REFERENCES_META_KEY]
    if (previousSerialized === nextSerialized) {
      const previousVersion = device.meta?.[CROSS_REFERENCES_VERSION_META_KEY]
      if (previousVersion === nextMeta[CROSS_REFERENCES_VERSION_META_KEY]) return device
    }
    const hasMeta = Object.keys(nextMeta).length > 0
    changed = true
    return {
      ...device,
      ...(hasMeta ? { meta: nextMeta } : { meta: undefined }),
    }
  })
  return changed ? { ...doc, devices } : doc
}
