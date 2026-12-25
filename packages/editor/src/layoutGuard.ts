import type { ElecanvsDocument } from '@elecanvs/ir'

export interface LayoutSnapshot {
  baseDoc: ElecanvsDocument
  previewDoc: ElecanvsDocument | null
  activeSheetId: string
  epoch: number
}

export interface LayoutToken {
  document: ElecanvsDocument
  preview: ElecanvsDocument | null
  sheetId: string
  epoch: number
}

export interface GuardedLayoutOptions {
  token: LayoutToken
  isCurrent: (token: LayoutToken) => boolean
  layout: (document: ElecanvsDocument) => Promise<ElecanvsDocument>
  apply: (document: ElecanvsDocument) => void
  onStale: () => void
}

export function captureLayoutToken(snapshot: LayoutSnapshot): LayoutToken {
  return {
    document: snapshot.baseDoc,
    preview: snapshot.previewDoc,
    sheetId: snapshot.activeSheetId,
    epoch: snapshot.epoch,
  }
}

export function isLayoutTokenCurrent(token: LayoutToken, snapshot: LayoutSnapshot): boolean {
  return (
    token.document === snapshot.baseDoc &&
    token.preview === snapshot.previewDoc &&
    token.sheetId === snapshot.activeSheetId &&
    token.epoch === snapshot.epoch
  )
}

/**
 * Apply an async layout result only when the editor state is still exactly the
 * state that started the layout. Preview open + reject also advances the epoch,
 * so a stale result cannot resurrect an already-discarded preview.
 */
export async function runGuardedLayout(
  options: GuardedLayoutOptions,
): Promise<'applied' | 'stale'> {
  const result = await options.layout(options.token.document)
  if (!options.isCurrent(options.token)) {
    options.onStale()
    return 'stale'
  }
  options.apply(result)
  return 'applied'
}
