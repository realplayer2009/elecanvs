#!/usr/bin/env node
/**
 * Builds the public circuit corpus in examples/circuit-corpus/.
 *
 * Every document is rebuilt from scratch: devices take their geometry and ports
 * from @elecanvs/symbols, wires are listed by hand, and nets are derived with a
 * union-find so each equipotential node gets one stable id. Run with:
 *
 *   node packages/editor/scripts/build-circuit-corpus.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { SYMBOL_MAP } from '@elecanvs/symbols'
import { validateDocument } from '@elecanvs/ir'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '../../..')
const OUT_DIR = resolve(ROOT, 'examples/circuit-corpus')

const GENERATED_AT = '2026-12-26T00:00:00.000Z'

function powerBusPorts(conductors) {
  const n = conductors.length
  return conductors.map((label, index) => ({
    id: label,
    label,
    side: 'bottom',
    offset: n === 1 ? 0.5 : Number((0.12 + (index / (n - 1)) * 0.76).toFixed(3)),
    electricalType: /^L\d/.test(label)
      ? 'ac_phase'
      : label === 'N'
        ? 'ac_neutral'
        : label === 'PE'
          ? 'ground'
          : 'ac_phase',
  }))
}

function builder(spec) {
  const doc = {
    schemaVersion: '0.1.0',
    id: spec.id,
    title: spec.title,
    domain: spec.domain,
    standard: spec.standard ?? 'GB/T 4728',
    metadata: {
      author: 'elecanvs contributors',
      project: '公开线路图语料',
      revision: 'r1',
      updatedAt: GENERATED_AT,
      description: spec.description,
    },
    sheets: [
      {
        id: 'S1',
        name: spec.sheetName ?? '主回路与控制回路',
        folioNumber: '01',
        description: spec.description,
        paperSize: 'A3',
        standard: spec.standard ?? 'GB/T 4728',
      },
    ],
    devices: [],
    nets: [],
    wires: [],
    harnesses: [],
  }

  const byId = new Map()
  const dev = (id, symbolId, tag, name, opts = {}) => {
    const sym = SYMBOL_MAP.get(symbolId)
    if (!sym) throw new Error(`unknown symbol: ${symbolId}`)
    const d = {
      id,
      tag,
      symbolId,
      name: name ?? sym.name,
      category: sym.category,
      width: sym.width,
      height: sym.height,
      x: opts.x ?? 0,
      y: opts.y ?? 0,
      sheetId: 'S1',
      ports:
        symbolId === 'power_bus' && opts.conductors
          ? powerBusPorts(opts.conductors)
          : sym.ports.map((p) => ({ ...p })),
      ...(opts.meta ? { meta: opts.meta } : {}),
    }
    if (opts.rotation) d.rotation = opts.rotation
    doc.devices.push(d)
    byId.set(id, d)
    return d
  }

  const wire = (a, ap, b, bp, label, signalType = 'ac_power', extra = {}) => {
    const src = byId.get(a)
    const dst = byId.get(b)
    if (!src) throw new Error(`${spec.id}: unknown device ${a}`)
    if (!dst) throw new Error(`${spec.id}: unknown device ${b}`)
    if (!src.ports.some((p) => p.id === ap))
      throw new Error(
        `${spec.id}: ${a} has no port ${ap} (${src.ports.map((p) => p.id).join(',')})`,
      )
    if (!dst.ports.some((p) => p.id === bp))
      throw new Error(
        `${spec.id}: ${b} has no port ${bp} (${dst.ports.map((p) => p.id).join(',')})`,
      )
    doc.wires.push({
      id: `${spec.id}-w${doc.wires.length + 1}`,
      label,
      source: { deviceId: a, portId: ap },
      target: { deviceId: b, portId: bp },
      signalType,
      ...extra,
    })
  }

  return { doc, dev, wire }
}

/** Derive one net per connected component from the hand-written wire list. */
function deriveNets(doc) {
  const parent = new Map()
  const find = (x) => {
    if (!parent.has(x)) parent.set(x, x)
    let r = x
    while (parent.get(r) !== r) r = parent.get(r)
    let c = x
    while (parent.get(c) !== r) {
      const next = parent.get(c)
      parent.set(c, r)
      c = next
    }
    return r
  }
  const union = (a, b) => {
    const ra = find(a)
    const rb = find(b)
    if (ra !== rb) parent.set(ra, rb)
  }
  const keyOf = (ep) => `${ep.deviceId}\u0000${ep.portId}`
  for (const w of doc.wires) union(keyOf(w.source), keyOf(w.target))

  const groups = new Map()
  for (const w of doc.wires) {
    const root = find(keyOf(w.source))
    if (!groups.has(root)) groups.set(root, [])
    groups.get(root).push(w)
  }

  let index = 0
  for (const wires of groups.values()) {
    index += 1
    const netId = `${doc.id}-net${index}`
    const name = wires[0].label
    const signalType = wires[0].signalType
    const net = { id: netId, name, signalType }
    if (wires[0].voltage) net.voltage = wires[0].voltage
    doc.nets.push(net)
    for (const w of wires) w.netId = netId
  }
}

// ---------------------------------------------------------------------------
// Circuit definitions
// ---------------------------------------------------------------------------

const circuits = []

