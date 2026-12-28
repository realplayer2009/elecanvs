import type { DevicePort, ElectricalType, PortSide } from '@elecanvs/ir'
import type { SymbolDefinition } from './builtinSymbols.js'

/** A curated, one-click-installable set of custom symbols. */
export interface ExtensionSymbolPack {
  id: string
  nameZh: string
  nameEn: string
  descriptionZh: string
  descriptionEn: string
  version: string
  symbols: SymbolDefinition[]
}

function port(
  id: string,
  label: string,
  side: PortSide,
  offset: number,
  electricalType: ElectricalType,
): DevicePort {
  return { id, label, side, offset, electricalType }
}

interface ModuleBody {
  x: number
  y: number
  width: number
  height: number
}

interface ModuleSymbolSpec extends Omit<SymbolDefinition, 'svgBody'> {
  label: string
  subtitle?: string
  detail?: string
  body?: ModuleBody
}

/**
 * Draw a compact device/module body and explicit leads from every declared
 * port to the node boundary. Simple contacts and components do not use this
 * helper, so they remain free of decorative enclosing frames.
 */
function moduleSymbol({
  label,
  subtitle,
  detail = '',
  body,
  ...spec
}: ModuleSymbolSpec): SymbolDefinition {
  const box: ModuleBody = body ?? {
    x: 8,
    y: 10,
    width: spec.width - 16,
    height: spec.height - 20,
  }
  const centerX = box.x + box.width / 2
  const centerY = box.y + box.height / 2
  const leads = spec.ports
    .map((entry) => {
      const boundaryX =
        entry.side === 'left' ? 0 : entry.side === 'right' ? spec.width : entry.offset * spec.width
      const boundaryY =
        entry.side === 'top'
          ? 0
          : entry.side === 'bottom'
            ? spec.height
            : entry.offset * spec.height
      const bodyX =
        entry.side === 'left' ? box.x : entry.side === 'right' ? box.x + box.width : boundaryX
      const bodyY =
        entry.side === 'top' ? box.y : entry.side === 'bottom' ? box.y + box.height : boundaryY
      return `<line x1="${boundaryX}" y1="${boundaryY}" x2="${bodyX}" y2="${bodyY}" stroke="#0f172a" stroke-width="1.8"/>`
    })
    .join('\n      ')

  return {
    ...spec,
    svgBody: `
      <rect x="${box.x}" y="${box.y}" width="${box.width}" height="${box.height}" rx="2" fill="#f8fafc" stroke="#334155" stroke-width="1.8"/>
      ${detail}
      <text x="${centerX}" y="${centerY - (subtitle ? 2 : 3)}" text-anchor="middle" font-size="10" font-weight="600" fill="#0f172a">${label}</text>
      ${subtitle ? `<text x="${centerX}" y="${centerY + 10}" text-anchor="middle" font-size="7" fill="#475569">${subtitle}</text>` : ''}
      ${leads}
    `,
  }
}

interface BreakerFamilySpec {
  poles: 1 | 2 | 3 | 4
  name: string
  nameEn: string
  defaultSpec: string
  descriptionZh: string
  descriptionEn: string
  aliases: string[]
  keywords: string[]
}

/**
 * Multi-pole miniature circuit breaker (MCB / air switch): one GB/T 4728
 * breaker contact per pole, a red cross marking the protective function and
 * a dashed mechanical linkage line joining the poles.
 */
function miniatureCircuitBreaker(spec: BreakerFamilySpec): SymbolDefinition {
  const { poles } = spec
  const pitch = 22
  const width = pitch * (poles + 1)
  const height = 64
  const centers = Array.from({ length: poles }, (_, index) => pitch * (index + 1))
  const poleShapes = centers
    .map(
      (cx) => `
      <line x1="${cx}" y1="0" x2="${cx}" y2="18" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="${cx - 6}" y1="12" x2="${cx + 6}" y2="24" stroke="#b91c1c" stroke-width="1.8"/>
      <line x1="${cx + 6}" y1="12" x2="${cx - 6}" y2="24" stroke="#b91c1c" stroke-width="1.8"/>
      <line x1="${cx}" y1="48" x2="${cx - 10}" y2="21" stroke="#0f172a" stroke-width="2"/>
      <line x1="${cx}" y1="48" x2="${cx}" y2="${height}" stroke="#0f172a" stroke-width="1.8"/>`,
    )
    .join('')
  const linkage =
    poles > 1
      ? `
      <line x1="${centers[0]}" y1="36" x2="${centers[poles - 1]}" y2="36" stroke="#64748b" stroke-width="1.3" stroke-dasharray="3 3"/>`
      : ''
  const ports: DevicePort[] = [
    ...centers.map((cx, index) =>
      port(String(index * 2 + 1), String(index * 2 + 1), 'top', cx / width, 'ac_phase'),
    ),
    ...centers.map((cx, index) =>
      port(String(index * 2 + 2), String(index * 2 + 2), 'bottom', cx / width, 'ac_phase'),
    ),
  ]
  return {
    id: `mcb_${poles}p`,
    name: spec.name,
    nameEn: spec.nameEn,
    defaultTagPrefix: 'QF',
    category: '开关与保护',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    standardReference: 'GB/T 4728 多极断路器触点符号',
    usage: '表示多极微型断路器（空气开关），各极联动分合，提供过载、短路保护与手动隔离。',
    width,
    height,
    accent: '#b91c1c',
    defaultSpec: spec.defaultSpec,
    descriptionZh: spec.descriptionZh,
    descriptionEn: spec.descriptionEn,
    aliases: spec.aliases,
    keywords: spec.keywords,
    svgBody: `
      ${poleShapes}${linkage}
    `,
    ports,
  }
}

