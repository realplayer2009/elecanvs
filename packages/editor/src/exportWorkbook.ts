import { generateTerminalStrips, resolveWireEndpoint } from '@elecanvs/ir'
import type { ElecanvsDocument } from '@elecanvs/ir'
import { downloadBlob, sanitizeFileName } from './exportImage.js'
import { localize } from './i18n.js'

export interface WorkbookExportResult {
  ok: boolean
  sizeBytes?: number
  message: string
}

function styleHeader(sheet: import('exceljs').Worksheet): void {
  sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } }
  sheet.getRow(1).fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF0F172A' },
  }
  sheet.getRow(1).alignment = { vertical: 'middle', horizontal: 'center' }
  sheet.views = [{ state: 'frozen', ySplit: 1 }]
}

/** Build the BOM / wire list / terminal schedule workbook from the IR document. */
export async function buildWorkbookXlsx(
  doc: ElecanvsDocument,
): Promise<import('exceljs').Workbook> {
  const { Workbook } = await import('exceljs')
  const workbook = new Workbook()
  workbook.creator = 'elecanvs'
  workbook.created = new Date()

  const info = workbook.addWorksheet(localize('文档信息'))
  info.columns = [
    { header: localize('字段'), width: 20 },
    { header: localize('内容'), width: 64 },
  ]
  info.addRows([
    [localize('文档名称'), doc.title],
    [localize('文档 ID'), doc.id],
    [localize('标准'), doc.standard],
    [localize('版本'), doc.metadata.revision ?? ''],
    [localize('设备数'), doc.devices.length],
    [localize('导线数'), doc.wires.length],
    [localize('端子排数'), generateTerminalStrips(doc).length],
    [localize('导出时间'), new Date().toLocaleString()],
  ])
  styleHeader(info)

  const bom = workbook.addWorksheet('BOM')
  bom.columns = [
    { header: localize('序号'), width: 8 },
    { header: localize('名称'), width: 24 },
    { header: localize('符号类型'), width: 24 },
    { header: localize('型号/规格'), width: 28 },
    { header: localize('厂商'), width: 22 },
    { header: localize('数量'), width: 8 },
    { header: localize('位号列表'), width: 48 },
  ]
  const bomGroups = new Map<
    string,
    { name: string; symbolId: string; spec: string; manufacturer: string; tags: string[] }
  >()
  for (const device of doc.devices) {
    if (
      device.symbolId === 'dc_bus_pos' ||
      device.symbolId === 'dc_bus_neg' ||
      device.symbolId === 'ground_symbol'
    ) {
      continue
    }
    const key = `${device.symbolId}||${device.spec ?? ''}||${device.manufacturer ?? ''}`
    const group = bomGroups.get(key)
    if (group) {
      group.tags.push(device.tag)
    } else {
      bomGroups.set(key, {
        name: device.name,
        symbolId: device.symbolId,
        spec: device.spec ?? '',
        manufacturer: device.manufacturer ?? '',
        tags: [device.tag],
      })
    }
  }
  Array.from(bomGroups.values()).forEach((group, index) => {
    bom.addRow([
      index + 1,
      group.name,
      group.symbolId,
      group.spec,
      group.manufacturer,
      group.tags.length,
      group.tags.join(' / '),
    ])
  })
  styleHeader(bom)

  const wires = workbook.addWorksheet(localize('接线表'))
  wires.columns = [
    { header: localize('线号'), width: 16 },
    { header: localize('导线 ID'), width: 20 },
    { header: localize('源设备'), width: 18 },
    { header: localize('源引脚'), width: 14 },
    { header: localize('目标设备'), width: 18 },
    { header: localize('目标引脚'), width: 14 },
    { header: localize('网络'), width: 18 },
    { header: localize('信号类型'), width: 14 },
    { header: localize('电压'), width: 12 },
    { header: localize('线径'), width: 12 },
    { header: localize('线色'), width: 12 },
    { header: localize('屏蔽'), width: 8 },
    { header: localize('线束'), width: 18 },
    { header: localize('备注'), width: 32 },
  ]
  const nets = new Map(doc.nets.map((net) => [net.id, net]))
  const harnesses = new Map(doc.harnesses.map((harness) => [harness.id, harness]))
  for (const wire of doc.wires) {
    const source = resolveWireEndpoint(doc, wire.source)
    const target = resolveWireEndpoint(doc, wire.target)
    const net = wire.netId ? nets.get(wire.netId) : undefined
    const harness = wire.harnessId ? harnesses.get(wire.harnessId) : undefined
    wires.addRow([
      wire.label,
      wire.id,
      source?.tag ?? wire.source.deviceId,
      wire.source.portId,
      target?.tag ?? wire.target.deviceId,
      wire.target.portId,
      net?.name ?? wire.netId ?? '',
      wire.signalType,
      wire.voltage ?? net?.voltage ?? '',
      wire.gauge ?? '',
      wire.color ?? '',
      wire.shielded ? localize('是') : localize('否'),
      harness?.tag ?? '',
      wire.notes ?? '',
    ])
  }
  styleHeader(wires)

  const terminals = workbook.addWorksheet(localize('端子排'))
  terminals.columns = [
    { header: localize('端子排'), width: 16 },
    { header: localize('位置'), width: 20 },
    { header: localize('端子号'), width: 14 },
    { header: localize('侧别'), width: 12 },
    { header: localize('线号'), width: 16 },
    { header: localize('对端设备'), width: 20 },
    { header: localize('对端引脚'), width: 14 },
    { header: localize('线径'), width: 12 },
    { header: localize('线色'), width: 12 },
  ]
  for (const strip of generateTerminalStrips(doc)) {
    for (const row of strip.rows) {
      if (row.connections.length === 0) {
        terminals.addRow([
          strip.tag,
          strip.location ?? '',
          row.portLabel,
          row.side,
          '',
          localize('(备用/空)'),
          '',
          '',
          '',
        ])
      } else {
        for (const connection of row.connections) {
          terminals.addRow([
            strip.tag,
            strip.location ?? '',
            row.portLabel,
            row.side,
            connection.wireLabel,
            connection.peerTag,
            connection.peerPortId,
            connection.gauge ?? '',
            connection.color ?? '',
          ])
        }
      }
    }
  }
  styleHeader(terminals)

  for (const sheet of workbook.worksheets) {
    if (sheet.rowCount > 1) {
      sheet.autoFilter = `A1:${sheet.getColumn(sheet.columnCount).letter}${sheet.rowCount}`
    }
  }

  return workbook
}

export async function exportWorkbookXlsx(
  doc: ElecanvsDocument,
  fileBaseName: string,
): Promise<WorkbookExportResult> {
  try {
    const workbook = await buildWorkbookXlsx(doc)
    const buffer = await workbook.xlsx.writeBuffer()
    const blob = new Blob([new Uint8Array(buffer as ArrayBuffer)], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    })
    const filename = `${sanitizeFileName(fileBaseName)}.xlsx`
    downloadBlob(blob, filename)
    return {
      ok: true,
      sizeBytes: blob.size,
      message: localize('已导出 {name}（{size}）', {
        name: filename,
        size: `${(blob.size / 1024).toFixed(1)} KB`,
      }),
    }
  } catch (err) {
    return {
      ok: false,
      message: localize('导出 XLSX 失败：{msg}', {
        msg: err instanceof Error ? err.message : String(err),
      }),
    }
  }
}
