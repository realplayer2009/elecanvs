/**
 * Isomorphic postMessage bridge protocol types and security validators
 * shared between the `dsh` host client and `@elecanvs/editor`.
 *
 * Intentionally contains zero `node:*` imports so it can run in both
 * browser and Node.js environments.
 */

export const BRIDGE_HOST_SOURCE = 'dsh-elecanvs-host' as const
export const BRIDGE_EDITOR_SOURCE = 'dsh-elecanvs-editor' as const

export interface BridgeHelloMessage {
  source: typeof BRIDGE_HOST_SOURCE
  type: 'hello'
  sessionId: string
  documentId?: string
  revision?: number
  allowedOrigin: string
}

export interface BridgeReadyMessage {
  source: typeof BRIDGE_EDITOR_SOURCE
  type: 'ready'
  sessionId: string
  documentId: string
  revision: number
}

export interface BridgeLoadDocumentMessage {
  source: typeof BRIDGE_HOST_SOURCE
  type: 'load_document'
  requestId: string
  sessionId: string
  payload: unknown
}

export interface BridgePreviewPatchMessage {
  source: typeof BRIDGE_HOST_SOURCE
  type: 'preview_patch'
  requestId: string
  sessionId: string
  baseRevision?: number
  payload: unknown[]
}

export interface BridgeApplyPatchMessage {
  source: typeof BRIDGE_HOST_SOURCE
  type: 'apply_patch'
  requestId: string
  sessionId: string
  baseRevision?: number
  payload: unknown[]
}

export interface BridgeTraceMessage {
  source: typeof BRIDGE_HOST_SOURCE
  type: 'trace'
  requestId: string
  sessionId: string
  payload: { from: string; to?: string }
}

export type BridgeHostMessage =
  | BridgeHelloMessage
  | BridgeLoadDocumentMessage
  | BridgePreviewPatchMessage
  | BridgeApplyPatchMessage
  | BridgeTraceMessage

export interface BridgeResultMessage {
  source: typeof BRIDGE_EDITOR_SOURCE
  type: 'result'
  requestId: string
  sessionId: string
  ok: true
  data: unknown
}

export interface BridgeErrorMessage {
  source: typeof BRIDGE_EDITOR_SOURCE
  type: 'error'
  requestId?: string
  sessionId?: string
  ok: false
  code: string
  message: string
}

export type BridgeEditorMessage = BridgeReadyMessage | BridgeResultMessage | BridgeErrorMessage

export type BridgeHostMessageValidationResult =
  | { ok: true; message: BridgeHostMessage }
  | {
      ok: false
      code: 'INVALID_SOURCE' | 'INVALID_SESSION' | 'INVALID_PAYLOAD'
      message: string
      requestId?: string
      sessionId?: string
    }

export type BridgeEditorMessageValidationResult =
  | { ok: true; message: BridgeEditorMessage }
  | {
      ok: false
      code: 'INVALID_SOURCE' | 'INVALID_SESSION' | 'INVALID_PAYLOAD'
      message: string
      requestId?: string
      sessionId?: string
    }