/** 1. 三相异步电机直接起动（点动 + 自锁 + 热过载保护） */
circuits.push({
  id: 'dol-starter',
  title: '三相异步电机直接起动（启保停）',
  domain: 'power-secondary',
  description:
    '三相 380V 笼型电机直接起动主回路与 220V 控制回路：熔断器、停止/起动按钮、接触器自锁、热继电器过载保护与 PE 接地。拓扑依据常见 DOL 起动器图纸重构，用于布局测试，不构成施工图。',
  build({ dev, wire }) {
    dev('l1', 'power_flag_l1', 'L1', 'L1 相线')
    dev('l2', 'power_flag_l2', 'L2', 'L2 相线')
    dev('l3', 'power_flag_l3', 'L3', 'L3 相线')
    dev('n', 'power_flag_n', 'N', 'N 中性线')
    dev('l', 'power_flag_l', 'L', 'L 控制电源')
    dev('pe', 'power_flag_pe', 'PE', 'PE 保护地')
    dev('qf1', 'breaker_qf', 'QF1', 'L1 断路器')
    dev('qf2', 'breaker_qf', 'QF2', 'L2 断路器')
    dev('qf3', 'breaker_qf', 'QF3', 'L3 断路器')
    dev('km1', 'contactor_main', 'KM1', '主接触器')
    dev('fr1', 'thermal_relay', 'FR1', '热过载继电器')
    dev('m1', 'motor', 'M1', '三相异步电机')
    dev('fu1', 'fuse_fu', 'FU1', '控制回路熔断器')
    dev('sb1', 'pushbutton_nc', 'SB1', '停止按钮')
    dev('sb2', 'pushbutton_no', 'SB2', '起动按钮')
    dev('km1aux', 'contact_no', 'KM1AUX', 'KM1 自锁辅助触点')
    dev('km1coil', 'contactor_coil', 'KM1COIL', 'KM1 线圈')
    dev('fr1aux', 'contact_nc', 'FR1AUX', 'FR1 常闭过载触点')

    wire('l1', '1', 'qf1', '1', 'L1')
    wire('l2', '1', 'qf2', '1', 'L2')
    wire('l3', '1', 'qf3', '1', 'L3')
    wire('qf1', '2', 'km1', '1L1', 'L1a')
    wire('qf2', '2', 'km1', '3L2', 'L2a')
    wire('qf3', '2', 'km1', '5L3', 'L3a')
    wire('km1', '2T1', 'fr1', 'L1', 'U1')
    wire('km1', '4T2', 'fr1', 'L2', 'V1')
    wire('km1', '6T3', 'm1', 'W', 'W')
    wire('fr1', 'T1', 'm1', 'U', 'U')
    wire('fr1', 'T2', 'm1', 'V', 'V')
    wire('m1', 'PE', 'pe', '1', 'PE', 'ground')
    wire('l', '1', 'fu1', '1', 'L')
    wire('fu1', '2', 'sb1', '11', '101')
    wire('sb1', '12', 'sb2', '13', '102')
    wire('sb2', '14', 'km1coil', 'A1', '103')
    wire('km1coil', 'A2', 'fr1aux', '21', '104')
    wire('fr1aux', '22', 'n', '1', 'N')
    wire('sb1', '12', 'km1aux', '13', '102')
    wire('km1aux', '14', 'km1coil', 'A1', '103')
  },
})

/** 2. 三相异步电机正反转（双重互锁） */
circuits.push({
  id: 'forward-reverse-starter',
  title: '三相异步电机正反转起动（按钮 + 接触器互锁）',
  domain: 'power-secondary',
  description:
    '两台接触器交换 L1/L3 两相实现正反转，停止按钮后分两路经对方常闭辅助触点互锁，各自带自锁触点与热继电器过载保护。拓扑依据常见正反转控制图重构，用于布局测试。',
  build({ dev, wire }) {
    dev('l1', 'power_flag_l1', 'L1', 'L1 相线')
    dev('l2', 'power_flag_l2', 'L2', 'L2 相线')
    dev('l3', 'power_flag_l3', 'L3', 'L3 相线')
    dev('n', 'power_flag_n', 'N', 'N 中性线')
    dev('l', 'power_flag_l', 'L', 'L 控制电源')
    dev('pe', 'power_flag_pe', 'PE', 'PE 保护地')
    dev('qf1', 'breaker_qf', 'QF1', 'L1 断路器')
    dev('qf2', 'breaker_qf', 'QF2', 'L2 断路器')
    dev('qf3', 'breaker_qf', 'QF3', 'L3 断路器')
    dev('km1', 'contactor_main', 'KM1', '正转接触器')
    dev('km2', 'contactor_main', 'KM2', '反转接触器')
    dev('fr1', 'thermal_relay', 'FR1', '热过载继电器')
    dev('m1', 'motor', 'M1', '三相异步电机')
    dev('fu1', 'fuse_fu', 'FU1', '控制回路熔断器')
    dev('sb1', 'pushbutton_nc', 'SB1', '停止按钮')
    dev('sb2', 'pushbutton_no', 'SB2', '正转起动按钮')
    dev('sb3', 'pushbutton_no', 'SB3', '反转起动按钮')
    dev('km1aux', 'contact_no', 'KM1AUX', 'KM1 自锁触点')
    dev('km2aux', 'contact_no', 'KM2AUX', 'KM2 自锁触点')
    dev('km1ncz', 'contact_nc', 'KM1NC', 'KM1 常闭互锁触点')
    dev('km2ncz', 'contact_nc', 'KM2NC', 'KM2 常闭互锁触点')
    dev('km1coil', 'contactor_coil', 'KM1COIL', 'KM1 线圈')
    dev('km2coil', 'contactor_coil', 'KM2COIL', 'KM2 线圈')
    dev('fr1aux', 'contact_nc', 'FR1AUX', 'FR1 常闭过载触点')

    wire('l1', '1', 'qf1', '1', 'L1')
    wire('l2', '1', 'qf2', '1', 'L2')
    wire('l3', '1', 'qf3', '1', 'L3')
    wire('qf1', '2', 'km1', '1L1', 'L1a')
    wire('qf2', '2', 'km1', '3L2', 'L2a')
    wire('qf3', '2', 'km1', '5L3', 'L3a')
    wire('qf1', '2', 'km2', '5L3', 'L1b')
    wire('qf2', '2', 'km2', '3L2', 'L2b')
    wire('qf3', '2', 'km2', '1L1', 'L3b')
    wire('km1', '2T1', 'fr1', 'L1', 'U1')
    wire('km1', '4T2', 'fr1', 'L2', 'V1')
    wire('km1', '6T3', 'm1', 'W', 'W')
    wire('km2', '2T1', 'fr1', 'L1', 'U1')
    wire('km2', '4T2', 'fr1', 'L2', 'V1')
    wire('km2', '6T3', 'm1', 'W', 'W')
    wire('fr1', 'T1', 'm1', 'U', 'U')
    wire('fr1', 'T2', 'm1', 'V', 'V')
    wire('m1', 'PE', 'pe', '1', 'PE', 'ground')
    wire('l', '1', 'fu1', '1', 'L')
    wire('fu1', '2', 'sb1', '11', '101')
    wire('sb1', '12', 'sb2', '13', '102')
    wire('sb1', '12', 'sb3', '13', '102')
    wire('sb2', '14', 'km2ncz', '21', '103')
    wire('km2ncz', '22', 'km1coil', 'A1', '104')
    wire('sb3', '14', 'km1ncz', '21', '105')
    wire('km1ncz', '22', 'km2coil', 'A1', '106')
    wire('km1coil', 'A2', 'fr1aux', '21', '107')
    wire('km2coil', 'A2', 'fr1aux', '21', '107')
    wire('fr1aux', '22', 'n', '1', 'N')
    wire('sb2', '14', 'km1aux', '13', '103')
    wire('km1aux', '14', 'km1coil', 'A1', '104')
    wire('sb3', '14', 'km2aux', '13', '105')
    wire('km2aux', '14', 'km2coil', 'A1', '106')
  },
})

