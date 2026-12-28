import type { DevicePort, DiagramDomain } from '@elecanvs/ir'
import { TERMINAL_WIRING_SYMBOLS } from './terminalWiringSymbols.js'
import { EXPANSION_SYMBOLS } from './expansionSymbols.js'
import { SYMBOL_DOCS } from './symbolDocs.js'
import {
  POWER_FLAG_HEIGHT,
  POWER_FLAG_PRESETS,
  POWER_FLAG_WIDTH,
  buildPowerFlagSvgBody,
} from './powerFlags.js'

export interface SymbolDefinition {
  id: string
  name: string
  defaultTagPrefix: string
  category: string
  domain: DiagramDomain
  standard: 'GB/T 4728' | 'IEC 60617' | 'CUSTOM'
  width: number
  height: number
  minPortSpacing?: number
  /** Default font size (px) of port labels for generic / saved custom components. */
  portLabelFontSize?: number
  accent: string
  /** Inline SVG inner elements rendered inside viewBox="0 0 width height". */
  svgBody: string
  ports: DevicePort[]
  defaultSpec?: string
  itemKind?: 'electrical' | 'annotation'
  /**
   * Bare symbols (e.g. a single endpoint) start with tag/name/port labels hidden
   * so that nothing but the terminal itself is drawn; the user can still turn
   * any label back on from the properties panel.
   */
  hideLabelsByDefault?: boolean
  standardReference?: string
  usage?: string
  keywords?: string[]
  /** English display name (bilingual documentation, see symbolDocs.ts). */
  nameEn?: string
  /** Short functional description in Simplified Chinese. */
  descriptionZh?: string
  /** Short functional description in English. */
  descriptionEn?: string
  /** Extra search aliases: abbreviations, synonyms, pinyin. */
  aliases?: string[]
}

/**
 * Single-terminal power flags (L / N / L1 / L2 / L3 / PE / +24V / 0V / 电源)
 * built from the shared presets. The drawn text is editable per placed device
 * via `device.meta.powerText` (see buildPowerFlagSvgDataUrl in powerFlags.ts).
 */
const POWER_FLAG_SYMBOLS: SymbolDefinition[] = POWER_FLAG_PRESETS.map((preset) => ({
  id: preset.id,
  name: preset.nameZh,
  defaultTagPrefix: 'PW',
  category: '电源与配电',
  domain: 'power-secondary',
  standard: 'GB/T 4728',
  standardReference: 'GB/T 4728 电源标记',
  usage: '单端点电源标记，为导线指定电位；文字可在属性面板中自定义。',
  keywords: [...preset.keywords],
  itemKind: 'electrical',
  width: POWER_FLAG_WIDTH,
  height: POWER_FLAG_HEIGHT,
  accent: preset.color,
  defaultSpec: preset.defaultSpec || undefined,
  svgBody: `\n      ${buildPowerFlagSvgBody(preset.label, preset.color)}\n    `,
  ports: [
    {
      id: '1',
      label: '1',
      side: 'bottom',
      offset: 0.5,
      electricalType: preset.electricalType,
    },
  ],
}))

/** ID of the minimal one-port component that draws only the terminal itself. */
export const SINGLE_ENDPOINT_SYMBOL_ID = 'single_endpoint'

/** ID of the vertical L/N busbar: one continuous rail per conductor. */
export const VERTICAL_BUSBAR_SYMBOL_ID = 'bus_ln_vertical'

/** Default rail x positions of the vertical L/N busbar, as a ratio of its width. */
export const VERTICAL_BUSBAR_RAIL_RATIOS = Object.freeze({
  neutral: 24 / 104,
  phase: 56 / 104,
}) as Readonly<Record<'neutral' | 'phase', number>>

