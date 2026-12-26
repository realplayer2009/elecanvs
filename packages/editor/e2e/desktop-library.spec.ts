import { expect, test, type Page, type Route } from '@playwright/test'
import { SAMPLE_10KV_SECONDARY, SAMPLE_CABINET_WIRING, createProjectPackage } from '@elecanvs/ir'

interface LibraryEntry {
  folder: string
  title: string
  documentId?: string
  projectId?: string
  deviceCount?: number
  wireCount?: number
  updatedAt: string
  text: string
}

const ROOT = '/Users/ana/Documents/Elecanvs'

function packageText(document: typeof SAMPLE_10KV_SECONDARY, name: string, id: string): string {
  return JSON.stringify(
    createProjectPackage({
      document,
      name,
      appVersion: '0.8.0',
      id,
      createdAt: '2026-12-26T10:00:00.000Z',
      updatedAt: '2026-12-26T10:00:00.000Z',
    }),
  )
}

async function installFakeLibrary(page: Page) {
  const entries = new Map<string, LibraryEntry>()
  const savedBodies: Array<Record<string, unknown>> = []
  let listCalls = 0

  const seed: LibraryEntry = {
    folder: '10kV 馈线图纸',
    title: '10kV 馈线图纸',
    documentId: SAMPLE_10KV_SECONDARY.id,
    projectId: 'proj-library-1',
    deviceCount: SAMPLE_10KV_SECONDARY.devices.length,
    wireCount: SAMPLE_10KV_SECONDARY.wires.length,
    updatedAt: '2026-12-26T10:00:00.000Z',
    text: packageText(SAMPLE_10KV_SECONDARY, '10kV 馈线图纸', 'proj-library-1'),
  }
  entries.set(seed.folder, seed)

  const toMeta = (entry: LibraryEntry) => ({
    folder: entry.folder,
    title: entry.title,
    documentId: entry.documentId,
    projectId: entry.projectId,
    deviceCount: entry.deviceCount,
    wireCount: entry.wireCount,
    updatedAt: entry.updatedAt,
  })

  const handler = async (route: Route) => {
    const request = route.request()
    const pathname = new URL(request.url()).pathname
    if (request.method() === 'GET' && pathname === '/api/projects') {
      listCalls += 1
      return route.fulfill({
        json: { ok: true, root: ROOT, projects: [...entries.values()].map(toMeta) },
      })
    }
    if (request.method() === 'POST' && pathname === '/api/projects/open') {
      const body = JSON.parse(request.postData() ?? '{}') as { folder?: string }
      const entry = body.folder ? entries.get(body.folder) : undefined
      if (!entry) return route.fulfill({ status: 404, json: { ok: false, error: 'NOT_FOUND' } })
      return route.fulfill({
        json: {
          ok: true,
          folder: entry.folder,
          source: { kind: 'project', fileName: 'project.elecanvs', text: entry.text },
        },
      })
    }
    if (request.method() === 'POST' && pathname === '/api/projects/save') {
      const body = JSON.parse(request.postData() ?? '{}') as {
        folder?: string
        identity: { documentId: string; projectId?: string }
        files: Array<{ path: string; content: string }>
      }
      savedBodies.push(body)
      const projectFile = body.files.find((file) => file.path === 'project.elecanvs')
      const parsed = projectFile ? JSON.parse(projectFile.content) : { document: {}, manifest: {} }
      let folder = body.folder
      let created = false
      if (!folder) {
        created = true
        folder = '新建图纸'
        let suffix = 2
        while (entries.has(folder)) folder = `新建图纸-${suffix++}`
      }
      entries.set(folder, {
        folder,
        title: parsed.manifest?.name ?? folder,
        documentId: body.identity.documentId,
        projectId: body.identity.projectId,
        deviceCount: parsed.document?.devices?.length,
        wireCount: parsed.document?.wires?.length,
        updatedAt: new Date().toISOString(),
        text: projectFile?.content ?? '{}',
      })
      return route.fulfill({
        json: {
          ok: true,
          folder,
          created,
          writtenPaths: body.files.map((file) => file.path),
          savedAt: new Date().toISOString(),
        },
      })
    }
    return route.fallback()
  }

  await page.addInitScript(() => {
    ;(window as unknown as { __ELECANVS_DESKTOP_LIBRARY__?: boolean }).__ELECANVS_DESKTOP_LIBRARY__ = true
  })
  await page.route('**/api/projects**', handler)
  return { entries, savedBodies, listCalls: () => listCalls }
}

