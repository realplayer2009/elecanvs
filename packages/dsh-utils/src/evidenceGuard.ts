/**
 * Evidence-only reference guard for model-generated plans and tool arguments.
 *
 * The guard deliberately validates *references*, not new values. For example,
 * `rename_wire_label` must prove `id`, while its new `label` is unrestricted.
 * It is pure and shared by the dsh plugin and MCP server; no filesystem or
 * model-provider APIs are used here.
 */

export type EvidenceKind =
  | 'deviceId'
  | 'deviceTag'
  | 'portId'
  | 'portRef'
  | 'wireId'
  | 'wireLabel'
  | 'netId'
  | 'netName'
  | 'terminalStripId'
  | 'terminalTag'
  | 'shortingGroupId'
  | 'sheetId'
  | 'harnessId'
  | 'powerBusId'
  | 'groupId'
  | 'referenceId'
  | 'symbolId'

export type EvidenceSets = Record<EvidenceKind, Set<string>>

/** References observed in successful tool results. Empty sets are valid. */
export type EvidenceSet = Readonly<EvidenceSets> & EvidenceAliases

/** Plural aliases for callers that prefer collection names. */
export type EvidenceAliases = Readonly<{
  deviceIds: ReadonlySet<string>
  deviceTags: ReadonlySet<string>
  portIds: ReadonlySet<string>
  portRefs: ReadonlySet<string>
  wireIds: ReadonlySet<string>
  wireLabels: ReadonlySet<string>
  netIds: ReadonlySet<string>
  netNames: ReadonlySet<string>
  terminalStripIds: ReadonlySet<string>
  terminalTags: ReadonlySet<string>
  shortingGroupIds: ReadonlySet<string>
  sheetIds: ReadonlySet<string>
  harnessIds: ReadonlySet<string>
  powerBusIds: ReadonlySet<string>
  groupIds: ReadonlySet<string>
  referenceIds: ReadonlySet<string>
  symbolIds: ReadonlySet<string>
}>

export type Evidence = EvidenceSet & EvidenceAliases

export interface EvidenceViolation {
  code: 'EVIDENCE_REFERENCE_MISSING'
  kind: EvidenceKind
  value: string
  path: string
  message: string
}

export interface EvidenceValidationResult {
  valid: boolean
  violations: EvidenceViolation[]
}

export interface EvidenceValidationOptions {
  /** Tool name enables context-sensitive fields such as trace `from` / `to`. */
  toolName?: string
}

const KIND_LABELS: Record<EvidenceKind, string> = {
  deviceId: '设备 id',
  deviceTag: '设备位号',
  portId: '引脚 id',
  portRef: '设备.引脚引用',
  wireId: '导线 id',
  wireLabel: '线号',
  netId: '网络 id',
  netName: '网络名',
  terminalStripId: '端子排 id',
  terminalTag: '端子排位号',
  shortingGroupId: '短接组 id',
  sheetId: '图纸 id',
  harnessId: '线束 id',
  powerBusId: '母线 id',
  groupId: '分组 id',
  referenceId: '跨页引用 id',
  symbolId: '符号 id',
}

const REFERENCE_FIELDS: Record<string, EvidenceKind> = {
  deviceId: 'deviceId',
  sourceDeviceId: 'deviceId',
  targetDeviceId: 'deviceId',
  deviceTag: 'deviceTag',
  portId: 'portId',
  sourcePortId: 'portId',
  targetPortId: 'portId',
  wireId: 'wireId',
  sourceWireId: 'wireId',
  targetWireId: 'wireId',
  wireLabel: 'wireLabel',
  oldWireLabel: 'wireLabel',
  currentWireLabel: 'wireLabel',
  netId: 'netId',
  netName: 'netName',
  networkName: 'netName',
  terminalStripId: 'terminalStripId',
  terminalTag: 'terminalTag',
  shortingGroupId: 'shortingGroupId',
  groupIds: 'shortingGroupId',
  stripDeviceId: 'terminalStripId',
  stripTag: 'terminalTag',
  sheetId: 'sheetId',
  sourceSheetId: 'sheetId',
  targetSheetId: 'sheetId',
  parentSheetId: 'sheetId',
  harnessId: 'harnessId',
  powerBusId: 'powerBusId',
  groupId: 'groupId',
  referenceId: 'referenceId',
  symbolId: 'symbolId',
}

