import { describe, expect, it, vi } from 'vitest'
import { SAMPLE_CABINET_WIRING, createProjectPackage } from '@elecanvs/ir'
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

function createFakeProjectDirectory(initialFiles: Record<string, string> = {}) {
  const files = new Map(Object.entries(initialFiles))
  const directories = new Set(['symbols'])
  const notFound = () => Object.assign(new Error('Not found'), { name: 'NotFoundError' })
  const parentPath = (path: string) => path.split('/').slice(0, -1).join('/')
  const joinPath = (prefix: string, name: string) => (prefix ? `${prefix}/${name}` : name)
  const makeDirectory = (prefix = ''): FileSystemDirectoryHandle => {
    const directory = {
      kind: 'directory',
      name: prefix ? prefix.split('/').at(-1)! : 'elecanvs-local',
      values: async function* () {
        const children = new Map<string, 'file' | 'directory'>()
        for (const path of files.keys()) {
          if (parentPath(path) !== prefix) continue
          const name = path.slice(prefix ? prefix.length + 1 : 0)
          if (name && !name.includes('/')) children.set(name, 'file')
        }
        for (const path of directories) {
          if (parentPath(path) !== prefix) continue
          const name = path.slice(prefix ? prefix.length + 1 : 0)
          if (name && !name.includes('/')) children.set(name, 'directory')
        }
        for (const [name, kind] of children) yield { name, kind }
      },
      getDirectoryHandle: async (name: string, options?: { create?: boolean }) => {
        const path = joinPath(prefix, name)
        if (!directories.has(path)) {
          if (!options?.create) throw notFound()
          directories.add(path)
        }
        return makeDirectory(path)
      },
      getFileHandle: async (name: string, options?: { create?: boolean }) => {
        const path = joinPath(prefix, name)
        if (!files.has(path)) {
          if (!options?.create) throw notFound()
          const parent = parentPath(path)
          if (parent) directories.add(parent)
          files.set(path, '')
        }
        return {
          kind: 'file',
          name,
          getFile: async () => {
            const content = files.get(path)
            if (content === undefined) throw notFound()
            return { text: async () => content } as File
          },
          createWritable: async () => {
            let content = ''
            return {
              write: async (value: string) => {
                content = value
              },
              close: async () => {
                files.set(path, content)
              },
              abort: async () => {},
            }
          },
        } as unknown as FileSystemFileHandle
      },
      removeEntry: async (name: string) => {
        const path = joinPath(prefix, name)
        if (files.delete(path)) return
        if (directories.delete(path)) return
        throw notFound()
      },
      queryPermission: async () => 'granted',
      requestPermission: async () => 'granted',
    }
    return directory as unknown as FileSystemDirectoryHandle
  }
  return { directory: makeDirectory(), files }
}

function projectFiles(documentId: string, projectId: string) {
  const pkg = createProjectPackage({
    document: { ...SAMPLE_CABINET_WIRING, id: documentId },
    name: `Project ${projectId}`,
    appVersion: '0.3.0',
    id: projectId,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  })
  return [
    { path: 'project.elecanvs', mediaType: 'application/json', content: JSON.stringify(pkg) },
    { path: 'document.json', mediaType: 'application/json', content: JSON.stringify(pkg.document) },
  ]
}

