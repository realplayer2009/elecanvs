import { describe, expect, it } from 'vitest'
import {
  SAMPLE_10KV_SECONDARY,
  SAMPLE_ROBOTICS_HARNESS,
  exportWireVizYaml,
  runErc,
  validateDocument,
  type Device,
  type DevicePort,
  type ElecanvsDocument,
  type Wire,
} from '@elecanvs/ir'
import { exportDxf, importWireVizYaml } from './index.js'

function endpointKey(doc: ElecanvsDocument, wire: Wire, side: 'source' | 'target'): string {
  const endpoint = wire[side]
  const device = doc.devices.find((item) => item.id === endpoint.deviceId)
  const port = device?.ports.find((item) => item.id === endpoint.portId)
  return `${device?.tag ?? endpoint.deviceId}:${port?.label ?? endpoint.portId}`
}

function harnessTag(doc: ElecanvsDocument, wire: Wire): string {
  return doc.harnesses.find((harness) => harness.id === wire.harnessId)?.tag ?? ''
}

describe('round-trip fidelity', () => {
  it('preserves WireViz connector, harness and wire semantics', () => {
    const yaml = exportWireVizYaml(SAMPLE_ROBOTICS_HARNESS)
    const imported = importWireVizYaml(yaml, 'fidelity_robot')
    expect(validateDocument(imported).valid).toBe(true)
    expect(imported.standard).toBe(SAMPLE_ROBOTICS_HARNESS.standard)
    expect(imported.metadata.description).toBe(SAMPLE_ROBOTICS_HARNESS.metadata.description)
    expect(runErc(imported).filter((issue) => issue.code === 'ERR_INVALID_ENDPOINT')).toEqual([])

    const importedDevices = new Map(imported.devices.map((device) => [device.tag, device]))
    for (const device of SAMPLE_ROBOTICS_HARNESS.devices.filter((item) => item.ports.length > 0)) {
      const roundTripped = importedDevices.get(device.tag)
      expect(roundTripped, device.tag).toBeDefined()
      expect(roundTripped!.name).toBe(device.name)
      expect(roundTripped!.spec).toBe(device.spec)
      expect(roundTripped!.ports.map((port) => port.label)).toEqual(
        device.ports.map((port) => port.label),
      )
      expect(roundTripped!.meta?.notes).toBe(device.meta?.notes)
    }

    const importedHarnesses = new Map(imported.harnesses.map((harness) => [harness.tag, harness]))
    for (const harness of SAMPLE_ROBOTICS_HARNESS.harnesses) {
      const roundTripped = importedHarnesses.get(harness.tag)
      expect(roundTripped, harness.tag).toBeDefined()
      expect(roundTripped!.cableType).toBe(harness.cableType)
      expect(roundTripped!.shielded).toBe(Boolean(harness.shielded))
      expect(roundTripped!.lengthMm).toBe(harness.lengthMm)
      expect(roundTripped!.notes).toBe(harness.notes)
      expect(roundTripped!.wireIds).toHaveLength(harness.wireIds.length)
    }

    expect(imported.wires).toHaveLength(SAMPLE_ROBOTICS_HARNESS.wires.length)
    expect(new Set(imported.wires.map((wire) => wire.label)).size).toBe(imported.wires.length)
    const importedByEndpoints = new Map(
      imported.wires.map((wire) => [
        `${endpointKey(imported, wire, 'source')}->${endpointKey(imported, wire, 'target')}`,
        wire,
      ]),
    )
    for (const wire of SAMPLE_ROBOTICS_HARNESS.wires) {
      const key = `${endpointKey(SAMPLE_ROBOTICS_HARNESS, wire, 'source')}->${endpointKey(
        SAMPLE_ROBOTICS_HARNESS,
        wire,
        'target',
      )}`
      const roundTripped = importedByEndpoints.get(key)
      expect(roundTripped, key).toBeDefined()
      const originalHarness = SAMPLE_ROBOTICS_HARNESS.harnesses.find(
        (harness) => harness.id === wire.harnessId,
      )
      const harnessGauges = new Set(
        (originalHarness?.wireIds ?? [])
          .map((id) => SAMPLE_ROBOTICS_HARNESS.wires.find((item) => item.id === id)?.gauge)
          .filter(Boolean),
      )
      const harnessColors = (originalHarness?.wireIds ?? []).map(
        (id) => SAMPLE_ROBOTICS_HARNESS.wires.find((item) => item.id === id)?.color,
      )
      expect(harnessTag(imported, roundTripped!)).toBe(harnessTag(SAMPLE_ROBOTICS_HARNESS, wire))
      expect(roundTripped!.gauge).toBe(harnessGauges.size === 1 ? wire.gauge : undefined)
      expect(roundTripped!.color, key).toBe(
        harnessColors.length > 0 && harnessColors.every(Boolean) ? wire.color : undefined,
      )
      expect(roundTripped!.shielded).toBe(Boolean(wire.shielded))
    }
  })

  it('preserves uniform harness gauge, ordered colors and notes', () => {
    const doc = structuredClone(SAMPLE_ROBOTICS_HARNESS)
    const harness = doc.harnesses[0]
    harness.notes = '柜内跨接，保留 100mm 松弛'
    harness.wireIds.forEach((id, index) => {
      const wire = doc.wires.find((item) => item.id === id)!
      wire.gauge = '1.5mm²'
      wire.color = index % 2 === 0 ? 'RD' : 'BK'
    })
    const firstDevice = doc.devices.find((device) => device.ports.length > 0)!
    firstDevice.meta = { ...(firstDevice.meta ?? {}), notes: '用户自定义连接器说明' }

    const imported = importWireVizYaml(exportWireVizYaml(doc), 'fidelity_custom')
    const importedHarness = imported.harnesses.find((item) => item.tag === harness.tag)!
    expect(importedHarness.notes).toBe(harness.notes)
    expect(importedHarness.wireIds).toHaveLength(harness.wireIds.length)
    for (const [index, id] of harness.wireIds.entries()) {
      const original = doc.wires.find((wire) => wire.id === id)!
      const roundTripped = imported.wires.find(
        (wire) => wire.id === importedHarness.wireIds[index],
      )!
      expect(roundTripped.gauge).toBe(original.gauge)
      expect(roundTripped.color).toBe(original.color)
    }
    expect(imported.devices.find((device) => device.tag === firstDevice.tag)?.meta?.notes).toBe(
      '用户自定义连接器说明',
    )
  })
})

