import { createId } from './id.js'
import { ELECANVS_SCHEMA_VERSION } from './schema.js'
import type {
  Device,
  DevicePort,
  DiagramDomain,
  DiagramStandard,
  ElecanvsDocument,
  ElectricalType,
  Net,
  PortSide,
  Sheet,
  SignalType,
  Wire,
} from './types.js'

export type DomainTemplateKey =
  | '10kv-feeder'
  | 'vfd-cabinet'
  | 'robot-cell'
  | 'protection-device'
  | 'inverter-drive'
  | 'servo-drive'
  | 'connector-harness'

export interface DomainTemplate {
  key: DomainTemplateKey
  titleZh: string
  titleEn: string
  descZh: string
  descEn: string
  tagsZh: string[]
  tagsEn: string[]
  stats: { sheets: number; devices: number; wires: number }
  build: (title?: string) => ElecanvsDocument
}

type PortExtras = Partial<Omit<DevicePort, 'id' | 'label' | 'side' | 'offset' | 'electricalType'>>

function port(
  id: string,
  label: string,
  side: PortSide,
  offset: number,
  electricalType: ElectricalType,
  extras: PortExtras = {},
): DevicePort {
  return { id, label, side, offset, electricalType, ...extras }
}

// Ports below are copied from the built-in symbol definitions in
// packages/symbols/src/index.ts. IR intentionally has no dependency on that package.
const PORTS = {
  dcBusPos: [
    port('P1', '1', 'bottom', 0.25, 'power_pos', { voltage: 'DC220V' }),
    port('P2', '2', 'bottom', 0.55, 'power_pos', { voltage: 'DC220V' }),
    port('P3', '3', 'bottom', 0.85, 'power_pos', { voltage: 'DC220V' }),
  ],
  dcBusNeg: [
    port('N1', '1', 'top', 0.25, 'power_neg', { voltage: 'DC220V' }),
    port('N2', '2', 'top', 0.55, 'power_neg', { voltage: 'DC220V' }),
    port('N3', '3', 'top', 0.85, 'power_neg', { voltage: 'DC220V' }),
  ],
  coil: [
    port('A1', 'A1', 'top', 0.5, 'coil', { voltage: 'DC220V' }),
    port('A2', 'A2', 'bottom', 0.5, 'coil', { voltage: 'DC220V' }),
  ],
  indicatorLamp: [
    port('X1', 'X1', 'top', 0.5, 'generic'),
    port('X2', 'X2', 'bottom', 0.5, 'generic'),
  ],
  ctSecondary: [
    port('S1', 'S1', 'right', 0.3, 'ct_s1', { voltage: '5A' }),
    port('S2', 'S2', 'right', 0.7, 'ct_s2', { voltage: '5A' }),
  ],
  terminalBlock: [
    port('1L', '1L', 'left', 0.3, 'terminal'),
    port('2L', '2L', 'left', 0.7, 'terminal'),
    port('1R', '1R', 'right', 0.3, 'terminal'),
    port('2R', '2R', 'right', 0.7, 'terminal'),
    port('3L', '备用', 'bottom', 0.5, 'terminal', { optional: true }),
  ],
  ground: [port('G', 'PE', 'top', 0.5, 'ground')],
  estop: [port('1', '11', 'left', 0.5, 'contact_nc'), port('2', '12', 'right', 0.5, 'contact_nc')],
  controllerIpc: [
    port('PWR+', '12V', 'left', 0.3, 'power_pos'),
    port('PWR-', 'GND', 'left', 0.7, 'power_neg'),
    port('CAN_H', 'CAN_H', 'right', 0.32, 'can_h'),
    port('CAN_L', 'CAN_L', 'right', 0.62, 'can_l'),
    port('SHD', 'SHD', 'right', 0.85, 'shield', { optional: true }),
  ],
  servoDriver: [
    port('DC+', 'DC+', 'left', 0.2, 'power_pos'),
    port('DC-', 'DC-', 'left', 0.42, 'power_neg'),
    port('CAN_H', 'CAN_H', 'left', 0.68, 'can_h'),
    port('CAN_L', 'CAN_L', 'left', 0.86, 'can_l'),
    port('U', 'U', 'right', 0.25, 'ac_phase'),
    port('V', 'V', 'right', 0.5, 'ac_phase'),
    port('W', 'W', 'right', 0.75, 'ac_phase'),
  ],
  bldcMotor: [
    port('U', 'U', 'left', 0.25, 'ac_phase'),
    port('V', 'V', 'left', 0.5, 'ac_phase'),
    port('W', 'W', 'left', 0.75, 'ac_phase'),
  ],
  canTerminator: [port('H', 'H', 'left', 0.35, 'can_h'), port('L', 'L', 'left', 0.65, 'can_l')],
  breakerQf: [
    port('1', '1', 'top', 0.5, 'ac_phase', { voltage: '10kV' }),
    port('2', '2', 'bottom', 0.5, 'ac_phase', { voltage: '10kV' }),
    port('AUX1', '13', 'right', 0.35, 'contact_no', { optional: true }),
    port('AUX2', '14', 'right', 0.65, 'contact_no', { optional: true }),
  ],
  protectionRelay: [
    port('PWR+', '+KM', 'top', 0.35, 'power_pos', { voltage: 'DC220V' }),
    port('PWR-', '-KM', 'top', 0.65, 'power_neg', { voltage: 'DC220V' }),
    port('IA', 'IA', 'left', 0.3, 'ct_s1', { optional: true }),
    port('IN', 'IN', 'left', 0.55, 'ct_s2', { optional: true }),
    port('UA', 'UA', 'left', 0.8, 'vt_sec', { optional: true }),
    port('TRIP1', 'TJ1', 'right', 0.3, 'contact_no'),
    port('TRIP2', 'TJ2', 'right', 0.55, 'contact_no'),
    port('RS485', '485', 'right', 0.8, 'rs485', { optional: true }),
  ],
  fuse: [port('1', '1', 'top', 0.5, 'generic'), port('2', '2', 'bottom', 0.5, 'generic')],
  encoder: [
    port('VCC', '5V', 'left', 0.25, 'power_pos', { voltage: '5V' }),
    port('GND', 'GND', 'left', 0.5, 'power_neg', { voltage: '0V' }),
    port('DATA', 'SIG', 'left', 0.75, 'signal_io'),
  ],
  canHub: [
    port('IN_H', 'IH', 'left', 0.35, 'can_h'),
    port('IN_L', 'IL', 'left', 0.65, 'can_l'),
    port('O1_H', '1H', 'right', 0.2, 'can_h'),
    port('O1_L', '1L', 'right', 0.4, 'can_l'),
    port('O2_H', '2H', 'right', 0.65, 'can_h', { optional: true }),
    port('O2_L', '2L', 'right', 0.85, 'can_l', { optional: true }),
  ],
  dcdcConverter: [
    port('VIN+', 'VIN+', 'left', 0.3, 'power_pos'),
    port('VIN-', 'VIN-', 'left', 0.7, 'power_neg'),
    port('VOUT+', '+12V', 'right', 0.3, 'power_pos'),
    port('VOUT-', 'GND', 'right', 0.7, 'power_neg'),
  ],
  functionalModule: [
    port('1', '1', 'left', 0.14, 'power_pos'),
    port('2', '2', 'left', 0.25, 'power_neg'),
    port('3', '3', 'left', 0.36, 'signal_io'),
    port('4', '4', 'left', 0.47, 'signal_io'),
    port('5', '5', 'left', 0.58, 'terminal'),
    port('6', '6', 'left', 0.69, 'generic'),
    port('7', '7', 'left', 0.8, 'rs485'),
    port('8', '8', 'left', 0.91, 'ground'),
    port('9', '9', 'right', 0.14, 'contact_no'),
    port('10', '10', 'right', 0.25, 'contact_nc'),
    port('11', '11', 'right', 0.36, 'signal_io'),
    port('12', '12', 'right', 0.47, 'signal_io'),
    port('13', '13', 'right', 0.58, 'terminal'),
    port('14', '14', 'right', 0.69, 'can_h'),
    port('15', '15', 'right', 0.8, 'can_l'),
    port('16', '16', 'right', 0.91, 'shield', { optional: true }),
  ],
  terminalStrip: [
    port('1L', '1', 'left', 52 / 180, 'terminal', {
      pinNumber: '1',
      terminalKind: 'feed_through',
      terminalSide: 'internal',
    }),
    port('1R', '1', 'right', 52 / 180, 'terminal', {
      pinNumber: '1',
      terminalKind: 'feed_through',
      terminalSide: 'external',
    }),
    port('2L', '2', 'left', 93 / 180, 'terminal', {
      pinNumber: '2',
      terminalKind: 'feed_through',
      terminalSide: 'internal',
    }),
    port('2R', '2', 'right', 93 / 180, 'terminal', {
      pinNumber: '2',
      terminalKind: 'feed_through',
      terminalSide: 'external',
    }),
    port('3L', '3', 'left', 134 / 180, 'terminal', {
      pinNumber: '3',
      terminalKind: 'feed_through',
      terminalSide: 'internal',
    }),
    port('3R', '3', 'right', 134 / 180, 'terminal', {
      pinNumber: '3',
      terminalKind: 'feed_through',
      terminalSide: 'external',
    }),
    port('4L', '4', 'left', 165 / 180, 'terminal', {
      pinNumber: '4',
      terminalKind: 'feed_through',
      terminalSide: 'internal',
    }),
    port('4R', '4', 'right', 165 / 180, 'terminal', {
      pinNumber: '4',
      terminalKind: 'feed_through',
      terminalSide: 'external',
    }),
  ],
  contactNo: [
    port('13', '13', 'top', 0.5, 'contact_no'),
    port('14', '14', 'bottom', 0.5, 'contact_no'),
  ],
  limitSwitch: [
    port('11', '11', 'left', 50 / 80, 'contact_nc'),
    port('12', '12', 'right', 50 / 80, 'contact_nc'),
  ],
  motor: [
    port('U', 'U', 'left', 0.25, 'ac_phase', { voltage: 'AC380V' }),
    port('V', 'V', 'left', 0.5, 'ac_phase', { voltage: 'AC380V' }),
    port('W', 'W', 'left', 0.75, 'ac_phase', { voltage: 'AC380V' }),
    port('PE', 'PE', 'right', 0.7, 'ground'),
  ],
  powerSupply: [
    port('L', 'L', 'left', 0.3, 'ac_phase', { voltage: 'AC220V' }),
    port('N', 'N', 'left', 0.7, 'ac_neutral', { voltage: 'AC220V' }),
    port('V+', '+24V', 'right', 0.3, 'power_pos', { voltage: 'DC24V' }),
    port('V-', '0V', 'right', 0.7, 'power_neg', { voltage: 'DC24V' }),
    port('PE', 'PE', 'bottom', 0.5, 'ground'),
  ],
  relayModule: [
    port('A1', 'A1', 'top', 36 / 144, 'coil', { voltage: 'DC24V' }),
    port('A2', 'A2', 'bottom', 36 / 144, 'coil', { voltage: 'DC24V' }),
    port('11', '11', 'left', 26 / 100, 'contact_no'),
    port('12', '12', 'right', 35 / 100, 'contact_nc'),
    port('14', '14', 'right', 26 / 100, 'contact_no'),
    port('21', '21', 'left', 62 / 100, 'contact_nc'),
    port('22', '22', 'right', 62 / 100, 'contact_nc'),
    port('24', '24', 'right', 71 / 100, 'contact_no'),
  ],
  inverter: [
    port('L1', 'L1', 'left', 0.2, 'ac_phase', { voltage: 'AC380V' }),
    port('L2', 'L2', 'left', 0.5, 'ac_phase', { voltage: 'AC380V' }),
    port('L3', 'L3', 'left', 0.8, 'ac_phase', { voltage: 'AC380V' }),
    port('U', 'U', 'right', 0.25, 'ac_phase'),
    port('V', 'V', 'right', 0.5, 'ac_phase'),
    port('W', 'W', 'right', 0.75, 'ac_phase'),
    port('DI', 'DI', 'bottom', 0.35, 'signal_io', { optional: true }),
    port('COM', 'COM', 'bottom', 0.65, 'generic', { optional: true }),
  ],
} as const

