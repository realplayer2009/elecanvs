import type { ELECANVS_SCHEMA_VERSION } from './schema.js'

export type DiagramDomain = 'power-secondary' | 'robotics-harness' | 'hybrid'

export type DiagramStandard = 'GB/T 4728' | 'IEC 60617' | 'CUSTOM'

export type PortSide = 'top' | 'bottom' | 'left' | 'right'

export type ElectricalType =
  | 'power_pos'
  | 'power_neg'
  | 'ac_phase'
  | 'ac_neutral'
  | 'ct_s1'
  | 'ct_s2'
  | 'vt_sec'
  | 'coil'
  | 'contact_no'
  | 'contact_nc'
  | 'signal_io'
  | 'can_h'
  | 'can_l'
  | 'ethercat'
  | 'rs485'
  | 'shield'
  | 'ground'
  | 'terminal'
  | 'generic'

export type SignalType =
  | 'dc_control'
  | 'ac_power'
  | 'ct_current'
  | 'vt_voltage'
  | 'power_24v'
  | 'power_gnd'
  | 'can_bus'
  | 'ethercat'
  | 'rs485'
  | 'pwm'
  | 'io_signal'
  | 'safety'
  | 'shield'
  | 'ground'
  | 'generic'

export interface Point {
  x: number
  y: number
}

export type TerminalKind =
  'feed_through' | 'test' | 'ground' | 'fuse' | 'disconnect' | 'double_level'

export interface TerminalBridge {
  fromPortId: string
  toPortId: string
  label?: string
  kind?: 'jumper' | 'shorting_bar'
  /**
   * Optional group id shared by every pairwise bridge of one multi-terminal
   * shorting bar (e.g. units 3-4-5 → bridges 3L↔4L and 4L↔5L with the same id).
   * Single-pair jumpers may omit it.
   */
  groupId?: string
}

export interface DevicePort {
  /** Unique port id within the device (e.g. "A1", "1", "CAN_H"). */
  id: string
  /** Display label shown near the pin. */
  label: string
  /** Anchor side on the device bounding box. */
  side: PortSide
  /** Normalized offset along that side in [0, 1]. Defaults to evenly distributed. */
  offset: number
  electricalType: ElectricalType
  pinNumber?: string
  voltage?: string
  maxCurrentA?: number
  /** Optional ports do not trigger dangling-pin warnings when unconnected. */
  optional?: boolean
  /**
   * Disabled / unused port (e.g. an unused relay contact): rendered as an X instead of a
   * terminal circle and cannot be connected. The port stays on the device for layout stability.
   */
  disabled?: boolean
  /** Terminal-strip-specific metadata (ignored for non-terminal devices). */
  terminalKind?: TerminalKind
  terminalSide?: 'internal' | 'external'
}

export interface Device {
  id: string
  /** Electrical devices participate in nets/ERC; annotation items only carry layout meaning. */
  itemKind?: 'electrical' | 'annotation'
  /** Engineering tag / 位号 (e.g. "QF1", "KM1", "TA1", "DRV1", "J1"). */
  tag: string
  /** References a symbol definition in @elecanvs/symbols. */
  symbolId: string
  name: string
  category: string
  width: number
  height: number
  x: number
  y: number
  rotation?: number
  /** Optional cabinet/panel/zone location (e.g. "=10kV_K01+PANEL"). */
  location?: string
  /** Model / spec for BOM (e.g. "DC220V", "CANopen 24V 20A"). */
  spec?: string
  manufacturer?: string
  ports: DevicePort[]
  /** Optional cross-reference tag linking coils and contacts (e.g. "K1"). */
  crossRefGroup?: string
  /** Optional sheet/folio id for multi-page diagrams. */
  sheetId?: string
  /** Optional link to a subdiagram sheet representing this device's internal circuit. */
  childSheetId?: string
  /** Optional terminal strip jumper/shorting bridges (for `terminal_block` devices). */
  bridges?: TerminalBridge[]
  meta?: Record<string, string | number | boolean>
}

export interface GroupBox {
  id: string
  label: string
  description?: string
  sheetId?: string
  x: number
  y: number
  width: number
  height: number
  color?: string
  zIndex?: number
  /** Label offset from the group's top-left corner, in canvas pixels. */
  labelDx?: number
  labelDy?: number
  /** Label font size in canvas pixels (8–48); defaults to 12. */
  labelFontSize?: number
  /**
   * When present (at least two ids), this box is a 「组合」 frame whose geometry
   * is auto-fitted to the member devices and wires. Standalone group boxes omit it.
   */
  memberIds?: string[]
}