const REFERENCE_OP_KINDS: Record<string, EvidenceKind> = {
  update_device: 'deviceId',
  remove_device: 'deviceId',
  update_wire: 'wireId',
  remove_wire: 'wireId',
  rename_wire_label: 'wireId',
  update_sheet: 'sheetId',
  remove_sheet: 'sheetId',
  update_harness: 'harnessId',
  remove_harness: 'harnessId',
  update_power_bus: 'powerBusId',
  remove_power_bus: 'powerBusId',
  update_group: 'groupId',
  remove_group: 'groupId',
  update_reference: 'referenceId',
  remove_reference: 'referenceId',
}

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

export function createEvidenceSet(): EvidenceSets {
  return {
    deviceId: new Set(),
    deviceTag: new Set(),
    portId: new Set(),
    portRef: new Set(),
    wireId: new Set(),
    wireLabel: new Set(),
    netId: new Set(),
    netName: new Set(),
    terminalStripId: new Set(),
    terminalTag: new Set(),
    shortingGroupId: new Set(),
    sheetId: new Set(),
    harnessId: new Set(),
    powerBusId: new Set(),
    groupId: new Set(),
    referenceId: new Set(),
    symbolId: new Set(),
  }
}

function addPortRef(evidence: EvidenceSets, device: string | undefined, port: unknown): void {
  const pin = text(port)
  if (!pin) return
  evidence.portId.add(pin)
  if (!device) return
  evidence.deviceId.add(device)
  evidence.deviceTag.add(device)
  evidence.portRef.add(`${device}.${pin}`)
}

function collectObject(value: Record<string, unknown>, evidence: EvidenceSets): void {
  const id = text(value.id)
  const tag = text(value.tag)
  const wire = object(value.source) && object(value.target)
  const net =
    id !== undefined && text(value.name) !== undefined && text(value.signalType) !== undefined

  if (Array.isArray(value.ports) && tag !== undefined) {
    if (id) evidence.deviceId.add(id)
    if (tag) evidence.deviceTag.add(tag)
    const symbol = text(value.symbolId)
    if (symbol) evidence.symbolId.add(symbol)
    for (const port of value.ports) {
      if (!object(port)) continue
      addPortRef(evidence, id, port.id)
      const label = text(port.label)
      const pinNumber = text(port.pinNumber)
      if (label) evidence.portId.add(label)
      if (pinNumber) evidence.portId.add(pinNumber)
    }
  }

  if (wire) {
    if (id) evidence.wireId.add(id)
    const label = text(value.label)
    if (label) evidence.wireLabel.add(label)
    const netId = text(value.netId)
    if (netId) evidence.netId.add(netId)
    for (const endpoint of [value.source, value.target]) {
      if (!object(endpoint)) continue
      const deviceId = text(endpoint.deviceId)
      if (deviceId) {
        evidence.deviceId.add(deviceId)
        evidence.deviceTag.add(deviceId)
      }
      addPortRef(evidence, deviceId, endpoint.portId)
    }
  }

  if (net) {
    if (id) evidence.netId.add(id)
    const name = text(value.name)
    if (name) evidence.netName.add(name)
  }
}

function collectArray(values: unknown[], evidence: EvidenceSets, field: string): void {
  for (const value of values) {
    if (object(value)) {
      collectValue(value, evidence, field)
      continue
    }
    const item = text(value)
    if (!item) continue
    if (field === 'devices' || field === 'strips') evidence.deviceTag.add(item)
    if (field === 'nets') evidence.netName.add(item)
    if (field === 'wireIds') evidence.wireId.add(item)
    if (field === 'groupIds' || field === 'shortingGroupIds') {
      evidence.shortingGroupId.add(item)
    }
  }
}