interface DeviceInput {
  id: string
  tag: string
  symbolId: string
  name: string
  category: string
  width: number
  height: number
  x: number
  y: number
  sheetId: string
  spec?: string
  ports: readonly DevicePort[]
  optionalPorts?: readonly string[]
  crossRefGroup?: string
}

interface WireInput {
  from: [string, string]
  to: [string, string]
  label: string
  net: string
  signalType: SignalType
  voltage?: string
  gauge?: string
  color?: string
  shielded?: boolean
  twistedPair?: boolean
}

class TemplateDocumentBuilder {
  readonly devices: Device[] = []
  readonly nets: Net[] = []
  readonly wires: Wire[] = []
  private readonly netKeys = new Set<string>()

  constructor(
    readonly key: DomainTemplateKey,
    title: string,
    readonly domain: DiagramDomain,
    readonly standard: DiagramStandard,
    readonly sheets: Sheet[],
    descriptionZh: string,
    descriptionEn: string,
  ) {
    this.document = {
      schemaVersion: ELECANVS_SCHEMA_VERSION,
      id: createId('domain-' + key),
      title,
      domain,
      standard,
      metadata: {
        author: 'elecanvs',
        project: 'Domain Template',
        revision: 'v0.1',
        updatedAt: new Date().toISOString(),
        description: `${descriptionZh} / ${descriptionEn}`,
      },
      sheets: sheets.map((sheet) => ({ ...sheet })),
      devices: this.devices,
      nets: this.nets,
      wires: this.wires,
      harnesses: [],
    }
  }

  private readonly document: ElecanvsDocument

  device(input: DeviceInput): void {
    this.devices.push({
      id: input.id,
      tag: input.tag,
      symbolId: input.symbolId,
      name: input.name,
      category: input.category,
      width: input.width,
      height: input.height,
      x: input.x,
      y: input.y,
      sheetId: input.sheetId,
      ...(input.spec ? { spec: input.spec } : {}),
      ...(input.crossRefGroup ? { crossRefGroup: input.crossRefGroup } : {}),
      ports: input.ports.map((p) => ({
        ...p,
        ...(input.optionalPorts?.includes(p.id) ? { optional: true } : {}),
      })),
    })
  }

  wire(input: WireInput): void {
    const netId = `net_${input.net}`
    if (!this.netKeys.has(input.net)) {
      this.netKeys.add(input.net)
      this.nets.push({
        id: netId,
        name: input.label,
        signalType: input.signalType,
        ...(input.voltage ? { voltage: input.voltage } : {}),
      })
    }
    this.wires.push({
      id: `wire_${this.wires.length + 1}`,
      label: input.label,
      netId,
      source: { deviceId: input.from[0], portId: input.from[1] },
      target: { deviceId: input.to[0], portId: input.to[1] },
      signalType: input.signalType,
      ...(input.voltage ? { voltage: input.voltage } : {}),
      gauge: input.gauge ?? '1.5mm²',
      ...(input.color ? { color: input.color } : {}),
      ...(input.shielded !== undefined ? { shielded: input.shielded } : {}),
      ...(input.twistedPair !== undefined ? { twistedPair: input.twistedPair } : {}),
    })
  }

  finish(): ElecanvsDocument {
    return this.document
  }
}

function sheet(id: string, name: string, folioNumber: string, description: string): Sheet {
  return { id, name, folioNumber, description, paperSize: 'A3', standard: 'GB/T 4728' }
}

