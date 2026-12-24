import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const outPath = join(root, 'examples', 'ld-b10-field-wiring.json')

const HEADER_H = 24
const PAD_B = 10

const makePort = (id, label, side, offset, electricalType = 'generic', extra = {}) => ({
  id,
  label,
  side,
  offset: Number(offset.toFixed(5)),
  electricalType,
  ...extra,
})

function terminalStrip(id, tag, count, x, y, width, height, orientation = 'vertical', extra = {}) {
  const ports =
    orientation === 'vertical'
      ? Array.from({ length: count }, (_, index) => {
          const number = index + 1
          const rowH = (height - HEADER_H - PAD_B) / count
          const offset = (HEADER_H + (index + 0.5) * rowH) / height
          return [
            makePort(`${number}L`, String(number), 'left', offset, 'terminal', {
              pinNumber: String(number),
              terminalKind: 'feed_through',
              terminalSide: 'internal',
              optional: true,
            }),
            makePort(`${number}R`, String(number), 'right', offset, 'terminal', {
              pinNumber: String(number),
              terminalKind: 'feed_through',
              terminalSide: 'external',
              optional: true,
            }),
          ]
        }).flat()
      : Array.from({ length: count }, (_, index) => {
          const number = index + 1
          const headerW = 28
          const padR = 10
          const colW = (width - headerW - padR) / count
          const offset = (headerW + (index + 0.5) * colW) / width
          return [
            makePort(`${number}L`, String(number), 'top', offset, 'terminal', {
              pinNumber: String(number),
              terminalKind: 'feed_through',
              terminalSide: 'internal',
              optional: true,
            }),
            makePort(`${number}R`, String(number), 'bottom', offset, 'terminal', {
              pinNumber: String(number),
              terminalKind: 'feed_through',
              terminalSide: 'external',
              optional: true,
            }),
          ]
        }).flat()

  return {
    id,
    tag,
    symbolId: 'terminal_strip',
    name: `${tag} 端子排`,
    category: '柜内通用图元',
    location: '柜内',
    spec: extra.spec ?? `UK-2.5N ${count} 位直通端子`,
    x,
    y,
    width,
    height,
    ports,
    bridges: extra.bridges ?? [],
    itemKind: 'electrical',
    meta: {
      term_orientation: orientation,
      term_unitCount: count,
      term_inCount: 1,
      term_outCount: 1,
      term_style: 'monochrome',
      ...(extra.meta ?? {}),
    },
  }
}

const baseDevice = (id, tag, symbolId, name, x, y, width, height, ports, spec, extra = {}) => ({
  id,
  tag,
  symbolId,
  name,
  category: extra.category ?? '端子接线图',
  location: extra.location ?? '柜内',
  spec,
  x,
  y,
  width,
  height,
  ports,
  itemKind: extra.itemKind ?? 'electrical',
  ...(extra.bridges ? { bridges: extra.bridges } : {}),
  ...(extra.meta ? { meta: extra.meta } : {}),
})

const pointOnDevice = (device, portId) => {
  const port = device.ports.find((item) => item.id === portId)
  if (!port) throw new Error(`Unknown port ${device.id}.${portId}`)
  if (port.side === 'left') return { x: device.x, y: device.y + device.height * port.offset }
  if (port.side === 'right') return { x: device.x + device.width, y: device.y + device.height * port.offset }
  if (port.side === 'top') return { x: device.x + device.width * port.offset, y: device.y }
  return { x: device.x + device.width * port.offset, y: device.y + device.height }
}

const jp3 = terminalStrip('jp3', 'JP3', 18, 260, 120, 90, 720, 'vertical', {
  spec: 'PT 温控器端子排 18 位',
})
const i1 = terminalStrip('i1', 'I1', 45, 760, 120, 100, 1384, 'vertical', {
  spec: '用户接线端子排 45 位',
})
const jp4 = terminalStrip('jp4', 'JP4', 18, 260, 840, 90, 720, 'vertical', {
  spec: 'PT 测量与传感端子排 18 位',
})
const jp7 = terminalStrip('jp7', 'JP7', 9, 500, 840, 90, 340, 'vertical', {
  spec: '25 芯传感电缆端子排 9 位',
})
const jp8 = terminalStrip('jp8', 'JP8', 9, 500, 1200, 90, 340, 'vertical', {
  spec: '行程开关端子排 9 位',
})
const i2 = terminalStrip('i2', 'I2', 4, 1500, 1040, 260, 90, 'horizontal', {
  spec: '4 位预留端子',
  bridges: [
    { fromPortId: '1L', toPortId: '2L', label: '短接', kind: 'jumper' },
    { fromPortId: '3L', toPortId: '4L', label: '短接', kind: 'jumper' },
  ],
})

