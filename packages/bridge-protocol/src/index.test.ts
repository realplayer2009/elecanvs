import { describe, expect, it, vi } from 'vitest'
import {
  BRIDGE_EDITOR_SOURCE,
  BRIDGE_HOST_SOURCE,
  checkBridgeSessionAndRevision,
  createBridgeRequestId,
  isValidOrigin,
  resolveHostTargetOrigin,
  validateBridgeHostMessage,
  validateBridgeEditorMessage,
  createElecanvsPostMessageBridge,
} from './index.js'

describe('@elecanvs/bridge-protocol postMessage security contract', () => {
  it('validates explicit http(s) origins strictly', () => {
    expect(isValidOrigin('http://127.0.0.1:5178')).toBe(true)
    expect(isValidOrigin('https://editor.elecanvs.dev')).toBe(true)

    expect(isValidOrigin('*')).toBe(false)
    expect(isValidOrigin('null')).toBe(false)
    expect(isValidOrigin('')).toBe(false)
    expect(isValidOrigin('   ')).toBe(false)
    expect(isValidOrigin('http://127.0.0.1:5178/')).toBe(false)
    expect(isValidOrigin('http://127.0.0.1:5178/path')).toBe(false)
    expect(isValidOrigin(' http://127.0.0.1:5178')).toBe(false)
    expect(isValidOrigin('file:///tmp/index.html')).toBe(false)
    expect(isValidOrigin('javascript:alert(1)')).toBe(false)
  })

  it('resolves explicit targetOrigin and never returns wildcard', () => {
    expect(resolveHostTargetOrigin('http://127.0.0.1:5178/editor?mode=1')).toBe(
      'http://127.0.0.1:5178',
    )
    expect(resolveHostTargetOrigin('http://127.0.0.1:5178', 'https://override.example.com')).toBe(
      'https://override.example.com',
    )

    expect(() => resolveHostTargetOrigin('http://127.0.0.1:5178', '*')).toThrow(/wildcard '\*'/)
    expect(() => resolveHostTargetOrigin(undefined, '*')).toThrow(/wildcard '\*'/)
    expect(() => resolveHostTargetOrigin(undefined, 'null')).toThrow()
    expect(() => resolveHostTargetOrigin(undefined, undefined)).toThrow()
    expect(() => resolveHostTargetOrigin('file:///tmp/index.html')).toThrow()
    expect(() => resolveHostTargetOrigin('not-a-url')).toThrow()
  })

  it('creates unique request IDs', () => {
    const a = createBridgeRequestId()
    const b = createBridgeRequestId()
    expect(typeof a).toBe('string')
    expect(a.length).toBeGreaterThan(8)
    expect(a).not.toBe(b)
  })

  it('validates all host bridge message types and rejects malformed ones', () => {
    const hello = validateBridgeHostMessage({
      source: BRIDGE_HOST_SOURCE,
      type: 'hello',
      sessionId: 's1',
      documentId: 'doc_1',
      revision: 0,
      allowedOrigin: 'http://127.0.0.1:5178',
    })
    expect(hello.ok).toBe(true)

    expect(
      validateBridgeHostMessage({ source: 'other-source', type: 'hello', sessionId: 's1' }),
    ).toMatchObject({ ok: false, code: 'INVALID_SOURCE' })

    expect(
      validateBridgeHostMessage({
        source: BRIDGE_HOST_SOURCE,
        type: 'hello',
        sessionId: '  ',
        allowedOrigin: 'http://127.0.0.1:5178',
      }),
    ).toMatchObject({ ok: false, code: 'INVALID_SESSION' })

    expect(
      validateBridgeHostMessage({
        source: BRIDGE_HOST_SOURCE,
        type: 'hello',
        sessionId: 's1',
        allowedOrigin: '*',
      }),
    ).toMatchObject({ ok: false, code: 'INVALID_PAYLOAD' })

    expect(
      validateBridgeHostMessage({
        source: BRIDGE_HOST_SOURCE,
        type: 'load_document',
        sessionId: 's1',
        payload: {},
      }),
    ).toMatchObject({ ok: false, code: 'INVALID_PAYLOAD' })

    const loadDoc = validateBridgeHostMessage({
      source: BRIDGE_HOST_SOURCE,
      type: 'load_document',
      requestId: 'r1',
      sessionId: 's1',
      payload: { id: 'doc_1' },
    })
    expect(loadDoc.ok).toBe(true)

    expect(
      validateBridgeHostMessage({
        source: BRIDGE_HOST_SOURCE,
        type: 'preview_patch',
        requestId: 'r2',
        sessionId: 's1',
        payload: { not: 'array' },
      }),
    ).toMatchObject({ ok: false, code: 'INVALID_PAYLOAD' })

    expect(
      validateBridgeHostMessage({
        source: BRIDGE_HOST_SOURCE,
        type: 'apply_patch',
        requestId: 'r3',
        sessionId: 's1',
        baseRevision: Number.NaN,
        payload: [],
      }),
    ).toMatchObject({ ok: false, code: 'INVALID_PAYLOAD' })

    const applyMsg = validateBridgeHostMessage({
      source: BRIDGE_HOST_SOURCE,
      type: 'apply_patch',
      requestId: 'r4',
      sessionId: 's1',
      baseRevision: 2,
      payload: [{ op: 'rename_wire_label', id: 'w1', label: '101' }],
    })
    expect(applyMsg.ok).toBe(true)

    expect(
      validateBridgeHostMessage({
        source: BRIDGE_HOST_SOURCE,
        type: 'trace',
        requestId: 'r5',
        sessionId: 's1',
        payload: { from: '' },
      }),
    ).toMatchObject({ ok: false, code: 'INVALID_PAYLOAD' })

    const traceMsg = validateBridgeHostMessage({
      source: BRIDGE_HOST_SOURCE,
      type: 'trace',
      requestId: 'r6',
      sessionId: 's1',
      payload: { from: 'dev_pkm', to: 'dev_yt' },
    })
    expect(traceMsg.ok).toBe(true)
  })

  it('validates the editor boot origin announcement strictly', () => {
    const boot = validateBridgeEditorMessage({
      source: BRIDGE_EDITOR_SOURCE,
      type: 'boot',
      editorOrigin: 'http://127.0.0.1:5178',
      allowedHostOrigin: 'http://127.0.0.1:59881',
    })
    expect(boot.ok).toBe(true)
    if (boot.ok) {
      expect(boot.message).toMatchObject({
        type: 'boot',
        editorOrigin: 'http://127.0.0.1:5178',
        allowedHostOrigin: 'http://127.0.0.1:59881',
      })
    }
    expect(
      validateBridgeEditorMessage({
        source: BRIDGE_EDITOR_SOURCE,
        type: 'boot',
        editorOrigin: 'http://127.0.0.1:5178',
        allowedHostOrigin: null,
      }).ok,
    ).toBe(true)
    expect(
      validateBridgeEditorMessage({
        source: BRIDGE_EDITOR_SOURCE,
        type: 'boot',
        editorOrigin: '*',
        allowedHostOrigin: 'http://127.0.0.1:59881',
      }),
    ).toMatchObject({ ok: false, code: 'INVALID_PAYLOAD' })
    expect(
      validateBridgeEditorMessage({
        source: BRIDGE_EDITOR_SOURCE,
        type: 'boot',
        editorOrigin: 'http://127.0.0.1:5178',
        allowedHostOrigin: 'http://127.0.0.1:59881/',
      }),
    ).toMatchObject({ ok: false, code: 'INVALID_PAYLOAD' })
    expect(
      validateBridgeEditorMessage({
        source: BRIDGE_EDITOR_SOURCE,
        type: 'boot',
        editorOrigin: 'http://127.0.0.1:5178',
      }),
    ).toMatchObject({ ok: false, code: 'INVALID_PAYLOAD' })
    expect(
      validateBridgeEditorMessage({
        source: 'other-source',
        type: 'boot',
        editorOrigin: 'http://127.0.0.1:5178',
        allowedHostOrigin: null,
      }),
    ).toMatchObject({ ok: false, code: 'INVALID_SOURCE' })
  })

  it('enforces handshake origin, session matching, and optimistic revision check', () => {
    const baseState = {
      editorOrigin: 'http://127.0.0.1:5178',
      activeSessionId: null as string | null,
      currentRevision: 3,
    }

    const badHello = validateBridgeHostMessage({
      source: BRIDGE_HOST_SOURCE,
      type: 'hello',
      sessionId: 'sess-1',
      allowedOrigin: 'https://evil.example',
    })
    expect(badHello.ok).toBe(true)
    if (!badHello.ok) return
    expect(checkBridgeSessionAndRevision(badHello.message, baseState)).toMatchObject({
      ok: false,
      code: 'ORIGIN_MISMATCH',
    })

    const goodHello = validateBridgeHostMessage({
      source: BRIDGE_HOST_SOURCE,
      type: 'hello',
      sessionId: 'sess-1',
      allowedOrigin: 'http://127.0.0.1:5178',
    })
    expect(goodHello.ok).toBe(true)
    if (!goodHello.ok) return
    expect(checkBridgeSessionAndRevision(goodHello.message, baseState)).toEqual({ ok: true })

    const patchMsg = validateBridgeHostMessage({
      source: BRIDGE_HOST_SOURCE,
      type: 'preview_patch',
      requestId: 'req-1',
      sessionId: 'sess-1',
      baseRevision: 2,
      payload: [],
    })
    expect(patchMsg.ok).toBe(true)
    if (!patchMsg.ok) return

    // Before handshake
    expect(checkBridgeSessionAndRevision(patchMsg.message, baseState)).toMatchObject({
      ok: false,
      code: 'INVALID_SESSION',
    })

    // Wrong session
    expect(
      checkBridgeSessionAndRevision(patchMsg.message, {
        ...baseState,
        activeSessionId: 'sess-other',
      }),
    ).toMatchObject({ ok: false, code: 'INVALID_SESSION' })

    // Revision mismatch
    expect(
      checkBridgeSessionAndRevision(patchMsg.message, { ...baseState, activeSessionId: 'sess-1' }),
    ).toMatchObject({ ok: false, code: 'REVISION_CONFLICT' })

    // Matching session & revision
    expect(
      checkBridgeSessionAndRevision(patchMsg.message, {
        ...baseState,
        activeSessionId: 'sess-1',
        currentRevision: 2,
      }),
    ).toEqual({ ok: true })
  })

  it('validates local project RPC payloads without allowing directory handles', () => {
    const request = {
      source: BRIDGE_EDITOR_SOURCE,
      type: 'local_project_request',
      requestId: 'local-1',
      sessionId: 'sess-1',
    }
    expect(
      validateBridgeEditorMessage({ ...request, payload: { operation: 'open' } }),
    ).toMatchObject({ ok: true, message: { payload: { operation: 'open' } } })
    expect(
      validateBridgeEditorMessage({ ...request, payload: { operation: 'clear' } }),
    ).toMatchObject({ ok: true, message: { payload: { operation: 'clear' } } })

    const save = validateBridgeEditorMessage({
      ...request,
      payload: {
        operation: 'save',
        identity: { documentId: 'doc-1', projectId: 'project-1' },
        files: [{ path: 'project.elecanvs', content: '{}' }],
      },
    })
    expect(save).toMatchObject({
      ok: true,
      message: {
        payload: {
          operation: 'save',
          identity: { documentId: 'doc-1', projectId: 'project-1' },
          files: [{ path: 'project.elecanvs', content: '{}', mediaType: 'application/json' }],
        },
      },
    })

    expect(
      validateBridgeEditorMessage({
        ...request,
        payload: { operation: 'open', handle: { kind: 'directory' } },
      }),
    ).toMatchObject({
      ok: true,
      message: { payload: { operation: 'open' } },
    })
    expect(
      validateBridgeEditorMessage({
        ...request,
        payload: {
          operation: 'save',
          identity: { documentId: 'doc-1' },
          files: [{ path: 'project.elecanvs', content: 42 }],
        },
      }),
    ).toMatchObject({ ok: false, code: 'INVALID_PAYLOAD' })
    expect(
      validateBridgeEditorMessage({ ...request, sessionId: '', payload: { operation: 'open' } }),
    ).toMatchObject({ ok: false, code: 'INVALID_SESSION' })

    const openResult = validateBridgeHostMessage({
      source: BRIDGE_HOST_SOURCE,
      type: 'local_project_result',
      requestId: 'local-1',
      sessionId: 'sess-1',
      payload: {
        operation: 'open',
        directoryName: 'demo',
        source: { fileName: 'document.json', kind: 'document', text: '{}' },
      },
    })
    expect(openResult.ok).toBe(true)
    expect(
      validateBridgeHostMessage({
        source: BRIDGE_HOST_SOURCE,
        type: 'local_project_result',
        requestId: 'local-1',
        sessionId: 'sess-1',
        payload: { operation: 'open', directoryName: 'demo', handle: { kind: 'directory' } },
      }),
    ).toMatchObject({ ok: false, code: 'INVALID_PAYLOAD' })
  })

  it('client postMessage bridge enforces explicit origin and attaches requestId/sessionId', () => {
    const postMessage = vi.fn()
    const fakeIframe = {
      src: 'http://127.0.0.1:5178/?hostOrigin=http://127.0.0.1:3000',
      contentWindow: { postMessage },
    } as unknown as HTMLIFrameElement

    expect(() => createElecanvsPostMessageBridge(fakeIframe, '*')).toThrow(/wildcard '\*'/)
    expect(() => createElecanvsPostMessageBridge(null, {})).toThrow()

    const bridge = createElecanvsPostMessageBridge(fakeIframe, { sessionId: 'sess-abc' })
    expect(bridge.targetOrigin).toBe('http://127.0.0.1:5178')
    expect(bridge.sessionId).toBe('sess-abc')

    bridge.hello('doc_10kv', 0)
    const loadReqId = bridge.loadDocument({ id: 'doc_10kv' })
    const previewReqId = bridge.previewPatch(
      [{ op: 'rename_wire_label', id: 'w1', label: 'A1' }],
      1,
    )
    const applyReqId = bridge.applyPatch([{ op: 'rename_wire_label', id: 'w1', label: 'A2' }], 1)
    const traceReqId = bridge.highlightTrace('dev_pkm', 'dev_yt')

    expect(postMessage).toHaveBeenCalledTimes(5)
    expect(postMessage.mock.calls[0]).toEqual([
      {
        source: BRIDGE_HOST_SOURCE,
        type: 'hello',
        sessionId: 'sess-abc',
        documentId: 'doc_10kv',
        revision: 0,
        allowedOrigin: 'http://127.0.0.1:5178',
      },
      'http://127.0.0.1:5178',
    ])
    expect(postMessage.mock.calls[1]).toEqual([
      {
        source: BRIDGE_HOST_SOURCE,
        type: 'load_document',
        requestId: loadReqId,
        sessionId: 'sess-abc',
        payload: { id: 'doc_10kv' },
      },
      'http://127.0.0.1:5178',
    ])
    expect(postMessage.mock.calls[2]).toEqual([
      {
        source: BRIDGE_HOST_SOURCE,
        type: 'preview_patch',
        requestId: previewReqId,
        sessionId: 'sess-abc',
        baseRevision: 1,
        payload: [{ op: 'rename_wire_label', id: 'w1', label: 'A1' }],
      },
      'http://127.0.0.1:5178',
    ])
    expect(postMessage.mock.calls[3]).toEqual([
      {
        source: BRIDGE_HOST_SOURCE,
        type: 'apply_patch',
        requestId: applyReqId,
        sessionId: 'sess-abc',
        baseRevision: 1,
        payload: [{ op: 'rename_wire_label', id: 'w1', label: 'A2' }],
      },
      'http://127.0.0.1:5178',
    ])
    expect(postMessage.mock.calls[4]).toEqual([
      {
        source: BRIDGE_HOST_SOURCE,
        type: 'trace',
        requestId: traceReqId,
        sessionId: 'sess-abc',
        payload: { from: 'dev_pkm', to: 'dev_yt' },
      },
      'http://127.0.0.1:5178',
    ])
    expect(new Set([loadReqId, previewReqId, applyReqId, traceReqId]).size).toBe(4)

    // String origin (non-wildcard) stays supported
    const strBridge = createElecanvsPostMessageBridge(fakeIframe, 'https://editor.example.com')
    expect(strBridge.targetOrigin).toBe('https://editor.example.com')
  })
})
