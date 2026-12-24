import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const outPath = join(root, 'examples', 'ld-b10-terminal-wiring.json')

const terminalPort = (number, side, offset, electricalType = 'terminal') => ({
  id: `${number}${side === 'top' ? 'L' : 'R'}`,
  label: String(number),
  pinNumber: String(number),
  side,
  offset,
  electricalType,
  terminalKind: 'feed_through',
  terminalSide: side === 'top' ? 'internal' : 'external',
})

function terminalStrip(id, tag, numbers, x, y, width = 560, height = 90) {
  const headerW = 28
  const padR = 10
  const colW = (width - headerW - padR) / numbers.length
  const ports = numbers.flatMap((number, index) => {
    const offset = (headerW + (index + 0.5) * colW) / width
    return [terminalPort(number, 'top', offset), terminalPort(number, 'bottom', offset)]
  })
  return {
    id,
    tag,
    symbolId: 'terminal_strip',
    name: `${tag} 端子排`,
    category: '柜内通用图元',
    location: '柜内',
    spec: 'UK-2.5N 直通端子',
    x,
    y,
    width,
    height,
    ports,
    bridges: [],
    itemKind: 'electrical',
    meta: {
      term_orientation: 'horizontal',
      term_unitCount: numbers.length,
      term_style: 'monochrome',
    },
  }
}

const baseDevice = (id, tag, symbolId, name, x, y, width, height, ports, spec, extra = {}) => ({
  id,
  tag,
  symbolId,
  name,
  category: '端子接线图',
  location: '柜内',
  spec,
  x,
  y,
  width,
  height,
  ports,
  itemKind: 'electrical',
  ...extra,
})

const jp4 = terminalStrip('jp4', 'JP4', [18, 17, 16, 15, 14, 13, 12, 11, 10], 60, 330)
const jp3 = terminalStrip('jp3', 'JP3', [9, 8, 7, 6, 5, 4, 3, 2, 1], 620, 330)