export interface CrossSheetReference {
  id: string
  /** Source sheet containing this off-sheet connector. */
  sheetId?: string
  /** Destination sheet id. */
  targetSheetId: string
  /** Signal/potential shown beside the connector, e.g. "A411", "至加热器". */
  signal: string
  /** Optional destination terminal/tag description. */
  targetRef?: string
  /** Optional binding to a port id on the parent block device whose childSheetId points to this sheet. */
  interfacePortId?: string
  /** Optional explicit pairing id for cross-sheet continuation connectors. */
  linkId?: string
  direction?: 'left' | 'right' | 'up' | 'down'
  x: number
  y: number
  width: number
  height: number
  color?: string
}

export interface PowerBus {
  id: string
  tag: string
  name: string
  sheetId?: string
  /** Comma-separated conductor designations in drawing order. */
  conductors: string[]
  signalType: SignalType
  voltage?: string
  x: number
  y: number
  width: number
  height: number
  color?: string
  meta?: Record<string, string | number | boolean>
  /** Optional tap points used for interactive wiring. */
  ports?: DevicePort[]
}

export interface WireEndpoint {
  /** Device id, or a PowerBus id for backward-compatible bus tap endpoints. */
  deviceId: string
  portId: string
}

export interface WireLabelPosition {
  /** Relative distance along edge path (0..1) or absolute distance in px. */
  distance: number
  /** Perpendicular offset from the edge path in px, or explicit `{ x, y }` offset. */
  offset?: number | Point
  /** Optional label rotation angle in degrees. */
  angle?: number
  /** Optional renderer-agnostic label positioning/offset flags. */
  options?: {
    absoluteDistance?: boolean
    reverseDistance?: boolean
    absoluteOffset?: boolean
    keepGradient?: boolean
    ensureLegibility?: boolean
  }
}

export interface Wire {
  id: string
  /** Wire label / 线号 / 回路标号 (e.g. "101", "102", "A411", "CAN_H"). */
  label: string
  /** Whether the wire label is rendered on the canvas. Defaults to false when absent. */
  labelVisible?: boolean
  /**
   * Owner sheet for page-scoped views and exports. When absent, the wire is
   * owned by its source endpoint's sheet (or the default sheet for legacy
   * single-sheet documents). Cross-sheet wires stay on their owner page; page
   * filters include the remote endpoint as a boundary node so the wire remains
   * valid and connectivity is not silently lost.
   */
  sheetId?: string
  /**
   * Declared logical net identifier (for naming/diagnostics), not an
   * equipotential proof. Physical connectivity is derived from wires,
   * terminal bridges and hierarchy bindings by `buildConnectivityGraph`.
   * Conflicting declarations are reported by `netlist.netIdConflicts`.
   */
  netId?: string
  source: WireEndpoint
  target: WireEndpoint
  signalType: SignalType
  voltage?: string
  /** Wire cross-section or gauge (e.g. "1.5mm²", "2.5mm²", "20AWG"). */
  gauge?: string
  /** Wire insulation color (IEC abbr or CSS/hex name). */
  color?: string
  /** Per-wire rendered stroke width in px (0.5–12). Overrides the document default. */
  strokeWidth?: number
  /** Show a directional arrowhead at the source (start) end of the wire. Defaults to false. */
  arrowStart?: boolean
  /** Show a directional arrowhead at the target (end) end of the wire. Defaults to false. */
  arrowEnd?: boolean
  shielded?: boolean
  twistedPair?: boolean
  harnessId?: string
  /** Core id within the referenced harness (paired with harnessId). */
  coreId?: string
  routeMode?: 'manhattan' | 'orth' | 'er'
  /** True when the user has manually edited segments or vertices; keeps exact orthogonal path. */
  manualRoute?: boolean
  /** True when vertices were generated by ELK auto layout; cleared automatically if an attached device moves. */
  autoRouted?: boolean
  vertices?: Point[]
  /** Persisted wire label position along/offset from the path (from dragging labels). */
  labelPosition?: WireLabelPosition
  notes?: string
}

export interface Net {
  id: string
  name: string
  signalType: SignalType
  voltage?: string
  color?: string
  description?: string
}

export interface Harness {
  id: string
  tag: string
  cableType?: string
  shielded?: boolean
  lengthMm?: number
  wireIds: string[]
  /** Ordered physical cores; all extended harness metadata is optional. */
  cores?: HarnessCore[]
  shield?: HarnessShield
  twistedPairs?: TwistedPair[]
  branches?: HarnessBranch[]
  connectors?: HarnessConnector[]
  notes?: string
}

export interface HarnessCore {
  id: string
  /** Pin/core marking printed on the cable (e.g. "1", "2", "1A"). */
  number: string
  color?: string
  gauge?: string
  /** Actual cut length of this core; falls back to Harness.lengthMm when absent. */
  lengthMm?: number
  wireId?: string
  signalType?: SignalType
  notes?: string
}

