import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const outDir = '/Users/han24-m5air/gitw/elecanvs/docs/screenshots'
mkdirSync(outDir, { recursive: true })

const PREVIEW_PORT = 4198
const CDP_PORT = 9342
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function assert(cond, msg) {
  if (!cond) {
    throw new Error(`ASSERTION FAILED: ${msg}`)
  }
}

async function main() {
  const server = spawn(
    'pnpm',
    ['--filter', '@elecanvs/editor', 'preview', '--port', String(PREVIEW_PORT), '--strictPort'],
    {
      cwd: '/Users/han24-m5air/gitw/elecanvs',
      stdio: 'pipe',
      detached: true,
    },
  )
  const userDataDir = '/tmp/elecanvs-sheets-profile'
  mkdirSync(userDataDir, { recursive: true })
  const chrome = spawn(
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      `--user-data-dir=${userDataDir}`,
      `--remote-debugging-port=${CDP_PORT}`,
      '--window-size=1440,900',
      'about:blank',
    ],
    { stdio: 'pipe', detached: true },
  )

  let ws
  try {
    // Wait for preview server to respond
    let serverReady = false
    for (let i = 0; i < 30; i++) {
      try {
        const res = await fetch(`http://127.0.0.1:${PREVIEW_PORT}/`)
        if (res.ok) {
          serverReady = true
          break
        }
      } catch {}
      await sleep(250)
    }
    if (!serverReady) throw new Error(`Preview server did not become ready on port ${PREVIEW_PORT}`)

    let tabs = null
    for (let i = 0; i < 30; i++) {
      try {
        const tabsRes = await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)
        if (tabsRes.ok) {
          tabs = await tabsRes.json()
          if (tabs.length > 0) break
        }
      } catch {}
      await sleep(250)
    }
    if (!tabs) throw new Error(`Chrome CDP did not become ready on port ${CDP_PORT}`)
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
      await sleep(60)
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 })
      await sleep(60)
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 })
      await sleep(300)
    }

    const mouseDblClick = async (x, y) => {
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, buttons: 0 })
      await sleep(50)
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 })
      await sleep(40)
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 })
      await sleep(60)
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 2 })
      await sleep(40)
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 2 })
      await sleep(350)
    }

    const pressEnter = async () => {
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 })
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 })
      await sleep(300)
    }

    const screenshot = async (filename) => {
      const shot = await send('Page.captureScreenshot', { format: 'png' })
      const fullPath = join(outDir, filename)
      writeFileSync(fullPath, Buffer.from(shot.data, 'base64'))
      console.log('Saved screenshot:', fullPath)
    }

    const readSheets = () =>
      evalJs(`(() => {
        const tabs = Array.from(document.querySelectorAll('.sheet-bar .sheet-tab')).map((el) => ({
          id: el.querySelector('.sheet-id')?.textContent?.trim() ?? '',
          folio: el.querySelector('.sheet-folio')?.textContent?.trim() ?? '',
          name: el.querySelector('.sheet-name')?.textContent?.trim() ?? '',
          count: el.querySelector('.sheet-count')?.textContent?.trim() ?? '',
          text: (el.textContent || '').trim(),
          active: el.classList.contains('active'),
          hasCloseBtn: Boolean(el.querySelector('.sheet-close-btn')),
        }));
        const minimap = document.querySelector('.minimap-box')?.getBoundingClientRect();
        const sheetBar = document.querySelector('.sheet-bar')?.getBoundingClientRect();
        return {
          tabs,
          activeId: tabs.find((t) => t.active)?.id ?? null,
          sampleValue: document.querySelector('.toolbar-select')?.value ?? null,
          emptyHint: document.querySelector('.empty-sheet-hint')?.textContent?.trim() ?? null,
          incomingPills: Array.from(document.querySelectorAll('.pill.ref-incoming')).map((el) => ({
            text: (el.textContent || '').trim(),
            btnText: el.querySelector('button')?.textContent?.trim() ?? null,
          })),
          statusText: document.querySelector('.statusbar')?.textContent?.trim() ?? '',
          hasJumpBtn: Array.from(document.querySelectorAll('.inspector button')).some((b) =>
            (b.textContent || '').includes('跳转到目标图纸') && !b.disabled
          ),
          jumpBtnText: Array.from(document.querySelectorAll('.inspector button')).find((b) =>
            (b.textContent || '').includes('跳转到目标图纸')
          )?.textContent?.trim() ?? null,
          activeInspectorTab: document.querySelector('.tab-btn.active')?.textContent?.trim() ?? '',
          minimapRect: minimap ? { left: minimap.left, top: minimap.top, right: minimap.right, bottom: minimap.bottom, width: minimap.width, height: minimap.height } : null,
          sheetBarRect: sheetBar ? { left: sheetBar.left, top: sheetBar.top, right: sheetBar.right, bottom: sheetBar.bottom, width: sheetBar.width, height: sheetBar.height } : null,
        };
      })()`)

    const getRef1Center = () =>
      evalJs(`(() => {
        const node = document.querySelector('.x6-node[data-cell-id="ref1"]');
        if (!node) return null;
        const r = node.getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2, width: r.width, height: r.height, left: r.left, top: r.top, right: r.right, bottom: r.bottom };
      })()`)

    await send('Page.enable')
    await send('Runtime.enable')
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
    await send('Page.navigate', { url: `http://127.0.0.1:${PREVIEW_PORT}/` })
    await sleep(1800)

    // Ensure ref1 and graph fit cleanly
    const s1Init = await readSheets()
    console.log('[1] Initial S1 state:', JSON.stringify(s1Init, null, 2))
    assert(s1Init.sampleValue === 'cabinet', `Expected default sample 'cabinet', got '${s1Init.sampleValue}'`)
    assert(s1Init.tabs.length === 2, `Expected 2 sheet tabs initially, got ${s1Init.tabs.length}`)
    assert(
      s1Init.tabs[0].id === 'S1' && s1Init.tabs[0].name === '柜内接线图' && s1Init.tabs[0].count === '11' && s1Init.tabs[0].active,
      `Unexpected S1 tab: ${JSON.stringify(s1Init.tabs[0])}`,
    )
    assert(
      s1Init.tabs[1].id === 'S2' && s1Init.tabs[1].name === '风机回路' && s1Init.tabs[1].count === '0' && !s1Init.tabs[1].active,
      `Unexpected S2 tab: ${JSON.stringify(s1Init.tabs[1])}`,
    )
    assert(s1Init.minimapRect && s1Init.sheetBarRect, 'Missing minimap or sheetBar rect')
    assert(
      s1Init.minimapRect.bottom <= s1Init.sheetBarRect.top + 0.5,
      `MiniMap overlaps .sheet-bar! minimap.bottom=${s1Init.minimapRect.bottom}, sheetBar.top=${s1Init.sheetBarRect.top}`,
    )
    console.log(`PASS [1]: 2 tabs S1(柜内接线图/11) & S2(风机回路/0), MiniMap bottom (${s1Init.minimapRect.bottom.toFixed(1)}) <= sheet-bar top (${s1Init.sheetBarRect.top.toFixed(1)})`)

    await screenshot('elecanvs-sheets-s1.png')

    // 2. Property panel navigation: click ref1 -> click 跳转到目标图纸
    const ref1Rect = await getRef1Center()
    console.log('[2] ref1 rect:', JSON.stringify(ref1Rect))
    assert(ref1Rect && ref1Rect.width > 0 && ref1Rect.height > 0, 'ref1 node not found on S1 canvas')

    await mouseClick(ref1Rect.x, ref1Rect.y)
    await sleep(300)

    const afterRef1Click = await readSheets()
    console.log('[2a] After clicking ref1:', JSON.stringify({ activeInspectorTab: afterRef1Click.activeInspectorTab, hasJumpBtn: afterRef1Click.hasJumpBtn, jumpBtnText: afterRef1Click.jumpBtnText }))
    assert(afterRef1Click.activeInspectorTab.includes('属性'), `Expected 属性 tab active, got '${afterRef1Click.activeInspectorTab}'`)
    assert(afterRef1Click.hasJumpBtn, `Expected '跳转到目标图纸' button in inspector, got jumpBtnText=${afterRef1Click.jumpBtnText}`)

    await evalJs(`(() => {
      const btn = Array.from(document.querySelectorAll('.inspector button')).find((b) =>
        (b.textContent || '').includes('跳转到目标图纸')
      );
      if (!btn) throw new Error('Jump button not found');
      btn.click();
    })()`)
    await sleep(500)

    const s2State = await readSheets()
    console.log('[2b] After jumping to S2:', JSON.stringify({ activeId: s2State.activeId, emptyHint: s2State.emptyHint, incomingPills: s2State.incomingPills, statusText: s2State.statusText }))
    assert(s2State.activeId === 'S2', `Expected active sheet 'S2', got '${s2State.activeId}'`)
    assert(Boolean(s2State.emptyHint), 'Expected .empty-sheet-hint to be visible on empty S2')
    assert(
      s2State.incomingPills.some((p) => p.text.includes('来自 S1') && (p.btnText || '').includes('返回 S1')),
      `Expected .pill.ref-incoming with '来自 S1' and '返回 S1', got ${JSON.stringify(s2State.incomingPills)}`,
    )
    console.log('PASS [2]: Inspector jump button switched S1 -> S2 with empty hint and incoming ref pill')

    await screenshot('elecanvs-sheets-s2.png')

    // 3. Add symbol on empty S2
    const pickedSym = await evalJs(`(() => {
      const cards = Array.from(document.querySelectorAll('.symbol-card'));
      if (cards.length === 0) throw new Error('No .symbol-card elements found');
      const preferred = cards.find((c) => /接触器|断路器|线圈/.test(c.textContent || '')) ?? cards[0];
      preferred.scrollIntoView({ block: 'center' });
      preferred.click();
      return (preferred.textContent || '').trim();
    })()`)
    await sleep(500)

    const s2AfterAdd = await readSheets()
    console.log('[3] After adding symbol:', JSON.stringify({ pickedSym, tabs: s2AfterAdd.tabs, emptyHint: s2AfterAdd.emptyHint }))
    const s1Tab3 = s2AfterAdd.tabs.find((t) => t.id === 'S1')
    const s2Tab3 = s2AfterAdd.tabs.find((t) => t.id === 'S2')
    assert(s2Tab3?.count === '1', `Expected S2 count '1', got '${s2Tab3?.count}'`)
    assert(!s2AfterAdd.emptyHint, `Expected .empty-sheet-hint to disappear, still saw: '${s2AfterAdd.emptyHint}'`)
    assert(s1Tab3?.count === '11', `Expected S1 count still '11', got '${s1Tab3?.count}'`)
    console.log(`PASS [3]: Added '${pickedSym}' to S2 -> S2 count=1, empty hint gone, S1 count=11`)

    // 4. Double-click S2 tab to rename -> 风机主回路 + Enter
    const s2TabRect = await evalJs(`(() => {
      const tab = Array.from(document.querySelectorAll('.sheet-bar .sheet-tab')).find(
        (el) => el.querySelector('.sheet-id')?.textContent?.trim() === 'S2'
      );
      if (!tab) return null;
      const r = tab.getBoundingClientRect();
      return { x: r.x + r.width / 2 - 6, y: r.y + r.height / 2, w: r.width, h: r.height };
    })()`)
    assert(s2TabRect, 'S2 tab rect not found')
    await mouseDblClick(s2TabRect.x, s2TabRect.y)
    await sleep(200)

    const renameInputPresent = await evalJs(`(() => {
      const inp = document.querySelector('.sheet-rename-input');
      if (!inp) return false;
      inp.focus();
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(inp, '风机主回路');
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`)
    assert(renameInputPresent, 'Expected .sheet-rename-input after double-clicking S2 tab')
    await pressEnter()
    await sleep(300)

    const s2AfterRename = await readSheets()
    const s2Tab4 = s2AfterRename.tabs.find((t) => t.id === 'S2')
    console.log('[4] After renaming S2:', JSON.stringify(s2Tab4))
    assert(s2Tab4?.text.includes('风机主回路'), `Expected S2 tab text to include '风机主回路', got '${s2Tab4?.text}'`)
    console.log('PASS [4]: Renamed S2 to 风机主回路 via double-click + Enter')

    // Screenshot S2 with added symbol & renamed tab
    await screenshot('elecanvs-sheets-s2-filled.png')

    // 5. Block deleting non-empty S2
    const closeS2Ok = await evalJs(`(() => {
      const tab = Array.from(document.querySelectorAll('.sheet-bar .sheet-tab')).find(
        (el) => el.querySelector('.sheet-id')?.textContent?.trim() === 'S2'
      );
      const btn = tab?.querySelector('.sheet-close-btn');
      if (!btn) return false;
      btn.click();
      return true;
    })()`)
    assert(closeS2Ok, 'Expected .sheet-close-btn on active S2 tab')
    await sleep(350)

    const s2AfterBlockedDel = await readSheets()
    console.log('[5] After attempting to delete non-empty S2:', JSON.stringify({ statusText: s2AfterBlockedDel.statusText, tabIds: s2AfterBlockedDel.tabs.map((t) => t.id) }))
    assert(s2AfterBlockedDel.statusText.includes('无法删除'), `Expected statusbar to include '无法删除', got '${s2AfterBlockedDel.statusText}'`)
    assert(s2AfterBlockedDel.tabs.some((t) => t.id === 'S2'), 'Expected S2 tab to still exist')
    console.log('PASS [5]: Deleting non-empty S2 was blocked with status message')

    // 6. Click incoming pill return button -> back to S1 with ref1 selected
    const clickedReturn = await evalJs(`(() => {
      const btn = document.querySelector('.pill.ref-incoming button.pill-action') || document.querySelector('.pill.ref-incoming button');
      if (!btn) return false;
      btn.click();
      return true;
    })()`)
    assert(clickedReturn, 'Expected return button inside .pill.ref-incoming')
    await sleep(500)

    const s1Returned = await readSheets()
    console.log('[6] After returning to S1:', JSON.stringify({ activeId: s1Returned.activeId, hasJumpBtn: s1Returned.hasJumpBtn, jumpBtnText: s1Returned.jumpBtnText, statusText: s1Returned.statusText }))
    assert(s1Returned.activeId === 'S1', `Expected active sheet 'S1', got '${s1Returned.activeId}'`)
    assert(s1Returned.hasJumpBtn, 'Expected ref1 to remain selected with 跳转到目标图纸 visible in inspector')
    console.log('PASS [6]: Returned to S1 with ref1 selected')

    // 7. Canvas double-click ref1 -> jumps back to S2
    const ref1RectAgain = await getRef1Center()
    assert(ref1RectAgain && ref1RectAgain.width > 0, 'ref1 node not found on S1 canvas after return')
    await mouseDblClick(ref1RectAgain.x, ref1RectAgain.y)
    await sleep(450)

    const s2DblClick = await readSheets()
    console.log('[7] After double-clicking ref1 on canvas:', JSON.stringify({ activeId: s2DblClick.activeId, statusText: s2DblClick.statusText }))
    assert(s2DblClick.activeId === 'S2', `Expected active sheet 'S2' after dblclick on ref1, got '${s2DblClick.activeId}'`)
    console.log('PASS [7]: Canvas double-click on ref1 jumped to S2')

    // 8. Add new empty sheet S3 and delete it
    await evalJs(`document.querySelector('.sheet-add-btn')?.click()`)
    await sleep(400)

    const s3Added = await readSheets()
    console.log('[8a] After clicking .sheet-add-btn:', JSON.stringify({ activeId: s3Added.activeId, tabs: s3Added.tabs.map((t) => ({ id: t.id, count: t.count, active: t.active })) }))
    assert(s3Added.tabs.length === 3, `Expected 3 tabs after add, got ${s3Added.tabs.length}`)
    assert(s3Added.activeId === 'S3', `Expected active tab 'S3', got '${s3Added.activeId}'`)

    const closedS3 = await evalJs(`(() => {
      const tab = Array.from(document.querySelectorAll('.sheet-bar .sheet-tab')).find(
        (el) => el.querySelector('.sheet-id')?.textContent?.trim() === 'S3'
      );
      const btn = tab?.querySelector('.sheet-close-btn');
      if (!btn) return false;
      btn.click();
      return true;
    })()`)
    assert(closedS3, 'Expected .sheet-close-btn on active S3 tab')
    await sleep(400)

    const s3Deleted = await readSheets()
    console.log('[8b] After deleting S3:', JSON.stringify({ activeId: s3Deleted.activeId, tabs: s3Deleted.tabs.map((t) => t.id), statusText: s3Deleted.statusText }))
    assert(s3Deleted.tabs.length === 2, `Expected 2 tabs after deleting S3, got ${s3Deleted.tabs.length}`)
    assert(!s3Deleted.tabs.some((t) => t.id === 'S3'), 'S3 should be removed')
    console.log('PASS [8]: Added S3 and deleted empty S3 back to 2 tabs')

    // Final error check
    console.log('Console errors:', consoleErrors.length, consoleErrors)
    console.log('Page errors:', pageErrors.length, pageErrors)
    assert(consoleErrors.length === 0, `Expected 0 console errors, got ${consoleErrors.length}: ${JSON.stringify(consoleErrors)}`)
    assert(pageErrors.length === 0, `Expected 0 page errors, got ${pageErrors.length}: ${JSON.stringify(pageErrors)}`)

    console.log('ALL SHEET VERIFICATION CHECKS PASSED!')
  } finally {
    try { ws?.close() } catch {}
    try {
      process.kill(-chrome.pid, 'SIGKILL')
    } catch {
      try { chrome.kill('SIGKILL') } catch {}
    }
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
