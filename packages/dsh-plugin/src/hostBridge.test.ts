import { describe, expect, it, vi } from 'vitest'
import { buildElecanvsEditorUrl, createElecanvsHostConnection } from './hostBridge.js'

function createFakeWindow() {
  const listeners = new Map<string, Set<EventListener>>()
  return {
    addEventListener(type: string, listener: EventListener) {
      const set = listeners.get(type) ?? new Set<EventListener>()
      set.add(listener)
      listeners.set(type, set)
    },
    removeEventListener(type: string, listener: EventListener) {
      listeners.get(type)?.delete(listener)
    },
    emit(type: string, event: unknown) {
      for (const listener of listeners.get(type) ?? []) listener(event as Event)
    },
    count(type: string) {
      return listeners.get(type)?.size ?? 0
    },
  }
}

function createFakeIframe() {
  const postMessage = vi.fn()
  const contentWindow = { postMessage }
  const listeners = new Map<string, Set<EventListener>>()
  const iframe = {
    src: '',
    contentWindow,
    contentDocument: null,
    addEventListener(type: string, listener: EventListener) {
      const set = listeners.get(type) ?? new Set<EventListener>()
      set.add(listener)
      listeners.set(type, set)
    },
    removeEventListener(type: string, listener: EventListener) {
      listeners.get(type)?.delete(listener)
    },
  } as unknown as HTMLIFrameElement
  return { iframe, postMessage, contentWindow, listeners }
}

describe('elecanvs host iframe connection', () => {
  it('builds an iframe URL with an explicit hostOrigin and rejects unsafe URLs', () => {
    expect(
      buildElecanvsEditorUrl('http://127.0.0.1:5178/editor?mode=demo', 'http://127.0.0.1:59881'),
    ).toBe('http://127.0.0.1:5178/editor?mode=demo&hostOrigin=http%3A%2F%2F127.0.0.1%3A59881')
    expect(() => buildElecanvsEditorUrl('javascript:alert(1)', 'http://127.0.0.1:59881')).toThrow(
      /http\(s\)/,
    )
    expect(() => buildElecanvsEditorUrl('http://127.0.0.1:5178', '*')).toThrow(/hostOrigin/)
    expect(() =>
      buildElecanvsEditorUrl('http://127.0.0.1:5178', 'http://127.0.0.1:59881/'),
    ).toThrow(/hostOrigin/)
  })

  it('requires matching origin, source window and session before accepting ready/result', () => {
    const hostWindow = createFakeWindow()
    const { iframe, postMessage, contentWindow } = createFakeIframe()
    const statuses: Array<{ phase: string; code?: string; revision?: number }> = []
    const connection = createElecanvsHostConnection({
      iframe,
      editorUrl: 'http://127.0.0.1:5178',
      hostOrigin: 'http://127.0.0.1:59881',
      hostWindow: hostWindow as unknown as Window,
      timeoutMs: 10_000,
      onStatus: (status) => statuses.push(status),
    })

    connection.hello()
    expect(postMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        source: 'dsh-elecanvs-host',
        type: 'hello',
        sessionId: connection.sessionId,
        allowedOrigin: 'http://127.0.0.1:5178',
      }),
      'http://127.0.0.1:5178',
    )

    const ready = {
      source: 'dsh-elecanvs-editor',
      type: 'ready',
      sessionId: connection.sessionId,
      documentId: 'doc-1',
      revision: 2,
    }
    // Wrong origin / wrong source window / wrong session are ignored.
    hostWindow.emit('message', {
      origin: 'http://evil.example',
      source: contentWindow,
      data: ready,
    })
    hostWindow.emit('message', { origin: 'http://127.0.0.1:5178', source: {}, data: ready })
    hostWindow.emit('message', {
      origin: 'http://127.0.0.1:5178',
      source: contentWindow,
      data: { ...ready, sessionId: 'other-session' },
    })
    expect(statuses.at(-1)?.phase).toBe('loading')

    hostWindow.emit('message', {
      origin: 'http://127.0.0.1:5178',
      source: contentWindow,
      data: ready,
    })
    expect(statuses.at(-1)).toMatchObject({ phase: 'ready', documentId: 'doc-1', revision: 2 })

    hostWindow.emit('message', {
      origin: 'http://127.0.0.1:5178',
      source: contentWindow,
      data: {
        source: 'dsh-elecanvs-editor',
        type: 'result',
        requestId: 'req-1',
        sessionId: connection.sessionId,
        ok: true,
        data: { revision: 3 },
      },
    })
    expect(statuses.at(-1)).toMatchObject({ phase: 'ready', revision: 3 })

    connection.dispose()
    expect(hostWindow.count('message')).toBe(0)
  })

  it('reports editor errors and handshake timeouts, then cleans up', () => {
    vi.useFakeTimers()
    try {
      const hostWindow = createFakeWindow()
      const { iframe, contentWindow } = createFakeIframe()
      const statuses: Array<{ phase: string; code?: string; message?: string }> = []
      const connection = createElecanvsHostConnection({
        iframe,
        editorUrl: 'http://127.0.0.1:5178',
        hostOrigin: 'http://127.0.0.1:59881',
        hostWindow: hostWindow as unknown as Window,
        timeoutMs: 50,
        onStatus: (status) => statuses.push(status),
      })
      connection.hello()
      vi.advanceTimersByTime(51)
      expect(statuses.at(-1)).toMatchObject({ phase: 'error', code: 'HANDSHAKE_TIMEOUT' })

      hostWindow.emit('message', {
        origin: 'http://127.0.0.1:5178',
        source: contentWindow,
        data: {
          source: 'dsh-elecanvs-editor',
          type: 'error',
          sessionId: connection.sessionId,
          ok: false,
          code: 'ORIGIN_MISMATCH',
          message: 'editor rejected host origin',
        },
      })
      expect(statuses.at(-1)).toMatchObject({
        phase: 'error',
        code: 'ORIGIN_MISMATCH',
        message: 'editor rejected host origin',
      })
      connection.dispose()
      vi.advanceTimersByTime(100)
      expect(hostWindow.count('message')).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it('retries hello until the editor listener answers ready', () => {
    vi.useFakeTimers()
    try {
      const hostWindow = createFakeWindow()
      const { iframe, postMessage, contentWindow } = createFakeIframe()
      const statuses: Array<{ phase: string; code?: string }> = []
      const connection = createElecanvsHostConnection({
        iframe,
        editorUrl: 'http://127.0.0.1:5178',
        hostOrigin: 'http://127.0.0.1:59881',
        hostWindow: hostWindow as unknown as Window,
        timeoutMs: 1_000,
        retryIntervalMs: 100,
        onStatus: (status) => statuses.push(status),
      })
      connection.hello()
      expect(postMessage).toHaveBeenCalledTimes(1)
      vi.advanceTimersByTime(250)
      expect(postMessage).toHaveBeenCalledTimes(3)

      hostWindow.emit('message', {
        origin: 'http://127.0.0.1:5178',
        source: contentWindow,
        data: {
          source: 'dsh-elecanvs-editor',
          type: 'ready',
          sessionId: connection.sessionId,
          documentId: 'doc-1',
          revision: 0,
        },
      })
      expect(statuses.at(-1)).toMatchObject({ phase: 'ready' })
      vi.advanceTimersByTime(2_000)
      expect(postMessage).toHaveBeenCalledTimes(3)
      expect(statuses.at(-1)?.phase).toBe('ready')
      connection.dispose()
    } finally {
      vi.useRealTimers()
    }
  })
})
