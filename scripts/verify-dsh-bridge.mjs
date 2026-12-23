import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { SAMPLE_10KV_SECONDARY } from '../packages/ir/dist/index.js'

const PREVIEW_PORT = 4196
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
    await waitForHttp(`http://127.0.0.1:${PREVIEW_PORT}/`)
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

    const postBridgeMessage = async (msg) => {
      await evalJs(`window.postMessage(${JSON.stringify(msg)}, '*')`)
      await sleep(500)
    }

    await send('Page.enable')
    await send('Runtime.enable')
    await send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    })
    await send('Page.navigate', { url: `http://127.0.0.1:${PREVIEW_PORT}/` })
    await sleep(1800)

    // 1. load_document
    await postBridgeMessage({
      source: 'dsh-elecanvs-host',
      type: 'load_document',
      payload: SAMPLE_10KV_SECONDARY,
    })
    const afterLoad = await evalJs(`({
      status: document.querySelector('.statusbar')?.textContent?.trim() ?? '',
      activeTab: document.querySelector('.tab-btn.active')?.textContent?.trim() ?? '',
      nodeCount: document.querySelectorAll('.x6-node').length,
    })`)
    console.log('Step 1 load_document:', JSON.stringify(afterLoad))
    assert.ok(
      afterLoad.status.includes('已从 dsh 加载图纸'),
      `Expected status bar to include "已从 dsh 加载图纸", got "${afterLoad.status}"`,
    )
    assert.ok(afterLoad.nodeCount >= SAMPLE_10KV_SECONDARY.devices.length, 'Expected loaded 10kV nodes on canvas')

    // 2. preview_patch
    await postBridgeMessage({
      source: 'dsh-elecanvs-host',
      type: 'preview_patch',
      payload: CT_S2_GROUNDING_OPS,
    })
    const afterPatch = await evalJs(`({
      activeTab: document.querySelector('.tab-btn.active')?.textContent?.trim() ?? '',
      diffPill: document.querySelector('.pill.diff')?.textContent?.trim() ?? null,
      status: document.querySelector('.statusbar')?.textContent?.trim() ?? '',
    })`)
    console.log('Step 2 preview_patch:', JSON.stringify(afterPatch))
    assert.ok(
      afterPatch.activeTab.includes('AI 补丁'),
      `Expected active tab to be "AI 补丁", got "${afterPatch.activeTab}"`,
    )
    assert.ok(afterPatch.diffPill !== null, 'Expected .pill.diff to be rendered on canvas')

    // 3. trace
    await postBridgeMessage({
      source: 'dsh-elecanvs-host',
      type: 'trace',
      payload: { from: 'dev_pkm', to: 'dev_yt' },
    })
    const afterTrace = await evalJs(`({
      activeTab: document.querySelector('.tab-btn.active')?.textContent?.trim() ?? '',
      infoPill: document.querySelector('.pill.info')?.textContent?.trim() ?? null,
      diffPill: document.querySelector('.pill.diff')?.textContent?.trim() ?? null,
      status: document.querySelector('.statusbar')?.textContent?.trim() ?? '',
    })`)
    console.log('Step 3 trace:', JSON.stringify(afterTrace))
    assert.ok(
      afterTrace.activeTab.includes('追踪'),
      `Expected active tab to be "追踪", got "${afterTrace.activeTab}"`,
    )
    assert.ok(afterTrace.infoPill !== null, 'Expected .pill.info to be rendered on canvas')

    const shot = await send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(SCREENSHOT_PATH, Buffer.from(shot.data, 'base64'))
    console.log('Saved screenshot:', SCREENSHOT_PATH)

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