function collectValue(value: unknown, evidence: EvidenceSets, field = ''): void {
  if (typeof value === 'string') {
    const parsed = parseJsonText(value)
    if (parsed !== undefined) {
      collectValue(parsed, evidence, field)
      return
    }
    if (field === 'text' || field === 'content') {
      collectEmbeddedEvidence(value, evidence)
    }
    return
  }
  if (Array.isArray(value)) {
    collectArray(value, evidence, field)
    return
  }
  if (!object(value)) return
  if (value.isError === true) return

  const id = text(value.id)
  const tag = text(value.tag)
  if (field === 'devices') {
    if (id) evidence.deviceId.add(id)
    if (tag) evidence.deviceTag.add(tag)
    const symbol = text(value.symbolId)
    if (symbol) evidence.symbolId.add(symbol)
  }
  if (field === 'nets') {
    if (id) evidence.netId.add(id)
    const name = text(value.name)
    if (name) evidence.netName.add(name)
  }
  if (field === 'sheets' || (id && text(value.folioNumber) !== undefined)) {
    if (id) evidence.sheetId.add(id)
  }
  if (field === 'harnesses' || (id && Array.isArray(value.wireIds))) {
    if (id) evidence.harnessId.add(id)
    if (tag) evidence.deviceTag.add(tag)
  }
  if (field === 'powerBuses' || (id && tag && Array.isArray(value.conductors))) {
    if (id) evidence.powerBusId.add(id)
    if (tag) evidence.deviceTag.add(tag)
    const name = text(value.name)
    if (name) evidence.netName.add(name)
  }
  if (
    field === 'groups' ||
    (id && text(value.label) !== undefined && text(value.x) !== undefined)
  ) {
    if (id) evidence.groupId.add(id)
  }
  if (
    field === 'references' ||
    (id && text(value.targetSheetId) !== undefined && text(value.signal) !== undefined)
  ) {
    if (id) evidence.referenceId.add(id)
  }
  if (
    field === 'wireSample' ||
    (id && text(value.label) !== undefined && text(value.from) !== undefined)
  ) {
    if (id) evidence.wireId.add(id)
    const label = text(value.label)
    if (label) evidence.wireLabel.add(label)
    collectEndpointText(value.from, evidence)
    collectEndpointText(value.to, evidence)
  }

  const stripId = text(value.deviceId) ?? text(value.stripDeviceId)
  const stripTag = text(value.tag) ?? text(value.stripTag)
  if (
    field === 'strips' ||
    field === 'strip' ||
    (stripId && stripTag && text(value.totalUnits) !== undefined)
  ) {
    if (stripId) {
      evidence.terminalStripId.add(stripId)
      evidence.deviceId.add(stripId)
    }
    if (stripTag) {
      evidence.terminalTag.add(stripTag)
      evidence.deviceTag.add(stripTag)
    }
  }
  if (field === 'shortingGroups') {
    if (id) evidence.shortingGroupId.add(id)
  } else if (Array.isArray(value.shortingGroups)) {
    collectArray(value.shortingGroups, evidence, 'shortingGroups')
  }

  collectObject(value, evidence)
  for (const [key, child] of Object.entries(value)) {
    collectValue(child, evidence, key)
    const diffKind = DIFF_ID_KINDS[key]
    if (diffKind && Array.isArray(child)) {
      for (const item of child) {
        const reference = text(item)
        if (reference) evidence[diffKind].add(reference)
      }
    }
  }
}