function build10kvFeeder(title?: string): ElecanvsDocument {
  const b = new TemplateDocumentBuilder(
    '10kv-feeder',
    title ?? '10kV 馈线保护二次回路',
    'power-secondary',
    'GB/T 4728',
    [
      sheet('s1', 'S1 交流电流与保护电源', '01', 'CT 二次、保护装置电源与指示灯'),
      sheet('s2', 'S2 直流跳闸控制', '02', '保护出口、断路器辅助触点与跳闸线圈'),
    ],
    '精简 10kV 馈线保护二次典型回路，含 CT 一点接地与直流跳闸。',
    'Compact typical 10kV feeder protection secondary circuit with grounded CT and DC trip.',
  )
  const s1 = 's1'
  const s2 = 's2'
  const power = (from: [string, string], to: [string, string], label: string, net: string) =>
    b.wire({ from, to, label, net, signalType: 'dc_control', voltage: 'DC220V', color: 'RD' })

  b.device({
    id: 'pkm1',
    tag: '+KM',
    symbolId: 'dc_bus_pos',
    name: '直流正母线',
    category: '电源与母线',
    width: 120,
    height: 44,
    x: 80,
    y: 60,
    sheetId: s1,
    ports: PORTS.dcBusPos,
    optionalPorts: ['P3'],
  })
  b.device({
    id: 'nkm1',
    tag: '-KM',
    symbolId: 'dc_bus_neg',
    name: '直流负母线',
    category: '电源与母线',
    width: 120,
    height: 44,
    x: 80,
    y: 520,
    sheetId: s1,
    ports: PORTS.dcBusNeg,
    optionalPorts: ['N3'],
  })
  b.device({
    id: 'fu1',
    tag: 'FU1',
    symbolId: 'fuse_fu',
    name: '保护电源熔断器',
    category: '电源与母线',
    width: 84,
    height: 60,
    x: 360,
    y: 140,
    sheetId: s1,
    spec: 'RT18-32 4A',
    ports: PORTS.fuse,
  })
  b.device({
    id: 'pr1',
    tag: 'PR1',
    symbolId: 'protection_relay',
    name: '微机保护装置',
    category: '测量保护',
    width: 146,
    height: 120,
    x: 820,
    y: 100,
    sheetId: s1,
    spec: 'PCS-9611 线路保护',
    ports: PORTS.protectionRelay,
    optionalPorts: ['TRIP1', 'TRIP2'],
  })
  b.device({
    id: 'x1',
    tag: 'X1',
    symbolId: 'terminal_block',
    name: '保护电源端子',
    category: '端子与接地',
    width: 88,
    height: 92,
    x: 560,
    y: 120,
    sheetId: s1,
    ports: PORTS.terminalBlock,
    optionalPorts: ['2L', '2R'],
  })
  b.device({
    id: 'x2',
    tag: 'X2',
    symbolId: 'terminal_block',
    name: '保护电源负端子',
    category: '端子与接地',
    width: 88,
    height: 92,
    x: 560,
    y: 340,
    sheetId: s1,
    ports: PORTS.terminalBlock,
    optionalPorts: ['2L', '2R'],
  })
  b.device({
    id: 'x3',
    tag: 'X3',
    symbolId: 'terminal_block',
    name: 'CT 试验端子',
    category: '端子与接地',
    width: 88,
    height: 92,
    x: 600,
    y: 440,
    sheetId: s1,
    ports: PORTS.terminalBlock,
    optionalPorts: ['2L', '2R'],
  })
  b.device({
    id: 'ct1',
    tag: 'TA1',
    symbolId: 'ct_secondary',
    name: 'A 相电流互感器',
    category: '测量保护',
    width: 112,
    height: 76,
    x: 360,
    y: 420,
    sheetId: s1,
    spec: '400/5A 10P10',
    ports: PORTS.ctSecondary,
  })
  b.device({
    id: 'hl1',
    tag: 'HL1',
    symbolId: 'indicator_lamp',
    name: '保护电源指示灯',
    category: '信号指示',
    width: 40,
    height: 48,
    x: 1062,
    y: 90,
    sheetId: s1,
    spec: 'LED DC220V',
    ports: PORTS.indicatorLamp,
  })
  b.device({
    id: 'pe1',
    tag: 'PE1',
    symbolId: 'ground_symbol',
    name: 'CT 一点接地',
    category: '端子与接地',
    width: 64,
    height: 54,
    x: 1100,
    y: 500,
    sheetId: s1,
    ports: PORTS.ground,
  })

  power(['pkm1', 'P1'], ['fu1', '1'], '101', 'pkm')
  power(['fu1', '2'], ['x1', '1L'], '103', 'fu_out')
  power(['x1', '1R'], ['pr1', 'PWR+'], '103', 'fu_out')
  power(['pr1', 'PWR-'], ['x2', '1L'], '104', 'pr_neg')
  power(['x2', '1R'], ['nkm1', 'N1'], '102', 'nkm')
  power(['pkm1', 'P2'], ['hl1', 'X1'], '101', 'pkm')
  power(['hl1', 'X2'], ['nkm1', 'N2'], '102', 'nkm')
  b.wire({
    from: ['ct1', 'S1'],
    to: ['x3', '1L'],
    label: 'A411',
    net: 'ct_s1',
    signalType: 'ct_current',
    voltage: '5A',
    gauge: '2.5mm²',
    color: 'GN',
  })
  b.wire({
    from: ['x3', '1R'],
    to: ['pr1', 'IA'],
    label: 'A411-M',
    net: 'ct_s1',
    signalType: 'ct_current',
    voltage: '5A',
    gauge: '2.5mm²',
    color: 'GN',
  })
  b.wire({
    from: ['ct1', 'S2'],
    to: ['pr1', 'IN'],
    label: 'N411',
    net: 'ct_s2',
    signalType: 'ct_current',
    voltage: '5A',
    gauge: '2.5mm²',
    color: 'BK',
  })
  b.wire({
    from: ['ct1', 'S2'],
    to: ['pe1', 'G'],
    label: 'N411-PE',
    net: 'ct_s2',
    signalType: 'ct_current',
    voltage: '5A',
    gauge: '2.5mm²',
    color: 'GNYE',
  })

  b.device({
    id: 'pkm2',
    tag: '+KM',
    symbolId: 'dc_bus_pos',
    name: '直流正母线',
    category: '电源与母线',
    width: 120,
    height: 44,
    x: 80,
    y: 60,
    sheetId: s2,
    ports: PORTS.dcBusPos,
    optionalPorts: ['P2', 'P3'],
  })
  b.device({
    id: 'nkm2',
    tag: '-KM',
    symbolId: 'dc_bus_neg',
    name: '直流负母线',
    category: '电源与母线',
    width: 120,
    height: 44,
    x: 80,
    y: 520,
    sheetId: s2,
    ports: PORTS.dcBusNeg,
    optionalPorts: ['N3'],
  })
  b.device({
    id: 'x4',
    tag: 'X4',
    symbolId: 'terminal_block',
    name: '跳闸回路端子',
    category: '端子与接地',
    width: 88,
    height: 92,
    x: 360,
    y: 80,
    sheetId: s2,
    ports: PORTS.terminalBlock,
    optionalPorts: ['2L', '2R'],
  })
  b.device({
    id: 'qf1',
    tag: 'QF1',
    symbolId: 'breaker_qf',
    name: '断路器辅助触点',
    category: '开关设备',
    width: 92,
    height: 80,
    x: 560,
    y: 60,
    sheetId: s2,
    spec: 'VS1-12 辅助接点',
    ports: PORTS.breakerQf,
    optionalPorts: ['1', '2'],
  })
  b.device({
    id: 'k1',
    tag: 'K1',
    symbolId: 'contact_no',
    name: '保护出口常开触点',
    category: '控制触点',
    width: 92,
    height: 64,
    x: 780,
    y: 80,
    sheetId: s2,
    spec: 'NO 220VDC 5A',
    crossRefGroup: 'PR1',
    ports: PORTS.contactNo,
  })
  b.device({
    id: 'yt1',
    tag: 'YT1',
    symbolId: 'coil',
    name: '断路器跳闸线圈',
    category: '执行机构',
    width: 96,
    height: 68,
    x: 1000,
    y: 100,
    sheetId: s2,
    spec: 'DC220V 1.5A',
    crossRefGroup: 'QF1',
    ports: PORTS.coil,
  })
  b.device({
    id: 'hr1',
    tag: 'HR1',
    symbolId: 'indicator_lamp',
    name: '跳闸回路监视灯',
    category: '信号指示',
    width: 40,
    height: 48,
    x: 802,
    y: 350,
    sheetId: s2,
    spec: 'LED DC220V',
    ports: PORTS.indicatorLamp,
  })

  power(['pkm2', 'P1'], ['x4', '1L'], '101', 'pkm')
  power(['x4', '1R'], ['qf1', 'AUX1'], '105', 'qf_aux_in')
  power(['qf1', 'AUX2'], ['k1', '13'], '106', 'trip_branch')
  power(['qf1', 'AUX2'], ['hr1', 'X1'], '106', 'trip_branch')
  power(['k1', '14'], ['yt1', 'A1'], '107', 'trip_out')
  power(['yt1', 'A2'], ['nkm2', 'N1'], '102', 'nkm')
  power(['hr1', 'X2'], ['nkm2', 'N2'], '102', 'nkm')
  return b.finish()
}