const GENERAL_ELECTRICAL_SYMBOLS: SymbolDefinition[] = [
  moduleSymbol({
    id: 'rcd_breaker',
    name: '漏电保护器 (RCD/RCCB)',
    nameEn: 'Residual Current Circuit Breaker (RCD/RCCB)',
    defaultTagPrefix: 'QF',
    category: '开关与保护',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    width: 56,
    height: 72,
    accent: '#dc2626',
    defaultSpec: 'AC230V 40A 30mA',
    descriptionZh: '检测剩余电流并在达到动作阈值时切断故障回路，用于人身触电与电气火灾防护。',
    descriptionEn:
      'Detects residual current and disconnects a faulty circuit at the trip threshold for shock and fire protection.',
    aliases: ['RCD', 'RCCB', '漏电开关', '剩余电流保护器', 'residual current breaker'],
    keywords: ['漏电保护', '剩余电流', '30mA', 'RCD', 'RCCB', 'earth leakage'],
    label: 'RCD',
    detail: `
      <ellipse cx="29" cy="48" rx="11" ry="7.5" fill="none" stroke="#dc2626" stroke-width="1.6"/>
      <line x1="24" y1="41.5" x2="24" y2="54.5" stroke="#0f172a" stroke-width="1.3"/>
      <line x1="34" y1="41.5" x2="34" y2="54.5" stroke="#0f172a" stroke-width="1.3"/>
      <text x="13" y="45" font-size="7" font-weight="700" fill="#dc2626">T</text>
    `,
    body: { x: 12, y: 12, width: 32, height: 48 },
    ports: [
      port('L_IN', 'L', 'top', 0.25, 'ac_phase'),
      port('N_IN', 'N', 'top', 0.75, 'ac_neutral'),
      port('L_OUT', 'L', 'bottom', 0.25, 'ac_phase'),
      port('N_OUT', 'N', 'bottom', 0.75, 'ac_neutral'),
    ],
  }),
  moduleSymbol({
    id: 'ovp_protector',
    name: '过欠压保护器 (OUP)',
    nameEn: 'Over/Undervoltage Protector (OUP)',
    defaultTagPrefix: 'OUP',
    category: '开关与保护',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    width: 56,
    height: 72,
    accent: '#d97706',
    defaultSpec: 'AC230V 160-280V',
    descriptionZh:
      '监测供电电压，在过电压、欠电压或延时异常时自动断开负载，恢复后可按设定重新合闸。',
    descriptionEn:
      'Monitors supply voltage and disconnects the load on overvoltage, undervoltage or timing faults before optional reclosure.',
    aliases: ['OUP', 'OVP', '过压保护', '欠压保护', 'over undervoltage relay'],
    keywords: ['过欠压', '电压保护', '自动重合', 'OUP', 'OVP', 'undervoltage'],
    label: 'OUP',
    detail: `
      <text x="28" y="54" text-anchor="middle" font-size="10" font-weight="600" fill="#92400e">U</text>
      <path d="M16 50 L21 50 L18.5 45 Z" fill="#92400e"/>
      <path d="M35 48 L40 48 L37.5 53 Z" fill="#92400e"/>
    `,
    body: { x: 12, y: 12, width: 32, height: 48 },
    ports: [
      port('L_IN', 'L', 'top', 0.25, 'ac_phase'),
      port('N_IN', 'N', 'top', 0.75, 'ac_neutral'),
      port('L_OUT', 'L', 'bottom', 0.25, 'ac_phase'),
      port('N_OUT', 'N', 'bottom', 0.75, 'ac_neutral'),
    ],
  }),
  {
    id: 'fuse_switch',
    name: '熔断器式隔离开关 (QS)',
    nameEn: 'Fuse Switch Disconnector',
    defaultTagPrefix: 'QS',
    category: '开关与保护',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    width: 56,
    height: 72,
    accent: '#b45309',
    defaultSpec: 'AC400V 63A',
    descriptionZh: '将隔离触头与熔断器组合在同一装置中，用于检修隔离和过载、短路保护。',
    descriptionEn:
      'Combines isolating contacts and fuse links in one device for maintenance isolation and overload or short-circuit protection.',
    aliases: ['QS', 'QF', '熔断器隔离', '刀熔开关', 'fuse isolator', 'switch fuse'],
    keywords: ['熔断器', '隔离开关', '刀熔', 'QS', 'QF', 'fuse switch', 'isolator'],
    svgBody: `
      <line x1="28" y1="0" x2="28" y2="16" stroke="#0f172a" stroke-width="1.8"/>
      <circle cx="28" cy="18" r="2.2" fill="#0f172a"/>
      <circle cx="28" cy="40" r="2.2" fill="#0f172a"/>
      <line x1="28" y1="40" x2="38" y2="22" stroke="#0f172a" stroke-width="2"/>
      <line x1="28" y1="42" x2="28" y2="46" stroke="#0f172a" stroke-width="1.8"/>
      <rect x="23" y="46" width="10" height="12" fill="#ffffff" stroke="#b45309" stroke-width="1.8"/>
      <line x1="28" y1="46" x2="28" y2="58" stroke="#b45309" stroke-width="1.6"/>
      <line x1="28" y1="58" x2="28" y2="72" stroke="#0f172a" stroke-width="1.8"/>
    `,
    ports: [port('1', '1', 'top', 0.5, 'ac_phase'), port('2', '2', 'bottom', 0.5, 'ac_phase')],
  },
  {
    id: 'knife_switch',
    name: '刀开关 (QS)',
    nameEn: 'Knife Switch',
    defaultTagPrefix: 'QS',
    category: '开关与保护',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    width: 56,
    height: 64,
    accent: '#334155',
    defaultSpec: 'AC400V 32A',
    descriptionZh: '利用可动刀闸接通或分断电路，常用于低压隔离、设备检修和现场电源投切。',
    descriptionEn:
      'Uses a movable blade to make or break a low-voltage circuit for isolation, maintenance and local supply switching.',
    aliases: ['QS', '闸刀开关', '刀闸', 'knife switch', 'blade switch'],
    keywords: ['刀开关', '隔离', '闸刀', 'QS', 'knife switch', 'isolation'],
    svgBody: `
      <line x1="28" y1="0" x2="28" y2="16" stroke="#0f172a" stroke-width="1.8"/>
      <circle cx="28" cy="18" r="2.2" fill="#0f172a"/>
      <circle cx="28" cy="44" r="2.2" fill="#0f172a"/>
      <line x1="28" y1="44" x2="40" y2="20" stroke="#0f172a" stroke-width="2.2"/>
      <line x1="28" y1="46" x2="28" y2="64" stroke="#0f172a" stroke-width="1.8"/>
    `,
    ports: [port('1', '1', 'top', 0.5, 'ac_phase'), port('2', '2', 'bottom', 0.5, 'ac_phase')],
  },
  {
    id: 'load_break_switch',
    name: '负荷开关 (QL)',
    nameEn: 'Load Break Switch',
    defaultTagPrefix: 'QL',
    category: '开关与保护',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    width: 56,
    height: 64,
    accent: '#b45309',
    defaultSpec: 'AC400V 63A',
    descriptionZh: '可接通和分断额定负荷电流，并提供可见隔离功能；不用于切断短路电流。',
    descriptionEn:
      'Makes and breaks rated load current and provides visible isolation, but is not intended to interrupt short-circuit current.',
    aliases: ['QL', '负荷隔离开关', '高压负荷开关', 'load break switch'],
    keywords: ['负荷开关', '隔离', 'QL', 'load break', 'switch'],
    svgBody: `
      <line x1="28" y1="0" x2="28" y2="14" stroke="#0f172a" stroke-width="1.8"/>
      <circle cx="28" cy="16" r="2.2" fill="#0f172a"/>
      <circle cx="28" cy="46" r="2.2" fill="#0f172a"/>
      <line x1="28" y1="46" x2="40" y2="18" stroke="#0f172a" stroke-width="2.2"/>
      <path d="M18 28h6M32 28h6" stroke="#b45309" stroke-width="1.8" fill="none"/>
      <line x1="28" y1="48" x2="28" y2="64" stroke="#0f172a" stroke-width="1.8"/>
    `,
    ports: [port('1', '1', 'top', 0.5, 'ac_phase'), port('2', '2', 'bottom', 0.5, 'ac_phase')],
  },
  {
    id: 'pushbutton_lamp',
    name: '带灯按钮 (S)',
    nameEn: 'Illuminated Pushbutton',
    defaultTagPrefix: 'S',
    category: '主令电器',
    domain: 'hybrid',
    standard: 'IEC 60617',
    width: 56,
    height: 64,
    accent: '#16a34a',
    defaultSpec: 'DC24V LED',
    descriptionZh: '将瞬时按钮触点与内置指示灯组合，用于设备启动、停止及状态确认。',
    descriptionEn:
      'Combines a momentary pushbutton contact with an integrated indicator for start, stop and state acknowledgement.',
    aliases: ['S', '带灯按钮开关', ' illuminated pushbutton', 'lit pushbutton'],
    keywords: ['按钮', '带灯', '指示灯', 'pushbutton', 'illuminated', 'momentary'],
    svgBody: `
      <line x1="28" y1="0" x2="28" y2="20" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="28" y1="44" x2="28" y2="64" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="0" y1="32" x2="16" y2="32" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="40" y1="32" x2="56" y2="32" stroke="#0f172a" stroke-width="1.8"/>
      <circle cx="28" cy="32" r="12" fill="#f0fdf4" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="21" y1="25" x2="35" y2="39" stroke="#16a34a" stroke-width="1.8"/>
      <line x1="35" y1="25" x2="21" y2="39" stroke="#16a34a" stroke-width="1.8"/>
    `,
    ports: [
      port('13', '13', 'top', 0.5, 'contact_no'),
      port('14', '14', 'bottom', 0.5, 'contact_no'),
      port('LED+', 'LED+', 'left', 0.5, 'power_pos'),
      port('LED-', 'LED-', 'right', 0.5, 'power_neg'),
    ],
  },
  {
    id: 'reset_pushbutton',
    name: '复位按钮 (S)',
    nameEn: 'Reset Pushbutton',
    defaultTagPrefix: 'S',
    category: '主令电器',
    domain: 'hybrid',
    standard: 'IEC 60617',
    width: 48,
    height: 56,
    accent: '#2563eb',
    defaultSpec: '1NO',
    descriptionZh: '用于故障复位、报警确认或手动重新启动，释放后触点恢复常态。',
    descriptionEn:
      'Used for fault reset, alarm acknowledgement or manual restart; its contact returns to normal after release.',
    aliases: ['S', '复位开关', '重置按钮', 'reset pushbutton', 'reset switch'],
    keywords: ['复位', '重置', '按钮', 'reset', 'pushbutton', 'restart'],
    svgBody: `
      <line x1="24" y1="0" x2="24" y2="12" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="14" y1="12" x2="34" y2="12" stroke="#0f172a" stroke-width="2"/>
      <line x1="24" y1="12" x2="24" y2="22" stroke="#0f172a" stroke-width="1.8"/>
      <circle cx="24" cy="30" r="8" fill="#eff6ff" stroke="#0f172a" stroke-width="1.8"/>
      <path d="M30 23a8 8 0 1 0 3 9" fill="none" stroke="#2563eb" stroke-width="1.8"/>
      <polyline points="30,19 30,25 24,25" fill="none" stroke="#2563eb" stroke-width="1.8"/>
      <line x1="24" y1="38" x2="24" y2="56" stroke="#0f172a" stroke-width="1.8"/>
    `,
    ports: [
      port('13', '13', 'top', 0.5, 'contact_no'),
      port('14', '14', 'bottom', 0.5, 'contact_no'),
    ],
  },
  {
    id: 'rotary_switch',
    name: '旋钮开关 (SA)',
    nameEn: 'Rotary Selector Switch',
    defaultTagPrefix: 'SA',
    category: '主令电器',
    domain: 'hybrid',
    standard: 'IEC 60617',
    width: 48,
    height: 56,
    accent: '#475569',
    defaultSpec: '3-position',
    descriptionZh: '通过旋转旋钮选择控制模式或量程，适用于手动/自动、就地/远方等切换。',
    descriptionEn:
      'Selects control modes or ranges by rotating a knob, such as manual/auto or local/remote operation.',
    aliases: ['SA', '旋转开关', '选择开关', 'rotary switch', 'selector knob'],
    keywords: ['旋钮', '选择开关', '档位', 'rotary', 'selector', 'switch'],
    svgBody: `
      <line x1="24" y1="0" x2="24" y2="14" stroke="#0f172a" stroke-width="1.8"/>
      <circle cx="24" cy="30" r="10" fill="#f8fafc" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="24" y1="30" x2="32" y2="22" stroke="#475569" stroke-width="2.2"/>
      <path d="M15 36a11 11 0 0 1 18 0" fill="none" stroke="#94a3b8" stroke-width="1.4"/>
      <line x1="24" y1="40" x2="24" y2="56" stroke="#0f172a" stroke-width="1.8"/>
    `,
    ports: [
      port('COM', 'COM', 'top', 0.5, 'generic'),
      port('NO', 'NO', 'bottom', 0.5, 'contact_no'),
    ],
  },
  {
    id: 'alarm_bell',
    name: '报警电铃 (HA)',
    nameEn: 'Alarm Bell',
    defaultTagPrefix: 'HA',
    category: '信号与报警',
    domain: 'hybrid',
    standard: 'IEC 60617',
    width: 56,
    height: 48,
    accent: '#d97706',
    defaultSpec: 'AC220V',
    descriptionZh: '通电后敲击铃碗发出声音，用于设备故障、工艺报警和操作提示。',
    descriptionEn:
      'Sounds a struck bell when energised for equipment faults, process alarms and operator notification.',
    aliases: ['HA', '电铃', '警铃', 'alarm bell', 'electric bell'],
    keywords: ['电铃', '报警', '警铃', 'bell', 'alarm', 'audible'],
    svgBody: `
      <line x1="0" y1="24" x2="18" y2="24" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="38" y1="24" x2="56" y2="24" stroke="#0f172a" stroke-width="1.8"/>
      <path d="M18 34H38L35 28V22A7 7 0 0 0 21 22V28Z" fill="#fffbeb" stroke="#0f172a" stroke-width="1.8"/>
      <circle cx="28" cy="38" r="2.2" fill="#d97706"/>
      <line x1="28" y1="10" x2="28" y2="13" stroke="#0f172a" stroke-width="1.8"/>
    `,
    ports: [port('1', '1', 'left', 0.5, 'generic'), port('2', '2', 'right', 0.5, 'generic')],
  },
  {
    id: 'alarm_siren',
    name: '报警警笛 (HA)',
    nameEn: 'Alarm Siren',
    defaultTagPrefix: 'HA',
    category: '信号与报警',
    domain: 'hybrid',
    standard: 'IEC 60617',
    width: 56,
    height: 48,
    accent: '#dc2626',
    defaultSpec: 'DC24V 105dB',
    descriptionZh: '电子警笛产生连续或变频报警音，用于优先级较高的安全与故障告警。',
    descriptionEn:
      'An electronic siren produces continuous or frequency-swept warning tones for high-priority safety and fault alarms.',
    aliases: ['HA', '警笛', '电子蜂鸣器', 'alarm siren', 'sounder'],
    keywords: ['警笛', '声报警', '电子警笛', 'siren', 'alarm', 'sounder'],
    svgBody: `
      <line x1="0" y1="24" x2="14" y2="24" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="42" y1="24" x2="56" y2="24" stroke="#0f172a" stroke-width="1.8"/>
      <rect x="14" y="18" width="22" height="12" rx="2" fill="#fef2f2" stroke="#0f172a" stroke-width="1.8"/>
      <path d="M40 18a10 10 0 0 1 0 12M44 14a15 15 0 0 1 0 20" fill="none" stroke="#dc2626" stroke-width="1.8"/>
      <line x1="20" y1="15" x2="30" y2="15" stroke="#0f172a" stroke-width="1.8"/>
    `,
    ports: [port('+', '+', 'left', 0.5, 'power_pos'), port('-', '-', 'right', 0.5, 'power_neg')],
  },
  {
    id: 'alarm_horn',
    name: '报警喇叭 (HA)',
    nameEn: 'Alarm Horn Loudspeaker',
    defaultTagPrefix: 'HA',
    category: '信号与报警',
    domain: 'hybrid',
    standard: 'IEC 60617',
    width: 56,
    height: 48,
    accent: '#b45309',
    defaultSpec: 'AC220V',
    descriptionZh: '将电信号转换为定向声音信号，常用于行车、港口和工业现场的远距离提示。',
    descriptionEn:
      'Converts an electrical signal into directional sound for long-range notification in industrial and outdoor applications.',
    aliases: ['HA', '喇叭', '号角扬声器', 'alarm horn', 'loudspeaker'],
    keywords: ['喇叭', '号角', '扬声器', 'horn', 'loudspeaker', 'alarm'],
    svgBody: `
      <line x1="0" y1="24" x2="12" y2="24" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="44" y1="24" x2="56" y2="24" stroke="#0f172a" stroke-width="1.8"/>
      <path d="M12 20H20L44 10V38L20 28H12Z" fill="#fffbeb" stroke="#0f172a" stroke-width="1.8"/>
      <path d="M47 17L52 14M47 31L52 34" stroke="#b45309" stroke-width="1.8" fill="none"/>
    `,
    ports: [port('1', '1', 'left', 0.5, 'generic'), port('2', '2', 'right', 0.5, 'generic')],
  },
  {
    id: 'rectifier_bridge',
    name: '整流桥 (U)',
    nameEn: 'Bridge Rectifier',
    defaultTagPrefix: 'U',
    category: '电子元件',
    domain: 'hybrid',
    standard: 'IEC 60617',
    width: 64,
    height: 64,
    accent: '#0369a1',
    defaultSpec: 'AC24V / DC24V 2A',
    descriptionZh: '由四只整流二极管组成桥式拓扑，将交流输入转换为单向直流输出。',
    descriptionEn:
      'Uses four rectifier diodes in a bridge topology to convert an AC input into unidirectional DC output.',
    aliases: ['U', '桥式整流器', '整流桥堆', 'bridge rectifier', 'rectifier bridge'],
    keywords: ['整流桥', '二极管', 'AC-DC', 'bridge rectifier', 'rectifier'],
    svgBody: `
      <line x1="0" y1="32" x2="10" y2="32" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="54" y1="32" x2="64" y2="32" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="32" y1="0" x2="32" y2="10" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="32" y1="54" x2="32" y2="64" stroke="#0f172a" stroke-width="1.8"/>
      <polygon points="32,10 54,32 32,54 10,32" fill="#f0f9ff" stroke="#0f172a" stroke-width="1.8"/>
      <g fill="#0369a1" stroke="#0369a1" stroke-width="1" stroke-linejoin="round">
        <polygon points="21,27 15,21 24,18"/>
        <line x1="21" y1="15" x2="27" y2="21" stroke-width="1.6"/>
        <polygon points="49,21 43,27 40,18"/>
        <line x1="43" y1="15" x2="37" y2="21" stroke-width="1.6"/>
        <polygon points="27,43 21,49 18,40"/>
        <line x1="21" y1="37" x2="15" y2="43" stroke-width="1.6"/>
        <polygon points="43,49 37,43 46,40"/>
        <line x1="49" y1="43" x2="43" y2="37" stroke-width="1.6"/>
      </g>
    `,
    ports: [
      port('AC1', 'AC1', 'left', 0.5, 'ac_phase'),
      port('AC2', 'AC2', 'right', 0.5, 'ac_neutral'),
      port('DC+', '+', 'top', 0.5, 'power_pos'),
      port('DC-', '-', 'bottom', 0.5, 'power_neg'),
    ],
  },
  {
    id: 'zener_diode',
    name: '稳压二极管 (D)',
    nameEn: 'Zener Diode',
    defaultTagPrefix: 'D',
    category: '电子元件',
    domain: 'hybrid',
    standard: 'IEC 60617',
    width: 56,
    height: 40,
    accent: '#7c3aed',
    defaultSpec: '5.1V 1W',
    descriptionZh: '利用反向击穿区稳压特性，为参考电压、钳位和浪涌保护电路提供稳定电压。',
    descriptionEn:
      'Operates in reverse breakdown to provide voltage references, clamping and surge protection with a stable voltage.',
    aliases: ['D', '稳压管', '齐纳二极管', 'zener diode', 'voltage regulator diode'],
    keywords: ['稳压二极管', '齐纳', '钳位', 'zener', 'diode', 'voltage reference'],
    svgBody: `
      <line x1="0" y1="20" x2="18" y2="20" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="34" y1="20" x2="56" y2="20" stroke="#0f172a" stroke-width="1.8"/>
      <polygon points="18,11 34,20 18,29" fill="#ffffff" stroke="#0f172a" stroke-width="1.8"/>
      <path d="M29,7 L34,11 L34,29 L39,33" fill="none" stroke="#7c3aed" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    `,
    ports: [port('A', 'A', 'left', 0.5, 'generic'), port('K', 'K', 'right', 0.5, 'generic')],
  },
  {
    id: 'pnp_transistor',
    name: 'PNP 三极管 (V)',
    nameEn: 'PNP Bipolar Transistor',
    defaultTagPrefix: 'V',
    category: '电子元件',
    domain: 'hybrid',
    standard: 'IEC 60617',
    width: 56,
    height: 64,
    accent: '#7c3aed',
    defaultSpec: 'S8050',
    descriptionZh: '电流由发射极流入、集电极流出的双极型三极管，用于放大、开关和驱动电路。',
    descriptionEn:
      'A bipolar transistor with conventional current flowing from emitter to collector, used for amplification, switching and driver circuits.',
    aliases: ['V', 'PNP', '三极管', 'pnp transistor', 'bjt'],
    keywords: ['PNP', '三极管', '放大', '开关', 'transistor', 'bjt'],
    svgBody: `
      <line x1="0" y1="32" x2="22" y2="32" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="22" y1="16" x2="22" y2="48" stroke="#0f172a" stroke-width="2.2"/>
      <line x1="22" y1="25" x2="40" y2="16" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="40" y1="16" x2="56" y2="16" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="22" y1="39" x2="40" y2="48" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="40" y1="48" x2="56" y2="48" stroke="#0f172a" stroke-width="1.8"/>
      <polygon points="24,40 34,40 31,47" fill="#7c3aed"/>
    `,
    ports: [
      port('B', 'B', 'left', 0.5, 'generic'),
      port('C', 'C', 'right', 0.25, 'generic'),
      port('E', 'E', 'right', 0.75, 'generic'),
    ],
  },
  {
    id: 'pmos_transistor',
    name: 'P 沟道 MOSFET (V)',
    nameEn: 'P-Channel MOSFET',
    defaultTagPrefix: 'V',
    category: '电子元件',
    domain: 'hybrid',
    standard: 'IEC 60617',
    width: 56,
    height: 64,
    accent: '#7c3aed',
    defaultSpec: '-20V P-MOS',
    descriptionZh: '电压控制的 P 沟道场效应管，常用于高边开关、负载驱动和电源反接保护。',
    descriptionEn:
      'A voltage-controlled P-channel field-effect transistor used for high-side switching, load driving and reverse-polarity protection.',
    aliases: ['V', 'PMOS', 'P-MOS', 'p channel mosfet', 'p-channel mosfet'],
    keywords: ['P沟道', 'MOSFET', '场效应管', 'PMOS', 'high side', 'transistor'],
    svgBody: `
      <line x1="0" y1="32" x2="18" y2="32" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="18" y1="16" x2="18" y2="48" stroke="#0f172a" stroke-width="2"/>
      <line x1="26" y1="14" x2="26" y2="24" stroke="#7c3aed" stroke-width="2.2"/>
      <line x1="26" y1="27" x2="26" y2="37" stroke="#7c3aed" stroke-width="2.2"/>
      <line x1="26" y1="40" x2="26" y2="50" stroke="#7c3aed" stroke-width="2.2"/>
      <line x1="26" y1="16" x2="56" y2="16" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="26" y1="32" x2="40" y2="32" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="40" y1="32" x2="40" y2="48" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="26" y1="48" x2="56" y2="48" stroke="#0f172a" stroke-width="1.8"/>
      <polygon points="39,32 30,27 30,37" fill="#7c3aed"/>
    `,
    ports: [
      port('G', 'G', 'left', 0.5, 'generic'),
      port('D', 'D', 'right', 0.25, 'generic'),
      port('S', 'S', 'right', 0.75, 'generic'),
    ],
  },
  {
    id: 'igbt',
    name: '绝缘栅双极晶体管 (IGBT)',
    nameEn: 'Insulated-Gate Bipolar Transistor (IGBT)',
    defaultTagPrefix: 'V',
    category: '电子元件',
    domain: 'hybrid',
    standard: 'IEC 60617',
    width: 56,
    height: 64,
    accent: '#7c3aed',
    defaultSpec: '600V 30A',
    descriptionZh: '结合 MOSFET 栅极控制与双极型导电能力，用于变频器、逆变器和电机驱动。',
    descriptionEn:
      'Combines MOSFET gate control with bipolar conduction for inverters, variable-frequency drives and motor drives.',
    aliases: ['V', 'IGBT', '绝缘栅双极型晶体管', 'insulated gate bipolar transistor'],
    keywords: ['IGBT', '绝缘栅', '逆变', '变频', 'transistor', 'inverter'],
    svgBody: `
      <line x1="0" y1="32" x2="20" y2="32" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="20" y1="18" x2="20" y2="46" stroke="#0f172a" stroke-width="2"/>
      <line x1="32" y1="18" x2="32" y2="46" stroke="#0f172a" stroke-width="2"/>
      <line x1="32" y1="24" x2="40" y2="16" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="40" y1="16" x2="56" y2="16" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="32" y1="40" x2="40" y2="48" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="40" y1="48" x2="56" y2="48" stroke="#0f172a" stroke-width="1.8"/>
      <text x="44" y="30" text-anchor="middle" font-size="7" fill="#6d28d9">IGBT</text>
    `,
    ports: [
      port('G', 'G', 'left', 0.5, 'generic'),
      port('C', 'C', 'right', 0.25, 'generic'),
      port('E', 'E', 'right', 0.75, 'generic'),
    ],
  },
  {
    id: 'scr',
    name: '晶闸管 (SCR)',
    nameEn: 'Silicon-Controlled Rectifier (SCR)',
    defaultTagPrefix: 'V',
    category: '电子元件',
    domain: 'hybrid',
    standard: 'IEC 60617',
    width: 56,
    height: 64,
    accent: '#b45309',
    defaultSpec: '600V 20A',
    descriptionZh: '栅极触发后维持导通的单向功率器件，用于可控整流、调压和交流开关。',
    descriptionEn:
      'A unidirectional power device that latches on after a gate pulse, used for controlled rectification, voltage regulation and AC switching.',
    aliases: ['V', 'SCR', '可控硅', '晶闸管', 'thyristor', 'silicon controlled rectifier'],
    keywords: ['晶闸管', '可控硅', 'SCR', 'thyristor', 'controlled rectifier'],
    svgBody: `
      <line x1="28" y1="0" x2="28" y2="18" stroke="#0f172a" stroke-width="1.8"/>
      <polyline points="20,18 36,18 28,34" fill="none" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="20" y1="34" x2="36" y2="34" stroke="#b45309" stroke-width="1.8"/>
      <line x1="28" y1="34" x2="28" y2="64" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="0" y1="48" x2="22" y2="48" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="22" y1="48" x2="28" y2="38" stroke="#0f172a" stroke-width="1.8"/>
      <text x="44" y="44" text-anchor="middle" font-size="7" fill="#92400e">G</text>
    `,
    ports: [
      port('A', 'A', 'top', 0.5, 'generic'),
      port('K', 'K', 'bottom', 0.5, 'generic'),
      port('G', 'G', 'left', 0.75, 'generic'),
    ],
  },
  {
    id: 'optocoupler',
    name: '光耦合器 (U)',
    nameEn: 'Optocoupler',
    defaultTagPrefix: 'U',
    category: '电子元件',
    domain: 'hybrid',
    standard: 'IEC 60617',
    width: 64,
    height: 56,
    accent: '#059669',
    defaultSpec: 'PC817',
    descriptionZh: '通过光信号耦合输入与输出，实现电气隔离、电平转换和干扰抑制。',
    descriptionEn:
      'Couples input and output through light to provide electrical isolation, level shifting and noise suppression.',
    aliases: ['U', '光耦', '光电隔离器', 'optocoupler', 'opto-isolator'],
    keywords: ['光耦', '光电隔离', '隔离', 'optocoupler', 'opto isolator', 'PC817'],
    svgBody: `
      <line x1="0" y1="14" x2="12" y2="14" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="12" y1="14" x2="16" y2="20" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="0" y1="42" x2="12" y2="42" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="12" y1="42" x2="16" y2="36" stroke="#0f172a" stroke-width="1.8"/>
      <polyline points="16,20 28,28 16,36" fill="none" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="28" y1="20" x2="28" y2="36" stroke="#059669" stroke-width="1.8"/>
      <line x1="32" y1="6" x2="32" y2="50" stroke="#94a3b8" stroke-width="1.2" stroke-dasharray="3 3"/>
      <line x1="40" y1="20" x2="40" y2="36" stroke="#0f172a" stroke-width="2"/>
      <line x1="40" y1="24" x2="48" y2="14" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="48" y1="14" x2="64" y2="14" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="40" y1="40" x2="48" y2="42" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="48" y1="42" x2="64" y2="42" stroke="#0f172a" stroke-width="1.8"/>
      <polyline points="28,24 35,27 28,30" fill="none" stroke="#059669" stroke-width="1.4"/>
      <polyline points="28,30 35,33 28,36" fill="none" stroke="#059669" stroke-width="1.4"/>
    `,
    ports: [
      port('A', 'A', 'left', 0.25, 'generic'),
      port('K', 'K', 'left', 0.75, 'generic'),
      port('C', 'C', 'right', 0.25, 'generic'),
      port('E', 'E', 'right', 0.75, 'generic'),
    ],
  },
  {
    id: 'triac',
    name: '双向可控硅 (T)',
    nameEn: 'Triode for Alternating Current (TRIAC)',
    defaultTagPrefix: 'V',
    category: '电子元件',
    domain: 'hybrid',
    standard: 'IEC 60617',
    width: 56,
    height: 64,
    accent: '#b45309',
    defaultSpec: '600V 20A',
    descriptionZh: '可在两个方向导通的两端主回路功率器件，用于交流调光、调速和调功。',
    descriptionEn:
      'A bidirectional two-terminal power device used for AC dimming, speed control and phase-angle power regulation.',
    aliases: ['V', 'TRIAC', '双向晶闸管', '双向可控硅', 'triac'],
    keywords: ['双向可控硅', '双向晶闸管', 'TRIAC', 'AC调光', 'triac', 'thyristor'],
    svgBody: `
      <line x1="28" y1="0" x2="28" y2="18" stroke="#0f172a" stroke-width="1.8"/>
      <polyline points="20,18 36,18 28,30 20,18" fill="none" stroke="#0f172a" stroke-width="1.8"/>
      <polyline points="36,46 20,46 28,34 36,46" fill="none" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="20" y1="30" x2="36" y2="30" stroke="#b45309" stroke-width="1.8"/>
      <line x1="20" y1="34" x2="36" y2="34" stroke="#b45309" stroke-width="1.8"/>
      <line x1="28" y1="46" x2="28" y2="64" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="0" y1="48" x2="22" y2="48" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="22" y1="48" x2="28" y2="38" stroke="#0f172a" stroke-width="1.8"/>
    `,
    ports: [
      port('T1', 'T1', 'top', 0.5, 'generic'),
      port('T2', 'T2', 'bottom', 0.5, 'generic'),
      port('G', 'G', 'left', 0.75, 'generic'),
    ],
  },
  {
    id: 'single_phase_motor',
    name: '单相电机 (M)',
    nameEn: 'Single-Phase Motor',
    defaultTagPrefix: 'M',
    category: '动力设备',
    domain: 'hybrid',
    standard: 'IEC 60617',
    width: 56,
    height: 56,
    accent: '#0f172a',
    defaultSpec: 'AC220V 0.75kW',
    descriptionZh: '使用单相交流电源驱动的电机，常用于风机、泵、压缩机和小型机械。',
    descriptionEn:
      'A motor driven by single-phase AC power, commonly used for fans, pumps, compressors and small machinery.',
    aliases: ['M', '单相电动机', '单相马达', 'single phase motor', '1-phase motor'],
    keywords: ['单相电机', '交流电机', '风机', 'single phase', 'motor', 'AC220V'],
    svgBody: `
      <line x1="28" y1="0" x2="28" y2="8" stroke="#0f172a" stroke-width="1.8"/>
      <circle cx="28" cy="28" r="20" fill="#ffffff" stroke="#0f172a" stroke-width="1.8"/>
      <text x="28" y="30" text-anchor="middle" font-size="14" font-weight="600" fill="#0f172a">M</text>
      <text x="28" y="41" text-anchor="middle" font-size="8" fill="#475569">1~</text>
      <line x1="28" y1="48" x2="28" y2="56" stroke="#0f172a" stroke-width="1.8"/>
    `,
    ports: [port('L', 'L', 'top', 0.5, 'ac_phase'), port('N', 'N', 'bottom', 0.5, 'ac_neutral')],
  },
  {
    id: 'dc_motor',
    name: '直流电机 (M)',
    nameEn: 'DC Motor',
    defaultTagPrefix: 'M',
    category: '动力设备',
    domain: 'hybrid',
    standard: 'IEC 60617',
    width: 56,
    height: 56,
    accent: '#0f172a',
    defaultSpec: 'DC24V 100W',
    descriptionZh: '使用直流电源驱动的电机，具有调速范围宽、启动转矩大等特点。',
    descriptionEn:
      'A motor powered by DC with a wide speed range and high starting torque for positioning, traction and automation.',
    aliases: ['M', '直流电动机', '直流马达', 'dc motor', 'direct current motor'],
    keywords: ['直流电机', 'DC电机', '调速', 'dc motor', 'brushed motor'],
    svgBody: `
      <line x1="28" y1="0" x2="28" y2="8" stroke="#0f172a" stroke-width="1.8"/>
      <circle cx="28" cy="28" r="20" fill="#ffffff" stroke="#0f172a" stroke-width="1.8"/>
      <text x="28" y="30" text-anchor="middle" font-size="14" font-weight="600" fill="#0f172a">M</text>
      <text x="28" y="41" text-anchor="middle" font-size="8" fill="#475569">DC</text>
      <line x1="28" y1="48" x2="28" y2="56" stroke="#0f172a" stroke-width="1.8"/>
    `,
    ports: [port('+', '+', 'top', 0.5, 'power_pos'), port('-', '-', 'bottom', 0.5, 'power_neg')],
  },
  {
    id: 'stepper_motor',
    name: '步进电机 (M)',
    nameEn: 'Stepper Motor',
    defaultTagPrefix: 'M',
    category: '动力设备',
    domain: 'hybrid',
    standard: 'IEC 60617',
    width: 64,
    height: 56,
    accent: '#0f172a',
    defaultSpec: '2-phase 1.8A',
    descriptionZh: '按脉冲信号分步转动的电机，常用于需要开环定位的送料、打印和自动化设备。',
    descriptionEn:
      'A motor that moves in discrete steps from pulse signals for open-loop positioning in feeders, printers and automation equipment.',
    aliases: ['M', '步进电动机', '脉冲电机', 'stepper motor', 'stepping motor'],
    keywords: ['步进电机', '脉冲', '定位', 'stepper', 'motor', '2-phase'],
    svgBody: `
      <line x1="0" y1="14" x2="17.7" y2="14" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="0" y1="42" x2="17.7" y2="42" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="46.3" y1="14" x2="64" y2="14" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="46.3" y1="42" x2="64" y2="42" stroke="#0f172a" stroke-width="1.8"/>
      <circle cx="32" cy="28" r="20" fill="#ffffff" stroke="#0f172a" stroke-width="1.8"/>
      <text x="32" y="30" text-anchor="middle" font-size="14" font-weight="600" fill="#0f172a">M</text>
      <text x="32" y="41" text-anchor="middle" font-size="8" fill="#475569">STEP</text>
    `,
    ports: [
      port('A+', 'A+', 'left', 0.25, 'generic'),
      port('A-', 'A-', 'left', 0.75, 'generic'),
      port('B+', 'B+', 'right', 0.25, 'generic'),
      port('B-', 'B-', 'right', 0.75, 'generic'),
    ],
  },
  {
    id: 'pmsm_motor',
    name: '永磁同步电机 (M)',
    nameEn: 'Permanent-Magnet Synchronous Motor (PMSM)',
    defaultTagPrefix: 'M',
    category: '动力设备',
    domain: 'hybrid',
    standard: 'IEC 60617',
    width: 56,
    height: 56,
    accent: '#0f172a',
    defaultSpec: '3-phase 400W',
    descriptionZh: '转子采用永磁体的三相同步电机，效率高、转矩密度大，常用于伺服与节能驱动。',
    descriptionEn:
      'A three-phase synchronous motor with permanent-magnet rotor, offering high efficiency and torque density for servo and efficient drives.',
    aliases: ['M', 'PMSM', '永磁同步电动机', 'permanent magnet synchronous motor'],
    keywords: ['永磁同步', 'PMSM', '伺服电机', '三相', 'permanent magnet', 'motor'],
    svgBody: `
      <line x1="0" y1="14" x2="16.7" y2="14" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="39.3" y1="14" x2="56" y2="14" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="39.3" y1="42" x2="56" y2="42" stroke="#0f172a" stroke-width="1.8"/>
      <circle cx="28" cy="28" r="18" fill="#ffffff" stroke="#0f172a" stroke-width="1.8"/>
      <text x="28" y="30" text-anchor="middle" font-size="13" font-weight="600" fill="#0f172a">M</text>
      <text x="28" y="40" text-anchor="middle" font-size="7" fill="#475569">PM</text>
    `,
    ports: [
      port('U', 'U', 'left', 0.25, 'ac_phase'),
      port('V', 'V', 'right', 0.25, 'ac_phase'),
      port('W', 'W', 'right', 0.75, 'ac_phase'),
    ],
  },
  {
    id: 'generator',
    name: '发电机 (G)',
    nameEn: 'Generator',
    defaultTagPrefix: 'G',
    category: '动力设备',
    domain: 'hybrid',
    standard: 'IEC 60617',
    width: 56,
    height: 56,
    accent: '#0f172a',
    defaultSpec: 'AC230V 2kW',
    descriptionZh: '将机械能转换为电能的旋转电机，用于备用电源、移动电站和能量回收。',
    descriptionEn:
      'A rotating machine that converts mechanical energy into electrical energy for standby power, mobile plants and energy recovery.',
    aliases: ['G', '发电机组', '同步发电机', 'generator', 'alternator'],
    keywords: ['发电机', '备用电源', 'G', 'generator', 'alternator'],
    svgBody: `
      <line x1="28" y1="0" x2="28" y2="8" stroke="#0f172a" stroke-width="1.8"/>
      <circle cx="28" cy="28" r="20" fill="#ffffff" stroke="#0f172a" stroke-width="1.8"/>
      <text x="28" y="34" text-anchor="middle" font-size="16" font-weight="600" fill="#0f172a">G</text>
      <line x1="28" y1="48" x2="28" y2="56" stroke="#0f172a" stroke-width="1.8"/>
    `,
    ports: [port('L', 'L', 'top', 0.5, 'ac_phase'), port('N', 'N', 'bottom', 0.5, 'ac_neutral')],
  },
  {
    id: 'battery',
    name: '蓄电池 (GB)',
    nameEn: 'Storage Battery',
    defaultTagPrefix: 'GB',
    category: '电源与配电',
    domain: 'hybrid',
    standard: 'IEC 60617',
    width: 56,
    height: 48,
    accent: '#dc2626',
    defaultSpec: 'DC12V 7Ah',
    descriptionZh: '可充放电的化学电源，用于直流控制、UPS、启动和应急照明储能。',
    descriptionEn:
      'A rechargeable chemical power source for DC control, UPS, starting and emergency-lighting energy storage.',
    aliases: ['GB', '电池组', '蓄电池组', 'storage battery', 'battery pack'],
    keywords: ['蓄电池', '电池', '储能', 'battery', 'DC12V', 'rechargeable'],
    svgBody: `
      <line x1="0" y1="24" x2="18" y2="24" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="18" y1="10" x2="18" y2="38" stroke="#0f172a" stroke-width="2"/>
      <line x1="26" y1="16" x2="26" y2="32" stroke="#0f172a" stroke-width="2"/>
      <line x1="34" y1="10" x2="34" y2="38" stroke="#0f172a" stroke-width="2"/>
      <line x1="42" y1="16" x2="42" y2="32" stroke="#0f172a" stroke-width="2"/>
      <line x1="42" y1="24" x2="56" y2="24" stroke="#0f172a" stroke-width="1.8"/>
      <text x="18" y="8" text-anchor="middle" font-size="8" fill="#dc2626">+</text>
      <text x="42" y="8" text-anchor="middle" font-size="8" fill="#475569">-</text>
    `,
    ports: [port('+', '+', 'left', 0.5, 'power_pos'), port('-', '-', 'right', 0.5, 'power_neg')],
  },
  moduleSymbol({
    id: 'ups',
    name: '不间断电源 (UPS)',
    nameEn: 'Uninterruptible Power Supply (UPS)',
    defaultTagPrefix: 'UPS',
    category: '电源与配电',
    domain: 'power-secondary',
    standard: 'IEC 60617',
    width: 72,
    height: 72,
    accent: '#059669',
    defaultSpec: '1000VA 720W',
    descriptionZh: '在市电中断或异常时继续为关键负载供电，并为后端设备提供稳压与备用储能。',
    descriptionEn:
      'Keeps critical loads powered during mains failure or disturbance while providing regulation and backup energy storage.',
    aliases: ['UPS', '不间断电源', '在线式UPS', 'uninterruptible power supply'],
    keywords: ['UPS', '不间断电源', '备用电源', '储能', 'uninterruptible', 'power supply'],
    label: 'UPS',
    detail: '<text x="36" y="49" text-anchor="middle" font-size="8" fill="#047857">AC / DC</text>',
    body: { x: 12, y: 12, width: 48, height: 48 },
    ports: [
      port('AC_L', 'L', 'left', 0.25, 'ac_phase'),
      port('AC_N', 'N', 'left', 0.75, 'ac_neutral'),
      port('OUT_L', 'OUT', 'right', 0.5, 'ac_phase'),
      port('BAT', 'BAT', 'bottom', 0.5, 'power_pos'),
    ],
  }),
  {
    id: 'socket',
    name: '电源插座 (XS)',
    nameEn: 'Power Socket',
    defaultTagPrefix: 'XS',
    category: '电源与配电',
    domain: 'hybrid',
    standard: 'GB/T 4728',
    width: 48,
    height: 48,
    accent: '#334155',
    defaultSpec: 'AC250V 10A',
    descriptionZh: '提供可拆卸的交流电源接口，用于设备供电、测试和临时检修接入。',
    descriptionEn:
      'Provides a removable AC power interface for equipment supply, testing and temporary maintenance connections.',
    aliases: ['XS', '插座', '电源插座', 'power socket', 'outlet'],
    keywords: ['插座', '电源接口', 'XS', 'socket', 'outlet', 'AC250V'],
    svgBody: `
      <line x1="0" y1="24" x2="14" y2="24" stroke="#0f172a" stroke-width="1.8"/>
      <circle cx="20" cy="24" r="6" fill="#ffffff" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="18" y1="21" x2="18" y2="24" stroke="#0f172a" stroke-width="1.6"/>
      <line x1="22" y1="21" x2="22" y2="24" stroke="#0f172a" stroke-width="1.6"/>
      <line x1="26" y1="24" x2="48" y2="24" stroke="#0f172a" stroke-width="1.8"/>
    `,
    ports: [port('L', 'L', 'left', 0.5, 'ac_phase'), port('N', 'N', 'right', 0.5, 'ac_neutral')],
  },
  {
    id: 'plug',
    name: '电源插头 (XP)',
    nameEn: 'Power Plug',
    defaultTagPrefix: 'XP',
    category: '电源与配电',
    domain: 'hybrid',
    standard: 'GB/T 4728',
    width: 48,
    height: 48,
    accent: '#334155',
    defaultSpec: 'AC250V 10A',
    descriptionZh: '设备电缆末端的可拆卸电源连接件，与插座配合实现临时或移动供电。',
    descriptionEn:
      'A removable power connector at a cable end that mates with a socket for temporary or mobile power supply.',
    aliases: ['XP', '插头', '电源插头', 'power plug', 'male connector'],
    keywords: ['插头', '电源连接', 'XP', 'plug', 'connector', 'AC250V'],
    svgBody: `
      <line x1="0" y1="24" x2="14" y2="24" stroke="#0f172a" stroke-width="1.8"/>
      <rect x="14" y="14" width="20" height="20" rx="2" fill="#f8fafc" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="18" y1="20" x2="18" y2="28" stroke="#334155" stroke-width="1.6"/>
      <line x1="30" y1="20" x2="30" y2="28" stroke="#334155" stroke-width="1.6"/>
      <line x1="34" y1="24" x2="48" y2="24" stroke="#0f172a" stroke-width="1.8"/>
    `,
    ports: [port('L', 'L', 'left', 0.5, 'ac_phase'), port('N', 'N', 'right', 0.5, 'ac_neutral')],
  },
  miniatureCircuitBreaker({
    poles: 1,
    name: '1P 空气开关 (MCB)',
    nameEn: '1P Miniature Circuit Breaker (MCB)',
    defaultSpec: 'AC230V C16 1P',
    descriptionZh: '单极微型断路器（1P 空气开关），为单相回路提供过载、短路保护与手动通断。',
    descriptionEn:
      'Single-pole miniature circuit breaker (1P MCB) with overload and short-circuit protection plus manual isolation for a single-phase circuit.',
    aliases: [
      '1P',
      'MCB',
      '1P 空开',
      '空气开关',
      '空开',
      '微型断路器',
      '1P breaker',
      'single pole MCB',
    ],
    keywords: ['空气开关', '空开', '微型断路器', 'MCB', '1P', 'QF'],
  }),
  miniatureCircuitBreaker({
    poles: 2,
    name: '2P 空气开关 (MCB)',
    nameEn: '2P Miniature Circuit Breaker (MCB)',
    defaultSpec: 'AC230V C16 2P',
    descriptionZh: '两极微型断路器（2P 空气开关），同时分合 L、N 或两相回路，提供过载与短路保护。',
    descriptionEn:
      'Two-pole miniature circuit breaker (2P MCB) switching line and neutral (or two phases) with overload and short-circuit protection.',
    aliases: [
      '2P',
      'MCB',
      '2P 空开',
      '空气开关',
      '空开',
      '微型断路器',
      '2P breaker',
      'double pole MCB',
    ],
    keywords: ['空气开关', '空开', '微型断路器', 'MCB', '2P', 'QF'],
  }),
  miniatureCircuitBreaker({
    poles: 3,
    name: '3P 空气开关 (MCB)',
    nameEn: '3P Miniature Circuit Breaker (MCB)',
    defaultSpec: 'AC400V C16 3P',
    descriptionZh: '三极微型断路器（3P 空气开关），用于三相回路的过载、短路保护与手动分合闸。',
    descriptionEn:
      'Three-pole miniature circuit breaker (3P MCB) for overload and short-circuit protection of three-phase circuits.',
    aliases: [
      '3P',
      'MCB',
      '3P 空开',
      '空气开关',
      '空开',
      '微型断路器',
      '3P breaker',
      'three pole MCB',
    ],
    keywords: ['空气开关', '空开', '微型断路器', 'MCB', '3P', 'QF'],
  }),
  miniatureCircuitBreaker({
    poles: 4,
    name: '4P 空气开关 (MCB)',
    nameEn: '4P Miniature Circuit Breaker (MCB)',
    defaultSpec: 'AC400V C16 4P',
    descriptionZh: '四极微型断路器（4P 空气开关），用于三相四线回路的过载、短路保护与手动分合闸。',
    descriptionEn:
      'Four-pole miniature circuit breaker (4P MCB) for three-phase four-wire circuits, providing overload and short-circuit protection.',
    aliases: [
      '4P',
      'MCB',
      '4P 空开',
      '空气开关',
      '空开',
      '微型断路器',
      '4P breaker',
      'four pole MCB',
    ],
    keywords: ['空气开关', '空开', '微型断路器', 'MCB', '4P', 'QF'],
  }),
  {
    id: 'mccb_3p',
    name: '3P 塑壳断路器 (MCCB)',
    nameEn: '3P Moulded Case Circuit Breaker (MCCB)',
    defaultTagPrefix: 'QF',
    category: '开关与保护',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    standardReference: 'GB/T 4728 多极断路器触点符号',
    usage: '表示三极塑壳断路器，带外壳框架与三极联动触点，用于较大电流的三相回路保护。',
    width: 96,
    height: 72,
    accent: '#b91c1c',
    defaultSpec: 'AC400V 100A 3P',
    descriptionZh:
      '三极塑壳断路器（MCCB），用于三相回路的过载、短路保护与手动分合闸，额定电流通常高于微型断路器。',
    descriptionEn:
      'Three-pole moulded case circuit breaker (MCCB) for three-phase circuits; typically handles higher currents than a miniature circuit breaker.',
    aliases: [
      'MCCB',
      '塑壳断路器',
      '塑壳开关',
      '3P 塑壳',
      'moulded case breaker',
      'molded case circuit breaker',
    ],
    keywords: ['塑壳断路器', 'MCCB', '空气开关', '断路器', '3P', 'QF'],
    svgBody: `
      <rect x="6" y="6" width="84" height="60" rx="2" fill="none" stroke="#334155" stroke-width="1.4"/>
      <line x1="24" y1="0" x2="24" y2="20" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="18" y1="14" x2="30" y2="26" stroke="#b91c1c" stroke-width="1.8"/>
      <line x1="30" y1="14" x2="18" y2="26" stroke="#b91c1c" stroke-width="1.8"/>
      <line x1="24" y1="52" x2="12" y2="23" stroke="#0f172a" stroke-width="2"/>
      <line x1="24" y1="52" x2="24" y2="72" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="48" y1="0" x2="48" y2="20" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="42" y1="14" x2="54" y2="26" stroke="#b91c1c" stroke-width="1.8"/>
      <line x1="54" y1="14" x2="42" y2="26" stroke="#b91c1c" stroke-width="1.8"/>
      <line x1="48" y1="52" x2="36" y2="23" stroke="#0f172a" stroke-width="2"/>
      <line x1="48" y1="52" x2="48" y2="72" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="72" y1="0" x2="72" y2="20" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="66" y1="14" x2="78" y2="26" stroke="#b91c1c" stroke-width="1.8"/>
      <line x1="78" y1="14" x2="66" y2="26" stroke="#b91c1c" stroke-width="1.8"/>
      <line x1="72" y1="52" x2="60" y2="23" stroke="#0f172a" stroke-width="2"/>
      <line x1="72" y1="52" x2="72" y2="72" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="24" y1="40" x2="72" y2="40" stroke="#64748b" stroke-width="1.3" stroke-dasharray="3 3"/>
    `,
    ports: [
      port('1', '1', 'top', 0.25, 'ac_phase'),
      port('3', '3', 'top', 0.5, 'ac_phase'),
      port('5', '5', 'top', 0.75, 'ac_phase'),
      port('2', '2', 'bottom', 0.25, 'ac_phase'),
      port('4', '4', 'bottom', 0.5, 'ac_phase'),
      port('6', '6', 'bottom', 0.75, 'ac_phase'),
    ],
  },
  moduleSymbol({
    id: 'thermostat',
    name: '温控器 (WH)',
    nameEn: 'Thermostat / Temperature Controller',
    defaultTagPrefix: 'WH',
    category: '主令电器',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    standardReference: 'GB/T 4728 温度控制开关符号',
    usage: '采集温度信号并按设定值接通或分断加热、制冷设备的控制回路。',
    width: 64,
    height: 72,
    accent: '#0f766e',
    defaultSpec: 'AC230V 10A 0-100℃',
    descriptionZh:
      '温度控制器（温控器），采集温度信号并按设定值接通或分断加热、制冷设备的控制回路。',
    descriptionEn:
      'Temperature controller that senses temperature and switches heating or cooling control circuits at the set point.',
    aliases: ['温控器', '温控仪', '温度控制器', 'thermostat', 'temperature controller', 'WH'],
    keywords: ['温控', '温度控制', 'thermostat', 'temperature', 'WH'],
    label: 'WH',
    subtitle: 'TEMP',
    body: { x: 10, y: 12, width: 44, height: 48 },
    ports: [
      port('L', 'L', 'top', 0.25, 'ac_phase'),
      port('N', 'N', 'top', 0.75, 'ac_neutral'),
      port('OUT', 'OUT', 'bottom', 0.5, 'contact_no'),
    ],
  }),
  moduleSymbol({
    id: 'time_switch',
    name: '时控开关 (KG)',
    nameEn: 'Time Switch / Timer Switch',
    defaultTagPrefix: 'KG',
    category: '主令电器',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    standardReference: 'GB/T 4728 定时开关符号',
    usage: '按设定的时间程序自动接通或分断负载，常用于照明、路灯、风机等定时控制。',
    width: 64,
    height: 72,
    accent: '#0f766e',
    defaultSpec: 'AC230V 16A 1NO',
    descriptionZh:
      '时控开关（定时开关），按设定的时间程序自动接通或分断负载，常用于照明、路灯、风机等定时控制。',
    descriptionEn:
      'Time switch that automatically switches loads on and off according to a programmed schedule.',
    aliases: ['时控开关', '时控', '定时开关', 'time switch', 'timer switch', 'KG'],
    keywords: ['时控', '定时', 'time switch', 'timer', 'KG'],
    label: 'KG',
    subtitle: 'TIME',
    body: { x: 10, y: 12, width: 44, height: 48 },
    ports: [
      port('L', 'L', 'top', 0.25, 'ac_phase'),
      port('N', 'N', 'top', 0.75, 'ac_neutral'),
      port('OUT', 'OUT', 'bottom', 0.5, 'contact_no'),
    ],
  }),
  {
    id: 'foot_switch',
    name: '脚踏开关 (SF)',
    nameEn: 'Foot Switch (SF)',
    defaultTagPrefix: 'SF',
    category: '主令电器',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    standardReference: 'GB/T 4728 脚踏开关符号',
    usage: '用脚踩踏板操作的开关，常用于双手不便操作时控制设备启停或点动。',
    width: 64,
    height: 64,
    accent: '#15803d',
    defaultSpec: 'AC250V 10A 1NO',
    descriptionZh:
      '脚踏开关（脚踏板操作的开关），踩下踏板接通或分断控制回路，常用于设备点动与启停。',
    descriptionEn:
      'Foot-operated switch that closes or opens a control circuit when the pedal is pressed, used for jogging and start/stop control.',
    aliases: ['脚踏开关', '脚踏', '脚踩开关', 'foot switch', 'pedal switch', 'SF'],
    keywords: ['脚踏', '开关', 'foot switch', 'pedal', 'SF'],
    svgBody: `
      <line x1="32" y1="0" x2="32" y2="18" stroke="#0f172a" stroke-width="1.8"/>
      <circle cx="32" cy="18" r="2.4" fill="#ffffff" stroke="#0f172a" stroke-width="1.6"/>
      <circle cx="32" cy="44" r="2.4" fill="#ffffff" stroke="#0f172a" stroke-width="1.6"/>
      <line x1="32" y1="44" x2="44" y2="20" stroke="#0f172a" stroke-width="2"/>
      <line x1="44" y1="20" x2="44" y2="12" stroke="#15803d" stroke-width="2"/>
      <rect x="28" y="6" width="32" height="5" rx="1" fill="#15803d"/>
      <line x1="32" y1="44" x2="32" y2="64" stroke="#0f172a" stroke-width="1.8"/>
      <text x="50" y="58" font-size="8" fill="#166534">SF</text>
    `,
    ports: [port('1', '1', 'top', 0.5, 'contact_no'), port('2', '2', 'bottom', 0.5, 'contact_no')],
  },
  moduleSymbol({
    id: 'reversing_switch',
    name: '倒顺开关 (SA)',
    nameEn: 'Forward/Reverse Switch (Reversing Switch)',
    defaultTagPrefix: 'SA',
    category: '主令电器',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    standardReference: 'GB/T 4728 可逆转换开关符号',
    usage: '通过调换两相相序控制电动机正转、反转与停止的手动开关。',
    width: 72,
    height: 72,
    accent: '#475569',
    defaultSpec: 'AC380V 20A 3P',
    descriptionZh: '倒顺开关（可逆转换开关），通过调换两相相序控制电动机正转、反转与停止。',
    descriptionEn:
      'Manual reversing switch that swaps two phases to run a motor forward or reverse.',
    aliases: [
      '倒顺开关',
      '可逆转换开关',
      '正反转开关',
      'reversing switch',
      'forward reverse switch',
      'SA',
    ],
    keywords: ['倒顺', '正反转', 'reversing', 'motor reverse', 'SA'],
    label: 'SA',
    subtitle: 'FWD/REV',
    ports: [
      port('COM', 'COM', 'top', 0.5, 'ac_phase'),
      port('FWD', 'FWD', 'bottom', 0.3, 'ac_phase'),
      port('REV', 'REV', 'bottom', 0.7, 'ac_phase'),
    ],
  }),
  {
    id: 'wattmeter',
    name: '功率表 (PW)',
    nameEn: 'Wattmeter (Power Meter)',
    defaultTagPrefix: 'PW',
    category: '测量与保护',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    standardReference: 'GB/T 4728 功率测量仪表符号',
    usage: '测量单相或三相电路的有功功率，电压线圈并联、电流线圈串联。',
    width: 96,
    height: 76,
    accent: '#0f766e',
    defaultSpec: 'AC450V 5A',
    descriptionZh: '有功功率表（功率表），测量电路的有功功率，刻度单位 W 或 kW。',
    descriptionEn:
      'Wattmeter measuring active power of a single-phase or three-phase circuit, scaled in W or kW.',
    aliases: ['功率表', '功率计', '有功功率表', 'wattmeter', 'power meter', 'PW'],
    keywords: ['功率', '测量', 'wattmeter', 'power', 'PW'],
    svgBody: `
      <line x1="33.6" y1="0" x2="33.6" y2="21.4" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="62.4" y1="0" x2="62.4" y2="21.4" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="33.6" y1="76" x2="33.6" y2="54.6" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="62.4" y1="76" x2="62.4" y2="54.6" stroke="#0f172a" stroke-width="1.8"/>
      <circle cx="48" cy="38" r="22" fill="#f0fdfa" stroke="#0f766e" stroke-width="2"/>
      <text x="48" y="45" text-anchor="middle" font-size="20" font-weight="700" fill="#0f766e">W</text>
    `,
    ports: [
      port('U1', 'U+', 'top', 0.35, 'generic'),
      port('U2', 'U-', 'top', 0.65, 'generic'),
      port('I1', 'I+', 'bottom', 0.35, 'generic'),
      port('I2', 'I-', 'bottom', 0.65, 'generic'),
    ],
  },
  {
    id: 'frequency_meter',
    name: '频率表 (PF)',
    nameEn: 'Frequency Meter (PF)',
    defaultTagPrefix: 'PF',
    category: '测量与保护',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    standardReference: 'GB/T 4728 频率测量仪表符号',
    usage: '测量交流电网或发电机电源的频率，单位 Hz。',
    width: 96,
    height: 76,
    accent: '#0f766e',
    defaultSpec: '45-65Hz',
    descriptionZh: '频率表（频率计），测量交流电网或发电机电源的频率，单位 Hz。',
    descriptionEn:
      'Frequency meter measuring the frequency of an AC supply or generator, scaled in Hz.',
    aliases: ['频率表', '频率计', 'frequency meter', 'frequency', 'PF'],
    keywords: ['频率', '测量', 'frequency', 'Hz', 'PF'],
    svgBody: `
      <line x1="0" y1="38" x2="26" y2="38" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="70" y1="38" x2="96" y2="38" stroke="#0f172a" stroke-width="1.8"/>
      <circle cx="48" cy="38" r="22" fill="#f0fdfa" stroke="#0f766e" stroke-width="2"/>
      <text x="48" y="45" text-anchor="middle" font-size="18" font-weight="700" fill="#0f766e">Hz</text>
    `,
    ports: [port('1', '1', 'left', 0.5, 'generic'), port('2', '2', 'right', 0.5, 'generic')],
  },
]