const devices = [
  jp4,
  jp3,
  baseDevice('sq-door', '门触点', 'tw_door_contact', '门触点', 90, 165, 80, 70, [
    { id: '1', label: '1', side: 'top', offset: 0.5, electricalType: 'contact_no' },
    { id: '2', label: '2', side: 'bottom', offset: 0.5, electricalType: 'contact_no' },
  ], '门禁联动常开触点'),
  baseDevice('st-overtemp-1', '超温跳闸线圈一', 'tw_overtemp_switch', '超温跳闸开关一', 210, 155, 90, 70, [
    { id: '21', label: '21', side: 'top', offset: 0.5, electricalType: 'contact_nc' },
    { id: '22', label: '22', side: 'bottom', offset: 0.5, electricalType: 'contact_nc' },
  ], '超温跳闸常闭触点'),
  baseDevice('st-overtemp-2', '超温跳闸线圈二', 'tw_overtemp_switch', '超温跳闸开关二', 330, 155, 90, 70, [
    { id: '21', label: '21', side: 'top', offset: 0.5, electricalType: 'contact_nc' },
    { id: '22', label: '22', side: 'bottom', offset: 0.5, electricalType: 'contact_nc' },
  ], '超温跳闸常闭触点'),
  baseDevice('k-fault', '故障继电器', 'tw_relay_contact', '故障继电器触点', 450, 155, 90, 70, [
    { id: '13', label: '13', side: 'top', offset: 0.5, electricalType: 'contact_no' },
    { id: '14', label: '14', side: 'bottom', offset: 0.5, electricalType: 'contact_no' },
  ], '故障干接点'),
  baseDevice('k-alarm', '报警继电器', 'tw_relay_contact', '报警继电器触点', 570, 155, 90, 70, [
    { id: '13', label: '13', side: 'top', offset: 0.5, electricalType: 'contact_no' },
    { id: '14', label: '14', side: 'bottom', offset: 0.5, electricalType: 'contact_no' },
  ], '报警干接点'),
  baseDevice('xf-fan-remote', '风机远传信号', 'tw_fan_remote', '风机运行远传触点', 690, 155, 90, 70, [
    { id: '13', label: '13', side: 'top', offset: 0.5, electricalType: 'signal_io' },
    { id: '14', label: '14', side: 'bottom', offset: 0.5, electricalType: 'signal_io' },
  ], '风机运行干接点'),
  baseDevice('k-fan-control', '风机控制', 'tw_relay_contact', '风机控制继电器触点', 810, 155, 90, 70, [
    { id: '13', label: '13', side: 'top', offset: 0.5, electricalType: 'contact_no' },
    { id: '14', label: '14', side: 'bottom', offset: 0.5, electricalType: 'contact_no' },
  ], '风机控制干接点'),
  baseDevice('ha-buzzer', '内部蜂鸣器', 'tw_buzzer', '内部蜂鸣器', 140, 520, 80, 70, [
    { id: '1', label: '+', side: 'top', offset: 0.5, electricalType: 'power_pos', voltage: 'DC24V' },
    { id: '2', label: '-', side: 'bottom', offset: 0.5, electricalType: 'power_neg', voltage: 'DC24V', optional: true },
  ], 'DC24V 85dB', { location: '柜外' }),
  baseDevice('sb-trip-1', '跳闸一', 'pushbutton_no', '超温跳闸按钮一', 210, 520, 88, 76, [
    { id: '13', label: '13', side: 'left', offset: 48 / 76, electricalType: 'contact_no' },
    { id: '14', label: '14', side: 'right', offset: 48 / 76, electricalType: 'contact_no' },
  ], 'NO 自复位', { location: '柜外' }),
  baseDevice('sb-trip-2', '跳闸二', 'pushbutton_no', '超温跳闸按钮二', 330, 520, 88, 76, [
    { id: '13', label: '13', side: 'left', offset: 48 / 76, electricalType: 'contact_no' },
    { id: '14', label: '14', side: 'right', offset: 48 / 76, electricalType: 'contact_no' },
  ], 'NO 自复位', { location: '柜外' }),
  baseDevice('fan-1', '风机', 'tw_single_phase_fan', '单相风机', 900, 520, 96, 96, [
    { id: 'L', label: 'L', side: 'left', offset: 0.35, electricalType: 'ac_phase', voltage: 'AC220V' },
    { id: 'N', label: 'N', side: 'left', offset: 0.65, electricalType: 'ac_neutral', voltage: 'AC220V' },
    { id: 'PE', label: 'PE', side: 'bottom', offset: 0.5, electricalType: 'ground' },
  ], 'AC220V 50Hz', { location: '柜外' }),
  baseDevice('qs-power', '电源开关', 'tw_power_switch', '电源开关', 1010, 520, 90, 70, [
    { id: '1', label: '1', side: 'top', offset: 0.5, electricalType: 'ac_phase', voltage: 'AC220V' },
    { id: '2', label: '2', side: 'bottom', offset: 0.5, electricalType: 'ac_phase', voltage: 'AC220V' },
  ], 'AC220V 10A', { location: '柜外' }),
  baseDevice('fu-1', '10A', 'fuse_fu', '10A 熔断器', 1130, 520, 84, 60, [
    { id: '1', label: '1', side: 'top', offset: 0.5, electricalType: 'generic' },
    { id: '2', label: '2', side: 'bottom', offset: 0.5, electricalType: 'generic' },
  ], 'RT18-32 10A', { location: '柜外' }),
  baseDevice('ac-inlet', '220VAC', 'tw_ac_inlet', '220VAC 电源入口', 1240, 520, 110, 90, [
    { id: 'L', label: 'L', side: 'left', offset: 30 / 90, electricalType: 'ac_phase', voltage: 'AC220V' },
    { id: 'N', label: 'N', side: 'left', offset: 60 / 90, electricalType: 'ac_neutral', voltage: 'AC220V' },
  ], 'AC220V 50Hz', { location: '柜外' }),
  baseDevice('pe-1', 'PE', 'ground_symbol', '保护接地', 948, 680, 60, 60, [
    { id: 'G', label: 'PE', side: 'top', offset: 0.5, electricalType: 'ground' },
  ], 'PE', { location: '柜外' }),
]

const byId = new Map(devices.map((device) => [device.id, device]))
const portPoint = (deviceId, portId) => {
  const device = byId.get(deviceId)
  const port = device.ports.find((item) => item.id === portId)
  if (!device || !port) throw new Error(`Unknown endpoint ${deviceId}.${portId}`)
  if (port.side === 'top') return { x: device.x + device.width * port.offset, y: device.y }
  if (port.side === 'bottom') return { x: device.x + device.width * port.offset, y: device.y + device.height }
  if (port.side === 'left') return { x: device.x, y: device.y + device.height * port.offset }
  return { x: device.x + device.width, y: device.y + device.height * port.offset }
}

const wires = []
const addWire = (id, label, source, target, signalType, vertices, voltage, gauge = '0.75mm²') => {
  wires.push({
    id,
    label,
    source: { deviceId: source[0], portId: source[1] },
    target: { deviceId: target[0], portId: target[1] },
    signalType,
    voltage,
    gauge,
    color: '#111827',
    routeMode: 'orth',
    manualRoute: true,
    vertices,
    labelPosition: { distance: 0.5, offset: -9 },
  })
}

