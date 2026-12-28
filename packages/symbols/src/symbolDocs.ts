/**
 * Bilingual symbol documentation.
 *
 * Kept separate from the drawing geometry in `index.ts` so that the catalogue
 * stays readable: every symbol in SYMBOL_LIBRARY has one entry here with an
 * English name, a short functional description in Chinese and English, and
 * extra search aliases (English abbreviations, common Chinese synonyms and
 * pinyin). `SYMBOL_CATEGORY_LABELS` translates the Chinese category names.
 */
import {
  CUSTOM_SYMBOL_CATEGORY,
  LEGACY_CATEGORY_ALIASES,
  SYMBOL_CATEGORY_DEFINITIONS,
  getTaxonomyCategoryLabel,
} from './taxonomy.js'
import { POWER_FLAG_DOCS } from './powerFlags.js'

export interface SymbolDoc {
  /** English display name. */
  nameEn: string
  /** One or two sentences describing function and typical use (Simplified Chinese). */
  descriptionZh: string
  /** English counterpart of descriptionZh. */
  descriptionEn: string
  /** Additional search aliases (abbreviations, synonyms, pinyin). */
  aliases: string[]
}

/**
 * Category translations. Built from the taxonomy (single source of truth) and
 * kept as a record for backward compatibility; legacy category names resolve
 * through the alias map so old saved symbols still get a bilingual label.
 */
export const SYMBOL_CATEGORY_LABELS: Record<string, { zh: string; en: string }> = (() => {
  const labels: Record<string, { zh: string; en: string }> = {}
  for (const def of SYMBOL_CATEGORY_DEFINITIONS) {
    labels[def.id] = { zh: def.labelZh, en: def.labelEn }
  }
  for (const [legacy, canonical] of Object.entries(LEGACY_CATEGORY_ALIASES)) {
    labels[legacy] = labels[canonical]!
  }
  labels[CUSTOM_SYMBOL_CATEGORY] = { zh: '自定义符号', en: 'Custom Symbols' }
  return labels
})()

