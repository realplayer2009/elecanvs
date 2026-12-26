import { expect, test } from '@playwright/test'
import { SAMPLE_CABINET_WIRING, createProjectPackage } from '@elecanvs/ir'

test.use({ launchOptions: { args: ['--disable-features=LocalNetworkAccessChecks'] } })

type HostLogEntry = {
  type: string
  requestId?: string
  operation?: string
  pickerCalls: number
  directoryName?: string
}

declare global {
  interface Window {
    __hostLog?: HostLogEntry[]
    __hostFiles?: Record<string, string>
  }
}

test('cross-origin host opens and saves a local project without sending directory handles', async ({
  page,
}) => {
  const pkg = createProjectPackage({
    document: SAMPLE_CABINET_WIRING,
    name: 'Host E2E project',
    appVersion: '0.3.0',
    id: 'project-host-e2e',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  })
  const hostOrigin = 'http://localhost:4173'
  const editorOrigin = 'http://127.0.0.1:4173'
  const html = `<!doctype html>
<html>
  <body>
    <iframe id="editor" src="${editorOrigin}/?hostOrigin=${encodeURIComponent(hostOrigin)}" style="width:1200px;height:800px"></iframe>
    <script>
      const pkg = ${JSON.stringify(pkg).replace(/</g, '\\u003c')}
      const files = { 'project.elecanvs': JSON.stringify(pkg) }
      let selectedDirectory = null
      let pickerCalls = 0
      window.__hostFiles = files
      window.__hostLog = []
      const notFound = () => Object.assign(new Error('not found'), { name: 'NotFoundError' })
      const makeDirectory = (prefix = '') => ({
        kind: 'directory',
        name: prefix ? prefix.split('/').at(-1) : 'host-folder',
        values: async function* () {
          for (const name of Object.keys(files)) {
            if (!name.includes('/') || name.startsWith(prefix + '/')) yield { name: name.split('/').at(-1), kind: 'file' }
          }
        },
        getFileHandle: async (name, options = {}) => {
          if (!(name in files) && !options.create) throw notFound()
          return {
            kind: 'file',
            name,
            getFile: async () => ({ text: async () => files[name] ?? '' }),
            createWritable: async () => {
              let content = ''
              return {
                write: async (value) => { content = value },
                close: async () => { files[name] = content },
                abort: async () => {},
              }
            },
          }
        },
        getDirectoryHandle: async (name, options = {}) => makeDirectory(prefix ? prefix + '/' + name : name),
        removeEntry: async (name) => { delete files[prefix ? prefix + '/' + name : name] },
        queryPermission: async () => 'granted',
        requestPermission: async () => 'granted',
      })
      window.showDirectoryPicker = async () => {
        pickerCalls += 1
        selectedDirectory = makeDirectory()
        return selectedDirectory
      }
      let helloTimer = null
      document.getElementById('editor').addEventListener('load', (event) => {
        const frame = event.currentTarget
        const sendHello = () => frame.contentWindow.postMessage({
          source: 'dsh-elecanvs-host',
          type: 'hello',
          sessionId: 'host-e2e-session',
          documentId: pkg.document.id,
          revision: 0,
          allowedOrigin: '${editorOrigin}',
        }, '${editorOrigin}')
        sendHello()
        helloTimer = setInterval(sendHello, 200)
      })
      window.addEventListener('message', async (event) => {
        const data = event.data
        if (event.origin !== '${editorOrigin}' || event.source !== document.getElementById('editor').contentWindow) return
        if (data?.source === 'dsh-elecanvs-editor' && data.type === 'ready') {
          clearInterval(helloTimer)
          return
        }
        if (!data || data.source !== 'dsh-elecanvs-editor' || data.type !== 'local_project_request') return
        const payload = data.payload ?? {}
        const reply = (type, body) => event.source.postMessage({
          source: 'dsh-elecanvs-host',
          type,
          requestId: data.requestId,
          sessionId: data.sessionId,
          payload: body,
        }, event.origin)
        try {
          if (!selectedDirectory) await window.showDirectoryPicker()
          window.__hostLog.push({ type: data.type, requestId: data.requestId, operation: payload.operation, pickerCalls })
          if (payload.operation === 'open') {
            await reply('local_project_result', {
              operation: 'open',
              directoryName: 'host-folder',
              source: { kind: 'project', fileName: 'project.elecanvs', text: files['project.elecanvs'] },
            })
            return
          }
          if (payload.operation === 'save') {
            const identity = JSON.parse(files['project.elecanvs'] ?? '{}')
            if (payload.identity?.documentId !== identity.document?.id || payload.identity?.projectId !== identity.manifest?.id) {
              await reply('local_project_error', { operation: 'save', code: 'IDENTITY_CONFLICT', message: 'different project' })
              return
            }
            for (const file of payload.files ?? []) files[file.path] = file.content
            await reply('local_project_result', {
              operation: 'save',
              directoryName: 'host-folder',
              writtenPaths: (payload.files ?? []).map((file) => file.path),
            })
            return
          }
          if (payload.operation === 'clear') {
            selectedDirectory = null
            await reply('local_project_result', { operation: 'clear', directoryName: 'host-folder' })
          }
        } catch (error) {
          await reply('local_project_error', { operation: payload.operation, code: 'LOCAL_PROJECT_FAILED', message: String(error) })
        }
      })
    </script>
  </body>
</html>`

  await page.route(`${hostOrigin}/__host_test__`, (route) =>
    route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html }),
  )
  await page.goto(`${hostOrigin}/__host_test__`)
  const editor = page.frameLocator('#editor')
  await expect(editor.locator('.canvas-host .x6-node').first()).toBeVisible()
  expect(await page.evaluate(() => window.__hostFiles?.['project.elecanvs'])).toBe(
    JSON.stringify(pkg),
  )

  await editor.locator('.tab-btn', { hasText: '导入导出' }).click()
  await editor.locator('[data-testid="open-local-folder-btn"]').click()
  await page.waitForFunction(
    () => window.__hostLog?.some((entry) => entry.operation === 'open') ?? false,
  )
  await expect(editor.locator('.statusbar')).toContainText('已打开本地文件夹：')
  const originalProject = await page.evaluate(() => window.__hostFiles?.['project.elecanvs'])
  expect(
    await page.evaluate(
      () => window.__hostLog?.find((entry) => entry.operation === 'open')?.pickerCalls,
    ),
  ).toBe(1)

  const nodeCount = await editor.locator('.canvas-host .x6-node').count()
  await editor.locator('[data-testid="topbar-refresh-drawing-btn"]').click()
  await expect(editor.locator('.statusbar')).toContainText('图纸已刷新')
  expect(await editor.locator('.canvas-host .x6-node').count()).toBe(nodeCount)

  await editor.locator('[data-testid="topbar-quick-save-btn"]').click()
  await expect(editor.locator('.statusbar')).toContainText('已保存到本地文件夹：')
  await page.waitForFunction(
    () => window.__hostLog?.some((entry) => entry.operation === 'save') ?? false,
  )
  const savedFiles = await page.evaluate(() => window.__hostFiles ?? {})
  // Saving overwrites the opened project file in place; no timestamped copy is created.
  expect(Object.keys(savedFiles).filter((name) => name.endsWith('.elecanvs'))).toEqual([
    'project.elecanvs',
  ])
  expect(savedFiles['project.elecanvs']).not.toBe(originalProject)
  expect(JSON.parse(savedFiles['project.elecanvs']).document.id).toBe(SAMPLE_CABINET_WIRING.id)
  const saveEntry = await page.evaluate(() =>
    window.__hostLog?.find((entry) => entry.operation === 'save'),
  )
  expect(saveEntry?.pickerCalls).toBe(1)
})