const verticalWire = (id, label, source, target, signalType, midY, voltage) => {
  const from = portPoint(...source)
  const to = portPoint(...target)
  addWire(id, label, source, target, signalType, [
    { x: from.x, y: midY },
    { x: to.x, y: midY },
  ], voltage)
}

// Internal wiring to JP4.
verticalWire('w-jp4-18', 'JP4-18', ['sq-door', '2'], ['jp4', '18L'], 'io_signal', 285)
verticalWire('w-jp4-16a', 'JP4-16A', ['st-overtemp-1', '21'], ['jp4', '16L'], 'io_signal', 275)
verticalWire('w-jp4-15', 'JP4-15', ['st-overtemp-1', '22'], ['jp4', '15L'], 'io_signal', 295)
verticalWire('w-jp4-14a', 'JP4-14A', ['st-overtemp-2', '21'], ['jp4', '14L'], 'io_signal', 255)
verticalWire('w-jp4-13', 'JP4-13', ['st-overtemp-2', '22'], ['jp4', '13L'], 'io_signal', 305)
verticalWire('w-jp4-12a', 'JP4-12A', ['k-fault', '13'], ['jp4', '12L'], 'io_signal', 275)
verticalWire('w-jp4-11', 'JP4-11', ['k-fault', '14'], ['jp4', '11L'], 'io_signal', 295)
verticalWire('w-jp4-10', 'JP4-10', ['k-alarm', '13'], ['jp4', '10L'], 'io_signal', 265)
verticalWire('w-jp3-9', 'JP3-9', ['k-alarm', '14'], ['jp3', '9L'], 'io_signal', 305)

// Internal wiring to JP3.
verticalWire('w-jp3-8', 'JP3-8', ['xf-fan-remote', '13'], ['jp3', '8L'], 'io_signal', 285)
verticalWire('w-jp3-7', 'JP3-7', ['xf-fan-remote', '14'], ['jp3', '7L'], 'io_signal', 305)
verticalWire('w-jp3-6', 'JP3-6', ['k-fan-control', '13'], ['jp3', '6L'], 'io_signal', 275)
verticalWire('w-jp3-5', 'JP3-5', ['k-fan-control', '14'], ['jp3', '5L'], 'io_signal', 295)

