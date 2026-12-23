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
  const userDataDir = '/tmp/elecanvs-terminal-config-profile'
  mkdirSync(userDataDir, { recursive: true })
  const chrome = spawn(
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      `--user-data-dir=${userDataDir}`,
      '--remote-debugging-port=9336',
      '--window-size=1440,900',
      'about:blank',
    ],
    { stdio: 'pipe' },
  )

  try {
    let tabs = null
    for (let i = 0; i < 25; i++) {
      try {
        const tabsRes = await fetch('http://127.0.0.1:9336/json/list')
        if (tabsRes.ok) {
          tabs = await tabsRes.json()
          if (tabs.length > 0) break
        }
      } catch {}
      await sleep(300)
    }
    if (!tabs) throw new Error('Chrome CDP did not become ready on port 9336')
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

    const screenshot = async (filename) => {
      const shot = await send('Page.captureScreenshot', { format: 'png' })
      const fullPath = join(outDir, filename)
      writeFileSync(fullPath, Buffer.from(shot.data, 'base64'))
      console.log('Saved screenshot:', fullPath)
    }

    const getStatusInfo = async () => {
      return evalJs(`(() => {
        const text = document.querySelector('.statusbar')?.textContent ?? '';
        const mWire = text.match(/导线\\s*(\\d+)/);
        const mDev = text.match(/设备\\s*(\\d+)/);
        return {
          text,
          wireCount: mWire ? Number(mWire[1]) : null,
          deviceCount: mDev ? Number(mDev[1]) : null,
        };
      })()`)
    }

    const getStripSelectInfo = async () => {
      return evalJs(`(() => {
        const sel = Array.from(document.querySelectorAll('.inspector-body select')).find(s =>
          Array.from(s.options).some(o => o.value === '1D')
        );
        if (!sel) return null;
        const opt = Array.from(sel.options).find(o => o.value === sel.value);
        const m = opt?.textContent?.match(/（(\\d+)\\/(\\d+)\\s*在用）/);
        return {
          value: sel.value,
          label: opt?.textContent ?? '',
          usedUnits: m ? Number(m[1]) : null,
          totalUnits: m ? Number(m[2]) : null,
        };
      })()`)
    }

    const getDevX1Info = async () => {
      return evalJs(`(() => {
        const node = document.querySelector('.x6-node[data-cell-id="dev_x1"]');
        if (!node) return null;
        const ports = node.querySelectorAll('.x6-port');
        const img = node.querySelector('image');
        const imgWidthAttr = img ? Number(img.getAttribute('width')) : null;
        const imgHeightAttr = img ? Number(img.getAttribute('height')) : null;
        const imgRect = img ? img.getBoundingClientRect() : null;
        const nodeRect = node.getBoundingClientRect();
        return {
          portCount: ports.length,
          imgWidthAttr,
          imgHeightAttr,
          imgRect: imgRect ? { width: imgRect.width, height: imgRect.height } : null,
          nodeRect: { width: nodeRect.width, height: nodeRect.height },
          hasGroundHint: img?.getAttribute('href')?.includes('ground') || img?.getAttribute('xlink:href')?.includes('ground') || false,
        };
      })()`)
    }

    const setFieldValue = async (labelText, value) => {
      const ok = await evalJs(`(() => {
        const fields = Array.from(document.querySelectorAll('.term-config-box .field'));
        const field = fields.find(f => f.querySelector('label')?.textContent?.trim() === ${JSON.stringify(labelText)});
        if (!field) return false;
        const input = field.querySelector('input');
        const select = field.querySelector('select');
        if (input) {
          const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
          setter.call(input, ${JSON.stringify(String(value))});
          input.dispatchEvent(new Event('input', { bubbles: true }));
          input.dispatchEvent(new Event('change', { bubbles: true }));
          return true;
        }
        if (select) {
          const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
          setter.call(select, ${JSON.stringify(String(value))});
          select.dispatchEvent(new Event('change', { bubbles: true }));
          return true;
        }
        return false;
      })()`)
      if (!ok) throw new Error(`Failed to set field "${labelText}" to "${value}"`)
    }

    const clickApply = async () => {
      const ok = await evalJs(`(() => {
        const btn = Array.from(document.querySelectorAll('.term-config-box button')).find(b => b.textContent?.includes('应用参数'));
        if (!btn) return false;
        btn.click();
        return true;
      })()`)
      if (!ok) throw new Error('Could not find 应用参数 button')
      await sleep(500)
    }

    const getFormValues = async () => {
      return evalJs(`(() => {
        const out = {};
        for (const f of document.querySelectorAll('.term-config-box .field')) {
          const lbl = f.querySelector('label')?.textContent?.trim();
          const ctrl = f.querySelector('input, select');
          if (lbl && ctrl) out[lbl] = ctrl.value;
        }
        return out;
      })()`)
    }

    await send('Page.enable')
    await send('Runtime.enable')
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
    await send('Page.navigate', { url: 'http://127.0.0.1:4192/' })
    await sleep(1800)

    // Switch to 10kV sample
    await evalJs(`(() => {
      const sel = document.querySelector('.toolbar-select');
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
      setter.call(sel, '10kv');
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    })()`)
    await sleep(900)

    // Click right-side 端子排 Tab
    const tabOk = await evalJs(`(() => {
      const btn = Array.from(document.querySelectorAll('.tab-btn')).find(b => b.textContent?.includes('端子排'));
      if (!btn) return false;
      btn.click();
      return true;
    })()`)
    if (!tabOk) throw new Error('Could not find 端子排 tab')
    await sleep(500)

    // Assert .term-config-box exists and record initial state
    const hasConfigBox = await evalJs(`Boolean(document.querySelector('.term-config-box'))`)
    if (!hasConfigBox) throw new Error('.term-config-box not found')

    const initialStatus = await getStatusInfo()
    const initialStrip = await getStripSelectInfo()
    const initialForm = await getFormValues()
    const initialNode = await getDevX1Info()
    console.log('Initial state:', JSON.stringify({ initialStatus, initialStrip, initialForm, initialNode }))

    if (initialStatus.wireCount === null) throw new Error(`Could not parse wireCount from statusbar: ${initialStatus.text}`)
    if (initialStrip?.value !== '1D') throw new Error(`Expected active strip 1D, got: ${JSON.stringify(initialStrip)}`)
    if (initialStrip?.totalUnits !== 3) throw new Error(`Expected initial 1D totalUnits=3, got: ${JSON.stringify(initialStrip)}`)
    if (!initialNode) throw new Error('Node dev_x1 not found on canvas')

    // 1. 有线缩容阻断核验
    await setFieldValue('数量', 1)
    await clickApply()

    const blockedCheck = await evalJs(`(() => {
      const el = document.querySelector('.term-config-error');
      return {
        exists: Boolean(el),
        title: el?.querySelector('.term-config-error-title')?.textContent?.trim() ?? '',
        ports: Array.from(el?.querySelectorAll('li') ?? []).map(li => li.textContent?.trim() ?? ''),
      };
    })()`)
    const afterBlockedStatus = await getStatusInfo()
    const afterBlockedStrip = await getStripSelectInfo()
    const afterBlockedNode = await getDevX1Info()
    console.log('After shrink to 1 (blocked):', JSON.stringify({ blockedCheck, afterBlockedStatus, afterBlockedStrip, afterBlockedNode }))

    await screenshot('elecanvs-terminal-blocked.png')

    if (!blockedCheck.exists || !blockedCheck.title || blockedCheck.ports.length === 0) {
      throw new Error(`Expected .term-config-error with blocked ports, got: ${JSON.stringify(blockedCheck)}`)
    }
    if (afterBlockedStrip?.totalUnits !== 3) {
      throw new Error(`1D should remain 3 units after blocked shrink, got: ${JSON.stringify(afterBlockedStrip)}`)
    }
    if (afterBlockedStatus.wireCount !== initialStatus.wireCount) {
      throw new Error(`Wire count changed after blocked shrink: ${initialStatus.wireCount} -> ${afterBlockedStatus.wireCount}`)
    }

    // 2. 无损扩容 + 多进多出 + 自定义编号核验
    await setFieldValue('数量', 5)
    await setFieldValue('进线孔', 2)
    await setFieldValue('出线孔', 2)
    await setFieldValue('编号前缀', 'X')
    await setFieldValue('起始号', 10)
    await setFieldValue('步长', 2)
    await setFieldValue('类型', 'test')
    await setFieldValue('方向', 'vertical')
    await clickApply()

    const verticalOk = await evalJs(`({
      okText: document.querySelector('.term-config-ok')?.textContent?.trim() ?? '',
      errExists: Boolean(document.querySelector('.term-config-error')),
      svgText: document.querySelector('.terminal-svg-box')?.textContent?.slice(0, 300) ?? '',
    })`)
    const afterVerticalStatus = await getStatusInfo()
    const afterVerticalStrip = await getStripSelectInfo()
    const afterVerticalNode = await getDevX1Info()
    console.log('After vertical 5x(2+2) X10+2:', JSON.stringify({ verticalOk, afterVerticalStatus, afterVerticalStrip, afterVerticalNode }))

    // Fit view slightly so dev_x1 is clearly visible in screenshot (optional? Let's check bbox first)
    await screenshot('elecanvs-terminal-vertical.png')

    if (!verticalOk.okText || verticalOk.errExists) {
      throw new Error(`Expected .term-config-ok and no error, got: ${JSON.stringify(verticalOk)}`)
    }
    if (afterVerticalStatus.wireCount < initialStatus.wireCount) {
      throw new Error(`Wire count decreased: ${initialStatus.wireCount} -> ${afterVerticalStatus.wireCount}`)
    }
    if (afterVerticalNode?.portCount !== 20) {
      throw new Error(`Expected dev_x1 port count = 20, got: ${JSON.stringify(afterVerticalNode)}`)
    }
    if (afterVerticalStrip?.totalUnits !== 5) {
      throw new Error(`Expected 1D totalUnits = 5, got: ${JSON.stringify(afterVerticalStrip)}`)
    }

    // 3. 横排 + 接地类型切换核验
    await setFieldValue('方向', 'horizontal')
    await setFieldValue('类型', 'ground')
    await clickApply()

    const horizontalOk = await evalJs(`({
      okText: document.querySelector('.term-config-ok')?.textContent?.trim() ?? '',
      errExists: Boolean(document.querySelector('.term-config-error')),
    })`)
    const afterHorizStatus = await getStatusInfo()
    const afterHorizNode = await getDevX1Info()
    console.log('After horizontal + ground:', JSON.stringify({ horizontalOk, afterHorizStatus, afterHorizNode }))

    await screenshot('elecanvs-terminal-horizontal.png')

    if (!horizontalOk.okText || horizontalOk.errExists) {
      throw new Error(`Expected .term-config-ok on horizontal+ground, got: ${JSON.stringify(horizontalOk)}`)
    }
    if (afterHorizNode?.portCount !== 20) {
      throw new Error(`Expected dev_x1 port count = 20 on horizontal, got: ${JSON.stringify(afterHorizNode)}`)
    }
    const horizW = afterHorizNode.imgWidthAttr ?? afterHorizNode.imgRect?.width ?? afterHorizNode.nodeRect.width
    const horizH = afterHorizNode.imgHeightAttr ?? afterHorizNode.imgRect?.height ?? afterHorizNode.nodeRect.height
    if (!(horizW > horizH)) {
      throw new Error(`Expected horizontal dev_x1 width > height, got w=${horizW}, h=${horizH}, full=${JSON.stringify(afterHorizNode)}`)
    }

    // 4. Undo / Redo 核验
    await evalJs(`Array.from(document.querySelectorAll('.tb-btn')).find(b => b.getAttribute('title') === '撤销')?.click()`)
    await sleep(450)
    const afterUndoNode = await getDevX1Info()
    const afterUndoForm = await getFormValues()
    const undoW = afterUndoNode.imgWidthAttr ?? afterUndoNode.imgRect?.width ?? afterUndoNode.nodeRect.width
    const undoH = afterUndoNode.imgHeightAttr ?? afterUndoNode.imgRect?.height ?? afterUndoNode.nodeRect.height
    console.log('After Undo:', JSON.stringify({ undoW, undoH, afterUndoNode, afterUndoForm }))
    if (!(undoH > undoW)) {
      throw new Error(`Expected Undo to restore vertical (height > width), got w=${undoW}, h=${undoH}, full=${JSON.stringify(afterUndoNode)}`)
    }

    await evalJs(`Array.from(document.querySelectorAll('.tb-btn')).find(b => b.getAttribute('title') === '重做')?.click()`)
    await sleep(450)
    const afterRedoNode = await getDevX1Info()
    const afterRedoForm = await getFormValues()
    const redoW = afterRedoNode.imgWidthAttr ?? afterRedoNode.imgRect?.width ?? afterRedoNode.nodeRect.width
    const redoH = afterRedoNode.imgHeightAttr ?? afterRedoNode.imgRect?.height ?? afterRedoNode.nodeRect.height
    console.log('After Redo:', JSON.stringify({ redoW, redoH, afterRedoNode, afterRedoForm }))
    if (!(redoW > redoH)) {
      throw new Error(`Expected Redo to restore horizontal (width > height), got w=${redoW}, h=${redoH}, full=${JSON.stringify(afterRedoNode)}`)
    }

    console.log('Console errors:', consoleErrors.length, consoleErrors)
    console.log('Page errors:', pageErrors.length, pageErrors)
    ws.close()
    if (consoleErrors.length > 0 || pageErrors.length > 0) {
      process.exitCode = 1
    }
  } finally {
    try {
      chrome.kill('SIGKILL')
    } catch {}
    try {
      process.kill(-server.pid, 'SIGKILL')
    } catch {
      try {
        server.kill('SIGKILL')
      } catch {}
    }
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
