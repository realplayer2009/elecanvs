/**
 * Browser-side DeepSeek Harness (dsh) plugin descriptor for elecanvs.
 *
 * Mirrors the real `dsh` right-Sidebar tab contract observed in
 * `@deepseek-ai/dsh-client-ui-sidebar-files`:
 *   - `ctx.sidebarRightTabs.register(definition)`
 *   - `ctx.locale.register(NS, { zh, en })`
 *   - `ctx.slots.inject('sidebar.right.pane.tab', ...)`
 *   - `ctx.slots.inject('sidebar.right.pane.tab.title', ...)`
 *
 * The panel embeds the live `@elecanvs/editor` URL (or local Vite/static host)
 * via a structured `postMessage` bridge so AI tool calls on the host can push
 * live IR updates and Patch/Diff previews straight into the visible canvas.
 */

export const ELECANVS_TAB_ID = 'elecanvs'
const NS = 'elecanvs'

export const inject = ['slots', 'locale', 'sidebarRightTabs']

export interface ElecanvsClientOptions {
  /** URL serving `@elecanvs/editor` (e.g. "http://127.0.0.1:5178" during dev). */
  editorUrl?: string
}

export interface DshClientContextLike {
  effect(fn: () => unknown, label?: string): void
  locale: {
    bind(ns: string): (key: string) => string
    register(ns: string, dicts: Record<string, Record<string, string>>): () => void
  }
  sidebarRightTabs: {
    register(definition: Record<string, unknown>): () => void
  }
  slots: {
    inject(seat: string, register: () => () => void): () => void
    register(meta: Record<string, unknown>, component: unknown): () => void
  }
}

export const zh = {
  title: '电气接线图',
  tooltip: 'elecanvs — AI 电气接线图编辑器（10kV 二次图 & 机器人线束）',
}

export const en = {
  title: 'Elecanvs',
  tooltip: 'elecanvs — AI Electrical Wiring Editor (10kV Secondary & Robotics Harness)',
}

import { BRIDGE_HOST_SOURCE, createBridgeRequestId, resolveHostTargetOrigin } from './bridge.js'
import type {
  BridgeApplyPatchMessage,
  BridgeHelloMessage,
  BridgeLoadDocumentMessage,
  BridgePreviewPatchMessage,
  BridgeTraceMessage,
} from './bridge.js'

export interface ElecanvsBridgeOptions {
  /** Explicit editor origin (e.g. "http://127.0.0.1:5178"). Never accepts "*". */
  targetOrigin?: string
  /** Optional stable session identifier; generated automatically when omitted. */
  sessionId?: string
}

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

export function apply(ctx: DshClientContextLike, options: ElecanvsClientOptions = {}): void {
  const t = ctx.locale.bind(NS)
  const editorUrl = options.editorUrl ?? 'http://127.0.0.1:5178'

  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'dsh-elecanvs: dictionaries')
  ctx.effect(
    () =>
      ctx.sidebarRightTabs.register({
        id: ELECANVS_TAB_ID,
        label: () => t('title'),
        tooltip: () => t('tooltip'),
        singleton: true,
        editorUrl,
      }),
    'dsh-elecanvs: sidebar tab type',
  )
  ctx.effect(
    () =>
      ctx.slots.inject('sidebar.right.pane.tab', () =>
        ctx.slots.register(
          { name: 'sidebar.right.pane.tab', key: ELECANVS_TAB_ID, locale: NS, editorUrl },
          () => ({
            tag: 'iframe',
            props: { src: editorUrl, title: t('title'), style: 'width:100%;height:100%;border:0;' },
          }),
        ),
      ),
    'dsh-elecanvs: tab body',
  )
  ctx.effect(
    () =>
      ctx.slots.inject('sidebar.right.pane.tab.title', () =>
        ctx.slots.register({ name: 'sidebar.right.pane.tab.title', key: ELECANVS_TAB_ID }, () =>
          t('title'),
        ),
      ),
    'dsh-elecanvs: tab title',
  )
}