const BASE_SYMBOL_LIBRARY: SymbolDefinition[] = [
  // ---- 10kV Secondary / GB/T 4728 / IEC 60617 ----
  {
    id: 'dc_bus_pos',
    name: '直流正母线',
    defaultTagPrefix: '+KM',
    category: '电源与配电',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    width: 120,
    height: 44,
    accent: '#dc2626',
    defaultSpec: 'DC220V+',
    svgBody: `
      <line x1="8" y1="20" x2="114" y2="20" stroke="#dc2626" stroke-width="4" stroke-linecap="round"/>
      <line x1="30" y1="20" x2="30" y2="44" stroke="#dc2626" stroke-width="1.8"/>
      <line x1="66" y1="20" x2="66" y2="44" stroke="#dc2626" stroke-width="1.8"/>
      <line x1="102" y1="20" x2="102" y2="44" stroke="#dc2626" stroke-width="1.8"/>
      <circle cx="30" cy="20" r="2.6" fill="#dc2626"/>
      <circle cx="66" cy="20" r="2.6" fill="#dc2626"/>
      <circle cx="102" cy="20" r="2.6" fill="#dc2626"/>
      <text x="14" y="13" text-anchor="middle" font-size="11" font-weight="700" fill="#dc2626">+</text>
    `,
    ports: [
      {
        id: 'P1',
        label: '1',
        side: 'bottom',
        offset: 0.25,
        electricalType: 'power_pos',
        voltage: 'DC220V',
      },
      {
        id: 'P2',
        label: '2',
        side: 'bottom',
        offset: 0.55,
        electricalType: 'power_pos',
        voltage: 'DC220V',
      },
      {
        id: 'P3',
        label: '3',
        side: 'bottom',
        offset: 0.85,
        electricalType: 'power_pos',
        voltage: 'DC220V',
      },
    ],
  },
  {
    id: 'dc_bus_neg',
    name: '直流负母线',
    defaultTagPrefix: '-KM',
    category: '电源与配电',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    width: 120,
    height: 44,
    accent: '#2563eb',
    defaultSpec: 'DC220V-',
    svgBody: `
      <line x1="8" y1="24" x2="114" y2="24" stroke="#2563eb" stroke-width="4" stroke-linecap="round"/>
      <line x1="30" y1="0" x2="30" y2="24" stroke="#2563eb" stroke-width="1.8"/>
      <line x1="66" y1="0" x2="66" y2="24" stroke="#2563eb" stroke-width="1.8"/>
      <line x1="102" y1="0" x2="102" y2="24" stroke="#2563eb" stroke-width="1.8"/>
      <circle cx="30" cy="24" r="2.6" fill="#2563eb"/>
      <circle cx="66" cy="24" r="2.6" fill="#2563eb"/>
      <circle cx="102" cy="24" r="2.6" fill="#2563eb"/>
      <text x="14" y="38" text-anchor="middle" font-size="12" font-weight="700" fill="#2563eb">−</text>
    `,
    ports: [
      {
        id: 'N1',
        label: '1',
        side: 'top',
        offset: 0.25,
        electricalType: 'power_neg',
        voltage: 'DC220V',
      },
      {
        id: 'N2',
        label: '2',
        side: 'top',
        offset: 0.55,
        electricalType: 'power_neg',
        voltage: 'DC220V',
      },
      {
        id: 'N3',
        label: '3',
        side: 'top',
        offset: 0.85,
        electricalType: 'power_neg',
        voltage: 'DC220V',
      },
    ],
  },
  {
    id: 'coil',
    name: '继电器/分合闸线圈',
    defaultTagPrefix: 'K',
    category: '开关与保护',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    width: 96,
    height: 68,
    accent: '#0f172a',
    defaultSpec: 'DC220V',
    svgBody: `
      <line x1="48" y1="4" x2="48" y2="18" stroke="#0f172a" stroke-width="2"/>
      <rect x="26" y="18" width="44" height="32" fill="#f8fafc" stroke="#0f172a" stroke-width="2"/>
      <line x1="48" y1="50" x2="48" y2="64" stroke="#0f172a" stroke-width="2"/>
    `,
    ports: [
      {
        id: 'A1',
        label: 'A1',
        side: 'top',
        offset: 0.5,
        electricalType: 'coil',
        voltage: 'DC220V',
      },
      {
        id: 'A2',
        label: 'A2',
        side: 'bottom',
        offset: 0.5,
        electricalType: 'coil',
        voltage: 'DC220V',
      },
    ],
  },
  {
    id: 'contact_no',
    name: '常开触点 (NO)',
    defaultTagPrefix: 'S',
    category: '主令电器',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    width: 92,
    height: 64,
    accent: '#334155',
    defaultSpec: 'NO',
    svgBody: `
      <line x1="46" y1="4" x2="46" y2="20" stroke="#0f172a" stroke-width="2"/>
      <line x1="46" y1="44" x2="46" y2="60" stroke="#0f172a" stroke-width="2"/>
      <line x1="46" y1="44" x2="32" y2="22" stroke="#0f172a" stroke-width="2.2"/>
      <circle cx="46" cy="20" r="2.2" fill="#0f172a"/>
      <circle cx="46" cy="44" r="2.2" fill="#0f172a"/>
    `,
    ports: [
      { id: '13', label: '13', side: 'top', offset: 0.5, electricalType: 'contact_no' },
      { id: '14', label: '14', side: 'bottom', offset: 0.5, electricalType: 'contact_no' },
    ],
  },
  {
    id: 'contact_nc',
    name: '常闭触点 (NC)',
    defaultTagPrefix: 'QF-b',
    category: '主令电器',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    width: 92,
    height: 64,
    accent: '#334155',
    defaultSpec: 'NC',
    svgBody: `
      <line x1="46" y1="4" x2="46" y2="20" stroke="#0f172a" stroke-width="2"/>
      <line x1="40" y1="20" x2="52" y2="20" stroke="#0f172a" stroke-width="2"/>
      <line x1="46" y1="44" x2="46" y2="60" stroke="#0f172a" stroke-width="2"/>
      <line x1="46" y1="44" x2="51" y2="20" stroke="#0f172a" stroke-width="2.2"/>
    `,
    ports: [
      { id: '21', label: '21', side: 'top', offset: 0.5, electricalType: 'contact_nc' },
      { id: '22', label: '22', side: 'bottom', offset: 0.5, electricalType: 'contact_nc' },
    ],
  },
  {
    id: 'link_plate',
    name: '保护压板 (LP)',
    defaultTagPrefix: 'LP',
    category: '主令电器',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    width: 92,
    height: 64,
    accent: '#b91c1c',
    defaultSpec: '功能压板',
    svgBody: `
      <line x1="46" y1="4" x2="46" y2="18" stroke="#9a3412" stroke-width="2"/>
      <line x1="46" y1="46" x2="46" y2="60" stroke="#9a3412" stroke-width="2"/>
      <rect x="40" y="18" width="12" height="28" rx="3" fill="#fed7aa" stroke="#ea580c" stroke-width="2"/>
    `,
    ports: [
      { id: '1', label: '1', side: 'top', offset: 0.5, electricalType: 'terminal' },
      { id: '2', label: '2', side: 'bottom', offset: 0.5, electricalType: 'terminal' },
    ],
  },
  {
    id: 'indicator_lamp',
    name: '信号指示灯',
    defaultTagPrefix: 'H',
    category: '信号与报警',
    domain: 'power-secondary',
    standard: 'IEC 60617',
    width: 40,
    height: 48,
    accent: '#16a34a',
    defaultSpec: 'LED DC220V',
    svgBody: `
      <line x1="20" y1="0" x2="20" y2="10" stroke="#0f172a" stroke-width="2"/>
      <line x1="20" y1="38" x2="20" y2="48" stroke="#0f172a" stroke-width="2"/>
      <circle cx="20" cy="24" r="14" fill="#f0fdf4" stroke="#0f172a" stroke-width="2"/>
      <line x1="10.1" y1="14.1" x2="29.9" y2="33.9" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="29.9" y1="14.1" x2="10.1" y2="33.9" stroke="#0f172a" stroke-width="1.8"/>
    `,
    ports: [
      { id: 'X1', label: 'X1', side: 'top', offset: 0.5, electricalType: 'generic' },
      { id: 'X2', label: 'X2', side: 'bottom', offset: 0.5, electricalType: 'generic' },
    ],
  },
  {
    id: 'ct_secondary',
    name: '电流互感器 (CT)',
    defaultTagPrefix: 'TA',
    category: '测量与保护',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    width: 112,
    height: 76,
    accent: '#059669',
    defaultSpec: '400/5A',
    svgBody: `
      <line x1="20" y1="38" x2="68" y2="38" stroke="#065f46" stroke-width="2.5"/>
      <circle cx="44" cy="38" r="16" fill="none" stroke="#059669" stroke-width="2.2"/>
      <line x1="60" y1="26" x2="108" y2="26" stroke="#059669" stroke-width="1.8"/>
      <line x1="60" y1="50" x2="108" y2="50" stroke="#059669" stroke-width="1.8"/>
    `,
    ports: [
      { id: 'S1', label: 'S1', side: 'right', offset: 0.3, electricalType: 'ct_s1', voltage: '5A' },
      { id: 'S2', label: 'S2', side: 'right', offset: 0.7, electricalType: 'ct_s2', voltage: '5A' },
    ],
  },
  {
    id: 'ammeter',
    name: '电流表 (PA)',
    defaultTagPrefix: 'PA',
    category: '测量与保护',
    domain: 'power-secondary',
    standard: 'IEC 60617',
    width: 96,
    height: 76,
    accent: '#0f766e',
    defaultSpec: '6L2-A 400/5A',
    svgBody: `
      <circle cx="48" cy="40" r="22" fill="#f0fdfa" stroke="#0f766e" stroke-width="2"/>
      <text x="48" y="47" text-anchor="middle" font-size="20" font-weight="700" fill="#0f766e">A</text>
    `,
    ports: [
      { id: 'I1', label: 'I+', side: 'top', offset: 0.35, electricalType: 'generic' },
      { id: 'I2', label: 'I-', side: 'top', offset: 0.65, electricalType: 'generic' },
    ],
  },
  {
    id: 'terminal_block',
    name: '端子排 (X/1D)',
    defaultTagPrefix: 'X',
    category: '端子与接地',
    domain: 'hybrid',
    standard: 'IEC 60617',
    width: 88,
    height: 92,
    accent: '#475569',
    defaultSpec: 'UK-6N',
    svgBody: `
      <rect x="8" y="4" width="72" height="84" rx="4" fill="#f8fafc" stroke="#475569" stroke-width="1.8"/>
      <line x1="8" y1="30" x2="80" y2="30" stroke="#94a3b8" stroke-width="1.2"/>
      <line x1="8" y1="62" x2="80" y2="62" stroke="#94a3b8" stroke-width="1.2"/>
      <circle cx="44" cy="18" r="5" fill="#fff" stroke="#475569" stroke-width="1.6"/>
      <circle cx="44" cy="46" r="5" fill="#fff" stroke="#475569" stroke-width="1.6"/>
      <circle cx="44" cy="74" r="5" fill="#fff" stroke="#475569" stroke-width="1.6"/>
    `,
    ports: [
      { id: '1L', label: '1L', side: 'left', offset: 0.3, electricalType: 'terminal' },
      { id: '2L', label: '2L', side: 'left', offset: 0.7, electricalType: 'terminal' },
      { id: '1R', label: '1R', side: 'right', offset: 0.3, electricalType: 'terminal' },
      { id: '2R', label: '2R', side: 'right', offset: 0.7, electricalType: 'terminal' },
      {
        id: '3L',
        label: '备用',
        side: 'bottom',
        offset: 0.5,
        electricalType: 'terminal',
        optional: true,
      },
    ],
  },
  {
    id: 'ground_symbol',
    name: '保护接地 (PE)',
    defaultTagPrefix: 'PE',
    category: '端子与接地',
    domain: 'hybrid',
    standard: 'IEC 60617',
    width: 64,
    height: 54,
    accent: '#15803d',
    defaultSpec: 'PE',
    svgBody: `
      <line x1="32" y1="6" x2="32" y2="26" stroke="#15803d" stroke-width="2.2"/>
      <line x1="16" y1="26" x2="48" y2="26" stroke="#15803d" stroke-width="2.4"/>
      <line x1="21" y1="33" x2="43" y2="33" stroke="#15803d" stroke-width="2.2"/>
      <line x1="26" y1="40" x2="38" y2="40" stroke="#15803d" stroke-width="2"/>
    `,
    ports: [{ id: 'G', label: 'PE', side: 'top', offset: 0.5, electricalType: 'ground' }],
  },
  {
    id: SINGLE_ENDPOINT_SYMBOL_ID,
    name: '单端点',
    defaultTagPrefix: 'EP',
    category: '端子与接地',
    domain: 'hybrid',
    standard: 'CUSTOM',
    standardReference: '通用单端点连接符',
    usage: '只有一个端点的极简元件，不绘制外框、引线或文字，仅显示端口本身。',
    keywords: ['单端点', '单端', '端点', '线端', '自由端', '测试点', 'endpoint', 'single terminal'],
    itemKind: 'electrical',
    hideLabelsByDefault: true,
    width: 20,
    height: 20,
    accent: '#2563eb',
    // Transparent placeholder: the visible terminal is the port glyph drawn by the editor.
    svgBody: '<rect x="0" y="0" width="20" height="20" fill="transparent"/>',
    ports: [{ id: '1', label: '1', side: 'left', offset: 0.5, electricalType: 'generic' }],
  },

  // ---- Robotics / Harness ----
  {
    id: 'battery_bms',
    name: '锂电池组 + BMS',
    defaultTagPrefix: 'BT',
    category: '机器人系统',
    domain: 'robotics-harness',
    standard: 'IEC 60617',
    width: 128,
    height: 84,
    accent: '#dc2626',
    defaultSpec: '24V 40Ah LiFePO4',
    svgBody: `
      <rect x="4" y="4" width="120" height="76" rx="8" fill="#fef2f2" stroke="#dc2626" stroke-width="2"/>
      <line x1="36" y1="28" x2="36" y2="56" stroke="#dc2626" stroke-width="3"/>
      <line x1="48" y1="35" x2="48" y2="49" stroke="#1e293b" stroke-width="3"/>
      <text x="84" y="46" text-anchor="middle" font-size="13" font-weight="700" fill="#991b1b">BMS</text>
    `,
    ports: [
      {
        id: 'B+',
        label: 'B+',
        side: 'right',
        offset: 0.28,
        electricalType: 'power_pos',
        voltage: '24V',
      },
      {
        id: 'B-',
        label: 'B-',
        side: 'right',
        offset: 0.72,
        electricalType: 'power_neg',
        voltage: '0V',
      },
    ],
  },
  {
    id: 'estop_button',
    name: '急停按钮 (E-Stop)',
    defaultTagPrefix: 'SB',
    category: '机器人系统',
    domain: 'robotics-harness',
    standard: 'IEC 60617',
    width: 96,
    height: 68,
    accent: '#ea580c',
    defaultSpec: 'NC 10A 蘑菇头',
    svgBody: `
      <path d="M32 30 A16 12 0 0 1 64 30 Z" fill="#dc2626"/>
      <line x1="48" y1="30" x2="48" y2="44" stroke="#7c2d12" stroke-width="2"/>
      <line x1="20" y1="44" x2="76" y2="44" stroke="#0f172a" stroke-width="2.2"/>
    `,
    ports: [
      { id: '1', label: '11', side: 'left', offset: 0.5, electricalType: 'contact_nc' },
      { id: '2', label: '12', side: 'right', offset: 0.5, electricalType: 'contact_nc' },
    ],
  },
  {
    id: 'dcdc_converter',
    name: 'DC-DC 电源模块',
    defaultTagPrefix: 'PS',
    category: '机器人系统',
    domain: 'robotics-harness',
    standard: 'IEC 60617',
    width: 120,
    height: 76,
    accent: '#ca8a04',
    defaultSpec: '24V→12V 10A',
    svgBody: `
      <rect x="4" y="4" width="112" height="68" rx="6" fill="#fefce8" stroke="#ca8a04" stroke-width="2"/>
      <line x1="10" y1="66" x2="110" y2="10" stroke="#ca8a04" stroke-width="1.6"/>
      <line x1="22" y1="22" x2="46" y2="22" stroke="#854d0e" stroke-width="2"/>
      <line x1="22" y1="29" x2="46" y2="29" stroke="#854d0e" stroke-width="1.8" stroke-dasharray="5 3"/>
      <line x1="74" y1="47" x2="98" y2="47" stroke="#854d0e" stroke-width="2"/>
      <line x1="74" y1="54" x2="98" y2="54" stroke="#854d0e" stroke-width="1.8" stroke-dasharray="5 3"/>
    `,
    ports: [
      { id: 'VIN+', label: 'VIN+', side: 'left', offset: 0.3, electricalType: 'power_pos' },
      { id: 'VIN-', label: 'VIN-', side: 'left', offset: 0.7, electricalType: 'power_neg' },
      { id: 'VOUT+', label: '+12V', side: 'right', offset: 0.3, electricalType: 'power_pos' },
      { id: 'VOUT-', label: 'GND', side: 'right', offset: 0.7, electricalType: 'power_neg' },
    ],
  },
  {
    id: 'controller_ipc',
    name: '主控工控机 (IPC)',
    defaultTagPrefix: 'U',
    category: '机器人系统',
    domain: 'robotics-harness',
    standard: 'CUSTOM',
    width: 146,
    height: 112,
    accent: '#2563eb',
    defaultSpec: 'x86 + ROS2 + CANopen',
    svgBody: `
      <rect x="4" y="4" width="138" height="104" rx="8" fill="#eff6ff" stroke="#2563eb" stroke-width="2"/>
      <rect x="16" y="16" width="114" height="22" rx="4" fill="#dbeafe"/>
      <text x="73" y="31" text-anchor="middle" font-size="11" font-weight="700" fill="#1e40af">IPC / CONTROLLER</text>
    `,
    ports: [
      { id: 'PWR+', label: '12V', side: 'left', offset: 0.3, electricalType: 'power_pos' },
      { id: 'PWR-', label: 'GND', side: 'left', offset: 0.7, electricalType: 'power_neg' },
      { id: 'CAN_H', label: 'CAN_H', side: 'right', offset: 0.32, electricalType: 'can_h' },
      { id: 'CAN_L', label: 'CAN_L', side: 'right', offset: 0.62, electricalType: 'can_l' },
      {
        id: 'SHD',
        label: 'SHD',
        side: 'right',
        offset: 0.85,
        electricalType: 'shield',
        optional: true,
      },
    ],
  },
  {
    id: 'servo_driver',
    name: '伺服驱动器',
    defaultTagPrefix: 'DRV',
    category: '机器人系统',
    domain: 'robotics-harness',
    standard: 'CUSTOM',
    width: 132,
    height: 112,
    accent: '#7c3aed',
    defaultSpec: '24V 20A CANopen',
    svgBody: `
      <rect x="4" y="4" width="124" height="104" rx="8" fill="#f5f3ff" stroke="#7c3aed" stroke-width="2"/>
      <rect x="14" y="14" width="104" height="20" rx="4" fill="#ede9fe"/>
      <text x="66" y="28" text-anchor="middle" font-size="11" font-weight="700" fill="#5b21b6">SERVO DRV</text>
    `,
    ports: [
      { id: 'DC+', label: 'DC+', side: 'left', offset: 0.2, electricalType: 'power_pos' },
      { id: 'DC-', label: 'DC-', side: 'left', offset: 0.42, electricalType: 'power_neg' },
      { id: 'CAN_H', label: 'CAN_H', side: 'left', offset: 0.68, electricalType: 'can_h' },
      { id: 'CAN_L', label: 'CAN_L', side: 'left', offset: 0.86, electricalType: 'can_l' },
      { id: 'U', label: 'U', side: 'right', offset: 0.25, electricalType: 'ac_phase' },
      { id: 'V', label: 'V', side: 'right', offset: 0.5, electricalType: 'ac_phase' },
      { id: 'W', label: 'W', side: 'right', offset: 0.75, electricalType: 'ac_phase' },
    ],
  },
  {
    id: 'bldc_motor',
    name: '无刷伺服电机',
    defaultTagPrefix: 'M',
    category: '机器人系统',
    domain: 'robotics-harness',
    standard: 'IEC 60617',
    width: 96,
    height: 92,
    accent: '#0891b2',
    defaultSpec: '400W 24V BLDC',
    svgBody: `
      <rect x="4" y="4" width="88" height="84" rx="8" fill="#ecfeff" stroke="#0891b2" stroke-width="1.8"/>
      <circle cx="48" cy="46" r="26" fill="#ffffff" stroke="#0891b2" stroke-width="2.4"/>
      <text x="48" y="53" text-anchor="middle" font-size="22" font-weight="700" fill="#0e7490">M</text>
    `,
    ports: [
      { id: 'U', label: 'U', side: 'left', offset: 0.25, electricalType: 'ac_phase' },
      { id: 'V', label: 'V', side: 'left', offset: 0.5, electricalType: 'ac_phase' },
      { id: 'W', label: 'W', side: 'left', offset: 0.75, electricalType: 'ac_phase' },
    ],
  },
  {
    id: 'can_terminator',
    name: 'CAN 120Ω 终端电阻',
    defaultTagPrefix: 'RT',
    category: '机器人系统',
    domain: 'robotics-harness',
    standard: 'IEC 60617',
    width: 92,
    height: 64,
    accent: '#7c3aed',
    defaultSpec: '120Ω 0.25W',
    svgBody: `
      <rect x="4" y="4" width="84" height="56" rx="6" fill="#f5f3ff" stroke="#7c3aed" stroke-width="1.8"/>
      <rect x="26" y="20" width="40" height="24" fill="#ffffff" stroke="#6d28d9" stroke-width="2"/>
      <text x="46" y="36" text-anchor="middle" font-size="11" font-weight="700" fill="#5b21b6">120Ω</text>
    `,
    ports: [
      { id: 'H', label: 'H', side: 'left', offset: 0.35, electricalType: 'can_h' },
      { id: 'L', label: 'L', side: 'left', offset: 0.65, electricalType: 'can_l' },
    ],
  },
  // ---- Additional 10kV Secondary / GB/T 4728 Symbols ----
  {
    id: 'breaker_qf',
    name: '断路器 (QF)',
    defaultTagPrefix: 'QF',
    category: '电力一次设备',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    width: 92,
    height: 80,
    accent: '#b91c1c',
    defaultSpec: 'VS1-12/1250-31.5',
    svgBody: `
      <line x1="46" y1="0" x2="46" y2="22" stroke="#0f172a" stroke-width="2.2"/>
      <line x1="46" y1="56" x2="46" y2="80" stroke="#0f172a" stroke-width="2.2"/>
      <line x1="46" y1="56" x2="30" y2="24" stroke="#b91c1c" stroke-width="2.4"/>
      <line x1="40" y1="18" x2="52" y2="26" stroke="#b91c1c" stroke-width="2"/>
      <line x1="52" y1="18" x2="40" y2="26" stroke="#b91c1c" stroke-width="2"/>
      <line x1="39" y1="40" x2="71" y2="40" stroke="#64748b" stroke-width="1.3" stroke-dasharray="3 3"/>
      <line x1="76" y1="28" x2="92" y2="28" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="76" y1="52" x2="92" y2="52" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="76" y1="52" x2="67" y2="31" stroke="#b91c1c" stroke-width="1.9"/>
      <circle cx="76" cy="28" r="1.8" fill="#fff" stroke="#0f172a" stroke-width="1.4"/>
      <circle cx="76" cy="52" r="1.8" fill="#fff" stroke="#0f172a" stroke-width="1.4"/>
    `,
    ports: [
      {
        id: '1',
        label: '1',
        side: 'top',
        offset: 0.5,
        electricalType: 'ac_phase',
        voltage: '10kV',
      },
      {
        id: '2',
        label: '2',
        side: 'bottom',
        offset: 0.5,
        electricalType: 'ac_phase',
        voltage: '10kV',
      },
      {
        id: 'AUX1',
        label: '13',
        side: 'right',
        offset: 0.35,
        electricalType: 'contact_no',
        optional: true,
      },
      {
        id: 'AUX2',
        label: '14',
        side: 'right',
        offset: 0.65,
        electricalType: 'contact_no',
        optional: true,
      },
    ],
  },
  {
    id: 'disconnector_qs',
    name: '隔离开关 (QS)',
    defaultTagPrefix: 'QS',
    category: '电力一次设备',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    width: 92,
    height: 76,
    accent: '#9a3412',
    defaultSpec: 'GN19-12/1250',
    svgBody: `
      <line x1="46" y1="6" x2="46" y2="22" stroke="#0f172a" stroke-width="2.2"/>
      <line x1="40" y1="22" x2="52" y2="22" stroke="#0f172a" stroke-width="2.2"/>
      <line x1="46" y1="54" x2="46" y2="70" stroke="#0f172a" stroke-width="2.2"/>
      <line x1="46" y1="54" x2="32" y2="25" stroke="#9a3412" stroke-width="2.4"/>
    `,
    ports: [
      { id: '1', label: '1', side: 'top', offset: 0.5, electricalType: 'ac_phase' },
      { id: '2', label: '2', side: 'bottom', offset: 0.5, electricalType: 'ac_phase' },
    ],
  },
  {
    id: 'vt_secondary',
    name: '电压互感器 (PT/VT)',
    defaultTagPrefix: 'TV',
    category: '测量与保护',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    width: 112,
    height: 82,
    accent: '#0284c7',
    defaultSpec: 'JDZX10-10 10/0.1kV',
    svgBody: `
      <circle cx="42" cy="41" r="16" fill="none" stroke="#0284c7" stroke-width="2.2"/>
      <circle cx="62" cy="41" r="16" fill="none" stroke="#0369a1" stroke-width="2.2"/>
    `,
    ports: [
      {
        id: 'a',
        label: 'a',
        side: 'right',
        offset: 0.3,
        electricalType: 'vt_sec',
        voltage: '100V',
      },
      { id: 'n', label: 'n', side: 'right', offset: 0.7, electricalType: 'vt_sec', voltage: '0V' },
      {
        id: 'A',
        label: 'A',
        side: 'left',
        offset: 0.5,
        electricalType: 'ac_phase',
        voltage: '10kV',
        optional: true,
      },
    ],
  },
  {
    id: 'protection_relay',
    name: '微机保护装置',
    defaultTagPrefix: 'PR',
    category: '测量与保护',
    domain: 'power-secondary',
    standard: 'CUSTOM',
    width: 146,
    height: 120,
    accent: '#0f172a',
    defaultSpec: 'PCS-9611 线路保护',
    svgBody: `
      <rect x="4" y="4" width="138" height="112" rx="8" fill="#f8fafc" stroke="#0f172a" stroke-width="2"/>
      <rect x="16" y="14" width="114" height="24" rx="4" fill="#0f172a"/>
      <text x="73" y="30" text-anchor="middle" font-size="11" font-weight="700" fill="#38bdf8">PROTECTION IED</text>
      <text x="73" y="68" text-anchor="middle" font-size="10" fill="#475569">保护 / 测控 / 通讯</text>
    `,
    ports: [
      {
        id: 'PWR+',
        label: '+KM',
        side: 'top',
        offset: 0.35,
        electricalType: 'power_pos',
        voltage: 'DC220V',
      },
      {
        id: 'PWR-',
        label: '-KM',
        side: 'top',
        offset: 0.65,
        electricalType: 'power_neg',
        voltage: 'DC220V',
      },
      { id: 'IA', label: 'IA', side: 'left', offset: 0.3, electricalType: 'ct_s1', optional: true },
      {
        id: 'IN',
        label: 'IN',
        side: 'left',
        offset: 0.55,
        electricalType: 'ct_s2',
        optional: true,
      },
      {
        id: 'UA',
        label: 'UA',
        side: 'left',
        offset: 0.8,
        electricalType: 'vt_sec',
        optional: true,
      },
      { id: 'TRIP1', label: 'TJ1', side: 'right', offset: 0.3, electricalType: 'contact_no' },
      { id: 'TRIP2', label: 'TJ2', side: 'right', offset: 0.55, electricalType: 'contact_no' },
      {
        id: 'RS485',
        label: '485',
        side: 'right',
        offset: 0.8,
        electricalType: 'rs485',
        optional: true,
      },
    ],
  },
  {
    id: 'fuse_fu',
    name: '熔断器 (FU)',
    defaultTagPrefix: 'FU',
    category: '电源与配电',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    width: 84,
    height: 60,
    accent: '#dc2626',
    defaultSpec: 'RT18-32 4A',
    svgBody: `
      <line x1="42" y1="4" x2="42" y2="56" stroke="#0f172a" stroke-width="1.8"/>
      <rect x="33" y="16" width="18" height="28" fill="#fef2f2" stroke="#dc2626" stroke-width="2"/>
    `,
    ports: [
      { id: '1', label: '1', side: 'top', offset: 0.5, electricalType: 'generic' },
      { id: '2', label: '2', side: 'bottom', offset: 0.5, electricalType: 'generic' },
    ],
  },
  {
    id: 'selector_switch',
    name: '转换开关 (SA)',
    defaultTagPrefix: 'SA',
    category: '主令电器',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    width: 96,
    height: 76,
    accent: '#475569',
    defaultSpec: 'LW5-16/YH3',
    svgBody: `
      <circle cx="48" cy="38" r="18" fill="#ffffff" stroke="#334155" stroke-width="2"/>
      <line x1="36" y1="50" x2="60" y2="26" stroke="#0f172a" stroke-width="2.6"/>
      <text x="20" y="22" font-size="9" fill="#475569">就地</text>
      <text x="64" y="22" font-size="9" fill="#475569">远方</text>
    `,
    ports: [
      { id: 'COM', label: '1', side: 'top', offset: 0.5, electricalType: 'terminal' },
      { id: 'LOC', label: '2', side: 'bottom', offset: 0.3, electricalType: 'contact_no' },
      {
        id: 'REM',
        label: '4',
        side: 'bottom',
        offset: 0.7,
        electricalType: 'contact_no',
        optional: true,
      },
    ],
  },
  // ---- Additional Robotics / Harness Symbols ----
  {
    id: 'connector_6pin',
    name: '6Pin 接插件/航插',
    defaultTagPrefix: 'J',
    category: '机器人系统',
    domain: 'robotics-harness',
    standard: 'CUSTOM',
    width: 108,
    height: 112,
    accent: '#0f766e',
    defaultSpec: 'M12 / GX16-6P',
    svgBody: `
      <rect x="8" y="4" width="92" height="104" rx="8" fill="#f0fdfa" stroke="#0f766e" stroke-width="2"/>
      <text x="54" y="22" text-anchor="middle" font-size="10" font-weight="700" fill="#115e59">CONNECTOR</text>
      <circle cx="40" cy="44" r="4" fill="#fff" stroke="#0f766e" stroke-width="1.5"/>
      <circle cx="68" cy="44" r="4" fill="#fff" stroke="#0f766e" stroke-width="1.5"/>
      <circle cx="40" cy="64" r="4" fill="#fff" stroke="#0f766e" stroke-width="1.5"/>
      <circle cx="68" cy="64" r="4" fill="#fff" stroke="#0f766e" stroke-width="1.5"/>
      <circle cx="40" cy="84" r="4" fill="#fff" stroke="#0f766e" stroke-width="1.5"/>
      <circle cx="68" cy="84" r="4" fill="#fff" stroke="#0f766e" stroke-width="1.5"/>
    `,
    ports: [
      { id: 'P1', label: '1', side: 'left', offset: 0.22, electricalType: 'terminal' },
      { id: 'P2', label: '2', side: 'left', offset: 0.5, electricalType: 'terminal' },
      { id: 'P3', label: '3', side: 'left', offset: 0.78, electricalType: 'terminal' },
      { id: 'P4', label: '4', side: 'right', offset: 0.22, electricalType: 'terminal' },
      { id: 'P5', label: '5', side: 'right', offset: 0.5, electricalType: 'terminal' },
      { id: 'P6', label: '6', side: 'right', offset: 0.78, electricalType: 'terminal' },
    ],
  },
  {
    id: 'encoder_enc',
    name: '光电/磁编码器',
    defaultTagPrefix: 'ENC',
    category: '机器人系统',
    domain: 'robotics-harness',
    standard: 'CUSTOM',
    width: 108,
    height: 82,
    accent: '#0284c7',
    defaultSpec: '17-bit BiSS-C / ABZ',
    svgBody: `
      <rect x="4" y="4" width="100" height="74" rx="8" fill="#f0f9ff" stroke="#0284c7" stroke-width="1.8"/>
      <circle cx="54" cy="41" r="22" fill="#ffffff" stroke="#0284c7" stroke-width="2" stroke-dasharray="5 3"/>
      <text x="54" y="45" text-anchor="middle" font-size="11" font-weight="700" fill="#0369a1">ENC</text>
    `,
    ports: [
      {
        id: 'VCC',
        label: '5V',
        side: 'left',
        offset: 0.25,
        electricalType: 'power_pos',
        voltage: '5V',
      },
      {
        id: 'GND',
        label: 'GND',
        side: 'left',
        offset: 0.5,
        electricalType: 'power_neg',
        voltage: '0V',
      },
      { id: 'DATA', label: 'SIG', side: 'left', offset: 0.75, electricalType: 'signal_io' },
    ],
  },
  {
    id: 'lidar_sensor',
    name: '激光雷达 / 相机',
    defaultTagPrefix: 'SEN',
    category: '机器人系统',
    domain: 'robotics-harness',
    standard: 'CUSTOM',
    width: 118,
    height: 82,
    accent: '#0ea5e9',
    defaultSpec: '24V + Ethernet',
    svgBody: `
      <rect x="4" y="4" width="110" height="74" rx="10" fill="#ecfeff" stroke="#0ea5e9" stroke-width="2"/>
      <circle cx="42" cy="41" r="16" fill="#0f172a"/>
      <circle cx="42" cy="41" r="6" fill="#38bdf8"/>
      <text x="84" y="45" text-anchor="middle" font-size="11" font-weight="700" fill="#0369a1">LiDAR</text>
    `,
    ports: [
      {
        id: 'PWR+',
        label: '24V',
        side: 'left',
        offset: 0.28,
        electricalType: 'power_pos',
        voltage: '24V',
      },
      {
        id: 'PWR-',
        label: 'GND',
        side: 'left',
        offset: 0.55,
        electricalType: 'power_neg',
        voltage: '0V',
      },
      { id: 'ETH', label: 'ETH', side: 'left', offset: 0.82, electricalType: 'ethercat' },
    ],
  },
  {
    id: 'can_hub',
    name: 'CAN 分线盒 (HUB)',
    defaultTagPrefix: 'HUB',
    category: '机器人系统',
    domain: 'robotics-harness',
    standard: 'CUSTOM',
    width: 120,
    height: 92,
    accent: '#7c3aed',
    defaultSpec: '4路隔离 CAN HUB',
    svgBody: `
      <rect x="4" y="4" width="112" height="84" rx="8" fill="#faf5ff" stroke="#7c3aed" stroke-width="2"/>
      <text x="60" y="34" text-anchor="middle" font-size="12" font-weight="700" fill="#6d28d9">CAN HUB</text>
      <text x="60" y="54" text-anchor="middle" font-size="10" fill="#7c3aed">H / L 分支</text>
    `,
    ports: [
      { id: 'IN_H', label: 'IH', side: 'left', offset: 0.35, electricalType: 'can_h' },
      { id: 'IN_L', label: 'IL', side: 'left', offset: 0.65, electricalType: 'can_l' },
      { id: 'O1_H', label: '1H', side: 'right', offset: 0.2, electricalType: 'can_h' },
      { id: 'O1_L', label: '1L', side: 'right', offset: 0.4, electricalType: 'can_l' },
      {
        id: 'O2_H',
        label: '2H',
        side: 'right',
        offset: 0.65,
        electricalType: 'can_h',
        optional: true,
      },
      {
        id: 'O2_L',
        label: '2L',
        side: 'right',
        offset: 0.85,
        electricalType: 'can_l',
        optional: true,
      },
    ],
  },
  {
    id: 'pdu_box',
    name: '电源分配盒 (PDU)',
    defaultTagPrefix: 'PDU',
    category: '机器人系统',
    domain: 'robotics-harness',
    standard: 'CUSTOM',
    width: 128,
    height: 100,
    accent: '#dc2626',
    defaultSpec: '24V 60A 4路保险',
    svgBody: `
      <rect x="4" y="4" width="120" height="92" rx="8" fill="#fef2f2" stroke="#dc2626" stroke-width="2"/>
      <rect x="16" y="14" width="96" height="22" rx="4" fill="#fee2e2"/>
      <text x="64" y="29" text-anchor="middle" font-size="11" font-weight="700" fill="#991b1b">PDU 24V</text>
      <text x="64" y="64" text-anchor="middle" font-size="10" fill="#b91c1c">分路配电 + 熔断</text>
    `,
    ports: [
      {
        id: 'IN+',
        label: 'IN+',
        side: 'left',
        offset: 0.3,
        electricalType: 'power_pos',
        voltage: '24V',
      },
      {
        id: 'IN-',
        label: 'IN-',
        side: 'left',
        offset: 0.7,
        electricalType: 'power_neg',
        voltage: '0V',
      },
      { id: 'CH1+', label: 'C1+', side: 'right', offset: 0.2, electricalType: 'power_pos' },
      { id: 'CH1-', label: 'C1-', side: 'right', offset: 0.4, electricalType: 'power_neg' },
      {
        id: 'CH2+',
        label: 'C2+',
        side: 'right',
        offset: 0.65,
        electricalType: 'power_pos',
        optional: true,
      },
      {
        id: 'CH2-',
        label: 'C2-',
        side: 'right',
        offset: 0.85,
        electricalType: 'power_neg',
        optional: true,
      },
    ],
  },

  // ---- Cabinet annotation and wiring primitives ----
  {
    id: 'functional_module',
    name: '通用功能模块/测控装置',
    defaultTagPrefix: 'U',
    category: '柜内通用图元',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    standardReference: 'GB/T 4728 功能单元通用符号',
    usage: '绘制测控、保护、I/O 等装置的外形与端口，端口可在编辑器中继续增删改。',
    keywords: ['功能模块', '测控装置', 'IO', '通用模块'],
    itemKind: 'electrical',
    width: 220,
    height: 160,
    accent: '#2563eb',
    defaultSpec: '通用功能模块',
    svgBody: `
      <rect x="3.5" y="3.5" width="213" height="153" rx="6" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.25"/>
      <path d="M9.5 3.5H210.5Q216.5 3.5 216.5 9.5V38H3.5V9.5Q3.5 3.5 9.5 3.5Z" fill="#f1f5f9"/>
      <line x1="3.5" y1="38" x2="216.5" y2="38" stroke="#e2e8f0" stroke-width="1"/>
      <text x="110" y="25" text-anchor="middle" font-size="12" font-weight="600" fill="#334155">功能模块 / FUNCTION</text>
      <text x="110" y="78" text-anchor="middle" font-size="11" fill="#64748b">测量 · 控制 · 信号处理</text>
      <line x1="54" y1="96" x2="166" y2="96" stroke="#cbd5e1" stroke-width="1"/>
      <text x="110" y="118" text-anchor="middle" font-size="10" fill="#64748b">可编辑端口</text>
    `,
    ports: [
      { id: '1', label: '1', side: 'left', offset: 0.14, electricalType: 'power_pos' },
      { id: '2', label: '2', side: 'left', offset: 0.25, electricalType: 'power_neg' },
      { id: '3', label: '3', side: 'left', offset: 0.36, electricalType: 'signal_io' },
      { id: '4', label: '4', side: 'left', offset: 0.47, electricalType: 'signal_io' },
      { id: '5', label: '5', side: 'left', offset: 0.58, electricalType: 'terminal' },
      { id: '6', label: '6', side: 'left', offset: 0.69, electricalType: 'generic' },
      { id: '7', label: '7', side: 'left', offset: 0.8, electricalType: 'rs485' },
      { id: '8', label: '8', side: 'left', offset: 0.91, electricalType: 'ground' },
      { id: '9', label: '9', side: 'right', offset: 0.14, electricalType: 'contact_no' },
      { id: '10', label: '10', side: 'right', offset: 0.25, electricalType: 'contact_nc' },
      { id: '11', label: '11', side: 'right', offset: 0.36, electricalType: 'signal_io' },
      { id: '12', label: '12', side: 'right', offset: 0.47, electricalType: 'signal_io' },
      { id: '13', label: '13', side: 'right', offset: 0.58, electricalType: 'terminal' },
      { id: '14', label: '14', side: 'right', offset: 0.69, electricalType: 'can_h' },
      { id: '15', label: '15', side: 'right', offset: 0.8, electricalType: 'can_l' },
      {
        id: '16',
        label: '16',
        side: 'right',
        offset: 0.91,
        electricalType: 'shield',
        optional: true,
      },
    ],
  },
  {
    id: 'generic_component',
    name: '通用可配置元件',
    defaultTagPrefix: 'CU',
    category: '柜内通用图元',
    domain: 'power-secondary',
    standard: 'CUSTOM',
    standardReference: '用户自定义功能单元 / Custom functional unit',
    usage: '自定义元件名称、长宽以及上、下、左、右四边端口数量、名称和位置。',
    keywords: ['通用元件', '自定义元件', '可配置端口', '伺服', '模块', 'custom component'],
    itemKind: 'electrical',
    width: 220,
    height: 160,
    accent: '#475569',
    defaultSpec: 'CUSTOM COMPONENT',
    svgBody: `
      <rect x="3.5" y="3.5" width="213" height="153" rx="6" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.25"/>
      <path d="M9.5 3.5H210.5Q216.5 3.5 216.5 9.5V34H3.5V9.5Q3.5 3.5 9.5 3.5Z" fill="#f1f5f9"/>
      <line x1="3.5" y1="34" x2="216.5" y2="34" stroke="#e2e8f0" stroke-width="1"/>
      <text x="110" y="23" text-anchor="middle" font-size="12" font-weight="600" fill="#334155">CUSTOM COMPONENT</text>
    `,
    ports: [
      { id: 'L1', label: 'IN1', side: 'left', offset: 0.3, electricalType: 'signal_io' },
      { id: 'L2', label: 'IN2', side: 'left', offset: 0.7, electricalType: 'signal_io' },
      { id: 'R1', label: 'OUT1', side: 'right', offset: 0.3, electricalType: 'signal_io' },
      { id: 'R2', label: 'OUT2', side: 'right', offset: 0.7, electricalType: 'signal_io' },
      { id: 'T1', label: 'TOP', side: 'top', offset: 0.5, electricalType: 'generic' },
      { id: 'B1', label: 'BOTTOM', side: 'bottom', offset: 0.5, electricalType: 'generic' },
    ],
  },
  {
    id: 'terminal_strip',
    name: 'DIN 导轨端子排',
    defaultTagPrefix: 'X',
    category: '柜内通用图元',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    standardReference: 'GB/T 4728 端子与连接符号',
    usage: '绘制四位直通端子排，内侧连接柜内设备，外侧连接柜外电缆。',
    keywords: ['端子排', 'DIN导轨', '直通端子', 'X端子'],
    itemKind: 'electrical',
    width: 140,
    height: 180,
    accent: '#475569',
    defaultSpec: 'UK-2.5N 四位直通',
    svgBody: `
      <rect x="4.5" y="3.5" width="131" height="173" rx="5" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.25"/>
      <rect x="10.5" y="9.5" width="119" height="19" rx="2" fill="#f1f5f9"/>
      <text x="70" y="23" text-anchor="middle" font-size="10" font-weight="700" fill="#334155">DIN TERMINALS</text>
      <line x1="10.5" y1="31.5" x2="129.5" y2="31.5" stroke="#e2e8f0"/>
      <line x1="10.5" y1="73" x2="129.5" y2="73" stroke="#e2e8f0"/>
      <line x1="10.5" y1="114" x2="129.5" y2="114" stroke="#e2e8f0"/>
      <line x1="10.5" y1="155" x2="129.5" y2="155" stroke="#e2e8f0"/>
      <g fill="#ffffff" stroke="#64748b" stroke-width="1.25">
        <circle cx="42" cy="52" r="7"/><circle cx="98" cy="52" r="7"/>
        <circle cx="42" cy="93" r="7"/><circle cx="98" cy="93" r="7"/>
        <circle cx="42" cy="134" r="7"/><circle cx="98" cy="134" r="7"/>
        <circle cx="42" cy="165" r="7"/><circle cx="98" cy="165" r="7"/>
      </g>
      <g stroke="#94a3b8" stroke-width="1.25">
        <line x1="49" y1="52" x2="91" y2="52"/><line x1="49" y1="93" x2="91" y2="93"/>
        <line x1="49" y1="134" x2="91" y2="134"/>
        <line x1="49" y1="165" x2="91" y2="165"/>
      </g>
      <g font-size="9" fill="#475569" text-anchor="middle">
        <text x="70" y="48">1</text><text x="70" y="89">2</text><text x="70" y="130">3</text><text x="70" y="161">4</text>
      </g>
    `,
    ports: [
      {
        id: '1L',
        label: '1',
        pinNumber: '1',
        side: 'left',
        offset: 52 / 180,
        electricalType: 'terminal',
        terminalKind: 'feed_through',
        terminalSide: 'internal',
      },
      {
        id: '1R',
        label: '1',
        pinNumber: '1',
        side: 'right',
        offset: 52 / 180,
        electricalType: 'terminal',
        terminalKind: 'feed_through',
        terminalSide: 'external',
      },
      {
        id: '2L',
        label: '2',
        pinNumber: '2',
        side: 'left',
        offset: 93 / 180,
        electricalType: 'terminal',
        terminalKind: 'feed_through',
        terminalSide: 'internal',
      },
      {
        id: '2R',
        label: '2',
        pinNumber: '2',
        side: 'right',
        offset: 93 / 180,
        electricalType: 'terminal',
        terminalKind: 'feed_through',
        terminalSide: 'external',
      },
      {
        id: '3L',
        label: '3',
        pinNumber: '3',
        side: 'left',
        offset: 134 / 180,
        electricalType: 'terminal',
        terminalKind: 'feed_through',
        terminalSide: 'internal',
      },
      {
        id: '3R',
        label: '3',
        pinNumber: '3',
        side: 'right',
        offset: 134 / 180,
        electricalType: 'terminal',
        terminalKind: 'feed_through',
        terminalSide: 'external',
      },
      {
        id: '4L',
        label: '4',
        pinNumber: '4',
        side: 'left',
        offset: 165 / 180,
        electricalType: 'terminal',
        terminalKind: 'feed_through',
        terminalSide: 'internal',
      },
      {
        id: '4R',
        label: '4',
        pinNumber: '4',
        side: 'right',
        offset: 165 / 180,
        electricalType: 'terminal',
        terminalKind: 'feed_through',
        terminalSide: 'external',
      },
    ],
  },
  {
    id: 'group_box',
    name: '功能分组框',
    defaultTagPrefix: 'GROUP',
    category: '柜内通用图元',
    domain: 'power-secondary',
    standard: 'CUSTOM',
    usage: '用虚线框标识柜内功能分区，不参与电气网络与 ERC。',
    keywords: ['分组', '功能框', '虚线框', '柜内分区'],
    itemKind: 'annotation',
    width: 320,
    height: 180,
    accent: '#64748b',
    svgBody: `
      <rect x="3.5" y="3.5" width="313" height="173" rx="5" fill="#ffffff" fill-opacity="0.55" stroke="#94a3b8" stroke-width="1.25" stroke-dasharray="6 5"/>
      <path d="M3.5 8.5a5 5 0 0 1 5-5h303a5 5 0 0 1 5 5v25H3.5Z" fill="#f1f5f9" fill-opacity="0.9"/>
      <line x1="3.5" y1="33.5" x2="316.5" y2="33.5" stroke="#cbd5e1" stroke-width="1"/>
      <text x="16" y="23" font-size="11.5" font-weight="600" fill="#475569">功能分组 / GROUP</text>
    `,
    ports: [],
  },
  {
    id: 'cross_sheet_reference',
    name: '跨图引用箭头',
    defaultTagPrefix: 'REF',
    category: '柜内通用图元',
    domain: 'power-secondary',
    standard: 'CUSTOM',
    usage: '指示接线或逻辑连接到其他图纸，箭头内可填写目标图号。',
    keywords: ['跨图', '引用', '图纸引用', '旗形'],
    itemKind: 'annotation',
    width: 150,
    height: 54,
    accent: '#0284c7',
    svgBody: `
      <path d="M5.5 7.5h112l26 20-26 20h-112Z" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.25"/>
      <text x="20" y="33" font-size="12" font-weight="600" fill="#475569">至：</text>
      <line x1="54" y1="38" x2="130" y2="38" stroke="#cbd5e1" stroke-width="1"/>
    `,
    ports: [],
  },
  {
    id: 'power_bus',
    name: '交流电源母线/干线',
    defaultTagPrefix: 'WB',
    category: '电源与配电',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    standardReference: 'GB/T 4728 母线符号',
    usage: '表示柜内交流电源分配干线，底部等距引出各相线与中性线。',
    keywords: ['电源母线', '干线', 'L1', 'L2', 'L3', 'N'],
    itemKind: 'electrical',
    width: 260,
    height: 60,
    accent: '#b45309',
    defaultSpec: 'AC220/380V',
    svgBody: `
      <line x1="12" y1="25" x2="248" y2="25" stroke="#b45309" stroke-width="2.5"/>
      <g font-size="10.5" font-weight="600" fill="#92400e" text-anchor="middle">
        <text x="22" y="47">N</text><text x="65" y="47">L1</text><text x="108" y="47">L2</text>
        <text x="151" y="47">L3</text><text x="195" y="47">N</text><text x="238" y="47">PE</text>
      </g>
    `,
    ports: [
      {
        id: 'N',
        label: 'N',
        side: 'bottom',
        offset: 1 / 12,
        electricalType: 'ac_neutral',
        voltage: 'AC220V',
      },
      {
        id: 'L1',
        label: 'L1',
        side: 'bottom',
        offset: 3 / 12,
        electricalType: 'ac_phase',
        voltage: 'AC220V',
      },
      {
        id: 'L2',
        label: 'L2',
        side: 'bottom',
        offset: 5 / 12,
        electricalType: 'ac_phase',
        voltage: 'AC220V',
      },
      {
        id: 'L3',
        label: 'L3',
        side: 'bottom',
        offset: 7 / 12,
        electricalType: 'ac_phase',
        voltage: 'AC220V',
      },
      {
        id: 'N2',
        label: 'N',
        side: 'bottom',
        offset: 9 / 12,
        electricalType: 'ac_neutral',
        voltage: 'AC220V',
      },
      {
        id: 'PE',
        label: 'PE',
        side: 'bottom',
        offset: 11 / 12,
        electricalType: 'ground',
        voltage: 'PE',
      },
    ],
  },
  {
    id: VERTICAL_BUSBAR_SYMBOL_ID,
    name: 'L/N 竖直母线',
    defaultTagPrefix: 'BUS',
    category: '电源与配电',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    standardReference: 'GB/T 4728 母线符号',
    usage:
      '一根到底的 L/N 竖直母线：L1 与 N 两根导体贯通上下，上下端可续接，右侧成对抽头就近接入各支路。',
    keywords: ['母线', '竖直母线', '竖母线', 'L/N', 'L1', 'N', '抽头', '配电'],
    itemKind: 'electrical',
    width: 104,
    height: 300,
    accent: '#111827',
    defaultSpec: 'AC220V',
    svgBody: `
      <g fill="none" stroke="#111827" stroke-width="1.8" stroke-linecap="round">
        <line x1="24" y1="0" x2="24" y2="300"/>
        <line x1="56" y1="0" x2="56" y2="300"/>
        <line x1="56" y1="62" x2="104" y2="62"/>
        <line x1="24" y1="82" x2="104" y2="82"/>
        <line x1="56" y1="122" x2="104" y2="122"/>
        <line x1="24" y1="142" x2="104" y2="142"/>
        <line x1="56" y1="182" x2="104" y2="182"/>
        <line x1="24" y1="202" x2="104" y2="202"/>
        <line x1="56" y1="242" x2="104" y2="242"/>
        <line x1="24" y1="262" x2="104" y2="262"/>
      </g>
      <g fill="#111827">
        <circle cx="56" cy="62" r="2.4"/><circle cx="24" cy="82" r="2.4"/>
        <circle cx="56" cy="122" r="2.4"/><circle cx="24" cy="142" r="2.4"/>
        <circle cx="56" cy="182" r="2.4"/><circle cx="24" cy="202" r="2.4"/>
        <circle cx="56" cy="242" r="2.4"/><circle cx="24" cy="262" r="2.4"/>
      </g>
    `,
    ports: [
      {
        id: 'L_IN',
        label: 'L1',
        side: 'top',
        offset: 56 / 104,
        electricalType: 'ac_phase',
        voltage: 'AC220V',
        optional: true,
      },
      {
        id: 'N_IN',
        label: 'N',
        side: 'top',
        offset: 24 / 104,
        electricalType: 'ac_neutral',
        voltage: 'AC220V',
        optional: true,
      },
      {
        id: 'L1',
        label: 'L1',
        side: 'right',
        offset: 62 / 300,
        electricalType: 'ac_phase',
        voltage: 'AC220V',
        optional: true,
      },
      {
        id: 'N1',
        label: 'N1',
        side: 'right',
        offset: 82 / 300,
        electricalType: 'ac_neutral',
        voltage: 'AC220V',
        optional: true,
      },
      {
        id: 'L2',
        label: 'L2',
        side: 'right',
        offset: 122 / 300,
        electricalType: 'ac_phase',
        voltage: 'AC220V',
        optional: true,
      },
      {
        id: 'N2',
        label: 'N2',
        side: 'right',
        offset: 142 / 300,
        electricalType: 'ac_neutral',
        voltage: 'AC220V',
        optional: true,
      },
      {
        id: 'L3',
        label: 'L3',
        side: 'right',
        offset: 182 / 300,
        electricalType: 'ac_phase',
        voltage: 'AC220V',
        optional: true,
      },
      {
        id: 'N3',
        label: 'N3',
        side: 'right',
        offset: 202 / 300,
        electricalType: 'ac_neutral',
        voltage: 'AC220V',
        optional: true,
      },
      {
        id: 'L4',
        label: 'L4',
        side: 'right',
        offset: 242 / 300,
        electricalType: 'ac_phase',
        voltage: 'AC220V',
        optional: true,
      },
      {
        id: 'N4',
        label: 'N4',
        side: 'right',
        offset: 262 / 300,
        electricalType: 'ac_neutral',
        voltage: 'AC220V',
        optional: true,
      },
      {
        id: 'L_OUT',
        label: 'L1',
        side: 'bottom',
        offset: 56 / 104,
        electricalType: 'ac_phase',
        voltage: 'AC220V',
        optional: true,
      },
      {
        id: 'N_OUT',
        label: 'N',
        side: 'bottom',
        offset: 24 / 104,
        electricalType: 'ac_neutral',
        voltage: 'AC220V',
        optional: true,
      },
    ],
  },

  // ---- Common cabinet electrical symbols / GB/T 4728 ----
  {
    id: 'contactor_coil',
    name: '接触器线圈 (KM)',
    defaultTagPrefix: 'KM',
    category: '开关与保护',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    standardReference: 'GB/T 4728 电磁线圈符号',
    usage: '表示交流接触器线圈，A1/A2 接控制电源。',
    keywords: ['接触器', '线圈', 'KM', 'A1', 'A2'],
    itemKind: 'electrical',
    width: 84,
    height: 68,
    accent: '#0f172a',
    defaultSpec: 'AC220V',
    svgBody: `
      <rect x="16" y="21" width="52" height="26" fill="#f8fafc" stroke="#0f172a" stroke-width="2"/>
      <line x1="42" y1="0" x2="42" y2="21" stroke="#0f172a" stroke-width="2"/>
      <line x1="42" y1="47" x2="42" y2="68" stroke="#0f172a" stroke-width="2"/>
      <text x="42" y="38.5" text-anchor="middle" font-size="12" font-weight="700" fill="#0f172a">KM</text>
    `,
    ports: [
      {
        id: 'A1',
        label: 'A1',
        side: 'top',
        offset: 0.5,
        electricalType: 'coil',
        voltage: 'AC220V',
      },
      {
        id: 'A2',
        label: 'A2',
        side: 'bottom',
        offset: 0.5,
        electricalType: 'coil',
        voltage: 'AC220V',
      },
    ],
  },
  {
    id: 'thermal_relay',
    name: '热继电器 (FR)',
    defaultTagPrefix: 'FR',
    category: '开关与保护',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    standardReference: 'GB/T 4728 热过载保护符号',
    usage: '表示热继电器，主回路串接于接触器后，辅助触点用于过载信号。',
    keywords: ['热继电器', '过载保护', 'FR'],
    itemKind: 'electrical',
    width: 100,
    height: 92,
    accent: '#dc2626',
    defaultSpec: 'LR2D 过载保护',
    svgBody: `
      <line x1="0" y1="27.6" x2="32" y2="27.6" stroke="#0f172a" stroke-width="2"/>
      <polyline points="32,27.6 32,21 44,21 44,34.2 56,34.2 56,21 68,21 68,27.6" fill="none" stroke="#b91c1c" stroke-width="2" stroke-linejoin="miter"/>
      <line x1="68" y1="27.6" x2="100" y2="27.6" stroke="#0f172a" stroke-width="2"/>
      <line x1="0" y1="64.4" x2="32" y2="64.4" stroke="#0f172a" stroke-width="2"/>
      <polyline points="32,64.4 32,57.8 44,57.8 44,71 56,71 56,57.8 68,57.8 68,64.4" fill="none" stroke="#b91c1c" stroke-width="2" stroke-linejoin="miter"/>
      <line x1="68" y1="64.4" x2="100" y2="64.4" stroke="#0f172a" stroke-width="2"/>
      <polyline points="30,0 30,10 42,10" fill="none" stroke="#0f172a" stroke-width="1.6"/>
      <polyline points="70,0 70,10 58,10 58,15" fill="none" stroke="#0f172a" stroke-width="1.6"/>
      <line x1="42" y1="10" x2="60" y2="13" stroke="#b91c1c" stroke-width="1.8"/>
      <line x1="50" y1="12" x2="50" y2="57.8" stroke="#991b1b" stroke-width="1.2" stroke-dasharray="3 2"/>
      <text x="50" y="86" text-anchor="middle" font-size="9" font-weight="700" fill="#991b1b">FR</text>
    `,
    ports: [
      { id: 'L1', label: '1/L1', side: 'left', offset: 0.3, electricalType: 'ac_phase' },
      { id: 'L2', label: '3/L2', side: 'left', offset: 0.7, electricalType: 'ac_phase' },
      { id: 'T1', label: '2/T1', side: 'right', offset: 0.3, electricalType: 'ac_phase' },
      { id: 'T2', label: '4/T2', side: 'right', offset: 0.7, electricalType: 'ac_phase' },
      { id: '95', label: '95', side: 'top', offset: 0.3, electricalType: 'contact_nc' },
      { id: '96', label: '96', side: 'top', offset: 0.7, electricalType: 'contact_nc' },
    ],
  },
  {
    id: 'time_relay',
    name: '时间继电器 (KT)',
    defaultTagPrefix: 'KT',
    category: '开关与保护',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    standardReference: 'GB/T 4728 延时动作符号',
    usage: '表示通电或断电延时继电器，用于控制回路时序联锁。',
    keywords: ['时间继电器', '延时', 'KT', '定时'],
    itemKind: 'electrical',
    width: 96,
    height: 76,
    accent: '#7c3aed',
    defaultSpec: 'ST3P 0-60s',
    svgBody: `
      <line x1="28.8" y1="0" x2="28.8" y2="22" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="67.2" y1="0" x2="67.2" y2="22" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="0" y1="38" x2="16" y2="38" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="80" y1="38" x2="96" y2="38" stroke="#0f172a" stroke-width="1.8"/>
      <rect x="16" y="22" width="64" height="32" fill="#ffffff" stroke="#5b21b6" stroke-width="2"/>
      <line x1="34" y1="22" x2="34" y2="54" stroke="#5b21b6" stroke-width="1.8"/>
      <line x1="16" y1="22" x2="34" y2="54" stroke="#7c3aed" stroke-width="1.6"/>
      <line x1="34" y1="22" x2="16" y2="54" stroke="#7c3aed" stroke-width="1.6"/>
      <text x="57" y="42" text-anchor="middle" font-size="12" font-weight="700" fill="#5b21b6">KT</text>
    `,
    ports: [
      { id: 'A1', label: 'A1', side: 'top', offset: 0.3, electricalType: 'coil' },
      { id: 'A2', label: 'A2', side: 'top', offset: 0.7, electricalType: 'coil' },
      {
        id: '15',
        label: '15',
        side: 'left',
        offset: 0.5,
        electricalType: 'contact_no',
        optional: true,
      },
      {
        id: '18',
        label: '18',
        side: 'right',
        offset: 0.5,
        electricalType: 'contact_no',
        optional: true,
      },
    ],
  },
  {
    id: 'relay_coil',
    name: '中间继电器线圈 (K)',
    defaultTagPrefix: 'K',
    category: '开关与保护',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    standardReference: 'GB/T 4728 电磁线圈符号',
    usage: '表示中间继电器线圈，用于控制信号隔离与逻辑扩展。',
    keywords: ['中间继电器', '线圈', 'K', 'DC24V'],
    itemKind: 'electrical',
    width: 84,
    height: 68,
    accent: '#334155',
    defaultSpec: 'DC24V',
    svgBody: `
      <rect x="16" y="21" width="52" height="26" fill="#f1f5f9" stroke="#0f172a" stroke-width="2"/>
      <line x1="42" y1="0" x2="42" y2="21" stroke="#0f172a" stroke-width="2"/>
      <line x1="42" y1="47" x2="42" y2="68" stroke="#0f172a" stroke-width="2"/>
      <text x="42" y="39" text-anchor="middle" font-size="13" font-weight="700" fill="#0f172a">K</text>
    `,
    ports: [
      { id: 'A1', label: 'A1', side: 'top', offset: 0.5, electricalType: 'coil', voltage: 'DC24V' },
      {
        id: 'A2',
        label: 'A2',
        side: 'bottom',
        offset: 0.5,
        electricalType: 'coil',
        voltage: 'DC24V',
      },
    ],
  },
  {
    id: 'pushbutton_no',
    name: '常开按钮 (SB)',
    defaultTagPrefix: 'SB',
    category: '主令电器',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    standardReference: 'GB/T 4728 常开按钮触点符号',
    usage: '表示按下接通的常开按钮，常用于启动与点动控制。',
    keywords: ['按钮', '常开', '启动', 'SB', 'NO'],
    itemKind: 'electrical',
    width: 88,
    height: 76,
    accent: '#15803d',
    defaultSpec: 'NO 自复位',
    svgBody: `
      <line x1="12" y1="48" x2="76" y2="48" stroke="#0f172a" stroke-width="2"/>
      <circle cx="24" cy="48" r="3" fill="#fff" stroke="#0f172a" stroke-width="1.6"/>
      <circle cx="64" cy="48" r="3" fill="#fff" stroke="#0f172a" stroke-width="1.6"/>
      <line x1="24" y1="48" x2="52" y2="30" stroke="#0f172a" stroke-width="2"/>
      <line x1="44" y1="30" x2="44" y2="20" stroke="#15803d" stroke-width="2"/>
      <path d="M33 15h22" stroke="#15803d" stroke-width="4" stroke-linecap="round"/>
      <text x="44" y="66" text-anchor="middle" font-size="10" fill="#166534">SB NO</text>
    `,
    ports: [
      { id: '13', label: '13', side: 'left', offset: 48 / 76, electricalType: 'contact_no' },
      { id: '14', label: '14', side: 'right', offset: 48 / 76, electricalType: 'contact_no' },
    ],
  },
  {
    id: 'pushbutton_nc',
    name: '常闭按钮 (SB)',
    defaultTagPrefix: 'SB',
    category: '主令电器',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    standardReference: 'GB/T 4728 常闭按钮触点符号',
    usage: '表示按下断开的常闭按钮，常用于停止与安全联锁。',
    keywords: ['按钮', '常闭', '停止', 'SB', 'NC'],
    itemKind: 'electrical',
    width: 88,
    height: 76,
    accent: '#dc2626',
    defaultSpec: 'NC 自复位',
    svgBody: `
      <line x1="12" y1="48" x2="76" y2="48" stroke="#0f172a" stroke-width="2"/>
      <circle cx="24" cy="48" r="3" fill="#fff" stroke="#0f172a" stroke-width="1.6"/>
      <circle cx="64" cy="48" r="3" fill="#fff" stroke="#0f172a" stroke-width="1.6"/>
      <line x1="24" y1="48" x2="64" y2="48" stroke="#0f172a" stroke-width="2.2"/>
      <line x1="44" y1="48" x2="44" y2="26" stroke="#dc2626" stroke-width="2"/>
      <path d="M33 20h22" stroke="#dc2626" stroke-width="4" stroke-linecap="round"/>
      <text x="44" y="66" text-anchor="middle" font-size="10" fill="#991b1b">SB NC</text>
    `,
    ports: [
      { id: '11', label: '11', side: 'left', offset: 48 / 76, electricalType: 'contact_nc' },
      { id: '12', label: '12', side: 'right', offset: 48 / 76, electricalType: 'contact_nc' },
    ],
  },
  {
    id: 'limit_switch',
    name: '行程开关 (S)',
    defaultTagPrefix: 'S',
    category: '主令电器',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    standardReference: 'GB/T 4728 行程开关触点符号',
    usage: '由机械撞块触发的限位开关，用于位置检测与联锁。',
    keywords: ['行程开关', '限位', '位置开关', 'S'],
    itemKind: 'electrical',
    width: 92,
    height: 80,
    accent: '#0891b2',
    defaultSpec: 'LX19 滚轮式',
    svgBody: `
      <line x1="18" y1="50" x2="74" y2="50" stroke="#0f172a" stroke-width="2"/>
      <circle cx="26" cy="50" r="3" fill="#fff" stroke="#0f172a" stroke-width="1.5"/>
      <circle cx="66" cy="50" r="3" fill="#fff" stroke="#0f172a" stroke-width="1.5"/>
      <line x1="26" y1="50" x2="56" y2="31" stroke="#0f172a" stroke-width="2"/>
      <line x1="56" y1="31" x2="56" y2="20" stroke="#0891b2" stroke-width="2"/>
      <circle cx="56" cy="15" r="6" fill="#cffafe" stroke="#0891b2" stroke-width="1.8"/>
      <text x="46" y="68" text-anchor="middle" font-size="10" fill="#155e75">S LIMIT</text>
    `,
    ports: [
      { id: '11', label: '11', side: 'left', offset: 50 / 80, electricalType: 'contact_nc' },
      { id: '12', label: '12', side: 'right', offset: 50 / 80, electricalType: 'contact_nc' },
    ],
  },
  {
    id: 'indicator_lamp_hl',
    name: '指示灯 (HL)',
    defaultTagPrefix: 'HL',
    category: '信号与报警',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    standardReference: 'GB/T 4728 信号灯符号',
    usage: '表示运行、停止、故障等状态指示灯。',
    keywords: ['指示灯', '信号灯', 'HL', 'LED'],
    itemKind: 'electrical',
    width: 40,
    height: 48,
    accent: '#16a34a',
    defaultSpec: 'LED AC220V',
    svgBody: `
      <line x1="20" y1="0" x2="20" y2="10" stroke="#0f172a" stroke-width="2"/>
      <line x1="20" y1="38" x2="20" y2="48" stroke="#0f172a" stroke-width="2"/>
      <circle cx="20" cy="24" r="14" fill="#f0fdf4" stroke="#0f172a" stroke-width="2"/>
      <line x1="10.1" y1="14.1" x2="29.9" y2="33.9" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="29.9" y1="14.1" x2="10.1" y2="33.9" stroke="#0f172a" stroke-width="1.8"/>
    `,
    ports: [
      { id: 'X1', label: 'X1', side: 'top', offset: 0.5, electricalType: 'generic' },
      { id: 'X2', label: 'X2', side: 'bottom', offset: 0.5, electricalType: 'generic' },
    ],
  },
  {
    id: 'buzzer',
    name: '蜂鸣器 (HA)',
    defaultTagPrefix: 'HA',
    category: '信号与报警',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    standardReference: 'GB/T 4728 声响信号器符号',
    usage: '表示报警蜂鸣器，由继电器或控制器输出驱动。',
    keywords: ['蜂鸣器', '报警', '声响', 'HA', 'Buzzer'],
    itemKind: 'electrical',
    width: 88,
    height: 72,
    accent: '#ea580c',
    defaultSpec: 'DC24V 85dB',
    svgBody: `
      <line x1="44" y1="4" x2="44" y2="15" stroke="#0f172a" stroke-width="2"/>
      <line x1="44" y1="57" x2="44" y2="68" stroke="#0f172a" stroke-width="2"/>
      <path d="M24 25h14v22H24Z" fill="#ffedd5" stroke="#9a3412" stroke-width="1.8"/>
      <path d="M43 20q10 8 0 16v8q16-8 0-16Z" fill="none" stroke="#ea580c" stroke-width="2"/>
      <path d="M54 14q17 14 0 28" fill="none" stroke="#ea580c" stroke-width="1.8"/>
    `,
    ports: [
      {
        id: '1',
        label: '+',
        side: 'top',
        offset: 0.5,
        electricalType: 'power_pos',
        voltage: 'DC24V',
      },
      {
        id: '2',
        label: '-',
        side: 'bottom',
        offset: 0.5,
        electricalType: 'power_neg',
        voltage: 'DC24V',
      },
    ],
  },
  {
    id: 'motor',
    name: '三相交流电动机 (M)',
    defaultTagPrefix: 'M',
    category: '动力设备',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    standardReference: 'GB/T 4728 三相交流电动机符号',
    usage: '表示三相异步电动机，U/V/W 接变频器或接触器主触点。',
    keywords: ['电动机', '电机', '三相', 'M', '异步电机'],
    itemKind: 'electrical',
    width: 112,
    height: 92,
    accent: '#0891b2',
    defaultSpec: 'AC380V 三相异步',
    svgBody: `
      <circle cx="56" cy="46" r="29" fill="#fff" stroke="#0e7490" stroke-width="2.2"/>
      <text x="56" y="56" text-anchor="middle" font-size="26" font-weight="700" fill="#0e7490">M</text>
      <text x="56" y="70" text-anchor="middle" font-size="10" fill="#155e75">3~</text>
    `,
    ports: [
      {
        id: 'U',
        label: 'U',
        side: 'left',
        offset: 0.25,
        electricalType: 'ac_phase',
        voltage: 'AC380V',
      },
      {
        id: 'V',
        label: 'V',
        side: 'left',
        offset: 0.5,
        electricalType: 'ac_phase',
        voltage: 'AC380V',
      },
      {
        id: 'W',
        label: 'W',
        side: 'left',
        offset: 0.75,
        electricalType: 'ac_phase',
        voltage: 'AC380V',
      },
      { id: 'PE', label: 'PE', side: 'right', offset: 0.7, electricalType: 'ground' },
    ],
  },
  {
    id: 'heater',
    name: '电加热器 (EH)',
    defaultTagPrefix: 'EH',
    category: '动力设备',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    standardReference: 'GB/T 4728 电阻加热符号',
    usage: '表示电加热管或加热器，用于柜内驱潮与伴热。',
    keywords: ['加热器', '电热管', '伴热', '驱潮', 'EH'],
    itemKind: 'electrical',
    width: 96,
    height: 68,
    accent: '#dc2626',
    defaultSpec: 'AC220V 100W',
    svgBody: `
      <rect x="24" y="22" width="48" height="24" fill="#fff" stroke="#b91c1c" stroke-width="2"/>
      <path d="M31 46l6-24 7 24 7-24 7 24 7-24" fill="none" stroke="#dc2626" stroke-width="1.8"/>
      <line x1="48" y1="4" x2="48" y2="22" stroke="#0f172a" stroke-width="2"/>
      <line x1="48" y1="46" x2="48" y2="64" stroke="#0f172a" stroke-width="2"/>
    `,
    ports: [
      {
        id: '1',
        label: '1',
        side: 'top',
        offset: 0.5,
        electricalType: 'ac_phase',
        voltage: 'AC220V',
      },
      {
        id: '2',
        label: '2',
        side: 'bottom',
        offset: 0.5,
        electricalType: 'ac_neutral',
        voltage: 'AC220V',
      },
    ],
  },
  {
    id: 'solenoid_valve',
    name: '电磁阀线圈 (YV)',
    defaultTagPrefix: 'YV',
    category: '动力设备',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    standardReference: 'GB/T 4728 电磁执行器符号',
    usage: '表示电磁阀线圈，用于气动或液压回路的开关控制。',
    keywords: ['电磁阀', '线圈', 'YV', '气动', '液压'],
    itemKind: 'electrical',
    width: 88,
    height: 76,
    accent: '#0284c7',
    defaultSpec: 'DC24V',
    svgBody: `
      <rect x="26" y="18" width="36" height="34" fill="#fff" stroke="#0369a1" stroke-width="2"/>
      <line x1="44" y1="4" x2="44" y2="18" stroke="#0f172a" stroke-width="2"/>
      <line x1="44" y1="52" x2="44" y2="72" stroke="#0f172a" stroke-width="2"/>
      <line x1="34" y1="52" x2="44" y2="40" stroke="#0369a1" stroke-width="1.8"/>
      <line x1="54" y1="52" x2="44" y2="40" stroke="#0369a1" stroke-width="1.8"/>
    `,
    ports: [
      {
        id: '1',
        label: '+',
        side: 'top',
        offset: 0.5,
        electricalType: 'power_pos',
        voltage: 'DC24V',
      },
      {
        id: '2',
        label: '-',
        side: 'bottom',
        offset: 0.5,
        electricalType: 'power_neg',
        voltage: 'DC24V',
      },
    ],
  },
  {
    id: 'power_supply',
    name: 'AC/DC 开关电源 (PS)',
    defaultTagPrefix: 'PS',
    category: '电源与配电',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    standardReference: 'GB/T 4728 电源变换单元符号',
    usage: '表示交流转直流开关电源，为控制与测量回路供电。',
    keywords: ['开关电源', 'ACDC', 'PS', '24V电源'],
    itemKind: 'electrical',
    width: 132,
    height: 92,
    accent: '#ca8a04',
    defaultSpec: 'AC220V/DC24V 10A',
    svgBody: `
      <rect x="4" y="4" width="124" height="84" rx="6" fill="#fefce8" stroke="#ca8a04" stroke-width="1.8"/>
      <line x1="10" y1="82" x2="122" y2="10" stroke="#ca8a04" stroke-width="1.6"/>
      <path d="M24 30q7-9 14 0t14 0" fill="none" stroke="#854d0e" stroke-width="2" stroke-linecap="round"/>
      <line x1="80" y1="58" x2="108" y2="58" stroke="#854d0e" stroke-width="2"/>
      <line x1="80" y1="65" x2="108" y2="65" stroke="#854d0e" stroke-width="1.8" stroke-dasharray="5 3"/>
    `,
    ports: [
      {
        id: 'L',
        label: 'L',
        side: 'left',
        offset: 0.3,
        electricalType: 'ac_phase',
        voltage: 'AC220V',
      },
      {
        id: 'N',
        label: 'N',
        side: 'left',
        offset: 0.7,
        electricalType: 'ac_neutral',
        voltage: 'AC220V',
      },
      {
        id: 'V+',
        label: '+24V',
        side: 'right',
        offset: 0.3,
        electricalType: 'power_pos',
        voltage: 'DC24V',
      },
      {
        id: 'V-',
        label: '0V',
        side: 'right',
        offset: 0.7,
        electricalType: 'power_neg',
        voltage: 'DC24V',
      },
      { id: 'PE', label: 'PE', side: 'bottom', offset: 0.5, electricalType: 'ground' },
    ],
  },
  {
    id: 'pt100_sensor',
    name: 'PT100 温度传感器',
    defaultTagPrefix: 'PT',
    category: '传感与测量',
    domain: 'hybrid',
    standard: 'IEC 60617',
    standardReference: 'IEC 60617 温度敏感电阻符号（三线制）',
    usage:
      '表示三线制 PT100 铂热电阻传感器本体：1 端为单线端，2、3 端为同侧双线端，三根引线分别接至温度变送器或温控表的三线制 RTD 输入端；本符号不含变送器。',
    keywords: ['PT100', '温度传感器', '铂热电阻', '测温', '三线制', '3-wire', 'RTD'],
    itemKind: 'electrical',
    width: 96,
    height: 86,
    accent: '#dc2626',
    defaultSpec: 'Pt100 A级 -50~350℃ 三线制',
    svgBody: `
      <rect x="4" y="4" width="88" height="78" rx="6" fill="#fff7ed" stroke="#fed7aa" stroke-width="1.4"/>
      <line x1="48" y1="4" x2="48" y2="26" stroke="#0f172a" stroke-width="2"/>
      <rect x="30" y="26" width="36" height="24" rx="2" fill="#fff" stroke="#b91c1c" stroke-width="2"/>
      <text x="48" y="41" text-anchor="middle" font-size="10.5" font-weight="700" fill="#b91c1c">Pt100</text>
      <line x1="36" y1="50" x2="36" y2="82" stroke="#0f172a" stroke-width="2"/>
      <line x1="60" y1="50" x2="60" y2="82" stroke="#0f172a" stroke-width="2"/>
      <path d="M72 14q7 7 0 14" fill="none" stroke="#ea580c" stroke-width="1.6"/>
      <text x="78" y="74" text-anchor="middle" font-size="7.5" font-weight="600" fill="#9a3412">3W</text>
    `,
    ports: [
      { id: '1', label: '1', side: 'top', offset: 0.5, electricalType: 'generic' },
      { id: '2', label: '2', side: 'bottom', offset: 0.375, electricalType: 'generic' },
      { id: '3', label: '3', side: 'bottom', offset: 0.625, electricalType: 'generic' },
    ],
  },
  {
    id: 'pt100_transmitter',
    name: 'PT100 温度变送器 (TT)',
    defaultTagPrefix: 'TT',
    category: '传感与测量',
    domain: 'hybrid',
    standard: 'IEC 60617',
    standardReference: 'IEC 60617 变送器通用符号',
    usage:
      '表示与三线制 PT100 配套的温度变送器（独立元件，不含传感器本体）：左侧 1/2/3 三个输入端子为一组三线制 RTD 输入，接 PT100 的三根引线；右侧 OUT+/OUT- 为两线制 4–20mA 电流环输出。',
    keywords: ['PT100', '温度变送器', '变送器', 'TT', '三线制', 'RTD', '4-20mA', '温度'],
    itemKind: 'electrical',
    width: 168,
    height: 112,
    accent: '#0369a1',
    defaultSpec: 'PT100 三线制输入 / 两线制 4–20mA',
    svgBody: `
      <rect x="4" y="4" width="160" height="104" rx="8" fill="#f0f9ff" stroke="#7dd3fc" stroke-width="1.6"/>
      <rect x="16" y="14" width="30" height="84" rx="6" fill="#fff" stroke="#0284c7" stroke-width="1.6"/>
      <line x1="0" y1="28" x2="16" y2="28" stroke="#0f172a" stroke-width="2"/>
      <line x1="0" y1="56" x2="16" y2="56" stroke="#0f172a" stroke-width="2"/>
      <line x1="0" y1="84" x2="16" y2="84" stroke="#0f172a" stroke-width="2"/>
      <circle cx="25" cy="28" r="3.2" fill="#e0f2fe" stroke="#0284c7" stroke-width="1.4"/>
      <circle cx="25" cy="56" r="3.2" fill="#e0f2fe" stroke="#0284c7" stroke-width="1.4"/>
      <circle cx="25" cy="84" r="3.2" fill="#e0f2fe" stroke="#0284c7" stroke-width="1.4"/>
      <text x="55" y="25" font-size="9" font-weight="700" fill="#075985">PT100 输入</text>
      <text x="55" y="38" font-size="7.5" fill="#0369a1">3-WIRE RTD</text>
      <path d="M76 48 L76 84 L106 66 Z" fill="#e0f2fe" stroke="#0369a1" stroke-width="1.8" stroke-linejoin="round"/>
      <text x="82" y="70" font-size="9" font-weight="700" fill="#075985">TT</text>
      <line x1="106" y1="66" x2="136" y2="66" stroke="#0f172a" stroke-width="2"/>
      <line x1="136" y1="34" x2="136" y2="78" stroke="#0f172a" stroke-width="2"/>
      <line x1="136" y1="34" x2="168" y2="34" stroke="#0f172a" stroke-width="2"/>
      <line x1="136" y1="78" x2="168" y2="78" stroke="#0f172a" stroke-width="2"/>
      <text x="142" y="97" text-anchor="middle" font-size="8.5" font-weight="600" fill="#075985">4–20mA</text>
    `,
    ports: [
      { id: '1', label: '1', side: 'left', offset: 0.25, electricalType: 'generic' },
      { id: '2', label: '2', side: 'left', offset: 0.5, electricalType: 'generic' },
      { id: '3', label: '3', side: 'left', offset: 0.75, electricalType: 'generic' },
      { id: 'OUT+', label: 'OUT+', side: 'right', offset: 34 / 112, electricalType: 'signal_io' },
      { id: 'OUT-', label: 'OUT-', side: 'right', offset: 78 / 112, electricalType: 'signal_io' },
    ],
  },
  {
    id: 'temp_humidity_sensor',
    name: '温湿度变送器 (TH)',
    defaultTagPrefix: 'TH',
    category: '传感与测量',
    domain: 'hybrid',
    standard: 'IEC 60617',
    standardReference: 'IEC 60617 传感器/变送器通用符号',
    usage:
      '表示四线制温湿度一体变送器：VIN 接直流电源正极，GND 接电源地，485A / 485B 为 RS485 差分通讯端（Modbus RTU）。',
    keywords: ['温湿度', '变送器', 'TH', '传感器', 'VIN', 'GND', '485A', '485B', 'RS485', 'Modbus'],
    itemKind: 'electrical',
    width: 124,
    height: 88,
    accent: '#0d9488',
    defaultSpec: 'DC24V RS485 -40~80℃',
    svgBody: `
      <rect x="4" y="4" width="116" height="80" rx="6" fill="#f0fdfa" stroke="#5eead4" stroke-width="1.6"/>
      <g stroke="#0f766e" stroke-width="1.8" fill="#fff">
        <line x1="0" y1="26" x2="18" y2="26"/><circle cx="18" cy="26" r="2.4"/>
        <line x1="0" y1="62" x2="18" y2="62"/><circle cx="18" cy="62" r="2.4"/>
        <line x1="106" y1="26" x2="124" y2="26"/><circle cx="106" cy="26" r="2.4"/>
        <line x1="106" y1="62" x2="124" y2="62"/><circle cx="106" cy="62" r="2.4"/>
      </g>
      <text x="62" y="43" text-anchor="middle" font-size="13" font-weight="700" fill="#0f766e">TH</text>
      <text x="62" y="56" text-anchor="middle" font-size="7.5" fill="#115e59">T / RH</text>
    `,
    ports: [
      {
        id: 'VIN',
        label: 'VIN',
        side: 'left',
        offset: 26 / 88,
        electricalType: 'power_pos',
        voltage: 'DC24V',
      },
      {
        id: 'GND',
        label: 'GND',
        side: 'left',
        offset: 62 / 88,
        electricalType: 'power_neg',
        voltage: 'DC24V',
      },
      {
        id: '485A',
        label: '485A',
        side: 'right',
        offset: 26 / 88,
        electricalType: 'rs485',
      },
      {
        id: '485B',
        label: '485B',
        side: 'right',
        offset: 62 / 88,
        electricalType: 'rs485',
      },
    ],
  },
  {
    id: 'relay_module',
    name: '继电器模块 (RLY, 2CO)',
    defaultTagPrefix: 'RLY',
    category: '开关与保护',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    standardReference: 'GB/T 4728 继电器与触点组合符号',
    usage:
      '表示带控制线圈和两组转换触点的继电器模块；A1/A2 为控制线圈，11/12/14 与 21/22/24 为触点回路。',
    keywords: ['继电器模块', 'RLY', '中间继电器', '触点组', '2CO', 'A1', 'A2'],
    itemKind: 'electrical',
    width: 180,
    height: 168,
    accent: '#7c3aed',
    defaultSpec: 'DC24V 2CO',
    svgBody: `
      <rect x="4" y="4" width="172" height="160" rx="6" fill="#f5f3ff" stroke="#a78bfa" stroke-width="1.6"/>
      <rect x="20" y="70" width="40" height="28" rx="2" fill="#fff" stroke="#5b21b6" stroke-width="1.8"/>
      <text x="40" y="88" text-anchor="middle" font-size="12" font-weight="700" fill="#5b21b6">RLY</text>
      <path d="M4 60h16v10M4 108h16V98" fill="none" stroke="#0f172a" stroke-width="2"/>
      <line x1="60" y1="84" x2="128" y2="84" stroke="#94a3b8" stroke-width="1" stroke-dasharray="3 3"/>
      <g fill="none" stroke="#0f172a" stroke-width="1.8">
        <path d="M176 24h-36M176 48h-26M176 72h-26M150 24l-12 24M176 96h-36M176 120h-26M176 144h-26M150 96l-12 24"/>
      </g>
      <g fill="#fff" stroke="#0f172a">
        <circle cx="140" cy="24" r="2.5"/><circle cx="140" cy="96" r="2.5"/>
      </g>
      <g stroke="#0f172a" stroke-width="1.6">
        <path d="M146 44h8M146 68h8M146 116h8M146 140h8"/>
      </g>
      <g fill="#64748b" font-size="7" text-anchor="end">
        <text x="172" y="20">COM</text><text x="172" y="44">NC</text><text x="172" y="68">NO</text>
        <text x="172" y="92">COM</text><text x="172" y="116">NC</text><text x="172" y="140">NO</text>
      </g>
    `,
    ports: [
      {
        id: 'A1',
        label: 'A1',
        side: 'left',
        offset: 60 / 168,
        electricalType: 'coil',
        voltage: 'DC24V',
      },
      {
        id: 'A2',
        label: 'A2',
        side: 'left',
        offset: 108 / 168,
        electricalType: 'coil',
        voltage: 'DC24V',
      },
      { id: '11', label: '11', side: 'right', offset: 24 / 168, electricalType: 'generic' },
      { id: '12', label: '12', side: 'right', offset: 48 / 168, electricalType: 'contact_nc' },
      { id: '14', label: '14', side: 'right', offset: 72 / 168, electricalType: 'contact_no' },
      { id: '21', label: '21', side: 'right', offset: 96 / 168, electricalType: 'generic' },
      { id: '22', label: '22', side: 'right', offset: 120 / 168, electricalType: 'contact_nc' },
      { id: '24', label: '24', side: 'right', offset: 144 / 168, electricalType: 'contact_no' },
    ],
  },
  {
    id: 'relay_module_1co',
    name: '继电器模块 (RLY, 1CO)',
    defaultTagPrefix: 'RLY',
    category: '开关与保护',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    standardReference: 'GB/T 4728 继电器与单组转换触点组合符号',
    usage: '表示带控制线圈和一组转换触点的继电器模块；A1/A2 为控制线圈，11/12/14 为触点回路。',
    keywords: ['继电器模块', 'RLY', '中间继电器', '单组触点', '1CO', 'A1', 'A2'],
    itemKind: 'electrical',
    width: 180,
    height: 120,
    accent: '#7c3aed',
    defaultSpec: 'DC24V 1CO',
    svgBody: `
      <rect x="4" y="4" width="172" height="112" rx="6" fill="#f5f3ff" stroke="#a78bfa" stroke-width="1.6"/>
      <rect x="20" y="46" width="40" height="28" rx="2" fill="#fff" stroke="#5b21b6" stroke-width="1.8"/>
      <text x="40" y="64" text-anchor="middle" font-size="12" font-weight="700" fill="#5b21b6">RLY</text>
      <path d="M4 36h16v10M4 84h16V74" fill="none" stroke="#0f172a" stroke-width="2"/>
      <line x1="60" y1="60" x2="128" y2="60" stroke="#94a3b8" stroke-width="1" stroke-dasharray="3 3"/>
      <g fill="none" stroke="#0f172a" stroke-width="1.8">
        <path d="M176 24h-36M176 48h-26M176 72h-26M150 24l-12 24"/>
      </g>
      <circle cx="140" cy="24" r="2.5" fill="#fff" stroke="#0f172a"/>
      <path d="M146 44h8M146 68h8" stroke="#0f172a" stroke-width="1.6"/>
      <g fill="#64748b" font-size="7" text-anchor="end">
        <text x="172" y="20">COM</text><text x="172" y="44">NC</text><text x="172" y="68">NO</text>
      </g>
    `,
    ports: [
      {
        id: 'A1',
        label: 'A1',
        side: 'left',
        offset: 36 / 120,
        electricalType: 'coil',
        voltage: 'DC24V',
      },
      {
        id: 'A2',
        label: 'A2',
        side: 'left',
        offset: 84 / 120,
        electricalType: 'coil',
        voltage: 'DC24V',
      },
      { id: '11', label: '11', side: 'right', offset: 24 / 120, electricalType: 'generic' },
      { id: '12', label: '12', side: 'right', offset: 48 / 120, electricalType: 'contact_nc' },
      { id: '14', label: '14', side: 'right', offset: 72 / 120, electricalType: 'contact_no' },
    ],
  },
  {
    id: 'solid_state_relay',
    name: '固态继电器 (SSR)',
    defaultTagPrefix: 'SSR',
    category: '开关与保护',
    domain: 'power-secondary',
    standard: 'IEC 60617',
    standardReference: 'IEC 60617 无触点继电器符号',
    usage: '表示直流控制、交流输出的固态继电器，适合频繁开关负载。',
    keywords: ['固态继电器', 'SSR', '无触点', '调压'],
    itemKind: 'electrical',
    width: 132,
    height: 88,
    accent: '#0284c7',
    defaultSpec: 'DC4-32V / AC24-480V 25A',
    svgBody: `
      <rect x="4" y="4" width="124" height="80" rx="6" fill="#f0f9ff" stroke="#7dd3fc" stroke-width="1.6"/>
      <line x1="16" y1="70" x2="116" y2="18" stroke="#0284c7" stroke-width="1.5" stroke-dasharray="4 3"/>
      <rect x="42" y="24" width="48" height="32" fill="#fff" stroke="#0369a1" stroke-width="1.8"/>
      <text x="66" y="44" text-anchor="middle" font-size="12" font-weight="700" fill="#0369a1">SSR</text>
      <path d="M50 68l6-12 6 12 6-12 6 12" fill="none" stroke="#0284c7" stroke-width="1.6"/>
    `,
    ports: [
      {
        id: '3',
        label: '3 (+)',
        side: 'left',
        offset: 0.3,
        electricalType: 'power_pos',
        voltage: 'DC24V',
      },
      {
        id: '4',
        label: '4 (-)',
        side: 'left',
        offset: 0.7,
        electricalType: 'power_neg',
        voltage: 'DC24V',
      },
      { id: 'T1', label: 'T1', side: 'right', offset: 0.3, electricalType: 'ac_phase' },
      { id: 'T2', label: 'T2', side: 'right', offset: 0.7, electricalType: 'ac_phase' },
    ],
  },
  {
    id: 'surge_protector',
    name: '浪涌保护器 (SPD)',
    defaultTagPrefix: 'SPD',
    category: '电源与配电',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    standardReference: 'GB/T 4728 过电压保护器件符号',
    usage: '表示交流电源浪涌保护器，并联于母线保护下游设备。',
    keywords: ['浪涌保护器', 'SPD', '防雷', '过电压'],
    itemKind: 'electrical',
    width: 100,
    height: 96,
    accent: '#ea580c',
    defaultSpec: 'AC380V 3P+N',
    svgBody: `
      <rect x="4" y="4" width="92" height="88" rx="5" fill="#fff7ed" stroke="#ea580c" stroke-width="1.6"/>
      <rect x="24" y="20" width="52" height="48" rx="2" fill="#fff" stroke="#c2410c" stroke-width="2"/>
      <path d="M50 24l-8 14h7l-2 10 11-16h-8Z" fill="#ea580c"/>
      <line x1="50" y1="4" x2="50" y2="20" stroke="#0f172a" stroke-width="2"/>
      <line x1="50" y1="68" x2="50" y2="92" stroke="#0f172a" stroke-width="2"/>
      <text x="50" y="62" text-anchor="middle" font-size="10" font-weight="700" fill="#9a3412">SPD</text>
    `,
    ports: [
      { id: 'L1', label: 'L1', side: 'top', offset: 0.2, electricalType: 'ac_phase' },
      { id: 'L2', label: 'L2', side: 'top', offset: 0.4, electricalType: 'ac_phase' },
      { id: 'L3', label: 'L3', side: 'top', offset: 0.6, electricalType: 'ac_phase' },
      { id: 'N', label: 'N', side: 'top', offset: 0.8, electricalType: 'ac_neutral' },
      { id: 'PE', label: 'PE', side: 'bottom', offset: 0.5, electricalType: 'ground' },
    ],
  },
  {
    id: 'voltmeter',
    name: '直流电压表 (PV)',
    defaultTagPrefix: 'PV',
    category: '传感与测量',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    standardReference: 'GB/T 4728 电压测量仪表符号',
    usage: '表示直流电压表，并联于被测电源或信号两端。',
    keywords: ['电压表', 'PV', '直流电压', '测量'],
    itemKind: 'electrical',
    width: 88,
    height: 76,
    accent: '#0f766e',
    defaultSpec: 'DC500V',
    svgBody: `
      <circle cx="44" cy="38" r="23" fill="#f0fdfa" stroke="#0f766e" stroke-width="2"/>
      <text x="44" y="45" text-anchor="middle" font-size="20" font-weight="700" fill="#0f766e">V</text>
    `,
    ports: [
      { id: 'COM', label: 'COM', side: 'left', offset: 0.5, electricalType: 'power_neg' },
      { id: 'V', label: 'V', side: 'right', offset: 0.5, electricalType: 'power_pos' },
    ],
  },
  {
    id: 'energy_meter',
    name: '电能表 (PJ)',
    defaultTagPrefix: 'PJ',
    category: '传感与测量',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    standardReference: 'GB/T 4728 电能测量仪表符号',
    usage: '表示交流有功电能表，用于回路电能计量。',
    keywords: ['电能表', '电度表', 'PJ', 'kWh', '计量'],
    itemKind: 'electrical',
    width: 112,
    height: 92,
    accent: '#0f766e',
    defaultSpec: 'AC380V 3相4线',
    svgBody: `
      <circle cx="56" cy="44" r="27" fill="#fff" stroke="#0f766e" stroke-width="2"/>
      <text x="56" y="41" text-anchor="middle" font-size="14" font-weight="700" fill="#0f766e">kWh</text>
      <text x="56" y="57" text-anchor="middle" font-size="11" fill="#115e59">PJ</text>
    `,
    ports: [
      { id: 'L1', label: '1-L1', side: 'left', offset: 0.2, electricalType: 'ac_phase' },
      { id: 'L3', label: '3-L3', side: 'left', offset: 0.5, electricalType: 'ac_phase' },
      { id: 'N', label: '4-N', side: 'left', offset: 0.8, electricalType: 'ac_neutral' },
      { id: 'OUT1', label: '2-T1', side: 'right', offset: 0.2, electricalType: 'ac_phase' },
      { id: 'OUT3', label: '5-T3', side: 'right', offset: 0.5, electricalType: 'ac_phase' },
      { id: 'OUTN', label: '6-TN', side: 'right', offset: 0.8, electricalType: 'ac_neutral' },
    ],
  },
  {
    id: 'inverter',
    name: '变频器 (UF)',
    defaultTagPrefix: 'UF',
    category: '动力设备',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    standardReference: 'GB/T 4728 变频调速装置符号',
    usage: '表示交流变频器，三相电源输入，U/V/W 驱动电动机。',
    keywords: ['变频器', 'UF', 'VFD', '调速', '驱动器'],
    itemKind: 'electrical',
    width: 156,
    height: 116,
    accent: '#2563eb',
    defaultSpec: 'AC380V 7.5kW',
    svgBody: `
      <rect x="4" y="4" width="148" height="108" rx="7" fill="#eff6ff" stroke="#60a5fa" stroke-width="1.8"/>
      <rect x="16" y="16" width="124" height="24" rx="4" fill="#dbeafe"/>
      <text x="78" y="32" text-anchor="middle" font-size="12" font-weight="700" fill="#1e40af">UF / VFD</text>
      <line x1="16" y1="72" x2="140" y2="72" stroke="#93c5fd" stroke-width="1.5"/>
      <path d="M35 50q10-14 20 0t20 0 20 0 20 0" fill="none" stroke="#2563eb" stroke-width="2"/>
      <text x="78" y="94" text-anchor="middle" font-size="11" fill="#1e40af">交流调速</text>
    `,
    ports: [
      {
        id: 'L1',
        label: 'L1',
        side: 'left',
        offset: 0.2,
        electricalType: 'ac_phase',
        voltage: 'AC380V',
      },
      {
        id: 'L2',
        label: 'L2',
        side: 'left',
        offset: 0.5,
        electricalType: 'ac_phase',
        voltage: 'AC380V',
      },
      {
        id: 'L3',
        label: 'L3',
        side: 'left',
        offset: 0.8,
        electricalType: 'ac_phase',
        voltage: 'AC380V',
      },
      { id: 'U', label: 'U', side: 'right', offset: 0.25, electricalType: 'ac_phase' },
      { id: 'V', label: 'V', side: 'right', offset: 0.5, electricalType: 'ac_phase' },
      { id: 'W', label: 'W', side: 'right', offset: 0.75, electricalType: 'ac_phase' },
      {
        id: 'DI',
        label: 'DI',
        side: 'bottom',
        offset: 0.35,
        electricalType: 'signal_io',
        optional: true,
      },
      {
        id: 'COM',
        label: 'COM',
        side: 'bottom',
        offset: 0.65,
        electricalType: 'generic',
        optional: true,
      },
    ],
  },
  {
    id: 'fan',
    name: '风机 (FAN)',
    defaultTagPrefix: 'FAN',
    category: '动力设备',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    standardReference: 'GB/T 4728 风机/风扇符号',
    usage: '表示柜内散热风机或通风风扇，单相电源驱动。',
    keywords: ['风机', '风扇', '散热', 'FAN'],
    itemKind: 'electrical',
    width: 96,
    height: 96,
    accent: '#0891b2',
    defaultSpec: 'AC220V 50Hz',
    svgBody: `
      <circle cx="48" cy="46" r="28" fill="#fff" stroke="#0e7490" stroke-width="2"/>
      <path d="M48 46q-18-20 2-24 18 4 2 20M48 46q20-18 24 2-4 18-20 2M48 46q18 20-2 24-18-4-2-20M48 46q-20 18-24-2 4-18 20-2" fill="#cffafe" stroke="#0891b2" stroke-width="1.3"/>
      <circle cx="48" cy="46" r="4" fill="#0e7490"/>
    `,
    ports: [
      {
        id: 'L',
        label: 'L',
        side: 'left',
        offset: 0.35,
        electricalType: 'ac_phase',
        voltage: 'AC220V',
      },
      {
        id: 'N',
        label: 'N',
        side: 'left',
        offset: 0.65,
        electricalType: 'ac_neutral',
        voltage: 'AC220V',
      },
      { id: 'PE', label: 'PE', side: 'bottom', offset: 0.5, electricalType: 'ground' },
    ],
  },
  {
    id: 'electric_lock',
    name: '电磁锁 (EL)',
    defaultTagPrefix: 'EL',
    category: '主令电器',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    standardReference: 'GB/T 4728 电磁执行器（电磁锁线圈）符号',
    usage: '表示电磁锁线圈，得电动作实现机械闭锁、解锁或联锁。',
    keywords: ['电磁锁', '电磁铁', '线圈', 'EL', '门锁', '闭锁', '联锁'],
    itemKind: 'electrical',
    width: 88,
    height: 76,
    accent: '#7c3aed',
    defaultSpec: 'DC24V 开锁型',
    svgBody: `
      <rect x="22" y="10" width="44" height="56" fill="#fff" stroke="#5b21b6" stroke-width="2"/>
      <line x1="44" y1="0" x2="44" y2="10" stroke="#0f172a" stroke-width="2"/>
      <line x1="44" y1="66" x2="44" y2="76" stroke="#0f172a" stroke-width="2"/>
      <path d="M22 66 L66 10" fill="none" stroke="#5b21b6" stroke-width="2"/>
      <rect x="33" y="30" width="22" height="16" rx="2" fill="#fff"/>
      <text x="44" y="42" text-anchor="middle" font-size="10" font-weight="700" fill="#5b21b6">EL</text>
    `,
    ports: [
      {
        id: '1',
        label: '+',
        side: 'top',
        offset: 0.5,
        electricalType: 'power_pos',
        voltage: 'DC24V',
      },
      {
        id: '2',
        label: '-',
        side: 'bottom',
        offset: 0.5,
        electricalType: 'power_neg',
        voltage: 'DC24V',
      },
    ],
  },
  {
    id: 'resistor',
    name: '电阻器 (R)',
    defaultTagPrefix: 'R',
    category: '电子元件',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    standardReference: 'GB/T 4728 电阻器符号',
    usage: '表示通用电阻器，可用于限流、分压与终端匹配。',
    keywords: ['电阻', 'R', '限流', '分压'],
    itemKind: 'electrical',
    width: 84,
    height: 56,
    accent: '#334155',
    defaultSpec: '1kΩ 0.25W',
    svgBody: `
      <line x1="4" y1="28" x2="24" y2="28" stroke="#0f172a" stroke-width="2"/>
      <rect x="24" y="19" width="36" height="18" fill="#f8fafc" stroke="#0f172a" stroke-width="2"/>
      <line x1="60" y1="28" x2="80" y2="28" stroke="#0f172a" stroke-width="2"/>
    `,
    ports: [
      { id: '1', label: '1', side: 'left', offset: 0.5, electricalType: 'generic' },
      { id: '2', label: '2', side: 'right', offset: 0.5, electricalType: 'generic' },
    ],
  },
  {
    id: 'capacitor',
    name: '电容器 (C)',
    defaultTagPrefix: 'C',
    category: '电子元件',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    standardReference: 'GB/T 4728 电容器符号',
    usage: '表示无极性电容器，可用于滤波、耦合与补偿。',
    keywords: ['电容', 'C', '滤波', '补偿'],
    itemKind: 'electrical',
    width: 84,
    height: 56,
    accent: '#334155',
    defaultSpec: '100nF 50V',
    svgBody: `
      <line x1="4" y1="28" x2="34" y2="28" stroke="#0f172a" stroke-width="2"/>
      <line x1="50" y1="28" x2="80" y2="28" stroke="#0f172a" stroke-width="2"/>
      <line x1="34" y1="14" x2="34" y2="42" stroke="#0f172a" stroke-width="3"/>
      <line x1="50" y1="14" x2="50" y2="42" stroke="#0f172a" stroke-width="3"/>
    `,
    ports: [
      { id: '1', label: '1', side: 'left', offset: 0.5, electricalType: 'generic' },
      { id: '2', label: '2', side: 'right', offset: 0.5, electricalType: 'generic' },
    ],
  },
  ...TERMINAL_WIRING_SYMBOLS,
  ...EXPANSION_SYMBOLS,
  ...POWER_FLAG_SYMBOLS,
]