const internalPairs = [
  ['sw-power', '电源开关', 'tw_power_switch', 'PT 电源开关', 1, 2, 'ac_phase', 'AC220V 10A'],
  ['fu-fan', '风机 10A', 'fuse_fu', '风机 10A 熔断器', 3, 4, 'generic', 'RT18-32 10A'],
  ['xf-fan-remote', '风机远传 Ob', 'tw_fan_remote', '风机运行远传触点', 5, 6, 'contact_no', '干接点'],
  ['k-alarm-1', '报警 AL1', 'tw_relay_contact', '超温报警继电器一', 7, 8, 'contact_no', '干接点'],
  ['k-alarm-2', '报警 AL2', 'tw_relay_contact', '超温报警继电器二', 9, 10, 'contact_no', '干接点'],
  ['k-fault', '故障 Er', 'tw_relay_contact', '故障继电器触点', 11, 12, 'contact_no', '干接点'],
  ['k-trip-1', '跳闸 AH1', 'tw_overtemp_switch', '超温跳闸触点一', 13, 14, 'contact_nc', '常闭触点'],
  ['k-trip-2', '跳闸 AH2', 'tw_overtemp_switch', '超温跳闸触点二', 15, 16, 'contact_nc', '常闭触点'],
  ['ha-buzzer', '+5V 内部蜂鸣器', 'tw_buzzer', '内部蜂鸣器', 17, 18, 'power_pos', 'DC5V'],
]

const internalDevices = internalPairs.map(([id, tag, symbolId, name, n1, n2, electricalType, spec]) => {
  const y1 = pointOnDevice(jp3, `${n1}L`).y
  const y2 = pointOnDevice(jp3, `${n2}L`).y
  const height = 60
  const y = (y1 + y2) / 2 - height / 2
  return baseDevice(id, tag, symbolId, name, 50, y, 170, height, [
    makePort('1', '1', 'right', (y1 - y) / height, electricalType, n1 === 17 ? { voltage: 'DC5V' } : {}),
    makePort('2', '2', 'right', (y2 - y) / height, electricalType, n2 === 18 ? { voltage: 'DC5V' } : {}),
  ], spec, { location: '柜内' })
})

const ptOutputYs = Array.from({ length: 12 }, (_, index) => pointOnDevice(jp4, `${index + 1}L`).y)
const ptOutput = baseDevice('pt-output', 'PT 测量输出', 'functional_module', 'PT 测量与输出端子', 40, ptOutputYs[0] - 15, 180, ptOutputYs.at(-1) - ptOutputYs[0] + 30, [
  ...ptOutputYs.map((y, index) => makePort(String(index + 1), String(index + 1), 'right', (y - (ptOutputYs[0] - 15)) / (ptOutputYs.at(-1) - ptOutputYs[0] + 30), index < 4 ? 'signal_io' : 'generic', { optional: true })),
], 'PT 温控器测量与输出', { location: '柜内' })

const acInletY1 = pointOnDevice(i1, '1R').y
const acInletY4 = pointOnDevice(i1, '4R').y
const acInlet = baseDevice('ac-inlet', '220VAC', 'tw_ac_inlet', '220VAC 电源入口', 980, acInletY1 - 15, 280, acInletY4 - acInletY1 + 30, [
  makePort('N', 'N', 'left', (acInletY1 - (acInletY1 - 15)) / (acInletY4 - acInletY1 + 30), 'ac_neutral', { voltage: 'AC220V' }),
  makePort('L', 'L', 'left', (acInletY4 - (acInletY1 - 15)) / (acInletY4 - acInletY1 + 30), 'ac_phase', { voltage: 'AC220V' }),
], 'AC220V 50Hz', { location: '柜外' })