function buildVfdCabinet(title?: string): ElecanvsDocument {
  const b = new TemplateDocumentBuilder(
    'vfd-cabinet',
    title ?? '变频/伺服柜主回路与控制回路',
    'hybrid',
    'GB/T 4728',
    [
      {
        ...sheet('main', 'S1 主回路', '01', '三相进线、断路器、变频器与电动机'),
        standard: 'GB/T 4728',
      },
      {
        ...sheet('control', 'S2 控制回路', '02', '24V 控制电源、PLC 与变频器使能'),
        standard: 'GB/T 4728',
      },
    ],
    '三相变频主回路与 24V 控制回路的典型柜内接线。',
    'Typical cabinet wiring for a three-phase VFD main circuit and 24V control circuit.',
  )
  const main = 'main'
  const control = 'control'
  const phase = (from: [string, string], to: [string, string], label: string, net: string) =>
    b.wire({ from, to, label, net, signalType: 'ac_power', voltage: 'AC380V', gauge: '4mm²' })
  const dc24 = (
    from: [string, string],
    to: [string, string],
    label: string,
    net: string,
    color = 'RD',
  ) => b.wire({ from, to, label, net, signalType: 'power_24v', voltage: 'DC24V', color })

  b.device({
    id: 'x11',
    tag: 'X11',
    symbolId: 'terminal_block',
    name: 'L1 进线端子',
    category: '端子与接地',
    width: 88,
    height: 92,
    x: 120,
    y: 80,
    sheetId: main,
    ports: PORTS.terminalBlock,
    optionalPorts: ['1L', '2L', '2R'],
  })
  b.device({
    id: 'x21',
    tag: 'X21',
    symbolId: 'terminal_block',
    name: 'L2 进线端子',
    category: '端子与接地',
    width: 88,
    height: 92,
    x: 120,
    y: 280,
    sheetId: main,
    ports: PORTS.terminalBlock,
    optionalPorts: ['1L', '2L', '2R'],
  })
  b.device({
    id: 'x31',
    tag: 'X31',
    symbolId: 'terminal_block',
    name: 'L3 进线端子',
    category: '端子与接地',
    width: 88,
    height: 92,
    x: 120,
    y: 480,
    sheetId: main,
    ports: PORTS.terminalBlock,
    optionalPorts: ['1L', '2L', '2R'],
  })
  b.device({
    id: 'qf1',
    tag: 'QF1',
    symbolId: 'breaker_qf',
    name: 'L1 相断路器',
    category: '开关设备',
    width: 92,
    height: 80,
    x: 360,
    y: 80,
    sheetId: main,
    spec: '3P 32A（L1）',
    ports: PORTS.breakerQf,
  })
  b.device({
    id: 'qf2',
    tag: 'QF2',
    symbolId: 'breaker_qf',
    name: 'L2 相断路器',
    category: '开关设备',
    width: 92,
    height: 80,
    x: 360,
    y: 280,
    sheetId: main,
    spec: '3P 32A（L2）',
    ports: PORTS.breakerQf,
  })
  b.device({
    id: 'qf3',
    tag: 'QF3',
    symbolId: 'breaker_qf',
    name: 'L3 相断路器',
    category: '开关设备',
    width: 92,
    height: 80,
    x: 360,
    y: 480,
    sheetId: main,
    spec: '3P 32A（L3）',
    ports: PORTS.breakerQf,
  })
  b.device({
    id: 'uf1',
    tag: 'UF1',
    symbolId: 'inverter',
    name: '变频器主回路',
    category: '动力设备',
    width: 156,
    height: 116,
    x: 680,
    y: 260,
    sheetId: main,
    spec: 'AC380V 7.5kW',
    ports: PORTS.inverter,
  })
  b.device({
    id: 'm1',
    tag: 'M1',
    symbolId: 'motor',
    name: '三相异步电动机',
    category: '动力设备',
    width: 112,
    height: 92,
    x: 1080,
    y: 280,
    sheetId: main,
    spec: 'AC380V 7.5kW',
    ports: PORTS.motor,
  })
  b.device({
    id: 'pe1',
    tag: 'PE1',
    symbolId: 'ground_symbol',
    name: '电动机保护接地',
    category: '端子与接地',
    width: 64,
    height: 54,
    x: 1100,
    y: 480,
    sheetId: main,
    ports: PORTS.ground,
  })
  b.device({
    id: 'xpe1',
    tag: 'XPE1',
    symbolId: 'terminal_block',
    name: '柜内 PE 端子',
    category: '端子与接地',
    width: 88,
    height: 92,
    x: 880,
    y: 480,
    sheetId: main,
    ports: PORTS.terminalBlock,
    optionalPorts: ['1R', '2L', '2R'],
  })

  phase(['x11', '1R'], ['qf1', '1'], 'L11', 'l1_in')
  phase(['qf1', '2'], ['uf1', 'L1'], 'L12', 'l1_out')
  phase(['x21', '1R'], ['qf2', '1'], 'L21', 'l2_in')
  phase(['qf2', '2'], ['uf1', 'L2'], 'L22', 'l2_out')
  phase(['x31', '1R'], ['qf3', '1'], 'L31', 'l3_in')
  phase(['qf3', '2'], ['uf1', 'L3'], 'L32', 'l3_out')
  phase(['uf1', 'U'], ['m1', 'U'], 'U', 'motor_u')
  phase(['uf1', 'V'], ['m1', 'V'], 'V', 'motor_v')
  phase(['uf1', 'W'], ['m1', 'W'], 'W', 'motor_w')
  b.wire({
    from: ['m1', 'PE'],
    to: ['xpe1', '1L'],
    label: 'PE-M',
    net: 'pe_main',
    signalType: 'ground',
    gauge: '4mm²',
    color: 'GNYE',
  })
  b.wire({
    from: ['xpe1', '1L'],
    to: ['pe1', 'G'],
    label: 'PE-B',
    net: 'pe_main',
    signalType: 'ground',
    gauge: '4mm²',
    color: 'GNYE',
  })

  b.device({
    id: 'ps1',
    tag: 'PS1',
    symbolId: 'power_supply',
    name: '24V 开关电源',
    category: '电源与配电',
    width: 132,
    height: 92,
    x: 80,
    y: 360,
    sheetId: control,
    spec: 'AC220V/DC24V 10A',
    ports: PORTS.powerSupply,
  })
  b.device({
    id: 'xac1',
    tag: 'XAC1',
    symbolId: 'terminal_block',
    name: '控制电源 AC 端子',
    category: '端子与接地',
    width: 88,
    height: 92,
    x: 340,
    y: 340,
    sheetId: control,
    ports: PORTS.terminalBlock,
    optionalPorts: ['1L', '2L'],
  })
  b.device({
    id: 'x24',
    tag: 'X24',
    symbolId: 'terminal_block',
    name: '+24V 端子',
    category: '端子与接地',
    width: 88,
    height: 92,
    x: 600,
    y: 100,
    sheetId: control,
    ports: PORTS.terminalBlock,
    optionalPorts: ['2L', '2R'],
  })
  b.device({
    id: 'x0',
    tag: 'X0',
    symbolId: 'terminal_block',
    name: '0V 端子',
    category: '端子与接地',
    width: 88,
    height: 92,
    x: 600,
    y: 520,
    sheetId: control,
    ports: PORTS.terminalBlock,
    optionalPorts: ['2L', '2R'],
  })
  b.device({
    id: 'xen',
    tag: 'XEN',
    symbolId: 'terminal_block',
    name: '变频器使能端子',
    category: '端子与接地',
    width: 88,
    height: 92,
    x: 840,
    y: 100,
    sheetId: control,
    ports: PORTS.terminalBlock,
    optionalPorts: ['2L', '2R'],
  })
  b.device({
    id: 'plc1',
    tag: 'PLC1',
    symbolId: 'functional_module',
    name: 'PLC 调速控制模块',
    category: '控制与保护',
    width: 220,
    height: 160,
    x: 1000,
    y: 100,
    sheetId: control,
    spec: '24V DC DO',
    ports: PORTS.functionalModule,
    optionalPorts: ['4', '5', '6', '7', '8', '9', '10', '11', '12', '13', '14', '15', '16'],
  })
  b.device({
    id: 'uf2',
    tag: 'UF1',
    symbolId: 'inverter',
    name: '变频器控制端子',
    category: '动力设备',
    width: 156,
    height: 116,
    x: 840,
    y: 360,
    sheetId: control,
    spec: 'DI 使能 / COM 0V',
    ports: PORTS.inverter,
    optionalPorts: ['L1', 'L2', 'L3', 'U', 'V', 'W'],
  })
  b.device({
    id: 'pe2',
    tag: 'PE2',
    symbolId: 'ground_symbol',
    name: '电源保护接地',
    category: '端子与接地',
    width: 64,
    height: 54,
    x: 1000,
    y: 520,
    sheetId: control,
    ports: PORTS.ground,
  })
  b.device({
    id: 'hl1',
    tag: 'HL1',
    symbolId: 'indicator_lamp',
    name: '24V 电源指示灯',
    category: '信号指示',
    width: 40,
    height: 48,
    x: 622,
    y: 310,
    sheetId: control,
    spec: 'LED DC24V',
    ports: PORTS.indicatorLamp,
  })

  b.wire({
    from: ['xac1', '1R'],
    to: ['ps1', 'L'],
    label: 'AC-L',
    net: 'ac_l',
    signalType: 'ac_power',
    voltage: 'AC220V',
    color: 'BK',
  })
  b.wire({
    from: ['xac1', '2R'],
    to: ['ps1', 'N'],
    label: 'AC-N',
    net: 'ac_n',
    signalType: 'ac_power',
    voltage: 'AC220V',
    color: 'BU',
  })
  b.wire({
    from: ['ps1', 'PE'],
    to: ['pe2', 'G'],
    label: 'PE-C',
    net: 'pe_control',
    signalType: 'ground',
    color: 'GNYE',
  })
  dc24(['ps1', 'V+'], ['x24', '1L'], '+24V', 'p24')
  dc24(['x24', '1R'], ['plc1', '1'], '+24V', 'p24')
  dc24(['x24', '1R'], ['hl1', 'X1'], '+24V', 'p24')
  dc24(['ps1', 'V-'], ['x0', '1L'], '0V', 'n24', 'BU')
  dc24(['x0', '1R'], ['plc1', '2'], '0V', 'n24', 'BU')
  dc24(['x0', '1R'], ['hl1', 'X2'], '0V', 'n24', 'BU')
  dc24(['x0', '1R'], ['uf2', 'COM'], '0V', 'n24', 'BU')
  b.wire({
    from: ['plc1', '3'],
    to: ['xen', '1L'],
    label: 'DO1',
    net: 'enable',
    signalType: 'io_signal',
    voltage: 'DC24V',
    color: 'OG',
  })
  b.wire({
    from: ['xen', '1R'],
    to: ['uf2', 'DI'],
    label: 'EN',
    net: 'enable',
    signalType: 'io_signal',
    voltage: 'DC24V',
    color: 'OG',
  })
  return b.finish()
}