/** 3. 时间继电器延时顺序起动（两台电机） */
circuits.push({
  id: 'delayed-sequence-start',
  title: '时间继电器延时顺序起动（两台电机）',
  domain: 'power-secondary',
  description:
    '按下起动按钮后 KM1 立即吸合自锁，KT 通电延时到达后其常开触点闭合再起动 KM2；两台电机均经热继电器与 PE 接地。属于常见顺序起动控制图的重构，用于布局测试。',
  build({ dev, wire }) {
    dev('l1', 'power_flag_l1', 'L1', 'L1 相线')
    dev('l2', 'power_flag_l2', 'L2', 'L2 相线')
    dev('l3', 'power_flag_l3', 'L3', 'L3 相线')
    dev('n', 'power_flag_n', 'N', 'N 中性线')
    dev('l', 'power_flag_l', 'L', 'L 控制电源')
    dev('pe', 'power_flag_pe', 'PE', 'PE 保护地')
    dev('qf1', 'breaker_qf', 'QF1', 'L1 断路器')
    dev('qf2', 'breaker_qf', 'QF2', 'L2 断路器')
    dev('qf3', 'breaker_qf', 'QF3', 'L3 断路器')
    dev('km1', 'contactor_main', 'KM1', '1 号电机接触器')
    dev('km2', 'contactor_main', 'KM2', '2 号电机接触器')
    dev('fr1', 'thermal_relay', 'FR1', '1 号电机热继电器')
    dev('m1', 'motor', 'M1', '1 号电机')
    dev('m2', 'motor', 'M2', '2 号电机')
    dev('fu1', 'fuse_fu', 'FU1', '控制回路熔断器')
    dev('sb1', 'pushbutton_nc', 'SB1', '停止按钮')
    dev('sb2', 'pushbutton_no', 'SB2', '起动按钮')
    dev('km1aux', 'contact_no', 'KM1AUX', 'KM1 自锁触点')
    dev('kt', 'time_relay', 'KT', '通电延时时间继电器')
    dev('km1coil', 'contactor_coil', 'KM1COIL', 'KM1 线圈')
    dev('km2coil', 'contactor_coil', 'KM2COIL', 'KM2 线圈')
    dev('fr1aux', 'contact_nc', 'FR1AUX', 'FR1 常闭过载触点')

    wire('l1', '1', 'qf1', '1', 'L1')
    wire('l2', '1', 'qf2', '1', 'L2')
    wire('l3', '1', 'qf3', '1', 'L3')
    wire('qf1', '2', 'km1', '1L1', 'L1a')
    wire('qf2', '2', 'km1', '3L2', 'L2a')
    wire('qf3', '2', 'km1', '5L3', 'L3a')
    wire('km1', '2T1', 'fr1', 'L1', 'U1')
    wire('km1', '4T2', 'fr1', 'L2', 'V1')
    wire('km1', '6T3', 'm1', 'W', 'W')
    wire('fr1', 'T1', 'm1', 'U', 'U')
    wire('fr1', 'T2', 'm1', 'V', 'V')
    wire('qf1', '2', 'km2', '1L1', 'L1b')
    wire('qf2', '2', 'km2', '3L2', 'L2b')
    wire('qf3', '2', 'km2', '5L3', 'L3b')
    wire('km2', '2T1', 'm2', 'U', 'U2')
    wire('km2', '4T2', 'm2', 'V', 'V2')
    wire('km2', '6T3', 'm2', 'W', 'W2')
    wire('m1', 'PE', 'pe', '1', 'PE', 'ground')
    wire('m2', 'PE', 'pe', '1', 'PE', 'ground')
    wire('l', '1', 'fu1', '1', 'L')
    wire('fu1', '2', 'sb1', '11', '101')
    wire('sb1', '12', 'sb2', '13', '102')
    wire('sb2', '14', 'km1coil', 'A1', '103')
    wire('sb1', '12', 'km1aux', '13', '102')
    wire('km1aux', '14', 'km1coil', 'A1', '103')
    wire('sb2', '14', 'kt', 'A1', '103')
    wire('kt', 'A2', 'fr1aux', '21', '104')
    wire('kt', '15', 'km2coil', 'A1', '105')
    wire('km2coil', 'A2', 'fr1aux', '21', '104')
    wire('km1coil', 'A2', 'fr1aux', '21', '104')
    wire('fr1aux', '22', 'n', '1', 'N')
  },
})

/** 4. 楼梯双控照明（两只转换开关） */
circuits.push({
  id: 'two-way-stair-light',
  title: '楼梯双控照明（两只转换开关）',
  domain: 'power-secondary',
  description:
    'L 经两只单极双位转换开关（COM/LOC/REM）在两个位置任意切换灯具通断，零线直接回到灯具。双控接法依据常见楼梯开关线路重构，用于布局测试。',
  build({ dev, wire }) {
    dev('l', 'power_flag_l', 'L', 'L 相线')
    dev('n', 'power_flag_n', 'N', 'N 中性线')
    dev('sa1', 'selector_switch', 'SA1', '双控开关 1')
    dev('sa2', 'selector_switch', 'SA2', '双控开关 2')
    dev('hl1', 'indicator_lamp_hl', 'HL1', '楼梯照明灯')

    wire('l', '1', 'sa1', 'COM', 'L')
    wire('sa1', 'LOC', 'sa2', 'LOC', 'A')
    wire('sa1', 'REM', 'sa2', 'REM', 'B')
    wire('sa2', 'COM', 'hl1', 'X1', 'L2')
    wire('hl1', 'X2', 'n', '1', 'N')
  },
})

