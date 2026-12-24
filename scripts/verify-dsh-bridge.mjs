import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { SAMPLE_10KV_SECONDARY } from '../packages/ir/dist/index.js'

const PREVIEW_PORT = 4196
const EDITOR_ORIGIN = `http://127.0.0.1:${PREVIEW_PORT}`
const CDP_PORT = 9340
const OUT_DIR = '/Users/han24-m5air/gitw/elecanvs/docs/screenshots'
const SCREENSHOT_PATH = join(OUT_DIR, 'elecanvs-dsh-bridge.png')
const USER_DATA_DIR = '/tmp/elecanvs-dsh-bridge-profile'

mkdirSync(OUT_DIR, { recursive: true })
mkdirSync(USER_DATA_DIR, { recursive: true })

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function killProcessGroup(proc) {
  if (!proc?.pid) return
  try {
    process.kill(-proc.pid, 'SIGKILL')
  } catch {
    try {
      proc.kill('SIGKILL')
    } catch {}
  }
}

const CT_S2_GROUNDING_OPS = [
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

async function waitForHttp(url, retries = 40, intervalMs = 250) {
  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetch(url)
      if (res.ok) return true
    } catch {}
    await sleep(intervalMs)
  }
  throw new Error(`Timed out waiting for ${url}`)
}

