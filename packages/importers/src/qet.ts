import { createId, ELECANVS_SCHEMA_VERSION } from '@elecanvs/ir'
import type { Device, DevicePort, ElecanvsDocument, Sheet, SignalType, Wire } from '@elecanvs/ir'

interface XmlNode {
  name: string
  attrs: Record<string, string>
  children: XmlNode[]
  text: string
}

interface TerminalReference {
  deviceId: string
  portId: string
}

function decodeXml(value: string): string {
  const named: Record<string, string> = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
  }
  return value.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (entity, code: string) => {
    if (code.startsWith('#x') || code.startsWith('#X')) {
      const point = Number.parseInt(code.slice(2), 16)
      return Number.isFinite(point) ? String.fromCodePoint(point) : entity
    }
    if (code.startsWith('#')) {
      const point = Number.parseInt(code.slice(1), 10)
      return Number.isFinite(point) ? String.fromCodePoint(point) : entity
    }
    return named[code.toLowerCase()] ?? entity
  })
}

function localName(name: string): string {
  return name.split(':').pop() ?? name
}

function parseAttributes(source: string): Record<string, string> {
  const attrs: Record<string, string> = {}
  const attrRegex = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g
  let match: RegExpExecArray | null
  while ((match = attrRegex.exec(source)) !== null) {
    attrs[match[1]] = decodeXml(match[2] ?? match[3] ?? match[4] ?? '')
  }
  return attrs
}

/** Minimal tolerant XML tree parser; QET files only need elements, attributes and text. */
function parseXml(source: string): XmlNode {
  const root: XmlNode = { name: '#document', attrs: {}, children: [], text: '' }
  const stack: XmlNode[] = [root]
  let cursor = 0

  while (cursor < source.length) {
    const current = stack[stack.length - 1]
    if (source[cursor] !== '<') {
      const next = source.indexOf('<', cursor)
      const end = next === -1 ? source.length : next
      current.text += decodeXml(source.slice(cursor, end))
      cursor = end
      continue
    }

    if (source.startsWith('<!--', cursor)) {
      const end = source.indexOf('-->', cursor + 4)
      cursor = end === -1 ? source.length : end + 3
      continue
    }

    if (source.startsWith('<![CDATA[', cursor)) {
      const end = source.indexOf(']]>', cursor + 9)
      const textEnd = end === -1 ? source.length : end
      current.text += source.slice(cursor + 9, textEnd)
      cursor = end === -1 ? source.length : end + 3
      continue
    }

    if (source.startsWith('<?', cursor)) {
      const end = source.indexOf('?>', cursor + 2)
      cursor = end === -1 ? source.length : end + 2
      continue
    }

    if (source.startsWith('<!', cursor)) {
      let quote = ''
      let bracketDepth = 0
      let end = cursor + 2
      for (; end < source.length; end++) {
        const char = source[end]
        if (quote) {
          if (char === quote) quote = ''
        } else if (char === '"' || char === "'") {
          quote = char
        } else if (char === '[') {
          bracketDepth++
        } else if (char === ']') {
          bracketDepth--
        } else if (char === '>' && bracketDepth === 0) {
          break
        }
      }
      cursor = end + 1
      continue
    }

    if (source.startsWith('</', cursor)) {
      const end = source.indexOf('>', cursor + 2)
      const closeName = source
        .slice(cursor + 2, end === -1 ? source.length : end)
        .trim()
        .split(/\s+/)[0]
      if (closeName) {
        for (let index = stack.length - 1; index > 0; index--) {
          if (localName(stack[index].name) === localName(closeName)) {
            stack.length = index
            break
          }
        }
      }
      cursor = end === -1 ? source.length : end + 1
      continue
    }

    let quote = ''
    let tagEnd = cursor + 1
    for (; tagEnd < source.length; tagEnd++) {
      const char = source[tagEnd]
      if (quote) {
        if (char === quote) quote = ''
      } else if (char === '"' || char === "'") {
        quote = char
      } else if (char === '>') {
        break
      }
    }
    if (tagEnd >= source.length) break

    let tag = source.slice(cursor + 1, tagEnd).trim()
    const selfClosing = /\/\s*$/.test(tag)
    if (selfClosing) tag = tag.replace(/\/\s*$/, '').trim()
    const nameMatch = tag.match(/^([^\s/>]+)/)
    if (nameMatch) {
      const node: XmlNode = {
        name: nameMatch[1],
        attrs: parseAttributes(tag.slice(nameMatch[0].length)),
        children: [],
        text: '',
      }
      current.children.push(node)
      if (!selfClosing) stack.push(node)
    }
    cursor = tagEnd + 1
  }

  return root
}

