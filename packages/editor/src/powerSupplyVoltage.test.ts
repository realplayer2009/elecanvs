import { describe, expect, it } from 'vitest'
import type { Device } from '@elecanvs/ir'
import {
  getPowerSupplyOutputVoltage,
  parsePowerSupplyOutputVoltage,
  setPowerSupplyOutputVoltage,
} from './powerSupplyVoltage.js'

const device: Device = {
  id: 'ps1',
  tag: 'PS1',
  symbolId: 'power_supply',
  name: 'AC/DC 开关电源 (PS)',
  category: '电源与配电',
  width: 132,
  height: 92,
  x: 0,
  y: 0,
  spec: 'AC220V/DC24V 10A',
  ports: [
    {
      id: 'L',
      label: 'L',
      side: 'left',
      offset: 0.3,
      electricalType: 'ac_phase',
      voltage: 'AC220V',
    },
    {
      id: 'V+',
      label: '+24V',
      side: 'right',
      offset: 0.3,
      electricalType: 'power_pos',
      voltage: 'DC24V',
    },
    {
      id: 'V-',
      label: '0V',
      side: 'right',
      offset: 0.7,
      electricalType: 'power_neg',
      voltage: 'DC24V',
    },
  ],
}

describe('power supply output voltage', () => {
  it('parses common 12V/24V/48V spellings', () => {
    expect(parsePowerSupplyOutputVoltage('12V')).toMatchObject({
      voltage: 'DC12V',
      positiveLabel: '+12V',
    })
    expect(parsePowerSupplyOutputVoltage('DC 24 V')).toMatchObject({ voltage: 'DC24V' })
    expect(parsePowerSupplyOutputVoltage('AC/DC48V')).toMatchObject({ voltage: 'DC48V' })
    expect(parsePowerSupplyOutputVoltage(5.5)).toMatchObject({ voltage: 'DC5.5V' })
  })

  it('rejects invalid or non-output values', () => {
    expect(parsePowerSupplyOutputVoltage('AC220V')).toBeUndefined()
    expect(parsePowerSupplyOutputVoltage('0V')).toBeUndefined()
    expect(parsePowerSupplyOutputVoltage('')).toBeUndefined()
    expect(parsePowerSupplyOutputVoltage('abc')).toBeUndefined()
  })

  it('derives the current value from older documents without meta', () => {
    expect(getPowerSupplyOutputVoltage(device)).toBe('DC24V')
    expect(getPowerSupplyOutputVoltage({ ...device, meta: { ratedVoltage: 'DC48V' } })).toBe(
      'DC48V',
    )
  })

  it('updates V+/V- labels, voltage and the DC rating in spec', () => {
    const next = setPowerSupplyOutputVoltage(device, 'DC 48V')
    expect(next.meta?.ratedVoltage).toBe('DC 48V')
    expect(next.spec).toBe('AC220V/DC48V 10A')
    expect(next.ports.find((port) => port.id === 'V+')).toMatchObject({
      label: '+48V',
      voltage: 'DC48V',
    })
    expect(next.ports.find((port) => port.id === 'V-')).toMatchObject({
      label: '0V',
      voltage: 'DC48V',
    })
    expect(next.ports.find((port) => port.id === 'L')).toEqual(device.ports[0])
  })

  it('keeps incomplete input editable without changing the electrical ports', () => {
    const next = setPowerSupplyOutputVoltage(device, 'DC 4')
    expect(next.meta?.ratedVoltage).toBe('DC 4')
    expect(next.ports).toBe(device.ports)
    expect(next.spec).toBe(device.spec)
    expect(getPowerSupplyOutputVoltage(next)).toBe('DC 4')
  })
})