const externalPairs = [
  ['hl-fan', '风机指示灯', 'indicator_lamp', '风机指示灯', 7, 8, 'AC220V'],
  ['ha-alarm-1', '超温报警器一', 'buzzer', '超温报警器一', 9, 10, 'DC5V'],
  ['ha-alarm-2', '超温报警器二', 'buzzer', '超温报警器二', 11, 12, 'DC5V'],
  ['hl-fault', '故障指示灯', 'indicator_lamp', '故障指示灯', 13, 14, 'DC5V'],
  ['k-trip-coil-1', '超温跳闸线圈一', 'coil', '超温跳闸线圈一', 15, 16, 'DC5V'],
  ['k-trip-coil-2', '超温跳闸线圈二', 'coil', '超温跳闸线圈二', 17, 18, 'DC5V'],
  ['sq-door', '门触点', 'tw_door_contact', '门触点', 19, 20, '干接点'],
]

const externalDevices = externalPairs.map(([id, tag, symbolId, name, n1, n2, spec]) => {
  const y1 = pointOnDevice(i1, `${n1}R`).y
  const y2 = pointOnDevice(i1, `${n2}R`).y
  const height = 60
  const y = (y1 + y2) / 2 - height / 2
  return baseDevice(id, tag, symbolId, name, 980, y, 280, height, [
    makePort('1', '1', 'left', (y1 - y) / height, spec === '干接点' ? 'contact_no' : 'generic'),
    makePort('2', '2', 'left', (y2 - y) / height, spec === '干接点' ? 'contact_no' : 'generic'),
  ], spec, { location: '柜外' })
})

const prewarningY1 = pointOnDevice(i1, '23R').y
const prewarningY2 = pointOnDevice(i1, '24R').y
const prewarning = baseDevice('prewarning', '预警端子', 'functional_module', '预警端子', 980, (prewarningY1 + prewarningY2) / 2 - 30, 280, 60, [
  makePort('1', '1', 'left', (prewarningY1 - ((prewarningY1 + prewarningY2) / 2 - 30)) / 60, 'signal_io'),
  makePort('2', '2', 'left', (prewarningY2 - ((prewarningY1 + prewarningY2) / 2 - 30)) / 60, 'signal_io'),
], '用户预警接口', { location: '柜外' })

const analogLabels = ['A+', 'A-', 'B+', 'B-', 'C+', 'C-', 'A+', 'B-']
const analogYs = Array.from({ length: 8 }, (_, index) => pointOnDevice(i1, `${25 + index}R`).y)
const analogY = analogYs[0] - 15
const analogH = analogYs.at(-1) - analogYs[0] + 30
const analogOutput = baseDevice('analog-output', '4–20mA 输出', 'functional_module', '4–20mA 电流输出', 980, analogY, 280, analogH, [
  ...analogYs.map((y, index) => makePort(`IN${index + 1}`, analogLabels[index], 'left', (y - analogY) / analogH, 'signal_io')),
  makePort('A401', 'A401', 'right', 0.35, 'ct_s1'),
  makePort('A402', 'A402', 'right', 0.65, 'ct_s2'),
], '4–20mA 电流输出', { location: '柜外' })

const sensorYs = Array.from({ length: 13 }, (_, index) => pointOnDevice(i1, `${33 + index}R`).y)
const sensorY = sensorYs[0] - 15
const sensorH = sensorYs.at(-1) - sensorYs[0] + 30
const sensorCable = baseDevice('sensor-cable', '25芯传感电缆', 'functional_module', '25 芯传感电缆总成', 980, sensorY, 280, sensorH, [
  ...sensorYs.map((y, index) => makePort(String(index + 1), String(index + 1), 'left', (y - sensorY) / sensorH, 'signal_io')),
], '25 芯传感电缆总成', { location: '柜外' })

const ks = baseDevice('ks', 'KS', 'functional_module', '加热除湿器 KS', 1500, 160, 260, 260, [
  makePort('1', '1', 'left', (220 - 160) / 260, 'power_pos', { voltage: 'AC220V' }),
  makePort('2', '2', 'left', (260 - 160) / 260, 'power_neg', { voltage: 'AC220V' }),
  makePort('EH1', 'EH1', 'right', 0.3, 'generic', { optional: true }),
  makePort('EH2', 'EH2', 'right', 0.7, 'generic', { optional: true }),
], 'KS-3-2H AC220V', { location: '柜外' })

