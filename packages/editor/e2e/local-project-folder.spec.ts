import { expect, test } from '@playwright/test'

test.describe('local project folder staging', () => {
  test('saves project files to a local folder and reopens them', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))

    await page.addInitScript(() => {
      const files: Record<string, string> = {}
      const symbolFiles: Record<string, string> = {}
      const writes: Array<{ path: string; content: string }> = []

      const makeDirectory = (name: string, target: Record<string, string>, prefix = '') => ({
        kind: 'directory',
        name,
        values: async function* () {
          for (const fileName of Object.keys(target)) {
            yield { kind: 'file', name: fileName }
          }
        },
        getFileHandle: async (fileName: string, options?: { create?: boolean }) => {
          if (!(fileName in target) && !options?.create) {
            throw new DOMException('Not found', 'NotFoundError')
          }
          return {
            kind: 'file',
            name: fileName,
            getFile: async () => ({ text: async () => target[fileName] }),
            createWritable: async () => {
              let content = ''
              return {
                write: async (value: string) => {
                  content = value
                },
                close: async () => {
                  target[fileName] = content
                  writes.push({ path: `${prefix}${fileName}`, content })
                },
                abort: async () => {},
              }
            },
          }
        },
        getDirectoryHandle: async (directoryName: string) => {
          if (directoryName === 'symbols') return makeDirectory('symbols', symbolFiles, 'symbols/')
          throw new DOMException('Not found', 'NotFoundError')
        },
        queryPermission: async () => 'granted',
        requestPermission: async () => 'granted',
      })

      const directory = makeDirectory('elecanvs-local', files)
      Object.defineProperty(window, 'showDirectoryPicker', {
        configurable: true,
        value: async () => directory,
      })
      Object.defineProperty(window, '__localFolderWrites', {
        configurable: true,
        value: writes,
      })
    })

    await page.goto('/')
    await expect(page.locator('.canvas-host .x6-node')).not.toHaveCount(0)
    await page.locator('.tab-btn', { hasText: '导入导出' }).click()
    await expect(page.getByTestId('open-local-folder-btn')).toBeVisible()
    await expect(page.getByTestId('save-local-folder-btn')).toBeVisible()

    await page.getByTestId('save-local-folder-btn').click()
    await expect(page.locator('.statusbar')).toContainText('已保存到本地文件夹：elecanvs-local')
    await expect(page.getByTestId('local-project-dir')).toContainText('elecanvs-local')

    const writes = await page.evaluate(
      () =>
        (
          window as unknown as {
            __localFolderWrites: Array<{ path: string; content: string }>
          }
        ).__localFolderWrites,
    )
    expect(writes.map((entry) => entry.path)).toEqual(['project.elecanvs', 'document.json'])
    expect(JSON.parse(writes[0].content).format).toBe('elecanvs-project')
    expect(JSON.parse(writes[1].content).devices.length).toBeGreaterThan(0)

    await page.getByTestId('open-local-folder-btn').click()
    await expect(page.locator('.statusbar')).toContainText('已打开本地文件夹：elecanvs-local')
    await expect(page.locator('.statusbar')).toContainText('project.elecanvs')
    expect(errors).toEqual([])
  })
})