/** Deep-freeze a built-in symbol definition: the object, its ports, alias/keyword arrays. */
function freezeSymbol(symbol: SymbolDefinition): SymbolDefinition {
  for (const port of symbol.ports) Object.freeze(port)
  Object.freeze(symbol.ports)
  if (symbol.aliases) Object.freeze(symbol.aliases)
  if (symbol.keywords) Object.freeze(symbol.keywords)
  return Object.freeze(symbol)
}

/**
 * The public library: drawing geometry merged with bilingual documentation.
 * Every built-in symbol is expected to have an entry in SYMBOL_DOCS
 * (enforced by symbols.test.ts). The library, every symbol object, its ports
 * array, every port object, and its alias/keyword arrays are deeply frozen.
 */
export const SYMBOL_LIBRARY: SymbolDefinition[] = Object.freeze(
  BASE_SYMBOL_LIBRARY.map((symbol) => {
    const doc = SYMBOL_DOCS[symbol.id]
    const merged: SymbolDefinition = {
      ...symbol,
      ports: symbol.ports.map((port) => ({ ...port })),
      ...(symbol.aliases ? { aliases: [...symbol.aliases] } : {}),
      ...(symbol.keywords ? { keywords: [...symbol.keywords] } : {}),
      ...(doc
        ? {
            nameEn: doc.nameEn,
            descriptionZh: doc.descriptionZh,
            descriptionEn: doc.descriptionEn,
            aliases: [...doc.aliases],
          }
        : {}),
    }
    return freezeSymbol(merged)
  }),
) as SymbolDefinition[]

/** IDs of symbols that ship with the product (used to tell custom symbols apart). */
export const BUILT_IN_SYMBOL_IDS: ReadonlySet<string> = new Set(
  SYMBOL_LIBRARY.map((symbol) => symbol.id),
)

export const SYMBOL_MAP = new Map<string, SymbolDefinition>(SYMBOL_LIBRARY.map((s) => [s.id, s]))

export function getSymbol(symbolId: string): SymbolDefinition | undefined {
  return SYMBOL_MAP.get(symbolId)
}
