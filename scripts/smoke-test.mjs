import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const outDir = '/Users/han24-m5air/gitw/elecanvs/docs/screenshots'
mkdirSync(outDir, { recursive: true })

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function main() {
  const server = spawn('pnpm', ['--filter', '@elecanvs/editor', 'preview', '--port', '4188', '--strictPort'], {
    cwd: '/Users/han24-m5air/gitw/elecanvs',
    stdio: 'pipe',
  })
  const userDataDir = '/tmp/elecanvs-chrome-profile'
  mkdirSync(userDataDir, { recursive: true })
  const chrome = spawn(
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      `--user-data-dir=${userDataDir}`,
      '--remote-debugging-port=9333',
      '--window-size=1440,900',
      'about:blank',
    ],
    { stdio: 'pipe' },
  )

  try {
    let tabs = null
    for (let i = 0; i < 20; i++) {
      try {
        const tabsRes = await fetch('http://127.0.0.1:9333/json/list')
        if (tabsRes.ok) {
          tabs = await tabsRes.json()
          if (tabs.length > 0) break
        }
      } catch {}
      await sleep(300)
    }
    if (!tabs) throw new Error('Chrome CDP did not become ready on port 9333')
    const target = tabs.find((t) => t.type === 'page') ?? tabs[0]
    if (!target?.webSocketDebuggerUrl) throw new Error('No Chrome debug target found')

    const ws = new WebSocket(target.webSocketDebuggerUrl)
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
        pageErrors.push(msg.params.exceptionDetails.text + ' ' + (msg.params.exceptionDetails.exception?.description ?? ''))
      }
    })

    const send = (method, params = {}) =>
      new Promise((res, rej) => {
        const mid = id++
        pending.set(mid, { res, rej })
        ws.send(JSON.stringify({ id: mid, method, params }))
      })

    await send('Page.enable')
    await send('Runtime.enable')
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
    await send('Page.navigate', { url: 'http://127.0.0.1:4188/' })
    await sleep(1800)

    const evalJs = async (expression) => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.text)
      return r.result?.value
    }

    const stats10k = await evalJs(`({
      htmlLen: document.body.innerHTML.length,
      nodes: document.querySelectorAll('.x6-node').length,
      edges: document.querySelectorAll('.x6-edge').length,
      symbols: document.querySelectorAll('.symbol-card').length,
      ercItems: document.querySelectorAll('.erc-item').length,
      status: document.querySelector('.statusbar')?.textContent ?? ''
    })`)
    console.log('10kV view stats:', JSON.stringify(stats10k))
    console.log('Early pageErrors:', pageErrors)
    console.log('Early consoleErrors:', consoleErrors)
    if (stats10k.symbols === 0) return

    const shot1 = await send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(join(outDir, 'elecanvs-10kv.png'), Buffer.from(shot1.data, 'base64'))

    // Click AI Patch tab and preview diff
    await evalJs(`Array.from(document.querySelectorAll('.tab-btn')).find(b => b.textContent.includes('AI'))?.click()`)
    await sleep(250)
    await evalJs(`Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('预览 Diff'))?.click()`)
    await sleep(500)
    const diffPill = await evalJs(`document.querySelector('.pill.diff')?.textContent ?? ''`)
    console.log('Diff pill:', diffPill)

    const shot2 = await send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(join(outDir, 'elecanvs-10kv-diff.png'), Buffer.from(shot2.data, 'base64'))

    // Switch to Robotics sample
    await evalJs(`(() => {
      const sel = document.querySelector('.toolbar-select');
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
      setter.call(sel, 'robotics');
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    })()`)
    await sleep(800)
    const statsRobot = await evalJs(`({
      nodes: document.querySelectorAll('.x6-node').length,
      edges: document.querySelectorAll('.x6-edge').length,
      status: document.querySelector('.statusbar')?.textContent ?? ''
    })`)
    console.log('Robotics view stats:', JSON.stringify(statsRobot))

    const shot3 = await send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(join(outDir, 'elecanvs-robotics.png'), Buffer.from(shot3.data, 'base64'))

    // Test ELK auto-layout button
    await evalJs(`Array.from(document.querySelectorAll('.tb-btn')).find(b => b.textContent.includes('自动布局'))?.click()`)
    await sleep(1200)
    const statusAfterElk = await evalJs(`document.querySelector('.statusbar')?.textContent ?? ''`)
    console.log('After ELK:', statusAfterElk)

    // Switch to IO tab and inspect DXF export preview
    await evalJs(`Array.from(document.querySelectorAll('.tab-btn')).find(b => b.textContent.includes('导入导出'))?.click()`)
    await sleep(250)
    await evalJs(`Array.from(document.querySelectorAll('.btn')).find(b => b.textContent.includes('端子排 CSV'))?.click()`)
    await sleep(250)

    console.log('Console errors:', consoleErrors.length, consoleErrors)
    console.log('Page errors:', pageErrors.length, pageErrors)

    ws.close()
    if (consoleErrors.length > 0 || pageErrors.length > 0 || stats10k.nodes === 0 || statsRobot.nodes === 0 || !diffPill) {
      process.exitCode = 1
    }
  } finally {
    chrome.kill('SIGKILL')
    server.kill('SIGKILL')
  }
}

main()
  .then(() => process.exit(process.exitCode ?? 0))
  .catch((err) => {
    console.error(err)
    process.exit(1)
  })
