import type { Device, DevicePort, ElecanvsDocument, Wire } from '@elecanvs/ir'

function getAttr(tagStr: string, name: string): string | undefined {
  const re = new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`)
  const m = tagStr.match(re)
  return m ? decodeXml(m[1]) : undefined
}

function decodeXml(s: string): string {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
}

function mapQetSymbol(typePath: string): string {
  const t = typePath.toLowerCase()
  if (t.includes('coil') || t.includes('bobine')) return 'coil'
  if (t.includes('contact') && (t.includes('nc') || t.includes('nf'))) return 'contact_nc'
  if (t.includes('contact')) return 'contact_no'
  if (t.includes('lamp') || t.includes('voyant') || t.includes('light')) return 'indicator_lamp'
  if (t.includes('breaker') || t.includes('disjoncteur')) return 'breaker_qf'
  if (t.includes('fuse') || t.includes('fusible')) return 'fuse_fu'
  if (t.includes('current_trans') || t.includes('ct')) return 'ct_secondary'
  if (t.includes('ground') || t.includes('terre') || t.includes('pe')) return 'ground_symbol'
  if (t.includes('terminal') || t.includes('borne')) return 'terminal_block'
  if (t.includes('motor') || t.includes('moteur')) return 'bldc_motor'
  return 'terminal_block'
}

/**
 * Clean-room lightweight QElectroTech `.qet` XML importer (works in both Node and Browser).
 * Extracts elements, terminals, and conductors from the first diagram folio.
 */
export function importQetXml(xmlText: string, id = `qet_${Date.now()}`): ElecanvsDocument {
  const projectMatch = xmlText.match(/<project[^>]*>/)
  const diagramMatch = xmlText.match(/<diagram\b([^>]*)>/)
  const title =
    (diagramMatch && getAttr(diagramMatch[1], 'title')) ||
    (projectMatch && getAttr(projectMatch[0], 'title')) ||
    '导入的 QElectroTech 图纸'

  const devices: Device[] = []
  const devByUuid = new Map<string, Device>()
  const terminalOwner = new Map<string, { deviceId: string; portId: string }>()

  const elemRegex = /<element\b([^>]*)>([\s\S]*?)<\/element>/g
  let em: RegExpExecArray | null
  let elemIdx = 1

  while ((em = elemRegex.exec(xmlText)) !== null) {
    const attrs = em[1]
    const body = em[2]
    const uuid = getAttr(attrs, 'uuid') ?? `elem_${elemIdx}`
    const typePath = getAttr(attrs, 'type') ?? ''
    const x = Math.round(Number(getAttr(attrs, 'x') ?? 120 + elemIdx * 120))
    const y = Math.round(Number(getAttr(attrs, 'y') ?? 160))

    // Try extracting label from <elementInformation name="label">...</elementInformation>
    const labelMatch = body.match(
      /<elementInformation[^>]*name="label"[^>]*>([^<]*)<\/elementInformation>/,
    )
    const commentMatch = body.match(
      /<elementInformation[^>]*name="comment"[^>]*>([^<]*)<\/elementInformation>/,
    )
    const tag = labelMatch ? decodeXml(labelMatch[1]).trim() || `E${elemIdx}` : `E${elemIdx}`
    const name = commentMatch
      ? decodeXml(commentMatch[1]).trim() || tag
      : typePath.split('/').pop()?.replace('.elmt', '') || tag

    const ports: DevicePort[] = []
    const termRegex = /<terminal\b([^>]*)\/?>/g
    let tm: RegExpExecArray | null
    let tIdx = 1
    while ((tm = termRegex.exec(body)) !== null) {
      const tAttrs = tm[1]
      const tId = getAttr(tAttrs, 'id') ?? `${uuid}_t${tIdx}`
      const tName = getAttr(tAttrs, 'name') ?? `${tIdx}`
      const orientation = getAttr(tAttrs, 'orientation')
      const side: 'top' | 'bottom' | 'left' | 'right' =
        orientation === '0'
          ? 'top'
          : orientation === '2'
            ? 'bottom'
            : orientation === '3'
              ? 'left'
              : 'right'
      const portId = `T${tIdx}`
      ports.push({
        id: portId,
        label: tName || String(tIdx),
        side,
        offset: 0.5,
        electricalType: 'terminal',
        optional: true,
      })
      terminalOwner.set(tId, { deviceId: `dev_${elemIdx}`, portId })
      tIdx++
    }

    if (ports.length === 0) {
      ports.push(
        {
          id: 'T1',
          label: '1',
          side: 'top',
          offset: 0.5,
          electricalType: 'terminal',
          optional: true,
        },
        {
          id: 'T2',
          label: '2',
          side: 'bottom',
          offset: 0.5,
          electricalType: 'terminal',
          optional: true,
        },
      )
    }

    // Spread multiple ports on the same side evenly
    for (const side of ['top', 'bottom', 'left', 'right'] as const) {
      const sameSide = ports.filter((p) => p.side === side)
      sameSide.forEach((p, idx) => {
        p.offset =
          sameSide.length === 1
            ? 0.5
            : Number((0.2 + (idx / (sameSide.length - 1)) * 0.6).toFixed(3))
      })
    }

    const dev: Device = {
      id: `dev_${elemIdx}`,
      tag,
      symbolId: mapQetSymbol(typePath),
      name,
      category: 'QET 导入元件',
      width: 100,
      height: Math.max(68, ports.length * 16 + 24),
      x: Number.isFinite(x) ? x : 100 + elemIdx * 120,
      y: Number.isFinite(y) ? y : 160,
      ports,
    }
    devices.push(dev)
    devByUuid.set(uuid, dev)
    elemIdx++
  }

  const wires: Wire[] = []
  const condRegex = /<conductor\b([^>]*)\/?>/g
  let cm: RegExpExecArray | null
  let wIdx = 1

  while ((cm = condRegex.exec(xmlText)) !== null) {
    const attrs = cm[1]
    const num = getAttr(attrs, 'num') ?? `W${wIdx}`
    const elem1 = getAttr(attrs, 'element1')
    const elem2 = getAttr(attrs, 'element2')
    const t1 = getAttr(attrs, 'terminal1')
    const t2 = getAttr(attrs, 'terminal2')

    let src = t1 ? terminalOwner.get(t1) : undefined
    let dst = t2 ? terminalOwner.get(t2) : undefined

    if (!src && elem1 && devByUuid.has(elem1)) {
      const d = devByUuid.get(elem1)!
      src = { deviceId: d.id, portId: d.ports[0]?.id ?? 'T1' }
    }
    if (!dst && elem2 && devByUuid.has(elem2)) {
      const d = devByUuid.get(elem2)!
      dst = { deviceId: d.id, portId: d.ports[0]?.id ?? 'T1' }
    }
    if (!src || !dst) continue

    wires.push({
      id: `qw_${wIdx++}`,
      label: num,
      source: src,
      target: dst,
      signalType: 'dc_control',
      gauge: getAttr(attrs, 'section') || undefined,
      color: getAttr(attrs, 'color') || undefined,
    })
  }

  return {
    schemaVersion: '0.1.0',
    id,
    title,
    domain: 'power-secondary',
    standard: 'IEC 60617',
    metadata: {
      author: 'elecanvs QET importer',
      revision: '0.1',
      updatedAt: new Date().toISOString(),
      description: `从 QElectroTech .qet XML 导入（${devices.length} 个元件，${wires.length} 根导线）。`,
    },
    devices,
    nets: [],
    wires,
    harnesses: [],
  }
}