/** 5. 照明分支回路（一只开关带两盏灯） */
circuits.push({
  id: 'lighting-branch',
  title: '照明分支回路（断路器 + 单控双灯）',
  domain: 'power-secondary',
  description:
    '单极断路器保护一条照明分支，转换开关控制两盏并联灯具。属于住宅配电箱中最常见的照明支路画法，用于布局测试。',
  build({ dev, wire }) {
    dev('l', 'power_flag_l', 'L', 'L 相线')
    dev('n', 'power_flag_n', 'N', 'N 中性线')
    dev('qf1', 'breaker_qf', 'QF1', '照明支路断路器')
    dev('sa1', 'selector_switch', 'SA1', '照明开关')
    dev('hl1', 'indicator_lamp_hl', 'HL1', '灯具 1')
    dev('hl2', 'indicator_lamp_hl', 'HL2', '灯具 2')

    wire('l', '1', 'qf1', '1', 'L')
    wire('qf1', '2', 'sa1', 'COM', 'L1')
    wire('sa1', 'LOC', 'hl1', 'X1', 'L2')
    wire('sa1', 'LOC', 'hl2', 'X1', 'L2')
    wire('hl1', 'X2', 'n', '1', 'N')
    wire('hl2', 'X2', 'n', '1', 'N')
  },
})

/** 6. 低压配电母线 + 三条出线（母线绘制） */
circuits.push({
  id: 'distribution-board-bus',
  title: '低压配电母线（进线开关 + 5 线母线 + 三条出线）',
  domain: 'power-secondary',
  description:
    '三相四线 + PE 进线经三只单极断路器后接入五线 power_bus，再由母线引出加热器、风机与指示灯三条出线并回到 N/PE。用于检验母线节点在 ELK 自动布局中的排布。',
  build({ dev, wire }) {
    dev('l1', 'power_flag_l1', 'L1', 'L1 进线')
    dev('l2', 'power_flag_l2', 'L2', 'L2 进线')
    dev('l3', 'power_flag_l3', 'L3', 'L3 进线')
    dev('n', 'power_flag_n', 'N', 'N 进线')
    dev('pe', 'power_flag_pe', 'PE', 'PE 进线')
    dev('qf0a', 'breaker_qf', 'QF0A', 'L1 总开关')
    dev('qf0b', 'breaker_qf', 'QF0B', 'L2 总开关')
    dev('qf0c', 'breaker_qf', 'QF0C', 'L3 总开关')
    dev('bus', 'power_bus', 'WB1', '低压配电母线', {
      conductors: ['L1', 'L2', 'L3', 'N', 'PE'],
    })
    dev('qf1', 'breaker_qf', 'QF1', '加热器断路器')
    dev('qf2', 'breaker_qf', 'QF2', '风机断路器')
    dev('qf3', 'breaker_qf', 'QF3', '照明断路器')
    dev('eh1', 'heater', 'EH1', '加热器')
    dev('fan1', 'fan', 'M1', '排风机')
    dev('hl1', 'indicator_lamp_hl', 'HL1', '运行指示灯')

    wire('l1', '1', 'qf0a', '1', 'L1')
    wire('l2', '1', 'qf0b', '1', 'L2')
    wire('l3', '1', 'qf0c', '1', 'L3')
    wire('qf0a', '2', 'bus', 'L1', 'L1')
    wire('qf0b', '2', 'bus', 'L2', 'L2')
    wire('qf0c', '2', 'bus', 'L3', 'L3')
    wire('n', '1', 'bus', 'N', 'N')
    wire('pe', '1', 'bus', 'PE', 'PE', 'ground')
    wire('bus', 'L1', 'qf1', '1', 'L1-1')
    wire('qf1', '2', 'eh1', '1', 'EH')
    wire('eh1', '2', 'bus', 'N', 'N-1')
    wire('bus', 'L2', 'qf2', '1', 'L2-1')
    wire('qf2', '2', 'fan1', 'L', 'FAN')
    wire('fan1', 'N', 'bus', 'N', 'N-2')
    wire('fan1', 'PE', 'bus', 'PE', 'PE', 'ground')
    wire('bus', 'L3', 'qf3', '1', 'L3-1')
    wire('qf3', '2', 'hl1', 'X1', 'HL')
    wire('hl1', 'X2', 'bus', 'N', 'N-3')
  },
})

/** 7. 变压器馈线（10kV → 0.4kV 单线示意） */
circuits.push({
  id: 'transformer-feeder',
  title: '变压器馈线（高压进线 → 变压器 → 低压电机）',
  domain: 'power-secondary',
  description:
    '10kV 三相进线经高压断路器接变压器 HV 侧，LV 侧经低压断路器接电机，PE 接地。简化单线/三线混合画法，用于检验长链路层级布局。',
  build({ dev, wire }) {
    dev('l1', 'power_flag_l1', 'L1', 'L1 高压进线')
    dev('l2', 'power_flag_l2', 'L2', 'L2 高压进线')
    dev('l3', 'power_flag_l3', 'L3', 'L3 高压进线')
    dev('pe', 'power_flag_pe', 'PE', 'PE 保护地')
    dev('qf1', 'breaker_qf', 'QF1', '高压 L1 断路器')
    dev('qf2', 'breaker_qf', 'QF2', '高压 L2 断路器')
    dev('qf3', 'breaker_qf', 'QF3', '高压 L3 断路器')
    dev('t1', 'power_transformer', 'T1', '配电变压器 10/0.4kV')
    dev('qf4', 'breaker_qf', 'QF4', '低压 L1 断路器')
    dev('qf5', 'breaker_qf', 'QF5', '低压 L2 断路器')
    dev('qf6', 'breaker_qf', 'QF6', '低压 L3 断路器')
    dev('m1', 'motor', 'M1', '低压三相电机')

    wire('l1', '1', 'qf1', '1', 'HV-L1')
    wire('l2', '1', 'qf2', '1', 'HV-L2')
    wire('l3', '1', 'qf3', '1', 'HV-L3')
    wire('qf1', '2', 't1', 'HV_U', 'HV-U')
    wire('qf2', '2', 't1', 'HV_V', 'HV-V')
    wire('qf3', '2', 't1', 'HV_W', 'HV-W')
    wire('t1', 'LV_U', 'qf4', '1', 'LV-U')
    wire('t1', 'LV_V', 'qf5', '1', 'LV-V')
    wire('t1', 'LV_W', 'qf6', '1', 'LV-W')
    wire('qf4', '2', 'm1', 'U', 'U')
    wire('qf5', '2', 'm1', 'V', 'V')
    wire('qf6', '2', 'm1', 'W', 'W')
    wire('m1', 'PE', 'pe', '1', 'PE', 'ground')
  },
})