const INDUSTRIAL_CONTROL_SYMBOLS: SymbolDefinition[] = [
  moduleSymbol({
    id: 'plc_cpu',
    name: 'PLC CPU 模块',
    nameEn: 'PLC CPU Module',
    defaultTagPrefix: 'PLC',
    category: '机器人系统',
    domain: 'robotics-harness',
    standard: 'IEC 60617',
    width: 80,
    height: 64,
    accent: '#2563eb',
    defaultSpec: 'DC24V Ethernet',
    descriptionZh: '可编程逻辑控制器中央处理单元，执行用户程序并协调本地 I/O 与工业通信。',
    descriptionEn:
      'The central processing unit of a PLC that executes user logic and coordinates local I/O and industrial communication.',
    aliases: ['PLC', 'CPU', '可编程控制器', 'PLC主机', 'plc cpu', 'controller module'],
    keywords: ['PLC', 'CPU', '可编程逻辑', '控制器', 'plc cpu', 'automation'],
    label: 'CPU',
    subtitle: 'PLC',
    ports: [
      port('L+', 'L+', 'top', 0.25, 'power_pos'),
      port('M', 'M', 'top', 0.75, 'power_neg'),
      port('RUN', 'RUN', 'left', 0.5, 'signal_io'),
      port('ETH', 'ETH', 'right', 0.5, 'ethercat'),
    ],
  }),
  moduleSymbol({
    id: 'plc_di',
    name: 'PLC 数字量输入模块 (DI)',
    nameEn: 'PLC Digital Input Module',
    defaultTagPrefix: 'PLC',
    category: '机器人系统',
    domain: 'robotics-harness',
    standard: 'IEC 60617',
    width: 80,
    height: 64,
    accent: '#2563eb',
    defaultSpec: 'DC24V 8CH',
    descriptionZh: '采集按钮、限位开关和继电器触点等离散信号，转换为 PLC 可处理的数字量。',
    descriptionEn:
      'Acquires discrete signals from pushbuttons, limit switches and relay contacts and converts them into PLC digital inputs.',
    aliases: ['PLC', 'DI', '数字量输入', '开关量输入', 'digital input', 'plc di'],
    keywords: ['PLC', 'DI', '数字量输入', '开关量', 'digital input', '24V'],
    label: 'DI',
    subtitle: 'PLC',
    ports: [
      port('L+', 'L+', 'left', 0.25, 'power_pos'),
      port('M', 'M', 'left', 0.75, 'power_neg'),
      port('I0', 'I0', 'right', 0.2, 'signal_io'),
      port('I1', 'I1', 'right', 0.5, 'signal_io'),
      port('I2', 'I2', 'right', 0.8, 'signal_io'),
    ],
  }),
  moduleSymbol({
    id: 'plc_do',
    name: 'PLC 数字量输出模块 (DO)',
    nameEn: 'PLC Digital Output Module',
    defaultTagPrefix: 'PLC',
    category: '机器人系统',
    domain: 'robotics-harness',
    standard: 'IEC 60617',
    width: 80,
    height: 64,
    accent: '#2563eb',
    defaultSpec: 'DC24V 0.5A',
    descriptionZh: '将 PLC 逻辑结果转换为继电器、电磁阀和指示灯等负载的开关驱动信号。',
    descriptionEn:
      'Converts PLC logic results into switched outputs for relays, solenoid valves, lamps and other loads.',
    aliases: ['PLC', 'DO', '数字量输出', '开关量输出', 'digital output', 'plc do'],
    keywords: ['PLC', 'DO', '数字量输出', '开关量', 'digital output', '24V'],
    label: 'DO',
    subtitle: 'PLC',
    ports: [
      port('L+', 'L+', 'left', 0.25, 'power_pos'),
      port('M', 'M', 'left', 0.75, 'power_neg'),
      port('Q0', 'Q0', 'right', 0.2, 'signal_io'),
      port('Q1', 'Q1', 'right', 0.5, 'signal_io'),
      port('Q2', 'Q2', 'right', 0.8, 'signal_io'),
    ],
  }),
  moduleSymbol({
    id: 'plc_ai',
    name: 'PLC 模拟量输入模块 (AI)',
    nameEn: 'PLC Analog Input Module',
    defaultTagPrefix: 'PLC',
    category: '机器人系统',
    domain: 'robotics-harness',
    standard: 'IEC 60617',
    width: 80,
    height: 64,
    accent: '#2563eb',
    defaultSpec: '4-20mA / 0-10V',
    descriptionZh: '采集压力、流量、温度等变送器的连续信号，完成模数转换并送入控制程序。',
    descriptionEn:
      'Samples continuous signals from pressure, flow and temperature transmitters and converts them for the control program.',
    aliases: ['PLC', 'AI', '模拟量输入', '模数转换', 'analog input', 'plc ai'],
    keywords: ['PLC', 'AI', '模拟量输入', '4-20mA', 'analog input', 'ADC'],
    label: 'AI',
    subtitle: 'PLC',
    ports: [
      port('L+', 'L+', 'left', 0.25, 'power_pos'),
      port('M', 'M', 'left', 0.75, 'power_neg'),
      port('AI0', 'AI0', 'right', 0.2, 'signal_io'),
      port('AI1', 'AI1', 'right', 0.5, 'signal_io'),
      port('AI2', 'AI2', 'right', 0.8, 'signal_io'),
    ],
  }),
  moduleSymbol({
    id: 'plc_ao',
    name: 'PLC 模拟量输出模块 (AO)',
    nameEn: 'PLC Analog Output Module',
    defaultTagPrefix: 'PLC',
    category: '机器人系统',
    domain: 'robotics-harness',
    standard: 'IEC 60617',
    width: 80,
    height: 64,
    accent: '#2563eb',
    defaultSpec: '4-20mA / 0-10V',
    descriptionZh: '将控制程序中的连续设定值转换为电流或电压信号，驱动调节阀、变频器等执行机构。',
    descriptionEn:
      'Converts continuous setpoints into current or voltage signals for control valves, drives and other actuators.',
    aliases: ['PLC', 'AO', '模拟量输出', '数模转换', 'analog output', 'plc ao'],
    keywords: ['PLC', 'AO', '模拟量输出', '4-20mA', 'analog output', 'DAC'],
    label: 'AO',
    subtitle: 'PLC',
    ports: [
      port('L+', 'L+', 'left', 0.25, 'power_pos'),
      port('M', 'M', 'left', 0.75, 'power_neg'),
      port('AO0', 'AO0', 'right', 0.2, 'signal_io'),
      port('AO1', 'AO1', 'right', 0.5, 'signal_io'),
      port('AO2', 'AO2', 'right', 0.8, 'signal_io'),
    ],
  }),
  moduleSymbol({
    id: 'plc_comm',
    name: 'PLC 通信模块',
    nameEn: 'PLC Communication Module',
    defaultTagPrefix: 'PLC',
    category: '机器人系统',
    domain: 'robotics-harness',
    standard: 'IEC 60617',
    width: 80,
    height: 56,
    accent: '#2563eb',
    defaultSpec: 'RS485 / Ethernet',
    descriptionZh: '为 PLC 提供串行与以太网通信接口，用于连接仪表、远程 I/O 和上位系统。',
    descriptionEn:
      'Provides serial and Ethernet interfaces for connecting instruments, remote I/O and supervisory systems to a PLC.',
    aliases: ['PLC', '通信模块', '以太网模块', 'RS485模块', 'communication module', 'plc comm'],
    keywords: ['PLC', '通信', 'RS485', '以太网', 'communication', 'Ethernet'],
    label: 'COMM',
    subtitle: 'PLC',
    ports: [
      port('RS485_A', 'A', 'left', 0.25, 'rs485'),
      port('RS485_B', 'B', 'left', 0.75, 'rs485'),
      port('ETH1', 'ETH1', 'right', 0.25, 'ethercat'),
      port('ETH2', 'ETH2', 'right', 0.75, 'ethercat'),
    ],
  }),
  moduleSymbol({
    id: 'hmi_touchscreen',
    name: '触摸屏人机界面 (HMI)',
    nameEn: 'Touchscreen Human-Machine Interface (HMI)',
    defaultTagPrefix: 'HMI',
    category: '机器人系统',
    domain: 'robotics-harness',
    standard: 'IEC 60617',
    width: 88,
    height: 64,
    accent: '#0284c7',
    defaultSpec: '7-inch 24V',
    descriptionZh: '供操作人员查看工艺状态、设定参数和报警信息，并与 PLC 进行可视化交互。',
    descriptionEn:
      'Lets operators view process states, set parameters and acknowledge alarms while interacting visually with a PLC.',
    aliases: ['HMI', '触摸屏', '人机界面', '触摸屏面板', 'touchscreen hmi'],
    keywords: ['HMI', '触摸屏', '人机界面', '工业触摸屏', 'touchscreen', 'operator panel'],
    label: 'HMI',
    subtitle: 'TOUCH',
    detail:
      '<rect x="22" y="18" width="44" height="20" rx="1" fill="#e0f2fe" stroke="#0284c7" stroke-width="1.2"/>',
    ports: [
      port('P24', '24V', 'left', 0.25, 'power_pos'),
      port('M', 'M', 'left', 0.75, 'power_neg'),
      port('ETH', 'ETH', 'right', 0.5, 'ethercat'),
    ],
  }),
  moduleSymbol({
    id: 'industrial_switch',
    name: '工业以太网交换机 (SW)',
    nameEn: 'Industrial Ethernet Switch',
    defaultTagPrefix: 'SW',
    category: '柜内通用图元',
    domain: 'robotics-harness',
    standard: 'IEC 60617',
    width: 88,
    height: 48,
    accent: '#0284c7',
    defaultSpec: '5-port 24V',
    descriptionZh: '在 PLC、HMI、伺服和远程 I/O 之间转发工业以太网数据，构成柜内通信网络。',
    descriptionEn:
      'Forwards industrial Ethernet traffic among PLCs, HMIs, servo drives and remote I/O within a control network.',
    aliases: ['SW', '交换机', '工业交换机', '以太网交换机', 'industrial ethernet switch'],
    keywords: ['工业交换机', '以太网', '交换机', 'SW', 'Ethernet', 'network switch'],
    label: 'SW',
    subtitle: 'INDUSTRIAL',
    ports: [
      port('P24', '24V', 'left', 0.25, 'power_pos'),
      port('M', 'M', 'left', 0.75, 'power_neg'),
      port('ETH', 'ETH', 'right', 0.5, 'ethercat'),
    ],
  }),
  {
    id: 'safety_light_curtain',
    name: '安全光幕 (SLC)',
    nameEn: 'Safety Light Curtain',
    defaultTagPrefix: 'SLC',
    category: '机器人系统',
    domain: 'robotics-harness',
    standard: 'IEC 60617',
    width: 64,
    height: 80,
    accent: '#dc2626',
    defaultSpec: 'OSSD 30mm',
    descriptionZh: '通过发射与接收红外光束检测危险区域侵入，并向安全控制器输出双通道停机信号。',
    descriptionEn:
      'Detects intrusion into a hazardous area with infrared beams and sends dual-channel stop signals to a safety controller.',
    aliases: ['SLC', '安全光幕', '光电保护', 'light curtain', 'safety light barrier'],
    keywords: ['安全光幕', 'OSSD', '机器人安全', 'light curtain', 'safety barrier'],
    svgBody: `
      <rect x="12" y="8" width="8" height="64" rx="1" fill="#fef2f2" stroke="#0f172a" stroke-width="1.8"/>
      <rect x="44" y="8" width="8" height="64" rx="1" fill="#fef2f2" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="0" y1="20" x2="12" y2="20" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="0" y1="60" x2="12" y2="60" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="52" y1="20" x2="64" y2="20" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="52" y1="60" x2="64" y2="60" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="22" y1="20" x2="42" y2="20" stroke="#dc2626" stroke-width="1.2" stroke-dasharray="3 3"/>
      <line x1="22" y1="32" x2="42" y2="32" stroke="#dc2626" stroke-width="1.2" stroke-dasharray="3 3"/>
      <line x1="22" y1="44" x2="42" y2="44" stroke="#dc2626" stroke-width="1.2" stroke-dasharray="3 3"/>
      <line x1="22" y1="56" x2="42" y2="56" stroke="#dc2626" stroke-width="1.2" stroke-dasharray="3 3"/>
      <text x="16" y="16" text-anchor="middle" font-size="6" fill="#991b1b">TX</text>
      <text x="48" y="16" text-anchor="middle" font-size="6" fill="#991b1b">RX</text>
    `,
    ports: [
      port('TX1', 'TX1', 'left', 0.25, 'signal_io'),
      port('TX2', 'TX2', 'left', 0.75, 'signal_io'),
      port('RX1', 'RX1', 'right', 0.25, 'signal_io'),
      port('RX2', 'RX2', 'right', 0.75, 'signal_io'),
    ],
  },
  {
    id: 'guard_locking_switch',
    name: '安全门锁开关 (SGS)',
    nameEn: 'Guard-Locking Safety Switch',
    defaultTagPrefix: 'SGS',
    category: '机器人系统',
    domain: 'robotics-harness',
    standard: 'IEC 60617',
    width: 56,
    height: 64,
    accent: '#dc2626',
    defaultSpec: '2NC + lock',
    descriptionZh: '检测防护门关闭状态并锁定门体，只有在安全条件满足时才允许解锁和启动设备。',
    descriptionEn:
      'Detects guard closure and locks the door, permitting unlocking and machine start only when safety conditions are satisfied.',
    aliases: ['SGS', '安全门开关', '门锁开关', 'guard locking switch', 'safety interlock'],
    keywords: ['安全门', '门锁', '机器人安全', 'guard locking', 'interlock', 'safety switch'],
    svgBody: `
      <line x1="28" y1="0" x2="28" y2="16" stroke="#0f172a" stroke-width="1.8"/>
      <circle cx="28" cy="18" r="2.2" fill="#0f172a"/>
      <circle cx="28" cy="44" r="2.2" fill="#0f172a"/>
      <line x1="28" y1="44" x2="36" y2="22" stroke="#0f172a" stroke-width="2"/>
      <line x1="28" y1="46" x2="28" y2="64" stroke="#0f172a" stroke-width="1.8"/>
      <rect x="38" y="36" width="10" height="12" rx="1" fill="#fef2f2" stroke="#dc2626" stroke-width="1.6"/>
      <path d="M40 36V32A3 3 0 0 1 46 32V36" fill="none" stroke="#dc2626" stroke-width="1.6"/>
      <line x1="48" y1="48" x2="56" y2="48" stroke="#0f172a" stroke-width="1.8"/>
    `,
    ports: [
      port('S1', 'S1', 'top', 0.5, 'contact_nc'),
      port('S2', 'S2', 'bottom', 0.5, 'contact_nc'),
      port('LOCK', 'LOCK', 'right', 0.75, 'signal_io'),
    ],
  },
  {
    id: 'stack_light',
    name: '三色指示灯 (HL)',
    nameEn: 'Three-Color Stack Light',
    defaultTagPrefix: 'HL',
    category: '信号与报警',
    domain: 'robotics-harness',
    standard: 'IEC 60617',
    width: 48,
    height: 80,
    accent: '#16a34a',
    defaultSpec: 'R/Y/G DC24V',
    descriptionZh: '用红、黄、绿三种颜色表示设备运行、停止和故障状态，常用于操作柱或控制柜顶。',
    descriptionEn:
      'Uses red, yellow and green segments to indicate run, stop and fault states on an operator pedestal or cabinet top.',
    aliases: ['HL', '三色灯', '塔灯', '信号塔', 'stack light', 'tower lamp'],
    keywords: ['三色灯', '塔灯', '信号灯', 'stack light', 'tower light', 'indicator'],
    svgBody: `
      <line x1="32" y1="8" x2="32" y2="72" stroke="#334155" stroke-width="2"/>
      <line x1="0" y1="16" x2="25" y2="16" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="0" y1="32" x2="25" y2="32" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="0" y1="48" x2="25" y2="48" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="0" y1="64" x2="24" y2="64" stroke="#0f172a" stroke-width="1.8"/>
      <circle cx="32" cy="16" r="7" fill="#fee2e2" stroke="#dc2626" stroke-width="1.6"/>
      <circle cx="32" cy="32" r="7" fill="#fef3c7" stroke="#d97706" stroke-width="1.6"/>
      <circle cx="32" cy="48" r="7" fill="#dcfce7" stroke="#16a34a" stroke-width="1.6"/>
      <rect x="24" y="64" width="16" height="8" rx="1" fill="#f1f5f9" stroke="#334155" stroke-width="1.6"/>
    `,
    ports: [
      port('R', 'R', 'left', 0.2, 'signal_io'),
      port('Y', 'Y', 'left', 0.4, 'signal_io'),
      port('G', 'G', 'left', 0.6, 'signal_io'),
      port('COM', 'COM', 'left', 0.8, 'power_neg'),
    ],
  },
  {
    id: 'flow_meter',
    name: '流量计 (F)',
    nameEn: 'Flow Meter',
    defaultTagPrefix: 'F',
    category: '传感与测量',
    domain: 'hybrid',
    standard: 'IEC 60617',
    width: 56,
    height: 56,
    accent: '#0284c7',
    defaultSpec: '4-20mA 0-100L/min',
    descriptionZh: '测量液体或气体流量并输出标准信号，用于过程控制、计量和能耗管理。',
    descriptionEn:
      'Measures liquid or gas flow and outputs a standard signal for process control, metering and energy management.',
    aliases: ['F', '流量表', '流量变送器', 'flow meter', 'flow transmitter'],
    keywords: ['流量计', '流量', '4-20mA', 'flow meter', 'process measurement'],
    svgBody: `
      <line x1="0" y1="28" x2="8" y2="28" stroke="#0f172a" stroke-width="1.8"/>
      <circle cx="28" cy="28" r="20" fill="#f0f9ff" stroke="#0f172a" stroke-width="1.8"/>
      <text x="28" y="32" text-anchor="middle" font-size="13" font-weight="600" fill="#075985">F</text>
      <line x1="48" y1="28" x2="56" y2="28" stroke="#0f172a" stroke-width="1.8"/>
    `,
    ports: [
      port('IN', 'IN', 'left', 0.5, 'signal_io'),
      port('OUT', 'OUT', 'right', 0.5, 'signal_io'),
    ],
  },
  {
    id: 'level_transmitter',
    name: '液位变送器 (LT)',
    nameEn: 'Level Transmitter',
    defaultTagPrefix: 'LT',
    category: '传感与测量',
    domain: 'hybrid',
    standard: 'IEC 60617',
    width: 56,
    height: 56,
    accent: '#0284c7',
    defaultSpec: '4-20mA 0-10m',
    descriptionZh: '连续测量容器或水池液位并转换为标准电信号，用于高低液位报警和自动控制。',
    descriptionEn:
      'Continuously measures tank or sump level and converts it into a standard electrical signal for alarms and automatic control.',
    aliases: ['LT', '液位计', '液位传感器', 'level transmitter', 'level sensor'],
    keywords: ['液位', '变送器', '4-20mA', 'level transmitter', 'level measurement'],
    svgBody: `
      <line x1="0" y1="28" x2="8" y2="28" stroke="#0f172a" stroke-width="1.8"/>
      <circle cx="28" cy="28" r="20" fill="#f0f9ff" stroke="#0f172a" stroke-width="1.8"/>
      <text x="28" y="32" text-anchor="middle" font-size="11" font-weight="600" fill="#075985">LT</text>
      <line x1="48" y1="28" x2="56" y2="28" stroke="#0f172a" stroke-width="1.8"/>
    `,
    ports: [
      port('P24', '24V', 'left', 0.5, 'power_pos'),
      port('OUT', 'OUT', 'right', 0.5, 'signal_io'),
    ],
  },
  {
    id: 'pressure_transmitter',
    name: '压力变送器 (PT)',
    nameEn: 'Pressure Transmitter',
    defaultTagPrefix: 'PT',
    category: '传感与测量',
    domain: 'hybrid',
    standard: 'IEC 60617',
    width: 56,
    height: 56,
    accent: '#0284c7',
    defaultSpec: '4-20mA 0-1.6MPa',
    descriptionZh: '将管道或容器压力转换为标准电流信号，用于压力显示、联锁和闭环控制。',
    descriptionEn:
      'Converts pipe or vessel pressure into a standard current signal for indication, interlocking and closed-loop control.',
    aliases: ['PT', '压力传感器', '压力变送器', 'pressure transmitter', 'pressure sensor'],
    keywords: ['压力', '变送器', '4-20mA', 'pressure transmitter', 'process instrumentation'],
    svgBody: `
      <line x1="0" y1="28" x2="8" y2="28" stroke="#0f172a" stroke-width="1.8"/>
      <circle cx="28" cy="28" r="20" fill="#f0f9ff" stroke="#0f172a" stroke-width="1.8"/>
      <text x="28" y="32" text-anchor="middle" font-size="11" font-weight="600" fill="#075985">PT</text>
      <line x1="48" y1="28" x2="56" y2="28" stroke="#0f172a" stroke-width="1.8"/>
    `,
    ports: [
      port('P24', '24V', 'left', 0.5, 'power_pos'),
      port('OUT', 'OUT', 'right', 0.5, 'signal_io'),
    ],
  },
  {
    id: 'load_cell',
    name: '称重传感器 (LC)',
    nameEn: 'Load Cell',
    defaultTagPrefix: 'LC',
    category: '传感与测量',
    domain: 'hybrid',
    standard: 'IEC 60617',
    width: 64,
    height: 56,
    accent: '#059669',
    defaultSpec: '3mV/V 200kg',
    descriptionZh: '将载荷转换为微弱电桥信号，配合称重变送器实现物料重量测量与计量。',
    descriptionEn:
      'Converts load into a small bridge signal for weighing and batching when paired with a weighing transmitter.',
    aliases: ['LC', '称重传感器', '荷重传感器', 'load cell', 'weighing sensor'],
    keywords: ['称重', '传感器', '电桥', 'load cell', 'weighing', 'strain gauge'],
    svgBody: `
      <line x1="0" y1="14" x2="14" y2="14" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="0" y1="42" x2="14" y2="42" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="50" y1="14" x2="64" y2="14" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="50" y1="42" x2="64" y2="42" stroke="#0f172a" stroke-width="1.8"/>
      <rect x="14" y="10" width="36" height="36" rx="3" fill="#ecfdf5" stroke="#059669" stroke-width="1.8"/>
      <text x="32" y="32" text-anchor="middle" font-size="10" font-weight="700" fill="#047857">LC</text>
    `,
    ports: [
      port('SIG+', 'SIG+', 'left', 0.25, 'signal_io'),
      port('SIG-', 'SIG-', 'left', 0.75, 'signal_io'),
      port('EX+', 'EX+', 'right', 0.25, 'power_pos'),
      port('EX-', 'EX-', 'right', 0.75, 'power_neg'),
    ],
  },
  {
    id: 'ac_servo_motor',
    name: '交流伺服电机 (M)',
    nameEn: 'AC Servo Motor',
    defaultTagPrefix: 'M',
    category: '动力设备',
    domain: 'robotics-harness',
    standard: 'IEC 60617',
    width: 56,
    height: 56,
    accent: '#0f172a',
    defaultSpec: '400W 3000rpm',
    descriptionZh: '配合伺服驱动器实现高精度位置、速度和转矩控制，广泛用于机床与机器人关节。',
    descriptionEn:
      'Works with a servo drive for precise position, speed and torque control in machine tools and robot joints.',
    aliases: ['M', '伺服电机', '交流伺服', 'AC servo motor', 'servo motor'],
    keywords: ['伺服电机', '交流伺服', '机器人', 'servo motor', 'AC servo', 'positioning'],
    svgBody: `
      <line x1="28" y1="0" x2="28" y2="8" stroke="#0f172a" stroke-width="1.8"/>
      <circle cx="28" cy="28" r="20" fill="#ffffff" stroke="#0f172a" stroke-width="1.8"/>
      <text x="28" y="30" text-anchor="middle" font-size="14" font-weight="600" fill="#0f172a">M</text>
      <text x="28" y="41" text-anchor="middle" font-size="8" fill="#475569">AC</text>
      <line x1="28" y1="48" x2="28" y2="56" stroke="#0f172a" stroke-width="1.8"/>
    `,
    ports: [port('U', 'U', 'top', 0.5, 'ac_phase'), port('PE', 'PE', 'bottom', 0.5, 'ground')],
  },
  moduleSymbol({
    id: 'braking_unit',
    name: '制动单元 (DBU)',
    nameEn: 'Braking Unit',
    defaultTagPrefix: 'DBU',
    category: '电源与配电',
    domain: 'robotics-harness',
    standard: 'IEC 60617',
    width: 80,
    height: 56,
    accent: '#d97706',
    defaultSpec: 'DC540V 30kW',
    descriptionZh: '将变频器减速时回馈到直流母线的能量消耗在制动电阻上，维持母线电压稳定。',
    descriptionEn:
      'Dissipates regenerative energy from the DC link into a braking resistor to maintain bus voltage during deceleration.',
    aliases: ['DBU', '制动单元', '刹车单元', 'braking unit', 'brake chopper'],
    keywords: ['制动单元', '制动电阻', '回馈能量', 'braking unit', 'brake chopper'],
    label: 'BRK',
    subtitle: 'BRAKE',
    ports: [
      port('DC+', 'DC+', 'left', 0.25, 'power_pos'),
      port('DC-', 'DC-', 'left', 0.75, 'power_neg'),
      port('R', 'R', 'right', 0.5, 'generic'),
    ],
  }),
  {
    id: 'emi_filter',
    name: 'EMI 电源滤波器 (EMF)',
    nameEn: 'EMI Power Filter',
    defaultTagPrefix: 'EMF',
    category: '电源与配电',
    domain: 'hybrid',
    standard: 'IEC 60617',
    width: 64,
    height: 56,
    accent: '#7c3aed',
    defaultSpec: 'AC250V 10A',
    descriptionZh: '抑制电源线上的传导干扰，降低变频器、开关电源等设备对电网和周边电路的电磁影响。',
    descriptionEn:
      'Suppresses conducted interference on power lines and reduces the electromagnetic impact of drives and switching supplies.',
    aliases: ['EMF', 'EMI滤波器', '电源滤波器', 'emi filter', 'line filter'],
    keywords: ['EMI', '滤波器', '抗干扰', 'emi filter', 'line filter', 'EMC'],
    svgBody: `
      <line x1="0" y1="28" x2="10" y2="28" stroke="#0f172a" stroke-width="1.8"/>
      <path d="M10 18A10 10 0 0 1 10 38A10 10 0 0 1 10 18M22 18A10 10 0 0 1 22 38A10 10 0 0 1 22 18" fill="none" stroke="#7c3aed" stroke-width="1.8"/>
      <path d="M34 18A10 10 0 0 1 34 38A10 10 0 0 1 34 18M46 18A10 10 0 0 1 46 38A10 10 0 0 1 46 18" fill="none" stroke="#7c3aed" stroke-width="1.8"/>
      <line x1="56" y1="28" x2="64" y2="28" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="28" y1="28" x2="28" y2="42" stroke="#0f172a" stroke-width="1.6"/>
      <line x1="22" y1="42" x2="34" y2="42" stroke="#0f172a" stroke-width="1.6"/>
      <line x1="24" y1="46" x2="32" y2="46" stroke="#0f172a" stroke-width="1.6"/>
      <line x1="26" y1="50" x2="30" y2="50" stroke="#0f172a" stroke-width="1.6"/>
    `,
    ports: [port('L', 'L', 'left', 0.5, 'ac_phase'), port('N', 'N', 'right', 0.5, 'ac_neutral')],
  },
  moduleSymbol({
    id: 'vision_camera',
    name: '工业视觉相机 (CAM)',
    nameEn: 'Machine Vision Camera',
    defaultTagPrefix: 'CAM',
    category: '机器人系统',
    domain: 'robotics-harness',
    standard: 'IEC 60617',
    width: 80,
    height: 56,
    accent: '#0284c7',
    defaultSpec: 'GigE 24V',
    descriptionZh: '采集工件图像并通过工业以太网上传，用于定位、检测、识别和质量判定。',
    descriptionEn:
      'Captures workpiece images over industrial Ethernet for positioning, inspection, recognition and quality decisions.',
    aliases: ['CAM', '视觉相机', '工业相机', '机器视觉', 'machine vision camera'],
    keywords: ['视觉相机', '工业相机', '机器视觉', 'vision camera', 'GigE', 'inspection'],
    label: 'CAM',
    detail: '<circle cx="50" cy="28" r="8" fill="#e0f2fe" stroke="#0284c7" stroke-width="1.4"/>',
    body: { x: 8, y: 10, width: 48, height: 36 },
    ports: [
      port('P24', '24V', 'left', 0.25, 'power_pos'),
      port('M', 'M', 'left', 0.75, 'power_neg'),
      port('ETH', 'ETH', 'right', 0.5, 'ethercat'),
    ],
  }),
  moduleSymbol({
    id: 'io_link_master',
    name: 'IO-Link 主站 (IOL)',
    nameEn: 'IO-Link Master',
    defaultTagPrefix: 'IOL',
    category: '机器人系统',
    domain: 'robotics-harness',
    standard: 'IEC 60617',
    width: 80,
    height: 56,
    accent: '#059669',
    defaultSpec: '8-port EtherNet/IP',
    descriptionZh: '汇聚多个 IO-Link 设备并接入工业以太网，实现传感器参数配置、诊断和数据交换。',
    descriptionEn:
      'Aggregates multiple IO-Link devices onto industrial Ethernet for sensor configuration, diagnostics and data exchange.',
    aliases: ['IOL', 'IO-Link主站', 'IO-Link网关', 'io link master', 'iol master'],
    keywords: ['IO-Link', '主站', '传感器', 'io link master', 'industrial ethernet'],
    label: 'IOL',
    subtitle: 'MASTER',
    ports: [
      port('P24', '24V', 'left', 0.25, 'power_pos'),
      port('M', 'M', 'left', 0.75, 'power_neg'),
      port('IO1', 'IO1', 'right', 0.2, 'signal_io'),
      port('IO2', 'IO2', 'right', 0.5, 'signal_io'),
      port('IO3', 'IO3', 'right', 0.8, 'signal_io'),
    ],
  }),
  moduleSymbol({
    id: 'motor_protector',
    name: '电动机保护器 (MP)',
    nameEn: 'Motor Protection Relay',
    defaultTagPrefix: 'MP',
    category: '开关与保护',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    width: 64,
    height: 80,
    accent: '#dc2626',
    defaultSpec: 'AC400V 0.1-60A',
    descriptionZh: '监测三相电流与热状态，在过载、缺相、堵转和不平衡时切断电机电源。',
    descriptionEn:
      'Monitors three-phase current and thermal state to disconnect motors on overload, phase loss, stall or imbalance.',
    aliases: ['MP', '电机保护器', '马达保护器', 'motor protector', 'motor protection relay'],
    keywords: ['电机保护', '过载', '缺相', 'motor protector', 'overload', 'phase loss'],
    label: 'MP',
    subtitle: 'MOTOR',
    detail: `
      <g fill="none" stroke="#991b1b" stroke-width="1.3">
        <rect x="18" y="52" width="6" height="7" rx="1"/>
        <rect x="29" y="52" width="6" height="7" rx="1"/>
        <rect x="40" y="52" width="6" height="7" rx="1"/>
      </g>
      <text x="32" y="67" text-anchor="middle" font-size="6.5" font-weight="600" fill="#991b1b">I&gt;</text>
    `,
    body: { x: 12, y: 12, width: 40, height: 56 },
    ports: [
      port('L1', 'L1', 'top', 0.2, 'ac_phase'),
      port('L2', 'L2', 'top', 0.5, 'ac_phase'),
      port('L3', 'L3', 'top', 0.8, 'ac_phase'),
      port('T1', 'T1', 'bottom', 0.2, 'ac_phase'),
      port('T2', 'T2', 'bottom', 0.5, 'ac_phase'),
      port('T3', 'T3', 'bottom', 0.8, 'ac_phase'),
    ],
  }),
  moduleSymbol({
    id: 'phase_sequence_relay',
    name: '相序保护器 (XQ)',
    nameEn: 'Phase-Sequence Protection Relay',
    defaultTagPrefix: 'XQ',
    category: '测量与保护',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    width: 64,
    height: 80,
    accent: '#d97706',
    defaultSpec: 'AC400V 3-phase',
    descriptionZh: '检测三相电源的相序、缺相和电压不平衡，防止电机或设备因错误相序而反向或损坏。',
    descriptionEn:
      'Detects phase sequence, phase loss and voltage imbalance to prevent reverse rotation or damage to motors and equipment.',
    aliases: ['XQ', '相序继电器', '相序保护', 'phase sequence relay', 'phase monitor'],
    keywords: ['相序', '缺相', '电压不平衡', 'phase sequence', 'phase monitor', 'protection'],
    label: 'XQ',
    subtitle: 'PHASE',
    body: { x: 12, y: 12, width: 40, height: 56 },
    ports: [
      port('L1', 'L1', 'left', 0.2, 'ac_phase'),
      port('L2', 'L2', 'left', 0.5, 'ac_phase'),
      port('L3', 'L3', 'left', 0.8, 'ac_phase'),
      port('OUT', 'OUT', 'right', 0.5, 'signal_io'),
    ],
  }),
]