export interface HarnessShield {
  type: 'braid' | 'foil' | 'spiral' | 'drain'
  material?: string
  /** Shield coverage percentage in [0, 100]. */
  coverage?: number
  /** Whether the shield/drain is bonded to protective earth. */
  terminated?: boolean
  /** Drain wire in Harness.wireIds, when modeled as a separate wire. */
  groundWireId?: string
}

export interface TwistedPair {
  id: string
  /** Exactly two distinct core ids forming one twisted pair. */
  coreIds: [string, string]
  twistPitchMm?: number
  notes?: string
}

export interface HarnessBranch {
  id: string
  label: string
  coreIds: string[]
}

export interface HarnessConnector {
  id: string
  side: 'source' | 'target'
  /** Device or power-bus id whose pins terminate the cores. */
  deviceId: string
  corePorts: Array<{ coreId: string; portId: string }>
}

export interface DocumentMetadata {
  author?: string
  project?: string
  projectCode?: string
  revision?: string
  revisionNumber?: number
  changeSummary?: string
  standardProfile?: string
  updatedAt?: string
  description?: string
  /** Minimum clearance (px) kept between a routed wire segment and other devices. */
  wireClearance?: number
  /** Preferred spacing / grid step (px) used when routing wires. */
  wireSpacing?: number
  /** Default rendered wire stroke width in px; when absent legacy signal-type widths apply. */
  wireStrokeWidth?: number
  /** Optional ELK automatic-layout preferences persisted with the drawing. */
  elkLayout?: DocumentElkLayoutSettings
}

/** User-selectable ELK layout preferences. Values are validated by the IR schema. */
export interface DocumentElkLayoutSettings {
  preset?: 'balanced' | 'compact' | 'clear' | 'power-vertical' | 'custom'
  direction?: 'auto' | 'horizontal' | 'vertical'
  nodeSpacing?: number
  layerSpacing?: number
  edgeNodeSpacing?: number
  edgeEdgeSpacing?: number
  aspectRatio?: number
  thoroughness?: number
  /** Number of search/refinement rounds, 1–3. */
  searchPasses?: number
  /** Try multiple ELK option combinations and keep the best scored result. */
  autoPick?: boolean
  /** Run track assignment after ELK finishes. */
  tidyWires?: boolean
}

export type SheetPaperSize = 'A4' | 'A3' | 'A2' | 'A1' | 'A0'

export type SheetKind = 'overview' | 'subdiagram' | 'detail'

export interface Sheet {
  id: string
  name: string
  /** 图号 / folio number shown in the title block and sheet tab. */
  folioNumber?: string
  description?: string
  /** Paper size of this sheet's title block (defaults to A3 in the UI). */
  paperSize?: SheetPaperSize
  /** Drawing scale such as "1:1", "1:10" or "2:1". */
  scale?: string
  /** Standard applied to this sheet (defaults to the document standard). */
  standard?: DiagramStandard
  /** Parent sheet ID for hierarchical multi-layer sheets; omitted = top-level root. */
  parentSheetId?: string
  /** Semantic layer role of the sheet. */
  sheetKind?: SheetKind
  /** Optional explicit ordering key among sibling sheets. */
  order?: number
}

export interface ElecanvsDocument {
  schemaVersion: typeof ELECANVS_SCHEMA_VERSION
  id: string
  title: string
  domain: DiagramDomain
  standard: DiagramStandard
  metadata: DocumentMetadata
  /** Optional multi-sheet / multi-folio metadata (e.g. Sheet 1 控制回路, Sheet 2 CT回路). */
  sheets?: Sheet[]
  devices: Device[]
  /** Non-electrical grouping rectangles; rendered behind devices and wires. */
  groups?: GroupBox[]
  /** Off-sheet/continuation connectors for multi-sheet wiring diagrams. */
  references?: CrossSheetReference[]
  /** Main power distribution rails with named conductors and tap points. */
  powerBuses?: PowerBus[]
  nets: Net[]
  wires: Wire[]
  harnesses: Harness[]
}

export type ErcSeverity = 'error' | 'warning' | 'info'

