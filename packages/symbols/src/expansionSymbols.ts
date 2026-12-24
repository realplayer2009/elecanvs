import type { SymbolDefinition } from './index.js'

/**
 * Phase 3.5 catalogue expansion: primary power equipment, process instrumentation,
 * electronic components, and robot safety / HMI devices.
 *
 * Geometry is deliberately self-contained inline SVG so the library remains
 * browser-safe and does not depend on external symbol assets.
 */
export const EXPANSION_SYMBOLS: SymbolDefinition[] = [
  {
    id: 'power_transformer',
    name: '双绕组电力变压器 (T)',
    nameEn: 'Two-Winding Power Transformer',
    defaultTagPrefix: 'T',
    category: '电力一次设备',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    width: 160,
    height: 160,
    accent: '#b45309',
    defaultSpec: '10kV/0.4kV 1250kVA',
    standardReference: 'GB/T 4728 电力变压器图形符号',
    usage: '用于 10kV 配电变压器一、二次主回路接线。',
    keywords: ['变压器', '10kV', '配电变压器', 'transformer'],
    svgBody: `
      <rect x="3.5" y="3.5" width="153" height="153" rx="6" fill="#fffbeb" stroke="#d6d3d1" stroke-width="1.25"/>
      <text x="80" y="20" text-anchor="middle" font-size="10" font-weight="600" fill="#92400e">10kV / 0.4kV</text>
      <line x1="3.5" y1="55" x2="58" y2="55" stroke="#0f172a" stroke-width="2"/>
      <line x1="3.5" y1="80" x2="58" y2="80" stroke="#0f172a" stroke-width="2"/>
      <line x1="3.5" y1="105" x2="58" y2="105" stroke="#0f172a" stroke-width="2"/>
      <g fill="none" stroke="#b45309" stroke-width="2.2">
        <path d="M58 45a10 10 0 0 1 0 20a10 10 0 0 1 0 20"/>
        <path d="M58 70a10 10 0 0 1 0 20a10 10 0 0 1 0 20"/>
        <path d="M58 95a10 10 0 0 1 0 20"/>
        <path d="M102 45a10 10 0 0 0 0 20a10 10 0 0 0 0 20"/>
        <path d="M102 70a10 10 0 0 0 0 20a10 10 0 0 0 0 20"/>
        <path d="M102 95a10 10 0 0 0 0 20"/>
      </g>
      <line x1="80" y1="42" x2="80" y2="118" stroke="#92400e" stroke-width="2.5"/>
      <line x1="102" y1="55" x2="156.5" y2="55" stroke="#0f172a" stroke-width="2"/>
      <line x1="102" y1="80" x2="156.5" y2="80" stroke="#0f172a" stroke-width="2"/>
      <line x1="102" y1="105" x2="156.5" y2="105" stroke="#0f172a" stroke-width="2"/>
      <text x="42" y="139" text-anchor="middle" font-size="9" fill="#78716c">高压侧</text>
      <text x="118" y="139" text-anchor="middle" font-size="9" fill="#78716c">低压侧</text>
    `,
    ports: [
      {
        id: 'HV_U',
        label: 'L1',
        side: 'left',
        offset: 0.25,
        electricalType: 'ac_phase',
        voltage: 'AC10kV',
        pinNumber: '1',
      },
      {
        id: 'HV_V',
        label: 'L2',
        side: 'left',
        offset: 0.5,
        electricalType: 'ac_phase',
        voltage: 'AC10kV',
        pinNumber: '2',
      },
      {
        id: 'HV_W',
        label: 'L3',
        side: 'left',
        offset: 0.75,
        electricalType: 'ac_phase',
        voltage: 'AC10kV',
        pinNumber: '3',
      },
      {
        id: 'LV_U',
        label: 'U',
        side: 'right',
        offset: 0.25,
        electricalType: 'ac_phase',
        voltage: 'AC400V',
        pinNumber: '4',
      },
      {
        id: 'LV_V',
        label: 'V',
        side: 'right',
        offset: 0.5,
        electricalType: 'ac_phase',
        voltage: 'AC400V',
        pinNumber: '5',
      },
      {
        id: 'LV_W',
        label: 'W',
        side: 'right',
        offset: 0.75,
        electricalType: 'ac_phase',
        voltage: 'AC400V',
        pinNumber: '6',
      },
    ],
  },
  {
    id: 'surge_arrester',
    name: '氧化锌避雷器 (F)',
    nameEn: 'Zinc Oxide Surge Arrester',
    defaultTagPrefix: 'F',
    category: '电力一次设备',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    width: 80,
    height: 130,
    accent: '#b45309',
    defaultSpec: '10kV 避雷器',
    standardReference: 'GB/T 4728 避雷器图形符号',
    usage: '并接于变压器、开关柜或线路端限制雷电过电压。',
    keywords: ['避雷器', '氧化锌', 'MOA', 'arrester'],
    svgBody: `
      <line x1="40" y1="3.5" x2="40" y2="30" stroke="#0f172a" stroke-width="2"/>
      <rect x="30" y="30" width="20" height="54" rx="3" fill="#fef3c7" stroke="#b45309" stroke-width="2"/>
      <path d="M39 38h8v18h-8v12h8v10h-8" fill="none" stroke="#92400e" stroke-width="1.8"/>
      <line x1="40" y1="84" x2="40" y2="105" stroke="#0f172a" stroke-width="2"/>
      <line x1="24" y1="105" x2="56" y2="105" stroke="#0f172a" stroke-width="2"/>
      <line x1="28" y1="112" x2="52" y2="112" stroke="#0f172a" stroke-width="2"/>
      <line x1="33" y1="119" x2="47" y2="119" stroke="#0f172a" stroke-width="2"/>
      <text x="40" y="25" text-anchor="middle" font-size="9" fill="#92400e">MOA</text>
    `,
    ports: [
      {
        id: 'TOP',
        label: 'L',
        side: 'top',
        offset: 0.5,
        electricalType: 'ac_phase',
        voltage: 'AC10kV',
      },
      {
        id: 'PE',
        label: 'PE',
        side: 'bottom',
        offset: 0.5,
        electricalType: 'ground',
        pinNumber: 'PE',
      },
    ],
  },
  {
    id: 'capacitor_bank',
    name: '并联电容器组 (C)',
    nameEn: 'Shunt Capacitor Bank',
    defaultTagPrefix: 'C',
    category: '电力一次设备',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    width: 120,
    height: 100,
    accent: '#0369a1',
    defaultSpec: '10kV 300kvar',
    standardReference: 'GB/T 4728 电容器与电容器组图形符号',
    usage: '用于配电系统无功补偿和功率因数改善。',
    keywords: ['电容器组', '无功补偿', '电容', 'capacitor bank'],
    svgBody: `
      <rect x="3.5" y="3.5" width="113" height="93" rx="6" fill="#f0f9ff" stroke="#bae6fd" stroke-width="1.25"/>
      <line x1="3.5" y1="25" x2="44" y2="25" stroke="#0f172a" stroke-width="2"/>
      <line x1="3.5" y1="50" x2="44" y2="50" stroke="#0f172a" stroke-width="2"/>
      <line x1="3.5" y1="75" x2="44" y2="75" stroke="#0f172a" stroke-width="2"/>
      <g fill="none" stroke="#0369a1" stroke-width="2">
        <line x1="44" y1="12" x2="44" y2="38"/><line x1="52" y1="12" x2="52" y2="38"/>
        <line x1="44" y1="37" x2="44" y2="63"/><line x1="52" y1="37" x2="52" y2="63"/>
        <line x1="44" y1="62" x2="44" y2="88"/><line x1="52" y1="62" x2="52" y2="88"/>
      </g>
      <line x1="52" y1="25" x2="76" y2="25" stroke="#0f172a" stroke-width="1.6"/>
      <line x1="52" y1="50" x2="76" y2="50" stroke="#0f172a" stroke-width="1.6"/>
      <line x1="52" y1="75" x2="76" y2="75" stroke="#0f172a" stroke-width="1.6"/>
      <line x1="76" y1="25" x2="76" y2="75" stroke="#0f172a" stroke-width="1.6"/>
      <text x="91" y="82" text-anchor="middle" font-size="10" fill="#075985">Q</text>
    `,
    ports: [
      {
        id: 'L1',
        label: 'L1',
        side: 'left',
        offset: 0.25,
        electricalType: 'ac_phase',
        voltage: 'AC10kV',
      },
      {
        id: 'L2',
        label: 'L2',
        side: 'left',
        offset: 0.5,
        electricalType: 'ac_phase',
        voltage: 'AC10kV',
      },
      {
        id: 'L3',
        label: 'L3',
        side: 'left',
        offset: 0.75,
        electricalType: 'ac_phase',
        voltage: 'AC10kV',
      },
    ],
  },
  {
    id: 'reactor',
    name: '串联电抗器 (L)',
    nameEn: 'Series Reactor',
    defaultTagPrefix: 'L',
    category: '电力一次设备',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    width: 120,
    height: 80,
    accent: '#7c3aed',
    defaultSpec: '10kV 600A',
    standardReference: 'GB/T 4728 电感线圈与电抗器图形符号',
    usage: '串联于主回路，用于限流或与电容器组构成滤波支路。',
    keywords: ['电抗器', '限流', '电感', 'reactor'],
    svgBody: `
      <rect x="3.5" y="3.5" width="113" height="73" rx="6" fill="#f5f3ff" stroke="#ddd6fe" stroke-width="1.25"/>
      <line x1="3.5" y1="40" x2="28" y2="40" stroke="#0f172a" stroke-width="2"/>
      <g fill="none" stroke="#7c3aed" stroke-width="2.2">
        <path d="M28 28a12 12 0 0 1 0 24a12 12 0 0 1 0-24"/>
        <path d="M40 28a12 12 0 0 1 0 24a12 12 0 0 1 0-24"/>
        <path d="M52 28a12 12 0 0 1 0 24a12 12 0 0 1 0-24"/>
        <path d="M64 28a12 12 0 0 1 0 24a12 12 0 0 1 0-24"/>
        <path d="M76 28a12 12 0 0 1 0 24a12 12 0 0 1 0-24"/>
      </g>
      <line x1="88" y1="40" x2="116.5" y2="40" stroke="#0f172a" stroke-width="2"/>
      <text x="60" y="66" text-anchor="middle" font-size="10" fill="#6d28d9">L</text>
    `,
    ports: [
      {
        id: 'IN',
        label: 'IN',
        side: 'left',
        offset: 0.5,
        electricalType: 'ac_phase',
        voltage: 'AC10kV',
      },
      {
        id: 'OUT',
        label: 'OUT',
        side: 'right',
        offset: 0.5,
        electricalType: 'ac_phase',
        voltage: 'AC10kV',
      },
    ],
  },
  {
    id: 'ats_transfer',
    name: '双电源自动切换装置 (ATS)',
    nameEn: 'Automatic Transfer Switch (ATS)',
    defaultTagPrefix: 'ATS',
    category: '电力一次设备',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    width: 150,
    height: 140,
    accent: '#dc2626',
    defaultSpec: 'AC400V 250A',
    standardReference: 'GB/T 4728 电源切换装置图形符号',
    usage: '在两路电源间自动切换，为重要负荷提供连续供电。',
    keywords: ['双电源', '自动切换', 'ATS', 'transfer switch'],
    svgBody: `
      <rect x="3.5" y="3.5" width="143" height="133" rx="6" fill="#fef2f2" stroke="#fecaca" stroke-width="1.25"/>
      <text x="75" y="21" text-anchor="middle" font-size="11" font-weight="600" fill="#991b1b">ATS</text>
      <line x1="3.5" y1="50" x2="44" y2="50" stroke="#0f172a" stroke-width="2"/>
      <line x1="3.5" y1="90" x2="44" y2="90" stroke="#0f172a" stroke-width="2"/>
      <circle cx="44" cy="50" r="2.5" fill="#0f172a"/><circle cx="44" cy="90" r="2.5" fill="#0f172a"/>
      <line x1="44" y1="50" x2="76" y2="70" stroke="#dc2626" stroke-width="2.2"/>
      <line x1="44" y1="90" x2="76" y2="70" stroke="#94a3b8" stroke-width="2" stroke-dasharray="4 3"/>
      <circle cx="78" cy="70" r="3" fill="#fff" stroke="#0f172a" stroke-width="2"/>
      <line x1="78" y1="70" x2="146.5" y2="70" stroke="#0f172a" stroke-width="2"/>
      <text x="25" y="42" text-anchor="middle" font-size="9" fill="#7f1d1d">S1</text>
      <text x="25" y="108" text-anchor="middle" font-size="9" fill="#7f1d1d">S2</text>
      <text x="127" y="61" text-anchor="middle" font-size="9" fill="#7f1d1d">LOAD</text>
      <line x1="75" y1="130" x2="75" y2="136.5" stroke="#0f172a" stroke-width="2"/>
    `,
    ports: [
      {
        id: 'SOURCE1',
        label: 'S1',
        side: 'left',
        offset: 0.3,
        electricalType: 'ac_phase',
        voltage: 'AC400V',
      },
      {
        id: 'SOURCE2',
        label: 'S2',
        side: 'left',
        offset: 0.7,
        electricalType: 'ac_phase',
        voltage: 'AC400V',
      },
      {
        id: 'LOAD',
        label: 'L1',
        side: 'right',
        offset: 0.5,
        electricalType: 'ac_phase',
        voltage: 'AC400V',
      },
      {
        id: 'AUTO',
        label: 'AUTO',
        side: 'bottom',
        offset: 0.5,
        electricalType: 'signal_io',
        voltage: 'DC24V',
        optional: true,
      },
    ],
  },
  {
    id: 'contactor_main',
    name: '交流接触器主触点 (KM)',
    nameEn: 'AC Contactor Main Contacts',
    defaultTagPrefix: 'KM',
    category: '电力一次设备',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    width: 120,
    height: 140,
    accent: '#b45309',
    defaultSpec: 'AC400V 100A',
    standardReference: 'GB/T 4728 接触器主触点图形符号',
    usage: '表示三相接触器的三极主触点，用于电机或馈线投切。',
    keywords: ['接触器', '主触点', 'KM', 'contactor'],
    svgBody: `
      <rect x="3.5" y="3.5" width="113" height="133" rx="6" fill="#fffbeb" stroke="#fde68a" stroke-width="1.25"/>
      <g stroke="#0f172a" stroke-width="2" fill="none">
        <line x1="30" y1="3.5" x2="30" y2="34"/><circle cx="30" cy="35" r="2.3" fill="#0f172a"/>
        <line x1="30" y1="102" x2="30" y2="136.5"/><circle cx="30" cy="102" r="2.3" fill="#0f172a"/>
        <line x1="30" y1="102" x2="38" y2="42"/>
        <line x1="60" y1="3.5" x2="60" y2="34"/><circle cx="60" cy="35" r="2.3" fill="#0f172a"/>
        <line x1="60" y1="102" x2="60" y2="136.5"/><circle cx="60" cy="102" r="2.3" fill="#0f172a"/>
        <line x1="60" y1="102" x2="68" y2="42"/>
        <line x1="90" y1="3.5" x2="90" y2="34"/><circle cx="90" cy="35" r="2.3" fill="#0f172a"/>
        <line x1="90" y1="102" x2="90" y2="136.5"/><circle cx="90" cy="102" r="2.3" fill="#0f172a"/>
        <line x1="90" y1="102" x2="98" y2="42"/>
      </g>
      <line x1="38" y1="70" x2="98" y2="70" stroke="#b45309" stroke-width="2" stroke-dasharray="5 3"/>
      <text x="60" y="121" text-anchor="middle" font-size="10" fill="#92400e">KM</text>
    `,
    ports: [
      {
        id: '1L1',
        label: '1L1',
        side: 'top',
        offset: 0.25,
        electricalType: 'ac_phase',
        pinNumber: '1',
      },
      {
        id: '3L2',
        label: '3L2',
        side: 'top',
        offset: 0.5,
        electricalType: 'ac_phase',
        pinNumber: '3',
      },
      {
        id: '5L3',
        label: '5L3',
        side: 'top',
        offset: 0.75,
        electricalType: 'ac_phase',
        pinNumber: '5',
      },
      {
        id: '2T1',
        label: '2T1',
        side: 'bottom',
        offset: 0.25,
        electricalType: 'ac_phase',
        pinNumber: '2',
      },
      {
        id: '4T2',
        label: '4T2',
        side: 'bottom',
        offset: 0.5,
        electricalType: 'ac_phase',
        pinNumber: '4',
      },
      {
        id: '6T3',
        label: '6T3',
        side: 'bottom',
        offset: 0.75,
        electricalType: 'ac_phase',
        pinNumber: '6',
      },
    ],
  },
  {
    id: 'soft_starter',
    name: '软起动器 (SS)',
    nameEn: 'Soft Starter',
    defaultTagPrefix: 'SS',
    category: '电力一次设备',
    domain: 'power-secondary',
    standard: 'GB/T 4728',
    width: 140,
    height: 120,
    accent: '#0f766e',
    defaultSpec: 'AC380V 75kW',
    standardReference: 'GB/T 4728 电动机软起动装置图形符号',
    usage: '通过逐步升压或限流启动三相异步电动机。',
    keywords: ['软起动', '软启动', '电机', 'soft starter'],
    svgBody: `
      <rect x="3.5" y="3.5" width="133" height="113" rx="6" fill="#f0fdfa" stroke="#99f6e4" stroke-width="1.25"/>
      <text x="70" y="24" text-anchor="middle" font-size="11" font-weight="600" fill="#115e59">SOFT START</text>
      <g stroke="#0f172a" stroke-width="1.8" fill="none">
        <line x1="3.5" y1="42" x2="36" y2="42"/><line x1="104" y1="42" x2="136.5" y2="42"/>
        <line x1="3.5" y1="70" x2="36" y2="70"/><line x1="104" y1="70" x2="136.5" y2="70"/>
        <line x1="3.5" y1="98" x2="36" y2="98"/><line x1="104" y1="98" x2="136.5" y2="98"/>
        <path d="M44 32h12v20H44zM84 32h12v20H84z"/>
        <path d="M44 60h12v20H44zM84 60h12v20H84z"/>
        <path d="M44 88h12v20H44zM84 88h12v20H84z"/>
      </g>
      <path d="M70 38l-8 16h8l-8 16" fill="none" stroke="#0f766e" stroke-width="2"/>
      <line x1="70" y1="3.5" x2="70" y2="29" stroke="#0f172a" stroke-width="2"/>
      <text x="70" y="44" text-anchor="middle" font-size="8" fill="#0f766e">CTRL</text>
    `,
    ports: [
      {
        id: 'L1',
        label: 'L1',
        side: 'left',
        offset: 0.3,
        electricalType: 'ac_phase',
        voltage: 'AC380V',
      },
      {
        id: 'L2',
        label: 'L2',
        side: 'left',
        offset: 0.55,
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
      {
        id: 'T1',
        label: 'T1',
        side: 'right',
        offset: 0.3,
        electricalType: 'ac_phase',
        voltage: 'AC380V',
      },
      {
        id: 'T2',
        label: 'T2',
        side: 'right',
        offset: 0.55,
        electricalType: 'ac_phase',
        voltage: 'AC380V',
      },
      {
        id: 'T3',
        label: 'T3',
        side: 'right',
        offset: 0.8,
        electricalType: 'ac_phase',
        voltage: 'AC380V',
      },
      {
        id: 'CTRL',
        label: 'CTRL',
        side: 'top',
        offset: 0.5,
        electricalType: 'signal_io',
        voltage: 'DC24V',
      },
    ],
  },
  {
    id: 'brake_resistor',
    name: '制动电阻 (R)',
    nameEn: 'Braking Resistor',
    defaultTagPrefix: 'R',
    category: '电力一次设备',
    domain: 'power-secondary',
    standard: 'IEC 60617',
    width: 120,
    height: 80,
    accent: '#dc2626',
    defaultSpec: '100Ω 2kW',
    standardReference: 'IEC 60617 电阻器图形符号',
    usage: '并接于变频器或伺服驱动器直流母线，消耗再生制动能量。',
    keywords: ['制动电阻', '刹车电阻', '变频器', 'brake resistor'],
    svgBody: `
      <rect x="3.5" y="3.5" width="113" height="73" rx="6" fill="#fef2f2" stroke="#fecaca" stroke-width="1.25"/>
      <line x1="3.5" y1="40" x2="25" y2="40" stroke="#0f172a" stroke-width="2"/>
      <polyline points="25,40 32,24 44,56 56,24 68,56 80,24 92,56 96,40" fill="none" stroke="#dc2626" stroke-width="2.2"/>
      <line x1="96" y1="40" x2="116.5" y2="40" stroke="#0f172a" stroke-width="2"/>
      <text x="25" y="28" text-anchor="middle" font-size="8" fill="#991b1b">P+</text>
      <text x="96" y="28" text-anchor="middle" font-size="8" fill="#991b1b">N−</text>
      <text x="60" y="69" text-anchor="middle" font-size="9" fill="#991b1b">BRAKE</text>
    `,
    ports: [
      {
        id: 'P',
        label: 'P+',
        side: 'left',
        offset: 0.5,
        electricalType: 'power_pos',
        voltage: 'DC750V',
      },
      {
        id: 'N',
        label: 'N−',
        side: 'right',
        offset: 0.5,
        electricalType: 'power_neg',
        voltage: 'DC750V',
      },
    ],
  },
  {
    id: 'signal_isolator',
    name: '信号隔离器 (SI)',
    nameEn: 'Signal Isolator',
    defaultTagPrefix: 'SI',
    category: '过程仪表与控制',
    domain: 'power-secondary',
    standard: 'IEC 60617',
    width: 120,
    height: 80,
    accent: '#0284c7',
    defaultSpec: '4–20mA 隔离',
    standardReference: 'IEC 60617 信号隔离与变换单元图形符号',
    usage: '隔离输入与输出回路，实现模拟量、开关量或通讯信号的安全转换。',
    keywords: ['隔离器', '信号隔离', 'SI', 'isolator'],
    svgBody: `
      <rect x="3.5" y="3.5" width="113" height="73" rx="6" fill="#f0f9ff" stroke="#bae6fd" stroke-width="1.25"/>
      <text x="60" y="23" text-anchor="middle" font-size="10" font-weight="600" fill="#075985">ISOLATOR</text>
      <line x1="3.5" y1="24" x2="36" y2="24" stroke="#0f172a" stroke-width="2"/>
      <line x1="3.5" y1="56" x2="36" y2="56" stroke="#0f172a" stroke-width="2"/>
      <line x1="84" y1="24" x2="116.5" y2="24" stroke="#0f172a" stroke-width="2"/>
      <line x1="84" y1="56" x2="116.5" y2="56" stroke="#0f172a" stroke-width="2"/>
      <rect x="36" y="31" width="48" height="25" fill="#e0f2fe" stroke="#0284c7" stroke-width="1.8"/>
      <line x1="57" y1="31" x2="57" y2="56" stroke="#0284c7" stroke-width="1.8" stroke-dasharray="4 3"/>
      <path d="M63 38h8v9h-8z" fill="none" stroke="#0369a1" stroke-width="1.2"/>
      <text x="18" y="48" text-anchor="middle" font-size="7" fill="#334155">IN</text>
      <text x="102" y="48" text-anchor="middle" font-size="7" fill="#334155">OUT</text>
    `,
    ports: [
      {
        id: 'IN_POS',
        label: 'IN+',
        side: 'left',
        offset: 0.3,
        electricalType: 'signal_io',
        voltage: 'DC24V',
      },
      { id: 'IN_NEG', label: 'IN−', side: 'left', offset: 0.7, electricalType: 'power_neg' },
      {
        id: 'OUT_POS',
        label: 'OUT+',
        side: 'right',
        offset: 0.3,
        electricalType: 'signal_io',
        voltage: 'DC24V',
      },
      { id: 'OUT_NEG', label: 'OUT−', side: 'right', offset: 0.7, electricalType: 'power_neg' },
    ],
  },
  {
    id: 'safety_relay',
    name: '安全继电器 (KA)',
    nameEn: 'Safety Relay',
    defaultTagPrefix: 'KA',
    category: '过程仪表与控制',
    domain: 'hybrid',
    standard: 'IEC 60617',
    width: 130,
    height: 130,
    accent: '#dc2626',
    defaultSpec: '双通道急停监控',
    standardReference: 'IEC 60617 安全继电器与监控单元图形符号',
    usage: '监控急停、安全门等双通道输入，并输出安全触点或允许信号。',
    keywords: ['安全继电器', '急停', '安全回路', 'safety relay'],
    svgBody: `
      <rect x="3.5" y="3.5" width="123" height="123" rx="6" fill="#fff7ed" stroke="#fdba74" stroke-width="1.25"/>
      <rect x="34" y="20" width="62" height="90" rx="4" fill="#fff" stroke="#dc2626" stroke-width="1.8"/>
      <text x="65" y="48" text-anchor="middle" font-size="11" font-weight="700" fill="#b91c1c">SAFETY</text>
      <text x="65" y="64" text-anchor="middle" font-size="8" fill="#9a3412">DUAL CHANNEL</text>
      <g stroke="#0f172a" stroke-width="1.8" fill="none">
        <line x1="3.5" y1="26" x2="34" y2="26"/><line x1="3.5" y1="52" x2="34" y2="52"/>
        <line x1="3.5" y1="78" x2="34" y2="78"/><line x1="3.5" y1="104" x2="34" y2="104"/>
        <line x1="96" y1="43" x2="126.5" y2="43"/><line x1="96" y1="65" x2="126.5" y2="65"/>
        <line x1="65" y1="3.5" x2="65" y2="20"/><line x1="65" y1="110" x2="65" y2="126.5"/>
        <line x1="42" y1="126.5" x2="42" y2="110"/><line x1="88" y1="126.5" x2="88" y2="110"/>
      </g>
      <circle cx="65" cy="118" r="4" fill="#fff" stroke="#dc2626" stroke-width="1.5"/>
      <text x="65" y="99" text-anchor="middle" font-size="8" fill="#9a3412">RESET</text>
    `,
    ports: [
      {
        id: 'S11',
        label: 'S11',
        side: 'left',
        offset: 0.2,
        electricalType: 'signal_io',
        voltage: 'DC24V',
      },
      {
        id: 'S12',
        label: 'S12',
        side: 'left',
        offset: 0.4,
        electricalType: 'signal_io',
        voltage: 'DC24V',
      },
      {
        id: 'S21',
        label: 'S21',
        side: 'left',
        offset: 0.6,
        electricalType: 'signal_io',
        voltage: 'DC24V',
      },
      {
        id: 'S22',
        label: 'S22',
        side: 'left',
        offset: 0.8,
        electricalType: 'signal_io',
        voltage: 'DC24V',
      },
      {
        id: '13',
        label: '13',
        side: 'right',
        offset: 0.3,
        electricalType: 'contact_no',
        pinNumber: '13',
      },
      {
        id: '14',
        label: '14',
        side: 'right',
        offset: 0.7,
        electricalType: 'contact_no',
        pinNumber: '14',
      },
      {
        id: 'RESET',
        label: 'RESET',
        side: 'top',
        offset: 0.5,
        electricalType: 'signal_io',
        voltage: 'DC24V',
      },
      {
        id: 'A1',
        label: 'A1',
        side: 'bottom',
        offset: 0.3,
        electricalType: 'power_pos',
        voltage: 'DC24V',
      },
      { id: 'A2', label: 'A2', side: 'bottom', offset: 0.7, electricalType: 'power_neg' },
    ],
  },
  {
    id: 'proximity_sensor',
    name: '接近开关 (SQ)',
    nameEn: 'Proximity Sensor',
    defaultTagPrefix: 'SQ',
    category: '过程仪表与控制',
    domain: 'power-secondary',
    standard: 'IEC 60617',
    width: 90,
    height: 100,
    accent: '#0891b2',
    defaultSpec: '三线 NPN DC24V',
    standardReference: 'IEC 60617 接近开关图形符号',
    usage: '无接触检测金属目标位置，棕色接正电源、蓝色接 0V、黑色输出。',
    keywords: ['接近开关', 'NPN', 'PNP', 'proximity sensor'],
    svgBody: `
      <rect x="3.5" y="3.5" width="83" height="93" rx="6" fill="#ecfeff" stroke="#a5f3fc" stroke-width="1.25"/>
      <rect x="20" y="28" width="50" height="42" rx="4" fill="#fff" stroke="#0891b2" stroke-width="1.8"/>
      <path d="M31 58V40a9 9 0 0 1 18 0v18M37 58V40a3 3 0 0 1 6 0v18" fill="none" stroke="#0e7490" stroke-width="1.6"/>
      <path d="M58 37l8-8M58 46l12-2M58 55l8 8" stroke="#0891b2" stroke-width="1.6"/>
      <line x1="45" y1="3.5" x2="45" y2="28" stroke="#854d0e" stroke-width="2"/>
      <line x1="45" y1="70" x2="45" y2="96.5" stroke="#1d4ed8" stroke-width="2"/>
      <line x1="70" y1="50" x2="86.5" y2="50" stroke="#0f172a" stroke-width="2"/>
      <text x="45" y="18" text-anchor="middle" font-size="8" fill="#854d0e">BN +</text>
      <text x="45" y="86" text-anchor="middle" font-size="8" fill="#1d4ed8">BU 0V</text>
      <text x="78" y="42" text-anchor="middle" font-size="8" fill="#0f172a">BK</text>
    `,
    ports: [
      {
        id: 'BN',
        label: '+24V (BN)',
        side: 'top',
        offset: 0.5,
        electricalType: 'power_pos',
        voltage: 'DC24V',
        pinNumber: '1',
      },
      {
        id: 'BU',
        label: '0V (BU)',
        side: 'bottom',
        offset: 0.5,
        electricalType: 'power_neg',
        pinNumber: '3',
      },
      {
        id: 'BK',
        label: 'OUT (BK)',
        side: 'right',
        offset: 0.5,
        electricalType: 'signal_io',
        voltage: 'DC24V',
        pinNumber: '4',
      },
    ],
  },
  {
    id: 'photoelectric_sensor',
    name: '光电传感器 (SP)',
    nameEn: 'Photoelectric Sensor',
    defaultTagPrefix: 'SP',
    category: '过程仪表与控制',
    domain: 'power-secondary',
    standard: 'IEC 60617',
    width: 110,
    height: 110,
    accent: '#0891b2',
    defaultSpec: '三线 PNP DC24V',
    standardReference: 'IEC 60617 光电传感器图形符号',
    usage: '通过红外或激光检测物体、反射标或槽口，输出开关量。',
    keywords: ['光电传感器', '光电开关', 'PNP', 'photoelectric'],
    svgBody: `
      <rect x="3.5" y="3.5" width="103" height="103" rx="6" fill="#ecfeff" stroke="#a5f3fc" stroke-width="1.25"/>
      <rect x="29" y="33" width="52" height="44" rx="4" fill="#fff" stroke="#0891b2" stroke-width="1.8"/>
      <circle cx="55" cy="55" r="11" fill="#cffafe" stroke="#0e7490" stroke-width="1.5"/>
      <path d="M45 55l7 7 13-15" fill="none" stroke="#0e7490" stroke-width="1.8"/>
      <path d="M23 39L13 29M23 49H9M23 59l-10 10" stroke="#0891b2" stroke-width="1.8" fill="none"/>
      <line x1="55" y1="3.5" x2="55" y2="33" stroke="#854d0e" stroke-width="2"/>
      <line x1="55" y1="77" x2="55" y2="106.5" stroke="#1d4ed8" stroke-width="2"/>
      <line x1="81" y1="55" x2="106.5" y2="55" stroke="#0f172a" stroke-width="2"/>
      <text x="55" y="19" text-anchor="middle" font-size="8" fill="#854d0e">BN +</text>
      <text x="55" y="92" text-anchor="middle" font-size="8" fill="#1d4ed8">BU 0V</text>
      <text x="92" y="47" text-anchor="middle" font-size="8" fill="#0f172a">BK</text>
    `,
    ports: [
      {
        id: 'BN',
        label: '+24V (BN)',
        side: 'top',
        offset: 0.5,
        electricalType: 'power_pos',
        voltage: 'DC24V',
        pinNumber: '1',
      },
      {
        id: 'BU',
        label: '0V (BU)',
        side: 'bottom',
        offset: 0.5,
        electricalType: 'power_neg',
        pinNumber: '3',
      },
      {
        id: 'BK',
        label: 'OUT (BK)',
        side: 'right',
        offset: 0.5,
        electricalType: 'signal_io',
        voltage: 'DC24V',
        pinNumber: '4',
      },
    ],
  },
  {
    id: 'float_switch',
    name: '浮球液位开关 (SL)',
    nameEn: 'Float Level Switch',
    defaultTagPrefix: 'SL',
    category: '过程仪表与控制',
    domain: 'power-secondary',
    standard: 'IEC 60617',
    width: 80,
    height: 110,
    accent: '#0369a1',
    defaultSpec: '两线式液位开关',
    standardReference: 'IEC 60617 液位控制与浮子开关图形符号',
    usage: '利用浮球随液位升降切换触点，用于水泵、水箱高低液位报警或控制。',
    keywords: ['浮球', '液位开关', '水位', 'float switch'],
    svgBody: `
      <line x1="40" y1="3.5" x2="40" y2="36" stroke="#0f172a" stroke-width="2"/>
      <line x1="40" y1="75" x2="40" y2="106.5" stroke="#0f172a" stroke-width="2"/>
      <circle cx="40" cy="55" r="18" fill="#e0f2fe" stroke="#0369a1" stroke-width="2"/>
      <path d="M24 55h32M40 37v36" stroke="#0284c7" stroke-width="1.4"/>
      <circle cx="40" cy="55" r="3" fill="#0369a1"/>
      <path d="M17 91q9-6 18 0t18 0t18 0" fill="none" stroke="#38bdf8" stroke-width="1.6"/>
      <text x="58" y="30" text-anchor="middle" font-size="9" fill="#075985">1</text>
      <text x="58" y="96" text-anchor="middle" font-size="9" fill="#075985">2</text>
    `,
    ports: [
      {
        id: '1',
        label: '1',
        side: 'top',
        offset: 0.5,
        electricalType: 'signal_io',
        pinNumber: '1',
      },
      {
        id: '2',
        label: '2',
        side: 'bottom',
        offset: 0.5,
        electricalType: 'signal_io',
        pinNumber: '2',
      },
    ],
  },
  {
    id: 'pressure_switch',
    name: '压力开关 (SP)',
    nameEn: 'Pressure Switch',
    defaultTagPrefix: 'SP',
    category: '过程仪表与控制',
    domain: 'power-secondary',
    standard: 'IEC 60617',
    width: 100,
    height: 100,
    accent: '#0891b2',
    defaultSpec: 'SPDT 0–1.6MPa',
    standardReference: 'IEC 60617 压力控制与开关图形符号',
    usage: '当介质压力达到设定值时切换触点，用于泵、压缩机或管路压力保护。',
    keywords: ['压力开关', '压力控制器', 'pressure switch'],
    svgBody: `
      <rect x="3.5" y="3.5" width="93" height="93" rx="6" fill="#ecfeff" stroke="#a5f3fc" stroke-width="1.25"/>
      <circle cx="53" cy="52" r="18" fill="#fff" stroke="#0891b2" stroke-width="1.8"/>
      <path d="M53 70V42l9-8" fill="none" stroke="#0f172a" stroke-width="1.8"/>
      <path d="M28 36q10-12 22 0" fill="none" stroke="#0e7490" stroke-width="1.5"/>
      <line x1="3.5" y1="36" x2="24" y2="36" stroke="#0f172a" stroke-width="2"/>
      <line x1="3.5" y1="52" x2="24" y2="52" stroke="#0f172a" stroke-width="2"/>
      <line x1="3.5" y1="68" x2="31" y2="68" stroke="#0f172a" stroke-width="2"/>
      <circle cx="24" cy="36" r="2" fill="#0f172a"/><circle cx="24" cy="52" r="2" fill="#0f172a"/><circle cx="31" cy="68" r="2" fill="#0f172a"/>
      <text x="53" y="88" text-anchor="middle" font-size="9" fill="#0e7490">p</text>
    `,
    ports: [
      {
        id: 'COM',
        label: 'COM',
        side: 'left',
        offset: 0.52,
        electricalType: 'signal_io',
        pinNumber: '2',
      },
      {
        id: 'NO',
        label: 'NO',
        side: 'left',
        offset: 0.36,
        electricalType: 'contact_no',
        pinNumber: '1',
      },
      {
        id: 'NC',
        label: 'NC',
        side: 'left',
        offset: 0.68,
        electricalType: 'contact_nc',
        pinNumber: '3',
      },
    ],
  },
  {
    id: 'diode',
    name: '二极管 (D)',
    nameEn: 'Diode',
    defaultTagPrefix: 'D',
    category: '电子元件',
    domain: 'robotics-harness',
    standard: 'IEC 60617',
    width: 80,
    height: 60,
    accent: '#334155',
    defaultSpec: '1N4007',
    standardReference: 'IEC 60617 半导体二极管图形符号',
    usage: '用于整流、防反接、续流或信号隔离。',
    keywords: ['二极管', '整流', 'diode', '1N4007'],
    svgBody: `
      <rect x="3.5" y="3.5" width="73" height="53" rx="5" fill="#f8fafc" stroke="#e2e8f0" stroke-width="1.25"/>
      <line x1="3.5" y1="30" x2="24" y2="30" stroke="#0f172a" stroke-width="2"/>
      <path d="M24 16l24 14-24 14z" fill="#fff" stroke="#0f172a" stroke-width="2"/>
      <line x1="48" y1="14" x2="48" y2="46" stroke="#0f172a" stroke-width="2.2"/>
      <line x1="48" y1="30" x2="76.5" y2="30" stroke="#0f172a" stroke-width="2"/>
      <text x="22" y="50" text-anchor="middle" font-size="9" fill="#475569">A</text>
      <text x="57" y="50" text-anchor="middle" font-size="9" fill="#475569">K</text>
    `,
    ports: [
      { id: 'A', label: 'A', side: 'left', offset: 0.5, electricalType: 'generic', pinNumber: 'A' },
      {
        id: 'K',
        label: 'K',
        side: 'right',
        offset: 0.5,
        electricalType: 'generic',
        pinNumber: 'K',
      },
    ],
  },
  {
    id: 'led',
    name: '发光二极管 (LED)',
    nameEn: 'Light-Emitting Diode (LED)',
    defaultTagPrefix: 'LED',
    category: '电子元件',
    domain: 'robotics-harness',
    standard: 'IEC 60617',
    width: 80,
    height: 70,
    accent: '#16a34a',
    defaultSpec: 'Ø3mm 红',
    standardReference: 'IEC 60617 发光二极管图形符号',
    usage: '用于状态指示、信号显示或光电发射，需串联限流电阻。',
    keywords: ['发光二极管', 'LED', '指示灯', 'light emitting diode'],
    svgBody: `
      <rect x="3.5" y="3.5" width="73" height="63" rx="5" fill="#f0fdf4" stroke="#dcfce7" stroke-width="1.25"/>
      <line x1="3.5" y1="38" x2="24" y2="38" stroke="#0f172a" stroke-width="2"/>
      <path d="M24 24l24 14-24 14z" fill="#fff" stroke="#0f172a" stroke-width="2"/>
      <line x1="48" y1="22" x2="48" y2="54" stroke="#0f172a" stroke-width="2.2"/>
      <line x1="48" y1="38" x2="76.5" y2="38" stroke="#0f172a" stroke-width="2"/>
      <path d="M35 20l10-8M43 24l10-8" stroke="#16a34a" stroke-width="1.8" fill="none"/>
      <path d="M43 12l3-4 1 5M53 16l3-4 1 5" fill="#16a34a"/>
      <text x="22" y="59" text-anchor="middle" font-size="9" fill="#475569">A</text>
      <text x="57" y="59" text-anchor="middle" font-size="9" fill="#475569">K</text>
    `,
    ports: [
      { id: 'A', label: 'A', side: 'left', offset: 0.5, electricalType: 'generic', pinNumber: 'A' },
      {
        id: 'K',
        label: 'K',
        side: 'right',
        offset: 0.5,
        electricalType: 'generic',
        pinNumber: 'K',
      },
    ],
  },
  {
    id: 'npn_transistor',
    name: 'NPN 双极型晶体管 (VT)',
    nameEn: 'NPN Bipolar Transistor',
    defaultTagPrefix: 'VT',
    category: '电子元件',
    domain: 'robotics-harness',
    standard: 'IEC 60617',
    width: 80,
    height: 100,
    accent: '#7c3aed',
    defaultSpec: 'S8050',
    standardReference: 'IEC 60617 双极型晶体管图形符号',
    usage: '用于数字开关、驱动或小信号放大，基极电流控制集电极电流。',
    keywords: ['三极管', 'NPN', 'S8050', 'transistor'],
    svgBody: `
      <rect x="3.5" y="3.5" width="73" height="93" rx="5" fill="#f5f3ff" stroke="#ede9fe" stroke-width="1.25"/>
      <line x1="3.5" y1="32" x2="32" y2="32" stroke="#0f172a" stroke-width="2"/>
      <line x1="3.5" y1="68" x2="32" y2="68" stroke="#0f172a" stroke-width="2"/>
      <line x1="32" y1="23" x2="32" y2="77" stroke="#0f172a" stroke-width="2.2"/>
      <line x1="32" y1="50" x2="52" y2="50" stroke="#0f172a" stroke-width="2"/>
      <line x1="52" y1="50" x2="68" y2="27" stroke="#0f172a" stroke-width="2"/>
      <line x1="68" y1="27" x2="76.5" y2="27" stroke="#0f172a" stroke-width="2"/>
      <path d="M48 62l12-12-2 12z" fill="#7c3aed" stroke="#5b21b6" stroke-width="1.2"/>
      <circle cx="52" cy="50" r="2.4" fill="#fff" stroke="#0f172a" stroke-width="1.5"/>
      <text x="21" y="25" text-anchor="middle" font-size="9" fill="#475569">B</text>
      <text x="21" y="85" text-anchor="middle" font-size="9" fill="#475569">E</text>
      <text x="65" y="18" text-anchor="middle" font-size="9" fill="#475569">C</text>
    `,
    ports: [
      {
        id: 'B',
        label: 'B',
        side: 'left',
        offset: 0.3,
        electricalType: 'signal_io',
        voltage: 'DC3.3V',
        pinNumber: '1',
      },
      {
        id: 'E',
        label: 'E',
        side: 'left',
        offset: 0.7,
        electricalType: 'power_neg',
        pinNumber: '3',
      },
      {
        id: 'C',
        label: 'C',
        side: 'right',
        offset: 0.25,
        electricalType: 'generic',
        pinNumber: '2',
      },
    ],
  },
  {
    id: 'mosfet_n',
    name: 'N 沟道 MOSFET (VF)',
    nameEn: 'N-Channel MOSFET',
    defaultTagPrefix: 'VF',
    category: '电子元件',
    domain: 'robotics-harness',
    standard: 'IEC 60617',
    width: 100,
    height: 100,
    accent: '#7c3aed',
    defaultSpec: 'IRF540N',
    standardReference: 'IEC 60617 绝缘栅场效应晶体管图形符号',
    usage: '用于高效开关、电机驱动或负载控制，栅极电压控制漏源导通。',
    keywords: ['MOSFET', '场效应管', 'IRF540', 'mosfet'],
    svgBody: `
      <rect x="3.5" y="3.5" width="93" height="93" rx="5" fill="#f5f3ff" stroke="#ede9fe" stroke-width="1.25"/>
      <line x1="3.5" y1="32" x2="37" y2="32" stroke="#0f172a" stroke-width="2"/>
      <line x1="37" y1="22" x2="37" y2="82" stroke="#0f172a" stroke-width="2"/>
      <line x1="37" y1="32" x2="48" y2="32" stroke="#0f172a" stroke-width="2"/>
      <line x1="48" y1="32" x2="65" y2="18" stroke="#0f172a" stroke-width="2"/>
      <line x1="65" y1="18" x2="96.5" y2="18" stroke="#0f172a" stroke-width="2"/>
      <line x1="48" y1="32" x2="65" y2="48" stroke="#0f172a" stroke-width="2"/>
      <line x1="65" y1="48" x2="65" y2="96.5" stroke="#0f172a" stroke-width="2"/>
      <path d="M51 73l9-9-2 10z" fill="#7c3aed" stroke="#5b21b6" stroke-width="1.2"/>
      <path d="M56 32h6v24h-6z" fill="#ede9fe" stroke="#7c3aed" stroke-width="1.4"/>
      <text x="22" y="25" text-anchor="middle" font-size="9" fill="#475569">G</text>
      <text x="78" y="11" text-anchor="middle" font-size="9" fill="#475569">D</text>
      <text x="76" y="90" text-anchor="middle" font-size="9" fill="#475569">S</text>
    `,
    ports: [
      {
        id: 'G',
        label: 'G',
        side: 'left',
        offset: 0.3,
        electricalType: 'signal_io',
        voltage: 'DC10V',
        pinNumber: '1',
      },
      {
        id: 'D',
        label: 'D',
        side: 'right',
        offset: 0.15,
        electricalType: 'power_pos',
        pinNumber: '2',
      },
      {
        id: 'S',
        label: 'S',
        side: 'bottom',
        offset: 0.65,
        electricalType: 'power_neg',
        pinNumber: '3',
      },
    ],
  },
  {
    id: 'opamp',
    name: '运算放大器 (U)',
    nameEn: 'Operational Amplifier',
    defaultTagPrefix: 'U',
    category: '电子元件',
    domain: 'robotics-harness',
    standard: 'IEC 60617',
    width: 110,
    height: 100,
    accent: '#0284c7',
    defaultSpec: 'LM358',
    standardReference: 'IEC 60617 运算放大器图形符号',
    usage: '用于信号放大、滤波、比较或电压跟随，同相与反相端控制输出。',
    keywords: ['运放', '运算放大器', 'LM358', 'opamp'],
    svgBody: `
      <rect x="3.5" y="3.5" width="103" height="93" rx="5" fill="#f0f9ff" stroke="#e0f2fe" stroke-width="1.25"/>
      <path d="M34 26l42 24-42 24z" fill="#fff" stroke="#0284c7" stroke-width="2"/>
      <line x1="3.5" y1="40" x2="34" y2="40" stroke="#0f172a" stroke-width="2"/>
      <line x1="3.5" y1="60" x2="34" y2="60" stroke="#0f172a" stroke-width="2"/>
      <line x1="76" y1="50" x2="106.5" y2="50" stroke="#0f172a" stroke-width="2"/>
      <line x1="55" y1="3.5" x2="55" y2="26" stroke="#0f172a" stroke-width="2"/>
      <line x1="55" y1="74" x2="55" y2="96.5" stroke="#0f172a" stroke-width="2"/>
      <text x="24" y="34" text-anchor="middle" font-size="11" font-weight="700" fill="#0369a1">+</text>
      <text x="24" y="72" text-anchor="middle" font-size="11" font-weight="700" fill="#0369a1">−</text>
      <text x="55" y="18" text-anchor="middle" font-size="8" fill="#475569">V+</text>
      <text x="55" y="89" text-anchor="middle" font-size="8" fill="#475569">V−</text>
    `,
    ports: [
      {
        id: 'IN_POS',
        label: '+',
        side: 'left',
        offset: 0.4,
        electricalType: 'signal_io',
        pinNumber: '3',
      },
      {
        id: 'IN_NEG',
        label: '−',
        side: 'left',
        offset: 0.6,
        electricalType: 'signal_io',
        pinNumber: '2',
      },
      {
        id: 'OUT',
        label: 'OUT',
        side: 'right',
        offset: 0.5,
        electricalType: 'signal_io',
        pinNumber: '1',
      },
      {
        id: 'V_POS',
        label: 'V+',
        side: 'top',
        offset: 0.5,
        electricalType: 'power_pos',
        voltage: 'DC5V',
        pinNumber: '8',
      },
      {
        id: 'V_NEG',
        label: 'V−',
        side: 'bottom',
        offset: 0.5,
        electricalType: 'power_neg',
        pinNumber: '4',
      },
    ],
  },
  {
    id: 'ldo_regulator',
    name: '线性稳压器 (VR)',
    nameEn: 'LDO Voltage Regulator',
    defaultTagPrefix: 'VR',
    category: '电子元件',
    domain: 'robotics-harness',
    standard: 'IEC 60617',
    width: 100,
    height: 90,
    accent: '#16a34a',
    defaultSpec: 'AMS1117-3.3',
    standardReference: 'IEC 60617 稳压电源与电压调节单元图形符号',
    usage: '将较高直流电压降为稳定低压输出，适合为传感器和控制器供电。',
    keywords: ['稳压器', 'LDO', 'AMS1117', 'regulator'],
    svgBody: `
      <rect x="3.5" y="3.5" width="93" height="83" rx="5" fill="#f0fdf4" stroke="#dcfce7" stroke-width="1.25"/>
      <rect x="30" y="23" width="40" height="44" rx="3" fill="#fff" stroke="#16a34a" stroke-width="1.8"/>
      <line x1="3.5" y1="45" x2="30" y2="45" stroke="#0f172a" stroke-width="2"/>
      <line x1="70" y1="45" x2="96.5" y2="45" stroke="#0f172a" stroke-width="2"/>
      <line x1="50" y1="67" x2="50" y2="86.5" stroke="#0f172a" stroke-width="2"/>
      <line x1="50" y1="3.5" x2="50" y2="23" stroke="#0f172a" stroke-width="1.8"/>
      <path d="M42 53h16M50 43v18" stroke="#15803d" stroke-width="1.5"/>
      <text x="20" y="38" text-anchor="middle" font-size="8" fill="#475569">VIN</text>
      <text x="83" y="38" text-anchor="middle" font-size="8" fill="#475569">VOUT</text>
      <text x="50" y="80" text-anchor="middle" font-size="8" fill="#475569">GND</text>
      <text x="50" y="17" text-anchor="middle" font-size="8" fill="#475569">EN</text>
    `,
    ports: [
      {
        id: 'VIN',
        label: 'VIN',
        side: 'left',
        offset: 0.5,
        electricalType: 'power_pos',
        voltage: 'DC5V',
        pinNumber: '3',
      },
      {
        id: 'VOUT',
        label: 'VOUT',
        side: 'right',
        offset: 0.5,
        electricalType: 'power_pos',
        voltage: 'DC3.3V',
        pinNumber: '2',
      },
      {
        id: 'GND',
        label: 'GND',
        side: 'bottom',
        offset: 0.5,
        electricalType: 'ground',
        pinNumber: '1',
      },
      {
        id: 'EN',
        label: 'EN',
        side: 'top',
        offset: 0.5,
        electricalType: 'signal_io',
        voltage: 'DC3.3V',
        pinNumber: '4',
        optional: true,
      },
    ],
  },
  {
    id: 'crystal',
    name: '石英晶振 (Y)',
    nameEn: 'Quartz Crystal',
    defaultTagPrefix: 'Y',
    category: '电子元件',
    domain: 'robotics-harness',
    standard: 'IEC 60617',
    width: 90,
    height: 60,
    accent: '#64748b',
    defaultSpec: '16MHz HC-49S',
    standardReference: 'IEC 60617 压电晶体图形符号',
    usage: '为微控制器、通讯芯片或时钟电路提供稳定的基准频率。',
    keywords: ['晶振', '石英晶体', '16MHz', 'crystal'],
    svgBody: `
      <rect x="3.5" y="3.5" width="83" height="53" rx="5" fill="#f8fafc" stroke="#e2e8f0" stroke-width="1.25"/>
      <line x1="3.5" y1="30" x2="26" y2="30" stroke="#0f172a" stroke-width="2"/>
      <rect x="26" y="17" width="38" height="26" rx="3" fill="#fff" stroke="#475569" stroke-width="1.8"/>
      <line x1="33" y1="19" x2="33" y2="41" stroke="#94a3b8" stroke-width="1.2"/>
      <line x1="57" y1="19" x2="57" y2="41" stroke="#94a3b8" stroke-width="1.2"/>
      <line x1="64" y1="30" x2="86.5" y2="30" stroke="#0f172a" stroke-width="2"/>
      <text x="45" y="51" text-anchor="middle" font-size="8" fill="#475569">16 MHz</text>
    `,
    ports: [
      { id: '1', label: '1', side: 'left', offset: 0.5, electricalType: 'generic', pinNumber: '1' },
      {
        id: '2',
        label: '2',
        side: 'right',
        offset: 0.5,
        electricalType: 'generic',
        pinNumber: '2',
      },
    ],
  },
  {
    id: 'can_transceiver',
    name: 'CAN 收发器 (U)',
    nameEn: 'CAN Transceiver',
    defaultTagPrefix: 'U',
    category: '电子元件',
    domain: 'robotics-harness',
    standard: 'IEC 60617',
    width: 120,
    height: 120,
    accent: '#0284c7',
    defaultSpec: 'MCP2551',
    standardReference: 'IEC 60617 数据通讯收发单元图形符号',
    usage: '在控制器逻辑 TXD/RXD 与 CAN_H/CAN_L 差分总线之间进行电平转换。',
    keywords: ['CAN', '收发器', 'MCP2551', 'CAN transceiver'],
    svgBody: `
      <rect x="3.5" y="3.5" width="113" height="113" rx="6" fill="#f0f9ff" stroke="#bae6fd" stroke-width="1.25"/>
      <text x="60" y="22" text-anchor="middle" font-size="10" font-weight="600" fill="#075985">CAN TRX</text>
      <rect x="37" y="34" width="46" height="52" rx="3" fill="#fff" stroke="#0284c7" stroke-width="1.8"/>
      <text x="60" y="55" text-anchor="middle" font-size="10" font-weight="700" fill="#0369a1">TX</text>
      <text x="60" y="70" text-anchor="middle" font-size="10" font-weight="700" fill="#0369a1">RX</text>
      <g stroke="#0f172a" stroke-width="1.8" fill="none">
        <line x1="3.5" y1="42" x2="37" y2="42"/><line x1="3.5" y1="76" x2="37" y2="76"/>
        <line x1="33" y1="3.5" x2="33" y2="34"/><line x1="87" y1="3.5" x2="87" y2="34"/>
        <line x1="83" y1="46" x2="116.5" y2="46"/><line x1="83" y1="76" x2="116.5" y2="76"/>
      </g>
      <text x="18" y="35" text-anchor="middle" font-size="8" fill="#475569">TXD</text>
      <text x="18" y="91" text-anchor="middle" font-size="8" fill="#475569">RXD</text>
      <text x="33" y="30" text-anchor="middle" font-size="8" fill="#475569">VCC</text>
      <text x="87" y="30" text-anchor="middle" font-size="8" fill="#475569">GND</text>
      <text x="102" y="38" text-anchor="middle" font-size="8" fill="#475569">H</text>
      <text x="102" y="91" text-anchor="middle" font-size="8" fill="#475569">L</text>
    `,
    ports: [
      {
        id: 'TXD',
        label: 'TXD',
        side: 'left',
        offset: 0.35,
        electricalType: 'signal_io',
        voltage: 'DC3.3V',
        pinNumber: '1',
      },
      {
        id: 'RXD',
        label: 'RXD',
        side: 'left',
        offset: 0.65,
        electricalType: 'signal_io',
        voltage: 'DC3.3V',
        pinNumber: '4',
      },
      {
        id: 'VCC',
        label: 'VCC',
        side: 'top',
        offset: 0.275,
        electricalType: 'power_pos',
        voltage: 'DC5V',
        pinNumber: '3',
      },
      {
        id: 'GND',
        label: 'GND',
        side: 'top',
        offset: 0.725,
        electricalType: 'ground',
        pinNumber: '2',
      },
      {
        id: 'CANH',
        label: 'CANH',
        side: 'right',
        offset: 0.35,
        electricalType: 'can_h',
        pinNumber: '7',
      },
      {
        id: 'CANL',
        label: 'CANL',
        side: 'right',
        offset: 0.65,
        electricalType: 'can_l',
        pinNumber: '6',
      },
    ],
  },
  {
    id: 'rs485_transceiver',
    name: 'RS-485 收发器 (U)',
    nameEn: 'RS-485 Transceiver',
    defaultTagPrefix: 'U',
    category: '电子元件',
    domain: 'robotics-harness',
    standard: 'IEC 60617',
    width: 120,
    height: 120,
    accent: '#7c3aed',
    defaultSpec: 'MAX485',
    standardReference: 'IEC 60617 数据通讯收发单元图形符号',
    usage: '实现 UART 与 RS-485 差分总线之间的收发转换，支持半双工通讯。',
    keywords: ['RS485', 'MAX485', '收发器', 'RS-485 transceiver'],
    svgBody: `
      <rect x="3.5" y="3.5" width="113" height="113" rx="6" fill="#f5f3ff" stroke="#ddd6fe" stroke-width="1.25"/>
      <text x="60" y="22" text-anchor="middle" font-size="10" font-weight="600" fill="#6d28d9">RS-485 TRX</text>
      <rect x="37" y="34" width="46" height="52" rx="3" fill="#fff" stroke="#7c3aed" stroke-width="1.8"/>
      <text x="60" y="55" text-anchor="middle" font-size="10" font-weight="700" fill="#6d28d9">DI</text>
      <text x="60" y="70" text-anchor="middle" font-size="10" font-weight="700" fill="#6d28d9">RO</text>
      <g stroke="#0f172a" stroke-width="1.8" fill="none">
        <line x1="3.5" y1="35" x2="37" y2="35"/><line x1="3.5" y1="62" x2="37" y2="62"/>
        <line x1="3.5" y1="89" x2="37" y2="89"/>
        <line x1="40" y1="3.5" x2="40" y2="34"/><line x1="80" y1="3.5" x2="80" y2="34"/>
        <line x1="83" y1="46" x2="116.5" y2="46"/><line x1="83" y1="76" x2="116.5" y2="76"/>
        <line x1="60" y1="86" x2="60" y2="116.5"/>
      </g>
      <text x="19" y="28" text-anchor="middle" font-size="8" fill="#475569">RO</text>
      <text x="19" y="55" text-anchor="middle" font-size="8" fill="#475569">DI</text>
      <text x="19" y="99" text-anchor="middle" font-size="8" fill="#475569">VCC</text>
      <text x="40" y="29" text-anchor="middle" font-size="8" fill="#475569">RE</text>
      <text x="80" y="29" text-anchor="middle" font-size="8" fill="#475569">DE</text>
      <text x="103" y="38" text-anchor="middle" font-size="8" fill="#475569">A</text>
      <text x="103" y="91" text-anchor="middle" font-size="8" fill="#475569">B</text>
    `,
    ports: [
      {
        id: 'RO',
        label: 'RO',
        side: 'left',
        offset: 0.25,
        electricalType: 'signal_io',
        voltage: 'DC5V',
        pinNumber: '1',
      },
      {
        id: 'DI',
        label: 'DI',
        side: 'left',
        offset: 0.5,
        electricalType: 'signal_io',
        voltage: 'DC3.3V',
        pinNumber: '4',
      },
      {
        id: 'VCC',
        label: 'VCC',
        side: 'left',
        offset: 0.75,
        electricalType: 'power_pos',
        voltage: 'DC5V',
        pinNumber: '8',
      },
      {
        id: 'RE',
        label: 'RE',
        side: 'top',
        offset: 0.33,
        electricalType: 'signal_io',
        pinNumber: '2',
      },
      {
        id: 'DE',
        label: 'DE',
        side: 'top',
        offset: 0.67,
        electricalType: 'signal_io',
        pinNumber: '3',
      },
      { id: 'A', label: 'A', side: 'right', offset: 0.35, electricalType: 'rs485', pinNumber: '6' },
      { id: 'B', label: 'B', side: 'right', offset: 0.65, electricalType: 'rs485', pinNumber: '7' },
      {
        id: 'GND',
        label: 'GND',
        side: 'bottom',
        offset: 0.5,
        electricalType: 'ground',
        pinNumber: '5',
      },
    ],
  },
  {
    id: 'mcu_module',
    name: '微控制器核心板 (MCU)',
    nameEn: 'Microcontroller Module',
    defaultTagPrefix: 'MCU',
    category: '电子元件',
    domain: 'robotics-harness',
    standard: 'IEC 60617',
    width: 140,
    height: 120,
    accent: '#0891b2',
    defaultSpec: 'STM32 32-bit MCU',
    standardReference: 'IEC 60617 微处理器与控制器单元图形符号',
    usage: '作为控制核心采集传感器信号、输出 PWM/IO 并执行通讯与逻辑控制。',
    keywords: ['单片机', '微控制器', 'STM32', 'MCU', 'microcontroller'],
    svgBody: `
      <rect x="3.5" y="3.5" width="133" height="113" rx="6" fill="#ecfeff" stroke="#a5f3fc" stroke-width="1.25"/>
      <rect x="42" y="29" width="56" height="62" rx="4" fill="#fff" stroke="#0891b2" stroke-width="1.8"/>
      <text x="70" y="52" text-anchor="middle" font-size="12" font-weight="700" fill="#0e7490">MCU</text>
      <text x="70" y="69" text-anchor="middle" font-size="8" fill="#155e75">32-bit</text>
      <g stroke="#0f172a" stroke-width="1.8" fill="none">
        <line x1="3.5" y1="38" x2="42" y2="38"/><line x1="3.5" y1="82" x2="42" y2="82"/>
        <line x1="98" y1="44" x2="136.5" y2="44"/><line x1="98" y1="76" x2="136.5" y2="76"/>
        <line x1="54" y1="3.5" x2="54" y2="29"/><line x1="86" y1="3.5" x2="86" y2="29"/>
        <line x1="54" y1="91" x2="54" y2="116.5"/><line x1="86" y1="91" x2="86" y2="116.5"/>
      </g>
      <text x="22" y="30" text-anchor="middle" font-size="8" fill="#475569">VCC</text>
      <text x="22" y="97" text-anchor="middle" font-size="8" fill="#475569">GND</text>
      <text x="117" y="36" text-anchor="middle" font-size="8" fill="#475569">IO1</text>
      <text x="117" y="90" text-anchor="middle" font-size="8" fill="#475569">IO2</text>
      <text x="54" y="22" text-anchor="middle" font-size="8" fill="#475569">RX</text>
      <text x="86" y="22" text-anchor="middle" font-size="8" fill="#475569">TX</text>
      <text x="54" y="105" text-anchor="middle" font-size="8" fill="#475569">PWM</text>
      <text x="86" y="105" text-anchor="middle" font-size="8" fill="#475569">GND</text>
    `,
    ports: [
      {
        id: 'VCC',
        label: 'VCC',
        side: 'left',
        offset: 0.3,
        electricalType: 'power_pos',
        voltage: 'DC3.3V',
        pinNumber: '1',
      },
      {
        id: 'GND_L',
        label: 'GND',
        side: 'left',
        offset: 0.7,
        electricalType: 'ground',
        pinNumber: '2',
      },
      {
        id: 'IO1',
        label: 'IO1',
        side: 'right',
        offset: 0.35,
        electricalType: 'signal_io',
        voltage: 'DC3.3V',
        pinNumber: '3',
      },
      {
        id: 'IO2',
        label: 'IO2',
        side: 'right',
        offset: 0.65,
        electricalType: 'signal_io',
        voltage: 'DC3.3V',
        pinNumber: '4',
      },
      {
        id: 'RX',
        label: 'RX',
        side: 'top',
        offset: 0.38,
        electricalType: 'signal_io',
        voltage: 'DC3.3V',
        pinNumber: '5',
      },
      {
        id: 'TX',
        label: 'TX',
        side: 'top',
        offset: 0.62,
        electricalType: 'signal_io',
        voltage: 'DC3.3V',
        pinNumber: '6',
      },
      {
        id: 'PWM',
        label: 'PWM',
        side: 'bottom',
        offset: 0.38,
        electricalType: 'signal_io',
        voltage: 'DC3.3V',
        pinNumber: '7',
      },
      {
        id: 'GND_R',
        label: 'GND',
        side: 'bottom',
        offset: 0.62,
        electricalType: 'ground',
        pinNumber: '8',
      },
    ],
  },
  {
    id: 'teach_pendant',
    name: '机器人示教器 (TP)',
    nameEn: 'Robot Teach Pendant',
    defaultTagPrefix: 'TP',
    category: '机器人安全与人机',
    domain: 'robotics-harness',
    standard: 'IEC 60617',
    width: 140,
    height: 120,
    accent: '#dc2626',
    defaultSpec: '使能器 + 急停',
    standardReference: 'IEC 60617 手持操作与安全控制装置图形符号',
    usage: '用于机器人手动示教和点动，集成使能开关、急停及控制通讯。',
    keywords: ['示教器', '手持盒', '急停', 'teach pendant'],
    svgBody: `
      <rect x="3.5" y="3.5" width="133" height="113" rx="9" fill="#fff7ed" stroke="#fed7aa" stroke-width="1.25"/>
      <rect x="26" y="31" width="88" height="55" rx="5" fill="#fff" stroke="#ea580c" stroke-width="1.8"/>
      <rect x="36" y="41" width="50" height="24" rx="2" fill="#ffedd5" stroke="#fb923c" stroke-width="1.2"/>
      <text x="61" y="57" text-anchor="middle" font-size="8" fill="#9a3412">JOG / PROGRAM</text>
      <circle cx="98" cy="53" r="7" fill="#fee2e2" stroke="#dc2626" stroke-width="1.8"/>
      <circle cx="38" cy="74" r="3" fill="#16a34a"/>
      <circle cx="48" cy="74" r="3" fill="#94a3b8"/>
      <line x1="35" y1="3.5" x2="35" y2="31" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="70" y1="3.5" x2="70" y2="31" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="105" y1="3.5" x2="105" y2="31" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="114" y1="45" x2="136.5" y2="45" stroke="#dc2626" stroke-width="1.8"/>
      <line x1="114" y1="73" x2="136.5" y2="73" stroke="#1d4ed8" stroke-width="1.8"/>
      <line x1="44" y1="86" x2="44" y2="116.5" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="96" y1="86" x2="96" y2="116.5" stroke="#0f172a" stroke-width="1.8"/>
      <text x="35" y="24" text-anchor="middle" font-size="7" fill="#9a3412">E-STOP</text>
      <text x="70" y="24" text-anchor="middle" font-size="7" fill="#9a3412">ENABLE</text>
      <text x="105" y="24" text-anchor="middle" font-size="7" fill="#9a3412">COMM</text>
    `,
    ports: [
      {
        id: 'ESTOP',
        label: 'E-STOP',
        side: 'top',
        offset: 0.25,
        electricalType: 'signal_io',
        pinNumber: '1',
      },
      {
        id: 'ENABLE',
        label: 'ENABLE',
        side: 'top',
        offset: 0.5,
        electricalType: 'signal_io',
        pinNumber: '2',
      },
      {
        id: 'COMM',
        label: 'COMM',
        side: 'top',
        offset: 0.75,
        electricalType: 'ethercat',
        pinNumber: '3',
      },
      {
        id: 'P24',
        label: '+24V',
        side: 'right',
        offset: 0.35,
        electricalType: 'power_pos',
        voltage: 'DC24V',
        pinNumber: '4',
      },
      {
        id: 'M24',
        label: '0V',
        side: 'right',
        offset: 0.65,
        electricalType: 'power_neg',
        pinNumber: '5',
      },
      {
        id: 'ESTOP_A',
        label: 'ES-A',
        side: 'bottom',
        offset: 0.3,
        electricalType: 'signal_io',
        pinNumber: '6',
      },
      {
        id: 'ESTOP_B',
        label: 'ES-B',
        side: 'bottom',
        offset: 0.7,
        electricalType: 'signal_io',
        pinNumber: '7',
      },
    ],
  },
  {
    id: 'safety_scanner',
    name: '安全激光扫描仪 (SS)',
    nameEn: 'Safety Laser Scanner',
    defaultTagPrefix: 'SS',
    category: '机器人安全与人机',
    domain: 'robotics-harness',
    standard: 'IEC 60617',
    width: 130,
    height: 130,
    accent: '#dc2626',
    defaultSpec: 'OSSD 双通道',
    standardReference: 'IEC 60617 安全光电保护与扫描装置图形符号',
    usage: '扫描机器人工作区域，检测人员或障碍物并输出双通道安全停机信号。',
    keywords: ['安全扫描仪', '激光扫描', 'OSSD', 'safety scanner'],
    svgBody: `
      <rect x="3.5" y="3.5" width="123" height="123" rx="8" fill="#fef2f2" stroke="#fecaca" stroke-width="1.25"/>
      <circle cx="65" cy="61" r="27" fill="#fff" stroke="#dc2626" stroke-width="2"/>
      <circle cx="65" cy="61" r="16" fill="#fee2e2" stroke="#ef4444" stroke-width="1.5"/>
      <circle cx="65" cy="61" r="5" fill="#dc2626"/>
      <path d="M65 34V24M65 98v-10M38 61H28M102 61H92" stroke="#b91c1c" stroke-width="1.8"/>
      <path d="M43 39l-7-7M87 39l7-7M43 83l-7 7M87 83l7 7" stroke="#f87171" stroke-width="1.8"/>
      <line x1="3.5" y1="39" x2="38" y2="39" stroke="#854d0e" stroke-width="1.8"/>
      <line x1="3.5" y1="65" x2="38" y2="65" stroke="#1d4ed8" stroke-width="1.8"/>
      <line x1="3.5" y1="91" x2="41" y2="91" stroke="#16a34a" stroke-width="1.8"/>
      <line x1="92" y1="45.5" x2="126.5" y2="45.5" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="92" y1="84.5" x2="126.5" y2="84.5" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="65" y1="3.5" x2="65" y2="24" stroke="#0f172a" stroke-width="1.8"/>
      <line x1="65" y1="98" x2="65" y2="126.5" stroke="#0f172a" stroke-width="1.8"/>
      <text x="20" y="32" text-anchor="middle" font-size="7" fill="#854d0e">+24V</text>
      <text x="20" y="58" text-anchor="middle" font-size="7" fill="#1d4ed8">0V</text>
      <text x="22" y="103" text-anchor="middle" font-size="7" fill="#15803d">PE</text>
      <text x="112" y="38" text-anchor="middle" font-size="7" fill="#991b1b">OSSD1</text>
      <text x="112" y="97" text-anchor="middle" font-size="7" fill="#991b1b">OSSD2</text>
    `,
    ports: [
      {
        id: 'P24',
        label: '+24V',
        side: 'left',
        offset: 0.3,
        electricalType: 'power_pos',
        voltage: 'DC24V',
        pinNumber: '1',
      },
      {
        id: 'M24',
        label: '0V',
        side: 'left',
        offset: 0.5,
        electricalType: 'power_neg',
        pinNumber: '2',
      },
      {
        id: 'PE',
        label: 'PE',
        side: 'left',
        offset: 0.7,
        electricalType: 'ground',
        pinNumber: '3',
      },
      {
        id: 'OSSD1',
        label: 'OSSD1',
        side: 'right',
        offset: 0.35,
        electricalType: 'signal_io',
        voltage: 'DC24V',
        pinNumber: '4',
      },
      {
        id: 'OSSD2',
        label: 'OSSD2',
        side: 'right',
        offset: 0.65,
        electricalType: 'signal_io',
        voltage: 'DC24V',
        pinNumber: '5',
      },
      {
        id: 'LAN',
        label: 'LAN',
        side: 'top',
        offset: 0.5,
        electricalType: 'ethercat',
        pinNumber: '6',
        optional: true,
      },
      {
        id: 'WARN',
        label: 'WARN',
        side: 'bottom',
        offset: 0.5,
        electricalType: 'signal_io',
        voltage: 'DC24V',
        pinNumber: '7',
        optional: true,
      },
    ],
  },
]
