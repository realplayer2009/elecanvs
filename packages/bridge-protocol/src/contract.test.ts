import { describe, expect, it } from 'vitest'
import {
  BRIDGE_EDITOR_SOURCE,
  BRIDGE_HOST_SOURCE,
  checkBridgeSessionAndRevision,
  isValidOrigin,
  validateBridgeEditorMessage,
  validateBridgeHostMessage,
  type BridgeEditorMessage,
  type BridgeHostMessage,
} from './index.js'

const ORIGIN = 'http://127.0.0.1:5178'
const SESSION = 'session-contract'

function hostRequest(data: Record<string, unknown>): BridgeHostMessage {
  const result = validateBridgeHostMessage(data)
  expect(result.ok).toBe(true)
  if (!result.ok) throw new Error(result.message)
  return result.message
}

function editorReply(data: Record<string, unknown>): BridgeEditorMessage {
  const result = validateBridgeEditorMessage(data)
  expect(result.ok).toBe(true)
  if (!result.ok) throw new Error(result.message)
  return result.message
}

describe('@elecanvs/bridge-protocol host/editor contract', () => {
  it('validates a complete host request -> editor reply round trip', () => {
    const hello = hostRequest({
      source: BRIDGE_HOST_SOURCE,
      type: 'hello',
      sessionId: SESSION,
      documentId: 'doc-main',
      revision: 0,
      allowedOrigin: ORIGIN,
    })
    expect(
      checkBridgeSessionAndRevision(hello, {
        editorOrigin: ORIGIN,
        activeSessionId: null,
        currentRevision: 0,
      }),
    ).toEqual({ ok: true })
    expect(
      editorReply({
        source: BRIDGE_EDITOR_SOURCE,
        type: 'ready',
        sessionId: SESSION,
        documentId: 'doc-main',
        revision: 0,
      }),
    ).toMatchObject({ type: 'ready', documentId: 'doc-main' })

    const requests: Array<[Record<string, unknown>, number | undefined]> = [
      [
        {
          source: BRIDGE_HOST_SOURCE,
          type: 'load_document',
          requestId: 'req-load',
          sessionId: SESSION,
          payload: { id: 'doc-main', sheets: [] },
        },
        undefined,
      ],
      [
        {
          source: BRIDGE_HOST_SOURCE,
          type: 'preview_patch',
          requestId: 'req-preview',
          sessionId: SESSION,
          baseRevision: 1,
          payload: [{ op: 'rename_wire_label', id: 'w1', label: '101' }],
        },
        1,
      ],
      [
        {
          source: BRIDGE_HOST_SOURCE,
          type: 'apply_patch',
          requestId: 'req-apply',
          sessionId: SESSION,
          baseRevision: 2,
          payload: [{ op: 'rename_wire_label', id: 'w1', label: '102' }],
        },
        2,
      ],
      [
        {
          source: BRIDGE_HOST_SOURCE,
          type: 'trace',
          requestId: 'req-trace',
          sessionId: SESSION,
          payload: { from: 'dev_pkm', to: 'dev_yt' },
        },
        undefined,
      ],
    ]

    for (const [raw, revision] of requests) {
      const message = hostRequest(raw)
      expect(
        checkBridgeSessionAndRevision(message, {
          editorOrigin: ORIGIN,
          activeSessionId: SESSION,
          currentRevision: revision ?? 3,
        }),
      ).toEqual({ ok: true })
      expect(
        editorReply({
          source: BRIDGE_EDITOR_SOURCE,
          type: 'result',
          requestId: raw.requestId,
          sessionId: SESSION,
          ok: true,
          data: { revision: 4 },
        }),
      ).toMatchObject({ type: 'result', requestId: raw.requestId, ok: true })
    }
  })

  it('rejects forged sources, invalid payloads and unknown types without throwing', () => {
    const cases: unknown[] = [
      null,
      'hello',
      [],
      { source: 'other-host', type: 'hello', sessionId: SESSION, allowedOrigin: ORIGIN },
      { source: BRIDGE_HOST_SOURCE, type: 'hello', sessionId: '', allowedOrigin: ORIGIN },
      { source: BRIDGE_HOST_SOURCE, type: 'hello', sessionId: SESSION, allowedOrigin: '*' },
      {
        source: BRIDGE_HOST_SOURCE,
        type: 'preview_patch',
        requestId: 'r1',
        sessionId: SESSION,
        payload: {},
      },
      {
        source: BRIDGE_HOST_SOURCE,
        type: 'apply_patch',
        requestId: 'r1',
        sessionId: SESSION,
        baseRevision: '1',
        payload: [],
      },
      {
        source: BRIDGE_HOST_SOURCE,
        type: 'trace',
        requestId: 'r1',
        sessionId: SESSION,
        payload: { from: ' ', to: 1 },
      },
      {
        source: BRIDGE_HOST_SOURCE,
        type: 'not-a-request',
        requestId: 'r1',
        sessionId: SESSION,
        payload: [],
      },
    ]
    for (const data of cases) {
      expect(validateBridgeHostMessage(data)).toMatchObject({ ok: false })
    }
    expect(validateBridgeEditorMessage({ source: 'other', type: 'ready' })).toMatchObject({
      ok: false,
      code: 'INVALID_SOURCE',
    })
    expect(
      validateBridgeEditorMessage({
        source: BRIDGE_EDITOR_SOURCE,
        type: 'result',
        requestId: 'r1',
        sessionId: SESSION,
        ok: false,
        data: {},
      }),
    ).toMatchObject({ ok: false, code: 'INVALID_PAYLOAD' })
    expect(
      validateBridgeEditorMessage({
        source: BRIDGE_EDITOR_SOURCE,
        type: 'error',
        ok: false,
        code: ' ',
        message: 'bad',
      }),
    ).toMatchObject({ ok: false, code: 'INVALID_PAYLOAD' })
  })

  it('rejects origin spoofing and wildcard origins', () => {
    for (const origin of [
      '*',
      'null',
      'http://127.0.0.1:5178.evil.example',
      'http://127.0.0.1:5178@evil.example',
      'https://127.0.0.1:5178/path',
      'https://127.0.0.1:5178/',
      'data:text/html,evil',
    ]) {
      expect(isValidOrigin(origin)).toBe(false)
    }
    expect(isValidOrigin(ORIGIN)).toBe(true)
  })

  it('enforces handshake, session isolation and optimistic revision atomically', () => {
    const hello = hostRequest({
      source: BRIDGE_HOST_SOURCE,
      type: 'hello',
      sessionId: SESSION,
      allowedOrigin: 'https://evil.example',
    })
    expect(
      checkBridgeSessionAndRevision(hello, {
        editorOrigin: ORIGIN,
        activeSessionId: null,
        currentRevision: 0,
      }),
    ).toMatchObject({ ok: false, code: 'ORIGIN_MISMATCH' })

    const patch = hostRequest({
      source: BRIDGE_HOST_SOURCE,
      type: 'apply_patch',
      requestId: 'r1',
      sessionId: SESSION,
      baseRevision: 1,
      payload: [],
    })
    expect(
      checkBridgeSessionAndRevision(patch, {
        editorOrigin: ORIGIN,
        activeSessionId: 'other-session',
        currentRevision: 1,
      }),
    ).toMatchObject({ ok: false, code: 'INVALID_SESSION' })
    expect(
      checkBridgeSessionAndRevision(patch, {
        editorOrigin: ORIGIN,
        activeSessionId: SESSION,
        currentRevision: 2,
      }),
    ).toMatchObject({ ok: false, code: 'REVISION_CONFLICT' })
    expect(
      checkBridgeSessionAndRevision(patch, {
        editorOrigin: ORIGIN,
        activeSessionId: SESSION,
        currentRevision: 1,
      }),
    ).toEqual({ ok: true })
  })
})
