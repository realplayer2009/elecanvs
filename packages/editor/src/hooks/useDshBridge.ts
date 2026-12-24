import { useEffect } from 'react'
import type { MutableRefObject } from 'react'
import type { Graph } from '@antv/x6'
import {
  applyPatch,
  getDefaultSheetId,
  traceConnectedComponent,
  tracePath,
  validateDocument,
} from '@elecanvs/ir'
import type { DocumentDiff, ElecanvsDocument, PatchOperation, TraceResult } from '@elecanvs/ir'
import type { TabKey } from '../constants.js'
import { localize } from '../i18n.js'

interface UseDshBridgeOptions {
  graphRef: MutableRefObject<Graph | null>
  docRef: MutableRefObject<ElecanvsDocument>
  baseDocRef: MutableRefObject<ElecanvsDocument>
  previewDocRef: MutableRefObject<ElecanvsDocument | null>
  bridgeSessionRef: MutableRefObject<string | null>
  bridgeRevisionRef: MutableRefObject<number>
  pendingFocusIdRef: MutableRefObject<string | null>
  commitDoc: (next: ElecanvsDocument, recordHistory?: boolean) => void
  setDoc: (doc: ElecanvsDocument) => void
  setActiveSheetId: (id: string) => void
  onDocumentLoaded?: () => void
  bumpSheetEditingReset: () => void
  setPreviewDoc: (doc: ElecanvsDocument | null) => void
  setPreviewDiff: (diff: DocumentDiff | null) => void
  setPatchJson: (json: string) => void
  setPatchMsg: (msg: string) => void
  setTraceFrom: (from: string) => void
  setTraceTo: (to: string) => void
  setTraceResult: (result: TraceResult | null) => void
  setActiveTab: (tab: TabKey) => void
  setStatusMsg: (msg: string) => void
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
  setDoc,
  setActiveSheetId,
  onDocumentLoaded,
  bumpSheetEditingReset,
  setPreviewDoc,
  setPreviewDiff,
  setPatchJson,
  setPatchMsg,
  setTraceFrom,
  setTraceTo,
  setTraceResult,
  setActiveTab,
  setStatusMsg,
}: UseDshBridgeOptions) {
  // Listen for host messages when embedded in dsh right-sidebar tab
  useEffect(() => {
    const isValidHttpOrigin = (value: unknown): value is string => {
      if (typeof value !== 'string') return false
      const trimmed = value.trim()
      if (!trimmed || trimmed !== value || trimmed === '*' || trimmed === 'null') return false
      try {
        const parsed = new URL(trimmed)
        return (
          (parsed.protocol === 'http:' || parsed.protocol === 'https:') && parsed.origin === trimmed
        )
      } catch {
        return false
      }
    }

    const queryHostOrigin = new URLSearchParams(window.location.search).get('hostOrigin')
    const allowedHostOrigin = isValidHttpOrigin(queryHostOrigin)
      ? queryHostOrigin
      : window.location.origin

    const onMessage = (evt: MessageEvent) => {
      if (!isValidHttpOrigin(evt.origin) || evt.origin !== allowedHostOrigin) return
      const data = evt.data as Record<string, unknown> | null
      if (
        !data ||
        typeof data !== 'object' ||
        Array.isArray(data) ||
        data.source !== 'dsh-elecanvs-host'
      )
        return

      const reply = (msg: Record<string, unknown>) => {
        const sourceWin = evt.source as WindowProxy | null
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
          source: 'dsh-elecanvs-editor',
          type: 'error',
          ...(requestId ? { requestId } : {}),
          ...(sessionId ? { sessionId } : {}),
          ok: false,
          code,
          message,
        })
      }

      const type = data.type
      const sessionId =
        typeof data.sessionId === 'string' && data.sessionId.trim() ? data.sessionId : undefined
      const requestId =
        typeof data.requestId === 'string' && data.requestId.trim() ? data.requestId : undefined

      if (type === 'hello') {
        if (!sessionId) {
          replyError('INVALID_SESSION', 'hello 缺少有效的 sessionId')
          return
        }
        if (data.allowedOrigin !== undefined && data.allowedOrigin !== window.location.origin) {
          replyError(
            'ORIGIN_MISMATCH',
            `allowedOrigin (${String(data.allowedOrigin)}) 与编辑器来源 (${window.location.origin}) 不匹配`,
            undefined,
            sessionId,
          )
          return
        }
        bridgeSessionRef.current = sessionId
        reply({
          source: 'dsh-elecanvs-editor',
          type: 'ready',
          sessionId,
          documentId: baseDocRef.current.id,
          revision: bridgeRevisionRef.current,
        })
        return
      }

      if (!requestId) {
        replyError('INVALID_PAYLOAD', `${String(type)} 缺少有效的 requestId`, undefined, sessionId)
        return
      }

      if (!bridgeSessionRef.current || !sessionId || sessionId !== bridgeSessionRef.current) {
        replyError('INVALID_SESSION', '未完成 hello 握手或 sessionId 不匹配', requestId, sessionId)
        return
      }

      if (type === 'load_document') {
        const res = validateDocument(data.payload)
        if (!res.valid || !res.document) {
          replyError(
            'INVALID_PAYLOAD',
            res.issues.map((i) => `${i.path}: ${i.message}`).join('; ') || '文档校验失败',
            requestId,
            sessionId,
          )
          return
        }
        baseDocRef.current = res.document
        docRef.current = res.document
        previewDocRef.current = null
        bridgeRevisionRef.current += 1
        setDoc(res.document)
        onDocumentLoaded?.()
        setActiveSheetId(getDefaultSheetId(res.document))
        bumpSheetEditingReset()
        pendingFocusIdRef.current = null
        setPreviewDoc(null)
        setPreviewDiff(null)
        setStatusMsg(localize('已从 dsh 加载图纸：{title}', { title: res.document.title }))
        setTimeout(() => graphRef.current?.zoomToFit({ padding: 48, maxScale: 1 }), 40)
        reply({
          source: 'dsh-elecanvs-editor',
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

      if (type === 'preview_patch' || type === 'apply_patch') {
        if (
          data.baseRevision !== undefined &&
          (typeof data.baseRevision !== 'number' || !Number.isFinite(data.baseRevision))
        ) {
          replyError('INVALID_PAYLOAD', 'baseRevision 必须是有限数字', requestId, sessionId)
          return
        }
        if (data.baseRevision !== undefined && data.baseRevision !== bridgeRevisionRef.current) {
          replyError(
            'REVISION_CONFLICT',
            `版本冲突：期望 revision ${data.baseRevision}，当前 revision ${bridgeRevisionRef.current}`,
            requestId,
            sessionId,
          )
          return
        }
        if (!Array.isArray(data.payload)) {
          replyError('INVALID_PAYLOAD', `${type} 的 payload 必须是数组`, requestId, sessionId)
          return
        }
        const ops = data.payload as PatchOperation[]
        let res: ReturnType<typeof applyPatch>
        try {
          res = applyPatch(baseDocRef.current, ops)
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
        if (type === 'preview_patch') {
          setPreviewDoc(res.document)
          setPreviewDiff(res.diff)
          setActiveTab('ai')
          setPatchMsg(localize('dsh 推送补丁预览：{summary}', { summary: res.diff.summary }))
        } else {
          commitDoc(res.document)
          setActiveTab('ai')
          setPatchMsg(localize('dsh 已应用补丁：{summary}', { summary: res.diff.summary }))
        }
        reply({
          source: 'dsh-elecanvs-editor',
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

      if (type === 'trace') {
        if (!data.payload || typeof data.payload !== 'object' || Array.isArray(data.payload)) {
          replyError('INVALID_PAYLOAD', 'trace 的 payload 必须是对象', requestId, sessionId)
          return
        }
        const { from, to } = data.payload as { from?: unknown; to?: unknown }
        if (typeof from !== 'string' || !from.trim()) {
          replyError('INVALID_PAYLOAD', 'trace.payload.from 必须是非空字符串', requestId, sessionId)
          return
        }
        if (to !== undefined && typeof to !== 'string') {
          replyError('INVALID_PAYLOAD', 'trace.payload.to 必须是字符串', requestId, sessionId)
          return
        }
        setTraceFrom(from)
        setTraceTo(to ?? '')
        const tr = to
          ? tracePath(docRef.current, from, to)
          : traceConnectedComponent(docRef.current, from)
        setTraceResult(tr)
        setActiveTab('trace')
        reply({
          source: 'dsh-elecanvs-editor',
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
        return
      }

      replyError('INVALID_PAYLOAD', `不支持的消息类型: ${String(type)}`, requestId, sessionId)
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [
    baseDocRef,
    bridgeRevisionRef,
    bridgeSessionRef,
    bumpSheetEditingReset,
    commitDoc,
    docRef,
    graphRef,
    pendingFocusIdRef,
    previewDocRef,
    setActiveSheetId,
    onDocumentLoaded,
    setActiveTab,
    setDoc,
    setPatchJson,
    setPatchMsg,
    setPreviewDiff,
    setPreviewDoc,
    setStatusMsg,
    setTraceFrom,
    setTraceResult,
    setTraceTo,
  ])
}
