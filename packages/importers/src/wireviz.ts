import { parse as parseYaml } from 'yaml'
import { createId, ELECANVS_SCHEMA_VERSION } from '@elecanvs/ir'
import type {
  Device,
  DevicePort,
  DiagramStandard,
  ElecanvsDocument,
  Harness,
  Net,
  SignalType,
  Wire,
} from '@elecanvs/ir'

interface RawWireVizConnector {
  type?: string
  subtype?: string
  pincount?: number
  pinlabels?: Array<string | number>
  pins?: Array<string | number>
  notes?: string
}

interface RawWireVizCable {
  category?: string
  wirecount?: number
  gauge?: string | number
  colors?: string[]
  shield?: boolean
  length?: number
  notes?: string
}

interface RawWireVizDoc {
  metadata?: {
    title?: string
    revision?: string | number
    notes?: string
    standard?: string
  }
  connectors?: Record<string, RawWireVizConnector>
  cables?: Record<string, RawWireVizCable>
  connections?: Array<Array<Record<string, unknown>>>
}

function normalizePinList(raw: unknown): Array<string | number> {
  if (Array.isArray(raw)) return raw as Array<string | number>
  if (typeof raw === 'number' || typeof raw === 'string') return [raw]
  return []
}

function guessSignalType(label: string): SignalType {
  const u = label.toUpperCase()
  if (u.includes('CAN')) return 'can_bus'
  if (u.includes('ETH') || u.includes('ECAT')) return 'ethercat'
  if (u.includes('485')) return 'rs485'
  if (u.includes('GND') || u === '0V' || u.endsWith('-')) return 'power_gnd'
  if (
    u.includes('24V') ||
    u.includes('12V') ||
    u.includes('5V') ||
    u.includes('VCC') ||
    u.endsWith('+')
  )
    return 'power_24v'
  if (u.includes('ESTOP') || u.includes('SAFE')) return 'safety'
  if (u.includes('SHD') || u.includes('SHIELD')) return 'shield'
  if (u.includes('PE')) return 'ground'
  return 'io_signal'
}

function normalizeStandard(raw?: string): DiagramStandard {
  const value = raw?.replace(/\s|-/g, '').toUpperCase()
  if (value === 'GB/T4728' || value === 'GBT4728') return 'GB/T 4728'
  if (value === 'IEC60617') return 'IEC 60617'
  return 'CUSTOM'
}

/**
 * Import a WireViz-style YAML harness description into an ElecanvsDocument.
 * Pure clean-room MIT implementation using the `yaml` parser.
 */
