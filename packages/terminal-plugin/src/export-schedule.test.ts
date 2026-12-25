import { describe, expect, it } from 'vitest'
import { validateDocument } from '@elecanvs/ir'
import type { ElecanvsDocument } from '@elecanvs/ir'
import {
  buildTerminalSchedule,
  flattenTerminalSchedule,
  renderTerminalScheduleCsv,
  TERMINAL_SCHEDULE_LABELS,
} from './index.js'
import golden from '../test/fixtures/terminal-schedule-golden.json'

const doc = golden as unknown as ElecanvsDocument

describe('terminal export schedule', () => {
  it('normalizes canonical unit views, spare holes, bridges and shorting groups', () => {
    expect(validateDocument(doc).valid).toBe(true)
    const schedule = buildTerminalSchedule(doc)

    expect(schedule).toMatchObject({
      stripCount: 2,
      unitCount: 7,
      usedUnitCount: 4,
      spareUnitCount: 3,
      bridgeCount: 2,
      shortingGroupCount: 2,
    })
    expect(schedule.strips.map((strip) => [strip.tag, strip.location, strip.totalUnits])).toEqual([
      ['X1', '柜内左侧', 6],
      ['X2', '柜内底部', 1],
    ])

    const x1 = schedule.strips[0]
    expect(x1.units.map((unit) => unit.number)).toEqual(['1', '2', '3', '4', '5', '6'])
    expect(x1.units[0]).toMatchObject({
      kind: 'feed_through',
      isSpare: false,
      bridged: false,
      internalWires: [
        expect.objectContaining({ wireLabel: '101', peerTag: 'PLC1', peerPortId: 'Q0' }),
      ],
      externalWires: [
        expect.objectContaining({ wireLabel: '101', peerTag: 'FIELD1', peerPortId: '1' }),
      ],
    })
    expect(x1.units[1]).toMatchObject({ isSpare: true, bridged: false })
    expect(x1.units[2]).toMatchObject({
      isSpare: false,
      bridged: true,
      shortingGroups: [
        expect.objectContaining({
          groupId: 'sg-24v',
          units: ['3', '4'],
          side: 'external',
          kind: 'shorting_bar',
        }),
      ],
    })
    expect(x1.units[4]).toMatchObject({
      isSpare: true,
      bridged: true,
      shortingGroups: [
        expect.objectContaining({ units: ['5', '6'], side: 'internal', kind: 'jumper' }),
      ],
    })
    expect(schedule.strips[1].units[0]).toMatchObject({
      number: '1',
      kind: 'ground',
      isSpare: false,
      internalWires: [expect.objectContaining({ wireLabel: 'PE', peerTag: 'PE1' })],
      externalWires: [expect.objectContaining({ wireLabel: 'PE', peerTag: 'CABINET_PE' })],
    })

    expect(flattenTerminalSchedule(schedule)).toHaveLength(7)
  })

  it('renders one document-wide CSV table with one header and readable unit rows', () => {
    const schedule = buildTerminalSchedule(doc)
    const csv = renderTerminalScheduleCsv(schedule)
    const lines = csv.split('\n')

    expect(lines).toHaveLength(8)
    expect(lines[0]).toBe('端子排,位置,端子号,类型,短接,短接组,柜内侧接线,柜外侧接线,状态')
    expect(lines.filter((line) => line.startsWith('端子排,'))).toHaveLength(1)
    expect(csv).toContain('X1,柜内左侧,1,直通,否,,101:PLC1.Q0(0.75mm²),101:FIELD1.1(0.75mm²),在用')
    expect(csv).toContain('X1,柜内左侧,2,直通,否,,,,备用')
    expect(csv).toContain('3-4（柜外侧，短接片，24V+）')
    expect(csv).toContain('5-6（柜内侧，跳线，SPARE_LINK）')
    expect(csv).toContain('X2,柜内底部,1,接地')

    const english = renderTerminalScheduleCsv(schedule, TERMINAL_SCHEDULE_LABELS.en)
    expect(english.split('\n')[0]).toBe(
      'Terminal strip,Location,Terminal no.,Type,Bridged,Shorting groups,Internal wiring,External wiring,Status',
    )
    expect(english).toContain('Spare')
    expect(english).toContain('Feed-through')
    expect(english).toContain('Ground')
  })

  it('keeps power-bus peer tags canonical when a device tag collides with the bus id', () => {
    const collision = structuredClone(doc)
    collision.devices.find((device) => device.id === 'field1')!.tag = 'bus-field'
    collision.powerBuses = [
      {
        id: 'bus-field',
        tag: 'WB-PE',
        name: '测试母线',
        conductors: ['L1'],
        signalType: 'ac_power',
        x: 0,
        y: 0,
        width: 100,
        height: 40,
        ports: [
          {
            id: 'L1',
            label: 'L1',
            side: 'bottom',
            offset: 0.5,
            electricalType: 'ac_phase',
          },
        ],
      },
    ]
    collision.wires.find((wire) => wire.id === 'w2')!.target = {
      deviceId: 'bus-field',
      portId: 'L1',
    }

    const unit = buildTerminalSchedule(collision).strips[0].units[0]
    expect(unit.externalWires.find((wire) => wire.wireId === 'w2')?.peerTag).toBe('WB-PE')
  })
})
