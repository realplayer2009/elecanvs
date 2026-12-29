import type {
  CrossSheetReference,
  Device,
  ElecanvsDocument,
  GroupBox,
  PowerBus,
  Sheet,
  TerminalKind,
  Wire,
} from '@elecanvs/ir'
import { isDeviceTagLocked, preserveDeviceTagLock } from '@elecanvs/ir'
import {
  appendTerminals,
  autoRenumberTerminals,
  clearTerminalShortings,
  configureTerminalStrip,
  removeTerminalShorting,
  resetTerminalStripUnitPitch,
  setTerminalShortings,
} from '@elecanvs/terminal-plugin'
import type {
  TerminalShortingGroupInput,
  TerminalShortingSide,
  TerminalStripSpec,
} from '@elecanvs/terminal-plugin'
import { configureRelayStrip } from './relayStrip.js'
import type { RelayStripSpec } from './relayStrip.js'
import { resizeNotePointDevice } from './notePoint.js'
import { resizeTextAnnotationDevice } from './textAnnotation.js'

export type DevicePatch = Partial<Omit<Device, 'id'>>
export type GroupPatch = Partial<Omit<GroupBox, 'id'>>
export type ReferencePatch = Partial<Omit<CrossSheetReference, 'id'>>
export type WirePatch = Partial<Omit<Wire, 'id'>>
export type PowerBusPatch = Partial<Omit<PowerBus, 'id'>>
export type SheetPatch = Partial<Omit<Sheet, 'id'>>
export type DocumentPatch = Partial<
  Pick<ElecanvsDocument, 'title' | 'standard' | 'domain' | 'metadata'>
>
export type SheetClearKey = 'paperSize' | 'standard'
export type TerminalShortingRef = {
  groupId?: string
  units?: Array<string | number>
  side?: TerminalShortingSide
}
/** Meta patch: a key set to undefined removes it from the device meta. */
export type DeviceMetaPatch = Record<string, string | number | boolean | undefined>

/**
 * Domain-level document commands. Each command is a pure transition from the
 * current committed document to the next one, so panels and canvas hooks only
 * describe intent ("rename this device", "apply these shorting groups") and
 * never hand-assemble the document shape themselves. Domain rules that already
 * live in an engine (terminal strips, relay strips) are delegated to it here so
 * there is a single write path.
 */
export type EditorDocumentCommand =
  | { type: 'add-device'; device: Device }
  | { type: 'add-group'; group: GroupBox }
  | { type: 'add-reference'; reference: CrossSheetReference }
  | { type: 'add-power-bus'; bus: PowerBus }
  | { type: 'update-device'; device: Device }
  | { type: 'patch-device'; id: string; patch: DevicePatch }
  | { type: 'patch-device-meta'; id: string; meta: DeviceMetaPatch }
  | { type: 'patch-group'; id: string; patch: GroupPatch }
  | { type: 'patch-reference'; id: string; patch: ReferencePatch }
  | { type: 'patch-wire'; id: string; patch: WirePatch }
  | { type: 'patch-power-bus'; id: string; patch: PowerBusPatch }
  | { type: 'patch-sheet'; id: string; patch: SheetPatch; clear?: SheetClearKey[] }
  | { type: 'patch-document'; patch: DocumentPatch }
  | { type: 'delete-entity'; id: string }
  | { type: 'terminal-append'; tag: string; count: number; kind?: TerminalKind }
  | { type: 'terminal-renumber'; tag: string }
  | { type: 'terminal-clear-shortings'; tag: string }
  | { type: 'terminal-set-shortings'; tag: string; groups: TerminalShortingGroupInput[] }
  | { type: 'terminal-remove-shorting'; tag: string; ref: TerminalShortingRef }
  | { type: 'terminal-configure'; tag: string; patch: Partial<TerminalStripSpec> }
  | { type: 'terminal-reset-pitch'; tag: string }
  | { type: 'relay-configure'; deviceId: string; patch: Partial<RelayStripSpec> }