const fu1 = baseDevice('fu1', 'FU1', 'fuse_fu', '加热回路熔断器', 1350, 245, 80, 50, [
  makePort('1', '1', 'left', 0.5, 'generic'),
  makePort('2', '2', 'right', 0.5, 'generic'),
], 'RT18-32/2A', { location: '柜外' })

const gsn = baseDevice('gsn', 'GSN', 'functional_module', '带电显示器 GSN', 1500, 450, 260, 320, [
  makePort('DOT', '点', 'left', (500 - 450) / 320, 'signal_io'),
  makePort('N', 'N', 'left', (540 - 450) / 320, 'ac_neutral', { voltage: 'AC220V' }),
  makePort('PE', '接', 'left', (580 - 450) / 320, 'ground', { optional: true }),
  makePort('L', 'L', 'left', (620 - 450) / 320, 'ac_phase', { voltage: 'AC220V', optional: true }),
  makePort('B', 'B', 'left', (660 - 450) / 320, 'generic', { optional: true }),
  makePort('A', 'A', 'left', (700 - 450) / 320, 'generic', { optional: true }),
  makePort('C', 'C', 'left', (740 - 450) / 320, 'generic', { optional: true }),
], 'DXNS3-2-10A/AC220V', { location: '柜外' })

const fu2 = baseDevice('fu2', 'FU2', 'fuse_fu', '显示回路熔断器', 1350, 515, 80, 50, [
  makePort('1', '1', 'left', 0.5, 'generic'),
  makePort('2', '2', 'right', 0.5, 'generic'),
], 'RT18-32/2A', { location: '柜外' })

const ct = baseDevice('ct-1', '1TAa', 'ct_secondary', '10P20 电流互感器', 1500, 820, 260, 180, [
  makePort('P1', 'P1', 'left', 0.25, 'ct_s1'),
  makePort('P2', 'P2', 'left', 0.75, 'ct_s2'),
  makePort('S1', 'S1', 'right', 0.25, 'ct_s1'),
  makePort('S2', 'S2', 'right', 0.75, 'ct_s2'),
], 'LMZJ-0.5·10P20', { location: '柜外' })

const limitSwitches = Array.from({ length: 4 }, (_, index) => {
  const x = 980 + index * 120
  return baseDevice(`sq-${index + 1}`, `SQ${index + 1}`, 'limit_switch', `行程开关 SQ${index + 1}`, x, 1580, 90, 70, [
    makePort('11', '11', 'left', 0.3, 'contact_nc'),
    makePort('12', '12', 'left', 0.7, 'contact_nc'),
  ], 'ME8108', { location: '柜外' })
})

const comTerminal = baseDevice('com', 'COM', 'terminal_block', '行程开关公共端', 980, 1680, 140, 50, [
  makePort('1', '1', 'left', 0.5, 'terminal'),
], 'URTK/S', { location: '柜外' })

const bomRows = [
  'SQ1–SQ4　行程开关　ME8108　×4',
  '1TAa　零序电流互感器　LMZJ-0.5·10P20　×1',
  'X1　接线端子　URTK/S　×1',
  'SAK　扁弹簧接线端子　SAK 2.5EN　×45',
  'GSN　带电显示器　DXNS3-2-10A/AC220V　×1',
  'FU1/FU2　熔断器　RT18-32/2A　×2',
  'KS　温控器　KS-3-2H AC220V　×1',
  'PT　温控器　LD-B10-220EF　×1',
].map((label, index) => baseDevice(`bom-row-${index + 1}`, label, 'group_box', label, 1400, 1230 + index * 42, 680, 34, [], 'BOM', {
  itemKind: 'annotation',
  location: '资料',
  meta: { label, color: '#475569', description: '参考器件清单' },
}))

const devices = [
  jp3,
  i1,
  jp4,
  jp7,
  jp8,
  i2,
  ...internalDevices,
  ptOutput,
  acInlet,
  ...externalDevices,
  prewarning,
  analogOutput,
  sensorCable,
  ks,
  fu1,
  gsn,
  fu2,
  ct,
  ...limitSwitches,
  comTerminal,
  ...bomRows,
]

