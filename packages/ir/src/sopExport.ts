import { buildCrossReferenceIndex } from './autoNumber.js'
import { findDiagramEntity, resolveWireEndpoint } from './entities.js'
import { getDefaultSheetId, getDocumentSheets, resolveItemSheetId } from './sheets.js'
import { isTerminalCardDevice, terminalCardRows } from './terminalCardTemplate.js'
import type { ElecanvsDocument } from './types.js'

export interface SopExportOptions {
  /** Fixed calendar date for reproducible output. */
  date?: string
}

function csvCell(value: string | number | boolean | undefined): string {
  const text = String(value ?? '')
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

function mdCell(value: string | number | undefined): string {
  return String(value ?? '')
    .replace(/\r?\n/g, ' / ')
    .replace(/\|/g, '\\|')
}

/**
 * Generate a field-ready CSV wiring SOP checklist with IEC/GB sheet and zone
 * coordinates for both endpoints of every wire.
 */
export function exportWiringSopCsv(doc: ElecanvsDocument): string {
  const defaultSheetId = getDefaultSheetId(doc)
  const crossRef = buildCrossReferenceIndex(doc)
  const header = [
    'checked',
    'wireLabel',
    'signalType',
    'gauge',
    'color',
    'shielded',
    'fromTag',
    'fromPort',
    'fromSheet',
    'fromZone',
    'toTag',
    'toPort',
    'toSheet',
    'toZone',
  ]
  const rows: string[] = [header.join(',')]
  for (const wire of doc.wires) {
    const src = resolveWireEndpoint(doc, wire.source)
    const dst = resolveWireEndpoint(doc, wire.target)
    const srcEntity = findDiagramEntity(doc, wire.source.deviceId)
    const dstEntity = findDiagramEntity(doc, wire.target.deviceId)
    const srcSheet = srcEntity ? resolveItemSheetId(srcEntity.source.sheetId, defaultSheetId) : ''
    const dstSheet = dstEntity ? resolveItemSheetId(dstEntity.source.sheetId, defaultSheetId) : ''
    const srcZone = crossRef.zoneByDeviceId.get(wire.source.deviceId)?.zone ?? ''
    const dstZone = crossRef.zoneByDeviceId.get(wire.target.deviceId)?.zone ?? ''
    rows.push(
      [
        '[ ]',
        wire.label || wire.id,
        wire.signalType,
        wire.gauge ?? '',
        wire.color ?? '',
        wire.shielded ? 'yes' : 'no',
        src?.tag ?? wire.source.deviceId,
        wire.source.portId,
        srcSheet,
        srcZone,
        dst?.tag ?? wire.target.deviceId,
        wire.target.portId,
        dstSheet,
        dstZone,
      ]
        .map(csvCell)
        .join(','),
    )
  }
  return `${rows.join('\n')}\n`
}

/**
 * Generate a printable Markdown SOP wiring & commissioning checklist tailored
 * for robotics cabinets, power-plant secondary panels and field assembly.
 */
export function exportWiringSopMarkdown(
  doc: ElecanvsDocument,
  options: SopExportOptions = {},
): string {
  const date = options.date ?? '1970-01-01'
  const sheets = getDocumentSheets(doc)
  const defaultSheetId = getDefaultSheetId(doc)
  const crossRef = buildCrossReferenceIndex(doc)
  const lines: string[] = [
    `# 现场接线与核对 SOP — ${doc.title}`,
    '',
    `- **项目 / 图名**：${doc.title}`,
    `- **标准**：${doc.standard}`,
    `- **图纸 / 器件 / 导线**：${sheets.length} 页 · ${doc.devices.length} 台 · ${doc.wires.length} 根`,
    `- **导出日期**：${date}`,
    '',
    '## 1. 图纸索引',
    '',
    '| 页码 | 图纸名称 | 类型 | 器件数 | 导线数 |',
    '| --- | --- | --- | ---: | ---: |',
  ]

  for (const sheet of sheets) {
    const devIds = new Set(
      doc.devices
        .filter((d) => resolveItemSheetId(d.sheetId, defaultSheetId) === sheet.id)
        .map((d) => d.id),
    )
    const wireCount = doc.wires.filter(
      (w) => devIds.has(w.source.deviceId) || devIds.has(w.target.deviceId),
    ).length
    lines.push(
      `| ${mdCell(sheet.folioNumber ?? sheet.id)} | ${mdCell(sheet.name)} | ${mdCell(sheet.sheetKind ?? 'detail')} | ${devIds.size} | ${wireCount} |`,
    )
  }

  lines.push(
    '',
    '## 2. 器件定位与跨页互引表',
    '',
    '| 位号 | 名称 | 规格 | 制造商 | 安装位置 | 图纸/分区 | 关联互引 |',
    '| --- | --- | --- | --- | --- | --- | --- |',
  )

  for (const device of doc.devices) {
    const zone = crossRef.zoneByDeviceId.get(device.id)
    const partners = (crossRef.byDeviceId.get(device.id) ?? [])
      .map((member) => `${member.tag} (${member.refText})`)
      .join('；')
    lines.push(
      `| ${mdCell(device.tag)} | ${mdCell(device.name)} | ${mdCell(device.spec ?? '-')} | ${mdCell(device.manufacturer ?? '-')} | ${mdCell(device.location ?? '-')} | ${mdCell(zone?.refText ?? '-')} | ${mdCell(partners || '-')} |`,
    )
  }

  lines.push(
    '',
    '## 3. 逐线施工与导通核对清单',
    '',
    '| 核对 | 线号 | 信号 | 线径/颜色 | 起点（位号.端子 · 分区） | 终点（位号.端子 · 分区） | 屏蔽 |',
    '| --- | --- | --- | --- | --- | --- | --- |',
  )

  for (const wire of doc.wires) {
    const src = resolveWireEndpoint(doc, wire.source)
    const dst = resolveWireEndpoint(doc, wire.target)
    const srcRef = crossRef.zoneByDeviceId.get(wire.source.deviceId)?.refText ?? ''
    const dstRef = crossRef.zoneByDeviceId.get(wire.target.deviceId)?.refText ?? ''
    const spec = [wire.gauge, wire.color].filter(Boolean).join(' / ') || '-'
    const fromLabel = `${src?.tag ?? wire.source.deviceId}.${wire.source.portId}${srcRef ? ` (${srcRef})` : ''}`
    const toLabel = `${dst?.tag ?? wire.target.deviceId}.${wire.target.portId}${dstRef ? ` (${dstRef})` : ''}`
    lines.push(
      `| [ ] | ${mdCell(wire.label || wire.id)} | ${mdCell(wire.signalType)} | ${mdCell(spec)} | ${mdCell(fromLabel)} | ${mdCell(toLabel)} | ${wire.shielded ? '是' : '否'} |`,
    )
  }

  lines.push(
    '',
    '## 4. 签收确认',
    '',
    '- [ ] 器件安装位置与位号标签核对完成',
    '- [ ] 全部导线压接牢固、线号套管清晰且与清单一致',
    '- [ ] 万用表通断 / 绝缘检查无短路与虚接',
    '- 接线人：____________  核对人：____________  日期：____________',
    '',
  )

  const strips = doc.devices.filter(isTerminalCardDevice)
  if (strips.length > 0) {
    const rows = terminalCardRows(doc)
    lines.push('## 附录：端子排接线核对表', '')
    for (const strip of strips) {
      lines.push(
        `### ${mdCell(strip.tag)} · ${mdCell(strip.name)}`,
        '',
        '| 核对 | 位置 | 柜内线号 | 柜内去向 | 柜外线号 | 柜外去向 | 桥接组 |',
        '| --- | --- | --- | --- | --- | --- | --- |',
      )
      for (const row of rows.filter((r) => r.deviceId === strip.id)) {
        lines.push(
          `| [ ] | ${mdCell(row.position)} | ${mdCell(row.internalWires || '-')} | ${mdCell(row.internalTargets || '-')} | ${mdCell(row.externalWires || '-')} | ${mdCell(row.externalTargets || '-')} | ${mdCell(row.bridgeGroups || '-')} |`,
        )
      }
      lines.push('')
    }
  }

  return lines.join('\n')
}