/** Shallow-merge a patch into an entity; keys explicitly set to undefined are removed. */
function applyEntityPatch<T extends { id: string }>(base: T, patch: Partial<Omit<T, 'id'>>): T {
  const next: Record<string, unknown> = { ...base }
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) delete next[key]
    else next[key] = value
  }
  return next as unknown as T
}

function applyDeviceChanges(current: Device, changes: Partial<Omit<Device, 'id'>>): Device {
  const preserved = preserveDeviceTagLock(current, changes)
  return applyEntityPatch(
    current,
    isDeviceTagLocked(current) ? { ...preserved, tag: current.tag } : preserved,
  )
}

/** Drop wires whose endpoint points at a port the device no longer exposes. */
function pruneWiresForDevice(doc: ElecanvsDocument, deviceId: string): Wire[] {
  const device = doc.devices.find((item) => item.id === deviceId)
  if (!device) return doc.wires
  const portIds = new Set(device.ports.map((port) => port.id))
  const next = doc.wires.filter(
    (wire) =>
      !(wire.source.deviceId === deviceId && !portIds.has(wire.source.portId)) &&
      !(wire.target.deviceId === deviceId && !portIds.has(wire.target.portId)),
  )
  return next.length === doc.wires.length ? doc.wires : next
}

/** Drop wires whose endpoint points at a power-bus port the bus no longer exposes. */
function pruneWiresForBus(doc: ElecanvsDocument, busId: string): Wire[] {
  const bus = doc.powerBuses?.find((item) => item.id === busId)
  if (!bus) return doc.wires
  const portIds = new Set((bus.ports ?? []).map((port) => port.id))
  const next = doc.wires.filter(
    (wire) =>
      !(wire.source.deviceId === busId && !portIds.has(wire.source.portId)) &&
      !(wire.target.deviceId === busId && !portIds.has(wire.target.portId)),
  )
  return next.length === doc.wires.length ? doc.wires : next
}

