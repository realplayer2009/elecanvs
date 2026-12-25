/**
 * Browser-side DeepSeek Harness (dsh) plugin descriptor for elecanvs.
 *
 * Uses the real `dsh` right-Sidebar tab contract observed in
 * `@deepseek-ai/dsh-client-ui-sidebar-right`:
 *   - `ctx.sidebarRightTabs.register(definition)`
 *   - `ctx.locale.register(NS, { zh, en })`
 *   - `ctx.slots.inject('sidebar.right.pane.tab', ...)`
 *   - `ctx.slots.inject('sidebar.right.pane.tab.title', ...)`
 *
 * The panel embeds the live `@elecanvs/editor` URL (or local Vite/static host)
 * via a structured `postMessage` bridge so AI tool calls on the host can push
 * live IR updates and Patch/Diff previews straight into the visible canvas.
 */

export { createElecanvsPostMessageBridge } from './bridge.js'
export type { ElecanvsBridgeOptions } from './bridge.js'
import {
  buildElecanvsEditorUrl,
  createElecanvsHostConnection,
  DEFAULT_EDITOR_URL,
} from './hostBridge.js'
import type { ElecanvsHostConnectionStatus } from './hostBridge.js'

export const ELECANVS_PACKAGE_ID = '@elecanvs/dsh-plugin'
export const ELECANVS_TAB_KIND = 'elecanvs'
export const ELECANVS_TAB_ID = ELECANVS_PACKAGE_ID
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
  iframeTitle: 'elecanvs 编辑器',
  loading: '正在加载 elecanvs 编辑器…',
  connectionError: 'elecanvs 编辑器连接异常',
}

export const en = {
  title: 'Elecanvs',
  tooltip: 'elecanvs — AI Electrical Wiring Editor (10kV Secondary & Robotics Harness)',
  iframeTitle: 'elecanvs editor',
  loading: 'Loading the elecanvs editor…',
  connectionError: 'elecanvs editor connection error',
}

/**
 * Minimal React surface used by the sidebar component. The real host supplies
 * React as a baseline module; tests can pass a tiny runtime without React.
 */
export interface ElecanvsReactRuntime {
  createElement(
    type: unknown,
    props?: Record<string, unknown> | null,
    ...children: unknown[]
  ): unknown
  useState<T>(initial: T | (() => T)): [T, (next: T | ((previous: T) => T)) => void]
  useEffect(effect: () => void | (() => void), deps?: readonly unknown[]): void
  useRef<T>(initial: T): { current: T }
}

function defaultReactRuntime(): ElecanvsReactRuntime {
  // The DSH browser module loader injects `require`; React is a baseline module.
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- loader-injected require, not Node
  const react = require('react') as Partial<ElecanvsReactRuntime> | undefined
  if (!react || typeof react.createElement !== 'function') {
    throw new Error('elecanvs: DSH 未提供 React baseline，无法渲染侧栏组件')
  }
  return react as ElecanvsReactRuntime
}

function createElecanvsEditorPane(
  react: ElecanvsReactRuntime,
  editorUrl: string,
  t: (key: string) => string,
) {
  return function ElecanvsEditorPane() {
    const iframeRef = react.useRef<HTMLIFrameElement | null>(null)
    const [status, setStatus] = react.useState<ElecanvsHostConnectionStatus>({
      phase: 'loading',
    })

    const hostOrigin = typeof window !== 'undefined' ? window.location.origin : ''
    let iframeUrl: string | null = null
    let configError: string | null = null
    try {
      iframeUrl = buildElecanvsEditorUrl(editorUrl, hostOrigin)
    } catch (error) {
      configError = error instanceof Error ? error.message : String(error)
    }

    react.useEffect(() => {
      const iframe = iframeRef.current
      if (!iframe) return
      if (configError) {
        setStatus({ phase: 'error', code: 'INVALID_CONFIG', message: configError })
        return
      }
      let connection: ReturnType<typeof createElecanvsHostConnection>
      try {
        connection = createElecanvsHostConnection({
          iframe,
          editorUrl,
          hostOrigin,
          onStatus: setStatus,
        })
      } catch (error) {
        setStatus({
          phase: 'error',
          code: 'INVALID_CONFIG',
          message: error instanceof Error ? error.message : String(error),
        })
        return
      }
      // Covers cached/already-loaded iframes where the load event may have
      // fired before the effect attached; the load listener calls hello again.
      connection.hello()
      return () => connection.dispose()
    }, [editorUrl, hostOrigin, configError])

    const statusText =
      status.phase === 'ready'
        ? null
        : status.phase === 'error'
          ? `${t('connectionError')}${status.code ? ` [${status.code}]` : ''}${status.message ? `: ${status.message}` : ''}`
          : t('loading')

    return react.createElement(
      'div',
      {
        'data-elecanvs-pane': 'true',
        style: {
          position: 'relative',
          display: 'flex',
          flexDirection: 'column',
          width: '100%',
          height: '100%',
          minHeight: 0,
        },
      },
      react.createElement('iframe', {
        ref: iframeRef,
        src: iframeUrl ?? undefined,
        title: t('iframeTitle'),
        style: { flex: 1, width: '100%', minHeight: 0, border: 0, display: 'block' },
        sandbox: 'allow-scripts allow-same-origin allow-forms allow-downloads allow-modals',
      }),
      statusText
        ? react.createElement(
            'div',
            {
              role: status.phase === 'error' ? 'alert' : 'status',
              'data-elecanvs-status': status.phase,
              style: {
                padding: '4px 8px',
                fontSize: 12,
                color: status.phase === 'error' ? '#b42318' : '#475467',
                background: status.phase === 'error' ? '#fef3f2' : '#f8fafc',
                borderTop: '1px solid rgba(16, 24, 40, 0.1)',
              },
            },
            statusText,
          )
        : null,
    )
  }
}

export function apply(
  ctx: DshClientContextLike,
  options: ElecanvsClientOptions = {},
  runtime?: ElecanvsReactRuntime,
): void {
  const t = ctx.locale.bind(NS)
  const editorUrl = options.editorUrl ?? DEFAULT_EDITOR_URL
  const react = runtime ?? defaultReactRuntime()
  const EditorPane = createElecanvsEditorPane(react, editorUrl, t)

  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'dsh-elecanvs: dictionaries')
  ctx.effect(
    () =>
      ctx.sidebarRightTabs.register({
        id: ELECANVS_TAB_ID,
        kind: ELECANVS_TAB_KIND,
        keepMounted: true,
        priority: 'extension',
        title: () => t('title'),
        // Without a guide entry the tab type is registered but has no visible
        // entry on the right-sidebar start page; users could not discover it.
        guide: [
          {
            id: 'open-elecanvs',
            order: 20,
            title: () => t('title'),
            description: () => t('tooltip'),
          },
        ],
      }),
    'dsh-elecanvs: sidebar tab type',
  )
  ctx.effect(
    () =>
      ctx.slots.inject('sidebar.right.pane.tab', () =>
        ctx.slots.register(
          { name: 'sidebar.right.pane.tab', key: ELECANVS_TAB_ID, locale: NS },
          EditorPane,
        ),
      ),
    'dsh-elecanvs: tab body',
  )
  ctx.effect(
    () =>
      ctx.slots.inject('sidebar.right.pane.tab.title', () =>
        ctx.slots.register({ name: 'sidebar.right.pane.tab.title', key: ELECANVS_TAB_ID }, () =>
          react.createElement('span', null, t('title')),
        ),
      ),
    'dsh-elecanvs: tab title',
  )
}
