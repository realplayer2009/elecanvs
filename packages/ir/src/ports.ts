import type { DevicePort, ElectricalType, PortSide } from './types.js'

const PORT_SIDES = new Set<PortSide>(['top', 'bottom', 'left', 'right'])
const ELECTRICAL_TYPES = new Set<ElectricalType>([
  'power_pos',
  'power_neg',
  'ac_phase',
  'ac_neutral',
  'ct_s1',
  'ct_s2',
  'vt_sec',
  'coil',
  'contact_no',
  'contact_nc',
  'signal_io',
  'can_h',
  'can_l',
  'ethercat',
  'rs485',
  'shield',
  'ground',
  'terminal',
  'generic',
])

/**
 * Parse compact module pin definitions.
 * Format: `id|label|side|electricalType|optional|voltage`, one pin per line.
 * Example: `1|+24V|left|power_pos||24V`
 */
export function parseDevicePortDefinitions(input: string): DevicePort[] {
  const rows = input
    .split(/\r?\n|;/)
    .map((row) => row.trim())
    .filter(Boolean)
  if (rows.length === 0) throw new Error('至少定义一个引脚')
  if (rows.length > 128) throw new Error('单个设备最多支持 128 个引脚')

  const ports: DevicePort[] = []
  const ids = new Set<string>()
  const sideCounts = new Map<PortSide, number>()
  for (let i = 0; i < rows.length; i++) {
    const parts = rows[i].split('|').map((part) => part.trim())
    if (parts.length < 4) {
      throw new Error(`第 ${i + 1} 行格式错误，应为 id|名称|侧别|电气类型|可选|电压`)
    }
    const [id, label, sideRaw, typeRaw, optionalRaw, voltage] = parts
    if (!id || !label) throw new Error(`第 ${i + 1} 行缺少引脚 id 或名称`)
    if (ids.has(id)) throw new Error(`引脚 id 重复: ${id}`)
    const side = sideRaw as PortSide
    if (!PORT_SIDES.has(side)) throw new Error(`第 ${i + 1} 行侧别非法: ${sideRaw}`)
    const electricalType = typeRaw as ElectricalType
    if (!ELECTRICAL_TYPES.has(electricalType))
      throw new Error(`第 ${i + 1} 行电气类型非法: ${typeRaw}`)
    ids.add(id)
    sideCounts.set(side, (sideCounts.get(side) ?? 0) + 1)
    ports.push({
      id,
      label,
      side,
      offset: 0.5,
      electricalType,
      pinNumber: id,
      optional: optionalRaw === 'true' || optionalRaw === '1' || optionalRaw === '是',
      voltage: voltage || undefined,
    })
  }

  const sideIndexes = new Map<PortSide, number>()
  for (const port of ports) {
    const index = sideIndexes.get(port.side) ?? 0
    const count = sideCounts.get(port.side) ?? 1
    port.offset = count === 1 ? 0.5 : Number((0.12 + (index / (count - 1)) * 0.76).toFixed(3))
    sideIndexes.set(port.side, index + 1)
  }
  return ports
}

export function serializeDevicePortDefinitions(ports: DevicePort[]): string {
  return ports
    .map((port) =>
      [
        port.id,
        port.label,
        port.side,
        port.electricalType,
        port.optional ? 'true' : '',
        port.voltage ?? '',
      ].join('|'),
    )
    .join('\n')
}

/**
 * Merge editable port fields with metadata that the compact text format cannot
 * represent (terminal classification, pin number, current rating and layout).
 * Offsets are preserved only when the per-side port order is unchanged.
 */
export function mergeDevicePortMetadata(previous: DevicePort[], next: DevicePort[]): DevicePort[] {
  const previousById = new Map(previous.map((port) => [port.id, port]))
  const sideIds = (ports: DevicePort[]) => {
    const sides = new Map<PortSide, string[]>()
    for (const port of ports) {
      const ids = sides.get(port.side) ?? []
      ids.push(port.id)
      sides.set(port.side, ids)
    }
    return sides
  }
  const previousSides = sideIds(previous)
  const nextSides = sideIds(next)
  const preserveOffsets = [...nextSides.entries()].every(
    ([side, ids]) => (previousSides.get(side) ?? []).join('\n') === ids.join('\n'),
  )

  return next.map((port) => {
    const old = previousById.get(port.id)
    if (!old) return port
    return {
      ...port,
      offset: preserveOffsets ? old.offset : port.offset,
      pinNumber: old.pinNumber ?? port.pinNumber,
      maxCurrentA: old.maxCurrentA ?? port.maxCurrentA,
      terminalKind: old.terminalKind ?? port.terminalKind,
      terminalSide: old.terminalSide ?? port.terminalSide,
    }
  })
}
