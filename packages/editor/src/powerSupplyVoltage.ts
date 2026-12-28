import type { Device } from '@elecanvs/ir'

export const POWER_SUPPLY_OUTPUT_VOLTAGE_OPTIONS = ['DC12V', 'DC24V', 'DC48V'] as const

export interface ParsedPowerSupplyVoltage {
  volts: number
  voltage: string
  positiveLabel: string
}

/** Accept common output-voltage spellings such as 12V, DC 24 V or AC/DC48V. */
export function parsePowerSupplyOutputVoltage(
  value: unknown,
): ParsedPowerSupplyVoltage | undefined {
  const text =
    typeof value === 'number' ? `${value}V` : typeof value === 'string' ? value.trim() : ''
  const match = text.match(/^(?:(?:AC\s*\/\s*)?DC\s*)?(\d+(?:\.\d+)?)\s*V(?:\s*DC)?$/i)
  if (!match) return undefined
  const volts = Number(match[1])
  if (!Number.isFinite(volts) || volts <= 0) return undefined
  const normalized = String(volts)
  return {
    volts,
    voltage: `DC${normalized}V`,
    positiveLabel: `+${normalized}V`,
  }
}

/** Prefer the editable value; older documents derive it from the V+ port. */
export function getPowerSupplyOutputVoltage(device: Device): string {
  const raw = device.meta?.ratedVoltage
  if (raw !== undefined) return String(raw)
  const positive = device.ports.find((port) => port.id === 'V+')
  if (positive?.voltage) return positive.voltage
  if (positive?.label) return positive.label.replace(/^\+/, '')
  return 'DC24V'
}

/** Update the editable rating and keep the visible output ports/spec in sync. */
export function setPowerSupplyOutputVoltage(device: Device, value: string): Device {
  const raw = value.trim()
  const meta = { ...device.meta, ratedVoltage: raw }
  const parsed = parsePowerSupplyOutputVoltage(raw)
  if (!parsed) return { ...device, meta }

  const ports = device.ports.map((port) => {
    if (port.id === 'V+') {
      return { ...port, label: parsed.positiveLabel, voltage: parsed.voltage }
    }
    if (port.id === 'V-') return { ...port, voltage: parsed.voltage }
    return port
  })
  const spec = device.spec?.replace(/DC\s*\d+(?:\.\d+)?\s*V/gi, parsed.voltage)
  return {
    ...device,
    meta,
    ports,
    ...(spec !== undefined ? { spec } : {}),
  }
}