/** 8. 双电源自动转换（ATS 单线示意） */
circuits.push({
  id: 'ats-changeover',
  title: '双电源自动转换（ATS 单线示意）',
  domain: 'power-secondary',
  description:
    '市电与备用电源各经断路器接入 ATS 的 SOURCE1 / SOURCE2，负载侧经断路器带加热器负载，零线直通。ATS 符号为单线示意，用于检验汇合型拓扑布局。',
  build({ dev, wire }) {
    dev('l1', 'power_flag_l1', 'L1', '市电 L1')
    dev('l1b', 'power_flag_l1', 'L1B', '备用 L1')
    dev('n', 'power_flag_n', 'N', 'N 中性线')
    dev('qf1', 'breaker_qf', 'QF1', '市电进线断路器')
    dev('qf2', 'breaker_qf', 'QF2', '备用进线断路器')
    dev('qf3', 'breaker_qf', 'QF3', '负载出线断路器')
    dev('ats1', 'ats_transfer', 'ATS1', '双电源自动转换开关')
    dev('eh1', 'heater', 'EH1', '重要负载（加热器）')

    wire('l1', '1', 'qf1', '1', 'L1')
    wire('l1b', '1', 'qf2', '1', 'L1B')
    wire('qf1', '2', 'ats1', 'SOURCE1', 'SRC1')
    wire('qf2', '2', 'ats1', 'SOURCE2', 'SRC2')
    wire('ats1', 'LOAD', 'qf3', '1', 'LOAD')
    wire('qf3', '2', 'eh1', '1', 'L')
    wire('eh1', '2', 'n', '1', 'N')
  },
})

/** 9. 24V DC 继电器启保停（含指示灯） */
circuits.push({
  id: 'relay-self-hold',
  title: '24V DC 继电器启保停与运行指示',
  domain: 'power-secondary',
  description:
    '24V 直流经停止按钮、起动按钮驱动中间继电器线圈，常开触点自锁并点亮运行指示灯。低压直流控制回路的常见启保停接线，用于布局测试。',
  build({ dev, wire }) {
    dev('v24', 'power_flag_24v', '+24V', '24V 直流正极')
    dev('v0', 'power_flag_0v', '0V', '24V 直流负极')
    dev('sb1', 'pushbutton_no', 'SB1', '起动按钮')
    dev('sb2', 'pushbutton_nc', 'SB2', '停止按钮')
    dev('k1', 'relay_coil', 'K1', '中间继电器线圈')
    dev('k1aux', 'contact_no', 'K1AUX', 'K1 自锁触点')
    dev('hl1', 'indicator_lamp', 'HL1', '运行指示灯')

    wire('v24', '1', 'sb2', '11', '+24V')
    wire('sb2', '12', 'sb1', '13', '24V-1')
    wire('sb1', '14', 'k1', 'A1', 'K1')
    wire('k1', 'A2', 'v0', '1', '0V')
    wire('sb2', '12', 'k1aux', '13', '24V-1')
    wire('k1aux', '14', 'k1', 'A1', 'K1')
    wire('k1aux', '14', 'hl1', 'X1', 'K1')
    wire('hl1', 'X2', 'v0', '1', '0V')
  },
})

/** 10. PLC 输入/输出接线（混合域 → 横向布局） */
circuits.push({
  id: 'plc-io-wiring',
  title: 'PLC 控制器数字量输入/输出接线（含接近开关）',
  domain: 'hybrid',
  description:
    '开关电源为 PLC、接近开关与按钮供电，IO1 接按钮、IO2 接近开关 NPN 输出，PWM 输出驱动继电器模块线圈再带动指示灯。混合域示例，用于检验横向布局。',
  build({ dev, wire }) {
    dev('l', 'power_flag_l', 'L', 'AC L')
    dev('n', 'power_flag_n', 'N', 'AC N')
    dev('pe', 'power_flag_pe', 'PE', 'PE 保护地')
    dev('ps1', 'power_supply', 'PS1', '24V 开关电源')
    dev('u1', 'mcu_module', 'U1', 'PLC 控制器')
    dev('sb1', 'pushbutton_no', 'SB1', '起动按钮')
    dev('sq1', 'proximity_sensor', 'SQ1', '接近开关')
    dev('ka1', 'relay_module_1co', 'KA1', '继电器输出模块')
    dev('hl1', 'indicator_lamp', 'HL1', '输出指示灯')

    wire('l', '1', 'ps1', 'L', 'L')
    wire('n', '1', 'ps1', 'N', 'N')
    wire('ps1', 'PE', 'pe', '1', 'PE', 'ground')
    wire('ps1', 'V+', 'u1', 'VCC', '+24V', 'power_24v')
    wire('ps1', 'V-', 'u1', 'GND_L', '0V', 'power_gnd')
    wire('ps1', 'V+', 'sb1', '13', '+24V', 'power_24v')
    wire('sb1', '14', 'u1', 'IO1', 'DI1', 'io_signal')
    wire('ps1', 'V+', 'sq1', 'BN', '+24V', 'power_24v')
    wire('ps1', 'V-', 'sq1', 'BU', '0V', 'power_gnd')
    wire('sq1', 'BK', 'u1', 'IO2', 'DI2', 'io_signal')
    wire('u1', 'PWM', 'ka1', 'A1', 'DO1', 'io_signal')
    wire('ka1', 'A2', 'ps1', 'V-', '0V', 'power_gnd')
    wire('u1', 'GND_R', 'ps1', 'V-', '0V', 'power_gnd')
    wire('ka1', '14', 'hl1', 'X1', 'OUT', 'io_signal')
    wire('hl1', 'X2', 'ps1', 'V-', '0V', 'power_gnd')
  },
})