function buildRobotCell(title?: string): ElecanvsDocument {
  const b = new TemplateDocumentBuilder(
    'robot-cell',
    title ?? '机器人工作站安全与急停回路',
    'robotics-harness',
    'IEC 60617',
    [
      {
        ...sheet('safety', 'S1 安全与急停', '01', '24V 急停、门联锁与驱动使能'),
        standard: 'IEC 60617',
      },
      {
        ...sheet('network', 'S2 CAN、编码器与动力', '02', 'CAN 双终端、编码器供电与伺服动力'),
        standard: 'IEC 60617',
      },
    ],
    '机器人工作站急停、门联锁、CAN 与伺服连接典型回路。',
    'Typical robot-cell E-stop, door interlock, CAN and servo wiring circuit.',
  )
  const safety = 'safety'
  const network = 'network'
  const safetyWire = (from: [string, string], to: [string, string], label: string, net: string) =>
    b.wire({ from, to, label, net, signalType: 'safety', voltage: 'DC24V', color: 'RD' })
  const dc24 = (
    from: [string, string],
    to: [string, string],
    label: string,
    net: string,
    color = 'RD',
  ) => b.wire({ from, to, label, net, signalType: 'power_24v', voltage: 'DC24V', color })

  b.device({
    id: 'ps1',
    tag: 'PS1',
    symbolId: 'power_supply',
    name: '24V 安全电源',
    category: '电源与配电',
    width: 132,
    height: 92,
    x: 80,
    y: 320,
    sheetId: safety,
    spec: 'AC220V/DC24V 10A',
    ports: PORTS.powerSupply,
    optionalPorts: ['L', 'N'],
  })
  b.device({
    id: 'f1',
    tag: 'F1',
    symbolId: 'fuse_fu',
    name: '安全回路熔断器',
    category: '控制与保护',
    width: 84,
    height: 60,
    x: 340,
    y: 300,
    sheetId: safety,
    spec: 'RT18-32 2A',
    ports: PORTS.fuse,
  })
  b.device({
    id: 'x1',
    tag: 'X1',
    symbolId: 'terminal_block',
    name: '安全回路端子',
    category: '端子与接地',
    width: 88,
    height: 92,
    x: 560,
    y: 280,
    sheetId: safety,
    ports: PORTS.terminalBlock,
    optionalPorts: ['3L'],
  })
  b.device({
    id: 'sb1',
    tag: 'SB1',
    symbolId: 'estop_button',
    name: '急停按钮',
    category: '机器人电源与安全',
    width: 96,
    height: 68,
    x: 780,
    y: 240,
    sheetId: safety,
    spec: 'NC 双通道',
    ports: PORTS.estop,
  })
  b.device({
    id: 'sq1',
    tag: 'SQ1',
    symbolId: 'limit_switch',
    name: '安全门联锁开关',
    category: '操作器件',
    width: 92,
    height: 80,
    x: 1000,
    y: 240,
    sheetId: safety,
    spec: 'NC 门联锁',
    ports: PORTS.limitSwitch,
  })
  b.device({
    id: 'k1',
    tag: 'K1',
    symbolId: 'relay_module',
    name: '安全继电器',
    category: '控制与保护',
    width: 144,
    height: 100,
    x: 780,
    y: 480,
    sheetId: safety,
    spec: 'DC24V 安全输出',
    ports: PORTS.relayModule,
    optionalPorts: ['12', '21', '22', '24'],
  })
  b.device({
    id: 'pe1',
    tag: 'PE1',
    symbolId: 'ground_symbol',
    name: '电源保护接地',
    category: '端子与接地',
    width: 64,
    height: 54,
    x: 1100,
    y: 520,
    sheetId: safety,
    ports: PORTS.ground,
  })

  dc24(['ps1', 'V+'], ['f1', '1'], '+24V', 'p24')
  safetyWire(['f1', '2'], ['x1', '1L'], 'SF24', 'sf24')
  safetyWire(['x1', '1R'], ['sb1', '1'], 'SF1', 'sf24')
  safetyWire(['x1', '1L'], ['k1', '11'], 'SF24', 'sf24')
  safetyWire(['sb1', '2'], ['x1', '2L'], 'SF2', 'estop_out')
  safetyWire(['x1', '2R'], ['sq1', '11'], 'SF3', 'estop_out')
  safetyWire(['sq1', '12'], ['k1', 'A1'], 'SF4', 'door_out')
  dc24(['k1', 'A2'], ['ps1', 'V-'], '0V', 'n24', 'BU')
  safetyWire(['k1', '14'], ['drv1', 'DC+'], 'STO-EN', 'sto_enable')
  dc24(['ps1', 'V-'], ['drv1', 'DC-'], '0V', 'n24', 'BU')
  b.wire({
    from: ['ps1', 'PE'],
    to: ['pe1', 'G'],
    label: 'PE-S',
    net: 'pe_safety',
    signalType: 'ground',
    color: 'GNYE',
  })

  b.device({
    id: 'ipc1',
    tag: 'IPC1',
    symbolId: 'controller_ipc',
    name: '机器人主控',
    category: '机器人控制与驱动',
    width: 146,
    height: 112,
    x: 80,
    y: 80,
    sheetId: network,
    spec: 'CANopen 主站',
    ports: PORTS.controllerIpc,
    optionalPorts: ['PWR+', 'PWR-'],
  })
  b.device({
    id: 'hub1',
    tag: 'HUB1',
    symbolId: 'can_hub',
    name: 'CAN 分线盒',
    category: '机器人接插件与线束',
    width: 120,
    height: 92,
    x: 360,
    y: 80,
    sheetId: network,
    ports: PORTS.canHub,
  })
  b.device({
    id: 'encif1',
    tag: 'ENCIF1',
    symbolId: 'functional_module',
    name: '编码器信号与 CAN 接口',
    category: '柜内通用图元',
    width: 220,
    height: 160,
    x: 720,
    y: 80,
    sheetId: network,
    spec: '24V CANopen 接口',
    ports: PORTS.functionalModule,
    optionalPorts: ['4', '5', '6', '7', '9', '10', '11', '12', '13', '16'],
  })
  b.device({
    id: 'rt1',
    tag: 'RT1',
    symbolId: 'can_terminator',
    name: 'CAN 首端终端电阻',
    category: '机器人控制与驱动',
    width: 92,
    height: 64,
    x: 1040,
    y: 80,
    sheetId: network,
    ports: PORTS.canTerminator,
  })
  b.device({
    id: 'rt2',
    tag: 'RT2',
    symbolId: 'can_terminator',
    name: 'CAN 末端终端电阻',
    category: '机器人控制与驱动',
    width: 92,
    height: 64,
    x: 1040,
    y: 300,
    sheetId: network,
    ports: PORTS.canTerminator,
  })
  b.device({
    id: 'drv1',
    tag: 'DRV1',
    symbolId: 'servo_driver',
    name: '伺服驱动器',
    category: '机器人控制与驱动',
    width: 132,
    height: 112,
    x: 720,
    y: 360,
    sheetId: network,
    spec: '24V CANopen',
    ports: PORTS.servoDriver,
  })
  b.device({
    id: 'm1',
    tag: 'M1',
    symbolId: 'bldc_motor',
    name: '无刷伺服电机',
    category: '机器人执行器',
    width: 96,
    height: 92,
    x: 1040,
    y: 520,
    sheetId: network,
    spec: '400W 24V BLDC',
    ports: PORTS.bldcMotor,
  })
  b.device({
    id: 'enc1',
    tag: 'ENC1',
    symbolId: 'encoder_enc',
    name: '电机编码器',
    category: '机器人执行器',
    width: 108,
    height: 82,
    x: 440,
    y: 360,
    sheetId: network,
    spec: '5V ABZ',
    ports: PORTS.encoder,
  })
  b.device({
    id: 'dc1',
    tag: 'DC1',
    symbolId: 'dcdc_converter',
    name: '编码器 5V 电源',
    category: '机器人电源与安全',
    width: 120,
    height: 76,
    x: 80,
    y: 520,
    sheetId: network,
    spec: '24V→5V 1A',
    ports: PORTS.dcdcConverter,
  })
  b.device({
    id: 'x2',
    tag: 'X2',
    symbolId: 'terminal_strip',
    name: '跨页电源端子排',
    category: '端子与接地',
    width: 140,
    height: 180,
    x: 360,
    y: 520,
    sheetId: network,
    ports: PORTS.terminalStrip,
    optionalPorts: ['3R', '4R'],
  })
  b.device({
    id: 'pe2',
    tag: 'PE2',
    symbolId: 'ground_symbol',
    name: '接口保护接地',
    category: '端子与接地',
    width: 64,
    height: 54,
    x: 80,
    y: 700,
    sheetId: network,
    ports: PORTS.ground,
  })

  dc24(['ps1', 'V+'], ['x2', '1L'], '+24V', 'p24')
  dc24(['ps1', 'V-'], ['x2', '2L'], '0V', 'n24', 'BU')
  dc24(['x2', '1R'], ['dc1', 'VIN+'], '+24V', 'p24')
  dc24(['x2', '2R'], ['dc1', 'VIN-'], '0V', 'n24', 'BU')
  dc24(['x2', '3L'], ['encif1', '1'], '+24V', 'p24')
  dc24(['x2', '4L'], ['encif1', '2'], '0V', 'n24', 'BU')
  b.wire({
    from: ['dc1', 'VOUT+'],
    to: ['enc1', 'VCC'],
    label: '5V',
    net: 'encoder_5v',
    signalType: 'power_24v',
    voltage: '5V',
    gauge: '0.75mm²',
    color: 'RD',
  })
  b.wire({
    from: ['dc1', 'VOUT-'],
    to: ['enc1', 'GND'],
    label: 'ENC-0V',
    net: 'encoder_0v',
    signalType: 'power_gnd',
    voltage: '0V',
    gauge: '0.75mm²',
    color: 'BK',
  })
  b.wire({
    from: ['enc1', 'DATA'],
    to: ['encif1', '3'],
    label: 'ENC-A',
    net: 'encoder_data',
    signalType: 'io_signal',
    shielded: true,
    gauge: '0.75mm²',
  })
  b.wire({
    from: ['encif1', '8'],
    to: ['pe2', 'G'],
    label: 'PE-N',
    net: 'pe_network',
    signalType: 'ground',
    color: 'GNYE',
  })
  b.wire({
    from: ['drv1', 'U'],
    to: ['m1', 'U'],
    label: 'U',
    net: 'motor_u',
    signalType: 'ac_power',
    gauge: '1.5mm²',
  })
  b.wire({
    from: ['drv1', 'V'],
    to: ['m1', 'V'],
    label: 'V',
    net: 'motor_v',
    signalType: 'ac_power',
    gauge: '1.5mm²',
  })
  b.wire({
    from: ['drv1', 'W'],
    to: ['m1', 'W'],
    label: 'W',
    net: 'motor_w',
    signalType: 'ac_power',
    gauge: '1.5mm²',
  })
  const can = (from: [string, string], to: [string, string], label: string, net: string) =>
    b.wire({
      from,
      to,
      label,
      net,
      signalType: 'can_bus',
      gauge: '0.5mm²',
      shielded: true,
      twistedPair: true,
    })
  can(['ipc1', 'CAN_H'], ['hub1', 'IN_H'], 'CAN_H', 'can_h')
  can(['ipc1', 'CAN_L'], ['hub1', 'IN_L'], 'CAN_L', 'can_l')
  // HUB 的输入与分支在符号内部导通；IR 用同设备端口导线显式表达该等电位关系。
  can(['hub1', 'IN_H'], ['hub1', 'O1_H'], 'CAN-H-INT1', 'can_h')
  can(['hub1', 'IN_H'], ['hub1', 'O2_H'], 'CAN-H-INT2', 'can_h')
  can(['hub1', 'IN_L'], ['hub1', 'O1_L'], 'CAN-L-INT1', 'can_l')
  can(['hub1', 'IN_L'], ['hub1', 'O2_L'], 'CAN-L-INT2', 'can_l')
  can(['hub1', 'O1_H'], ['drv1', 'CAN_H'], 'CAN_H', 'can_h')
  can(['hub1', 'O1_L'], ['drv1', 'CAN_L'], 'CAN_L', 'can_l')
  can(['drv1', 'CAN_H'], ['rt1', 'H'], 'CAN_H', 'can_h')
  can(['drv1', 'CAN_L'], ['rt1', 'L'], 'CAN_L', 'can_l')
  can(['hub1', 'O2_H'], ['encif1', '14'], 'CAN_H', 'can_h')
  can(['hub1', 'O2_L'], ['encif1', '15'], 'CAN_L', 'can_l')
  can(['encif1', '14'], ['rt2', 'H'], 'CAN_H', 'can_h')
  can(['encif1', '15'], ['rt2', 'L'], 'CAN_L', 'can_l')
  return b.finish()
}