const byId = new Map(devices.map((device) => [device.id, device]))
const portPoint = (deviceId, portId) => pointOnDevice(byId.get(deviceId), portId)

const wires = []
const addWire = (id, label, source, target, signalType = 'generic', voltage, options = {}) => {
  const from = portPoint(...source)
  const to = portPoint(...target)
  let vertices = options.vertices
  if (!vertices) {
    if (options.midX !== undefined && Math.abs(from.y - to.y) > 0.5) {
      vertices = [{ x: options.midX, y: from.y }, { x: options.midX, y: to.y }]
    } else if (options.midY !== undefined && Math.abs(from.x - to.x) > 0.5) {
      vertices = [{ x: from.x, y: options.midY }, { x: to.x, y: options.midY }]
    } else if (Math.abs(from.x - to.x) > 0.5 && Math.abs(from.y - to.y) > 0.5) {
      vertices = [{ x: to.x, y: from.y }]
    } else {
      vertices = []
    }
  }
  wires.push({
    id,
    label,
    source: { deviceId: source[0], portId: source[1] },
    target: { deviceId: target[0], portId: target[1] },
    signalType,
    ...(voltage ? { voltage } : {}),
    gauge: options.gauge ?? '0.75mm²',
    color: '#111827',
    routeMode: 'orth',
    manualRoute: true,
    vertices,
    labelPosition: { distance: 0.5, offset: options.labelOffset ?? -8 },
  })
}

// PT 内部设备到 JP3。
internalDevices.forEach((device, index) => {
  const pair = internalPairs[index]
  addWire(`w-jp3-${pair[4]}-${pair[5]}`, `${pair[4]}/${pair[5]}`, [device.id, '1'], ['jp3', `${pair[4]}L`], pair[6] === 'ac_phase' ? 'ac_power' : 'generic', pair[6] === 'power_pos' ? 'DC5V' : undefined)
  addWire(`w-jp3-${pair[5]}-${pair[4]}`, `${pair[5]}/${pair[4]}`, [device.id, '2'], ['jp3', `${pair[5]}L`], pair[6] === 'ac_phase' ? 'ac_power' : 'generic', pair[6] === 'power_pos' ? 'DC5V' : undefined)
})

// JP3 到 I1：101–116。
const jp3ToI1Labels = ['101', '102', 'N', 'L1', '103', '104', '105', '106', '107', '108', '109', '110', '111', '112', '113', '114', '115', '116']
for (let number = 1; number <= 18; number += 1) {
  addWire(`w-jp3-i1-${number}`, jp3ToI1Labels[number - 1], ['jp3', `${number}R`], ['i1', `${number}L`], number <= 4 ? 'ac_power' : 'generic', number <= 4 ? 'AC220V' : undefined, { midX: 600 })
}

// PT 测量输出到 JP4 前 12 位。
for (let number = 1; number <= 12; number += 1) {
  const label = number >= 5 && number <= 12 ? analogLabels[number - 5] : `PT-${number}`
  addWire(`w-pt-jp4-${number}`, label, ['pt-output', String(number)], ['jp4', `${number}L`], number >= 5 && number <= 12 ? 'io_signal' : 'generic')
}

// JP4 到 I1：1–4 → 19–22，5–18 → 25–38。
const jp4Targets = [19, 20, 21, 22, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38]
for (let number = 1; number <= 18; number += 1) {
  const label = number >= 5 ? String(112 + number) : `JP4-${number}`
  addWire(`w-jp4-i1-${number}`, label, ['jp4', `${number}R`], ['i1', `${jp4Targets[number - 1]}L`], number >= 5 && number <= 12 ? 'io_signal' : 'generic', undefined, { midX: 650 })
}

// JP4 后 6 位到 JP7 前 6 位。
for (let index = 0; index < 6; index += 1) {
  addWire(`w-jp4-jp7-${index + 1}`, `JP7-${index + 1}`, ['jp4', `${13 + index}L`], ['jp7', `${index + 1}L`], 'io_signal', undefined, { midX: 400 })
}

