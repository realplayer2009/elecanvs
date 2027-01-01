import { getDefaultSheetId, getDocumentSheets, resolveItemSheetId } from '@elecanvs/ir'
import type { ElecanvsDocument } from '@elecanvs/ir'

export interface CanvasSearchHit {
  kind: 'sheet' | 'device' | 'wire'
  id: string
  sheetId: string
  label: string
  description: string
  score: number
}

export interface SearchCanvasEntitiesOptions {
  /** Max sheet hits returned when query is empty. */
  emptySheetLimit?: number
  /** Max total hits returned for a non-empty query. */
  limit?: number
}

function matchScore(needle: string, primary: string, secondary: string): number {
  const p = primary.toLocaleLowerCase()
  const s = secondary.toLocaleLowerCase()
  if (p === needle) return 100
  if (p.startsWith(needle)) return 80
  if (p.includes(needle)) return 60
  if (s.includes(needle)) return 30
  return 0
}

/**
 * Search sheets, devices (tag / name / spec / manufacturer / ports), power
 * buses and wires (label / netId / endpoint tags) across every sheet of the
 * document so the Command Palette doubles as a fast cross-sheet jump bar.
 */
export function searchCanvasEntities(
  doc: ElecanvsDocument,
  rawQuery: string,
  options?: SearchCanvasEntitiesOptions,
): CanvasSearchHit[] {
  const query = rawQuery.trim().toLocaleLowerCase()
  const sheets = getDocumentSheets(doc)
  const defaultSheetId = getDefaultSheetId(doc)

  if (!query) {
    const emptyLimit = options?.emptySheetLimit ?? 6
    return sheets.slice(0, emptyLimit).map((sheet, index) => ({
      kind: 'sheet',
      id: sheet.id,
      sheetId: sheet.id,
      label: `${sheet.id} · ${sheet.name}`,
      description: sheet.folioNumber ? `Folio ${sheet.folioNumber}` : sheet.id,
      score: 10 - index * 0.01,
    }))
  }

  const limit = options?.limit ?? 30
  const hits: CanvasSearchHit[] = []
  const deviceById = new Map(doc.devices.map((d) => [d.id, d]))
  const busById = new Map((doc.powerBuses ?? []).map((b) => [b.id, b]))
  const sheetNameById = new Map(sheets.map((s) => [s.id, s.name]))

  const entityTag = (id: string) => deviceById.get(id)?.tag || busById.get(id)?.tag || id
  const entitySheet = (id: string) => {
    const dev = deviceById.get(id)
    if (dev) return resolveItemSheetId(dev.sheetId, defaultSheetId)
    const bus = busById.get(id)
    if (bus) return resolveItemSheetId(bus.sheetId, defaultSheetId)
    return defaultSheetId
  }

  for (const sheet of sheets) {
    const primary = `${sheet.id} ${sheet.name}`
    const secondary = [sheet.folioNumber, sheet.description].filter(Boolean).join(' ')
    const score = matchScore(query, primary, secondary)
    if (score > 0) {
      hits.push({
        kind: 'sheet',
        id: sheet.id,
        sheetId: sheet.id,
        label: `${sheet.id} · ${sheet.name}`,
        description: sheet.folioNumber ? `Folio ${sheet.folioNumber}` : 'Sheet',
        score: score + 2,
      })
    }
  }

  for (const device of doc.devices) {
    const primary = device.tag || device.name || device.id
    const secondary = [
      device.name,
      device.id,
      device.symbolId,
      device.category,
      device.spec,
      device.manufacturer,
      device.ports.map((p) => p.label || p.id).join(' '),
    ]
      .filter(Boolean)
      .join(' ')
    const score = matchScore(query, primary, secondary)
    if (score > 0) {
      const sheetId = resolveItemSheetId(device.sheetId, defaultSheetId)
      const sheetLabel = sheetNameById.get(sheetId)
      hits.push({
        kind: 'device',
        id: device.id,
        sheetId,
        label: device.tag ? `${device.tag} · ${device.name}` : device.name || device.id,
        description: [sheetLabel ? `${sheetId} (${sheetLabel})` : sheetId, device.spec]
          .filter(Boolean)
          .join(' · '),
        score,
      })
    }
  }

  for (const wire of doc.wires) {
    const srcTag = entityTag(wire.source.deviceId)
    const dstTag = entityTag(wire.target.deviceId)
    const primary = wire.label || `${srcTag} → ${dstTag}`
    const secondary = [
      wire.id,
      wire.netId,
      srcTag,
      dstTag,
      wire.source.portId,
      wire.target.portId,
      wire.signalType,
    ]
      .filter(Boolean)
      .join(' ')
    const score = matchScore(query, primary, secondary)
    if (score > 0) {
      const sheetId = wire.sheetId
        ? resolveItemSheetId(wire.sheetId, defaultSheetId)
        : entitySheet(wire.source.deviceId)
      hits.push({
        kind: 'wire',
        id: wire.id,
        sheetId,
        label: `${wire.label || wire.id} · ${srcTag}.${wire.source.portId} → ${dstTag}.${wire.target.portId}`,
        description: [sheetId, wire.netId].filter(Boolean).join(' · '),
        score: score - 1,
      })
    }
  }

  hits.sort((a, b) => b.score - a.score || a.label.localeCompare(b.label))
  return hits.slice(0, limit)
}

export function formatCanvasJumpItems(
  doc: ElecanvsDocument,
  rawQuery: string,
  actions: {
    jumpToSheet: (sheetId: string) => void
    focusEntity: (deviceIds: string[], wireIds: string[]) => void
  },
) {
  return searchCanvasEntities(doc, rawQuery).map((hit) => ({
    id: `jump-${hit.kind}-${hit.id}`,
    label: hit.label,
    description: hit.description,
    group: 'jump' as const,
    onSelect: () =>
      hit.kind === 'sheet'
        ? actions.jumpToSheet(hit.sheetId)
        : hit.kind === 'device'
          ? actions.focusEntity([hit.id], [])
          : actions.focusEntity([], [hit.id]),
  }))
}
