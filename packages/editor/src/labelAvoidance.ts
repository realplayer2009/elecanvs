import type { Device, ElecanvsDocument } from '@elecanvs/ir'
import type { DeviceLabelKind } from './deviceLabelVisibility.js'
import { getVisibleDeviceLabelKinds } from './deviceLabelVisibility.js'
import {
  getDeviceLabelOffset,
  getDeviceLabelRect,
  hasManualDeviceLabelOffset,
} from './deviceLabelGeometry.js'

/** A point in document coordinates. */
export interface AvoidancePoint {
  x: number
  y: number
}

/** Routed wire polyline (document coordinates, e.g. X6 EdgeView.routePoints). */
export interface AvoidanceRoute {
  id?: string
  points: AvoidancePoint[]
}

export interface AvoidanceOptions {
  /** Maximum horizontal shift from the default label position (document px). */
  maxShiftX?: number
  /** Maximum vertical shift from the default label position (document px). */
  maxShiftY?: number
  /** Candidate shift granularity (document px). */
  step?: number
  /** Extra clearance around a label box for wire hit tests (document px). */
  margin?: number
  /** Polyline sampling step used for wire hit tests (document px). */
  sampleStep?: number
}

export interface LabelAvoidanceOutcome {
  /** Devices with updated meta; unchanged devices are returned as the same objects. */
  devices: Device[]
  /** Labels moved to a collision-free position. */
  moved: number
  /** Labels that still collide with a wire after the pass (manual offsets are never touched). */
  remainingHits: number
  /** Colliding labels left alone because the user placed them by hand. */
  manualSkipped: number
}

export const LABEL_AVOIDANCE_DEFAULTS = {
  maxShiftX: 120,
  maxShiftY: 70,
  fallbackMaxShiftX: 180,
  fallbackMaxShiftY: 160,
  step: 10,
  margin: 2,
  sampleStep: 2,
} as const

interface Rect {
  x: number
  y: number
  width: number
  height: number
}

function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y
}

/** Sample wire polylines densely enough that a label hit cannot slip between samples. */
export function sampleRoutePoints(routes: AvoidanceRoute[], step = 2): AvoidancePoint[] {
  const out: AvoidancePoint[] = []
  for (const route of routes) {
    const pts = route.points
    if (!pts || pts.length === 0) continue
    out.push({ x: pts[0].x, y: pts[0].y })
    for (let i = 1; i < pts.length; i += 1) {
      const a = pts[i - 1]
      const b = pts[i]
      const length = Math.hypot(b.x - a.x, b.y - a.y)
      if (length < 1e-6) continue
      const count = Math.max(1, Math.ceil(length / step))
      for (let k = 1; k <= count; k += 1) {
        out.push({ x: a.x + ((b.x - a.x) * k) / count, y: a.y + ((b.y - a.y) * k) / count })
      }
    }
  }
  return out
}

function countHits(box: Rect, points: AvoidancePoint[], margin: number): number {
  const left = box.x - margin
  const right = box.x + box.width + margin
  const top = box.y - margin
  const bottom = box.y + box.height + margin
  let hits = 0
  for (const p of points) {
    if (p.x > left && p.x < right && p.y > top && p.y < bottom) hits += 1
  }
  return hits
}

function candidateShifts(maxShiftX: number, maxShiftY: number, step: number): AvoidancePoint[] {
  const list: AvoidancePoint[] = []
  for (let dy = -maxShiftY; dy <= maxShiftY; dy += step) {
    for (let dx = -maxShiftX; dx <= maxShiftX; dx += step) {
      if (dx === 0 && dy === 0) continue
      list.push({ x: dx, y: dy })
    }
  }
  // Prefer small moves; horizontal moves are slightly cheaper because vertical
  // wires crossing the centred labels are the usual collision.
  list.sort(
    (a, b) =>
      Math.abs(a.x) + Math.abs(a.y) * 1.2 - (Math.abs(b.x) + Math.abs(b.y) * 1.2) ||
      Math.abs(a.y) - Math.abs(b.y) ||
      Math.abs(a.x) - Math.abs(b.x) ||
      a.y - b.y ||
      a.x - b.x,
  )
  return list
}

/**
 * Post-route label avoidance: nudge device tag/name labels that a wire runs
 * through to the nearest position that is free of wires, device bodies and
 * other labels. Pure: returns updated devices, does not mutate the input.
 *
 * Offsets are stored in `meta.<kind>LabelAutoDx/Dy`, separate from the manual
 * `meta.<kind>LabelDx/Dy` written by label drags — a label the user placed by
 * hand is never moved.
 */
