import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const outDir = '/Users/han24-m5air/gitw/elecanvs/docs/screenshots'
mkdirSync(outDir, { recursive: true })

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function main() {
  const server = spawn('pnpm', ['--filter', '@elecanvs/editor', 'preview', '--port', '4190', '--strictPort'], {
    cwd: '/Users/han24-m5air/gitw/elecanvs',
    stdio: 'pipe',
    detached: true,
  })
  const userDataDir = '/tmp/elecanvs-wire-drag-profile'
  mkdirSync(userDataDir, { recursive: true })
  const chrome = spawn(
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      `--user-data-dir=${userDataDir}`,
      '--remote-debugging-port=9335',
      '--window-size=1440,900',
      'about:blank',
    ],
    { stdio: 'pipe' },
  )

  try {
    let tabs = null
    for (let i = 0; i < 25; i++) {
      try {
        const tabsRes = await fetch('http://127.0.0.1:9335/json/list')
        if (tabsRes.ok) {
          tabs = await tabsRes.json()
          if (tabs.length > 0) break
        }
      } catch {}
      await sleep(300)
    }
    if (!tabs) throw new Error('Chrome CDP did not become ready on port 9335')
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
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.text)
      return r.result?.value
    }

    const mouseClick = async (x, y) => {
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, buttons: 0 })
      await sleep(80)
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 })
      await sleep(80)
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 })
      await sleep(250)
    }

    const mouseDrag = async (x1, y1, x2, y2, steps = 8) => {
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x1, y: y1, buttons: 0 })
      await sleep(80)
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: x1, y: y1, button: 'left', buttons: 1, clickCount: 1 })
      await sleep(80)
      for (let i = 1; i <= steps; i++) {
        const x = x1 + ((x2 - x1) * i) / steps
        const y = y1 + ((y2 - y1) * i) / steps
        await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'left', buttons: 1 })
        await sleep(35)
      }
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x2, y: y2, button: 'left', buttons: 0, clickCount: 1 })
      await sleep(350)
    }

    const mouseDblClick = async (x, y) => {
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, buttons: 0 })
      await sleep(60)
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 })
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 })
      await sleep(50)
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 2 })
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 2 })
      await sleep(350)
    }

    await send('Page.enable')
    await send('Runtime.enable')
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
    await send('Page.navigate', { url: 'http://127.0.0.1:4190/' })
    await sleep(1800)

    // Switch to 10kV sample where wires are cleanly spaced
    await evalJs(`(() => {
      const sel = document.querySelector('.toolbar-select');
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
      setter.call(sel, '10kv');
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    })()`)
    await sleep(900)

    // Pick a wire that has at least 1 segment handle (try labels one by one until selected edge has visible .x6-edge-tool-segment)
    const candidateLabels = await evalJs(`
      Array.from(document.querySelectorAll('.x6-edge')).map(el => {
        const lbl = el.querySelector('.x6-edge-label');
        const text = lbl ? lbl.textContent?.trim() : '';
        const rect = lbl ? lbl.getBoundingClientRect() : null;
        return { id: el.getAttribute('data-cell-id'), text, rect: rect ? { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2, w: rect.width, h: rect.height } : null };
      }).filter(item => item.rect && item.rect.w > 0 && item.rect.h > 0 && item.text)
    `)
    console.log('Candidate labeled wires:', candidateLabels.length)

    let selectedWireInfo = null
    let segHandle = null
    for (const cand of candidateLabels) {
      await mouseClick(cand.rect.x, cand.rect.y)
      const info = await evalJs(`(() => {
        const segs = Array.from(document.querySelectorAll('.x6-edge-tool-segment')).filter(s => s.style.display !== 'none');
        const handles = segs.map(s => {
          const r = s.getBoundingClientRect();
          return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height, cursor: s.getAttribute('cursor') };
        }).filter(h => h.w > 0 && h.h > 0);
        const edge = document.querySelector('.x6-edge[data-cell-id="${cand.id}"]');
        const pathD = edge?.querySelector('path[fill="none"][stroke]:not([stroke="transparent"])')?.getAttribute('d') ?? '';
        const propsText = document.querySelector('.inspector-body')?.textContent ?? '';
        return { handles, pathD, propsText };
      })()`)
      if (info.handles.length > 0 && info.propsText.includes('走线模式')) {
        selectedWireInfo = { ...cand, pathD: info.pathD }
        segHandle = info.handles[0]
        break
      }
    }

    if (!selectedWireInfo || !segHandle) {
      throw new Error('Could not select a wire with a visible .x6-edge-tool-segment handle')
    }
    console.log('Selected wire:', selectedWireInfo.id, selectedWireInfo.text, 'handle:', JSON.stringify(segHandle))

    // 1. Drag segment parallel by 40px
    const dx = segHandle.cursor === 'col-resize' ? 40 : 0
    const dy = segHandle.cursor === 'row-resize' ? 40 : 0
    await mouseDrag(segHandle.x, segHandle.y, segHandle.x + dx, segHandle.y + dy, 10)

    const afterSeg = await evalJs(`(() => {
      const edge = document.querySelector('.x6-edge[data-cell-id="${selectedWireInfo.id}"]');
      const pathD = edge?.querySelector('path[fill="none"][stroke]:not([stroke="transparent"])')?.getAttribute('d') ?? '';
      const propsText = document.querySelector('.inspector-body')?.textContent ?? '';
      const status = document.querySelector('.statusbar')?.textContent ?? '';
      const vertices = Array.from(document.querySelectorAll('.x6-edge-tool-vertex')).map(v => {
        const r = v.getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width };
      }).filter(v => v.w > 0);
      return { pathD, propsText, status, vertices };
    })()`)
    console.log('After segment drag:', {
      pathChanged: afterSeg.pathD !== selectedWireInfo.pathD,
      manualLocked: afterSeg.propsText.includes('手动锁定'),
      vertexCount: afterSeg.vertices.length,
      status: afterSeg.status,
    })

    const shot = await send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(join(outDir, 'elecanvs-wire-drag.png'), Buffer.from(shot.data, 'base64'))

    if (afterSeg.pathD === selectedWireInfo.pathD || !afterSeg.propsText.includes('手动锁定') || afterSeg.vertices.length === 0) {
      throw new Error(`Segment drag verification failed: ${JSON.stringify(afterSeg)}`)
    }

    // 2. Drag the first vertex handle by (20, 20)
    const v0 = afterSeg.vertices[0]
    await mouseDrag(v0.x, v0.y, v0.x + 20, v0.y + 20, 8)
    const afterVertex = await evalJs(`(() => {
      const edge = document.querySelector('.x6-edge[data-cell-id="${selectedWireInfo.id}"]');
      return {
        pathD: edge?.querySelector('path[fill="none"][stroke]:not([stroke="transparent"])')?.getAttribute('d') ?? '',
        propsText: document.querySelector('.inspector-body')?.textContent ?? '',
      };
    })()`)
    console.log('After vertex drag:', {
      pathChanged: afterVertex.pathD !== afterSeg.pathD,
      stillManual: afterVertex.propsText.includes('手动锁定'),
    })

    // 3. Record initial labelPosition (via IR JSON check later) and drag the wire label by (35, -24)
    const initialLabelPos = await evalJs(`(() => {
      const btn = Array.from(document.querySelectorAll('.tab-btn')).find(b => b.textContent.includes('导入导出'));
      const propBtn = Array.from(document.querySelectorAll('.tab-btn')).find(b => b.textContent.includes('属性'));
      btn?.click();
      return new Promise(resolve => setTimeout(() => {
        Array.from(document.querySelectorAll('.btn')).find(b => b.textContent.includes('IR JSON'))?.click();
        setTimeout(() => {
          const parsed = JSON.parse(document.querySelector('.code-preview')?.textContent ?? '{}');
          const w = (parsed.wires || []).find(item => item.id === '${selectedWireInfo.id}');
          propBtn?.click();
          setTimeout(() => resolve(w?.labelPosition ?? null), 120);
        }, 120);
      }, 120));
    })()`)
    const lblRect = await evalJs(`(() => {
      const edge = document.querySelector('.x6-edge[data-cell-id="${selectedWireInfo.id}"]');
      const lbl = edge?.querySelector('.x6-edge-label');
      if (!lbl) return null;
      const r = lbl.getBoundingClientRect();
      const x = r.x + r.width / 2;
      const y = r.y + r.height / 2;
      const hit = document.elementFromPoint(x, y);
      const children = Array.from(edge.children).map(c => c.getAttribute('class') || c.tagName);
      return {
        x, y,
        hitTag: hit?.tagName,
        hitClass: hit?.getAttribute('class'),
        children,
        vertexCountBefore: document.querySelectorAll('.x6-edge-tool-vertex').length,
      };
    })()`)
    console.log('Before label drag:', JSON.stringify(lblRect))
    if (!lblRect) throw new Error('Wire label not found for drag test')
    await mouseDrag(lblRect.x, lblRect.y, lblRect.x + 35, lblRect.y - 24, 8)

    const afterLabel = await evalJs(`document.querySelector('.inspector-body')?.textContent ?? ''`)
    const hasLabelPos = afterLabel.includes('标签位置：distance')
    console.log('After label drag: hasLabelPos =', hasLabelPos)
    const shot2 = await send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(join(outDir, 'elecanvs-wire-drag.png'), Buffer.from(shot2.data, 'base64'))
    if (!hasLabelPos) throw new Error(`Label drag failed to persist labelPosition. Inspector: ${afterLabel}`)

    // 4. Verify IR JSON export contains manualRoute, vertices, labelPosition
    await evalJs(`Array.from(document.querySelectorAll('.tab-btn')).find(b => b.textContent.includes('导入导出'))?.click()`)
    await sleep(200)
    await evalJs(`Array.from(document.querySelectorAll('.btn')).find(b => b.textContent.includes('IR JSON'))?.click()`)
    await sleep(200)
    const irJsonText = await evalJs(`document.querySelector('.code-preview')?.textContent ?? ''`)
    const parsedDoc = JSON.parse(irJsonText)
    const wireJson = parsedDoc.wires.find((w) => w.id === selectedWireInfo.id)
    console.log('Exported wire JSON:', JSON.stringify({
      id: wireJson?.id,
      manualRoute: wireJson?.manualRoute,
      verticesLen: wireJson?.vertices?.length,
      labelPosition: wireJson?.labelPosition,
    }))
    if (!wireJson?.manualRoute || !Array.isArray(wireJson?.vertices) || wireJson.vertices.length === 0 || !wireJson?.labelPosition) {
      throw new Error(`IR JSON missing persisted wire fields: ${JSON.stringify(wireJson)}`)
    }

    // 5. Verify DXF R12 export includes the custom vertex coordinate
    await evalJs(`Array.from(document.querySelectorAll('.btn')).find(b => b.textContent.includes('DXF R12'))?.click()`)
    await sleep(200)
    const dxfText = await evalJs(`document.querySelector('.code-preview')?.textContent ?? ''`)
    const targetVx = `${Number(wireJson.vertices[0].x).toFixed(2)}`
    const dxfHasVertex = dxfText.includes(targetVx)
    console.log('DXF contains vertex X', targetVx, ':', dxfHasVertex)
    if (!dxfHasVertex) throw new Error(`DXF R12 missing manual vertex X ${targetVx}`)

    // 6. Test Undo / Redo buttons
    await evalJs(`Array.from(document.querySelectorAll('.tb-btn')).find(b => b.getAttribute('title') === '撤销')?.click()`)
    await sleep(250)
    await evalJs(`Array.from(document.querySelectorAll('.btn')).find(b => b.textContent.includes('IR JSON'))?.click()`)
    await sleep(200)
    const undoneWire = JSON.parse(await evalJs(`document.querySelector('.code-preview')?.textContent ?? ''`)).wires.find((w) => w.id === selectedWireInfo.id)
    const undoReverted = JSON.stringify(undoneWire?.labelPosition ?? null) === JSON.stringify(initialLabelPos)
    console.log('After Undo: revertedToInitial =', undoReverted, 'labelPosition =', JSON.stringify(undoneWire?.labelPosition ?? null))
    if (!undoReverted) throw new Error('Undo did not revert labelPosition to initial state')

    await evalJs(`Array.from(document.querySelectorAll('.tb-btn')).find(b => b.getAttribute('title') === '重做')?.click()`)
    await sleep(250)
    const redoneWire = JSON.parse(await evalJs(`document.querySelector('.code-preview')?.textContent ?? ''`)).wires.find((w) => w.id === selectedWireInfo.id)
    const redoRestored = JSON.stringify(redoneWire?.labelPosition ?? null) === JSON.stringify(wireJson.labelPosition ?? null)
    console.log('After Redo: restoredDragged =', redoRestored)
    if (!redoRestored) throw new Error('Redo did not restore dragged labelPosition')

    // 7. Reset buttons in props panel + double-click vertex deletion smoke
    await evalJs(`Array.from(document.querySelectorAll('.tab-btn')).find(b => b.textContent.includes('属性'))?.click()`)
    await sleep(200)
    const vertsBeforeDbl = await evalJs(`Array.from(document.querySelectorAll('.x6-edge-tool-vertex')).map(v => {
      const r = v.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width };
    }).filter(v => v.w > 0)`)
    if (vertsBeforeDbl.length > 0) {
      await mouseDblClick(vertsBeforeDbl[0].x, vertsBeforeDbl[0].y)
      const vertsAfterDbl = await evalJs(`Array.from(document.querySelectorAll('.x6-edge-tool-vertex')).filter(v => v.getBoundingClientRect().width > 0).length`)
      console.log('Vertex dblclick delete:', vertsBeforeDbl.length, '->', vertsAfterDbl)
    }

    await evalJs(`Array.from(document.querySelectorAll('.btn')).find(b => b.textContent.includes('重置自动走线'))?.click()`)
    await sleep(200)
    await evalJs(`Array.from(document.querySelectorAll('.btn')).find(b => b.textContent.includes('重置标签位置'))?.click()`)
    await sleep(200)
    const resetProps = await evalJs(`document.querySelector('.inspector-body')?.textContent ?? ''`)
    console.log('After reset: auto =', resetProps.includes('自动正交'), 'labelCleared =', !resetProps.includes('标签位置：distance'))
    if (!resetProps.includes('自动正交') || resetProps.includes('标签位置：distance')) {
      throw new Error(`Reset buttons did not clear manual route/label: ${resetProps}`)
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
