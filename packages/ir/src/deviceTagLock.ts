import type { Device } from './types.js'

export const DEVICE_TAG_LOCK_META_KEY = 'tagLocked'

/** Independent lock for the engineering tag; names and device parameters stay editable. */
export function isDeviceTagLocked(device?: Pick<Device, 'meta'>): boolean {
  return device?.meta?.[DEVICE_TAG_LOCK_META_KEY] === true
}

/**
 * Keep an existing tag lock when a patch replaces `meta` without explicitly
 * unlocking it. This prevents unrelated parameter edits from silently dropping
 * the lock through shallow metadata replacement.
 */
export function preserveDeviceTagLock(
  current: Device,
  changes: Partial<Omit<Device, 'id'>>,
): Partial<Omit<Device, 'id'>> {
  if (!isDeviceTagLocked(current)) return changes
  if (!('meta' in changes) || changes.meta?.[DEVICE_TAG_LOCK_META_KEY] !== undefined) {
    return changes
  }
  return {
    ...changes,
    meta: { ...(changes.meta ?? {}), [DEVICE_TAG_LOCK_META_KEY]: true },
  }
}
