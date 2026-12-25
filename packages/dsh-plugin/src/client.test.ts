import { describe, expect, it, vi } from 'vitest'
import { BRIDGE_EDITOR_SOURCE, validateBridgeEditorMessage } from './bridge.js'
import {
  apply,
  ELECANVS_PACKAGE_ID,
  ELECANVS_TAB_ID,
  ELECANVS_TAB_KIND,
  type ElecanvsReactRuntime,
} from './client.js'

describe('elecanvs client registration', () => {
  it('validates editor-to-host ready/result/error messages strictly', () => {
    expect(
      validateBridgeEditorMessage({
        source: BRIDGE_EDITOR_SOURCE,
        type: 'ready',
        sessionId: 's1',
        documentId: 'doc-1',
        revision: 0,
      }),
    ).toMatchObject({ ok: true, message: { type: 'ready', sessionId: 's1' } })

    expect(
      validateBridgeEditorMessage({
        source: BRIDGE_EDITOR_SOURCE,
        type: 'ready',
        sessionId: 's1',
        documentId: '',
        revision: 0,
      }),
    ).toMatchObject({ ok: false, code: 'INVALID_PAYLOAD' })
    expect(
      validateBridgeEditorMessage({
        source: BRIDGE_EDITOR_SOURCE,
        type: 'result',
        requestId: 'r1',
        sessionId: 's1',
        ok: true,
        data: { revision: 1 },
      }),
    ).toMatchObject({ ok: true, message: { type: 'result', requestId: 'r1' } })
    expect(
      validateBridgeEditorMessage({
        source: BRIDGE_EDITOR_SOURCE,
        type: 'error',
        ok: false,
        code: 'ORIGIN_MISMATCH',
        message: 'no',
        sessionId: 's1',
      }),
    ).toMatchObject({ ok: true, message: { type: 'error', code: 'ORIGIN_MISMATCH' } })
    expect(validateBridgeEditorMessage({ source: 'other', type: 'ready' })).toMatchObject({
      ok: false,
      code: 'INVALID_SOURCE',
    })
    expect(
      validateBridgeEditorMessage({
        source: BRIDGE_EDITOR_SOURCE,
        type: 'result',
        requestId: 'r1',
        sessionId: 's1',
        ok: false,
      }),
    ).toMatchObject({ ok: false, code: 'INVALID_PAYLOAD' })
  })

  it('registers the real SidebarRight id/kind/title contract and slot keys', () => {
    const definitions: Record<string, unknown>[] = []
    const slotRegistrations: Array<{ meta: Record<string, unknown>; component: unknown }> = []
    const ctx = {
      effect(fn: () => unknown) {
        fn()
      },
      locale: {
        bind: () => (key: string) => `[${key}]`,
        register: vi.fn(() => () => {}),
      },
      sidebarRightTabs: {
        register(definition: Record<string, unknown>) {
          definitions.push(definition)
          return () => {}
        },
      },
      slots: {
        inject(_seat: string, register: () => () => void) {
          return register()
        },
        register(meta: Record<string, unknown>, component: unknown) {
          slotRegistrations.push({ meta, component })
          return () => {}
        },
      },
    }
    const react: ElecanvsReactRuntime = {
      createElement: (type, props, ...children) => ({ type, props, children }),
      useState: (initial) => [
        typeof initial === 'function' ? (initial as () => unknown)() : initial,
        () => {},
      ],
      useEffect: () => {},
      useRef: (initial) => ({ current: initial }),
    }
    apply(ctx, { editorUrl: 'http://127.0.0.1:5178' }, react)

    expect(ELECANVS_TAB_ID).toBe(ELECANVS_PACKAGE_ID)
    expect(ELECANVS_TAB_KIND).toBe('elecanvs')
    expect(definitions).toHaveLength(1)
    expect(definitions[0]).toMatchObject({
      id: ELECANVS_PACKAGE_ID,
      kind: 'elecanvs',
      keepMounted: true,
      priority: 'extension',
    })
    expect(definitions[0]).not.toHaveProperty('label')
    expect(definitions[0]).not.toHaveProperty('tooltip')
    expect(definitions[0]).not.toHaveProperty('singleton')
    expect(definitions[0]).not.toHaveProperty('editorUrl')
    expect((definitions[0].title as () => string)()).toBe('[title]')
    const guide = definitions[0].guide as Array<{
      id: string
      order: number
      title: () => string
      description: () => string
    }>
    expect(guide).toHaveLength(1)
    expect(guide[0].id).toBe('open-elecanvs')
    expect(guide[0].title()).toBe('[title]')
    expect(guide[0].description()).toBe('[tooltip]')

    const body = slotRegistrations.find((item) => item.meta.name === 'sidebar.right.pane.tab')
    const title = slotRegistrations.find(
      (item) => item.meta.name === 'sidebar.right.pane.tab.title',
    )
    expect(body?.meta).toMatchObject({ key: ELECANVS_PACKAGE_ID, locale: 'elecanvs' })
    expect(typeof body?.component).toBe('function')
    expect(title?.meta).toMatchObject({ key: ELECANVS_PACKAGE_ID })
    expect(title?.component).toBeTypeOf('function')
    expect((title?.component as () => unknown)()).toMatchObject({
      type: 'span',
      children: ['[title]'],
    })
  })
})
