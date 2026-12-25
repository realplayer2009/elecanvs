import type {
  CrossSheetReference,
  Device,
  ElecanvsDocument,
  GroupBox,
  PowerBus,
} from '@elecanvs/ir'

/**
 * Domain-level document commands. Each command is a pure transition from the
 * current committed document to the next one, so canvas hooks only describe
 * intent ("add this device", "delete this entity") and never hand-assemble the
 * document shape themselves.
 */
export type EditorDocumentCommand =
  | { type: 'add-device'; device: Device }
  | { type: 'add-group'; group: GroupBox }
  | { type: 'add-reference'; reference: CrossSheetReference }
  | { type: 'add-power-bus'; bus: PowerBus }
  | { type: 'update-device'; device: Device }
  | { type: 'delete-entity'; id: string }

export function applyEditorDocumentCommand(
  doc: ElecanvsDocument,
  command: EditorDocumentCommand,
): ElecanvsDocument {
  switch (command.type) {
    case 'add-device':
      return { ...doc, devices: [...doc.devices, command.device] }
    case 'add-group':
      return { ...doc, groups: [...(doc.groups ?? []), command.group] }
    case 'add-reference':
      return { ...doc, references: [...(doc.references ?? []), command.reference] }
    case 'add-power-bus':
      return { ...doc, powerBuses: [...(doc.powerBuses ?? []), command.bus] }
    case 'update-device':
      if (!doc.devices.some((device) => device.id === command.device.id)) return doc
      return {
        ...doc,
        devices: doc.devices.map((device) =>
          device.id === command.device.id ? command.device : device,
        ),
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
  }
}