export function applyEditorDocumentCommand(
  doc: ElecanvsDocument,
  command: EditorDocumentCommand,
): ElecanvsDocument {
  switch (command.type) {
    case 'add-device':
      return { ...doc, devices: [...doc.devices, resizeTextAnnotationDevice(command.device)] }
    case 'add-group':
      return { ...doc, groups: [...(doc.groups ?? []), command.group] }
    case 'add-reference':
      return { ...doc, references: [...(doc.references ?? []), command.reference] }
    case 'add-power-bus':
      return { ...doc, powerBuses: [...(doc.powerBuses ?? []), command.bus] }
    case 'update-device': {
      if (!doc.devices.some((device) => device.id === command.device.id)) return doc
      const current = doc.devices.find((device) => device.id === command.device.id)!
      const devices = doc.devices.map((device) =>
        device.id === command.device.id
          ? resizeTextAnnotationDevice(
              isDeviceTagLocked(current)
                ? applyDeviceChanges(current, command.device)
                : command.device,
            )
          : device,
      )
      return { ...doc, devices, wires: pruneWiresForDevice({ ...doc, devices }, command.device.id) }
    }
    case 'patch-device': {
      const current = doc.devices.find((device) => device.id === command.id)
      if (!current) return doc
      // Note points re-measure their height from the text they carry, so any
      // name/size/meta change keeps the box in sync with its content.
      const next = resizeTextAnnotationDevice(
        resizeNotePointDevice(applyDeviceChanges(current, command.patch)),
      )
      const devices = doc.devices.map((device) => (device.id === command.id ? next : device))
      return {
        ...doc,
        devices,
        wires: command.patch.ports
          ? pruneWiresForDevice({ ...doc, devices }, command.id)
          : doc.wires,
      }
    }
    case 'patch-device-meta': {
      const current = doc.devices.find((device) => device.id === command.id)
      if (!current) return doc
      const meta: Record<string, string | number | boolean> = { ...current.meta }
      for (const [key, value] of Object.entries(command.meta)) {
        if (value === undefined) delete meta[key]
        else meta[key] = value
      }
      const next = resizeTextAnnotationDevice(resizeNotePointDevice({ ...current, meta }))
      return {
        ...doc,
        devices: doc.devices.map((device) => (device.id === command.id ? next : device)),
      }
    }
    case 'patch-group': {
      if (!doc.groups?.some((group) => group.id === command.id)) return doc
      return {
        ...doc,
        groups: doc.groups.map((group) =>
          group.id === command.id ? applyEntityPatch(group, command.patch) : group,
        ),
      }
    }
    case 'patch-reference': {
      if (!doc.references?.some((reference) => reference.id === command.id)) return doc
      return {
        ...doc,
        references: doc.references.map((reference) =>
          reference.id === command.id ? applyEntityPatch(reference, command.patch) : reference,
        ),
      }
    }
    case 'patch-wire': {
      if (!doc.wires.some((wire) => wire.id === command.id)) return doc
      return {
        ...doc,
        wires: doc.wires.map((wire) =>
          wire.id === command.id ? applyEntityPatch(wire, command.patch) : wire,
        ),
      }
    }
    case 'patch-power-bus': {
      if (!doc.powerBuses?.some((bus) => bus.id === command.id)) return doc
      const powerBuses = doc.powerBuses.map((bus) =>
        bus.id === command.id ? applyEntityPatch(bus, command.patch) : bus,
      )
      const nextDoc = { ...doc, powerBuses }
      return command.patch.ports
        ? { ...nextDoc, wires: pruneWiresForBus(nextDoc, command.id) }
        : nextDoc
    }
    case 'patch-sheet': {
      if (!doc.sheets?.some((sheet) => sheet.id === command.id)) return doc
      const sheets = doc.sheets.map((sheet) => {
        if (sheet.id !== command.id) return sheet
        const next = applyEntityPatch(sheet, command.patch)
        for (const key of command.clear ?? []) delete next[key]
        return next
      })
      return { ...doc, sheets }
    }
    case 'patch-document':
      return {
        ...doc,
        ...command.patch,
        metadata: {
          ...doc.metadata,
          ...(command.patch.metadata ?? {}),
          updatedAt: new Date().toISOString(),
        },
      }
    case 'delete-entity': {
      const id = command.id
      return {
        ...doc,
        devices: doc.devices.filter((device) => device.id !== id),
        groups: doc.groups?.filter((group) => group.id !== id),
        references: doc.references?.filter((reference) => reference.id !== id),
        powerBuses: doc.powerBuses?.filter((bus) => bus.id !== id),
        wires: doc.wires.filter(
          (wire) => wire.id !== id && wire.source.deviceId !== id && wire.target.deviceId !== id,
        ),
      }
    }
    case 'terminal-append':
      return appendTerminals(doc, command.tag, command.count, command.kind)
    case 'terminal-renumber':
      return autoRenumberTerminals(doc, command.tag)
    case 'terminal-clear-shortings':
      return clearTerminalShortings(doc, command.tag)
    case 'terminal-set-shortings': {
      const result = setTerminalShortings(doc, command.tag, command.groups)
      return result.ok ? result.document : doc
    }
    case 'terminal-remove-shorting': {
      const result = removeTerminalShorting(doc, command.tag, command.ref)
      return result.ok ? result.document : doc
    }
    case 'terminal-configure': {
      const result = configureTerminalStrip(doc, command.tag, command.patch)
      return result.ok ? result.document : doc
    }
    case 'terminal-reset-pitch': {
      const result = resetTerminalStripUnitPitch(doc, command.tag)
      return result.ok ? result.document : doc
    }
    case 'relay-configure': {
      const result = configureRelayStrip(doc, command.deviceId, command.patch)
      return result.ok ? result.document : doc
    }
  }
}
