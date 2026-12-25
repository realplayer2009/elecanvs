import type { ElecanvsDocument, TerminalKind } from '@elecanvs/ir'
import { getTerminalKindLabel, inspectTerminalStrip, listTerminalStrips } from './engine.js'
import type {
  TerminalShortingGroup,
  TerminalStripView,
  TerminalUnitView,
  TerminalWireEnd,
} from './types.js'

export interface TerminalScheduleUnit extends TerminalUnitView {
  /** Logical shorting groups that contain this unit, copied from the canonical strip view. */
  shortingGroups: TerminalShortingGroup[]
}

export interface TerminalScheduleStrip extends TerminalStripView {
  units: TerminalScheduleUnit[]
}

/** Canonical, browser-safe terminal schedule shared by CSV, workbook and dsh exports. */
export interface TerminalSchedule {
  strips: TerminalScheduleStrip[]
  stripCount: number
  unitCount: number
  usedUnitCount: number
  spareUnitCount: number
  bridgeCount: number
  shortingGroupCount: number
}

export interface TerminalScheduleRow {
  deviceId: string
  tag: string
  name: string
  spec?: string
  location?: string
  number: string
  kind: TerminalKind
  isSpare: boolean
  bridged: boolean
  shortingGroups: TerminalShortingGroup[]
  internalWires: TerminalWireEnd[]
  externalWires: TerminalWireEnd[]
}

export interface TerminalScheduleLabels {
  strip: string
  location: string
  number: string
  kind: string
  bridged: string
  shortingGroups: string
  internalWires: string
  externalWires: string
  status: string
  internalSide: string
  externalSide: string
  shortingBar: string
  jumper: string
  yes: string
  no: string
  spare: string
  inUse: string
  kinds: Record<TerminalKind, string>
}

export const TERMINAL_SCHEDULE_LABELS: Record<'zh' | 'en', TerminalScheduleLabels> = {
  zh: {
    strip: '端子排',
    location: '位置',
    number: '端子号',
    kind: '类型',
    bridged: '短接',
    shortingGroups: '短接组',
    internalWires: '柜内侧接线',
    externalWires: '柜外侧接线',
    status: '状态',
    internalSide: '柜内侧',
    externalSide: '柜外侧',
    shortingBar: '短接片',
    jumper: '跳线',
    yes: '是',
    no: '否',
    spare: '备用',
    inUse: '在用',
    kinds: {
      feed_through: getTerminalKindLabel('feed_through'),
      test: getTerminalKindLabel('test'),
      ground: getTerminalKindLabel('ground'),
      fuse: getTerminalKindLabel('fuse'),
      disconnect: getTerminalKindLabel('disconnect'),
      double_level: getTerminalKindLabel('double_level'),
    },
  },
  en: {
    strip: 'Terminal strip',
    location: 'Location',
    number: 'Terminal no.',
    kind: 'Type',
    bridged: 'Bridged',
    shortingGroups: 'Shorting groups',
    internalWires: 'Internal wiring',
    externalWires: 'External wiring',
    status: 'Status',
    internalSide: 'internal',
    externalSide: 'external',
    shortingBar: 'shorting bar',
    jumper: 'jumper',
    yes: 'Yes',
    no: 'No',
    spare: 'Spare',
    inUse: 'In use',
    kinds: {
      feed_through: 'Feed-through',
      test: 'Test',
      ground: 'Ground',
      fuse: 'Fuse',
      disconnect: 'Disconnect',
      double_level: 'Double-level',
    },
  },
}

/**
 * Build the single normalized schedule used by every terminal export entry point.
 * Connectivity, unit grouping and shorting derivation stay in `inspectTerminalStrip`.
 */
export function buildTerminalSchedule(doc: ElecanvsDocument): TerminalSchedule {
  const strips: TerminalScheduleStrip[] = listTerminalStrips(doc).map((summary) => {
    const view = inspectTerminalStrip(doc, summary.deviceId)
    if (!view) throw new Error(`找不到端子排设备 ${summary.deviceId}`)
    return {
      ...view,
      units: view.units.map((unit) => ({
        ...unit,
        shortingGroups: view.shortingGroups.filter((group) => group.units.includes(unit.number)),
      })),
    }
  })

  return {
    strips,
    stripCount: strips.length,
    unitCount: strips.reduce((sum, strip) => sum + strip.totalUnits, 0),
    usedUnitCount: strips.reduce((sum, strip) => sum + strip.usedUnits, 0),
    spareUnitCount: strips.reduce((sum, strip) => sum + strip.spareUnits, 0),
    bridgeCount: strips.reduce((sum, strip) => sum + strip.bridgeCount, 0),
    shortingGroupCount: strips.reduce((sum, strip) => sum + strip.shortingGroupCount, 0),
  }
}

/** Flatten canonical strips into one row per logical terminal unit. */
export function flattenTerminalSchedule(schedule: TerminalSchedule): TerminalScheduleRow[] {
  return schedule.strips.flatMap((strip) =>
    strip.units.map((unit) => ({
      deviceId: strip.deviceId,
      tag: strip.tag,
      name: strip.name,
      spec: strip.spec,
      location: strip.location,
      number: unit.number,
      kind: unit.kind,
      isSpare: unit.isSpare,
      bridged: unit.bridged,
      shortingGroups: unit.shortingGroups,
      internalWires: unit.internalWires,
      externalWires: unit.externalWires,
    })),
  )
}

export function formatTerminalScheduleWires(wires: TerminalWireEnd[], emptyLabel = ''): string {
  if (wires.length === 0) return emptyLabel
  return wires
    .map((wire) => {
      const gauge = wire.gauge ? `(${wire.gauge})` : ''
      return `${wire.wireLabel}:${wire.peerTag}.${wire.peerPortId}${gauge}`
    })
    .join(' ; ')
}

export function formatTerminalScheduleShortingGroups(
  groups: TerminalShortingGroup[],
  labels: TerminalScheduleLabels = TERMINAL_SCHEDULE_LABELS.zh,
): string {
  return groups
    .map((group) => {
      const side = group.side === 'external' ? labels.externalSide : labels.internalSide
      const kind = group.kind === 'jumper' ? labels.jumper : labels.shortingBar
      const label = group.label ? `，${group.label}` : ''
      return `${group.units.join('-')}（${side}，${kind}${label}）`
    })
    .join(' ; ')
}

function csvEscape(value: string): string {
  return /[",\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value
}

/** Render the whole document as one CSV table with exactly one header row. */
export function renderTerminalScheduleCsv(
  schedule: TerminalSchedule,
  labels: TerminalScheduleLabels = TERMINAL_SCHEDULE_LABELS.zh,
): string {
  const lines = [
    [
      labels.strip,
      labels.location,
      labels.number,
      labels.kind,
      labels.bridged,
      labels.shortingGroups,
      labels.internalWires,
      labels.externalWires,
      labels.status,
    ].join(','),
  ]
  for (const row of flattenTerminalSchedule(schedule)) {
    lines.push(
      [
        row.tag,
        row.location ?? '',
        row.number,
        labels.kinds[row.kind] ?? row.kind,
        row.bridged ? labels.yes : labels.no,
        formatTerminalScheduleShortingGroups(row.shortingGroups, labels),
        formatTerminalScheduleWires(row.internalWires),
        formatTerminalScheduleWires(row.externalWires),
        row.isSpare ? labels.spare : labels.inUse,
      ]
        .map(csvEscape)
        .join(','),
    )
  }
  return lines.join('\n')
}