async function main() {
  const server = spawn(
    'pnpm',
    ['--filter', '@elecanvs/editor', 'preview', '--host', '127.0.0.1', '--port', String(PREVIEW_PORT), '--strictPort'],
    {
      cwd: '/Users/han24-m5air/gitw/elecanvs',
      stdio: 'pipe',
      detached: true,
    },
  )

  const chrome = spawn(
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      `--user-data-dir=${USER_DATA_DIR}`,
      `--remote-debugging-port=${CDP_PORT}`,
      '--window-size=1440,900',
      'about:blank',
    ],
    {
      stdio: 'pipe',
      detached: true,
    },
  )

  let ws
  try {
    await waitForHttp(`${EDITOR_ORIGIN}/`)
    await waitForHttp(`http://127.0.0.1:${CDP_PORT}/json/list`)

    const tabsRes = await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)
    const tabs = await tabsRes.json()
    const target = tabs.find((t) => t.type === 'page') ?? tabs[0]
    if (!target?.webSocketDebuggerUrl) throw new Error('No Chrome debug target found')

    ws = new WebSocket(target.webSocketDebuggerUrl)
    await new Promise((res, rej) => {
      ws.addEventListener('open', res, { once: true })
      ws.addEventListener('error', rej, { once: true })
    })

    let id = 1
    const pending = new Map()
    const consoleErrors = []
    const pageErrors = []

    ws.addEventListener('message', (evt) => {
      const msg = JSON.parse(evt.data)
      if (msg.id && pending.has(msg.id)) {
        const { res, rej } = pending.get(msg.id)
        pending.delete(msg.id)
        if (msg.error) rej(new Error(msg.error.message))
        else res(msg.result)
      } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
        consoleErrors.push(msg.params.args.map((a) => a.value ?? a.description ?? '').join(' '))
      } else if (msg.method === 'Runtime.exceptionThrown') {
        pageErrors.push(
          msg.params.exceptionDetails.text + ' ' + (msg.params.exceptionDetails.exception?.description ?? ''),
        )
      }
    })

    const send = (method, params = {}) =>
      new Promise((res, rej) => {
        const mid = id++
        pending.set(mid, { res, rej })
        ws.send(JSON.stringify({ id: mid, method, params }))
      })

    const evalJs = async (expression) => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
      if (r.exceptionDetails) {
        throw new Error(r.exceptionDetails.text + ' ' + (r.exceptionDetails.exception?.description ?? ''))
      }
      return r.result?.value
    }

    const installReplyRecorder = async () => {
      await evalJs(`(() => {
        window.__bridgeReplies = [];
        window.addEventListener('message', (evt) => {
          if (evt.data && evt.data.source === 'dsh-elecanvs-editor') {
            window.__bridgeReplies.push(evt.data);
          }
        });
      })()`)
    }

    const postBridgeMessage = async (msg) => {
      const prevLen = await evalJs('window.__bridgeReplies.length')
      await evalJs(`window.postMessage(${JSON.stringify(msg)}, ${JSON.stringify(EDITOR_ORIGIN)})`)
      await sleep(500)
      return await evalJs(`window.__bridgeReplies.slice(${prevLen})`)
    }

    await send('Page.enable')
    await send('Runtime.enable')
    await send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    })
    await send('Page.navigate', { url: `${EDITOR_ORIGIN}/` })
    await sleep(1800)
    await installReplyRecorder()

    const sessionId = 'sess-verify-001'

    // 1. Unhandshaked load_document -> INVALID_SESSION
    const unauthReplies = await postBridgeMessage({
      source: 'dsh-elecanvs-host',
      type: 'load_document',
      requestId: 'req-unauth',
      sessionId,
      payload: SAMPLE_10KV_SECONDARY,
    })
    console.log('Step 1 unhandshaked load_document:', JSON.stringify(unauthReplies))
    assert.equal(unauthReplies.length, 1, 'Expected 1 error reply for unhandshaked load_document')
    assert.equal(unauthReplies[0].type, 'error')
    assert.equal(unauthReplies[0].ok, false)
    assert.equal(unauthReplies[0].code, 'INVALID_SESSION')
    assert.equal(unauthReplies[0].requestId, 'req-unauth')

    // 2. hello with wrong allowedOrigin -> ORIGIN_MISMATCH
    const badHelloReplies = await postBridgeMessage({
      source: 'dsh-elecanvs-host',
      type: 'hello',
      sessionId,
      allowedOrigin: 'https://evil.example',
    })
    console.log('Step 2 bad hello allowedOrigin:', JSON.stringify(badHelloReplies))
    assert.equal(badHelloReplies.length, 1)
    assert.equal(badHelloReplies[0].type, 'error')
    assert.equal(badHelloReplies[0].code, 'ORIGIN_MISMATCH')

    // 3. Valid hello handshake -> ready
    const helloReplies = await postBridgeMessage({
      source: 'dsh-elecanvs-host',
      type: 'hello',
      sessionId,
      allowedOrigin: EDITOR_ORIGIN,
    })
    console.log('Step 3 valid hello:', JSON.stringify(helloReplies))
    assert.equal(helloReplies.length, 1)
    assert.equal(helloReplies[0].type, 'ready')
    assert.equal(helloReplies[0].sessionId, sessionId)
    assert.equal(typeof helloReplies[0].documentId, 'string')
    assert.equal(typeof helloReplies[0].revision, 'number')

    // 4. load_document -> result & loads 10kV
    const loadReplies = await postBridgeMessage({
      source: 'dsh-elecanvs-host',
      type: 'load_document',
      requestId: 'req-load-1',
      sessionId,
      payload: SAMPLE_10KV_SECONDARY,
    })
    const afterLoad = await evalJs(`({
      status: document.querySelector('.statusbar')?.textContent?.trim() ?? '',
      activeTab: document.querySelector('.tab-btn.active')?.textContent?.trim() ?? '',
      nodeCount: document.querySelectorAll('.x6-node').length,
    })`)
    console.log('Step 4 load_document:', JSON.stringify({ reply: loadReplies[0], ...afterLoad }))
    assert.equal(loadReplies.length, 1)
    assert.equal(loadReplies[0].type, 'result')
    assert.equal(loadReplies[0].ok, true)
    assert.equal(loadReplies[0].requestId, 'req-load-1')
    assert.ok(
      afterLoad.status.includes('已从 dsh 加载图纸'),
      `Expected status bar to include "已从 dsh 加载图纸", got "${afterLoad.status}"`,
    )
    assert.ok(afterLoad.nodeCount >= SAMPLE_10KV_SECONDARY.devices.length, 'Expected loaded 10kV nodes on canvas')
    const currentRevision = loadReplies[0].data.revision
    assert.equal(typeof currentRevision, 'number')

    // 5. preview_patch with wrong baseRevision -> REVISION_CONFLICT & no canvas change
    const conflictReplies = await postBridgeMessage({
      source: 'dsh-elecanvs-host',
      type: 'preview_patch',
      requestId: 'req-patch-conflict',
      sessionId,
      baseRevision: 999,
      payload: CT_S2_GROUNDING_OPS,
    })
    const afterConflict = await evalJs(`({
      diffPill: document.querySelector('.pill.diff')?.textContent?.trim() ?? null,
    })`)
    console.log('Step 5 stale baseRevision:', JSON.stringify({ reply: conflictReplies[0], ...afterConflict }))
    assert.equal(conflictReplies.length, 1)
    assert.equal(conflictReplies[0].type, 'error')
    assert.equal(conflictReplies[0].code, 'REVISION_CONFLICT')
    assert.equal(afterConflict.diffPill, null, 'Expected no .pill.diff after REVISION_CONFLICT')

    // 6. preview_patch with wrong sessionId -> INVALID_SESSION & no canvas change
    const wrongSessReplies = await postBridgeMessage({
      source: 'dsh-elecanvs-host',
      type: 'preview_patch',
      requestId: 'req-patch-wrong-sess',
      sessionId: 'sess-intruder',
      baseRevision: currentRevision,
      payload: CT_S2_GROUNDING_OPS,
    })
    const afterWrongSess = await evalJs(`({
      diffPill: document.querySelector('.pill.diff')?.textContent?.trim() ?? null,
    })`)
    console.log('Step 6 wrong sessionId:', JSON.stringify({ reply: wrongSessReplies[0], ...afterWrongSess }))
    assert.equal(wrongSessReplies.length, 1)
    assert.equal(wrongSessReplies[0].type, 'error')
    assert.equal(wrongSessReplies[0].code, 'INVALID_SESSION')
    assert.equal(afterWrongSess.diffPill, null, 'Expected no .pill.diff after wrong sessionId')

    // 7. preview_patch with correct baseRevision -> result & .pill.diff
    const patchReplies = await postBridgeMessage({
      source: 'dsh-elecanvs-host',
      type: 'preview_patch',
      requestId: 'req-patch-ok',
      sessionId,
      baseRevision: currentRevision,
      payload: CT_S2_GROUNDING_OPS,
    })
    const afterPatch = await evalJs(`({
      activeTab: document.querySelector('.tab-btn.active')?.textContent?.trim() ?? '',
      diffPill: document.querySelector('.pill.diff')?.textContent?.trim() ?? null,
      status: document.querySelector('.statusbar')?.textContent?.trim() ?? '',
    })`)
    console.log('Step 7 preview_patch:', JSON.stringify({ reply: patchReplies[0], ...afterPatch }))
    assert.equal(patchReplies.length, 1)
    assert.equal(patchReplies[0].type, 'result')
    assert.equal(patchReplies[0].ok, true)
    assert.ok(
      afterPatch.activeTab.includes('AI 补丁'),
      `Expected active tab to be "AI 补丁", got "${afterPatch.activeTab}"`,
    )
    assert.ok(afterPatch.diffPill !== null, 'Expected .pill.diff to be rendered on canvas')

    // 8. trace -> result & .pill.info
    const traceReplies = await postBridgeMessage({
      source: 'dsh-elecanvs-host',
      type: 'trace',
      requestId: 'req-trace-1',
      sessionId,
      payload: { from: 'dev_pkm', to: 'dev_yt' },
    })
    const afterTrace = await evalJs(`({
      activeTab: document.querySelector('.tab-btn.active')?.textContent?.trim() ?? '',
      infoPill: document.querySelector('.pill.info')?.textContent?.trim() ?? null,
      diffPill: document.querySelector('.pill.diff')?.textContent?.trim() ?? null,
      status: document.querySelector('.statusbar')?.textContent?.trim() ?? '',
    })`)
    console.log('Step 8 trace:', JSON.stringify({ reply: traceReplies[0], ...afterTrace }))
    assert.equal(traceReplies.length, 1)
    assert.equal(traceReplies[0].type, 'result')
    assert.equal(traceReplies[0].ok, true)
    assert.equal(traceReplies[0].data.found, true)
    assert.ok(
      afterTrace.activeTab.includes('追踪'),
      `Expected active tab to be "追踪", got "${afterTrace.activeTab}"`,
    )
    assert.ok(afterTrace.infoPill !== null, 'Expected .pill.info to be rendered on canvas')

    const shot = await send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(SCREENSHOT_PATH, Buffer.from(shot.data, 'base64'))
    console.log('Saved screenshot:', SCREENSHOT_PATH)

    // 9. Mismatched hostOrigin query param -> silently ignored
    await send('Page.navigate', { url: `${EDITOR_ORIGIN}/?hostOrigin=https://other-host.example` })
    await sleep(1200)
    await installReplyRecorder()
    const ignoredReplies = await postBridgeMessage({
      source: 'dsh-elecanvs-host',
      type: 'hello',
      sessionId: 'sess-ignored',
      allowedOrigin: EDITOR_ORIGIN,
    })
    console.log('Step 9 mismatched hostOrigin silently ignored:', JSON.stringify(ignoredReplies))
    assert.equal(ignoredReplies.length, 0, 'Expected messages from unauthorized origin to be silently ignored')

    console.log('Console errors:', consoleErrors.length, consoleErrors)
    console.log('Page errors:', pageErrors.length, pageErrors)
    assert.equal(consoleErrors.length, 0, `Expected 0 console errors, got: ${JSON.stringify(consoleErrors)}`)
    assert.equal(pageErrors.length, 0, `Expected 0 page errors, got: ${JSON.stringify(pageErrors)}`)

    console.log('dsh postMessage bridge E2E verification: ALL PASS')
  } finally {
    try { ws?.close() } catch {}
    killProcessGroup(chrome)
    killProcessGroup(server)
    try { rmSync(USER_DATA_DIR, { recursive: true, force: true }) } catch {}
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
