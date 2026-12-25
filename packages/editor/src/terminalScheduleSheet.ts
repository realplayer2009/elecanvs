import {
  buildTerminalSchedule,
  flattenTerminalSchedule,
  formatTerminalScheduleShortingGroups,
  formatTerminalScheduleWires,
  renderTerminalScheduleCsv,
  TERMINAL_SCHEDULE_LABELS,
} from '@elecanvs/terminal-plugin'
import type { TerminalSchedule } from '@elecanvs/terminal-plugin'
import type { ElecanvsDocument } from '@elecanvs/ir'

export interface TerminalScheduleSheet {
  columns: Array<{ header: string; width: number }>
  rows: Array<Array<string>>
}

/** Editor CSV entry point, sharing the exact canonical schedule and renderer used by dsh. */
export function buildTerminalScheduleCsv(doc: ElecanvsDocument, lang: 'zh' | 'en' = 'zh'): string {
  return renderTerminalScheduleCsv(buildTerminalSchedule(doc), TERMINAL_SCHEDULE_LABELS[lang])
}

/** Pure worksheet projection; kept separate from exceljs/DOM for cross-entry golden tests. */
export function buildTerminalScheduleSheet(
  schedule: TerminalSchedule,
  lang: 'zh' | 'en' = 'zh',
): TerminalScheduleSheet {
  const labels = TERMINAL_SCHEDULE_LABELS[lang]
  return {
    columns: [
      { header: labels.strip, width: 16 },
      { header: labels.location, width: 20 },
      { header: labels.number, width: 14 },
      { header: labels.kind, width: 14 },
      { header: labels.status, width: 12 },
      { header: labels.bridged, width: 10 },
      { header: labels.shortingGroups, width: 28 },
      { header: labels.internalWires, width: 36 },
      { header: labels.externalWires, width: 36 },
    ],
    rows: flattenTerminalSchedule(schedule).map((row) => [
      row.tag,
      row.location ?? '',
      row.number,
      labels.kinds[row.kind] ?? row.kind,
      row.isSpare ? labels.spare : labels.inUse,
      row.bridged ? labels.yes : labels.no,
      formatTerminalScheduleShortingGroups(row.shortingGroups, labels),
      formatTerminalScheduleWires(row.internalWires),
      formatTerminalScheduleWires(row.externalWires),
    ]),
  }
}
