import type { Device, DevicePort, ElecanvsDocument, Point, WireLabelPosition } from '@elecanvs/ir'

function round2(n: number): number {
  return Number(n.toFixed(2))
}

function pointAtPolylinePosition(points: Point[], pos?: WireLabelPosition): Point {
  if (points.length === 0) return { x: 0, y: 0 }
  if (points.length === 1) return points[0]

  const segLengths: number[] = []
  let totalLength = 0
  for (let i = 0; i < points.length - 1; i++) {
    const dx = points[i + 1].x - points[i].x
    const dy = points[i + 1].y - points[i].y
    const len = Math.hypot(dx, dy)
    segLengths.push(len)
    totalLength += len
  }
  if (totalLength === 0) return points[0]

  let targetDist = totalLength * 0.5
  if (pos) {
    if (pos.options?.absoluteDistance) {
      targetDist = pos.options.reverseDistance ? totalLength - pos.distance : pos.distance
    } else {
      const ratio =
        pos.distance >= 0 && pos.distance <= 1
          ? pos.distance
          : Math.min(1, Math.max(0, pos.distance))
      targetDist = totalLength * ratio
    }
    targetDist = Math.min(totalLength, Math.max(0, targetDist))
  }

  let acc = 0
  let anchor = points[points.length - 1]
  let tx = 1
  let ty = 0
  for (let i = 0; i < segLengths.length; i++) {
    const len = segLengths[i]
    if (len > 0 && (acc + len >= targetDist || i === segLengths.length - 1)) {
      const t = Math.min(1, Math.max(0, (targetDist - acc) / len))
      const a = points[i]
      const b = points[i + 1]
      anchor = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }
      tx = (b.x - a.x) / len
      ty = (b.y - a.y) / len
      break
    }
    acc += len
  }

  if (pos?.offset !== undefined) {
    if (typeof pos.offset === 'number') {
      // Note: DXF Y is flipped upward; match perpendicular normal offset.
      const nx = -ty
      const ny = tx
      anchor = { x: anchor.x + nx * pos.offset, y: anchor.y + ny * pos.offset }
    } else {
      anchor = { x: anchor.x + pos.offset.x, y: anchor.y - pos.offset.y }
    }
  }

  return { x: round2(anchor.x), y: round2(anchor.y) }
}

function portWorldPos(
  device: Device,
  port: DevicePort,
  flipY: (y: number) => number,
): { x: number; y: number } {
  const px =
    port.side === 'left'
      ? device.x
      : port.side === 'right'
        ? device.x + device.width
        : device.x + device.width * port.offset
  const py =
    port.side === 'top'
      ? device.y
      : port.side === 'bottom'
        ? device.y + device.height
        : device.y + device.height * port.offset
  return { x: Number(px.toFixed(2)), y: Number(flipY(py).toFixed(2)) }
}

function dxfText(x: number, y: number, height: number, text: string, layer: string): string {
  const safe = text.replace(/\r?\n/g, ' ')
  return [
    '0',
    'TEXT',
    '8',
    layer,
    '10',
    x.toFixed(2),
    '20',
    y.toFixed(2),
    '30',
    '0.0',
    '40',
    height.toFixed(2),
    '1',
    safe,
  ].join('\n')
}

function dxfLine(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  layer: string,
  color?: number,
): string {
  const base = [
    '0',
    'LINE',
    '8',
    layer,
    ...(color !== undefined ? ['62', String(color)] : []),
    '10',
    x1.toFixed(2),
    '20',
    y1.toFixed(2),
    '30',
    '0.0',
    '11',
    x2.toFixed(2),
    '21',
    y2.toFixed(2),
    '31',
    '0.0',
  ]
  return base.join('\n')
}

function dxfRect(x: number, y: number, w: number, h: number, layer: string, color = 7): string {
  // Note: y is bottom-left in DXF coordinate system
  return [
    dxfLine(x, y, x + w, y, layer, color),
    dxfLine(x + w, y, x + w, y + h, layer, color),
    dxfLine(x + w, y + h, x, y + h, layer, color),
    dxfLine(x, y + h, x, y, layer, color),
  ].join('\n')
}

/**
 * Pure TypeScript AutoCAD DXF R12 ASCII exporter.
 * Opens cleanly in AutoCAD, LibreCAD, ZWCAD, GstarCAD without any native deps.
 */
