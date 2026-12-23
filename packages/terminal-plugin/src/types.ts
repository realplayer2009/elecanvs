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
  inCount: 1 | 2 | 3 | 4
  outCount: 1 | 2 | 3 | 4
  orientation: TerminalOrientation
  numbering: TerminalNumberingSpec
  kind: SimpleTerminalKind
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
  units: TerminalUnitView[]
  bridges: TerminalBridge[]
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