export const EXTENSION_SYMBOL_PACKS: readonly ExtensionSymbolPack[] = [
  {
    id: 'general-electrical',
    nameZh: '通用电气补充包',
    nameEn: 'General Electrical Essentials',
    descriptionZh:
      '补充常用低压保护、主令与报警器件、电子功率元件、电机、电源和连接件，含 1P–4P 空气开关、塑壳断路器、温控器、时控开关与功率/频率表，共 39 个紧凑符号。',
    descriptionEn:
      'Adds 39 compact symbols for common low-voltage protection, controls, alarms, power electronics, motors, supplies and connections, including 1P-4P miniature circuit breakers.',
    version: '1.0.0',
    symbols: GENERAL_ELECTRICAL_SYMBOLS,
  },
  {
    id: 'industrial-control',
    nameZh: '工业控制与仪表包',
    nameEn: 'Industrial Control and Instrumentation',
    descriptionZh:
      '补充 PLC、HMI、工业网络、机器人安全、过程仪表和电机保护符号，共 22 个紧凑符号。',
    descriptionEn:
      'Adds 22 compact symbols for PLCs, HMI, industrial networking, robot safety, process instruments and motor protection.',
    version: '1.0.0',
    symbols: INDUSTRIAL_CONTROL_SYMBOLS,
  },
]

/** All extension symbol ids, useful for collision checks and installation UIs. */
export const EXTENSION_SYMBOL_IDS: ReadonlySet<string> = new Set(
  EXTENSION_SYMBOL_PACKS.flatMap((pack) => pack.symbols.map((symbol) => symbol.id)),
)
