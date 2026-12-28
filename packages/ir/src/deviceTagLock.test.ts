import { describe, expect, it } from 'vitest'
import {
  SAMPLE_CABINET_WIRING,
  applyPatchAtomic,
  isDeviceTagLocked,
  preserveDeviceTagLock,
} from './index.js'
import type { Device } from './index.js'

function lockedDevice(): Device {
  return {
    ...structuredClone(SAMPLE_CABINET_WIRING.devices[0]),
    meta: { ...(SAMPLE_CABINET_WIRING.devices[0].meta ?? {}), tagLocked: true },
  }
}

describe('device tag lock', () => {
  it('recognizes only an explicit boolean lock and preserves it across meta replacement', () => {
    const device = lockedDevice()
    expect(isDeviceTagLocked(device)).toBe(true)
    expect(isDeviceTagLocked({ ...device, meta: { tagLocked: 'true' } })).toBe(false)

    const patched = preserveDeviceTagLock(device, {
      meta: { ratedVoltage: 'DC48V' },
    })
    expect(patched.meta).toEqual({ tagLocked: true, ratedVoltage: 'DC48V' })

    const clearedMeta = preserveDeviceTagLock(device, { meta: undefined })
    expect(clearedMeta.meta).toEqual({ tagLocked: true })

    const unlocked = preserveDeviceTagLock(device, { meta: { tagLocked: false } })
    expect(unlocked.meta).toEqual({ tagLocked: false })
  })

  it('rejects IR tag changes while locked and keeps names and parameters editable', () => {
    const device = lockedDevice()
    const doc = {
      ...structuredClone(SAMPLE_CABINET_WIRING),
      devices: [device, ...structuredClone(SAMPLE_CABINET_WIRING.devices.slice(1))],
    }

    const rejected = applyPatchAtomic(doc, [
      { op: 'update_device', id: device.id, changes: { tag: 'CHANGED' } },
    ])
    expect(rejected.applied).toBe(0)
    expect(rejected.issues[0]).toMatchObject({ code: 'TAG_LOCKED', path: 'changes.tag' })
    expect(rejected.document.devices[0].tag).toBe(device.tag)

    const edited = applyPatchAtomic(doc, [
      {
        op: 'update_device',
        id: device.id,
        changes: { name: '新名称', meta: { ratedVoltage: 'DC48V' } },
      },
    ])
    expect(edited.applied).toBe(1)
    expect(edited.document.devices[0]).toMatchObject({
      tag: device.tag,
      name: '新名称',
      meta: { tagLocked: true, ratedVoltage: 'DC48V' },
    })

    const unlocked = applyPatchAtomic(edited.document, [
      { op: 'update_device', id: device.id, changes: { meta: { tagLocked: false } } },
    ])
    expect(unlocked.applied).toBe(1)
    const renamed = applyPatchAtomic(unlocked.document, [
      { op: 'update_device', id: device.id, changes: { tag: 'NEW_TAG' } },
    ])
    expect(renamed.applied).toBe(1)
    expect(renamed.document.devices[0].tag).toBe('NEW_TAG')
  })
})
