import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { ElecanvsDocument } from '@elecanvs/ir'
import {
  buildTerminalSchedule,
  formatTerminalScheduleShortingGroups,
  formatTerminalScheduleWires,
  renderTerminalScheduleCsv,
  TERMINAL_SCHEDULE_LABELS,
} from '@elecanvs/terminal-plugin'
import {
  buildTerminalScheduleCsv,
  buildTerminalScheduleSheet,
} from '../../editor/src/terminalScheduleSheet.js'
import golden from '../../terminal-plugin/test/fixtures/terminal-schedule-golden.json'
import { createElecanvsTools } from './index.js'

const doc = golden as unknown as ElecanvsDocument

describe('terminal export cross-entry golden', () => {
  it('keeps dsh JSON/CSV, editor CSV and workbook unit rows semantically identical', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elecanvs-terminal-golden-'))
    try {
      await writeFile(join(dir, 'golden.json'), JSON.stringify(doc), 'utf8')
      const tools = new Map(createElecanvsTools({ rootDir: dir }).map((tool) => [tool.name, tool]))
      const result = (await tools
        .get('elecanvs_terminal_strip')!
        .execute({ path: 'golden.json' })) as {
        strips: ReturnType<typeof buildTerminalSchedule>['strips']
        csv: string
      }

      // The tool boundary must remain lossless JSON (no undefined or class instances).
      expect(JSON.parse(JSON.stringify(result))).toEqual(result)
      const schedule = buildTerminalSchedule(doc)
      expect(result.strips).toEqual(schedule.strips)
      expect(result.strips).toHaveLength(2)
      expect(result.strips.flatMap((strip) => strip.units)).toHaveLength(7)

      const labels = TERMINAL_SCHEDULE_LABELS.zh
      const csv = renderTerminalScheduleCsv(schedule, labels)
      expect(result.csv).toBe(csv)
      expect(result.csv).toBe(buildTerminalScheduleCsv(doc))
      expect(result.csv.split('\n')).toHaveLength(8)
      expect(
        result.csv.split('\n').filter((line) => line.startsWith(`${labels.strip},`)),
      ).toHaveLength(1)

      const sheet = buildTerminalScheduleSheet(schedule)
      const dshRows = result.strips.flatMap((strip) =>
        strip.units.map((unit) => ({
          tag: strip.tag,
          number: unit.number,
          status: unit.isSpare ? labels.spare : labels.inUse,
          bridged: unit.bridged ? labels.yes : labels.no,
          shorting: formatTerminalScheduleShortingGroups(unit.shortingGroups, labels),
          internal: formatTerminalScheduleWires(unit.internalWires),
          external: formatTerminalScheduleWires(unit.externalWires),
        })),
      )
      expect(sheet.rows).toHaveLength(dshRows.length)
      expect(sheet.rows.map((row) => [row[0], row[2]])).toEqual(
        dshRows.map((row) => [row.tag, row.number]),
      )
      expect(sheet.rows.map((row) => [row[4], row[5], row[6], row[7], row[8]])).toEqual(
        dshRows.map((row) => [row.status, row.bridged, row.shorting, row.internal, row.external]),
      )
      expect(sheet.rows.find((row) => row[0] === 'X1' && row[2] === '2')?.[4]).toBe('备用')
      expect(sheet.rows.find((row) => row[0] === 'X1' && row[2] === '3')?.[6]).toContain('3-4')
      expect(sheet.rows.find((row) => row[0] === 'X1' && row[2] === '5')?.[6]).toContain('5-6')
      expect(sheet.rows.find((row) => row[0] === 'X2')?.[7]).toContain('PE1.1')
      expect(sheet.rows.find((row) => row[0] === 'X2')?.[8]).toContain('CABINET_PE.1')
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
