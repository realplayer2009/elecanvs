import type { Device, ElecanvsDocument, TerminalBridge, TerminalKind } from '@elecanvs/ir'

export type SimpleTerminalKind = 'feed_through' | 'test' | 'ground'

export type TerminalOrientation = 'vertical' | 'horizontal'

export interface TerminalNumberingSpec {
  start: number
  prefix: string
  step: number
}

export interface TerminalStripSpec {
  unitCount: number
  unitPitch: number
  inCount: 1 | 2 | 3 | 4
  outCount: 1 | 2 | 3 | 4
  orientation: TerminalOrientation
  numbering: TerminalNumberingSpec
  kind: SimpleTerminalKind
  /**
   * 端子号牌字号（px，范围 8..48）。省略时随 `unitPitch` 自动平滑缩放，
   * 以保持既有图纸（标准节距 70）的渲染完全一致。
   */
  fontSize?: number
}

export type TerminalBridgeKind = 'jumper' | 'shorting_bar'

export type TerminalShortingSide = 'internal' | 'external'

/**
 * A parameterized equipotential shorting group spanning two or more terminal units,
 * e.g. units 3-4-5 on the internal side are realized by bridges 3L↔4L and 4L↔5L
 * that share one `groupId`.
 */
export interface TerminalShortingGroup {
  /** Stable id shared by every pairwise bridge of this group. */
  groupId: string
  /** Terminal unit numbers in chain order, e.g. ["3", "4", "5"]. */
  units: string[]
  /** Port id used on each unit (aligned with `units`). */
  portIds: string[]
  /** Which side of the terminal is shorted: internal (柜内侧) or external (柜外侧). */
  side: TerminalShortingSide
  kind: TerminalBridgeKind
  label?: string
  /** Pairwise bridges that realize this group (`units.length - 1` items). */
  bridges: TerminalBridge[]
}

/** Declarative input accepted by `setTerminalShortings` and the `terminal_shorting` tool. */
export interface TerminalShortingGroupInput {
  /** Terminal unit numbers, e.g. ["3", "4", "5"] or [3, 4, 5]; order is preserved. */
  units: Array<string | number>
  kind?: TerminalBridgeKind
  side?: TerminalShortingSide
  label?: string
}

export type TerminalShortingErrorCode =
  | 'GROUP_TOO_SMALL'
  | 'DUPLICATE_UNIT'
  | 'UNKNOWN_UNIT'
  | 'UNIT_CONFLICT'
  | 'BAD_KIND'
  | 'BAD_SIDE'
  | 'BAD_INPUT'

export interface TerminalShortingError {
  code: TerminalShortingErrorCode
  message: string
  /** Index of the offending group in the submitted list. */
  groupIndex: number
  unit?: string
  units?: string[]
  availableUnits?: string[]
  suggestion?: string
}

export interface SetTerminalShortingsOptions {
  /** replace targets managed internal bars; merge never removes existing bridges. */
  mode?: 'replace' | 'merge'
}

export interface SetTerminalShortingsResult {
  ok: boolean
  /** New document when ok; the untouched input document when validation failed. */
  document: ElecanvsDocument
  /** Normalized groups after applying (empty on failure). */
  groups: TerminalShortingGroup[]
  /** Managed internal shorting-bar bridges removed by this call (always 0 in merge mode). */
  removedBridgeCount: number
  /** Pairwise bridges actually created by this call. */
  addedBridgeCount: number
  /** Existing bridges left untouched by this call. */
  preservedBridgeCount?: number
  /** Explicit deletion boundary; absent on validation failure. */
  deletionScope?: 'managed_internal_shorting_bars' | 'none'
  errors: TerminalShortingError[]
  message: string
}

export interface BlockedTerminalPort {
  portId: string
  unitNumber: string
  side: 'internal' | 'external'
  wireIds: string[]
  wireLabels: string[]
}

export interface ConfigureTerminalStripResult {
  ok: boolean
  document: ElecanvsDocument
  spec: TerminalStripSpec
  stripDevice?: Device
  blockedPorts?: BlockedTerminalPort[]
  message: string
}

export interface TerminalWireEnd {
  wireId: string
  wireLabel: string
  netId?: string
  peerDeviceId: string
  peerTag: string
  peerPortId: string
  signalType: string
  gauge?: string
  color?: string
  shielded?: boolean
}

export interface TerminalUnitView {
  /** Logical terminal number shown on the DIN-rail block (e.g. "1", "2", "3"). */
  number: string
  /** Underlying device port ids mapped to internal/external side of this unit. */
  internalPortIds: string[]
  externalPortIds: string[]
  kind: TerminalKind
  internalWires: TerminalWireEnd[]
  externalWires: TerminalWireEnd[]
  /** True when neither side has any connected wire. */
  isSpare: boolean
  /** True when internal or external side connects to a bridge/jumper. */
  bridged: boolean
}

export interface TerminalStripView {
  deviceId: string
  tag: string
  name: string
  spec?: string
  location?: string
  totalUnits: number
  usedUnits: number
  spareUnits: number
  bridgeCount: number
  /** Number of logical shorting groups (a 3-unit bar counts as one group). */
  shortingGroupCount: number
  units: TerminalUnitView[]
  bridges: TerminalBridge[]
  /** Shorting groups derived from `bridges` (legacy ungrouped pairs become 2-unit groups). */
  shortingGroups: TerminalShortingGroup[]
}

export interface TerminalStripSummary {
  deviceId: string
  tag: string
  name: string
  spec?: string
  location?: string
  totalUnits: number
  usedUnits: number
  spareUnits: number
  bridgeCount: number
  shortingGroupCount: number
}

export type TerminalCheckCode =
  | 'TERM_SINGLE_SIDED'
  | 'TERM_OVER_CRIMPED'
  | 'TERM_CT_NOT_TEST_TYPE'
  | 'TERM_MIXED_NETS'
  | 'TERM_INVALID_BRIDGE'
  | 'TERM_SPARE_NO_FLAG'

export interface TerminalCheckIssue {
  id: string
  code: TerminalCheckCode
  severity: 'error' | 'warning' | 'info'
  stripTag: string
  stripDeviceId: string
  terminalNumber: string
  message: string
  suggestion: string
}