export const SYMBOL_DOCS: Record<string, SymbolDoc> = {
  // ---- 10 kV secondary ----
  dc_bus_pos: {
    nameEn: 'DC Positive Busbar',
    descriptionZh:
      '直流控制电源正极母线（+KM），为保护装置、指示灯和分合闸线圈提供 DC 220V 正电源。',
    descriptionEn:
      'Positive DC control supply busbar (+KM) that distributes DC 220 V to protection relays, lamps and trip/close coils.',
    aliases: ['+KM', '正电源', '直流母线', 'DC bus', 'positive bus', 'zhiliu zheng muxian'],
  },
  dc_bus_neg: {
    nameEn: 'DC Negative Busbar',
    descriptionZh:
      '直流控制电源负极母线（-KM），与正母线成对使用，构成 DC 220V 控制回路的返回路径。',
    descriptionEn:
      'Negative DC control supply busbar (-KM), paired with the positive busbar as the return path of DC 220 V control circuits.',
    aliases: ['-KM', '负电源', '直流母线', 'DC bus', 'negative bus', 'zhiliu fu muxian'],
  },
  coil: {
    nameEn: 'Relay / Trip-Close Coil',
    descriptionZh:
      '断路器分闸或合闸线圈的通用图形，得电后驱动操动机构完成分合闸，常用于 10kV 保护跳闸出口。',
    descriptionEn:
      'Generic trip or close coil of a circuit breaker; when energised it actuates the operating mechanism. Typically driven by the 10 kV protection trip output.',
    aliases: [
      'TQ',
      'HQ',
      '分闸线圈',
      '合闸线圈',
      '跳闸线圈',
      'trip coil',
      'close coil',
      'xianquan',
    ],
  },
  contact_no: {
    nameEn: 'Normally-Open Contact (NO)',
    descriptionZh: '常开（动合）辅助触点，线圈得电或机构动作后闭合，用于自保持、信号上传和联锁。',
    descriptionEn:
      'Normally-open (make) auxiliary contact; it closes when its operating coil is energised or the mechanism operates, used for sealing-in, signalling and interlocking.',
    aliases: [
      'NO',
      '常开',
      '动合触点',
      '辅助触点',
      'normally open',
      'make contact',
      'chang kai chudian',
    ],
  },
  contact_nc: {
    nameEn: 'Normally-Closed Contact (NC)',
    descriptionZh:
      '常闭（动断）辅助触点，线圈得电或机构动作后断开，用于跳闸回路监视、互锁与故障告警。',
    descriptionEn:
      'Normally-closed (break) auxiliary contact; it opens when its operating coil is energised or the mechanism operates, used for trip-circuit supervision, interlocking and alarms.',
    aliases: [
      'NC',
      '常闭',
      '动断触点',
      '辅助触点',
      'normally closed',
      'break contact',
      'chang bi chudian',
    ],
  },
  link_plate: {
    nameEn: 'Protection Link Plate (LP)',
    descriptionZh:
      '保护压板（连接片），人工投退保护出口或试验回路，是二次回路中可操作的明显断开点。',
    descriptionEn:
      'Protection link (strapping plate) used to enable or isolate a protection trip output or test circuit; provides a visible, manually operated break in secondary wiring.',
    aliases: ['LP', '压板', '连接片', '投退', 'strap', 'test link', 'yaban'],
  },
  indicator_lamp: {
    nameEn: 'Signal Indicator Lamp',
    descriptionZh: '二次回路信号指示灯，用于分合闸位置、电源监视或异常告警指示。',
    descriptionEn:
      'Signal lamp in secondary circuits for breaker position, supply supervision or alarm indication.',
    aliases: ['HL', '指示灯', '信号灯', 'lamp', 'signal light', 'zhishideng'],
  },
  ct_secondary: {
    nameEn: 'Current Transformer Secondary (CT)',
    descriptionZh:
      '电流互感器二次绕组，把一次电流变换为 5A 或 1A 信号供测量、计量与保护使用；二次严禁开路。',
    descriptionEn:
      'Secondary winding of a current transformer that converts primary current into a 5 A or 1 A signal for measurement, metering and protection. The secondary must never be left open-circuit.',
    aliases: ['CT', 'TA', '电流互感器', 'CT二次', 'current transformer', 'dianliu huganqi'],
  },
  ammeter: {
    nameEn: 'Ammeter (PA)',
    descriptionZh: '电流表，串接于电流互感器二次回路中测量回路电流。',
    descriptionEn:
      'Ammeter connected in series with a CT secondary circuit to display the line current.',
    aliases: ['PA', '电流表', '安培表', 'ammeter', 'current meter', 'dianliubiao'],
  },
  terminal_block: {
    nameEn: 'Terminal Block (X/1D)',
    descriptionZh:
      '普通接线端子，用于柜内导线与柜外电缆的过渡连接；多个端子可组成端子排（如 1D）。',
    descriptionEn:
      'Plain terminal block that joins internal cabinet wiring to external cables; several blocks form a terminal strip such as 1D.',
    aliases: ['X', '端子排', '接线端子', 'terminal', 'terminal strip', 'duanzi'],
  },
  ground_symbol: {
    nameEn: 'Protective Earth (PE)',
    descriptionZh: '保护接地符号，将设备外壳、屏蔽层或 CT 二次回路的一点可靠接地。',
    descriptionEn:
      'Protective earth symbol; bonds equipment enclosures, cable shields or a single point of a CT secondary circuit to earth.',
    aliases: ['PE', '接地', '保护接地', 'earth', 'ground', 'GND', 'jiedi'],
  },
  breaker_qf: {
    nameEn: 'Circuit Breaker (QF)',
    descriptionZh:
      '断路器，可带负荷接通与分断电路并在短路时自动跳闸；用于 10kV 进线、馈线或低压主回路。',
    descriptionEn:
      'Circuit breaker that makes and breaks load current and trips automatically on short circuit; used on 10 kV incoming/feeder or LV main circuits.',
    aliases: ['QF', '断路器', '开关', '空气开关', 'circuit breaker', 'breaker', 'duanluqi'],
  },
  disconnector_qs: {
    nameEn: 'Disconnector (QS)',
    descriptionZh: '隔离开关，用于检修时形成明显断开点，不能带负荷操作。',
    descriptionEn:
      'Disconnector (isolator) that provides a visible isolation point for maintenance; it must not be operated under load.',
    aliases: ['QS', '隔离开关', '刀闸', 'isolator', 'disconnect switch', 'geli kaiguan'],
  },
  vt_secondary: {
    nameEn: 'Voltage Transformer Secondary (VT)',
    descriptionZh: '电压互感器二次绕组，把一次高电压变换为 100V 标准电压供测量、保护与同期使用。',
    descriptionEn:
      'Secondary winding of a voltage transformer that steps primary voltage down to a standard 100 V for measurement, protection and synchronising.',
    aliases: [
      'VT',
      'PT',
      'TV',
      '电压互感器',
      'voltage transformer',
      'potential transformer',
      'dianya huganqi',
    ],
  },
  protection_relay: {
    nameEn: 'Numerical Protection Relay',
    descriptionZh:
      '微机保护测控装置，采集 CT/VT 与开关量，实现过流、速断、零序等保护逻辑并输出跳合闸命令。',
    descriptionEn:
      'Microprocessor-based protection relay that samples CT/VT and digital inputs, runs overcurrent, instantaneous, earth-fault and similar protection logic, and issues trip/close commands.',
    aliases: [
      '微机保护',
      '保护装置',
      'IED',
      '保护测控',
      'relay',
      'protection relay',
      'weiji baohu',
    ],
  },
  fuse_fu: {
    nameEn: 'Fuse (FU)',
    descriptionZh: '熔断器，通过熔体在过载或短路时熔断来保护控制回路与二次设备。',
    descriptionEn:
      'Fuse whose element melts under overload or short circuit to protect control circuits and secondary equipment.',
    aliases: ['FU', 'RD', '熔断器', '保险丝', 'fuse', 'rongduanqi'],
  },
  selector_switch: {
    nameEn: 'Selector Switch (SA)',
    descriptionZh:
      '万能转换开关，多档位手动切换控制方式（就地/远方、手动/自动）或电压/电流测量回路。',
    descriptionEn:
      'Multi-position selector switch for choosing control modes (local/remote, manual/auto) or voltage/current measuring circuits.',
    aliases: [
      'SA',
      '转换开关',
      '万能转换开关',
      '控制开关',
      'selector',
      'changeover switch',
      'zhuanhuan kaiguan',
    ],
  },

  // ---- Robotics harness ----
  battery_bms: {
    nameEn: 'Li-ion Battery Pack + BMS',
    descriptionZh:
      '锂电池组及其电池管理系统（BMS），提供机器人主电源并负责过充、过放、过流与温度保护。',
    descriptionEn:
      'Lithium-ion battery pack with its battery management system (BMS); supplies robot power and protects against overcharge, over-discharge, overcurrent and over-temperature.',
    aliases: ['BMS', '电池', '锂电池', '蓄电池', 'battery', 'battery pack', 'dianchi'],
  },
  estop_button: {
    nameEn: 'Emergency Stop Button (E-Stop)',
    descriptionZh: '急停按钮，常闭触点串联在安全回路中，按下后立即切断驱动使能或主电源。',
    descriptionEn:
      'Emergency stop pushbutton whose normally-closed contacts are wired in series in the safety circuit; pressing it immediately removes drive enable or main power.',
    aliases: ['急停', 'E-Stop', 'Emergency Stop', '蘑菇头', '安全回路', 'jiting'],
  },
  dcdc_converter: {
    nameEn: 'DC-DC Converter Module',
    descriptionZh:
      'DC-DC 降压/升压电源模块，把电池高压（如 48V）转换为控制与传感器所需的 24V/12V/5V。',
    descriptionEn:
      'DC-DC buck/boost converter module that steps the battery voltage (e.g. 48 V) down to 24 V, 12 V or 5 V for controllers and sensors.',
    aliases: ['DC-DC', 'DCDC', '降压模块', '电源模块', 'converter', 'buck', 'dianyuan mokuai'],
  },
  controller_ipc: {
    nameEn: 'Main Controller / IPC',
    descriptionZh:
      '主控工控机（IPC），运行运动控制与导航算法，通过 CAN、EtherCAT、RS485 等总线连接驱动器与传感器。',
    descriptionEn:
      'Main industrial PC (IPC) running motion-control and navigation software; connects to drives and sensors over CAN, EtherCAT or RS485.',
    aliases: ['IPC', '工控机', '主控', '控制器', 'controller', 'industrial PC', 'gongkongji'],
  },
  servo_driver: {
    nameEn: 'Servo Drive',
    descriptionZh: '伺服驱动器，接收主控指令对无刷伺服电机进行闭环位置、速度或转矩控制。',
    descriptionEn:
      'Servo drive that receives commands from the controller and performs closed-loop position, speed or torque control of a brushless servo motor.',
    aliases: ['伺服驱动', '驱动器', 'servo drive', 'amplifier', 'sifu qudongqi'],
  },
  bldc_motor: {
    nameEn: 'Brushless Servo Motor',
    descriptionZh:
      '无刷直流/永磁同步伺服电机，用于机器人关节或轮组的精确驱动，绕组由伺服驱动器供电。',
    descriptionEn:
      'Brushless DC / PMSM servo motor for precise actuation of robot joints or wheels; its windings are powered by a servo drive.',
    aliases: [
      'BLDC',
      '无刷电机',
      '伺服电机',
      '关节电机',
      'brushless motor',
      'servo motor',
      'wushua dianji',
    ],
  },
  can_terminator: {
    nameEn: 'CAN 120-Ohm Terminator',
    descriptionZh: 'CAN 总线终端电阻（120Ω），安装在总线两个物理末端以匹配阻抗、抑制信号反射。',
    descriptionEn:
      'CAN bus termination resistor (120 Ω) fitted at both physical ends of the bus to match impedance and suppress reflections.',
    aliases: ['CAN', '终端电阻', '120Ω', 'terminator', 'CAN resistor', 'zhongduan dianzu'],
  },
  connector_6pin: {
    nameEn: '6-Pin Connector',
    descriptionZh: '6 芯圆形航空插头/接插件，用于柜外线束与柜内设备的可插拔连接。',
    descriptionEn:
      '6-pin circular connector for pluggable coupling between external harnesses and cabinet-mounted equipment.',
    aliases: ['航插', '接插件', '连接器', '6Pin', 'connector', 'aviation plug', 'hangcha'],
  },
  encoder_enc: {
    nameEn: 'Optical / Magnetic Encoder',
    descriptionZh: '光电或磁编码器，输出 A/B/Z 相脉冲测量电机转速与位置，反馈给伺服驱动器或主控。',
    descriptionEn:
      'Optical or magnetic encoder that outputs A/B/Z pulses for motor speed and position feedback to the servo drive or controller.',
    aliases: ['ENC', '编码器', 'encoder', 'A/B/Z', 'bianmaqi'],
  },
  lidar_sensor: {
    nameEn: 'LiDAR / Camera',
    descriptionZh: '激光雷达或视觉相机，通过以太网/CAN 向主控提供环境点云或图像数据。',
    descriptionEn:
      'LiDAR or camera that delivers point-cloud or image data to the main controller over Ethernet or CAN.',
    aliases: ['激光雷达', '相机', '视觉', 'LiDAR', 'camera', 'sensor', 'jiguang leida'],
  },
  can_hub: {
    nameEn: 'CAN Hub',
    descriptionZh: 'CAN 总线分线盒/集线器，将主控 CAN 口扩展为多路分支连接各节点，并维持总线拓扑。',
    descriptionEn:
      'CAN hub that expands one controller CAN port into several branches for multiple nodes while preserving bus topology.',
    aliases: ['HUB', 'CAN分线盒', '集线器', 'hub', 'CAN junction', 'fenxianhe'],
  },
  pdu_box: {
    nameEn: 'Power Distribution Unit (PDU)',
    descriptionZh: '电源分配盒，把电池或 DC-DC 输出经熔断器/继电器分配到各负载支路。',
    descriptionEn:
      'Power distribution unit that feeds battery or DC-DC output through fuses and relays to individual load branches.',
    aliases: ['PDU', '配电盒', '电源分配', 'power distribution', 'fuse box', 'peidianhe'],
  },

  // ---- Cabinet general ----
  functional_module: {
    nameEn: 'Generic Functional Module',
    descriptionZh:
      '通用功能模块/测控装置外形，用于表示无专用图形符号的仪表、采集模块或 PLC 扩展模块，端口可增删改。',
    descriptionEn:
      'Generic functional module outline for instruments, acquisition modules or PLC I/O modules without a dedicated symbol; ports can be added, edited or removed.',
    aliases: [
      '功能模块',
      '测控装置',
      'IO模块',
      'PLC',
      'module',
      'functional module',
      'gongneng mokuai',
    ],
  },
  generic_component: {
    nameEn: 'Configurable Custom Component',
    descriptionZh:
      '用户自定义功能单元外形，可设置元件名称、长宽以及上、下、左、右四边端口的数量、名称和位置。',
    descriptionEn:
      'User-defined functional unit with configurable name, width, height, and the count, labels and positions of ports on all four sides.',
    aliases: [
      '通用元件',
      '自定义元件',
      '可配置元件',
      '伺服驱动器',
      'custom component',
      'configurable module',
      'tongyong yuanjian',
    ],
  },
  terminal_strip: {
    nameEn: 'DIN-Rail Terminal Strip',
    descriptionZh:
      'DIN 导轨直通端子排图元，内侧接柜内设备、外侧接柜外电缆，可在属性面板配置孔位与短接片。',
    descriptionEn:
      'DIN-rail feed-through terminal strip: internal side connects to cabinet devices, external side to field cables. Pin count and jumpers are configurable in the properties panel.',
    aliases: ['端子排', 'DIN导轨', '直通端子', 'terminal strip', 'DIN rail', 'X端子', 'duanzipai'],
  },
  group_box: {
    nameEn: 'Functional Group Box',
    descriptionZh:
      '虚线功能分组框，用于给图纸分区标注（如“主控单元”“伺服驱动”），不参与电气连接与 ERC。',
    descriptionEn:
      'Dashed functional grouping box used to label regions of a drawing (e.g. controller unit, servo drives). It carries no electrical connectivity and is ignored by ERC.',
    aliases: ['分组框', '分区', '区域', 'group', 'frame', 'boundary', 'fenzu kuang'],
  },
  cross_sheet_reference: {
    nameEn: 'Cross-Sheet Reference Arrow',
    descriptionZh: '跨图引用箭头，标明信号或电源来自/去往另一页图纸，可与目标页双向跳转。',
    descriptionEn:
      'Cross-sheet reference arrow that marks a signal or supply coming from or going to another sheet; supports navigation to and from the target sheet.',
    aliases: ['跨图引用', '引用', '续页', 'cross reference', 'off-page', 'kuatu yinyong'],
  },
  power_bus: {
    nameEn: 'AC Power Busbar / Trunk',
    descriptionZh: '交流电源母线或干线（L1/L2/L3/N），集中分配三相或单相电源到各支路。',
    descriptionEn:
      'AC power busbar or trunk (L1/L2/L3/N) distributing three-phase or single-phase supply to branch circuits.',
    aliases: ['母线', '干线', 'L1', 'L2', 'L3', 'N', 'AC bus', 'power bus', 'muxian'],
  },
  bus_ln_vertical: {
    nameEn: 'Vertical L/N Busbar',
    descriptionZh:
      '一根到底的 L/N 竖直母线，L1 与 N 两根导体贯通上下并成对抽出支路，上下端可续接下一段母线。',
    descriptionEn:
      'Vertical L/N busbar drawn as one continuous line per conductor (L1 and N), with paired branch taps on the right and feed-through ports at the top and bottom.',
    aliases: [
      '母线',
      '竖直母线',
      '竖母线',
      'L/N',
      'LN 母线',
      'L1',
      'N',
      '配电母线',
      'vertical busbar',
      'LN bus',
      'busbar',
      'muxian',
      'shu muxian',
    ],
  },

  // ---- Cabinet control & protection ----
  contactor_coil: {
    nameEn: 'Contactor Coil (KM)',
    descriptionZh:
      '交流接触器线圈，得电吸合主触点控制电机等大功率负载，常与热继电器配合构成起动回路。',
    descriptionEn:
      'AC contactor coil; when energised it closes the main contacts to switch motors and other heavy loads, usually paired with a thermal relay in a starter circuit.',
    aliases: ['KM', '接触器', '交流接触器', 'contactor', 'contactor coil', 'jiechuqi'],
  },
  thermal_relay: {
    nameEn: 'Thermal Overload Relay (FR)',
    descriptionZh: '热继电器，利用双金属片受热弯曲在电机过载时断开控制回路，实现过载保护。',
    descriptionEn:
      'Thermal overload relay whose bimetal strip bends under sustained overcurrent and opens the control circuit to protect the motor.',
    aliases: ['FR', '热继电器', '过载保护', 'thermal relay', 'overload relay', 'rejidianqi'],
  },
  time_relay: {
    nameEn: 'Time Relay (KT)',
    descriptionZh:
      '时间继电器，线圈得电或失电后按整定延时动作触点，用于顺序起动、星三角切换与延时停机。',
    descriptionEn:
      'Time relay whose contacts operate after a set delay on energisation or de-energisation; used for sequence starting, star-delta changeover and delayed stopping.',
    aliases: ['KT', '时间继电器', '延时', 'timer', 'time delay relay', 'shijian jidianqi'],
  },
  relay_coil: {
    nameEn: 'Intermediate Relay Coil (K)',
    descriptionZh: '中间继电器线圈，用于扩展触点数量、放大信号或隔离不同电压等级的控制回路。',
    descriptionEn:
      'Intermediate relay coil used to multiply contacts, amplify signals or isolate control circuits of different voltage levels.',
    aliases: [
      'K',
      'KA',
      '中间继电器',
      '继电器线圈',
      'relay coil',
      'interposing relay',
      'zhongjian jidianqi',
    ],
  },
  pushbutton_no: {
    nameEn: 'Normally-Open Pushbutton (SB)',
    descriptionZh: '常开（起动）按钮，按下时接通，松开后自动复位断开，用于起动、点动或复位操作。',
    descriptionEn:
      'Normally-open (start) pushbutton: closes while pressed and springs back open when released; used for starting, jogging or resetting.',
    aliases: ['SB', '按钮', '常开按钮', '起动按钮', 'pushbutton', 'start button', 'anniu'],
  },
  pushbutton_nc: {
    nameEn: 'Normally-Closed Pushbutton (SB)',
    descriptionZh: '常闭（停止）按钮，按下时断开，松开后复位闭合，用于停止或紧急停止操作。',
    descriptionEn:
      'Normally-closed (stop) pushbutton: opens while pressed and returns closed when released; used for stopping or emergency stop.',
    aliases: ['SB', '按钮', '常闭按钮', '停止按钮', 'stop button', 'pushbutton', 'tingzhi anniu'],
  },
  limit_switch: {
    nameEn: 'Limit Switch (S)',
    descriptionZh:
      '行程开关（位置开关），运动部件到位时被机械压下而动作触点，用于限位保护或位置检测。',
    descriptionEn:
      'Limit switch actuated mechanically when a moving part reaches its end position; used for travel limits or position detection.',
    aliases: ['S', 'SQ', '行程开关', '限位开关', '位置开关', 'limit switch', 'xingcheng kaiguan'],
  },

  // ---- Signals & alarms ----
  indicator_lamp_hl: {
    nameEn: 'Indicator Lamp (HL)',
    descriptionZh: '面板指示灯，用于运行、停止、故障、电源等状态的可视化指示，通常为 LED 或氖灯。',
    descriptionEn:
      'Panel indicator lamp (LED or neon) giving visual status for run, stop, fault or power on.',
    aliases: ['HL', '指示灯', '状态灯', 'lamp', 'pilot light', 'indicator', 'zhishideng'],
  },
  buzzer: {
    nameEn: 'Buzzer (HA)',
    descriptionZh: '蜂鸣器/电铃，得电时发出声音告警，用于故障、越限或操作提示。',
    descriptionEn:
      'Buzzer or bell that sounds when energised for fault, limit-exceeded or operator alerts.',
    aliases: ['HA', '蜂鸣器', '电铃', '报警器', 'buzzer', 'alarm', 'fengmingqi'],
  },

  // ---- Power loads ----
  motor: {
    nameEn: 'Three-Phase AC Motor (M)',
    descriptionZh: '三相交流异步电动机，由接触器或变频器供电驱动风机、水泵、压缩机等负载。',
    descriptionEn:
      'Three-phase AC induction motor driven by a contactor or inverter to power fans, pumps, compressors and similar loads.',
    aliases: ['M', '电机', '电动机', '马达', 'motor', 'dianji'],
  },
  heater: {
    nameEn: 'Electric Heater (EH)',
    descriptionZh: '电加热器，电阻发热元件，由接触器、固态继电器或温控器控制，用于加热与除湿。',
    descriptionEn:
      'Resistive electric heater controlled by a contactor, solid-state relay or thermostat for heating or dehumidification.',
    aliases: ['EH', '加热器', '电加热', 'heater', 'heating element', 'jiareqi'],
  },
  solenoid_valve: {
    nameEn: 'Solenoid Valve Coil (YV)',
    descriptionZh: '电磁阀线圈，得电产生电磁力切换阀芯，控制气动或液压回路的方向、通断。',
    descriptionEn:
      'Solenoid valve coil; energising it shifts the valve spool to control direction or on/off flow in pneumatic or hydraulic circuits.',
    aliases: ['YV', '电磁阀', '阀线圈', 'solenoid', 'valve', 'diancifa'],
  },

  // ---- Power & distribution ----
  power_supply: {
    nameEn: 'AC/DC Switched-Mode Power Supply (PS)',
    descriptionZh: '开关电源，把 AC 220V 转换为 DC 24V 等稳定低压，为 PLC、传感器与继电器供电。',
    descriptionEn:
      'Switched-mode power supply converting AC 220 V to a regulated low DC voltage such as 24 V for PLCs, sensors and relays.',
    aliases: ['PS', '开关电源', '电源', 'power supply', 'SMPS', 'kaiguan dianyuan'],
  },
  inverter: {
    nameEn: 'Variable Frequency Drive (UF)',
    descriptionZh:
      '变频器，把工频交流电整流逆变为频率与电压可调的交流电，实现电机调速、软起动与节能运行。',
    descriptionEn:
      'Variable frequency drive that rectifies and inverts mains power into adjustable-frequency, adjustable-voltage AC for motor speed control, soft starting and energy saving.',
    aliases: ['UF', 'VFD', '变频器', 'inverter', 'frequency converter', 'bianpinqi'],
  },
  relay_module: {
    nameEn: 'Relay Module (RLY, 2CO)',
    descriptionZh:
      '单继电器模块：左侧 A1/A2 为控制线圈，右侧 11/12/14 与 21/22/24 为两组转换触点，分别用于控制回路与负载/信号回路。',
    descriptionEn:
      'Single relay module: A1/A2 on the left are the control coil; 11/12/14 and 21/22/24 on the right are two changeover contact circuits for load or signal switching.',
    aliases: ['RLY', '继电器模块', '继电器板', 'relay board', 'relay module', 'jidianqi mokuai'],
  },
  relay_module_1co: {
    nameEn: 'Relay Module (RLY, 1CO)',
    descriptionZh:
      '单组继电器模块：左侧 A1/A2 为控制线圈，右侧 11 为 COM、12 为 NC、14 为 NO，用于一组转换触点控制回路。',
    descriptionEn:
      'Single-pole relay module: A1/A2 on the left are the control coil; 11 is COM, 12 is NC and 14 is NO on the right for one changeover contact circuit.',
    aliases: ['RLY', '1CO', '单组继电器', '继电器模块', 'relay module 1co', 'jidianqi mokuai'],
  },
  solid_state_relay: {
    nameEn: 'Solid-State Relay (SSR)',
    descriptionZh:
      '固态继电器，无触点半导体开关，由低压直流信号控制交流或直流负载，适合频繁通断与加热调功。',
    descriptionEn:
      'Solid-state relay: a contactless semiconductor switch controlled by a low-voltage DC signal to switch AC or DC loads, suited to frequent switching and heater power modulation.',
    aliases: ['SSR', '固态继电器', '无触点继电器', 'solid state relay', 'gutai jidianqi'],
  },
  surge_protector: {
    nameEn: 'Surge Protective Device (SPD)',
    descriptionZh:
      '浪涌保护器，在雷击或操作过电压时迅速导通泄放能量，保护后级设备并通常带遥信触点。',
    descriptionEn:
      'Surge protective device that rapidly conducts to divert lightning or switching overvoltage energy away from downstream equipment; often includes a remote-signalling contact.',
    aliases: [
      'SPD',
      '浪涌保护器',
      '防雷器',
      '避雷器',
      'surge protector',
      'lightning arrester',
      'langyong',
    ],
  },

  // ---- Sensing & measurement ----
  pt100_sensor: {
    nameEn: 'PT100 Temperature Sensor (3-wire)',
    descriptionZh:
      '三线制 PT100 铂热电阻传感器本体，阻值随温度变化（0℃ 时 100Ω），三根引线（1 单线端、2/3 同侧双线端）接温度变送器或温控表的三线制 RTD 输入端；不含变送器。',
    descriptionEn:
      'Three-wire PT100 platinum resistance thermometer body (100 Ω at 0 °C) with three leads — terminal 1 single, terminals 2 and 3 paired on the same side — wired to a 3-wire RTD input of a temperature transmitter or controller; does not include the transmitter.',
    aliases: [
      'PT100',
      '温度传感器',
      '铂电阻',
      '热电阻',
      'RTD',
      '三线制',
      '三线',
      '3-wire',
      'temperature sensor',
      'wendu chuanganqi',
    ],
  },
  pt100_transmitter: {
    nameEn: 'PT100 Temperature Transmitter (TT)',
    descriptionZh:
      '与三线制 PT100 配套的温度变送器（独立元件）：左侧 1/2/3 三个端子为一组三线制 RTD 输入，接 PT100 的三根引线；右侧 OUT+/OUT- 为两线制 4–20mA 电流环输出。',
    descriptionEn:
      'Temperature transmitter for a 3-wire PT100 (separate component): terminals 1/2/3 on the left form one 3-wire RTD input group for the sensor leads, and OUT+/OUT- on the right form a 2-wire 4–20 mA current-loop output.',
    aliases: [
      'PT100',
      'PT100 变送器',
      '温度变送器',
      '变送器',
      'TT',
      '三线制',
      'RTD',
      '4-20mA',
      'temperature transmitter',
      'wendu biansongqi',
    ],
  },
  temp_humidity_sensor: {
    nameEn: 'Temperature & Humidity Transmitter (TH)',
    descriptionZh:
      '四线制温湿度变送器（RS485 / Modbus RTU），测量环境温度与相对湿度：左侧 VIN、GND 接直流电源正极与电源地，右侧 485A、485B 为 RS485 差分通讯端，用于配电柜环境监测。',
    descriptionEn:
      'Four-wire temperature and humidity transmitter (RS485 / Modbus RTU): VIN and GND on the left are the DC supply positive and ground, and 485A / 485B on the right are the RS485 differential communication pair, for cabinet environmental monitoring.',
    aliases: [
      'TH',
      '温湿度',
      '温湿度传感器',
      '变送器',
      'humidity',
      'transmitter',
      'wenshidu',
      'VIN',
      'GND',
      '485A',
      '485B',
      'RS485',
      'Modbus',
    ],
  },
  voltmeter: {
    nameEn: 'DC Voltmeter (PV)',
    descriptionZh: '直流电压表，并接于直流母线或回路两端测量控制电源电压。',
    descriptionEn:
      'DC voltmeter connected in parallel across a DC busbar or circuit to display control supply voltage.',
    aliases: ['PV', '电压表', '直流电压表', 'voltmeter', 'dianya biao'],
  },
  energy_meter: {
    nameEn: 'Energy Meter (PJ)',
    descriptionZh: '电能表，采集电压与电流并积算有功/无功电能，常用于进线计量与能耗考核。',
    descriptionEn:
      'Energy meter that samples voltage and current and integrates active/reactive energy, typically at the incoming supply for metering and energy accounting.',
    aliases: ['PJ', '电能表', '电度表', '功率表', 'energy meter', 'kWh meter', 'diannengbiao'],
  },

  // ---- Auxiliary ----
  fan: {
    nameEn: 'Cooling Fan (FAN)',
    descriptionZh: '柜内散热风机，通常由温控器或主控开关控制，带独立电源与可选运行反馈。',
    descriptionEn:
      'Cabinet cooling fan, usually switched by a thermostat or controller, with its own supply and optional run feedback.',
    aliases: ['FAN', '风机', '风扇', '散热', 'fan', 'cooling fan', 'fengji'],
  },
  electric_lock: {
    nameEn: 'Electric Lock (EL)',
    descriptionZh: '电磁锁，得电或失电时锁舌动作，用于柜门/隔室机械闭锁与防误操作联锁。',
    descriptionEn:
      'Electric lock whose bolt actuates on energisation or de-energisation; used for door/compartment interlocking and anti-misoperation interlocks.',
    aliases: ['EL', '电磁锁', '电锁', '闭锁', 'electric lock', 'interlock', 'dianciluo'],
  },
  resistor: {
    nameEn: 'Resistor (R)',
    descriptionZh: '电阻器，用于限流、分压、放电或作为制动/负载电阻。',
    descriptionEn:
      'Resistor used for current limiting, voltage division, discharging or as a braking/load resistor.',
    aliases: ['R', '电阻', '电阻器', 'resistor', 'dianzuqi'],
  },
  capacitor: {
    nameEn: 'Capacitor (C)',
    descriptionZh: '电容器，用于滤波、去耦、功率因数补偿或储能。',
    descriptionEn:
      'Capacitor used for filtering, decoupling, power-factor correction or energy storage.',
    aliases: ['C', '电容', '电容器', 'capacitor', 'dianrongqi'],
  },

  // ---- Phase 3.5 expansion: primary power equipment ----
  power_transformer: {
    nameEn: 'Two-Winding Power Transformer',
    descriptionZh:
      '双绕组电力变压器，在 10kV 高压侧与 0.4kV 低压侧之间变换电压，是配电系统的主设备。',
    descriptionEn:
      'Two-winding power transformer that transfers voltage between a 10 kV high-voltage side and a 0.4 kV low-voltage side in distribution systems.',
    aliases: [
      'T',
      '变压器',
      '配电变压器',
      '电力变压器',
      'power transformer',
      'transformer',
      'bianyaqi',
    ],
  },
  surge_arrester: {
    nameEn: 'Zinc Oxide Surge Arrester',
    descriptionZh:
      '氧化锌避雷器并接于线路或设备端，在雷击过电压时导通泄放能量，保护变压器和开关设备。',
    descriptionEn:
      'Zinc oxide surge arrester connected at lines or equipment terminals to divert lightning overvoltage energy and protect transformers and switchgear.',
    aliases: ['F', '避雷器', '氧化锌避雷器', 'MOA', 'surge arrester', 'bileiqi'],
  },
  capacitor_bank: {
    nameEn: 'Shunt Capacitor Bank',
    descriptionZh: '并联电容器组用于配电网无功补偿，提高功率因数并降低线路损耗。',
    descriptionEn:
      'Shunt capacitor bank provides reactive power compensation, improves power factor and reduces distribution losses.',
    aliases: ['C', '电容器组', '并联电容器', '无功补偿', 'capacitor bank', 'dianrongqizu'],
  },
  reactor: {
    nameEn: 'Series Reactor',
    descriptionZh: '串联电抗器用于限制主回路电流，或与电容器组配合构成滤波及无功补偿支路。',
    descriptionEn:
      'Series reactor limits main-circuit current or forms filtering and compensation branches together with capacitor banks.',
    aliases: ['L', '电抗器', '限流电抗器', '串联电抗器', 'reactor', 'diankangqi'],
  },
  ats_transfer: {
    nameEn: 'Automatic Transfer Switch (ATS)',
    descriptionZh: '双电源自动切换装置监测两路供电，在一路失电时把重要负荷自动切换到另一路电源。',
    descriptionEn:
      'Automatic transfer switch monitors two supplies and transfers essential loads to the alternate source when the normal source fails.',
    aliases: ['ATS', '双电源', '自动切换', '电源切换', 'transfer switch', 'shuangdianyuan'],
  },
  contactor_main: {
    nameEn: 'AC Contactor Main Contacts',
    descriptionZh: '交流接触器三极主触点，用于接通和分断电机、馈线等主回路。',
    descriptionEn:
      'Three-pole AC contactor main contacts used to make and break motor or feeder main circuits.',
    aliases: ['KM', '接触器', '主触点', '交流接触器', 'contactor', 'jiechuqi'],
  },
  soft_starter: {
    nameEn: 'Soft Starter',
    descriptionZh: '软起动器通过逐步升压或限制启动电流，降低三相电动机启动时的机械与电网冲击。',
    descriptionEn:
      'Soft starter ramps voltage or limits starting current to reduce mechanical and supply stress during three-phase motor starting.',
    aliases: ['SS', '软起动', '软启动', '电机启动器', 'soft starter', 'ruanqidong'],
  },
  brake_resistor: {
    nameEn: 'Braking Resistor',
    descriptionZh: '制动电阻接于变频器或伺服驱动器直流母线，将再生制动能量转化为热能。',
    descriptionEn:
      'Braking resistor connected to a drive DC bus converts regenerative braking energy into heat.',
    aliases: ['R', '制动电阻', '刹车电阻', '负载电阻', 'brake resistor', 'zhidian dianzu'],
  },

  // ---- Process instrumentation & control ----
  signal_isolator: {
    nameEn: 'Signal Isolator',
    descriptionZh:
      '信号隔离器对输入与输出回路进行电气隔离，完成模拟量、开关量或通讯信号的安全转换。',
    descriptionEn:
      'Signal isolator provides galvanic separation between input and output circuits for safe analogue, digital or communication signal conversion.',
    aliases: ['SI', '信号隔离器', '隔离器', '隔离栅', 'signal isolator', 'xinhao geliqi'],
  },
  safety_relay: {
    nameEn: 'Safety Relay',
    descriptionZh: '安全继电器监控急停和安全门等双通道输入，通过安全触点或允许信号控制机器停机。',
    descriptionEn:
      'Safety relay monitors dual-channel emergency-stop and guard inputs and controls machine shutdown through safety contacts or enable signals.',
    aliases: ['KA', '安全继电器', '安全控制模块', 'safety relay', 'anquan jidianqi'],
  },
  proximity_sensor: {
    nameEn: 'Proximity Sensor',
    descriptionZh: '三线接近开关无接触检测金属目标，棕色接正电源、蓝色接 0V、黑色输出开关信号。',
    descriptionEn:
      'Three-wire proximity sensor detects metal targets without contact; brown is positive supply, blue is 0 V and black is the switching output.',
    aliases: ['SQ', '接近开关', 'proximity sensor', 'NPN', 'PNP', 'jiejin kaiguan'],
  },
  photoelectric_sensor: {
    nameEn: 'Photoelectric Sensor',
    descriptionZh: '三线光电传感器通过红外或激光检测物体、反射标或槽口，输出开关量用于自动控制。',
    descriptionEn:
      'Three-wire photoelectric sensor detects objects, reflectors or slots using infrared or laser light and outputs a switching signal.',
    aliases: ['SP', '光电传感器', '光电开关', 'photoelectric sensor', 'guangdian chuanganqi'],
  },
  float_switch: {
    nameEn: 'Float Level Switch',
    descriptionZh: '浮球液位开关随液位升降切换触点，用于水箱、水泵等高低液位控制和报警。',
    descriptionEn:
      'Float level switch changes contact state with liquid level for high/low level control and alarms in tanks and pumps.',
    aliases: ['SL', '浮球开关', '液位开关', '水位开关', 'float switch', 'fuqiu'],
  },
  pressure_switch: {
    nameEn: 'Pressure Switch',
    descriptionZh: '压力开关在介质压力达到设定值时切换触点，用于泵、压缩机及管路的压力保护。',
    descriptionEn:
      'Pressure switch changes contacts when medium pressure reaches its setpoint, protecting pumps, compressors and piping.',
    aliases: ['SP', '压力开关', '压力控制器', 'pressure switch', 'yali kaiguan'],
  },

  // ---- Electronic components ----
  diode: {
    nameEn: 'Diode',
    descriptionZh: '二极管具有单向导电性，常用于整流、防反接、续流和信号隔离。',
    descriptionEn:
      'Diode conducts primarily in one direction and is used for rectification, reverse-polarity protection, freewheeling and signal isolation.',
    aliases: ['D', '二极管', '整流二极管', '1N4007', 'diode', 'erjieguan'],
  },
  led: {
    nameEn: 'Light-Emitting Diode (LED)',
    descriptionZh: '发光二极管将电信号转换为光，常用于状态指示、信号显示或光电发射，使用时需限流。',
    descriptionEn:
      'Light-emitting diode converts electrical signals into light for status indication, displays or optical emission and requires current limiting.',
    aliases: ['LED', '发光二极管', '指示灯', 'light emitting diode', 'faguang erjieguan'],
  },
  npn_transistor: {
    nameEn: 'NPN Bipolar Transistor',
    descriptionZh: 'NPN 双极型晶体管通过基极电流控制集电极电流，常用于数字开关、驱动和小信号放大。',
    descriptionEn:
      'NPN bipolar transistor controls collector current with base current and is commonly used for digital switching, driving and small-signal amplification.',
    aliases: ['VT', '三极管', 'NPN', 'S8050', 'NPN transistor', 'sanjingtuan'],
  },
  mosfet_n: {
    nameEn: 'N-Channel MOSFET',
    descriptionZh: 'N 沟道 MOSFET 由栅极电压控制漏源导通，适合高效开关、电机驱动和负载控制。',
    descriptionEn:
      'N-channel MOSFET controls drain-source conduction with gate voltage and suits efficient switching, motor driving and load control.',
    aliases: ['VF', 'MOSFET', '场效应管', 'IRF540', 'N-channel MOSFET', 'changxiaoying guan'],
  },
  opamp: {
    nameEn: 'Operational Amplifier',
    descriptionZh:
      '运算放大器用于信号放大、滤波、比较和电压跟随，由同相端、反相端及输出端构成基本接口。',
    descriptionEn:
      'Operational amplifier is used for signal amplification, filtering, comparison and buffering through non-inverting, inverting and output terminals.',
    aliases: ['U', '运放', '运算放大器', 'LM358', 'opamp', 'operational amplifier', 'yunfang'],
  },
  ldo_regulator: {
    nameEn: 'LDO Voltage Regulator',
    descriptionZh: '低压差线性稳压器将较高直流电压降为稳定低压输出，适合为传感器和控制器供电。',
    descriptionEn:
      'Low-dropout linear regulator converts a higher DC input into a stable low-voltage output for sensors and controllers.',
    aliases: ['VR', '稳压器', '线性稳压器', 'AMS1117', 'LDO', 'regulator', 'wenyaqi'],
  },
  crystal: {
    nameEn: 'Quartz Crystal',
    descriptionZh: '石英晶振为控制器、通讯芯片和时钟电路提供稳定基准频率。',
    descriptionEn:
      'Quartz crystal provides a stable reference frequency for controllers, communication ICs and clock circuits.',
    aliases: ['Y', '晶振', '石英晶体', '16MHz', 'crystal', 'jingzhen'],
  },
  can_transceiver: {
    nameEn: 'CAN Transceiver',
    descriptionZh: 'CAN 收发器在控制器 TXD/RXD 逻辑电平与 CAN_H/CAN_L 差分总线之间进行转换。',
    descriptionEn:
      'CAN transceiver converts controller TXD/RXD logic levels to and from the differential CAN_H/CAN_L bus.',
    aliases: ['U', 'CAN', 'CAN 收发器', 'MCP2551', 'CAN transceiver', 'CAN shoufaqi'],
  },
  rs485_transceiver: {
    nameEn: 'RS-485 Transceiver',
    descriptionZh: 'RS-485 收发器实现 UART 与差分总线之间的半双工收发转换，并提供收发使能控制。',
    descriptionEn:
      'RS-485 transceiver provides half-duplex conversion between UART and the differential bus with direction control.',
    aliases: ['U', 'RS485', 'RS-485', 'MAX485', 'RS485 transceiver', 'shoufaqi'],
  },
  mcu_module: {
    nameEn: 'Microcontroller Module',
    descriptionZh: '微控制器核心板采集传感器信号、输出 IO/PWM，并执行通讯和逻辑控制。',
    descriptionEn:
      'Microcontroller module acquires sensor signals, drives IO/PWM outputs and executes communication and control logic.',
    aliases: ['MCU', '单片机', '微控制器', '核心板', 'STM32', 'microcontroller', 'weikongzhiqi'],
  },

  // ---- Robot safety & HMI ----
  teach_pendant: {
    nameEn: 'Robot Teach Pendant',
    descriptionZh: '机器人示教器用于手动示教与点动，通常集成急停、使能开关和控制通讯接口。',
    descriptionEn:
      'Robot teach pendant supports manual teaching and jogging and typically integrates emergency stop, enabling device and control communication.',
    aliases: ['TP', '示教器', '手持盒', 'teach pendant', 'shijiaoqi'],
  },
  safety_scanner: {
    nameEn: 'Safety Laser Scanner',
    descriptionZh: '安全激光扫描仪监测机器人工作区域，检测人员或障碍物并输出 OSSD 双通道安全信号。',
    descriptionEn:
      'Safety laser scanner monitors robot work areas, detects people or obstacles and outputs dual-channel OSSD safety signals.',
    aliases: ['SS', '安全扫描仪', '激光扫描仪', 'OSSD', 'safety scanner', 'anquan saomiaoqi'],
  },

  // ---- Terminal wiring (LD-B10 field wiring) ----
  tw_door_contact: {
    nameEn: 'Door Contact',
    descriptionZh: '柜门限位/门禁联动常开触点，柜门打开时闭合或断开，向温控器上传门状态信号。',
    descriptionEn:
      'Door-position / access-interlock normally-open contact that changes state when the cabinet door opens and reports door status to the temperature controller.',
    aliases: ['门触点', '门禁', '柜门', 'door contact', 'door switch', 'menchudian'],
  },
  tw_overtemp_switch: {
    nameEn: 'Over-Temperature Trip Switch',
    descriptionZh: '超温跳闸常闭触点，温度越限时断开，直接切断加热或风机回路实现硬件级过热保护。',
    descriptionEn:
      'Normally-closed over-temperature trip contact that opens when the temperature limit is exceeded, providing hardware-level thermal protection for heater or fan circuits.',
    aliases: [
      '超温',
      '超温开关',
      '温控开关',
      '跳闸开关',
      'over-temperature',
      'thermal switch',
      'chaowen',
    ],
  },
  tw_relay_contact: {
    nameEn: 'Relay Contact',
    descriptionZh: '温控器内部继电器输出的转换触点（13/14），用于联动风机、加热器或上传报警信号。',
    descriptionEn:
      'Changeover contact (13/14) of the controller internal relay output, used to interlock fans/heaters or send an alarm signal.',
    aliases: ['继电器触点', '输出触点', 'relay contact', 'output contact', 'jidianqi chudian'],
  },
  tw_buzzer: {
    nameEn: 'Internal Buzzer',
    descriptionZh: 'DC 24V 内部蜂鸣器，由温控器驱动，在超温或故障时发出本地声音告警。',
    descriptionEn:
      'DC 24 V internal buzzer driven by the controller to give a local audible alarm on over-temperature or fault.',
    aliases: ['内部蜂鸣器', '蜂鸣器', 'buzzer', 'DC24V', 'neibu fengmingqi'],
  },
  tw_fan_remote: {
    nameEn: 'Fan Remote Signal',
    descriptionZh: '风机运行远传干接点（13/14），把风机运行状态以无源触点形式送到上位监控系统。',
    descriptionEn:
      'Volt-free dry contact (13/14) that transmits fan running status to a supervisory system.',
    aliases: ['风机远传', '远传信号', '干接点', 'remote signal', 'dry contact', 'fengji yuanchuan'],
  },
  tw_single_phase_fan: {
    nameEn: 'Single-Phase Fan',
    descriptionZh: 'AC 220V 单相散热风机，L/N 供电并带 PE 保护接地，用于柜内空气循环。',
    descriptionEn:
      'AC 220 V single-phase cooling fan with L/N supply and PE protective earth, used for air circulation inside the cabinet.',
    aliases: ['单相风机', '风机', '风扇', 'single-phase fan', 'AC220V', 'danxiang fengji'],
  },
  tw_power_switch: {
    nameEn: 'Power Switch',
    descriptionZh: 'AC 220V 电源开关，串接在电源入口与温控器/风机回路之间，用于手动投切装置电源。',
    descriptionEn:
      'AC 220 V power switch in series between the supply inlet and the controller/fan circuits for manual isolation.',
    aliases: ['电源开关', '开关', 'power switch', 'AC220V', 'dianyuan kaiguan'],
  },
  tw_ac_inlet: {
    nameEn: '220 VAC Power Inlet',
    descriptionZh:
      'AC 220V 50Hz 电源入口（L/N），柜内装置的总进线端子，通常经电源开关后送往各负载。',
    descriptionEn:
      'AC 220 V 50 Hz supply inlet (L/N) and main incoming terminals of the cabinet device, feeding loads through the power switch.',
    aliases: ['电源入口', '进线', 'AC220V', 'power inlet', 'mains inlet', 'dianyuan rukou'],
  },
  // ---- Bare single endpoint ----
  single_endpoint: {
    nameEn: 'Single Endpoint',
    descriptionZh:
      '只有一个端点的极简元件，不绘制外框、引线或文字，仅显示端口本身；适合作为导线自由端、测试点或临时连接点。',
    descriptionEn:
      'Minimal single-terminal component with no drawn body, lead or text — only the terminal itself; useful as a free wire end, test point or temporary junction.',
    aliases: [
      '单端点',
      '单端',
      '端点',
      '线端',
      '自由端',
      '测试点',
      'single endpoint',
      'single terminal',
      'endpoint',
      'test point',
      'danduan',
      'duandian',
      'xianduan',
    ],
  },
  ...POWER_FLAG_DOCS,
}

/** Translate a Chinese category name; unknown categories fall back to the input. */
export function getCategoryLabel(category: string, lang: 'zh' | 'en'): string {
  return SYMBOL_CATEGORY_LABELS[category]?.[lang] ?? getTaxonomyCategoryLabel(category, lang)
}
