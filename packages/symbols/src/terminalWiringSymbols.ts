import type { SymbolDefinition } from './index.js'

/**
 * Monochrome symbols used by cabinet terminal-wiring drawings such as the
 * LD-B10 controller terminal diagram.  They intentionally avoid the coloured
 * rounded-box styling of the general symbol library so the result reads like a
 * conventional electrical wiring diagram.
 */
export const TERMINAL_WIRING_SYMBOLS: SymbolDefinition[] = [
  {
    id: 'tw_door_contact',
    name: '门触点',
    defaultTagPrefix: 'SQ',
    category: '端子接线图',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    width: 80,
    height: 70,
    accent: '#111827',
    defaultSpec: '门禁联动常开触点',
    svgBody: `
      <line x1="40" y1="2" x2="40" y2="22" stroke="#111827" stroke-width="2"/>
      <circle cx="40" cy="24" r="3" fill="#fff" stroke="#111827" stroke-width="1.8"/>
      <line x1="40" y1="27" x2="58" y2="48" stroke="#111827" stroke-width="2"/>
      <circle cx="40" cy="52" r="3" fill="#fff" stroke="#111827" stroke-width="1.8"/>
      <line x1="40" y1="55" x2="40" y2="68" stroke="#111827" stroke-width="2"/>
      <path d="M18 18h12M50 18h12" stroke="#6b7280" stroke-width="1.4"/>
    `,
    ports: [
      { id: '1', label: '1', side: 'top', offset: 0.5, electricalType: 'contact_no' },
      { id: '2', label: '2', side: 'bottom', offset: 0.5, electricalType: 'contact_no' },
    ],
  },
  {
    id: 'tw_overtemp_switch',
    name: '超温跳闸开关',
    defaultTagPrefix: 'ST',
    category: '端子接线图',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    width: 90,
    height: 70,
    accent: '#111827',
    defaultSpec: '超温跳闸常闭触点',
    svgBody: `
      <line x1="45" y1="2" x2="45" y2="22" stroke="#111827" stroke-width="2"/>
      <circle cx="45" cy="24" r="3" fill="#fff" stroke="#111827" stroke-width="1.8"/>
      <line x1="45" y1="27" x2="52" y2="49" stroke="#111827" stroke-width="2"/>
      <line x1="38" y1="49" x2="52" y2="49" stroke="#111827" stroke-width="2"/>
      <circle cx="45" cy="52" r="3" fill="#fff" stroke="#111827" stroke-width="1.8"/>
      <line x1="45" y1="55" x2="45" y2="68" stroke="#111827" stroke-width="2"/>
      <path d="M65 18v18m-4-14 4-4 4 4" fill="none" stroke="#6b7280" stroke-width="1.4"/>
      <text x="65" y="48" text-anchor="middle" font-size="10" fill="#6b7280">θ</text>
    `,
    ports: [
      { id: '21', label: '21', side: 'top', offset: 0.5, electricalType: 'contact_nc' },
      { id: '22', label: '22', side: 'bottom', offset: 0.5, electricalType: 'contact_nc' },
    ],
  },
  {
    id: 'tw_relay_contact',
    name: '继电器触点',
    defaultTagPrefix: 'K',
    category: '端子接线图',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    width: 90,
    height: 70,
    accent: '#111827',
    defaultSpec: '继电器转换触点',
    svgBody: `
      <line x1="45" y1="2" x2="45" y2="22" stroke="#111827" stroke-width="2"/>
      <circle cx="45" cy="24" r="3" fill="#fff" stroke="#111827" stroke-width="1.8"/>
      <line x1="45" y1="27" x2="58" y2="48" stroke="#111827" stroke-width="2"/>
      <circle cx="45" cy="52" r="3" fill="#fff" stroke="#111827" stroke-width="1.8"/>
      <line x1="45" y1="55" x2="45" y2="68" stroke="#111827" stroke-width="2"/>
      <line x1="62" y1="24" x2="62" y2="44" stroke="#6b7280" stroke-width="1.4" stroke-dasharray="3 2"/>
    `,
    ports: [
      { id: '13', label: '13', side: 'top', offset: 0.5, electricalType: 'contact_no' },
      { id: '14', label: '14', side: 'bottom', offset: 0.5, electricalType: 'contact_no' },
    ],
  },
  {
    id: 'tw_buzzer',
    name: '内部蜂鸣器',
    defaultTagPrefix: 'HA',
    category: '端子接线图',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    width: 80,
    height: 70,
    accent: '#111827',
    defaultSpec: 'DC24V 内部蜂鸣器',
    svgBody: `
      <line x1="40" y1="2" x2="40" y2="18" stroke="#111827" stroke-width="2"/>
      <path d="M22 24h12v26H22Z" fill="#fff" stroke="#111827" stroke-width="1.8"/>
      <path d="M40 20q12 10 0 20v10q20-10 0-20Z" fill="none" stroke="#111827" stroke-width="1.8"/>
      <path d="M52 14q20 16 0 32" fill="none" stroke="#6b7280" stroke-width="1.5"/>
      <line x1="40" y1="58" x2="40" y2="68" stroke="#111827" stroke-width="2"/>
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
        optional: true,
      },
    ],
  },
  {
    id: 'tw_fan_remote',
    name: '风机远传信号',
    defaultTagPrefix: 'XF',
    category: '端子接线图',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    width: 90,
    height: 70,
    accent: '#111827',
    defaultSpec: '风机运行远传干接点',
    svgBody: `
      <line x1="45" y1="2" x2="45" y2="22" stroke="#111827" stroke-width="2"/>
      <circle cx="45" cy="24" r="3" fill="#fff" stroke="#111827" stroke-width="1.8"/>
      <line x1="45" y1="27" x2="58" y2="48" stroke="#111827" stroke-width="2"/>
      <circle cx="45" cy="52" r="3" fill="#fff" stroke="#111827" stroke-width="1.8"/>
      <line x1="45" y1="55" x2="45" y2="68" stroke="#111827" stroke-width="2"/>
      <circle cx="68" cy="38" r="10" fill="#fff" stroke="#6b7280" stroke-width="1.3"/>
      <text x="68" y="42" text-anchor="middle" font-size="11" fill="#6b7280">F</text>
    `,
    ports: [
      { id: '13', label: '13', side: 'top', offset: 0.5, electricalType: 'signal_io' },
      { id: '14', label: '14', side: 'bottom', offset: 0.5, electricalType: 'signal_io' },
    ],
  },
  {
    id: 'tw_single_phase_fan',
    name: '单相风机',
    defaultTagPrefix: 'FAN',
    category: '端子接线图',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    width: 96,
    height: 96,
    accent: '#111827',
    defaultSpec: 'AC220V 50Hz',
    svgBody: `
      <circle cx="48" cy="46" r="30" fill="#fff" stroke="#111827" stroke-width="2"/>
      <path d="M48 46q-20-22 2-26 20 4 2 22M48 46q22-20 26 2-4 20-22 2M48 46q20 22-2 26-20-4-2-22M48 46q-22 20-26-2 4-20 22-2" fill="#fff" stroke="#111827" stroke-width="1.4"/>
      <circle cx="48" cy="46" r="4" fill="#111827"/>
      <line x1="48" y1="2" x2="48" y2="16" stroke="#111827" stroke-width="2"/>
      <line x1="48" y1="76" x2="48" y2="94" stroke="#111827" stroke-width="2"/>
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
    id: 'tw_power_switch',
    name: '电源开关',
    defaultTagPrefix: 'QS',
    category: '端子接线图',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    width: 90,
    height: 70,
    accent: '#111827',
    defaultSpec: 'AC220V 电源开关',
    svgBody: `
      <line x1="45" y1="2" x2="45" y2="22" stroke="#111827" stroke-width="2"/>
      <circle cx="45" cy="24" r="3" fill="#fff" stroke="#111827" stroke-width="1.8"/>
      <line x1="45" y1="27" x2="60" y2="48" stroke="#111827" stroke-width="2"/>
      <circle cx="45" cy="52" r="3" fill="#fff" stroke="#111827" stroke-width="1.8"/>
      <line x1="45" y1="55" x2="45" y2="68" stroke="#111827" stroke-width="2"/>
      <line x1="56" y1="18" x2="68" y2="30" stroke="#6b7280" stroke-width="1.5"/>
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
        electricalType: 'ac_phase',
        voltage: 'AC220V',
      },
    ],
  },
  {
    id: 'tw_ac_inlet',
    name: '220VAC 电源入口',
    defaultTagPrefix: 'AC',
    category: '端子接线图',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    width: 110,
    height: 90,
    accent: '#111827',
    defaultSpec: 'AC220V 50Hz',
    svgBody: `
      <rect x="8" y="8" width="94" height="74" fill="#fff" stroke="#111827" stroke-width="1.8"/>
      <path d="M28 34q8-10 16 0t16 0" fill="none" stroke="#111827" stroke-width="1.8"/>
      <line x1="66" y1="28" x2="66" y2="46" stroke="#111827" stroke-width="2"/>
      <line x1="58" y1="37" x2="74" y2="37" stroke="#111827" stroke-width="2"/>
      <text x="55" y="66" text-anchor="middle" font-size="13" font-weight="700" fill="#111827">220VAC</text>
      <line x1="8" y1="30" x2="2" y2="30" stroke="#111827" stroke-width="2"/>
      <line x1="8" y1="60" x2="2" y2="60" stroke="#111827" stroke-width="2"/>
    `,
    ports: [
      {
        id: 'L',
        label: 'L',
        side: 'left',
        offset: 30 / 90,
        electricalType: 'ac_phase',
        voltage: 'AC220V',
      },
      {
        id: 'N',
        label: 'N',
        side: 'left',
        offset: 60 / 90,
        electricalType: 'ac_neutral',
        voltage: 'AC220V',
      },
    ],
  },
]