// JP7 前 7 位到 I1 39–45。
for (let number = 1; number <= 7; number += 1) {
  addWire(`w-jp7-i1-${number}`, String(124 + number), ['jp7', `${number}R`], ['i1', `${38 + number}L`], 'io_signal', undefined, { midX: 680 })
}

// JP7 后 2 位转接 JP8 前 2 位。
addWire('w-jp7-jp8-1', 'JP8-1', ['jp7', '8R'], ['jp8', '1L'], 'generic', undefined, { midX: 650 })
addWire('w-jp7-jp8-2', 'JP8-2', ['jp7', '9R'], ['jp8', '2L'], 'generic', undefined, { midX: 650 })

// I1 到柜外设备。
addWire('w-ac-n', 'N', ['i1', '1R'], ['ac-inlet', 'N'], 'ac_power', 'AC220V')
addWire('w-ac-l', 'L', ['i1', '4R'], ['ac-inlet', 'L'], 'ac_power', 'AC220V')
externalDevices.forEach((device, index) => {
  const pair = externalPairs[index]
  addWire(`w-i1-${device.id}-1`, pair[4] <= 20 ? '电源' : '1', ['i1', `${pair[4]}R`], [device.id, '1'], 'generic', pair[6])
  addWire(`w-i1-${device.id}-2`, pair[4] <= 20 ? '信号' : '2', ['i1', `${pair[5]}R`], [device.id, '2'], 'generic', pair[6])
})
addWire('w-i1-prewarning-1', '预警', ['i1', '23R'], ['prewarning', '1'], 'io_signal')
addWire('w-i1-prewarning-2', '预警', ['i1', '24R'], ['prewarning', '2'], 'io_signal')
analogYs.forEach((_, index) => {
  addWire(`w-i1-analog-${index + 1}`, analogLabels[index], ['i1', `${25 + index}R`], ['analog-output', `IN${index + 1}`], 'io_signal', '4–20mA')
})
sensorYs.forEach((_, index) => {
  addWire(`w-i1-sensor-${index + 1}`, String(index + 1), ['i1', `${33 + index}R`], ['sensor-cable', String(index + 1)], 'io_signal')
})

// KS 加热除湿回路。
addWire('w-i1-ks-1', '至 KS:1', ['i1', '2R'], ['ks', '1'], 'ac_power', 'AC220V', {
  vertices: [
    { x: 900, y: portPoint('i1', '2R').y },
    { x: 900, y: 100 },
    { x: 1380, y: 100 },
    { x: 1380, y: 220 },
  ],
})
addWire('w-i1-fu1', '至 FU1:1', ['i1', '5R'], ['fu1', '1'], 'ac_power', 'AC220V', { midX: 1300 })
addWire('w-fu1-ks', 'FU1:2', ['fu1', '2'], ['ks', '2'], 'ac_power', 'AC220V')

// GSN 带电显示回路。
addWire('w-i1-gsn-n', '至 GSN:N', ['i1', '3R'], ['gsn', 'N'], 'ac_power', 'AC220V', {
  vertices: [
    { x: 920, y: portPoint('i1', '3R').y },
    { x: 920, y: 110 },
    { x: 1420, y: 110 },
    { x: 1420, y: 540 },
  ],
})
addWire('w-i1-fu2', '至 FU2:1', ['i1', '6R'], ['fu2', '1'], 'ac_power', 'AC220V', { midX: 1300 })
addWire('w-fu2-gsn', 'FU2:2', ['fu2', '2'], ['gsn', 'DOT'], 'ac_power', 'AC220V')

// 电流互感器到 4–20mA 输出。
addWire('w-ct-a401', 'A401', ['ct-1', 'S1'], ['analog-output', 'A401'], 'ct_current', '4–20mA', { midX: 1350 })
addWire('w-ct-a402', 'A402', ['ct-1', 'S2'], ['analog-output', 'A402'], 'ct_current', '4–20mA', { midX: 1350 })

// JP8 到行程开关。
limitSwitches.forEach((device, index) => {
  const n1 = 1 + index * 2
  const n2 = n1 + 1
  addWire(`w-jp8-${device.id}-1`, `SQ${index + 1}:11`, ['jp8', `${n1}R`], [device.id, '11'], 'generic', undefined, { midX: 800 })
  addWire(`w-jp8-${device.id}-2`, `SQ${index + 1}:12`, ['jp8', `${n2}R`], [device.id, '12'], 'generic', undefined, { midX: 820 })
})
addWire('w-jp8-com', 'COM', ['jp8', '9R'], ['com', '1'], 'generic', undefined, { midX: 850 })

