/**
 * Browser-side host connection for the elecanvs sidebar iframe.
 *
 * Keeps the security-sensitive pieces (explicit origin, source-window check,
 * session matching) outside React so they can be unit tested without a DOM.
 */

import {
  createElecanvsPostMessageBridge,
  isValidOrigin,
  validateBridgeEditorMessage,
} from './bridge.js'

export interface ElecanvsHostConnectionStatus {
  phase: 'loading' | 'ready' | 'error'
  code?: string
  message?: string
  documentId?: string
  revision?: number
}

export interface ElecanvsHostConnectionOptions {
  iframe: HTMLIFrameElement
  editorUrl: string
  hostOrigin: string
  hostWindow?: Pick<Window, 'addEventListener' | 'removeEventListener'>
  timeoutMs?: number
  /** How often to resend hello until the editor answers ready. Defaults to 500ms. */
  retryIntervalMs?: number
  onStatus?: (status: ElecanvsHostConnectionStatus) => void
}

export interface ElecanvsHostConnection {
  readonly sessionId: string
  readonly targetOrigin: string
  readonly editorUrl: string
  hello(): void
  dispose(): void
}

export const DEFAULT_EDITOR_URL = 'http://127.0.0.1:5178'
const DEFAULT_HANDSHAKE_TIMEOUT_MS = 12_000

/** Build the iframe URL and pass the host origin the editor must accept. */
export function buildElecanvsEditorUrl(editorUrl: string, hostOrigin: string): string {
  if (!isValidOrigin(hostOrigin)) {
    throw new Error(`Invalid hostOrigin "${hostOrigin}": expected an explicit http(s) origin`)
  }
  let url: URL
  try {
    url = new URL(editorUrl)
  } catch {
    throw new Error(`Invalid editorUrl "${editorUrl}": expected an absolute http(s) URL`)
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`Invalid editorUrl "${editorUrl}": expected an absolute http(s) URL`)
  }
  if (!isValidOrigin(url.origin)) {
    throw new Error(`Invalid editorUrl "${editorUrl}": unable to determine an http(s) origin`)
  }
  url.searchParams.set('hostOrigin', hostOrigin)
  return url.toString()
}

export function createElecanvsHostConnection(
  options: ElecanvsHostConnectionOptions,
): ElecanvsHostConnection {
  const { iframe, editorUrl, hostOrigin, onStatus } = options
  const hostWindow = options.hostWindow ?? window
  const timeoutMs = options.timeoutMs ?? DEFAULT_HANDSHAKE_TIMEOUT_MS
  const retryIntervalMs = options.retryIntervalMs ?? 500
  const iframeUrl = buildElecanvsEditorUrl(editorUrl, hostOrigin)
  const targetOrigin = new URL(editorUrl).origin
  const bridge = createElecanvsPostMessageBridge(iframe, { targetOrigin })
  let disposed = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let retryTimer: ReturnType<typeof setInterval> | undefined
  let started = false
  let active = false

  const publish = (status: ElecanvsHostConnectionStatus) => {
    if (!disposed) onStatus?.(status)
  }

  const clearTimers = () => {
    if (timer !== undefined) {
      clearTimeout(timer)
      timer = undefined
    }
    if (retryTimer !== undefined) {
      clearInterval(retryTimer)
      retryTimer = undefined
    }
  }

  const fail = (code: string, message: string) => {
    active = false
    clearTimers()
    publish({ phase: 'error', code, message })
  }

  const onMessage = (event: MessageEvent) => {
    if (event.origin !== targetOrigin) return
    if (event.source !== iframe.contentWindow) return
    const validation = validateBridgeEditorMessage(event.data)
    if (!validation.ok) return
    const message = validation.message
    if (message.sessionId && message.sessionId !== bridge.sessionId) return

    if (message.type === 'ready') {
      active = false
      clearTimers()
      publish({
        phase: 'ready',
        documentId: message.documentId,
        revision: message.revision,
      })
      return
    }

    if (message.type === 'error') {
      if (!message.sessionId && message.code !== 'INVALID_SESSION') return
      fail(message.code, message.message)
      return
    }

    if (message.type === 'result') {
      const data = message.data as { revision?: unknown } | null
      const revision =
        data && typeof data === 'object' && typeof data.revision === 'number'
          ? data.revision
          : undefined
      publish({ phase: 'ready', ...(revision !== undefined ? { revision } : {}) })
    }
  }

  const hello = () => {
    if (disposed) return
    started = true
    active = true
    clearTimers()
    publish({ phase: 'loading' })
    bridge.hello()
    // The iframe's load event can fire before the editor's React effect has
    // subscribed to window messages. Keep retrying the same hello/session
    // until ready/error instead of losing the only handshake message.
    retryTimer = setInterval(() => {
      if (active) bridge.hello()
    }, retryIntervalMs)
    timer = setTimeout(() => {
      fail('HANDSHAKE_TIMEOUT', `编辑器在 ${timeoutMs}ms 内未完成握手`)
    }, timeoutMs)
  }

  const onLoad = () => {
    if (disposed) return
    if (active) {
      bridge.hello()
    } else if (!started) {
      hello()
    }
  }
  hostWindow.addEventListener('message', onMessage as EventListener)
  iframe.addEventListener('load', onLoad)

  // An iframe may already be loaded when the effect runs (keepMounted tabs).
  try {
    if (iframe.contentDocument?.readyState === 'complete') {
      setTimeout(onLoad, 0)
    }
  } catch {
    // Cross-origin iframe: contentDocument is inaccessible; the load event is enough.
  }

  return {
    sessionId: bridge.sessionId,
    targetOrigin,
    editorUrl: iframeUrl,
    hello,
    dispose() {
      if (disposed) return
      disposed = true
      active = false
      clearTimers()
      hostWindow.removeEventListener('message', onMessage as EventListener)
      iframe.removeEventListener('load', onLoad)
    },
  }
}
