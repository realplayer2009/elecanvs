import { describe, expect, it } from 'vitest'
import { SAMPLE_CABINET_WIRING } from '@elecanvs/ir'
import type { ElecanvsDocument } from '@elecanvs/ir'
import {
  captureLayoutToken,
  isLayoutTokenCurrent,
  runGuardedLayout,
  type LayoutSnapshot,
} from './layoutGuard'

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

function snapshot(overrides: Partial<LayoutSnapshot> = {}): LayoutSnapshot {
  return {
    baseDoc: SAMPLE_CABINET_WIRING,
    previewDoc: null,
    activeSheetId: 'sheet-default',
    epoch: 1,
    ...overrides,
  }
}

describe('guarded async layout', () => {
  it('applies a result when the editor state is unchanged', async () => {
    const current = snapshot()
    const token = captureLayoutToken(current)
    const pending = deferred<ElecanvsDocument>()
    const applied: ElecanvsDocument[] = []
    let stale = 0
    const outcome = runGuardedLayout({
      token,
      isCurrent: (candidate) => isLayoutTokenCurrent(candidate, current),
      layout: () => pending.promise,
      apply: (document) => applied.push(document),
      onStale: () => {
        stale += 1
      },
    })
    const result = { ...SAMPLE_CABINET_WIRING, id: 'laid-out' }
    pending.resolve(result)
    await expect(outcome).resolves.toBe('applied')
    expect(applied).toEqual([result])
    expect(stale).toBe(0)
  })

  it('discards a result after the document was edited while layout was pending', async () => {
    const start = snapshot()
    const token = captureLayoutToken(start)
    const pending = deferred<ElecanvsDocument>()
    const edited = { ...SAMPLE_CABINET_WIRING, title: 'edited' }
    const current: LayoutSnapshot = { ...start, baseDoc: edited, epoch: 2 }
    const applied: ElecanvsDocument[] = []
    let stale = 0
    const outcome = runGuardedLayout({
      token,
      isCurrent: (candidate) => isLayoutTokenCurrent(candidate, current),
      layout: () => pending.promise,
      apply: (document) => applied.push(document),
      onStale: () => {
        stale += 1
      },
    })
    pending.resolve({ ...SAMPLE_CABINET_WIRING, id: 'stale-layout' })
    await expect(outcome).resolves.toBe('stale')
    expect(applied).toEqual([])
    expect(stale).toBe(1)
  })

  it('does not resurrect a preview that was opened and rejected during layout', async () => {
    const start = snapshot()
    const token = captureLayoutToken(start)
    const pending = deferred<ElecanvsDocument>()
    // Preview opened (epoch 2), then rejected (epoch 3): the base document and
    // preview are both identical references to the starting snapshot, but the
    // epoch proves the user saw and dismissed a preview in between.
    const afterPreviewOpen = snapshot({
      previewDoc: { ...SAMPLE_CABINET_WIRING, id: 'preview' },
      epoch: 2,
    })
    expect(isLayoutTokenCurrent(token, afterPreviewOpen)).toBe(false)
    const afterPreviewReject = snapshot({ epoch: 3 })
    const applied: ElecanvsDocument[] = []
    let stale = 0
    const outcome = runGuardedLayout({
      token,
      isCurrent: (candidate) => isLayoutTokenCurrent(candidate, afterPreviewReject),
      layout: () => pending.promise,
      apply: (document) => applied.push(document),
      onStale: () => {
        stale += 1
      },
    })
    pending.resolve({ ...SAMPLE_CABINET_WIRING, id: 'stale-after-preview' })
    await expect(outcome).resolves.toBe('stale')
    expect(applied).toEqual([])
    expect(stale).toBe(1)
  })

  it('discards a result after switching sheets', async () => {
    const start = snapshot()
    const token = captureLayoutToken(start)
    const pending = deferred<ElecanvsDocument>()
    const current: LayoutSnapshot = { ...start, activeSheetId: 'sheet-2', epoch: 2 }
    let stale = 0
    const outcome = runGuardedLayout({
      token,
      isCurrent: (candidate) => isLayoutTokenCurrent(candidate, current),
      layout: () => pending.promise,
      apply: () => {
        throw new Error('stale result must not be applied')
      },
      onStale: () => {
        stale += 1
      },
    })
    pending.resolve(SAMPLE_CABINET_WIRING)
    await expect(outcome).resolves.toBe('stale')
    expect(stale).toBe(1)
  })

  it('propagates layout failures without applying anything', async () => {
    const current = snapshot()
    const token = captureLayoutToken(current)
    await expect(
      runGuardedLayout({
        token,
        isCurrent: (candidate) => isLayoutTokenCurrent(candidate, current),
        layout: () => Promise.reject(new Error('ELK failed')),
        apply: () => {
          throw new Error('must not apply on failure')
        },
        onStale: () => {},
      }),
    ).rejects.toThrow('ELK failed')
  })
})