function buildProtectionDevice(title?: string): ElecanvsDocument {
  const b = new TemplateDocumentBuilder(
    'protection-device',
    title ?? '微机保护装置二次接线',
    'power-secondary',
    'GB/T 4728',
    [sheet('protection', 'S1 保护与跳闸', '01', 'CT 输入、保护电源、跳闸出口与接地')],
    '微机保护装置典型输入与跳闸回路，含 CT 一点接地和直流控制电源。',
    'Typical microprocessor protection relay inputs and trip circuit with grounded CT and DC supply.',
  )
  const s1 = 'protection'
  b.device({
    id: 'ct1',
    tag: 'CT1',
    symbolId: 'ct_secondary',
    name: '测量电流互感器',
    category: '互感器',
    width: 96,
    height: 76,
    x: 80,
    y: 140,
    sheetId: s1,
    spec: '5A 二次',
    ports: PORTS.ctSecondary,
  })
  b.device({
    id: 'k1',
    tag: 'K1',
    symbolId: 'protection_relay',
    name: '微机保护装置',
    category: '控制与保护',
    width: 180,
    height: 140,
    x: 420,
    y: 100,
    sheetId: s1,
    spec: '2 路 CT / 2 路跳闸',
    ports: PORTS.protectionRelay,
    optionalPorts: ['UA', 'RS485'],
  })
  b.device({
    id: 'ps1',
    tag: 'PS1',
    symbolId: 'power_supply',
    name: '保护直流电源',
    category: '电源与配电',
    width: 132,
    height: 92,
    x: 80,
    y: 480,
    sheetId: s1,
    spec: 'AC220V/DC220V',
    ports: PROTECTION_POWER_SUPPLY,
    optionalPorts: ['L', 'N'],
  })
  b.device({
    id: 'yt1',
    tag: 'YT1',
    symbolId: 'coil',
    name: '断路器跳闸线圈',
    category: '开关设备',
    width: 92,
    height: 80,
    x: 900,
    y: 100,
    sheetId: s1,
    spec: 'DC220V 跳闸',
    ports: PORTS.coil,
  })
  b.device({
    id: 'xpe',
    tag: 'XPE',
    symbolId: 'terminal_block',
    name: 'CT 与电源接地端子',
    category: '端子与接地',
    width: 88,
    height: 92,
    x: 420,
    y: 620,
    sheetId: s1,
    ports: PORTS.terminalBlock,
    optionalPorts: ['1R', '2L', '2R'],
  })
  b.device({
    id: 'pe1',
    tag: 'PE1',
    symbolId: 'ground_symbol',
    name: '保护地',
    category: '端子与接地',
    width: 64,
    height: 54,
    x: 650,
    y: 650,
    sheetId: s1,
    ports: PORTS.ground,
  })
  b.device({
    id: 'hl1',
    tag: 'HL1',
    symbolId: 'indicator_lamp',
    name: '保护运行指示灯',
    category: '信号指示',
    width: 40,
    height: 48,
    x: 980,
    y: 500,
    sheetId: s1,
    spec: 'DC220V',
    ports: PORTS.indicatorLamp,
  })

  const dc = (
    from: [string, string],
    to: [string, string],
    label: string,
    net: string,
    color = 'RD',
  ) => b.wire({ from, to, label, net, signalType: 'dc_control', voltage: 'DC220V', color })
  b.wire({
    from: ['ct1', 'S1'],
    to: ['k1', 'IA'],
    label: 'IA',
    net: 'ct_ia',
    signalType: 'ct_current',
    voltage: '5A',
  })
  b.wire({
    from: ['ct1', 'S2'],
    to: ['k1', 'IN'],
    label: 'IN',
    net: 'ct_in',
    signalType: 'ct_current',
    voltage: '5A',
  })
  b.wire({
    from: ['k1', 'IN'],
    to: ['xpe', '1L'],
    label: 'IN-PE',
    net: 'ct_in',
    signalType: 'ct_current',
    voltage: '5A',
  })
  dc(['ps1', 'V+'], ['k1', 'PWR+'], '+KM', 'p220')
  dc(['ps1', 'V-'], ['k1', 'PWR-'], '-KM', 'n220', 'BU')
  dc(['k1', 'TRIP1'], ['k1', 'PWR+'], 'TRIP-COM', 'p220')
  dc(['k1', 'TRIP2'], ['yt1', 'A1'], 'TRIP', 'trip')
  dc(['yt1', 'A2'], ['k1', 'PWR-'], 'TRIP-RET', 'n220', 'BU')
  dc(['k1', 'PWR+'], ['hl1', 'X1'], '+KM-L', 'p220')
  dc(['hl1', 'X2'], ['k1', 'PWR-'], '-KM-L', 'n220', 'BU')
  b.wire({
    from: ['xpe', '1L'],
    to: ['pe1', 'G'],
    label: 'PE',
    net: 'pe',
    signalType: 'ground',
    color: 'GNYE',
  })
  b.wire({
    from: ['ps1', 'PE'],
    to: ['xpe', '1L'],
    label: 'PE-PS',
    net: 'pe',
    signalType: 'ground',
    color: 'GNYE',
  })
  return b.finish()
}

