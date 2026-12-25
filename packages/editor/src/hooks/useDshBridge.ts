import { useCallback, useEffect, useRef } from 'react'
import type { MutableRefObject } from 'react'
import type { Graph } from '@antv/x6'
import {
  BRIDGE_EDITOR_SOURCE,
  checkBridgeSessionAndRevision,
  createBridgeRequestId,
  isValidOrigin,
  validateBridgeHostMessage,
} from '@elecanvs/bridge-protocol'
import type {
  BridgeLocalProjectRequestPayload,
  BridgeLocalProjectResultPayload,
} from '@elecanvs/bridge-protocol'
import {
  applyPatchAtomic,
  getDefaultSheetId,
  traceConnectedComponent,
  tracePath,
  validateDocument,
} from '@elecanvs/ir'
import type { DocumentDiff, ElecanvsDocument, PatchOperation, TraceResult } from '@elecanvs/ir'
import type { TabKey } from '../constants.js'
import { localize } from '../i18n.js'
const LOCAL_PROJECT_TIMEOUT_MS = 60_000

interface PendingLocalProjectRequest {
  operation: BridgeLocalProjectRequestPayload['operation']
  resolve: (payload: BridgeLocalProjectResultPayload) => void
  reject: (error: Error) => void
  timeout: ReturnType<typeof setTimeout>
}

function getEmbeddedHostOrigin(): string | null {
  if (typeof window === 'undefined' || window.parent === window) return null
  const candidate = new URLSearchParams(window.location.search).get('hostOrigin')
  return isValidOrigin(candidate) && candidate !== window.location.origin ? candidate : null
}

interface UseDshBridgeOptions {
  graphRef: MutableRefObject<Graph | null>
  docRef: MutableRefObject<ElecanvsDocument>
  baseDocRef: MutableRefObject<ElecanvsDocument>
  previewDocRef: MutableRefObject<ElecanvsDocument | null>
  bridgeSessionRef: MutableRefObject<string | null>
  bridgeRevisionRef: MutableRefObject<number>
  pendingFocusIdRef: MutableRefObject<string | null>
  commitDoc: (next: ElecanvsDocument, recordHistory?: boolean) => void
  replaceDoc: (doc: ElecanvsDocument) => void
  previewPatch: (doc: ElecanvsDocument, diff: DocumentDiff) => void
  clearPreview: () => void
  setActiveSheetId: (id: string) => void
  onDocumentLoaded?: () => void
  bumpSheetEditingReset: () => void
  setPatchJson: (json: string) => void
  setPatchMsg: (msg: string) => void
  setTraceFrom: (from: string) => void
  setTraceTo: (to: string) => void
  setTraceResult: (result: TraceResult | null) => void
  setActiveTab: (tab: TabKey) => void
  setStatusMsg: (msg: string) => void
  /** Schedule a fit-to-view after a document load (sets the first-render LOD hint). */
  requestFitView?: (delayMs?: number) => void
}