const document = {
  schemaVersion: '0.1.0',
  id: 'ld-b10-220ef-field-wiring',
  title: '12.1 LD-B10-220D、220E、220F、220EF 型端子接线图（现场复现）',
  domain: 'hybrid',
  standard: 'GB/T 4728',
  metadata: {
    author: 'elecanvs',
    project: 'LD-B10 系列控制器',
    projectCode: '20-GT-28694-12',
    revision: 'A',
    revisionNumber: 1,
    changeSummary: '依据现场图纸复现垂直端子排、柜内/柜外分区与辅助回路',
    standardProfile: 'GB/T 4728 / IEC 60617',
    updatedAt: new Date().toISOString(),
    description: 'JP3/I1/JP4/JP7/JP8 垂直端子排、PT 内部回路、用户接线区及 KS/GSN/CT 辅助回路。',
  },
  sheets: [
    {
      id: 'sheet-1',
      name: '端子接线图',
      folioNumber: '12.1',
      description: 'LD-B10-220EF 现场端子接线图复现',
    },
  ],
  devices,
  groups: [
    {
      id: 'title-frame',
      label: '12.1 LD-B10-220D、220E、220F、220EF 型端子接线图',
      description: '20-GT-28694-12',
      x: 20,
      y: 20,
      width: 2110,
      height: 60,
      color: '#111827',
      zIndex: 0,
    },
    {
      id: 'pt-zone',
      label: '温控器 PT / 柜内内部接线',
      x: 30,
      y: 100,
      width: 340,
      height: 780,
      color: '#6b7280',
      zIndex: 0,
    },
    {
      id: 'user-zone',
      label: '用户接线区（虚线框内为用户接线区）',
      x: 730,
      y: 100,
      width: 560,
      height: 1480,
      color: '#6b7280',
      zIndex: 0,
    },
    {
      id: 'sensor-zone',
      label: '第二芯传感电缆区 / 4–20mA 输出',
      x: 30,
      y: 820,
      width: 580,
      height: 760,
      color: '#6b7280',
      zIndex: 0,
    },
    {
      id: 'aux-zone',
      label: '辅助回路 / 加热除湿 / 带电显示 / 电流互感',
      x: 1380,
      y: 100,
      width: 730,
      height: 1060,
      color: '#6b7280',
      zIndex: 0,
    },
    {
      id: 'bom-zone',
      label: 'BOM / 参考器件清单',
      x: 1380,
      y: 1180,
      width: 730,
      height: 390,
      color: '#6b7280',
      zIndex: 0,
    },
    {
      id: 'note-frame',
      label: '注：虚线框内为用户接线区；实际型号与端子定义以设备铭牌为准。I2 为预留端子，用户外引时可将短接线解除。',
      x: 30,
      y: 1600,
      width: 1300,
      height: 70,
      color: '#9ca3af',
      zIndex: 0,
    },
  ],
  references: [],
  powerBuses: [],
  nets: [],
  wires,
  harnesses: [
    {
      id: 'harness-sensor-25',
      tag: '25芯传感电缆总成',
      cableType: '25 芯传感电缆',
      shielded: true,
      wireIds: wires.filter((wire) => wire.id.startsWith('w-jp7-i1-') || wire.id.startsWith('w-i1-sensor-')).map((wire) => wire.id),
      notes: '第二芯传感电缆区',
    },
  ],
}

mkdirSync(dirname(outPath), { recursive: true })
writeFileSync(outPath, `${JSON.stringify(document, null, 2)}\n`, 'utf8')
console.log(`Wrote ${outPath}`)
console.log(`devices=${devices.length} wires=${wires.length} groups=${document.groups.length}`)

const { validateDocument } = await import('../packages/ir/dist/index.js')
const validation = validateDocument(document)
if (!validation.valid) {
  console.error(JSON.stringify(validation.issues, null, 2))
  process.exitCode = 1
} else {
  console.log('validation=passed')
}