function children(node: XmlNode | undefined, name: string): XmlNode[] {
  return node?.children.filter((child) => localName(child.name) === name) ?? []
}

function descendants(node: XmlNode | undefined, name: string): XmlNode[] {
  if (!node) return []
  const result: XmlNode[] = []
  for (const child of node.children) {
    if (localName(child.name) === name) result.push(child)
    result.push(...descendants(child, name))
  }
  return result
}

function textContent(node: XmlNode | undefined): string {
  if (!node) return ''
  return node.text + node.children.map(textContent).join('')
}

function mapQetSymbol(typePath: string): string {
  const t = typePath.toLowerCase()
  if (
    (t.includes('contactor') || t.includes('contacteur')) &&
    (t.includes('coil') || t.includes('bobine'))
  ) {
    return 'contactor_coil'
  }
  if (t.includes('coil') || t.includes('bobine')) return 'coil'
  if (t.includes('pushbutton') || t.includes('button') || t.includes('poussoir')) {
    return t.includes('nc') || t.includes('nf') ? 'pushbutton_nc' : 'pushbutton_no'
  }
  if (t.includes('contact') && (t.includes('nc') || t.includes('nf'))) return 'contact_nc'
  if (t.includes('contact')) return 'contact_no'
  if (t.includes('lamp') || t.includes('voyant') || t.includes('light')) return 'indicator_lamp'
  if (t.includes('breaker') || t.includes('disjoncteur')) return 'breaker_qf'
  if (t.includes('fuse') || t.includes('fusible')) return 'fuse_fu'
  if (t.includes('current_trans') || /(^|[/_.-])ct([/_.-]|$)/.test(t)) return 'ct_secondary'
  if (t.includes('ground') || t.includes('terre') || /(^|[/_.-])pe([/_.-]|$)/.test(t))
    return 'ground_symbol'
  if (t.includes('terminal_strip') || (t.includes('terminal') && t.includes('strip')))
    return 'terminal_strip'
  if (t.includes('terminal') || t.includes('borne')) return 'terminal_block'
  if (t.includes('motor') || t.includes('moteur')) return 'motor'
  return 'generic_component'
}