function buildInverterDrive(title?: string): ElecanvsDocument {
  const b = new TemplateDocumentBuilder(
    'inverter-drive',
    title ?? '变频器主回路与启停控制',
    'power-secondary',
    'GB/T 4728',
    [sheet('drive', 'S1 变频驱动', '01', '三相输入、断路器、变频器、电动机与 24V 启停')],
    '单台变频器主回路及 24V 启停控制，适合泵风机类设备选型与接线。',
    'Single-inverter main circuit with 24V start/stop control for pumps and fans.',
  )
  const s1 = 'drive'
  b.device({
    id: 'x1',
    tag: 'X1',
    symbolId: 'terminal_strip',
    name: '三相进线端子排',
    category: '端子与接地',
    width: 112,
    height: 314,
    x: 60,
    y: 80,
    sheetId: s1,
    spec: 'UK2.5B 4位',
    ports: PORTS.terminalStrip,
  })
  b.device({
    id: 'qf1',
    tag: 'QF1',
    symbolId: 'breaker_qf',
    name: '变频器输入断路器',
    category: '开关设备',
    width: 92,
    height: 80,
    x: 340,
    y: 100,
    sheetId: s1,
    spec: '3P 32A',
    ports: PORTS.breakerQf,
    optionalPorts: ['AUX1', 'AUX2'],
  })
  b.device({
    id: 'uf1',
    tag: 'UF1',
    symbolId: 'inverter',
    name: '变频器',
    category: '动力设备',
    width: 156,
    height: 116,
    x: 640,
    y: 180,
    sheetId: s1,
    spec: 'AC380V 7.5kW',
    ports: PORTS.inverter,
  })
  b.device({
    id: 'm1',
    tag: 'M1',
    symbolId: 'motor',
    name: '三相异步电动机',
    category: '动力设备',
    width: 112,
    height: 92,
    x: 1040,
    y: 200,
    sheetId: s1,
    spec: 'AC380V 7.5kW',
    ports: PORTS.motor,
  })
  b.device({
    id: 'ps1',
    tag: 'PS1',
    symbolId: 'power_supply',
    name: '24V 控制电源',
    category: '电源与配电',
    width: 132,
    height: 92,
    x: 60,
    y: 540,
    sheetId: s1,
    spec: 'AC220V/DC24V',
    ports: PORTS.powerSupply,
    optionalPorts: ['L', 'N'],
  })
  b.device({
    id: 'plc1',
    tag: 'PLC1',
    symbolId: 'functional_module',
    name: '启停控制模块',
    category: '控制与保护',
    width: 220,
    height: 160,
    x: 420,
    y: 500,
    sheetId: s1,
    spec: '24V DC DO',
    ports: PORTS.functionalModule,
    optionalPorts: ['4', '5', '6', '7', '8', '9', '10', '11', '12', '13', '14', '15', '16'],
  })
  b.device({
    id: 'xpe',
    tag: 'XPE',
    symbolId: 'terminal_block',
    name: '保护接地端子',
    category: '端子与接地',
    width: 88,
    height: 92,
    x: 880,
    y: 480,
    sheetId: s1,
    ports: PORTS.terminalBlock,
    optionalPorts: ['1R', '2L', '2R'],
  })
  b.device({
    id: 'pe1',
    tag: 'PE1',
    symbolId: 'ground_symbol',
    name: '保护地',
    category: '端子与接地',
    width: 64,
    height: 54,
    x: 1080,
    y: 500,
    sheetId: s1,
    ports: PORTS.ground,
  })
  const ac = (from: [string, string], to: [string, string], label: string, net: string) =>
    b.wire({ from, to, label, net, signalType: 'ac_power', voltage: 'AC380V', gauge: '2.5mm²' })
  const dc = (
    from: [string, string],
    to: [string, string],
    label: string,
    net: string,
    color = 'RD',
  ) => b.wire({ from, to, label, net, signalType: 'power_24v', voltage: 'DC24V', color })
  ac(['x1', '1R'], ['qf1', '1'], 'L1', 'l1')
  ac(['qf1', '2'], ['uf1', 'L1'], 'L11', 'l1_out')
  ac(['x1', '2R'], ['uf1', 'L2'], 'L2', 'l2')
  ac(['x1', '3R'], ['uf1', 'L3'], 'L3', 'l3')
  ac(['uf1', 'U'], ['m1', 'U'], 'U', 'motor_u')
  ac(['uf1', 'V'], ['m1', 'V'], 'V', 'motor_v')
  ac(['uf1', 'W'], ['m1', 'W'], 'W', 'motor_w')
  dc(['ps1', 'V+'], ['plc1', '1'], '+24V', 'p24')
  dc(['ps1', 'V-'], ['plc1', '2'], '0V', 'n24', 'BU')
  dc(['plc1', '2'], ['uf1', 'COM'], '0V-DI', 'n24', 'BU')
  b.wire({
    from: ['plc1', '3'],
    to: ['uf1', 'DI'],
    label: 'RUN',
    net: 'run',
    signalType: 'io_signal',
    voltage: 'DC24V',
    color: 'OG',
  })
  b.wire({
    from: ['m1', 'PE'],
    to: ['xpe', '1L'],
    label: 'PE-M',
    net: 'pe',
    signalType: 'ground',
    gauge: '4mm²',
    color: 'GNYE',
  })
  b.wire({
    from: ['ps1', 'PE'],
    to: ['xpe', '1L'],
    label: 'PE-PS',
    net: 'pe',
    signalType: 'ground',
    color: 'GNYE',
  })
  b.wire({
    from: ['xpe', '1L'],
    to: ['pe1', 'G'],
    label: 'PE-B',
    net: 'pe',
    signalType: 'ground',
    gauge: '4mm²',
    color: 'GNYE',
  })
  return b.finish()
}

const CONNECTOR_PORTS = Array.from({ length: 8 }, (_, index) => {
  const number = index + 1
  const electricalTypes: ElectricalType[] = [
    'power_pos',
    'power_neg',
    'signal_io',
    'signal_io',
    'signal_io',
    'signal_io',
    'shield',
    'ground',
  ]
  return port(String(number), String(number), 'right', (number - 0.5) / 8, electricalTypes[index])
})

const PROTECTION_POWER_SUPPLY = [
  port('L', 'L', 'left', 0.3, 'ac_phase', { voltage: 'AC220V' }),
  port('N', 'N', 'left', 0.7, 'ac_neutral', { voltage: 'AC220V' }),
  port('V+', '+220V', 'right', 0.3, 'power_pos', { voltage: 'DC220V' }),
  port('V-', '0V', 'right', 0.7, 'power_neg', { voltage: 'DC220V' }),
  port('PE', 'PE', 'bottom', 0.5, 'ground'),
]

function buildServoDrive(title?: string): ElecanvsDocument {
  const b = new TemplateDocumentBuilder(
    'servo-drive',
    title ?? '伺服驱动器动力与编码器回路',
    'robotics-harness',
    'IEC 60617',
    [sheet('servo', 'S1 伺服驱动', '01', '24V 控制、伺服驱动、电机动力与编码器')],
    '单轴伺服驱动器电源、电机动力、编码器与制动控制典型连接。',
    'Typical single-axis servo supply, motor power and encoder connections with a reserved brake relay.',
  )
  const s1 = 'servo'
  b.device({
    id: 'ps1',
    tag: 'PS1',
    symbolId: 'power_supply',
    name: '24V 控制电源',
    category: '电源与配电',
    width: 132,
    height: 92,
    x: 60,
    y: 160,
    sheetId: s1,
    spec: 'AC220V/DC24V 10A',
    ports: PORTS.powerSupply,
    optionalPorts: ['L', 'N'],
  })
  b.device({
    id: 'drv1',
    tag: 'DRV1',
    symbolId: 'servo_driver',
    name: '伺服驱动器',
    category: '动力设备',
    width: 180,
    height: 160,
    x: 480,
    y: 180,
    sheetId: s1,
    spec: 'DC24V 控制 / AC380V 动力',
    ports: PORTS.servoDriver,
    optionalPorts: ['CAN_H', 'CAN_L'],
  })
  b.device({
    id: 'm1',
    tag: 'M1',
    symbolId: 'motor',
    name: '永磁同步伺服电机',
    category: '动力设备',
    width: 120,
    height: 100,
    x: 980,
    y: 200,
    sheetId: s1,
    spec: 'AC380V 1.5kW',
    ports: PORTS.motor,
  })
  b.device({
    id: 'enc1',
    tag: 'ENC1',
    symbolId: 'encoder_enc',
    name: '电机编码器',
    category: '检测与传感',
    width: 96,
    height: 76,
    x: 980,
    y: 420,
    sheetId: s1,
    spec: '5V 增量式',
    ports: PORTS.encoder,
  })
  b.device({
    id: 'dcdc1',
    tag: 'DC1',
    symbolId: 'dcdc_converter',
    name: '编码器 5V 电源',
    category: '电源与配电',
    width: 128,
    height: 88,
    x: 700,
    y: 560,
    sheetId: s1,
    spec: '24V/5V',
    ports: PORTS.dcdcConverter,
  })
  b.device({
    id: 'ka1',
    tag: 'KA1',
    symbolId: 'relay_module',
    name: '制动解除继电器',
    category: '执行机构',
    width: 120,
    height: 144,
    x: 300,
    y: 480,
    sheetId: s1,
    spec: 'DC24V',
    ports: PORTS.relayModule,
    optionalPorts: ['11', '12', '14', '21', '22', '24'],
  })
  b.device({
    id: 'plc1',
    tag: 'PLC1',
    symbolId: 'functional_module',
    name: '位置反馈接口',
    category: '控制与保护',
    width: 180,
    height: 120,
    x: 260,
    y: 320,
    sheetId: s1,
    spec: '5V 脉冲输入',
    ports: PORTS.functionalModule,
    optionalPorts: [
      '1',
      '2',
      '4',
      '5',
      '6',
      '7',
      '8',
      '9',
      '10',
      '11',
      '12',
      '13',
      '14',
      '15',
      '16',
    ],
  })
  b.device({
    id: 'pe1',
    tag: 'PE1',
    symbolId: 'ground_symbol',
    name: '保护地',
    category: '端子与接地',
    width: 64,
    height: 54,
    x: 120,
    y: 500,
    sheetId: s1,
    ports: PORTS.ground,
  })
  const dc24 = (
    from: [string, string],
    to: [string, string],
    label: string,
    net: string,
    color = 'RD',
  ) => b.wire({ from, to, label, net, signalType: 'power_24v', voltage: 'DC24V', color })
  dc24(['ps1', 'V+'], ['drv1', 'DC+'], '+24V', 'p24')
  dc24(['ps1', 'V-'], ['drv1', 'DC-'], '0V', 'n24', 'BU')
  dc24(['ps1', 'V+'], ['ka1', 'A1'], '+24V-K', 'p24')
  dc24(['ka1', 'A2'], ['ps1', 'V-'], '0V-K', 'n24', 'BU')
  dc24(['ps1', 'V+'], ['dcdc1', 'VIN+'], '+24V-DC', 'p24')
  dc24(['ps1', 'V-'], ['dcdc1', 'VIN-'], '0V-DC', 'n24', 'BU')
  b.wire({
    from: ['dcdc1', 'VOUT+'],
    to: ['enc1', 'VCC'],
    label: '5V',
    net: 'v5',
    signalType: 'power_24v',
    voltage: '5V',
    color: 'RD',
  })
  b.wire({
    from: ['dcdc1', 'VOUT-'],
    to: ['enc1', 'GND'],
    label: 'GND',
    net: 'v0',
    signalType: 'power_gnd',
    voltage: '0V',
    color: 'BU',
  })
  b.wire({
    from: ['enc1', 'DATA'],
    to: ['plc1', '3'],
    label: 'FB',
    net: 'encoder_fb',
    signalType: 'io_signal',
    voltage: '5V',
    shielded: true,
  })
  for (const phase of ['U', 'V', 'W'] as const) {
    b.wire({
      from: ['drv1', phase],
      to: ['m1', phase],
      label: phase,
      net: `motor_${phase.toLowerCase()}`,
      signalType: 'ac_power',
      voltage: 'AC380V',
      gauge: '1.5mm²',
    })
  }
  b.wire({
    from: ['ps1', 'PE'],
    to: ['pe1', 'G'],
    label: 'PE',
    net: 'pe',
    signalType: 'ground',
    color: 'GNYE',
  })
  b.wire({
    from: ['m1', 'PE'],
    to: ['pe1', 'G'],
    label: 'PE-M',
    net: 'pe',
    signalType: 'ground',
    gauge: '2.5mm²',
    color: 'GNYE',
  })
  return b.finish()
}