/** 11. 安全继电器急停回路 */
circuits.push({
  id: 'estop-safety-relay',
  title: '急停按钮 + 双通道安全继电器控制回路',
  domain: 'power-secondary',
  description:
    '24V 电源、急停按钮常闭触点、双通道安全继电器（S11/S12、S21/S22）、复位按钮与 13/14 安全输出带动接触器线圈和指示灯。依据常见安全继电器接线图重构，仅作布局测试。',
  build({ dev, wire }) {
    dev('l', 'power_flag_l', 'L', 'AC L')
    dev('n', 'power_flag_n', 'N', 'AC N')
    dev('pe', 'power_flag_pe', 'PE', 'PE 保护地')
    dev('ps1', 'power_supply', 'PS1', '24V 安全电源')
    dev('sb1', 'estop_button', 'SB1', '急停按钮')
    dev('sb2', 'pushbutton_no', 'SB2', '复位按钮')
    dev('ka1', 'safety_relay', 'KA1', '安全继电器')
    dev('km1coil', 'contactor_coil', 'KM1COIL', '安全接触器线圈')
    dev('hl1', 'indicator_lamp', 'HL1', '安全输出指示灯')

    wire('l', '1', 'ps1', 'L', 'L')
    wire('n', '1', 'ps1', 'N', 'N')
    wire('ps1', 'PE', 'pe', '1', 'PE', 'ground')
    wire('ps1', 'V+', 'ka1', 'A1', '+24V', 'power_24v')
    wire('ps1', 'V-', 'ka1', 'A2', '0V', 'power_gnd')
    wire('ps1', 'V+', 'sb1', '1', '+24V', 'power_24v')
    wire('sb1', '2', 'ka1', 'S11', 'CH1', 'safety')
    wire('ka1', 'S12', 'ps1', 'V-', '0V', 'power_gnd')
    wire('ps1', 'V+', 'ka1', 'S21', '+24V', 'power_24v')
    wire('ka1', 'S22', 'ps1', 'V-', '0V', 'power_gnd')
    wire('ps1', 'V+', 'sb2', '13', '+24V', 'power_24v')
    wire('sb2', '14', 'ka1', 'RESET', 'RESET', 'safety')
    wire('ps1', 'V+', 'ka1', '13', '+24V', 'power_24v')
    wire('ka1', '14', 'km1coil', 'A1', 'SAFE', 'safety')
    wire('km1coil', 'A2', 'ps1', 'V-', '0V', 'power_gnd')
    wire('ka1', '14', 'hl1', 'X1', 'SAFE', 'safety')
    wire('hl1', 'X2', 'ps1', 'V-', '0V', 'power_gnd')
  },
})

/** 12. 温控表 + 固态继电器 + PT100 + 加热器 */
circuits.push({
  id: 'temperature-control',
  title: '温控表 + 固态继电器 + PT100 加热回路',
  domain: 'power-secondary',
  description:
    'PT100 接温控表 1/2/3/4 端子，温控表 9/10 输出控制固态继电器，SSR 交流侧串联加热器。常见温控回路重构，用于布局测试。',
  build({ dev, wire }) {
    dev('l', 'power_flag_l', 'L', 'AC L')
    dev('n', 'power_flag_n', 'N', 'AC N')
    dev('pe', 'power_flag_pe', 'PE', 'PE 保护地')
    dev('ps1', 'power_supply', 'PS1', '24V 开关电源')
    dev('u1', 'functional_module', 'U1', '温控表')
    dev('rt1', 'pt100_sensor', 'RT1', 'PT100 温度传感器')
    dev('ssr1', 'solid_state_relay', 'SSR1', '固态继电器')
    dev('eh1', 'heater', 'EH1', '加热器')

    wire('l', '1', 'ps1', 'L', 'L')
    wire('n', '1', 'ps1', 'N', 'N')
    wire('ps1', 'PE', 'pe', '1', 'PE', 'ground')
    wire('ps1', 'V+', 'u1', '1', '+24V', 'power_24v')
    wire('ps1', 'V-', 'u1', '2', '0V', 'power_gnd')
    wire('rt1', '1', 'u1', '3', 'RT+', 'io_signal')
    wire('rt1', '2', 'u1', '4', 'RT-', 'io_signal')
    wire('u1', '9', 'ssr1', '3', 'SSR+', 'io_signal')
    wire('ssr1', '4', 'ps1', 'V-', 'SSR-', 'power_gnd')
    wire('l', '1', 'ssr1', 'T1', 'L', 'ac_power')
    wire('ssr1', 'T2', 'eh1', '1', 'HEAT', 'ac_power')
    wire('eh1', '2', 'n', '1', 'N', 'ac_power')
  },
})

