import { expect, test, type Page } from '@playwright/test'
import { SAMPLE_10KV_SECONDARY, type PatchOperation } from '@elecanvs/ir'

const CT_S2_GROUNDING_OPS: PatchOperation[] = [
  {
    op: 'add_device',
    device: {
      id: 'dev_pe_ct',
      tag: 'PE1',
      symbolId: 'ground_symbol',
      name: 'CT 二次保护接地',
      category: '端子与接地',
      width: 64,
      height: 54,
      x: 1050,
      y: 250,
      spec: 'PE',
      ports: [{ id: 'G', label: 'PE', side: 'top', offset: 0.5, electricalType: 'ground' }],
    },
  },
  {
    op: 'add_wire',
    wire: {
      id: 'w_ct_pe',
      label: 'N411-PE',
      netId: 'net_n411',
      source: { deviceId: 'dev_x1', portId: '2R' },
      target: { deviceId: 'dev_pe_ct', portId: 'G' },
      signalType: 'ground',
      gauge: '2.5mm²',
      color: 'GNYE',
      notes: 'AI 建议补齐 CT 二次一点接地',
    },
  },
]

type BridgeReply = Record<string, unknown> & {
  type?: string
  requestId?: string
  sessionId?: string
  documentId?: string
  revision?: number
  ok?: boolean
  code?: string
  message?: string
  data?: unknown
}

declare global {
  interface Window {
    __elecanvsBridgeReplies?: BridgeReply[]
  }
}

async function installReplyRecorder(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.__elecanvsBridgeReplies = []
    window.addEventListener('message', (event) => {
      const data = event.data
      if (!data || typeof data !== 'object') return
      if (data.source !== 'dsh-elecanvs-editor') return
      if (data.type === 'ready' || data.type === 'result' || data.type === 'error') {
        window.__elecanvsBridgeReplies?.push(data)
      }
    })
  })
}

async function postFromHost(page: Page, message: Record<string, unknown>): Promise<void> {
  await page.evaluate((msg) => {
    window.postMessage({ source: 'dsh-elecanvs-host', ...msg }, window.location.origin)
  }, message)
}

async function waitForReply(page: Page, predicateSrc: string, arg: unknown): Promise<BridgeReply> {
  await page.waitForFunction(
    ({ src, value }) => {
      const fn = new Function('reply', 'value', `return (${src})(reply, value)`) as (
        r: BridgeReply,
        v: unknown,
      ) => boolean
      return (window.__elecanvsBridgeReplies ?? []).some((reply) => fn(reply, value))
    },
    { src: predicateSrc, value: arg },
    { timeout: 5_000 },
  )
  return page.evaluate(
    ({ src, value }) => {
      const fn = new Function('reply', 'value', `return (${src})(reply, value)`) as (
        r: BridgeReply,
        v: unknown,
      ) => boolean
      const replies = window.__elecanvsBridgeReplies ?? []
      return replies.find((reply) => fn(reply, value)) as BridgeReply
    },
    { src: predicateSrc, value: arg },
  )
}