export interface ErcIssue {
  id: string
  code:
    | 'ERR_INVALID_ENDPOINT'
    | 'ERR_DC_SHORT'
    | 'ERR_SHEET_CYCLE'
    | 'ERR_BROKEN_CHILD_SHEET'
    | 'WARN_CT_OPEN_CIRCUIT'
    | 'WARN_CT_UNGROUNDED'
    | 'WARN_DANGLING_PIN'
    | 'WARN_DUPLICATE_WIRE_LABEL'
    | 'WARN_CAN_NO_TERMINATION'
    | 'INFO_CAN_SINGLE_TERMINATION'
    | 'WARN_CAN_EXCESS_TERMINATION'
    | 'WARN_MISSING_GAUGE'
    | 'WARN_REFERENCE_TARGET_SHEET'
    | 'WARN_UNBOUND_SHEET_PORT'
    | 'INFO_UNASSIGNED_NET'
    | (string & {})
  severity: ErcSeverity
  message: string
  suggestion: string
  deviceIds: string[]
  wireIds: string[]
}

export interface TraceHop {
  /** Legacy endpoint aliases; use kind to distinguish devices from power buses. */
  deviceId: string
  deviceTag: string
  kind: 'device' | 'powerBus'
  id: string
  tag: string
  portId: string
  wireId?: string
  wireLabel?: string
}

export interface TraceResult {
  startKind: 'device' | 'powerBus' | 'unknown'
  startId: string
  startTag: string
  /** Legacy start alias; use startKind to distinguish devices from power buses. */
  startDeviceId: string
  startPortId?: string
  deviceIds: string[]
  powerBusIds: string[]
  endpointIds: string[]
  wireIds: string[]
  netIds: string[]
  hops: TraceHop[]
  summary: string
}

export type PatchOperation =
  | {
      op: 'update_document'
      changes: {
        title?: string
        domain?: DiagramDomain
        standard?: DiagramStandard
        metadata?: Partial<DocumentMetadata>
      }
    }
  | { op: 'add_device'; device: Device }
  | { op: 'update_device'; id: string; changes: Partial<Omit<Device, 'id'>> }
  | { op: 'remove_device'; id: string }
  | { op: 'add_group'; group: GroupBox }
  | { op: 'update_group'; id: string; changes: Partial<Omit<GroupBox, 'id'>> }
  | { op: 'remove_group'; id: string }
  | { op: 'add_reference'; reference: CrossSheetReference }
  | { op: 'update_reference'; id: string; changes: Partial<Omit<CrossSheetReference, 'id'>> }
  | { op: 'remove_reference'; id: string }
  | { op: 'add_power_bus'; powerBus: PowerBus }
  | { op: 'update_power_bus'; id: string; changes: Partial<Omit<PowerBus, 'id'>> }
  | { op: 'remove_power_bus'; id: string }
  | { op: 'add_wire'; wire: Wire }
  | { op: 'update_wire'; id: string; changes: Partial<Omit<Wire, 'id'>> }
  | { op: 'remove_wire'; id: string }
  | { op: 'upsert_net'; net: Net }
  | { op: 'rename_wire_label'; id: string; label: string }
  | { op: 'add_sheet'; sheet: Sheet }
  | { op: 'update_sheet'; id: string; changes: Partial<Omit<Sheet, 'id'>> }
  | { op: 'remove_sheet'; id: string }
  | { op: 'add_harness'; harness: Harness }
  | { op: 'update_harness'; id: string; changes: Partial<Omit<Harness, 'id'>> }
  | { op: 'remove_harness'; id: string }

export interface DocumentDiff {
  addedDeviceIds: string[]
  modifiedDeviceIds: string[]
  removedDeviceIds: string[]
  addedWireIds: string[]
  modifiedWireIds: string[]
  removedWireIds: string[]
  addedGroupIds: string[]
  modifiedGroupIds: string[]
  removedGroupIds: string[]
  addedReferenceIds: string[]
  modifiedReferenceIds: string[]
  removedReferenceIds: string[]
  addedPowerBusIds: string[]
  modifiedPowerBusIds: string[]
  removedPowerBusIds: string[]
  addedSheetIds: string[]
  modifiedSheetIds: string[]
  removedSheetIds: string[]
  addedHarnessIds: string[]
  modifiedHarnessIds: string[]
  removedHarnessIds: string[]
  summary: string
}

export interface DocumentSummary {
  id: string
  title: string
  domain: DiagramDomain
  standard: DiagramStandard
  deviceCount: number
  wireCount: number
  netCount: number
  harnessCount: number
  groupCount: number
  referenceCount: number
  powerBusCount: number
  powerBuses: Array<{
    id: string
    tag: string
    name: string
    signalType: SignalType
    voltage?: string
    portCount: number
    connectedPortCount: number
  }>
  devices: Array<{
    id: string
    tag: string
    name: string
    symbolId: string
    location?: string
    portCount: number
    connectedPortCount: number
  }>
  nets: Array<{ id: string; name: string; signalType: SignalType; voltage?: string }>
  wireSample: Array<{
    id: string
    label: string
    from: string
    to: string
    signalType: SignalType
    gauge?: string
  }>
}