// External wiring.
verticalWire('w-jp4-17', 'JP4-17', ['jp4', '17R'], ['ha-buzzer', '1'], 'dc_control', 470, 'DC24V')
{
  const from = portPoint('jp4', '16R')
  const to = portPoint('sb-trip-1', '13')
  addWire('w-jp4-16b', 'JP4-16B', ['jp4', '16R'], ['sb-trip-1', '13'], 'io_signal', [
    { x: from.x, y: 470 },
    { x: to.x, y: 470 },
  ])
}
{
  const from = portPoint('jp4', '15R')
  const to = portPoint('sb-trip-1', '14')
  addWire('w-jp4-15b', 'JP4-15B', ['jp4', '15R'], ['sb-trip-1', '14'], 'io_signal', [
    { x: from.x, y: 490 },
    { x: to.x, y: 490 },
  ])
}
{
  const from = portPoint('jp4', '14R')
  const to = portPoint('sb-trip-2', '13')
  addWire('w-jp4-14b', 'JP4-14B', ['jp4', '14R'], ['sb-trip-2', '13'], 'io_signal', [
    { x: from.x, y: 470 },
    { x: to.x, y: 470 },
  ])
}
{
  const from = portPoint('jp4', '13R')
  const to = portPoint('sb-trip-2', '14')
  addWire('w-jp4-13b', 'JP4-13B', ['jp4', '13R'], ['sb-trip-2', '14'], 'io_signal', [
    { x: from.x, y: 490 },
    { x: to.x, y: 490 },
  ])
}
{
  const from = portPoint('jp3', '6R')
  const to = portPoint('fan-1', 'L')
  addWire('w-fan-l', 'FAN-L', ['jp3', '6R'], ['fan-1', 'L'], 'ac_power', [
    { x: from.x, y: 470 },
    { x: to.x, y: 470 },
    { x: to.x, y: to.y },
  ], 'AC220V', '1.5mm²')
}
{
  const from = portPoint('jp3', '5R')
  const to = portPoint('fan-1', 'N')
  addWire('w-fan-n', 'FAN-N', ['jp3', '5R'], ['fan-1', 'N'], 'ac_power', [
    { x: from.x, y: 490 },
    { x: to.x, y: 490 },
    { x: to.x, y: to.y },
  ], 'AC220V', '1.5mm²')
}
{
  const from = portPoint('fan-1', 'PE')
  const to = portPoint('pe-1', 'G')
  addWire('w-fan-pe', 'PE', ['fan-1', 'PE'], ['pe-1', 'G'], 'ground', [
    { x: from.x, y: 650 },
    { x: to.x, y: 650 },
  ], 'PE', '1.5mm²')
}
{
  const from = portPoint('jp3', '4R')
  const to = portPoint('qs-power', '1')
  addWire('w-qs-1', 'QS-1', ['jp3', '4R'], ['qs-power', '1'], 'ac_power', [
    { x: from.x, y: 470 },
    { x: to.x, y: 470 },
  ], 'AC220V', '1.5mm²')
}
{
  const from = portPoint('jp3', '3R')
  const to = portPoint('qs-power', '2')
  addWire('w-qs-2', 'QS-2', ['jp3', '3R'], ['qs-power', '2'], 'ac_power', [
    { x: from.x, y: 455 },
    { x: 1110, y: 455 },
    { x: 1110, y: to.y },
    { x: to.x, y: to.y },
  ], 'AC220V', '1.5mm²')
}
{
  const from = portPoint('jp3', '2R')
  const to = portPoint('fu-1', '1')
  addWire('w-fu-1', 'FU-1', ['jp3', '2R'], ['fu-1', '1'], 'ac_power', [
    { x: from.x, y: 470 },
    { x: to.x, y: 470 },
  ], 'AC220V', '1.5mm²')
}
{
  const from = portPoint('fu-1', '2')
  const to = portPoint('ac-inlet', 'L')
  addWire('w-ac-l', 'AC-L', ['fu-1', '2'], ['ac-inlet', 'L'], 'ac_power', [
    { x: from.x, y: 620 },
    { x: to.x, y: 620 },
    { x: to.x, y: to.y },
  ], 'AC220V', '1.5mm²')
}
{
  const from = portPoint('jp3', '1R')
  const to = portPoint('ac-inlet', 'N')
  addWire('w-ac-n', 'AC-N', ['jp3', '1R'], ['ac-inlet', 'N'], 'ac_power', [
    { x: from.x, y: 650 },
    { x: 1205, y: 650 },
    { x: 1205, y: to.y },
    { x: to.x, y: to.y },
  ], 'AC220V', '1.5mm²')
}

const document = {
  schemaVersion: '0.1.0',
  id: 'ld-b10-220-terminal-wiring',
  title: '12.1 LD-B10-220D、220E、220F、220EF 型端子接线图',
  domain: 'hybrid',
  standard: 'GB/T 4728',
  metadata: {
    author: 'elecanvs',
    project: 'LD-B10 系列控制器',
    projectCode: '20-GT-28694-12',
    revision: 'A',
    revisionNumber: 1,
    changeSummary: '根据参考端子接线图复现的首版画布示例',
    standardProfile: 'GB/T 4728 / IEC 60617',
    updatedAt: new Date().toISOString(),
    description: '双横向端子排、柜内/柜外分区、单色电气符号与手工正交导线。',
  },
  sheets: [
    {
      id: 'sheet-1',
      name: '端子接线图',
      folioNumber: '12.1',
      description: 'LD-B10-220D/220E/220F/220EF 控制器端子接线',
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
      width: 1360,
      height: 70,
      color: '#111827',
      zIndex: 0,
    },
    {
      id: 'internal-zone',
      label: '柜内 / 内部接线',
      x: 40,
      y: 110,
      width: 1320,
      height: 190,
      color: '#6b7280',
      zIndex: 0,
    },
    {
      id: 'external-zone',
      label: '柜外 / 用户接线',
      x: 40,
      y: 470,
      width: 1320,
      height: 250,
      color: '#6b7280',
      zIndex: 0,
    },
    {
      id: 'note-frame',
      label: '注：虚线框内为用户接线区；实际型号与端子定义以设备铭牌为准。',
      x: 40,
      y: 750,
      width: 1320,
      height: 50,
      color: '#9ca3af',
      zIndex: 0,
    },
  ],
  references: [],
  powerBuses: [],
  nets: [],
  wires,
  harnesses: [],
}

mkdirSync(dirname(outPath), { recursive: true })
writeFileSync(outPath, `${JSON.stringify(document, null, 2)}\n`, 'utf8')
console.log(`Wrote ${outPath}`)
console.log(`devices=${devices.length} wires=${wires.length} groups=${document.groups.length}`)