const DIFF_ID_KINDS: Record<string, EvidenceKind> = {
  addedDeviceIds: 'deviceId',
  modifiedDeviceIds: 'deviceId',
  removedDeviceIds: 'deviceId',
  addedWireIds: 'wireId',
  modifiedWireIds: 'wireId',
  removedWireIds: 'wireId',
  addedGroupIds: 'groupId',
  modifiedGroupIds: 'groupId',
  removedGroupIds: 'groupId',
  addedReferenceIds: 'referenceId',
  modifiedReferenceIds: 'referenceId',
  removedReferenceIds: 'referenceId',
  addedPowerBusIds: 'powerBusId',
  modifiedPowerBusIds: 'powerBusId',
  removedPowerBusIds: 'powerBusId',
  addedSheetIds: 'sheetId',
  modifiedSheetIds: 'sheetId',
  removedSheetIds: 'sheetId',
  addedHarnessIds: 'harnessId',
  modifiedHarnessIds: 'harnessId',
  removedHarnessIds: 'harnessId',
}

function parseJsonText(value: string): unknown {
  const trimmed = value.trim()
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return undefined
  try {
    return JSON.parse(trimmed) as unknown
  } catch {
    return undefined
  }
}

function collectEndpointText(value: unknown, evidence: EvidenceSets): void {
  const endpoint = text(value)
  if (!endpoint) return
  const match = endpoint.match(/^(.+)\.([^.\s]+)$/)
  if (!match) return
  evidence.portRef.add(endpoint)
  evidence.deviceTag.add(match[1])
  evidence.deviceId.add(match[1])
  evidence.portId.add(match[2])
}