export function importWireVizYaml(yamlText: string, id = createId('wv')): ElecanvsDocument {
  const parsed = parseYaml(yamlText) as RawWireVizDoc | null
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('WireViz YAML 解析结果为空或格式不正确')
  }

  const connectors = parsed.connectors ?? {}
  const cables = parsed.cables ?? {}
  const rawConnections = Array.isArray(parsed.connections) ? parsed.connections : []

  const devices: Device[] = []
  const devByTag = new Map<string, Device>()
  const connKeys = Object.keys(connectors)

  connKeys.forEach((tag, idx) => {
    const conn = connectors[tag] ?? {}
    const labels = Array.isArray(conn.pinlabels)
      ? conn.pinlabels.map(String)
      : Array.isArray(conn.pins)
        ? conn.pins.map(String)
        : []
    const count = Math.max(labels.length, Number(conn.pincount ?? 0), 1)
    const ports: DevicePort[] = []
    const side: 'left' | 'right' = idx % 2 === 0 ? 'right' : 'left'
    for (let i = 0; i < count; i++) {
      const label = labels[i] ?? `${i + 1}`
      const offset = count === 1 ? 0.5 : 0.16 + (i / (count - 1)) * 0.68
      ports.push({
        id: `P${i + 1}`,
        label,
        pinNumber: String(i + 1),
        side,
        offset: Number(offset.toFixed(3)),
        electricalType: 'terminal',
        optional: true,
      })
    }

    const col = idx % 3
    const row = Math.floor(idx / 3)
    const height = Math.max(76, 36 + count * 20)
    const dev: Device = {
      id: `dev_${tag.replace(/[^a-zA-Z0-9_]/g, '_')}`,
      tag,
      symbolId: 'connector_6pin',
      name: conn.type ? String(conn.type) : `连接器 ${tag}`,
      category: '机器人接插件与线束',
      spec: conn.subtype ? String(conn.subtype) : undefined,
      width: 118,
      height,
      x: 100 + col * 280,
      y: 80 + row * 190,
      ports,
      meta: conn.notes ? { notes: conn.notes } : undefined,
    }
    devices.push(dev)
    devByTag.set(tag, dev)
  })

  const harnesses: Harness[] = []
  const harnessByTag = new Map<string, Harness>()
  for (const [tag, cab] of Object.entries(cables)) {
    const h: Harness = {
      id: `h_${tag.replace(/[^a-zA-Z0-9_]/g, '_')}`,
      tag,
      cableType: cab?.category ? String(cab.category) : undefined,
      shielded: Boolean(cab?.shield),
      lengthMm: typeof cab?.length === 'number' ? Math.round(cab.length * 1000) : undefined,
      wireIds: [],
      notes: cab?.notes ? String(cab.notes) : undefined,
    }
    harnesses.push(h)
    harnessByTag.set(tag, h)
  }

  const wires: Wire[] = []
  const netsMap = new Map<string, Net>()
  let wireSeq = 1

  for (const chain of rawConnections) {
    if (!Array.isArray(chain) || chain.length < 2) continue
    // Common WireViz form: [{ X1: [1,2] }, { W1: [1,2] }, { X2: [1,2] }]
    if (chain.length === 3) {
      const leftEntry = Object.entries(chain[0] ?? {})[0]
      const midEntry = Object.entries(chain[1] ?? {})[0]
      const rightEntry = Object.entries(chain[2] ?? {})[0]
      if (!leftEntry || !midEntry || !rightEntry) continue

      const [srcTag, srcPinsRaw] = leftEntry
      const [cableTag, cablePinsRaw] = midEntry
      const [dstTag, dstPinsRaw] = rightEntry
      const srcDev = devByTag.get(srcTag)
      const dstDev = devByTag.get(dstTag)
      if (!srcDev || !dstDev) continue

      const srcPins = normalizePinList(srcPinsRaw)
      const dstPins = normalizePinList(dstPinsRaw)
      const cablePins = normalizePinList(cablePinsRaw)
      const cableMeta = cables[cableTag]
      const harness = harnessByTag.get(cableTag)

      const pairCount = Math.min(srcPins.length, dstPins.length)
      for (let i = 0; i < pairCount; i++) {
        const sp = findPort(srcDev, srcPins[i])
        const dp = findPort(dstDev, dstPins[i])
        if (!sp || !dp) continue

        const wireId = `w_${wireSeq++}`
        const coreIdx = Number(cablePins[i] ?? i + 1)
        const signalType = guessSignalType(`${sp.label} ${dp.label}`)
        const color = Array.isArray(cableMeta?.colors)
          ? cableMeta.colors[(coreIdx - 1) % cableMeta.colors.length]
          : undefined
        const gauge = cableMeta?.gauge !== undefined ? String(cableMeta.gauge) : undefined
        const netName = sp.label || `${cableTag}_${coreIdx}`
        const netId = `net_${netName.replace(/[^a-zA-Z0-9_\u4e00-\u9fa5]/g, '_')}`
        if (!netsMap.has(netId)) {
          netsMap.set(netId, { id: netId, name: netName, signalType })
        }
        wires.push({
          id: wireId,
          label: `${cableTag}.${Number.isFinite(coreIdx) ? coreIdx : i + 1}`,
          netId,
          source: { deviceId: srcDev.id, portId: sp.id },
          target: { deviceId: dstDev.id, portId: dp.id },
          signalType,
          gauge,
          color,
          shielded: Boolean(cableMeta?.shield),
          harnessId: harness?.id,
        })
        harness?.wireIds.push(wireId)
      }
    }
  }

  return {
    schemaVersion: ELECANVS_SCHEMA_VERSION,
    id,
    title: parsed.metadata?.title ? String(parsed.metadata.title) : '导入的 WireViz 线束图',
    domain: 'robotics-harness',
    standard: normalizeStandard(parsed.metadata?.standard),
    metadata: {
      author: 'elecanvs WireViz importer',
      revision: parsed.metadata?.revision !== undefined ? String(parsed.metadata.revision) : '0.1',
      updatedAt: new Date().toISOString(),
      description: parsed.metadata?.notes
        ? String(parsed.metadata.notes)
        : '从 WireViz YAML 导入生成。',
    },
    devices,
    nets: Array.from(netsMap.values()),
    wires,
    harnesses,
  }
}

function findPort(device: Device, pinRef: string | number): DevicePort | undefined {
  const s = String(pinRef)
  if (s.toLowerCase() === 's') {
    const shd = device.ports.find(
      (p) => p.label.toUpperCase().includes('SHD') || p.electricalType === 'shield',
    )
    if (shd) return shd
  }
  const byPin = device.ports.find(
    (p) => p.pinNumber === s || p.id === s || p.id === `P${s}` || p.label === s,
  )
  if (byPin) return byPin
  const idx = Number(s)
  if (Number.isInteger(idx) && idx >= 1 && idx <= device.ports.length) {
    return device.ports[idx - 1]
  }
  return undefined
}
