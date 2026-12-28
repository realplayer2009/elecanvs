import type { Device, DevicePort } from './types.js'

/**
 * Built-in symbol id of the vertical L/N busbar. The symbol draws L1 and N as
 * two continuous vertical lines, so every port on the L rail shares one
 * conductor and every port on the N rail shares another.
 */
export const RAIL_BUSBAR_SYMBOL_ID = 'bus_ln_vertical'

export type RailBusbarRail = 'phase' | 'neutral'

/** Map a busbar port to the rail it is drawn on (null for unrelated port types). */
export function railOfBusbarPort(port: Pick<DevicePort, 'electricalType'>): RailBusbarRail | null {
  if (port.electricalType === 'ac_phase') return 'phase'
  if (port.electricalType === 'ac_neutral') return 'neutral'
  return null
}

export interface RailBusbarLink {
  rail: RailBusbarRail
  fromPortId: string
  toPortId: string
}

/**
 * Internal conductor links of a vertical L/N busbar: consecutive ports on the
 * same rail (feed-through ports and branch taps alike) are bridged. Ports of
 * other electrical types (for example an added PE port) stay isolated.
 */
export function railBusbarLinks(device: Pick<Device, 'ports'>): RailBusbarLink[] {
  const byRail: Record<RailBusbarRail, string[]> = { phase: [], neutral: [] }
  for (const port of device.ports) {
    const rail = railOfBusbarPort(port)
    if (rail) byRail[rail].push(port.id)
  }
  const links: RailBusbarLink[] = []
  for (const rail of ['phase', 'neutral'] as const) {
    const portIds = byRail[rail]
    for (let index = 1; index < portIds.length; index++) {
      links.push({ rail, fromPortId: portIds[index - 1], toPortId: portIds[index] })
    }
  }
  return links
}

/** True for a device that uses the built-in vertical L/N busbar symbol. */
export function isRailBusbarDevice(device: Pick<Device, 'symbolId'>): boolean {
  return device.symbolId === RAIL_BUSBAR_SYMBOL_ID
}