async function waitForHostReply(
  postMessage: ReturnType<typeof vi.fn>,
  requestId: string,
): Promise<Record<string, unknown>> {
  await vi.waitFor(() => {
    expect(postMessage.mock.calls.some(([message]) => message?.requestId === requestId)).toBe(true)
  })
  return postMessage.mock.calls
    .map(([message]) => message as Record<string, unknown>)
    .find((message) => message.requestId === requestId)!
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
      const { iframe, contentWindow, listeners } = createFakeIframe()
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
      for (const listener of listeners.get('load') ?? []) listener({} as Event)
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

  it('reports explicit ORIGIN_MISMATCH errors from the editor boot announcement', () => {
    const hostWindow = createFakeWindow()
    const { iframe, contentWindow } = createFakeIframe()
    const statuses: Array<{ phase: string; code?: string; message?: string }> = []
    const connection = createElecanvsHostConnection({
      iframe,
      editorUrl: 'http://127.0.0.1:5178',
      hostOrigin: 'http://127.0.0.1:59881',
      hostWindow: hostWindow as unknown as Window,
      timeoutMs: 10_000,
      onStatus: (status) => statuses.push(status),
    })
    connection.hello()

    hostWindow.emit('message', {
      origin: 'http://127.0.0.1:5178',
      source: contentWindow,
      data: {
        source: 'dsh-elecanvs-editor',
        type: 'boot',
        editorOrigin: 'http://127.0.0.1:5178',
        allowedHostOrigin: 'http://127.0.0.1:9999',
      },
    })
    expect(statuses.at(-1)).toMatchObject({ phase: 'error', code: 'ORIGIN_MISMATCH' })
    expect(statuses.at(-1)?.message).toContain('http://127.0.0.1:9999')
    expect(statuses.at(-1)?.message).toContain('http://127.0.0.1:59881')

    // A boot from another origin window is ignored (source window check).
    const second = createElecanvsHostConnection({
      iframe,
      editorUrl: 'http://127.0.0.1:5178',
      hostOrigin: 'http://127.0.0.1:59881',
      hostWindow: hostWindow as unknown as Window,
      timeoutMs: 10_000,
      onStatus: (status) => statuses.push(status),
    })
    second.hello()
    hostWindow.emit('message', {
      origin: 'http://127.0.0.1:5178',
      source: {},
      data: {
        source: 'dsh-elecanvs-editor',
        type: 'boot',
        editorOrigin: 'http://evil.example',
        allowedHostOrigin: 'http://evil.example',
      },
    })
    expect(statuses.at(-1)?.phase).toBe('loading')

    // A redirected editor reports its real origin instead of timing out.
    hostWindow.emit('message', {
      origin: 'http://127.0.0.1:5178',
      source: contentWindow,
      data: {
        source: 'dsh-elecanvs-editor',
        type: 'boot',
        editorOrigin: 'http://127.0.0.1:6000',
        allowedHostOrigin: 'http://127.0.0.1:59881',
      },
    })
    expect(statuses.at(-1)).toMatchObject({ phase: 'error', code: 'ORIGIN_MISMATCH' })
    expect(statuses.at(-1)?.message).toContain('http://127.0.0.1:6000')

    // Matching origins keep the handshake going and ready is still accepted.
    const third = createElecanvsHostConnection({
      iframe,
      editorUrl: 'http://127.0.0.1:5178',
      hostOrigin: 'http://127.0.0.1:59881',
      hostWindow: hostWindow as unknown as Window,
      timeoutMs: 10_000,
      onStatus: (status) => statuses.push(status),
    })
    third.hello()
    hostWindow.emit('message', {
      origin: 'http://127.0.0.1:5178',
      source: contentWindow,
      data: {
        source: 'dsh-elecanvs-editor',
        type: 'boot',
        editorOrigin: 'http://127.0.0.1:5178',
        allowedHostOrigin: 'http://127.0.0.1:59881',
      },
    })
    expect(statuses.at(-1)?.phase).toBe('loading')
    hostWindow.emit('message', {
      origin: 'http://127.0.0.1:5178',
      source: contentWindow,
      data: {
        source: 'dsh-elecanvs-editor',
        type: 'ready',
        sessionId: third.sessionId,
        documentId: 'doc-1',
        revision: 0,
      },
    })
    expect(statuses.at(-1)?.phase).toBe('ready')
    connection.dispose()
    second.dispose()
    third.dispose()
  })

  it('reports EDITOR_UNAVAILABLE when the iframe fails to load and hints on timeout', () => {
    vi.useFakeTimers()
    try {
      const hostWindow = createFakeWindow()
      const { iframe, listeners } = createFakeIframe()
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
      expect(statuses.at(-1)).toMatchObject({ phase: 'error', code: 'EDITOR_UNAVAILABLE' })

      const loadedWindow = createFakeWindow()
      const loaded = createFakeIframe()
      const loadedStatuses: Array<{ phase: string; code?: string; message?: string }> = []
      const second = createElecanvsHostConnection({
        iframe: loaded.iframe,
        editorUrl: 'http://127.0.0.1:5178',
        hostOrigin: 'http://127.0.0.1:59881',
        hostWindow: loadedWindow as unknown as Window,
        timeoutMs: 50,
        onStatus: (status) => loadedStatuses.push(status),
      })
      second.hello()
      for (const listener of loaded.listeners.get('load') ?? []) listener({} as Event)
      vi.advanceTimersByTime(51)
      expect(loadedStatuses.at(-1)).toMatchObject({ phase: 'error', code: 'HANDSHAKE_TIMEOUT' })
      expect(loadedStatuses.at(-1)?.message).toContain('http://127.0.0.1:59881')

      const errored = createFakeIframe()
      const third = createElecanvsHostConnection({
        iframe: errored.iframe,
        editorUrl: 'http://127.0.0.1:5178',
        hostOrigin: 'http://127.0.0.1:59881',
        hostWindow: hostWindow as unknown as Window,
        timeoutMs: 50,
        onStatus: (status) => statuses.push(status),
      })
      third.hello()
      for (const listener of errored.listeners.get('error') ?? []) listener({} as Event)
      expect(statuses.at(-1)).toMatchObject({ phase: 'error', code: 'EDITOR_UNAVAILABLE' })
      expect(listeners.get('load')?.size ?? 0).toBe(1)
      connection.dispose()
      second.dispose()
      third.dispose()
    } finally {
      vi.useRealTimers()
    }
  })

  it('re-handshakes after an editor reload and surfaces INVALID_SESSION explicitly', () => {
    vi.useFakeTimers()
    try {
      const hostWindow = createFakeWindow()
      const { iframe, postMessage, contentWindow, listeners } = createFakeIframe()
      const statuses: Array<{ phase: string; code?: string }> = []
      const connection = createElecanvsHostConnection({
        iframe,
        editorUrl: 'http://127.0.0.1:5178',
        hostOrigin: 'http://127.0.0.1:59881',
        hostWindow: hostWindow as unknown as Window,
        timeoutMs: 10_000,
        onStatus: (status) => statuses.push(status),
      })
      connection.hello()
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
      expect(statuses.at(-1)?.phase).toBe('ready')
      const helloCount = postMessage.mock.calls.length

      // Editor reload: the iframe load event fires again and a new session is needed.
      for (const listener of listeners.get('load') ?? []) listener({} as Event)
      expect(statuses.at(-1)?.phase).toBe('loading')
      expect(postMessage.mock.calls.length).toBe(helloCount + 1)
      expect(postMessage.mock.calls.at(-1)?.[0]).toMatchObject({ type: 'hello' })

      hostWindow.emit('message', {
        origin: 'http://127.0.0.1:5178',
        source: contentWindow,
        data: {
          source: 'dsh-elecanvs-editor',
          type: 'error',
          ok: false,
          code: 'INVALID_SESSION',
          message: '未完成 hello 握手或 sessionId 不匹配',
        },
      })
      expect(statuses.at(-1)).toMatchObject({ phase: 'error', code: 'INVALID_SESSION' })
      connection.dispose()
    } finally {
      vi.useRealTimers()
    }
  })

  it('opens a local project in the host window and returns only JSON data', async () => {
    const pkg = createProjectPackage({
      document: SAMPLE_CABINET_WIRING,
      name: 'Host project',
      appVersion: '0.3.0',
      id: 'project-host',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    })
    const { directory } = createFakeProjectDirectory({
      'project.elecanvs': JSON.stringify(pkg),
    })
    const showDirectoryPicker = vi.fn().mockResolvedValue(directory)
    const hostWindow = { ...createFakeWindow(), showDirectoryPicker }
    const { iframe, postMessage, contentWindow } = createFakeIframe()
    const connection = createElecanvsHostConnection({
      iframe,
      editorUrl: 'http://127.0.0.1:5178',
      hostOrigin: 'http://127.0.0.1:59881',
      hostWindow: hostWindow as unknown as Window,
    })
    const request = {
      source: 'dsh-elecanvs-editor',
      type: 'local_project_request',
      requestId: 'local-open',
      sessionId: connection.sessionId,
      payload: { operation: 'open' },
    }
    hostWindow.emit('message', {
      origin: 'http://evil.example',
      source: contentWindow,
      data: request,
    })
    hostWindow.emit('message', { origin: 'http://127.0.0.1:5178', source: {}, data: request })
    hostWindow.emit('message', {
      origin: 'http://127.0.0.1:5178',
      source: contentWindow,
      data: { ...request, sessionId: 'other-session' },
    })
    expect(showDirectoryPicker).not.toHaveBeenCalled()

    hostWindow.emit('message', {
      origin: 'http://127.0.0.1:5178',
      source: contentWindow,
      data: request,
    })
    const reply = await waitForHostReply(postMessage, 'local-open')
    expect(showDirectoryPicker).toHaveBeenCalledWith({ mode: 'readwrite', id: 'elecanvs-project' })
    expect(reply).toMatchObject({
      type: 'local_project_result',
      payload: {
        operation: 'open',
        directoryName: 'elecanvs-local',
        source: { kind: 'project', fileName: 'project.elecanvs' },
      },
    })
    expect(reply.payload.source.handle).toBeUndefined()
    connection.dispose()
  })

  it('reuses the host directory handle and refuses to overwrite a different project', async () => {
    const { directory, files } = createFakeProjectDirectory()
    const showDirectoryPicker = vi.fn().mockResolvedValue(directory)
    const hostWindow = { ...createFakeWindow(), showDirectoryPicker }
    const { iframe, postMessage, contentWindow } = createFakeIframe()
    const connection = createElecanvsHostConnection({
      iframe,
      editorUrl: 'http://127.0.0.1:5178',
      hostOrigin: 'http://127.0.0.1:59881',
      hostWindow: hostWindow as unknown as Window,
    })
    const sendSave = (requestId: string, documentId: string, projectId: string) => {
      hostWindow.emit('message', {
        origin: 'http://127.0.0.1:5178',
        source: contentWindow,
        data: {
          source: 'dsh-elecanvs-editor',
          type: 'local_project_request',
          requestId,
          sessionId: connection.sessionId,
          payload: {
            operation: 'save',
            identity: { documentId, projectId },
            files: projectFiles(documentId, projectId),
          },
        },
      })
    }

    sendSave('local-save-1', 'doc-a', 'project-a')
    await expect(waitForHostReply(postMessage, 'local-save-1')).resolves.toMatchObject({
      type: 'local_project_result',
      payload: { operation: 'save', directoryName: 'elecanvs-local' },
    })
    expect(showDirectoryPicker).toHaveBeenCalledTimes(1)
    expect(JSON.parse(files.get('project.elecanvs') ?? '{}').document.id).toBe('doc-a')

    sendSave('local-save-2', 'doc-a', 'project-a')
    await waitForHostReply(postMessage, 'local-save-2')
    expect(showDirectoryPicker).toHaveBeenCalledTimes(1)
    const beforeConflict = files.get('project.elecanvs')

    sendSave('local-save-conflict', 'doc-b', 'project-b')
    await expect(waitForHostReply(postMessage, 'local-save-conflict')).resolves.toMatchObject({
      type: 'local_project_error',
      payload: { operation: 'save', code: 'IDENTITY_CONFLICT' },
    })
    expect(files.get('project.elecanvs')).toBe(beforeConflict)
    expect(showDirectoryPicker).toHaveBeenCalledTimes(1)
    connection.dispose()
  })

  it('maps picker cancellation and unsupported hosts to stable error codes', async () => {
    const cancelledWindow = {
      ...createFakeWindow(),
      showDirectoryPicker: vi
        .fn()
        .mockRejectedValue(Object.assign(new Error('cancelled'), { name: 'AbortError' })),
    }
    const cancelled = createFakeIframe()
    const cancelledConnection = createElecanvsHostConnection({
      iframe: cancelled.iframe,
      editorUrl: 'http://127.0.0.1:5178',
      hostOrigin: 'http://127.0.0.1:59881',
      hostWindow: cancelledWindow as unknown as Window,
    })
    cancelledWindow.emit('message', {
      origin: 'http://127.0.0.1:5178',
      source: cancelled.contentWindow,
      data: {
        source: 'dsh-elecanvs-editor',
        type: 'local_project_request',
        requestId: 'local-cancel',
        sessionId: cancelledConnection.sessionId,
        payload: { operation: 'open' },
      },
    })
    await expect(waitForHostReply(cancelled.postMessage, 'local-cancel')).resolves.toMatchObject({
      type: 'local_project_error',
      payload: { operation: 'open', code: 'PICKER_CANCELLED' },
    })
    cancelledConnection.dispose()

    const unsupportedWindow = createFakeWindow()
    const unsupported = createFakeIframe()
    const unsupportedConnection = createElecanvsHostConnection({
      iframe: unsupported.iframe,
      editorUrl: 'http://127.0.0.1:5178',
      hostOrigin: 'http://127.0.0.1:59881',
      hostWindow: unsupportedWindow as unknown as Window,
    })
    unsupportedWindow.emit('message', {
      origin: 'http://127.0.0.1:5178',
      source: unsupported.contentWindow,
      data: {
        source: 'dsh-elecanvs-editor',
        type: 'local_project_request',
        requestId: 'local-unsupported',
        sessionId: unsupportedConnection.sessionId,
        payload: { operation: 'open' },
      },
    })
    await expect(
      waitForHostReply(unsupported.postMessage, 'local-unsupported'),
    ).resolves.toMatchObject({
      type: 'local_project_error',
      payload: { operation: 'open', code: 'PICKER_UNSUPPORTED' },
    })
    unsupportedConnection.dispose()
  })
})
