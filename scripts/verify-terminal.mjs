import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const outDir = '/Users/han24-m5air/gitw/elecanvs/docs/screenshots'
mkdirSync(outDir, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function main() {
  const server = spawn('pnpm', ['--filter', '@elecanvs/editor', 'preview', '--port', '4192', '--strictPort'], {
    cwd: '/Users/han24-m5air/gitw/elecanvs',
    stdio: 'pipe',
    detached: true,
  })
  const userDataDir = '/tmp/elecanvs-chrome-term-profile'
  mkdirSync(userDataDir, { recursive: true })
  const chrome = spawn(
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    ['--headless=new', '--disable-gpu', '--no-sandbox', `--user-data-dir=${userDataDir}`, '--remote-debugging-port=9335', '--window-size=1440,900', 'about:blank'],
    { stdio: 'pipe' },
  )
  let ws
  try {
    let tabs = null
    for (let i = 0; i < 20; i++) {
      try {
        const res = await fetch('http://127.0.0.1:9335/json/list')
        if (res.ok) {
          tabs = await res.json()
          if (tabs.length > 0) break
        }
      } catch {}
      await sleep(300)
    }
    if (!tabs) throw new Error('Chrome CDP timeout')
    ws = new WebSocket((tabs.find((t) => t.type === 'page') ?? tabs[0]).webSocketDebuggerUrl)
    await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }) })

    let id = 1
    const pending = new Map()
    const consoleErrors = []
    const pageErrors = []
    ws.addEventListener('message', (evt) => {
      const msg = JSON.parse(evt.data)
      if (msg.id && pending.has(msg.id)) {
        const { res, rej } = pending.get(msg.id)
        pending.delete(msg.id)
        msg.error ? rej(new Error(msg.error.message)) : res(msg.result)
      } else if (msg.method === 'Runtime.exceptionThrown') {
        pageErrors.push(msg.params.exceptionDetails.text + ' ' + (msg.params.exceptionDetails.exception?.description ?? ''))
      } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
        consoleErrors.push(msg.params.args.map((a) => a.value ?? a.description ?? '').join(' '))
      }
    })
    const send = (method, params = {}) => new Promise((res, rej) => { const mid = id++; pending.set(mid, { res, rej }); ws.send(JSON.stringify({ id: mid, method, params })) })
    const evalJs = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result?.value

    await send('Page.enable')
    await send('Runtime.enable')
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
    await send('Page.navigate', { url: 'http://127.0.0.1:4192/' })
    await sleep(1600)

    await evalJs(`(() => {
      const sel = document.querySelector('.toolbar-select');
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
      setter.call(sel, '10kv');
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    })()`)
    await sleep(900)

    await evalJs(`Array.from(document.querySelectorAll('.tab-btn')).find(b => b.textContent.includes('端子排'))?.click()`)
    await sleep(300)
    await evalJs(`Array.from(document.querySelectorAll('.btn')).find(b => b.textContent.includes('短接 1↔2'))?.click()`)
    await sleep(350)
    const info = await evalJs(`({
      hasSvg: Boolean(document.querySelector('.terminal-svg-box svg')),
      hasBridge: Boolean(document.querySelector('.terminal-svg-box polyline')),
      status: document.querySelector('.statusbar')?.textContent ?? ''
    })`)
    console.log('Terminal UI check:', JSON.stringify(info))
    console.log('Console errors:', consoleErrors.length, consoleErrors)
    console.log('Page errors:', pageErrors.length, pageErrors)
    const shot = await send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(join(outDir, 'elecanvs-terminal-tab.png'), Buffer.from(shot.data, 'base64'))
    if (!info.hasSvg || !info.hasBridge || consoleErrors.length > 0 || pageErrors.length > 0) process.exitCode = 1
  } finally {
    try { ws?.close() } catch {}
    try { chrome.kill('SIGKILL') } catch {}
    try {
      process.kill(-server.pid, 'SIGKILL')
    } catch {
      try { server.kill('SIGKILL') } catch {}
    }
  }
}
main().catch((e) => { console.error(e); process.exit(1) })