test.describe('dsh postMessage bridge handshake & security contract', () => {
  test('enforces handshake, revision conflict check, patch preview, and trace receipts', async ({
    page,
  }) => {
    const consoleErrors: string[] = []
    const pageErrors: string[] = []
    page.on('console', (msg) => {
      const locUrl = msg.location()?.url ?? ''
      if (msg.type() === 'error') {
        if (locUrl.endsWith('/favicon.ico') && msg.text().includes('404')) return
        consoleErrors.push(locUrl ? `${msg.text()} (${locUrl})` : msg.text())
      }
    })
    page.on('pageerror', (err) => {
      pageErrors.push(err.message || String(err))
    })

    await page.goto('/')
    await expect(page.locator('.canvas-host .x6-node').first()).toBeVisible()
    await installReplyRecorder(page)

    const origin = await page.evaluate(() => window.location.origin)
    const sessionId = 'sess-e2e-1'

    // 1. Unauthenticated load_document -> error (INVALID_SESSION)
    await postFromHost(page, {
      type: 'load_document',
      requestId: 'req-unauth-1',
      sessionId: 'sess-invalid',
      payload: SAMPLE_10KV_SECONDARY,
    })
    const unauthReply = await waitForReply(
      page,
      '(reply, id) => reply.requestId === id',
      'req-unauth-1',
    )
    expect(unauthReply.type).toBe('error')
    expect(unauthReply.ok).toBe(false)
    expect(unauthReply.code).toBe('INVALID_SESSION')

    // 2. hello -> ready
    await postFromHost(page, {
      type: 'hello',
      sessionId,
      documentId: SAMPLE_10KV_SECONDARY.id,
      revision: 0,
      allowedOrigin: origin,
    })
    const readyReply = await waitForReply(
      page,
      '(reply, sid) => reply.type === "ready" && reply.sessionId === sid',
      sessionId,
    )
    expect(readyReply.type).toBe('ready')
    expect(readyReply.sessionId).toBe(sessionId)
    expect(typeof readyReply.revision).toBe('number')

    // 3. load_document -> result & status bar update
    await postFromHost(page, {
      type: 'load_document',
      requestId: 'req-load-1',
      sessionId,
      payload: SAMPLE_10KV_SECONDARY,
    })
    const loadReply = await waitForReply(
      page,
      '(reply, id) => reply.requestId === id',
      'req-load-1',
    )
    expect(loadReply.type).toBe('result')
    expect(loadReply.ok).toBe(true)
    await expect(page.locator('.statusbar')).toContainText('已从 dsh 加载图纸')
    await expect
      .poll(async () => page.locator('.canvas-host .x6-node').count())
      .toBeGreaterThanOrEqual(SAMPLE_10KV_SECONDARY.devices.length)

    const loadData = loadReply.data as { revision?: number } | undefined
    const currentRevision =
      typeof loadData?.revision === 'number' ? loadData.revision : (readyReply.revision as number)

    // 4. preview_patch with stale baseRevision -> error (REVISION_CONFLICT)
    await postFromHost(page, {
      type: 'preview_patch',
      requestId: 'req-patch-conflict',
      sessionId,
      baseRevision: 999,
      payload: CT_S2_GROUNDING_OPS,
    })
    const conflictReply = await waitForReply(
      page,
      '(reply, id) => reply.requestId === id',
      'req-patch-conflict',
    )
    expect(conflictReply.type).toBe('error')
    expect(conflictReply.ok).toBe(false)
    expect(conflictReply.code).toBe('REVISION_CONFLICT')

    // 5. preview_patch with current baseRevision -> result & .pill.diff visible
    await postFromHost(page, {
      type: 'preview_patch',
      requestId: 'req-patch-ok',
      sessionId,
      baseRevision: currentRevision,
      payload: CT_S2_GROUNDING_OPS,
    })
    const patchReply = await waitForReply(
      page,
      '(reply, id) => reply.requestId === id',
      'req-patch-ok',
    )
    expect(patchReply.type).toBe('result')
    expect(patchReply.ok).toBe(true)
    await expect(page.locator('.tab-btn.active')).toContainText('AI 补丁')
    await expect(page.locator('.pill.diff')).toBeVisible()

    // 6. trace -> result & .pill.info visible
    await postFromHost(page, {
      type: 'trace',
      requestId: 'req-trace-1',
      sessionId,
      payload: { from: 'dev_pkm', to: 'dev_yt' },
    })
    const traceReply = await waitForReply(
      page,
      '(reply, id) => reply.requestId === id',
      'req-trace-1',
    )
    expect(traceReply.type).toBe('result')
    expect(traceReply.ok).toBe(true)
    await expect(page.locator('.tab-btn.active')).toContainText('追踪')
    await expect(page.locator('.pill.info')).toBeVisible()

    expect(consoleErrors, `console errors: ${consoleErrors.join('\n')}`).toEqual([])
    expect(pageErrors, `page errors: ${pageErrors.join('\n')}`).toEqual([])
  })

  test('rejects bridge mutations during a preview and unlocks after an explicit discard', async ({
    page,
  }) => {
    await page.goto('/')
    await expect(page.locator('.canvas-host .x6-node').first()).toBeVisible()
    await installReplyRecorder(page)

    const origin = await page.evaluate(() => window.location.origin)
    const sessionId = 'sess-e2e-preview-lock'

    await postFromHost(page, {
      type: 'hello',
      sessionId,
      documentId: SAMPLE_10KV_SECONDARY.id,
      revision: 0,
      allowedOrigin: origin,
    })
    await waitForReply(
      page,
      '(reply, sid) => reply.type === "ready" && reply.sessionId === sid',
      sessionId,
    )

    await postFromHost(page, {
      type: 'load_document',
      requestId: 'req-preview-lock-load',
      sessionId,
      payload: SAMPLE_10KV_SECONDARY,
    })
    const loadReply = await waitForReply(
      page,
      '(reply, id) => reply.requestId === id',
      'req-preview-lock-load',
    )
    expect(loadReply.type).toBe('result')
    expect(loadReply.ok).toBe(true)

    await postFromHost(page, {
      type: 'preview_patch',
      requestId: 'req-preview-lock-open',
      sessionId,
      payload: CT_S2_GROUNDING_OPS,
    })
    const previewReply = await waitForReply(
      page,
      '(reply, id) => reply.requestId === id',
      'req-preview-lock-open',
    )
    expect(previewReply.type).toBe('result')
    expect(previewReply.ok).toBe(true)
    await expect(page.locator('.pill.diff')).toBeVisible()
    await expect(page.getByTestId('preview-readonly-notice')).toBeVisible()

    await postFromHost(page, {
      type: 'apply_patch',
      requestId: 'req-preview-lock-apply',
      sessionId,
      payload: CT_S2_GROUNDING_OPS,
    })
    const blockedApply = await waitForReply(
      page,
      '(reply, id) => reply.requestId === id',
      'req-preview-lock-apply',
    )
    expect(blockedApply.type).toBe('error')
    expect(blockedApply.ok).toBe(false)
    expect(blockedApply.code).toBe('PREVIEW_ACTIVE')
    await expect(page.locator('.pill.diff')).toBeVisible()

    await postFromHost(page, {
      type: 'preview_patch',
      requestId: 'req-preview-lock-preview-again',
      sessionId,
      payload: CT_S2_GROUNDING_OPS,
    })
    const blockedPreview = await waitForReply(
      page,
      '(reply, id) => reply.requestId === id',
      'req-preview-lock-preview-again',
    )
    expect(blockedPreview.type).toBe('error')
    expect(blockedPreview.code).toBe('PREVIEW_ACTIVE')

    await postFromHost(page, {
      type: 'load_document',
      requestId: 'req-preview-lock-load-blocked',
      sessionId,
      payload: SAMPLE_10KV_SECONDARY,
    })
    const blockedLoad = await waitForReply(
      page,
      '(reply, id) => reply.requestId === id',
      'req-preview-lock-load-blocked',
    )
    expect(blockedLoad.type).toBe('error')
    expect(blockedLoad.code).toBe('PREVIEW_ACTIVE')

    await page.getByRole('button', { name: '放弃' }).click()
    await expect(page.locator('.pill.diff')).toBeHidden()
    await expect(page.getByTestId('preview-readonly-notice')).toBeHidden()
    await expect(page.locator('.x6-node[data-cell-id="dev_pe_ct"]:visible')).toHaveCount(0)

    // Once the preview is explicitly discarded, the bridge can mutate again.
    await postFromHost(page, {
      type: 'apply_patch',
      requestId: 'req-preview-lock-apply-after-discard',
      sessionId,
      payload: CT_S2_GROUNDING_OPS,
    })
    const allowedApply = await waitForReply(
      page,
      '(reply, id) => reply.requestId === id',
      'req-preview-lock-apply-after-discard',
    )
    expect(allowedApply.type).toBe('result')
    expect(allowedApply.ok).toBe(true)
    await expect(page.locator('.x6-node[data-cell-id="dev_pe_ct"]:visible')).toBeVisible()
  })
})