export function exportDxf(doc: ElecanvsDocument): string {
  const devMaxY = doc.devices.reduce((acc, d) => Math.max(acc, d.y + d.height), 600)
  const vertexMaxY = doc.wires.reduce(
    (acc, w) => Math.max(acc, ...(w.vertices ?? []).map((v) => v.y)),
    devMaxY,
  )
  const maxY = vertexMaxY + 100
  const flipY = (y: number) => maxY - y
  const devMap = new Map(doc.devices.map((d) => [d.id, d]))

  const entities: string[] = []

  // Title header block
  entities.push(dxfText(20, maxY - 12, 16, `${doc.title} (${doc.standard})`, 'TAGS'))

  for (const d of doc.devices) {
    const bottomY = flipY(d.y + d.height)
    entities.push(dxfRect(d.x, bottomY, d.width, d.height, 'DEVICES', 7))
    entities.push(dxfText(d.x + 6, bottomY + d.height + 6, 10, d.tag, 'TAGS'))
    entities.push(dxfText(d.x + 6, bottomY + d.height / 2 - 4, 8, d.name, 'LABELS'))

    for (const p of d.ports) {
      const pos = portWorldPos(d, p, flipY)
      entities.push(
        [
          '0',
          'CIRCLE',
          '8',
          'PORTS',
          '62',
          '5',
          '10',
          pos.x.toFixed(2),
          '20',
          pos.y.toFixed(2),
          '30',
          '0.0',
          '40',
          '3.0',
        ].join('\n'),
      )
      entities.push(dxfText(pos.x + 4, pos.y + 2, 6, p.label, 'PORTS'))
    }
  }

  for (const w of doc.wires) {
    const srcDev = devMap.get(w.source.deviceId)
    const dstDev = devMap.get(w.target.deviceId)
    const srcPort = srcDev?.ports.find((p) => p.id === w.source.portId)
    const dstPort = dstDev?.ports.find((p) => p.id === w.target.portId)
    if (!srcDev || !dstDev || !srcPort || !dstPort) continue

    const a = portWorldPos(srcDev, srcPort, flipY)
    const b = portWorldPos(dstDev, dstPort, flipY)
    const color =
      w.signalType === 'dc_control' || w.signalType === 'power_24v'
        ? 1 // Red
        : w.signalType === 'ct_current'
          ? 3 // Green
          : w.signalType === 'can_bus'
            ? 6 // Magenta
            : 4 // Cyan

    // Use manual polyline vertices when available; otherwise emit orthogonal L-elbow route.
    const polyline: Point[] =
      w.vertices && w.vertices.length > 0
        ? [a, ...w.vertices.map((v) => ({ x: round2(v.x), y: round2(flipY(v.y)) })), b]
        : [a, { x: round2((a.x + b.x) / 2), y: a.y }, { x: round2((a.x + b.x) / 2), y: b.y }, b]

    for (let i = 0; i < polyline.length - 1; i++) {
      const p1 = polyline[i]
      const p2 = polyline[i + 1]
      if (p1.x === p2.x && p1.y === p2.y) continue
      entities.push(dxfLine(p1.x, p1.y, p2.x, p2.y, 'WIRES', color))
    }

    if (w.label) {
      const labelPt = w.labelPosition
        ? pointAtPolylinePosition(polyline, w.labelPosition)
        : w.vertices && w.vertices.length > 0
          ? (() => {
              const p = pointAtPolylinePosition(polyline)
              return { x: p.x + 3, y: p.y + 2 }
            })()
          : { x: (a.x + b.x) / 2 + 3, y: (a.y + b.y) / 2 + 2 }
      entities.push(dxfText(labelPt.x, labelPt.y, 7, w.label, 'LABELS'))
    }
  }

  const layers = [
    ['DEVICES', 7],
    ['WIRES', 1],
    ['PORTS', 5],
    ['TAGS', 7],
    ['LABELS', 3],
  ]
    .map(([name, color]) =>
      ['0', 'LAYER', '2', name, '70', '0', '62', String(color), '6', 'CONTINUOUS'].join('\n'),
    )
    .join('\n')

  return [
    '0',
    'SECTION',
    '2',
    'HEADER',
    '9',
    '$ACADVER',
    '1',
    'AC1009',
    '0',
    'ENDSEC',
    '0',
    'SECTION',
    '2',
    'TABLES',
    '0',
    'TABLE',
    '2',
    'LAYER',
    '70',
    '5',
    layers,
    '0',
    'ENDTAB',
    '0',
    'ENDSEC',
    '0',
    'SECTION',
    '2',
    'ENTITIES',
    entities.join('\n'),
    '0',
    'ENDSEC',
    '0',
    'EOF',
    '',
  ].join('\n')
}