/** Extract common references from rendered tool text without trusting prose claims. */
function collectEmbeddedEvidence(value: string, evidence: EvidenceSets): void {
  for (const match of value.matchAll(/\b(?:wire|w)[_-][A-Za-z0-9_-]+\b/g)) {
    evidence.wireId.add(match[0])
  }
  for (const match of value.matchAll(
    /(?:^|[\s（(])((?:dev|device)[_-][A-Za-z0-9_-]+)(?=$|[\s)）])/g,
  )) {
    evidence.deviceId.add(match[1])
  }
  for (const match of value.matchAll(
    /(?:^|[\s（(])([A-Za-z][A-Za-z0-9_]*\d+)\.([A-Za-z0-9_+-]+)/g,
  )) {
    evidence.portRef.add(`${match[1]}.${match[2]}`)
    evidence.deviceTag.add(match[1])
    evidence.portId.add(match[2])
  }
}

/**
 * Extract evidence from successful tool results (raw values, MCP content blocks,
 * or DSH `tool/result` events). Error results are ignored.
 */
export function extractEvidence(toolResults: readonly unknown[]): Evidence {
  const evidence = createEvidenceSet()
  for (const result of toolResults) {
    if (!object(result)) {
      collectValue(result, evidence)
      continue
    }
    if (result.isError === true) continue
    collectValue(result, evidence)
  }
  return {
    ...evidence,
    deviceIds: evidence.deviceId,
    deviceTags: evidence.deviceTag,
    portIds: evidence.portId,
    portRefs: evidence.portRef,
    wireIds: evidence.wireId,
    wireLabels: evidence.wireLabel,
    netIds: evidence.netId,
    netNames: evidence.netName,
    terminalStripIds: evidence.terminalStripId,
    terminalTags: evidence.terminalTag,
    shortingGroupIds: evidence.shortingGroupId,
    sheetIds: evidence.sheetId,
    harnessIds: evidence.harnessId,
    powerBusIds: evidence.powerBusId,
    groupIds: evidence.groupId,
    referenceIds: evidence.referenceId,
    symbolIds: evidence.symbolId,
  }
}

function checkReference(
  value: unknown,
  kind: EvidenceKind,
  path: string,
  evidence: EvidenceSet,
  violations: EvidenceViolation[],
): void {
  const reference = text(value)
  if (!reference || evidence[kind].has(reference)) return
  violations.push({
    code: 'EVIDENCE_REFERENCE_MISSING',
    kind,
    value: reference,
    path,
    message: `[EVIDENCE_REFERENCE_MISSING] ${path} 引用了${KIND_LABELS[kind]} ${JSON.stringify(
      reference,
    )}，但该引用不存在于已成功执行的工具返回 evidence 中。请先调用只读工具核对，禁止猜测。`,
  })
}

function validateValue(
  value: unknown,
  evidence: EvidenceSet,
  options: EvidenceValidationOptions,
  path: string,
  violations: EvidenceViolation[],
): void {
  if (Array.isArray(value)) {
    value.forEach((item, index) =>
      validateValue(item, evidence, options, `${path}[${index}]`, violations),
    )
    return
  }
  if (!object(value)) return

  const op = text(value.op)
  for (const [key, child] of Object.entries(value)) {
    const childPath = path ? `${path}.${key}` : key
    const fieldKind = REFERENCE_FIELDS[key]
    if (fieldKind) checkReference(child, fieldKind, childPath, evidence, violations)

    if (key === 'id' && op && REFERENCE_OP_KINDS[op]) {
      checkReference(child, REFERENCE_OP_KINDS[op], childPath, evidence, violations)
    }

    const deviceRef =
      key === 'device' ||
      ((key === 'from' || key === 'to') && options.toolName === 'elecanvs_trace')
    if (deviceRef && typeof child === 'string') {
      const device = child.split('.')[0]
      if (evidence.deviceIds.has(device) || evidence.deviceTags.has(device)) {
        if (child.includes('.')) checkReference(child, 'portRef', childPath, evidence, violations)
      } else {
        checkReference(
          device,
          evidence.deviceIds.size > 0 ? 'deviceId' : 'deviceTag',
          childPath,
          evidence,
          violations,
        )
      }
    }

    if (key === 'strip' && options.toolName?.startsWith('terminal_')) {
      if (evidence.terminalStripIds.has(text(child) ?? '')) {
        checkReference(child, 'terminalStripId', childPath, evidence, violations)
      } else {
        checkReference(child, 'terminalTag', childPath, evidence, violations)
      }
    }

    validateValue(child, evidence, options, childPath, violations)
  }
}

/** Validate explicit reference fields in AI output, a plan, or tool arguments. */
export function validateEvidenceReferences(
  candidate: unknown,
  evidence: EvidenceSet,
  options: EvidenceValidationOptions = {},
): EvidenceValidationResult {
  const violations: EvidenceViolation[] = []
  validateValue(candidate, evidence, options, '$', violations)
  return { valid: violations.length === 0, violations }
}

/** Validate tool arguments with tool-name-specific reference semantics. */
export function validateToolEvidenceReferences(
  toolName: string,
  args: unknown,
  evidence: EvidenceSet,
): EvidenceValidationResult {
  return validateEvidenceReferences(args, evidence, { toolName })
}

/** Validate reference-bearing arguments of every step in an AI-generated plan. */
export function validatePlanEvidenceReferences(
  plan: unknown,
  evidence: EvidenceSet,
): EvidenceValidationResult {
  const violations: EvidenceViolation[] = []
  const steps = object(plan) && Array.isArray(plan.steps) ? plan.steps : plan
  if (!Array.isArray(steps)) {
    return validateEvidenceReferences(plan, evidence)
  }
  for (const [index, step] of steps.entries()) {
    if (!object(step)) continue
    const toolName = text(step.tool) ?? text(step.name) ?? ''
    const args = step.arguments ?? step.args ?? step.parameters ?? step.input ?? step
    const result = validateToolEvidenceReferences(toolName, args, evidence)
    violations.push(
      ...result.violations.map((violation) => ({
        ...violation,
        path: `$.steps[${index}]${violation.path === '$' ? '' : violation.path.slice(1)}`,
      })),
    )
  }
  return { valid: violations.length === 0, violations }
}

/** One-line, model-readable denial suitable for a tool gate. */
export function formatEvidenceViolation(result: EvidenceValidationResult): string {
  return result.violations.map((violation) => violation.message).join('\n')
}