/** 13. 变频器（VFD）接线 */
circuits.push({
  id: 'vfd-wiring',
  title: '变频器主回路与控制端子接线（QF + 变频器 + 电机）',
  domain: 'power-secondary',
  description:
    '三相电源经断路器接变频器 L1/L2/L3，U/V/W 输出接电机；24V 经按钮接 DI 数字量输入、COM 接 0V，PE 接地。常见变频柜接线图重构。',
  build({ dev, wire }) {
    dev('l1', 'power_flag_l1', 'L1', 'L1 相线')
    dev('l2', 'power_flag_l2', 'L2', 'L2 相线')
    dev('l3', 'power_flag_l3', 'L3', 'L3 相线')
    dev('v24', 'power_flag_24v', '+24V', '24V 正极')
    dev('v0', 'power_flag_0v', '0V', '24V 负极')
    dev('pe', 'power_flag_pe', 'PE', 'PE 保护地')
    dev('qf1', 'breaker_qf', 'QF1', 'L1 断路器')
    dev('qf2', 'breaker_qf', 'QF2', 'L2 断路器')
    dev('qf3', 'breaker_qf', 'QF3', 'L3 断路器')
    dev('uf1', 'inverter', 'UF1', '变频器')
    dev('m1', 'motor', 'M1', '变频电机')
    dev('sb1', 'pushbutton_no', 'SB1', '运行按钮')

    wire('l1', '1', 'qf1', '1', 'L1')
    wire('l2', '1', 'qf2', '1', 'L2')
    wire('l3', '1', 'qf3', '1', 'L3')
    wire('qf1', '2', 'uf1', 'L1', 'L1a')
    wire('qf2', '2', 'uf1', 'L2', 'L2a')
    wire('qf3', '2', 'uf1', 'L3', 'L3a')
    wire('uf1', 'U', 'm1', 'U', 'U')
    wire('uf1', 'V', 'm1', 'V', 'V')
    wire('uf1', 'W', 'm1', 'W', 'W')
    wire('m1', 'PE', 'pe', '1', 'PE', 'ground')
    wire('v24', '1', 'sb1', '13', '+24V', 'power_24v')
    wire('sb1', '14', 'uf1', 'DI', 'DI1', 'io_signal')
    wire('uf1', 'COM', 'v0', '1', '0V', 'power_gnd')
  },
})

/** 14. 桥式整流 + 负载（电子） */
circuits.push({
  id: 'bridge-rectifier',
  title: '单相桥式整流电路（四只二极管 + 负载电阻）',
  domain: 'hybrid',
  description:
    '交流输入两端分别接两组二极管，构成四只二极管的桥式整流，直流侧接负载电阻。依据常见桥式整流电路重构，用于布局测试。',
  build({ dev, wire }) {
    dev('ac1', 'power_flag_l', 'AC1', '交流输入 1')
    dev('ac2', 'power_flag_n', 'AC2', '交流输入 2')
    dev('d1', 'diode', 'D1', '整流二极管 1')
    dev('d2', 'diode', 'D2', '整流二极管 2')
    dev('d3', 'diode', 'D3', '整流二极管 3')
    dev('d4', 'diode', 'D4', '整流二极管 4')
    dev('r1', 'resistor', 'R1', '负载电阻')

    wire('ac1', '1', 'd1', 'A', 'AC1', 'ac_power')
    wire('ac1', '1', 'd2', 'K', 'AC1', 'ac_power')
    wire('ac2', '1', 'd3', 'A', 'AC2', 'ac_power')
    wire('ac2', '1', 'd4', 'K', 'AC2', 'ac_power')
    wire('d1', 'K', 'r1', '1', 'DC+', 'dc_control')
    wire('d3', 'K', 'r1', '1', 'DC+', 'dc_control')
    wire('d2', 'A', 'r1', '2', 'DC-', 'dc_control')
    wire('d4', 'A', 'r1', '2', 'DC-', 'dc_control')
  },
})

/** 15. NPN 共射极放大器（电子） */
circuits.push({
  id: 'npn-common-emitter',
  title: 'NPN 三极管共射极放大电路（分压偏置）',
  domain: 'hybrid',
  description:
    '24V 供电经 R1/R2 分压偏置 NPN 三极管基极，RC 集电极负载、RE 发射极电阻，C1/C2 隔直耦合输入输出。依据常见共射放大电路重构，用于布局测试。',
  build({ dev, wire }) {
    dev('vcc', 'power_flag_24v', '+24V', 'VCC 24V')
    dev('gnd', 'power_flag_0v', '0V', 'GND')
    dev('r1', 'resistor', 'R1', '上偏置电阻')
    dev('r2', 'resistor', 'R2', '下偏置电阻')
    dev('rc', 'resistor', 'RC', '集电极电阻')
    dev('re', 'resistor', 'RE', '发射极电阻')
    dev('c1', 'capacitor', 'C1', '输入耦合电容')
    dev('c2', 'capacitor', 'C2', '输出耦合电容')
    dev('q1', 'npn_transistor', 'Q1', 'NPN 三极管')
    dev('in1', 'single_endpoint', 'IN', '信号输入')
    dev('out1', 'single_endpoint', 'OUT', '信号输出')

    wire('vcc', '1', 'rc', '1', 'VCC', 'power_24v')
    wire('vcc', '1', 'r1', '1', 'VCC', 'power_24v')
    wire('rc', '2', 'q1', 'C', 'VC', 'io_signal')
    wire('r1', '2', 'q1', 'B', 'VB', 'io_signal')
    wire('r1', '2', 'r2', '1', 'VB', 'io_signal')
    wire('r2', '2', 'gnd', '1', 'GND', 'power_gnd')
    wire('q1', 'E', 're', '1', 'VE', 'io_signal')
    wire('re', '2', 'gnd', '1', 'GND', 'power_gnd')
    wire('in1', '1', 'c1', '2', 'IN', 'io_signal')
    wire('c1', '1', 'q1', 'B', 'VB', 'io_signal')
    wire('q1', 'C', 'c2', '1', 'VC', 'io_signal')
    wire('c2', '2', 'out1', '1', 'OUT', 'io_signal')
  },
})