function inferQetSignalType(
  attrs: Record<string, string>,
  label: string,
  sourceSymbol?: string,
  targetSymbol?: string,
): SignalType {
  const hints = [
    attrs.signalType,
    attrs.signal,
    attrs.type,
    attrs.function,
    attrs.text,
    attrs.color,
    label,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
  const symbols = [sourceSymbol, targetSymbol].filter(Boolean)

  if (
    symbols.includes('ground_symbol') ||
    /(^|[^a-z])(pe|gnd|ground|terre)([^a-z]|$)/.test(hints)
  ) {
    return 'ground'
  }
  if (/(^|[^a-z])(can|canbus|can[-_ ]?bus)([^a-z]|$)/.test(hints)) return 'can_bus'
  if (hints.includes('ethercat')) return 'ethercat'
  if (/(^|[^a-z])(rs[-_ ]?485|modbus)([^a-z]|$)/.test(hints)) return 'rs485'
  if (/(^|[^a-z])(ct|current)([^a-z]|$)/.test(hints) || symbols.includes('ct_secondary'))
    return 'ct_current'
  if (/(^|[^a-z])(vt|voltage)([^a-z]|$)/.test(hints)) return 'vt_voltage'
  if (hints.includes('pwm')) return 'pwm'
  if (/(^|[^a-z])(safety|emergency|estop)([^a-z]|$)/.test(hints)) return 'safety'
  if (hints.includes('shield')) return 'shield'
  if (
    /(^|[^a-z])24\s*v(?:dc)?([^a-z]|$)/.test(hints) ||
    hints.includes('24vdc') ||
    hints.includes('dc24')
  ) {
    return 'power_24v'
  }
  if (/(^|[^a-z])0\s*v([^a-z]|$)/.test(hints)) return 'power_gnd'
  if (
    /(^|[^a-z])(l[123]|n)([^a-z]|$)/.test(hints) ||
    /\b(ac|phase|power|220|230|380|400|415)\b/.test(hints)
  ) {
    return 'ac_power'
  }
  if (
    symbols.includes('motor') &&
    !/(^|[^a-z])(dc|control|io|input|output)([^a-z]|$)/.test(hints)
  ) {
    return 'ac_power'
  }
  if (/(^|[^a-z])(io|input|output|sensor|signal)([^a-z]|$)/.test(hints)) return 'io_signal'
  if (/(^|[^a-z])(dc|control)([^a-z]|$)/.test(hints)) return 'dc_control'
  return 'generic'
}

export interface QetImportResult {
  document: ElecanvsDocument
  warnings: string[]
}

function uniqueId(base: string, used: Set<string>): string {
  let candidate = base
  let suffix = 2
  while (used.has(candidate)) {
    candidate = `${base}_${suffix++}`
  }
  used.add(candidate)
  return candidate
}

/**
 * Clean-room lightweight QElectroTech `.qet` XML importer (works in both Node and Browser).
 * Imports every diagram folio and returns explicit warnings for skipped conductors/unsupported nodes.
 */
export function importQetXmlDetailed(xmlText: string, id = createId('qet')): QetImportResult {
  const root = parseXml(xmlText)
  const project = children(root, 'project')[0] ?? root
  const diagrams = children(project, 'diagram')
  const title = diagrams[0]?.attrs.title || project.attrs.title || '导入的 QElectroTech 图纸'
  const sheets: Sheet[] = []
  const devices: Device[] = []
  const wires: Wire[] = []
  const warnings: string[] = []
  const usedSheetIds = new Set<string>()
  const usedDeviceIds = new Set<string>()
  const terminalsByTerminalId = new Map<string, TerminalReference[]>()
  const diagramContexts: Array<{
    diagram: XmlNode
    folioNumber: string
    terminalsByElement: Map<string, Map<string, TerminalReference[]>>
  }> = []

  // Preserve the historical empty-document behavior when a QET file has no diagram.
  const diagramEntries: Array<XmlNode | undefined> = diagrams.length > 0 ? diagrams : [undefined]

  diagramEntries.forEach((diagram, diagramIndex) => {
    const folioNumber = diagram?.attrs.folio ?? String(diagramIndex + 1)
    const sheetName = diagram?.attrs.title || project.attrs.title || `Folio ${folioNumber}`
    const sheet: Sheet = {
      id: uniqueId(`folio_${folioNumber}`, usedSheetIds),
      name: sheetName,
      folioNumber,
    }
    sheets.push(sheet)
    if (!diagram) return

    const terminalsByElement = new Map<string, Map<string, TerminalReference[]>>()
    const elements = children(children(diagram, 'elements')[0], 'element')

    elements.forEach((element, elementIndex) => {
      const elemIdx = elementIndex + 1
      const uuid = element.attrs.uuid ?? `elem_${diagramIndex + 1}_${elemIdx}`
      const deviceId = uniqueId(`dev_${uuid}`, usedDeviceIds)
      const typePath = element.attrs.type ?? ''
      const x = Math.round(Number(element.attrs.x ?? 120 + elemIdx * 120))
      const y = Math.round(Number(element.attrs.y ?? 160))

      const information = descendants(element, 'elementInformation')
      const labelNode = information.find((node) => node.attrs.name === 'label')
      const commentNode = information.find((node) => node.attrs.name === 'comment')
      const inputs = descendants(element, 'input')
      const tag =
        textContent(labelNode).trim() ||
        inputs.find((node) => node.attrs.text)?.attrs.text ||
        `E${elemIdx}`
      const name =
        textContent(commentNode).trim() ||
        inputs.find((node) => node.attrs.text && node.attrs.text !== tag)?.attrs.text ||
        typePath.split('/').pop()?.replace('.elmt', '') ||
        tag

      const ports: DevicePort[] = []
      const usedPortIds = new Set<string>()
      const elementTerminals =
        terminalsByElement.get(uuid) ?? new Map<string, TerminalReference[]>()
      terminalsByElement.set(uuid, elementTerminals)
      const terminalNodes = descendants(element, 'terminal')
      terminalNodes.forEach((terminal, terminalIndex) => {
        const tIdx = terminalIndex + 1
        const tId = terminal.attrs.id ?? `${uuid}_t${tIdx}`
        const tName = terminal.attrs.name ?? terminal.attrs.text ?? String(tIdx)
        const orientation = terminal.attrs.orientation
        const side: 'top' | 'bottom' | 'left' | 'right' =
          orientation === '0'
            ? 'top'
            : orientation === '2'
              ? 'bottom'
              : orientation === '3'
                ? 'left'
                : 'right'
        const portId = uniqueId(`T${tId}`, usedPortIds)
        ports.push({
          id: portId,
          label: tName || String(tIdx),
          pinNumber: tId,
          side,
          offset: 0.5,
          electricalType: 'terminal',
          optional: true,
        })

        const reference = { deviceId, portId }
        const sameTerminal = elementTerminals.get(tId) ?? []
        sameTerminal.push(reference)
        elementTerminals.set(tId, sameTerminal)

        const globalMatches = terminalsByTerminalId.get(tId) ?? []
        globalMatches.push(reference)
        terminalsByTerminalId.set(tId, globalMatches)
      })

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

      for (const side of ['top', 'bottom', 'left', 'right'] as const) {
        const sameSide = ports.filter((port) => port.side === side)
        sameSide.forEach((port, index) => {
          port.offset =
            sameSide.length === 1
              ? 0.5
              : Number((0.2 + (index / (sameSide.length - 1)) * 0.6).toFixed(3))
        })
      }

      devices.push({
        id: deviceId,
        tag,
        symbolId: mapQetSymbol(typePath),
        name,
        category: 'QET 导入元件',
        width: 100,
        height: Math.max(68, ports.length * 16 + 24),
        x: Number.isFinite(x) ? x : 100 + elemIdx * 120,
        y: Number.isFinite(y) ? y : 160,
        ports,
        meta: { qetUuid: uuid },
        sheetId: sheet.id,
      })
    })

    const unsupportedDiagramNodes = new Map<string, number>()
    for (const child of diagram.children) {
      const name = localName(child.name)
      if (name === 'elements' || name === 'conductors') continue
      unsupportedDiagramNodes.set(name, (unsupportedDiagramNodes.get(name) ?? 0) + 1)
    }
    if (unsupportedDiagramNodes.size > 0) {
      const summary = [...unsupportedDiagramNodes]
        .map(([name, count]) => `${name}×${count}`)
        .join('、')
      warnings.push(`folio ${folioNumber} 不支持的图纸节点 ${summary}，已忽略`)
    }

    const unsupportedElementNodes = new Map<string, number>()
    for (const element of elements) {
      for (const child of element.children) {
        const name = localName(child.name)
        if (name === 'elementInformation' || name === 'terminals') continue
        unsupportedElementNodes.set(name, (unsupportedElementNodes.get(name) ?? 0) + 1)
      }
    }
    if (unsupportedElementNodes.size > 0) {
      const summary = [...unsupportedElementNodes]
        .map(([name, count]) => `${name}×${count}`)
        .join('、')
      warnings.push(`folio ${folioNumber} 不支持的元件节点 ${summary}，已忽略`)
    }

    diagramContexts.push({ diagram, folioNumber, terminalsByElement })
  })

  const deviceById = new Map(devices.map((device) => [device.id, device]))
  diagramContexts.forEach(({ diagram, folioNumber, terminalsByElement }) => {
    const conductors = children(children(diagram, 'conductors')[0], 'conductor')
    conductors.forEach((conductor, conductorIndex) => {
      const attrs = conductor.attrs
      const wIdx = conductorIndex + 1
      const num =
        attrs.num?.trim() || attrs.text?.trim() || textContent(conductor).trim() || `W${wIdx}`
      const elem1 = attrs.element1?.trim() || undefined
      const elem2 = attrs.element2?.trim() || undefined
      const t1 = attrs.terminal1?.trim() || undefined
      const t2 = attrs.terminal2?.trim() || undefined

      const resolveTerminal = (
        elementUuid: string | undefined,
        terminalId: string | undefined,
      ): { reference?: TerminalReference; reason?: string } => {
        if (!terminalId) return { reason: '缺少 terminal id' }
        const matches = elementUuid
          ? terminalsByElement.get(elementUuid)?.get(terminalId)
          : terminalsByTerminalId.get(terminalId)
        if (!matches || matches.length === 0) {
          return {
            reason: elementUuid
              ? `元素 ${elementUuid} 下不存在端子 ${terminalId}`
              : `找不到端子 ${terminalId}`,
          }
        }
        if (matches.length > 1) {
          return {
            reason: elementUuid
              ? `元素 ${elementUuid} 下端子 ${terminalId} 不唯一`
              : `端子 ${terminalId} 在多个元素中重复，无法唯一解析`,
          }
        }
        return { reference: matches[0] }
      }

      const source = resolveTerminal(elem1, t1)
      const target = resolveTerminal(elem2, t2)
      if (!source.reference || !target.reference) {
        const reasons: string[] = []
        if (!source.reference) reasons.push(`端点1 ${source.reason}`)
        if (!target.reference) reasons.push(`端点2 ${target.reason}`)
        warnings.push(
          `folio ${folioNumber} 的 conductor #${wIdx}（${num}）${reasons.join('；')}，已跳过`,
        )
        return
      }

      const src = source.reference
      const dst = target.reference
      const sourceSymbol = deviceById.get(src.deviceId)?.symbolId
      const targetSymbol = deviceById.get(dst.deviceId)?.symbolId

      wires.push({
        id: `qw_${wires.length + 1}`,
        label: num,
        source: src,
        target: dst,
        signalType: inferQetSignalType(attrs, num, sourceSymbol, targetSymbol),
        gauge: attrs.section || undefined,
        color: attrs.color || undefined,
      })
    })
  })

  const warningSummary =
    warnings.length > 0 ? `；导入警告 ${warnings.length} 条：${warnings.join('；')}` : ''
  const document: ElecanvsDocument = {
    schemaVersion: ELECANVS_SCHEMA_VERSION,
    id,
    title,
    domain: 'power-secondary',
    standard: 'IEC 60617',
    metadata: {
      author: 'elecanvs QET importer',
      revision: '0.1',
      updatedAt: new Date().toISOString(),
      description: `从 QElectroTech .qet XML 导入（${devices.length} 个元件，${wires.length} 根导线，${sheets.length} 个 folio）${warningSummary}。`,
    },
    sheets,
    devices,
    nets: [],
    wires,
    harnesses: [],
  }

  return { document, warnings }
}

/** Backward-compatible document-only QET importer. */
export function importQetXml(xmlText: string, id = createId('qet')): ElecanvsDocument {
  return importQetXmlDetailed(xmlText, id).document
}