export function resolveLabelAvoidance(
  doc: ElecanvsDocument,
  routes: AvoidanceRoute[],
  options?: AvoidanceOptions,
): LabelAvoidanceOutcome {
  const maxShiftX = options?.maxShiftX ?? LABEL_AVOIDANCE_DEFAULTS.maxShiftX
  const maxShiftY = options?.maxShiftY ?? LABEL_AVOIDANCE_DEFAULTS.maxShiftY
  const step = options?.step ?? LABEL_AVOIDANCE_DEFAULTS.step
  const margin = options?.margin ?? LABEL_AVOIDANCE_DEFAULTS.margin
  const sampleStep = options?.sampleStep ?? LABEL_AVOIDANCE_DEFAULTS.sampleStep

  const points = sampleRoutePoints(routes, sampleStep)
  const bodies: Rect[] = doc.devices
    .filter((device) => device.width > 0 && device.height > 0)
    .map((device) => ({ x: device.x, y: device.y, width: device.width, height: device.height }))

  interface LabelEntry {
    device: Device
    kind: DeviceLabelKind
    rect: Rect
    hits: number
  }
  const labels: LabelEntry[] = []
  for (const device of doc.devices) {
    for (const kind of getVisibleDeviceLabelKinds(device)) {
      const rect = getDeviceLabelRect(device, kind)
      labels.push({ device, kind, rect, hits: countHits(rect, points, margin) })
    }
  }

  const hasExplicitBounds = options?.maxShiftX !== undefined || options?.maxShiftY !== undefined
  const shifts = candidateShifts(maxShiftX, maxShiftY, step)
  const fallbackShifts =
    hasExplicitBounds ||
    (maxShiftX >= LABEL_AVOIDANCE_DEFAULTS.fallbackMaxShiftX &&
      maxShiftY >= LABEL_AVOIDANCE_DEFAULTS.fallbackMaxShiftY)
      ? null
      : candidateShifts(
          Math.max(maxShiftX, LABEL_AVOIDANCE_DEFAULTS.fallbackMaxShiftX),
          Math.max(maxShiftY, LABEL_AVOIDANCE_DEFAULTS.fallbackMaxShiftY),
          step,
        ).filter((s) => Math.abs(s.x) > maxShiftX || Math.abs(s.y) > maxShiftY)
  const order = labels
    .map((_, index) => index)
    .sort((a, b) => labels[b].hits - labels[a].hits || a - b)
  const updates = new Map<string, Device>()
  let moved = 0
  let manualSkipped = 0

  const tryPlace = (index: number, candidates: AvoidancePoint[]): boolean => {
    const label = labels[index]
    const base = getDeviceLabelOffset(label.device, label.kind)
    for (const shift of candidates) {
      const candidate: Rect = {
        x: label.rect.x + shift.x,
        y: label.rect.y + shift.y,
        width: label.rect.width,
        height: label.rect.height,
      }
      if (countHits(candidate, points, margin) > 0) continue
      if (bodies.some((body) => rectsOverlap(candidate, body))) continue
      if (
        labels.some(
          (other, otherIndex) => otherIndex !== index && rectsOverlap(candidate, other.rect),
        )
      )
        continue
      label.rect = candidate
      const current = updates.get(label.device.id) ?? label.device
      updates.set(label.device.id, {
        ...current,
        meta: {
          ...current.meta,
          [`${label.kind}LabelAutoDx`]: base.dx + shift.x,
          [`${label.kind}LabelAutoDy`]: base.dy + shift.y,
        },
      })
      moved += 1
      return true
    }
    return false
  }

  for (const index of order) {
    const label = labels[index]
    if (label.hits === 0) continue
    if (hasManualDeviceLabelOffset(label.device, label.kind)) {
      manualSkipped += 1
      continue
    }
    if (!tryPlace(index, shifts) && fallbackShifts) {
      tryPlace(index, fallbackShifts)
    }
  }

  const devices = doc.devices.map((device) => updates.get(device.id) ?? device)
  let remainingHits = 0
  for (const label of labels) {
    if (countHits(label.rect, points, margin) > 0) remainingHits += 1
  }
  return { devices, moved, remainingHits, manualSkipped }
}

/** Merge nudged label devices back into `doc`, returning a new document only when needed. */
export function applyLabelAvoidanceToDoc(
  doc: ElecanvsDocument,
  nudgedDevices: readonly Device[],
): ElecanvsDocument {
  const updated = new Map(nudgedDevices.map((device) => [device.id, device]))
  return {
    ...doc,
    devices: doc.devices.map((device) => updated.get(device.id) ?? device),
  }
}

/** Remove automatic label offsets (used before re-running ELK layout). */
export function stripAutoLabelOffsets(device: Device): Device {
  const meta = device.meta
  if (!meta) return device
  const keys = ['tagLabelAutoDx', 'tagLabelAutoDy', 'nameLabelAutoDx', 'nameLabelAutoDy'] as const
  if (!keys.some((key) => key in meta)) return device
  const nextMeta = { ...meta }
  for (const key of keys) delete nextMeta[key]
  return { ...device, meta: nextMeta }
}