test('desktop library lists Documents drawings, opens one and saves in place', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  const library = await installFakeLibrary(page)

  await page.goto('/')
  await expect(page.locator('.canvas-host .x6-node')).not.toHaveCount(0)
  await page.locator('.tab-btn', { hasText: '导入导出' }).click()

  await expect(page.getByTestId('desktop-library-box')).toBeVisible()
  await expect(page.getByTestId('desktop-library-root')).toContainText(ROOT)
  const openButton = page.getByTestId('open-desktop-project-10kV 馈线图纸')
  await expect(openButton).toBeVisible()
  // Browser-folder staging is hidden when the desktop library is present.
  await expect(page.getByTestId('open-local-folder-btn')).toHaveCount(0)

  await openButton.click()
  await expect(page.locator('.statusbar')).toContainText('已打开文档图纸：10kV 馈线图纸')
  await expect(page.locator('.canvas-host .x6-node').first()).toBeVisible()

  // Quick save writes back to the folder that was opened, not a new timestamped copy.
  await page.getByTestId('topbar-quick-save-btn').click()
  await expect(page.locator('.statusbar')).toContainText('已保存到 10kV 馈线图纸（已覆盖当前图纸）')
  expect(library.savedBodies).toHaveLength(1)
  const first = library.savedBodies[0] as {
    folder?: string
    identity: { documentId: string; projectId?: string }
    files: Array<{ path: string }>
  }
  expect(first.folder).toBe('10kV 馈线图纸')
  expect(first.identity.documentId).toBe(SAMPLE_10KV_SECONDARY.id)
  expect(first.files.map((file) => file.path)).toContain('project.elecanvs')
  expect(first.files.map((file) => file.path)).toContain('document.json')
  expect(library.entries.size).toBe(1)

  await page.getByTestId('topbar-quick-save-btn').click()
  await expect(page.locator('.statusbar')).toContainText('已保存到 10kV 馈线图纸（已覆盖当前图纸）')
  expect(library.savedBodies).toHaveLength(2)
  expect((library.savedBodies[1] as { folder?: string }).folder).toBe('10kV 馈线图纸')
  expect(library.entries.size).toBe(1)
  expect(errors).toEqual([])
})

test('a drawing without a folder is created once and then overwritten on later saves', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  const library = await installFakeLibrary(page)

  await page.goto('/')
  await expect(page.locator('.canvas-host .x6-node')).not.toHaveCount(0)

  // The sample is a fresh drawing: the first save creates its own folder.
  await page.getByTestId('topbar-quick-save-btn').click()
  await expect(page.locator('.statusbar')).toContainText('已保存到文档图纸库：新建图纸')
  expect(library.savedBodies).toHaveLength(1)
  expect((library.savedBodies[0] as { folder?: string }).folder).toBeUndefined()
  expect(library.entries.get('新建图纸')?.documentId).toBe(SAMPLE_CABINET_WIRING.id)
  expect(library.entries.size).toBe(2)

  // The second save reuses that folder instead of creating another drawing.
  await page.getByTestId('topbar-quick-save-btn').click()
  await expect(page.locator('.statusbar')).toContainText('已保存到 新建图纸（已覆盖当前图纸）')
  expect(library.savedBodies).toHaveLength(2)
  expect((library.savedBodies[1] as { folder?: string }).folder).toBe('新建图纸')
  expect(library.entries.size).toBe(2)

  // Switching drawing clears the binding, so the next save starts a new folder again.
  await page.locator('.sample-select').selectOption('10kv')
  await expect(page.locator('.statusbar')).toContainText('已加载示例')
  await page.getByTestId('topbar-quick-save-btn').click()
  await expect(page.locator('.statusbar')).toContainText('已保存到文档图纸库：新建图纸-2')
  expect((library.savedBodies[2] as { folder?: string }).folder).toBeUndefined()
  expect(library.entries.size).toBe(3)
  expect(errors).toEqual([])
})