export function useDshBridge({
  graphRef,
  docRef,
  baseDocRef,
  previewDocRef,
  bridgeSessionRef,
  bridgeRevisionRef,
  pendingFocusIdRef,
  commitDoc,
  replaceDoc,
  previewPatch,
  clearPreview,
  setActiveSheetId,
  onDocumentLoaded,
  bumpSheetEditingReset,
  setPatchJson,
  setPatchMsg,
  setTraceFrom,
  setTraceTo,
  setTraceResult,
  setActiveTab,
  setStatusMsg,
  requestFitView,
}: UseDshBridgeOptions) {
  const pendingLocalProjectRequestsRef = useRef(new Map<string, PendingLocalProjectRequest>())

  useEffect(() => {
    const pending = pendingLocalProjectRequestsRef.current
    return () => {
      for (const request of pending.values()) {
        clearTimeout(request.timeout)
        request.reject(new Error(localize('页面已关闭，本地项目请求已取消。')))
      }
      pending.clear()
    }
  }, [])

  const requestHostLocalProject = useCallback(
    (
      payload: BridgeLocalProjectRequestPayload,
    ): Promise<BridgeLocalProjectResultPayload> | null => {
      const hostOrigin = getEmbeddedHostOrigin()
      if (!hostOrigin) return null
      const sessionId = bridgeSessionRef.current
      if (!sessionId) {
        return Promise.reject(new Error(localize('宿主连接尚未就绪，请稍后重试。')))
      }
      return new Promise((resolve, reject) => {
        const requestId = createBridgeRequestId()
        const timeout = setTimeout(() => {
          pendingLocalProjectRequestsRef.current.delete(requestId)
          reject(new Error(localize('宿主未响应本地项目请求，请重试。')))
        }, LOCAL_PROJECT_TIMEOUT_MS)
        pendingLocalProjectRequestsRef.current.set(requestId, {
          operation: payload.operation,
          resolve,
          reject,
          timeout,
        })
        window.parent.postMessage(
          {
            source: BRIDGE_EDITOR_SOURCE,
            type: 'local_project_request',
            requestId,
            sessionId,
            payload,
          },
          hostOrigin,
        )
      })
    },
    [bridgeSessionRef],
  )

  // Listen for host messages when embedded in dsh right-sidebar tab
  useEffect(() => {
    const allowedHostOrigin = getEmbeddedHostOrigin() ?? window.location.origin

    const onMessage = (evt: MessageEvent) => {
      if (!isValidOrigin(evt.origin) || evt.origin !== allowedHostOrigin) return

      const reply = (msg: Record<string, unknown>) => {
        const sourceWin = evt.source as WindowProxy | null
        if (evt.source !== window.parent && evt.source !== window) return
        const targetWin =
          sourceWin && typeof sourceWin.postMessage === 'function' ? sourceWin : window
        targetWin.postMessage(msg, evt.origin)
      }

      const replyError = (
        code: string,
        message: string,
        requestId?: string,
        sessionId?: string,
      ) => {
        reply({
          source: BRIDGE_EDITOR_SOURCE,
          type: 'error',
          ...(requestId ? { requestId } : {}),
          ...(sessionId ? { sessionId } : {}),
          ok: false,
          code,
          message,
        })
      }

      const validated = validateBridgeHostMessage(evt.data)
      if (!validated.ok) {
        replyError(validated.code, validated.message, validated.requestId, validated.sessionId)
        return
      }
      const message = validated.message
      const guard = checkBridgeSessionAndRevision(message, {
        editorOrigin: window.location.origin,
        activeSessionId: bridgeSessionRef.current,
        currentRevision: bridgeRevisionRef.current,
      })
      if (!guard.ok) {
        replyError(
          guard.code ?? 'INVALID_SESSION',
          guard.message ?? '桥接会话校验失败',
          message.type === 'hello' ? undefined : message.requestId,
          message.sessionId,
        )
        return
      }

      if (message.type === 'local_project_result' || message.type === 'local_project_error') {
        const pending = pendingLocalProjectRequestsRef.current.get(message.requestId)
        if (!pending) return
        if (
          message.type === 'local_project_result' &&
          pending.operation !== message.payload.operation
        ) {
          return
        }
        pendingLocalProjectRequestsRef.current.delete(message.requestId)
        clearTimeout(pending.timeout)
        if (message.type === 'local_project_result') {
          pending.resolve(message.payload)
          return
        }
        if (message.payload.code === 'PICKER_CANCELLED') {
          const error = new Error(localize('已取消文件夹选择。'))
          error.name = 'AbortError'
          pending.reject(error)
          return
        }
        const error = new Error(
          message.payload.code === 'IDENTITY_CONFLICT'
            ? message.payload.message
            : message.payload.code === 'PERMISSION_DENIED'
              ? localize('没有文件夹读写权限：{msg}', { msg: message.payload.message })
              : localize('宿主本地项目请求失败：{msg}', { msg: message.payload.message }),
        )
        error.name = message.payload.code
        pending.reject(error)
        return
      }

      if (message.type === 'hello') {
        bridgeSessionRef.current = message.sessionId
        reply({
          source: BRIDGE_EDITOR_SOURCE,
          type: 'ready',
          sessionId: message.sessionId,
          documentId: baseDocRef.current.id,
          revision: bridgeRevisionRef.current,
        })
        return
      }

      const { requestId, sessionId } = message

      if (message.type === 'load_document') {
        if (previewDocRef.current) {
          replyError(
            'PREVIEW_ACTIVE',
            localize('Diff 预览中，请先应用或取消补丁后再加载文档。'),
            requestId,
            sessionId,
          )
          return
        }
        const res = validateDocument(message.payload)
        if (!res.valid || !res.document) {
          replyError(
            'INVALID_PAYLOAD',
            res.issues.map((i) => `${i.path}: ${i.message}`).join('; ') || '文档校验失败',
            requestId,
            sessionId,
          )
          return
        }
        bridgeRevisionRef.current += 1
        replaceDoc(res.document)
        onDocumentLoaded?.()
        setActiveSheetId(getDefaultSheetId(res.document))
        bumpSheetEditingReset()
        pendingFocusIdRef.current = null
        clearPreview()
        setStatusMsg(localize('已从 dsh 加载图纸：{title}', { title: res.document.title }))
        if (requestFitView) requestFitView(40)
        else setTimeout(() => graphRef.current?.zoomToFit({ padding: 48, maxScale: 1 }), 40)
        reply({
          source: BRIDGE_EDITOR_SOURCE,
          type: 'result',
          requestId,
          sessionId,
          ok: true,
          data: {
            documentId: res.document.id,
            title: res.document.title,
            revision: bridgeRevisionRef.current,
          },
        })
        return
      }

      if (message.type === 'preview_patch' || message.type === 'apply_patch') {
        if (previewDocRef.current) {
          replyError(
            'PREVIEW_ACTIVE',
            localize('Diff 预览中，请先应用或取消补丁后再继续。'),
            requestId,
            sessionId,
          )
          return
        }
        const ops = message.payload as PatchOperation[]
        let res: ReturnType<typeof applyPatchAtomic>
        try {
          res = applyPatchAtomic(baseDocRef.current, ops)
        } catch (err) {
          replyError(
            'PATCH_ERROR',
            err instanceof Error ? err.message : String(err),
            requestId,
            sessionId,
          )
          return
        }
        if (res.errors.length > 0) {
          replyError('PATCH_ERROR', res.errors.join('; '), requestId, sessionId)
          return
        }
        setPatchJson(JSON.stringify(ops, null, 2))
        if (message.type === 'preview_patch') {
          previewPatch(res.document, res.diff)
          setActiveTab('ai')
          setPatchMsg(localize('dsh 推送补丁预览：{summary}', { summary: res.diff.summary }))
        } else {
          commitDoc(res.document)
          setActiveTab('ai')
          setPatchMsg(localize('dsh 已应用补丁：{summary}', { summary: res.diff.summary }))
        }
        reply({
          source: BRIDGE_EDITOR_SOURCE,
          type: 'result',
          requestId,
          sessionId,
          ok: true,
          data: {
            applied: res.applied,
            diff: res.diff,
            revision: bridgeRevisionRef.current,
          },
        })
        return
      }

      if (message.type === 'trace') {
        const { from, to } = message.payload
        setTraceFrom(from)
        setTraceTo(to ?? '')
        const tr = to
          ? tracePath(docRef.current, from, to)
          : traceConnectedComponent(docRef.current, from)
        setTraceResult(tr)
        setActiveTab('trace')
        reply({
          source: BRIDGE_EDITOR_SOURCE,
          type: 'result',
          requestId,
          sessionId,
          ok: true,
          data: {
            found: Boolean(tr),
            trace: tr,
            revision: bridgeRevisionRef.current,
          },
        })
      }
    }
    // Announce the editor origin and the host origin it accepts before any
    // handshake, so the host can surface an explicit ORIGIN_MISMATCH error
    // instead of waiting for a silent handshake timeout.
    if (window.parent !== window) {
      window.parent.postMessage(
        {
          source: BRIDGE_EDITOR_SOURCE,
          type: 'boot',
          editorOrigin: window.location.origin,
          allowedHostOrigin,
        },
        '*',
      )
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [
    baseDocRef,
    previewDocRef,
    bridgeRevisionRef,
    bridgeSessionRef,
    bumpSheetEditingReset,
    commitDoc,
    docRef,
    graphRef,
    pendingFocusIdRef,
    setActiveSheetId,
    onDocumentLoaded,
    setActiveTab,
    replaceDoc,
    previewPatch,
    clearPreview,
    setPatchJson,
    setPatchMsg,
    setStatusMsg,
    setTraceFrom,
    setTraceResult,
    setTraceTo,
    requestFitView,
  ])

  return {
    requestHostLocalProject,
    hostLocalProjectSupported: getEmbeddedHostOrigin() !== null,
  }
}
