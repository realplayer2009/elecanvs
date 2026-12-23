import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const outDir = '/Users/han24-m5air/gitw/elecanvs/docs/screenshots'
mkdirSync(outDir, { recursive: true })

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function main() {
  const server = spawn('pnpm', ['--filter', '@elecanvs/editor', 'preview', '--port', '4194', '--strictPort'], {
    cwd: '/Users/han24-m5air/gitw/elecanvs',
    stdio: 'pipe',
    detached: true,
  })
  const userDataDir = '/tmp/elecanvs-round3-profile'
  mkdirSync(userDataDir, { recursive: true })
  const chrome = spawn(
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      `--user-data-dir=${userDataDir}`,
      '--remote-debugging-port=9338',
      '--window-size=1440,900',
      'about:blank',
    ],
    { stdio: 'pipe' },
  )

  let ws
  try {
    let tabs = null
    for (let i = 0; i < 25; i++) {
      try {
        const tabsRes = await fetch('http://127.0.0.1:9338/json/list')
        if (tabsRes.ok) {
          tabs = await tabsRes.json()
          if (tabs.length > 0) break
        }
      } catch {}
      await sleep(300)
    }
    if (!tabs) throw new Error('Chrome CDP did not become ready on port 9338')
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

    const mouseClick = async (x, y) => {
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, buttons: 0 })
      await sleep(80)
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 })
      await sleep(80)
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 })
      await sleep(350)
    }

    const switchSample = async (value) => {
      await evalJs(`(() => {
        const sel = document.querySelector('.toolbar-select');
        const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
        setter.call(sel, ${JSON.stringify(value)});
        sel.dispatchEvent(new Event('change', { bubbles: true }));
      })()`)
      await sleep(1000)
    }

    const screenshot = async (filename) => {
      const shot = await send('Page.captureScreenshot', { format: 'png' })
      const fullPath = join(outDir, filename)
      writeFileSync(fullPath, Buffer.from(shot.data, 'base64'))
      console.log('Saved screenshot:', fullPath)
    }

    await send('Page.enable')
    await send('Runtime.enable')
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
    await send('Page.navigate', { url: 'http://127.0.0.1:4194/' })
    await sleep(1800)

    // =========================================================================
    // 1. Switch to 10kv sample & test Canvas port -> Right Panel linkage
    // =========================================================================
    await switchSample('10kv')

    const port1L = await evalJs(`(() => {
      const node = document.querySelector('.x6-node[data-cell-id="dev_x1"]');
      if (!node) return { error: 'dev_x1 not found' };
      const portEl = node.querySelector('.x6-port[port="1L"] circle')
        || node.querySelector('.x6-port circle[port="1L"]')
        || node.querySelector('[port="1L"] circle')
        || node.querySelector('.x6-port circle');
      if (!portEl) return { error: '1L port circle not found', html: node.innerHTML.slice(0, 400) };
      const r = portEl.getBoundingClientRect();
      const x = r.x + r.width / 2;
      const y = r.y + r.height / 2;
      const hit = document.elementFromPoint(x, y);
      return {
        x, y, w: r.width, h: r.height,
        portAttr: portEl.getAttribute('port') ?? portEl.closest('.x6-port')?.getAttribute('port') ?? null,
        hitTag: hit?.tagName ?? null,
        hitClass: hit?.getAttribute('class') ?? null,
        hitPort: hit?.getAttribute('port') ?? hit?.closest?.('[port]')?.getAttribute('port') ?? null,
        r: portEl.getAttribute('r'),
        stroke: portEl.getAttribute('stroke'),
        fill: portEl.getAttribute('fill'),
      };
    })()`)
    console.log('Step 1 target port 1L:', JSON.stringify(port1L))
    if (port1L.error) throw new Error(port1L.error)

    await mouseClick(port1L.x, port1L.y)
    await sleep(300)

    const afterPortClick = await evalJs(`(() => {
      const activeTabText = document.querySelector('.tab-btn.active')?.textContent?.trim() ?? '';
      const hlRow = document.querySelector('.term-unit-row[data-unit-number="1"][data-highlighted="true"]');
      const allHlRows = Array.from(document.querySelectorAll('.term-unit-row[data-highlighted="true"]')).map(el => el.getAttribute('data-unit-number'));
      return {
        activeTabText,
        hasUnit1Highlighted: Boolean(hlRow),
        allHlRows,
        status: document.querySelector('.statusbar')?.textContent ?? '',
      };
    })()`)
    console.log('Step 1 result (Canvas 1L -> Panel):', JSON.stringify(afterPortClick))
    if (!afterPortClick.activeTabText.includes('端子排')) {
      throw new Error(`Expected active tab to be 端子排 after clicking 1L, got "${afterPortClick.activeTabText}"`)
    }
    if (!afterPortClick.hasUnit1Highlighted) {
      throw new Error(`Expected .term-unit-row[data-unit-number="1"][data-highlighted="true"], got ${JSON.stringify(afterPortClick)}`)
    }

    // =========================================================================
    // 2. Right Panel -> Canvas port + linked wire highlight
    // =========================================================================
    const unit2Rect = await evalJs(`(() => {
      const row = document.querySelector('.terminal-svg-box .term-unit-row[data-unit-number="2"]');
      if (!row) return null;
      row.scrollIntoView({ block: 'center' });
      const r = row.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height };
    })()`)
    console.log('Step 2 target unit 2 row:', JSON.stringify(unit2Rect))
    if (!unit2Rect || unit2Rect.w === 0 || unit2Rect.h === 0) {
      throw new Error('Could not find .terminal-svg-box .term-unit-row[data-unit-number="2"]')
    }

    await mouseClick(unit2Rect.x, unit2Rect.y)
    await sleep(350)

    const afterPanelClick = await evalJs(`(() => {
      const allHlRows = Array.from(document.querySelectorAll('.term-unit-row[data-highlighted="true"]')).map(el => el.getAttribute('data-unit-number'));
      const node = document.querySelector('.x6-node[data-cell-id="dev_x1"]');
      const getPort = (pid) => {
        const el = node?.querySelector('.x6-port[port="' + pid + '"] circle')
          || node?.querySelector('[port="' + pid + '"] circle')
          || node?.querySelector('circle[port="' + pid + '"]');
        if (!el) return null;
        return {
          r: el.getAttribute('r'),
          stroke: el.getAttribute('stroke'),
          fill: el.getAttribute('fill'),
          strokeWidth: el.getAttribute('stroke-width'),
        };
      };
      const edgeW13 = document.querySelector('.x6-edge[data-cell-id="w13"]');
      const w13Path = edgeW13?.querySelector('path[fill="none"][stroke]:not([stroke="transparent"])');
      const w13Line = edgeW13?.querySelector('path[selector="line"], path.x6-edge-line') || w13Path;
      const edgePaths = edgeW13 ? Array.from(edgeW13.querySelectorAll('path')).map(p => ({
        stroke: p.getAttribute('stroke'),
        strokeWidth: p.getAttribute('stroke-width'),
        fill: p.getAttribute('fill'),
      })) : [];
      return {
        allHlRows,
        port1L: getPort('1L'),
        port2L: getPort('2L'),
        port2R: getPort('2R'),
        w13Stroke: w13Line?.getAttribute('stroke') ?? null,
        w13StrokeWidth: w13Line?.getAttribute('stroke-width') ?? null,
        w13Paths: edgePaths,
      };
    })()`)
    console.log('Step 2 result (Panel unit 2 -> Canvas):', JSON.stringify(afterPanelClick))

    await screenshot('elecanvs-terminal-linked.png')

    if (!afterPanelClick.allHlRows.includes('2') || afterPanelClick.allHlRows.includes('1')) {
      throw new Error(`Expected only unit 2 highlighted, got ${JSON.stringify(afterPanelClick.allHlRows)}`)
    }
    const isPortHl = (p) => p && (p.r === '6' || p.stroke === '#0284c7' || p.fill === '#bae6fd')
    if (!isPortHl(afterPanelClick.port2L) || !isPortHl(afterPanelClick.port2R)) {
      throw new Error(`Expected 2L and 2R highlighted, got 2L=${JSON.stringify(afterPanelClick.port2L)} 2R=${JSON.stringify(afterPanelClick.port2R)}`)
    }
    const w13Highlighted = afterPanelClick.w13Paths.some((p) => p.stroke === '#0284c7')
    if (!w13Highlighted) {
      throw new Error(`Expected wire w13 (N411) highlighted with #0284c7, got ${JSON.stringify(afterPanelClick.w13Paths)}`)
    }

    // =========================================================================
    // 3. Click blank canvas area -> clear highlight
    // =========================================================================
    const blankPt = await evalJs(`(() => {
      const canvas = document.querySelector('.canvas-wrap') || document.querySelector('.x6-graph') || document.body;
      const rect = canvas.getBoundingClientRect();
      // Scan from top-left inset to find a guaranteed blank spot inside the graph canvas
      for (let dy = 30; dy < Math.min(rect.height - 30, 300); dy += 25) {
        for (let dx = 30; dx < Math.min(rect.width - 30, 300); dx += 25) {
          const x = rect.left + dx;
          const y = rect.top + dy;
          const el = document.elementFromPoint(x, y);
          if (el && !el.closest('.x6-node') && !el.closest('.x6-edge') && !el.closest('.toolbar') && !el.closest('.inspector') && !el.closest('.sidebar')) {
            return { x, y, hitTag: el.tagName, hitClass: el.getAttribute('class') };
          }
        }
      }
      return { x: rect.left + 20, y: rect.top + 20, fallback: true };
    })()`)
    console.log('Step 3 blank click point:', JSON.stringify(blankPt))
    await mouseClick(blankPt.x, blankPt.y)
    await sleep(300)

    const afterBlankClick = await evalJs(`(() => {
      const hlRows = Array.from(document.querySelectorAll('.term-unit-row[data-highlighted="true"]')).map(el => el.getAttribute('data-unit-number'));
      const node = document.querySelector('.x6-node[data-cell-id="dev_x1"]');
      const getPort = (pid) => {
        const el = node?.querySelector('.x6-port[port="' + pid + '"] circle')
          || node?.querySelector('[port="' + pid + '"] circle')
          || node?.querySelector('circle[port="' + pid + '"]');
        return el ? { r: el.getAttribute('r'), stroke: el.getAttribute('stroke'), fill: el.getAttribute('fill') } : null;
      };
      return { hlRows, port2L: getPort('2L'), port2R: getPort('2R') };
    })()`)
    console.log('Step 3 result (Blank click clear):', JSON.stringify(afterBlankClick))
    if (afterBlankClick.hlRows.length > 0) {
      throw new Error(`Expected no highlighted terminal rows after blank click, got ${JSON.stringify(afterBlankClick.hlRows)}`)
    }
    if (afterBlankClick.port2L?.r !== '4' || afterBlankClick.port2R?.r !== '4') {
      throw new Error(`Expected 2L/2R radius reset to 4, got ${JSON.stringify(afterBlankClick)}`)
    }

    // =========================================================================
    // 4. Switch to robotics sample & check CAN bus label collision
    // =========================================================================
    await switchSample('robotics')
    // Ensure zoomToFit is applied cleanly
    await evalJs(`document.querySelector('button[title="适配画布"]')?.click()`)
    await sleep(700)

    await screenshot('elecanvs-robotics-labels.png')

    const canCheck = await evalJs(`(() => {
      const targetNames = ['CANH-1', 'CANL-1', 'CANH-2', 'CANL-2'];
      const labels = Array.from(document.querySelectorAll('.x6-edge-label')).map(el => {
        const r = el.getBoundingClientRect();
        const edge = el.closest('.x6-edge');
        return {
          text: (el.textContent || '').trim(),
          edgeId: edge?.getAttribute('data-cell-id') ?? null,
          x: r.x, y: r.y, w: r.width, h: r.height,
          left: r.left, top: r.top, right: r.right, bottom: r.bottom,
        };
      });
      const canLabels = targetNames.map(name => labels.find(l => l.text === name) || { text: name, missing: true });
      const overlaps = [];
      for (let i = 0; i < canLabels.length; i++) {
        for (let j = i + 1; j < canLabels.length; j++) {
          const a = canLabels[i];
          const b = canLabels[j];
          if (a.missing || b.missing) continue;
          const overlapW = Math.min(a.right, b.right) - Math.max(a.left, b.left);
          const overlapH = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
          if (overlapW > 0 && overlapH > 0) {
            overlaps.push({
              a: a.text,
              b: b.text,
              overlapW: Number(overlapW.toFixed(2)),
              overlapH: Number(overlapH.toFixed(2)),
              overlapArea: Number((overlapW * overlapH).toFixed(2)),
              aRect: { left: +a.left.toFixed(1), top: +a.top.toFixed(1), right: +a.right.toFixed(1), bottom: +a.bottom.toFixed(1) },
              bRect: { left: +b.left.toFixed(1), top: +b.top.toFixed(1), right: +b.right.toFixed(1), bottom: +b.bottom.toFixed(1) },
            });
          }
        }
      }
      // Also check min pairwise gap for reporting
      const gaps = [];
      for (let i = 0; i < canLabels.length; i++) {
        for (let j = i + 1; j < canLabels.length; j++) {
          const a = canLabels[i];
          const b = canLabels[j];
          if (a.missing || b.missing) continue;
          const dx = Math.max(0, Math.max(a.left, b.left) - Math.min(a.right, b.right));
          const dy = Math.max(0, Math.max(a.top, b.top) - Math.min(a.bottom, b.bottom));
          gaps.push({ a: a.text, b: b.text, dx: +dx.toFixed(1), dy: +dy.toFixed(1) });
        }
      }
      return { totalEdgeLabels: labels.length, canLabels, overlaps, gaps };
    })()`)
    console.log('Step 4 CAN label check:', JSON.stringify(canCheck, null, 2))

    const missingCan = canCheck.canLabels.filter((l) => l.missing)
    if (missingCan.length > 0) {
      throw new Error(`Missing CAN labels: ${JSON.stringify(missingCan)}`)
    }
    if (canCheck.overlaps.length > 0) {
      console.error('CAN label overlaps detected:', JSON.stringify(canCheck.overlaps, null, 2))
      process.exitCode = 1
    }

    console.log('Console errors:', consoleErrors.length, consoleErrors)
    console.log('Page errors:', pageErrors.length, pageErrors)
    if (consoleErrors.length > 0 || pageErrors.length > 0) {
      process.exitCode = 1
    }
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

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
