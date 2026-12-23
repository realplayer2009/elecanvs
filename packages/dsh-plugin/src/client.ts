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

export function createElecanvsPostMessageBridge(iframe: HTMLIFrameElement | null, targetOrigin = '*') {
  return {
    loadDocument(document: unknown) {
      iframe?.contentWindow?.postMessage({ source: 'dsh-elecanvs-host', type: 'load_document', payload: document }, targetOrigin)
    },
    previewPatch(ops: unknown[]) {
      iframe?.contentWindow?.postMessage({ source: 'dsh-elecanvs-host', type: 'preview_patch', payload: ops }, targetOrigin)
    },
    highlightTrace(from: string, to?: string) {
      iframe?.contentWindow?.postMessage({ source: 'dsh-elecanvs-host', type: 'trace', payload: { from, to } }, targetOrigin)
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
          () => ({ tag: 'iframe', props: { src: editorUrl, title: t('title'), style: 'width:100%;height:100%;border:0;' } }),
        ),
      ),
    'dsh-elecanvs: tab body',
  )
  ctx.effect(
    () =>
      ctx.slots.inject('sidebar.right.pane.tab.title', () =>
        ctx.slots.register({ name: 'sidebar.right.pane.tab.title', key: ELECANVS_TAB_ID }, () => t('title')),
      ),
    'dsh-elecanvs: tab title',
  )
}