export interface BridgeSessionGuardResult {
  ok: boolean
  code?: 'ORIGIN_MISMATCH' | 'INVALID_SESSION' | 'REVISION_CONFLICT'
  message?: string
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

/**
 * Validates that an origin string is an explicit `http://` or `https://` origin.
 * Rejects wildcards (`*`), opaque `'null'`, paths, trailing slashes, and non-http(s) schemes.
 */
export function isValidOrigin(origin: unknown): origin is string {
  if (typeof origin !== 'string') return false
  const trimmed = origin.trim()
  if (!trimmed || trimmed !== origin || trimmed === '*' || trimmed === 'null') {
    return false
  }
  try {
    const parsed = new URL(trimmed)
    return (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') && parsed.origin === trimmed
    )
  } catch {
    return false
  }
}

/**
 * Resolves an explicit `postMessage` target origin for the host side.
 * Never returns `'*'`; throws if no explicit valid http(s) origin can be determined.
 */
export function resolveHostTargetOrigin(iframeSrc?: string, explicitOrigin?: string): string {
  if (explicitOrigin !== undefined) {
    if (!isValidOrigin(explicitOrigin)) {
      throw new Error(
        `Invalid targetOrigin "${String(explicitOrigin)}": must be an explicit http:// or https:// origin (wildcard '*' is not allowed).`,
      )
    }
    return explicitOrigin
  }
  if (typeof iframeSrc === 'string' && iframeSrc.trim().length > 0) {
    try {
      const parsed = new URL(iframeSrc)
      if (
        (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
        isValidOrigin(parsed.origin)
      ) {
        return parsed.origin
      }
    } catch {
      // fall through to unified error
    }
    throw new Error(
      `Unable to resolve a valid http(s) targetOrigin from iframe src "${iframeSrc}".`,
    )
  }
  throw new Error(
    'Unable to resolve targetOrigin: pass options.targetOrigin or an iframe with an http(s) src.',
  )
}

let requestCounter = 0

/** Generates a unique request/session identifier for bridge messages without requiring `node:crypto`. */
export function createBridgeRequestId(): string {
  const randomUuid = globalThis.crypto?.randomUUID?.bind(globalThis.crypto)
  if (randomUuid) {
    return randomUuid()
  }
  requestCounter += 1
  return `req_${Date.now().toString(36)}_${requestCounter.toString(36)}_${Math.random().toString(36).slice(2, 10)}`
}

/** Strictly validates an incoming host-to-editor bridge message. */
export function validateBridgeHostMessage(data: unknown): BridgeHostMessageValidationResult {
  if (!isPlainObject(data) || data.source !== BRIDGE_HOST_SOURCE) {
    return { ok: false, code: 'INVALID_SOURCE', message: '消息来源不是 dsh-elecanvs-host' }
  }

  const requestId = isNonEmptyString(data.requestId) ? data.requestId : undefined
  const sessionId = isNonEmptyString(data.sessionId) ? data.sessionId : undefined

  if (!sessionId) {
    return {
      ok: false,
      code: 'INVALID_SESSION',
      message: '缺少有效的 sessionId',
      ...(requestId ? { requestId } : {}),
    }
  }

  const type = data.type
  if (type === 'hello') {
    if (typeof data.allowedOrigin !== 'string' || !isValidOrigin(data.allowedOrigin)) {
      return {
        ok: false,
        code: 'INVALID_PAYLOAD',
        message: 'hello 消息缺少有效的 allowedOrigin',
        sessionId,
      }
    }
    if (data.documentId !== undefined && typeof data.documentId !== 'string') {
      return {
        ok: false,
        code: 'INVALID_PAYLOAD',
        message: 'hello.documentId 必须是字符串',
        sessionId,
      }
    }
    if (
      data.revision !== undefined &&
      (typeof data.revision !== 'number' || !Number.isFinite(data.revision))
    ) {
      return {
        ok: false,
        code: 'INVALID_PAYLOAD',
        message: 'hello.revision 必须是有限数字',
        sessionId,
      }
    }
    return {
      ok: true,
      message: {
        source: BRIDGE_HOST_SOURCE,
        type: 'hello',
        sessionId,
        ...(data.documentId !== undefined ? { documentId: data.documentId } : {}),
        ...(data.revision !== undefined ? { revision: data.revision } : {}),
        allowedOrigin: data.allowedOrigin,
      },
    }
  }

  if (!requestId) {
    return {
      ok: false,
      code: 'INVALID_PAYLOAD',
      message: `${String(type)} 消息缺少有效的 requestId`,
      sessionId,
    }
  }

  if (type === 'load_document') {
    if (data.payload === undefined) {
      return {
        ok: false,
        code: 'INVALID_PAYLOAD',
        message: 'load_document 缺少 payload',
        requestId,
        sessionId,
      }
    }
    return {
      ok: true,
      message: {
        source: BRIDGE_HOST_SOURCE,
        type: 'load_document',
        requestId,
        sessionId,
        payload: data.payload,
      },
    }
  }

  if (type === 'preview_patch' || type === 'apply_patch') {
    if (!Array.isArray(data.payload)) {
      return {
        ok: false,
        code: 'INVALID_PAYLOAD',
        message: `${type} 的 payload 必须是数组`,
        requestId,
        sessionId,
      }
    }
    if (
      data.baseRevision !== undefined &&
      (typeof data.baseRevision !== 'number' || !Number.isFinite(data.baseRevision))
    ) {
      return {
        ok: false,
        code: 'INVALID_PAYLOAD',
        message: `${type} 的 baseRevision 必须是有限数字`,
        requestId,
        sessionId,
      }
    }
    return {
      ok: true,
      message: {
        source: BRIDGE_HOST_SOURCE,
        type,
        requestId,
        sessionId,
        ...(data.baseRevision !== undefined ? { baseRevision: data.baseRevision } : {}),
        payload: data.payload,
      },
    }
  }

  if (type === 'trace') {
    if (!isPlainObject(data.payload) || !isNonEmptyString(data.payload.from)) {
      return {
        ok: false,
        code: 'INVALID_PAYLOAD',
        message: 'trace.payload.from 必须是非空字符串',
        requestId,
        sessionId,
      }
    }
    if (data.payload.to !== undefined && typeof data.payload.to !== 'string') {
      return {
        ok: false,
        code: 'INVALID_PAYLOAD',
        message: 'trace.payload.to 必须是字符串',
        requestId,
        sessionId,
      }
    }
    return {
      ok: true,
      message: {
        source: BRIDGE_HOST_SOURCE,
        type: 'trace',
        requestId,
        sessionId,
        payload: {
          from: data.payload.from,
          ...(data.payload.to !== undefined ? { to: data.payload.to } : {}),
        },
      },
    }
  }

  return {
    ok: false,
    code: 'INVALID_PAYLOAD',
    message: `不支持的桥接消息类型: ${String(type)}`,
    requestId,
    sessionId,
  }
}

/**
 * Strictly validates an incoming editor-to-host bridge message.
 *
 * This is the mirror of `validateBridgeHostMessage`: origin and source-window
 * checks remain the caller's responsibility (they need the live `MessageEvent`).
 */
export function validateBridgeEditorMessage(data: unknown): BridgeEditorMessageValidationResult {
  if (!isPlainObject(data) || data.source !== BRIDGE_EDITOR_SOURCE) {
    return { ok: false, code: 'INVALID_SOURCE', message: '消息来源不是 dsh-elecanvs-editor' }
  }

  const type = data.type
  const sessionId = isNonEmptyString(data.sessionId) ? data.sessionId : undefined
  const requestId = isNonEmptyString(data.requestId) ? data.requestId : undefined

  if (type === 'ready') {
    if (!sessionId) {
      return { ok: false, code: 'INVALID_SESSION', message: 'ready 缺少有效的 sessionId' }
    }
    if (!isNonEmptyString(data.documentId)) {
      return {
        ok: false,
        code: 'INVALID_PAYLOAD',
        message: 'ready.documentId 必须是非空字符串',
        sessionId,
      }
    }
    if (typeof data.revision !== 'number' || !Number.isFinite(data.revision)) {
      return {
        ok: false,
        code: 'INVALID_PAYLOAD',
        message: 'ready.revision 必须是有限数字',
        sessionId,
      }
    }
    return {
      ok: true,
      message: {
        source: BRIDGE_EDITOR_SOURCE,
        type: 'ready',
        sessionId,
        documentId: data.documentId,
        revision: data.revision,
      },
    }
  }

  if (type === 'result') {
    if (!requestId) {
      return { ok: false, code: 'INVALID_PAYLOAD', message: 'result 缺少有效的 requestId' }
    }
    if (!sessionId) {
      return {
        ok: false,
        code: 'INVALID_SESSION',
        message: 'result 缺少有效的 sessionId',
        requestId,
      }
    }
    if (data.ok !== true) {
      return {
        ok: false,
        code: 'INVALID_PAYLOAD',
        message: 'result.ok 必须为 true',
        requestId,
        sessionId,
      }
    }
    return {
      ok: true,
      message: {
        source: BRIDGE_EDITOR_SOURCE,
        type: 'result',
        requestId,
        sessionId,
        ok: true,
        data: data.data,
      },
    }
  }

  if (type === 'error') {
    if (data.ok !== false) {
      return {
        ok: false,
        code: 'INVALID_PAYLOAD',
        message: 'error.ok 必须为 false',
        requestId,
        sessionId,
      }
    }
    if (!isNonEmptyString(data.code)) {
      return {
        ok: false,
        code: 'INVALID_PAYLOAD',
        message: 'error.code 必须是非空字符串',
        requestId,
        sessionId,
      }
    }
    if (typeof data.message !== 'string') {
      return {
        ok: false,
        code: 'INVALID_PAYLOAD',
        message: 'error.message 必须是字符串',
        requestId,
        sessionId,
      }
    }
    return {
      ok: true,
      message: {
        source: BRIDGE_EDITOR_SOURCE,
        type: 'error',
        ...(requestId ? { requestId } : {}),
        ...(sessionId ? { sessionId } : {}),
        ok: false,
        code: data.code,
        message: data.message,
      },
    }
  }

  return { ok: false, code: 'INVALID_PAYLOAD', message: `不支持的桥接消息类型: ${String(type)}` }
}

export interface ElecanvsBridgeOptions {
  /** Explicit editor origin (e.g. "http://127.0.0.1:5178"). Never accepts "*". */
  targetOrigin?: string
  /** Optional stable session identifier; generated automatically when omitted. */
  sessionId?: string
}

/**
 * Host-side postMessage bridge for an editor iframe. Messages are always sent
 * with an explicit target origin; never with the wildcard origin.
 */
export function createElecanvsPostMessageBridge(
  iframe: HTMLIFrameElement | null,
  options: ElecanvsBridgeOptions | string = {},
) {
  const normalizedOptions: ElecanvsBridgeOptions =
    typeof options === 'string' ? { targetOrigin: options } : options
  const targetOrigin = resolveHostTargetOrigin(iframe?.src, normalizedOptions.targetOrigin)
  const sessionId = normalizedOptions.sessionId?.trim() || createBridgeRequestId()

  const send = (
    message:
      | BridgeHelloMessage
      | BridgeLoadDocumentMessage
      | BridgePreviewPatchMessage
      | BridgeApplyPatchMessage
      | BridgeTraceMessage,
  ) => {
    iframe?.contentWindow?.postMessage(message, targetOrigin)
  }

  return {
    targetOrigin,
    sessionId,
    hello(documentId?: string, revision?: number) {
      send({
        source: BRIDGE_HOST_SOURCE,
        type: 'hello',
        sessionId,
        ...(documentId !== undefined ? { documentId } : {}),
        ...(revision !== undefined ? { revision } : {}),
        allowedOrigin: targetOrigin,
      })
    },
    loadDocument(document: unknown) {
      const requestId = createBridgeRequestId()
      send({
        source: BRIDGE_HOST_SOURCE,
        type: 'load_document',
        requestId,
        sessionId,
        payload: document,
      })
      return requestId
    },
    previewPatch(ops: unknown[], baseRevision?: number) {
      const requestId = createBridgeRequestId()
      send({
        source: BRIDGE_HOST_SOURCE,
        type: 'preview_patch',
        requestId,
        sessionId,
        ...(baseRevision !== undefined ? { baseRevision } : {}),
        payload: ops,
      })
      return requestId
    },
    applyPatch(ops: unknown[], baseRevision?: number) {
      const requestId = createBridgeRequestId()
      send({
        source: BRIDGE_HOST_SOURCE,
        type: 'apply_patch',
        requestId,
        sessionId,
        ...(baseRevision !== undefined ? { baseRevision } : {}),
        payload: ops,
      })
      return requestId
    },
    highlightTrace(from: string, to?: string) {
      const requestId = createBridgeRequestId()
      send({
        source: BRIDGE_HOST_SOURCE,
        type: 'trace',
        requestId,
        sessionId,
        payload: { from, ...(to !== undefined ? { to } : {}) },
      })
      return requestId
    },
  }
}

/**
 * Validates handshake origin, active session ID, and optimistic revision check
 * for a validated host message against current editor bridge state.
 */
export function checkBridgeSessionAndRevision(
  message: BridgeHostMessage,
  state: { editorOrigin: string; activeSessionId: string | null; currentRevision: number },
): BridgeSessionGuardResult {
  if (message.type === 'hello') {
    if (message.allowedOrigin !== state.editorOrigin) {
      return {
        ok: false,
        code: 'ORIGIN_MISMATCH',
        message: `allowedOrigin (${message.allowedOrigin}) 与编辑器来源 (${state.editorOrigin}) 不匹配`,
      }
    }
    return { ok: true }
  }

  if (!state.activeSessionId || message.sessionId !== state.activeSessionId) {
    return {
      ok: false,
      code: 'INVALID_SESSION',
      message: '未完成 hello 握手或 sessionId 不匹配',
    }
  }

  if (
    (message.type === 'preview_patch' || message.type === 'apply_patch') &&
    message.baseRevision !== undefined &&
    message.baseRevision !== state.currentRevision
  ) {
    return {
      ok: false,
      code: 'REVISION_CONFLICT',
      message: `版本冲突：期望 revision ${message.baseRevision}，当前 revision ${state.currentRevision}`,
    }
  }

  return { ok: true }
}