/** 16. 机器人控制柜（CAN 总线 + 伺服 + 编码器） */
circuits.push({
  id: 'robot-control-cabinet',
  title: '机器人控制柜 CAN 总线（IPC → CAN HUB → 伺服/终端）',
  domain: 'robotics-harness',
  description:
    '24V 电源为 IPC、伺服驱动器与编码器供电，IPC 的 CAN_H/CAN_L 经 CAN 集线器分两路接伺服与终端电阻，伺服 U/V/W 接无刷电机。机器人控制柜常见接线重构，用于布局测试。',
  build({ dev, wire }) {
    dev('l', 'power_flag_l', 'L', 'AC L')
    dev('n', 'power_flag_n', 'N', 'AC N')
    dev('ps1', 'power_supply', 'PS1', '24V 电源')
    dev('ipc1', 'controller_ipc', 'IPC1', '机器人控制器')
    dev('hub1', 'can_hub', 'HUB1', 'CAN 集线器')
    dev('sd1', 'servo_driver', 'SD1', '伺服驱动器')
    dev('m1', 'bldc_motor', 'M1', '无刷伺服电机')
    dev('enc1', 'encoder_enc', 'ENC1', '编码器')
    dev('ct1', 'can_terminator', 'CT1', 'CAN 终端电阻')

    wire('l', '1', 'ps1', 'L', 'L')
    wire('n', '1', 'ps1', 'N', 'N')
    wire('ps1', 'V+', 'ipc1', 'PWR+', '+24V', 'power_24v')
    wire('ps1', 'V-', 'ipc1', 'PWR-', '0V', 'power_gnd')
    wire('ps1', 'V+', 'sd1', 'DC+', '+24V', 'power_24v')
    wire('ps1', 'V-', 'sd1', 'DC-', '0V', 'power_gnd')
    wire('ps1', 'V+', 'enc1', 'VCC', '+24V', 'power_24v')
    wire('ps1', 'V-', 'enc1', 'GND', '0V', 'power_gnd')
    wire('ipc1', 'CAN_H', 'hub1', 'IN_H', 'CAN_H', 'can_bus')
    wire('ipc1', 'CAN_L', 'hub1', 'IN_L', 'CAN_L', 'can_bus')
    wire('hub1', 'O1_H', 'sd1', 'CAN_H', 'CAN_H', 'can_bus')
    wire('hub1', 'O1_L', 'sd1', 'CAN_L', 'CAN_L', 'can_bus')
    wire('hub1', 'O2_H', 'ct1', 'H', 'CAN_H', 'can_bus')
    wire('hub1', 'O2_L', 'ct1', 'L', 'CAN_L', 'can_bus')
    wire('sd1', 'U', 'm1', 'U', 'U', 'ac_power')
    wire('sd1', 'V', 'm1', 'V', 'V', 'ac_power')
    wire('sd1', 'W', 'm1', 'W', 'W', 'ac_power')
  },
})

/** 17. 交通灯控制（混合域） */
circuits.push({
  id: 'traffic-light',
  title: '交通信号灯控制（PLC 三个输出驱动红黄绿三灯）',
  domain: 'hybrid',
  description:
    '24V 电源给 PLC 供电，IO1/IO2/PWM 三个输出分别驱动红、黄、绿三只指示灯的 X1，灯 X2 回 0V。混合域小型控制示例，用于布局测试。',
  build({ dev, wire }) {
    dev('l', 'power_flag_l', 'L', 'AC L')
    dev('n', 'power_flag_n', 'N', 'AC N')
    dev('pe', 'power_flag_pe', 'PE', 'PE 保护地')
    dev('ps1', 'power_supply', 'PS1', '24V 电源')
    dev('u1', 'mcu_module', 'U1', '交通灯控制器')
    dev('hl1', 'indicator_lamp_hl', 'HL1', '红灯')
    dev('hl2', 'indicator_lamp_hl', 'HL2', '黄灯')
    dev('hl3', 'indicator_lamp_hl', 'HL3', '绿灯')

    wire('l', '1', 'ps1', 'L', 'L')
    wire('n', '1', 'ps1', 'N', 'N')
    wire('ps1', 'PE', 'pe', '1', 'PE', 'ground')
    wire('ps1', 'V+', 'u1', 'VCC', '+24V', 'power_24v')
    wire('ps1', 'V-', 'u1', 'GND_L', '0V', 'power_gnd')
    wire('u1', 'IO1', 'hl1', 'X1', 'RED', 'io_signal')
    wire('u1', 'IO2', 'hl2', 'X1', 'YEL', 'io_signal')
    wire('u1', 'PWM', 'hl3', 'X1', 'GRN', 'io_signal')
    wire('hl1', 'X2', 'ps1', 'V-', '0V', 'power_gnd')
    wire('hl2', 'X2', 'ps1', 'V-', '0V', 'power_gnd')
    wire('hl3', 'X2', 'ps1', 'V-', '0V', 'power_gnd')
  },
})

// ---------------------------------------------------------------------------

function layoutSeed(doc) {
  // A readable default grid before ELK auto layout runs (the editor re-lays out
  // on demand; seeds only keep raw JSON import from stacking everything at 0,0).
  const perRow = 6
  const gapX = 190
  const gapY = 180
  doc.devices.forEach((d, i) => {
    d.x = 80 + (i % perRow) * gapX
    d.y = 60 + Math.floor(i / perRow) * gapY
  })
  for (const bus of doc.powerBuses ?? []) {
    const idx = doc.devices.findIndex((d) => d.id === bus.id)
    const d = doc.devices[idx]
    if (d) {
      bus.x = d.x
      bus.y = d.y
    }
  }
  for (const w of doc.wires) delete w.manualRoute
}

const summary = []
let failed = false
for (const spec of circuits) {
  const b = builder(spec)
  spec.build(b)
  deriveNets(b.doc)
  layoutSeed(b.doc)
  const result = validateDocument(b.doc)
  if (!result.valid) {
    failed = true
    console.error(`✗ ${spec.id}: ${result.issues.map((i) => `${i.path}: ${i.message}`).join('; ')}`)
    continue
  }
  const file = resolve(OUT_DIR, `${spec.id}.elecanvs.json`)
  writeFileSync(file, JSON.stringify(b.doc, null, 2) + '\n')
  summary.push({
    id: spec.id,
    devices: b.doc.devices.length,
    wires: b.doc.wires.length,
    nets: b.doc.nets.length,
  })
  console.log(
    `✓ ${spec.id}: ${b.doc.devices.length} devices, ${b.doc.wires.length} wires, ${b.doc.nets.length} nets`,
  )
}
if (failed) process.exitCode = 1
console.log(`\n${summary.length} circuits → ${OUT_DIR}`)