interface DxfEntity {
  type: string
  layer?: string
  color?: number
  text?: string
  x1?: number
  y1?: number
  x2?: number
  y2?: number
  x?: number
  y?: number
  radius?: number
  height?: number
}

function parseDxfEntities(dxf: string): DxfEntity[] {
  const lines = dxf.split(/\r?\n/).filter((line, index) => line.length > 0 || index % 2 === 0)
  const entities: DxfEntity[] = []
  let current: DxfEntity | undefined
  for (let index = 0; index + 1 < lines.length; index += 2) {
    const code = Number(lines[index])
    const value = lines[index + 1]
    if (code === 0) {
      if (current) entities.push(current)
      current = { type: value }
      continue
    }
    if (!current) continue
    if (code === 8) current.layer = value
    if (code === 62) current.color = Number(value)
    if (code === 1) current.text = value
    if (code === 10) current.x1 = Number(value)
    if (code === 20) current.y1 = Number(value)
    if (code === 11) current.x2 = Number(value)
    if (code === 21) current.y2 = Number(value)
    if (code === 40) current.radius = Number(value)
  }
  if (current) entities.push(current)
  return entities
}

function portPosition(device: Device, port: DevicePort, maxY: number): { x: number; y: number } {
  const x =
    port.side === 'left'
      ? device.x
      : port.side === 'right'
        ? device.x + device.width
        : device.x + device.width * port.offset
  const y =
    port.side === 'top'
      ? device.y
      : port.side === 'bottom'
        ? device.y + device.height
        : device.y + device.height * port.offset
  return { x: Number(x.toFixed(2)), y: Number((maxY - y).toFixed(2)) }
}

