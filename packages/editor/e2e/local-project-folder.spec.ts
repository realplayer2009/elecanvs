import { expect, test, type Page } from '@playwright/test'
import { SAMPLE_10KV_SECONDARY } from '@elecanvs/ir'

async function installFakeDirectory(page: Page) {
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
      removeEntry: async (entryName: string) => {
        if (entryName in target) {
          delete target[entryName]
          return
        }
        if (entryName === 'symbols') {
          for (const key of Object.keys(symbolFiles)) delete symbolFiles[key]
          return
        }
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
    Object.defineProperty(window, '__localFolderFiles', {
      configurable: true,
      value: files,
    })
  })
}

async function readFakeFolder(page: Page): Promise<Record<string, string>> {
  return page.evaluate(
    () => (window as unknown as { __localFolderFiles: Record<string, string> }).__localFolderFiles,
  )
}

async function readFakeWriteCount(page: Page): Promise<number> {
  return page.evaluate(
    () => (window as unknown as { __localFolderWrites: unknown[] }).__localFolderWrites.length,
  )
}

async function stubDirectoryPickerToCancel(page: Page) {
  await page.evaluate(() => {
    const state = window as unknown as { __pickerCalls?: number }
    state.__pickerCalls = 0
    Object.defineProperty(window, 'showDirectoryPicker', {
      configurable: true,
      value: async () => {
        state.__pickerCalls = (state.__pickerCalls ?? 0) + 1
        return null
      },
    })
  })
}

test.describe('local project folder staging', () => {
  test('saves project files to a local folder and reopens them', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await installFakeDirectory(page)

    await page.goto('/')
    await expect(page.locator('.canvas-host .x6-node')).not.toHaveCount(0)
    await page.locator('.tab-btn', { hasText: '导入导出' }).click()
    await expect(page.getByTestId('open-local-folder-btn')).toBeVisible()
    await expect(page.getByTestId('save-local-folder-btn')).toBeVisible()

    await page.getByTestId('save-local-folder-btn').click()
    await expect(page.locator('.statusbar')).toContainText('已保存到本地文件夹：elecanvs-local')
    await expect(page.getByTestId('local-project-dir')).toContainText('elecanvs-local')

    const files = await readFakeFolder(page)
    expect(Object.keys(files).sort()).toEqual(['document.json', 'project.elecanvs'])
    expect(JSON.parse(files['project.elecanvs']).format).toBe('elecanvs-project')
    expect(JSON.parse(files['project.elecanvs']).document.devices.length).toBeGreaterThan(0)

    // Saving again overwrites the same files in place instead of creating timestamped copies.
    await page.getByTestId('save-local-folder-btn').click()
    await expect(page.locator('.statusbar')).toContainText('已保存到本地文件夹：elecanvs-local')
    const savedTwice = await readFakeFolder(page)
    const projectFiles = Object.keys(savedTwice).filter((name) => name.endsWith('.elecanvs'))
    expect(projectFiles).toEqual(['project.elecanvs'])
    expect(savedTwice['document.json']).toBe(files['document.json'])

    await page.getByTestId('open-local-folder-btn').click()
    await expect(page.locator('.statusbar')).toContainText('已打开本地文件夹：elecanvs-local')
    await expect(page.locator('.statusbar')).toContainText('project.elecanvs')
    expect(errors).toEqual([])
  })

  test('does not overwrite the bound folder after switching to another project', async ({
    page,
  }) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await installFakeDirectory(page)

    await page.goto('/')
    await expect(page.locator('.canvas-host .x6-node')).not.toHaveCount(0)
    await page.locator('.tab-btn', { hasText: '导入导出' }).click()
    await page.getByTestId('save-local-folder-btn').click()
    await expect(page.locator('.statusbar')).toContainText('已保存到本地文件夹：elecanvs-local')
    const before = await readFakeFolder(page)
    expect(Object.keys(before).filter((name) => name.endsWith('.elecanvs'))).toHaveLength(1)

    await page.locator('.sample-select').selectOption('10kv')
    await expect(page.locator('.statusbar')).toContainText('已加载示例')
    await expect(page.getByTestId('local-project-dir')).toHaveCount(0)
    const writesBefore = await readFakeWriteCount(page)
    await stubDirectoryPickerToCancel(page)
    await page.locator('.tab-btn', { hasText: '导入导出' }).click()
    await page.getByTestId('save-local-folder-btn').click()
    await expect
      .poll(() =>
        page.evaluate(() => (window as unknown as { __pickerCalls?: number }).__pickerCalls ?? 0),
      )
      .toBe(1)
    await expect(page.getByTestId('local-project-dir')).toHaveCount(0)

    const after = await readFakeFolder(page)
    expect(after).toEqual(before)
    expect(await readFakeWriteCount(page)).toBe(writesBefore)
    expect(errors).toEqual([])
  })

  test('clears the bound folder when importing another document', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await installFakeDirectory(page)

    await page.goto('/')
    await expect(page.locator('.canvas-host .x6-node')).not.toHaveCount(0)
    await page.locator('.tab-btn', { hasText: '导入导出' }).click()
    await page.getByTestId('save-local-folder-btn').click()
    await expect(page.locator('.statusbar')).toContainText('已保存到本地文件夹：elecanvs-local')
    const before = await readFakeFolder(page)
    const writesBefore = await readFakeWriteCount(page)

    await page.locator('input[type="file"][accept*=".qet"]').setInputFiles({
      name: 'other-project.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(SAMPLE_10KV_SECONDARY)),
    })
    await expect(page.locator('.statusbar')).toContainText('已导入图纸')
    await expect(page.getByTestId('local-project-dir')).toHaveCount(0)

    await stubDirectoryPickerToCancel(page)
    await page.getByTestId('save-local-folder-btn').click()
    await expect
      .poll(() =>
        page.evaluate(() => (window as unknown as { __pickerCalls?: number }).__pickerCalls ?? 0),
      )
      .toBe(1)
    expect(await readFakeFolder(page)).toEqual(before)
    expect(await readFakeWriteCount(page)).toBe(writesBefore)
    expect(errors).toEqual([])
  })
})