function buildConnectorHarness(title?: string): ElecanvsDocument {
  const b = new TemplateDocumentBuilder(
    'connector-harness',
    title ?? '工业接插件与现场线束',
    'robotics-harness',
    'IEC 60617',
    [sheet('harness', 'S1 接插件线束', '01', '柜内控制器、8 针接插件与现场设备')],
    '8 针工业接插件柜内外接线，覆盖电源、开关量、模拟量、屏蔽与保护地。',
    'Eight-pin industrial connector with power, digital and analog I/O, shield and protective earth.',
  )
  const s1 = 'harness'
  b.device({
    id: 'plc1',
    tag: 'PLC1',
    symbolId: 'generic_component',
    name: '柜内控制器',
    category: '控制模块',
    width: 200,
    height: 180,
    x: 80,
    y: 240,
    sheetId: s1,
    spec: '8 路接口',
    ports: CONNECTOR_PORTS.map((p) => ({ ...p, side: 'right' })),
  })
  b.device({
    id: 'x1',
    tag: 'X1',
    symbolId: 'generic_component',
    name: '柜内接插件',
    category: '接插件与线束',
    width: 140,
    height: 180,
    x: 520,
    y: 240,
    sheetId: s1,
    spec: 'M12 8 针',
    ports: [
      ...CONNECTOR_PORTS.map((p) => ({ ...p, side: 'left' as const })),
      ...CONNECTOR_PORTS.map((p) => ({ ...p, id: `${p.id}F`, side: 'right' as const })),
    ],
  })
  b.device({
    id: 'field1',
    tag: 'FIELD1',
    symbolId: 'generic_component',
    name: '现场设备',
    category: '现场设备',
    width: 220,
    height: 180,
    x: 980,
    y: 240,
    sheetId: s1,
    spec: '24V / 4–20mA',
    ports: CONNECTOR_PORTS.map((p) => ({ ...p, side: 'left' })),
  })
  b.device({
    id: 'pe1',
    tag: 'PE1',
    symbolId: 'ground_symbol',
    name: '柜内保护地',
    category: '端子与接地',
    width: 64,
    height: 54,
    x: 520,
    y: 540,
    sheetId: s1,
    ports: PORTS.ground,
  })
  const names = ['+24V', '0V', 'DI', 'DO', 'AI', 'AO', 'SHIELD', 'PE']
  for (let index = 0; index < names.length; index += 1) {
    const pin = String(index + 1)
    const net = `pin_${pin}`
    const signalType: SignalType =
      index === 0
        ? 'power_24v'
        : index === 1
          ? 'power_gnd'
          : index === 6
            ? 'shield'
            : index === 7
              ? 'ground'
              : 'io_signal'
    b.wire({
      from: ['plc1', pin],
      to: ['x1', pin],
      label: `W${101 + index}`,
      net,
      signalType,
      voltage: 'DC24V',
      gauge: '0.5mm²',
    })
    b.wire({
      from: ['x1', `${pin}F`],
      to: ['field1', pin],
      label: `W${201 + index}`,
      net,
      signalType,
      voltage: 'DC24V',
      gauge: '0.5mm²',
    })
  }
  b.wire({
    from: ['x1', '8F'],
    to: ['pe1', 'G'],
    label: 'PE-INT',
    net: 'pin_8',
    signalType: 'ground',
    color: 'GNYE',
  })
  return b.finish()
}

function domainTemplate(input: Omit<DomainTemplate, 'stats'>): DomainTemplate {
  const doc = input.build()
  return {
    ...input,
    stats: {
      sheets: doc.sheets?.length ?? 0,
      devices: doc.devices.length,
      wires: doc.wires.length,
    },
  }
}

export const DOMAIN_TEMPLATES: DomainTemplate[] = [
  {
    key: '10kv-feeder',
    titleZh: '10kV 馈线保护二次回路',
    titleEn: '10kV Feeder Protection Secondary Circuit',
    descZh: 'CT 二次、保护电源、一点接地与直流跳闸的典型接线。',
    descEn: 'Typical CT secondary, protection supply, single-point grounding and DC trip wiring.',
    tagsZh: ['10kV', '馈线保护', 'CT', '二次回路'],
    tagsEn: ['10kV', 'feeder protection', 'CT', 'secondary circuit'],
    stats: { sheets: 2, devices: 17, wires: 18 },
    build: build10kvFeeder,
  },
  {
    key: 'vfd-cabinet',
    titleZh: '变频/伺服柜主回路与控制回路',
    titleEn: 'VFD/Servo Cabinet Main and Control Circuits',
    descZh: '三相变频主回路与 24V 控制、使能回路的典型柜内接线。',
    descEn:
      'Typical cabinet wiring for a three-phase VFD main circuit and 24V control/enable loop.',
    tagsZh: ['变频器', '伺服', '主回路', '24V 控制'],
    tagsEn: ['VFD', 'servo', 'main circuit', '24V control'],
    stats: { sheets: 2, devices: 19, wires: 23 },
    build: buildVfdCabinet,
  },
  {
    key: 'robot-cell',
    titleZh: '机器人工作站安全与急停回路',
    titleEn: 'Robot Cell Safety and E-Stop Circuit',
    descZh: '急停、门联锁、驱动使能、CAN 双终端与伺服动力连接。',
    descEn: 'E-stop, door interlock, drive enable, dual-terminated CAN and servo power wiring.',
    tagsZh: ['机器人', '安全', '急停', 'CAN', '伺服'],
    tagsEn: ['robot', 'safety', 'E-stop', 'CAN', 'servo'],
    stats: { sheets: 2, devices: 18, wires: 38 },
    build: buildRobotCell,
  },
  domainTemplate({
    key: 'protection-device',
    titleZh: '微机保护装置二次接线',
    titleEn: 'Microprocessor Protection Relay Wiring',
    descZh: 'CT 一点接地、保护电源、跳闸出口与运行指示的典型接线。',
    descEn: 'Typical grounded CT, protection supply, trip output and running indication wiring.',
    tagsZh: ['微机保护', 'CT', '跳闸', '二次回路'],
    tagsEn: ['protection relay', 'CT', 'trip', 'secondary circuit'],
    build: buildProtectionDevice,
  }),
  domainTemplate({
    key: 'inverter-drive',
    titleZh: '变频器主回路与启停控制',
    titleEn: 'Inverter Main Circuit and Start/Stop Control',
    descZh: '三相输入、断路器、变频器、电动机与 24V 启停控制。',
    descEn: 'Three-phase input, breaker, inverter, motor and 24V start/stop control.',
    tagsZh: ['变频器', '主回路', '电动机', '启停'],
    tagsEn: ['inverter', 'main circuit', 'motor', 'start/stop'],
    build: buildInverterDrive,
  }),
  domainTemplate({
    key: 'servo-drive',
    titleZh: '伺服驱动器动力与编码器回路',
    titleEn: 'Servo Drive Power and Encoder Circuit',
    descZh: '单轴伺服 24V 控制、电机动力、5V 编码器与制动继电器。',
    descEn: 'Single-axis servo with 24V control, motor power, 5V encoder and brake relay.',
    tagsZh: ['伺服', '驱动器', '编码器', '制动'],
    tagsEn: ['servo', 'drive', 'encoder', 'brake'],
    build: buildServoDrive,
  }),
  domainTemplate({
    key: 'connector-harness',
    titleZh: '工业接插件与现场线束',
    titleEn: 'Industrial Connector and Field Harness',
    descZh: '8 针接插件连接柜内控制器与现场设备，含电源、I/O、屏蔽和 PE。',
    descEn:
      'Eight-pin connector between cabinet controller and field equipment, including power, I/O, shield and PE.',
    tagsZh: ['接插件', '线束', 'M12', '屏蔽'],
    tagsEn: ['connector', 'harness', 'M12', 'shield'],
    build: buildConnectorHarness,
  }),
]