function expectedWireSegments(doc: ElecanvsDocument): number {
  const deviceMaxY = doc.devices.reduce(
    (max, device) => Math.max(max, device.y + device.height),
    600,
  )
  const vertexMaxY = doc.wires.reduce(
    (max, wire) => Math.max(max, ...(wire.vertices ?? []).map((vertex) => vertex.y)),
    deviceMaxY,
  )
  const maxY = vertexMaxY + 100
  const devices = new Map(doc.devices.map((device) => [device.id, device]))
  let count = 0
  for (const wire of doc.wires) {
    const sourceDevice = devices.get(wire.source.deviceId)
    const targetDevice = devices.get(wire.target.deviceId)
    const sourcePort = sourceDevice?.ports.find((port) => port.id === wire.source.portId)
    const targetPort = targetDevice?.ports.find((port) => port.id === wire.target.portId)
    if (!sourceDevice || !targetDevice || !sourcePort || !targetPort) continue
    const source = portPosition(sourceDevice, sourcePort, maxY)
    const target = portPosition(targetDevice, targetPort, maxY)
    const points =
      wire.vertices && wire.vertices.length > 0
        ? [source, ...wire.vertices.map((vertex) => ({ x: vertex.x, y: maxY - vertex.y })), target]
        : [
            source,
            { x: (source.x + target.x) / 2, y: source.y },
            { x: (source.x + target.x) / 2, y: target.y },
            target,
          ]
    for (let index = 0; index < points.length - 1; index++) {
      if (points[index].x !== points[index + 1].x || points[index].y !== points[index + 1].y) {
        count++
      }
    }
  }
  return count
}

describe('DXF R12 geometry fidelity', () => {
  it('exports every device, port, wire segment and label as DXF geometry', () => {
    const doc = SAMPLE_10KV_SECONDARY
    const dxf = exportDxf(doc)
    const entities = parseDxfEntities(dxf)
    const deviceLines = entities.filter(
      (entity) => entity.type === 'LINE' && entity.layer === 'DEVICES',
    )
    const wireLines = entities.filter(
      (entity) => entity.type === 'LINE' && entity.layer === 'WIRES',
    )
    const circles = entities.filter(
      (entity) => entity.type === 'CIRCLE' && entity.layer === 'PORTS',
    )
    const texts = entities.filter((entity) => entity.type === 'TEXT')

    expect(deviceLines).toHaveLength(doc.devices.length * 4)
    expect(wireLines).toHaveLength(expectedWireSegments(doc))
    expect(circles).toHaveLength(doc.devices.reduce((sum, device) => sum + device.ports.length, 0))
    expect(texts.some((entity) => entity.text?.includes(doc.title))).toBe(true)
    for (const device of doc.devices) {
      expect(texts.some((entity) => entity.text === device.tag)).toBe(true)
      expect(texts.some((entity) => entity.text === device.name)).toBe(true)
    }
    for (const wire of doc.wires) {
      expect(texts.some((entity) => entity.text === wire.label)).toBe(true)
    }

    const deviceMaxY = doc.devices.reduce(
      (max, device) => Math.max(max, device.y + device.height),
      600,
    )
    const vertexMaxY = doc.wires.reduce(
      (max, wire) => Math.max(max, ...(wire.vertices ?? []).map((vertex) => vertex.y)),
      deviceMaxY,
    )
    const maxY = vertexMaxY + 100
    const expectedPorts = doc.devices.flatMap((device) =>
      device.ports.map((port) => portPosition(device, port, maxY)),
    )
    const actualPorts = circles.map((circle) => ({ x: circle.x1, y: circle.y1 }))
    for (const expected of expectedPorts) {
      expect(
        actualPorts.some(
          (actual) =>
            Math.abs((actual.x ?? 0) - expected.x) < 0.01 &&
            Math.abs((actual.y ?? 0) - expected.y) < 0.01,
        ),
      ).toBe(true)
    }
  })
})
