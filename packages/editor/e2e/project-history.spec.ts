import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'

const customSymbol = {
  id: 'test_sensor_project',
  name: '项目传感器',
  nameEn: 'Project Sensor',
  defaultTagPrefix: 'TPS',
  category: '自定义符号',
  domain: 'hybrid',
  standard: 'CUSTOM',
  width: 80,
  height: 60,
  accent: '#0f172a',
  svgBody: '<rect x="4" y="4" width="72" height="52" rx="4" fill="white" stroke="#0f172a"/>',
  ports: [{ id: 'A1', label: 'A1', side: 'left', offset: 0.5, electricalType: 'signal_io' }],
}

const projectDevices =
  '.canvas-host .x6-node[data-cell-id^="dev_test_sensor_project_"]:not([data-cell-id*="__label_"])'

test.describe('Sprint 7: project package (6.1) and version history (6.2)', () => {
  test('saves a .elecanvs project package and reopens it with custom symbols', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (err) => errors.push(err.message))
    await page.goto('/')
    await expect(page.locator('.canvas-host .x6-node')).not.toHaveCount(0)

    // Register a custom symbol through the palette importer and place one device.
    await page.locator('.palette-file-input').setInputFiles({
      name: 'project-sensor.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(customSymbol)),
    })
    const card = page.locator('[data-symbol-id="test_sensor_project"] .symbol-card')
    await expect(card).toBeVisible()
    await card.click()
    await expect(page.locator(projectDevices)).toHaveCount(1)

    // Save the project from the top bar.
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('[data-testid="topbar-save-project-btn"]').click(),
    ])
    expect(download.suggestedFilename()).toMatch(/_\d{8}-\d{6}-\d{3}\.elecanvs$/)
    const projectPath = await download.path()
    expect(projectPath).toBeTruthy()
    const pkg = JSON.parse(await readFile(projectPath!, 'utf8')) as {
      format: string
      formatVersion: number
      manifest: { documentHash: string; resources: Array<{ path: string }> }
      document: { id: string; devices: Array<{ id: string }> }
      resources: Array<{ path: string; content: string }>
    }
    expect(pkg.format).toBe('elecanvs-project')
    expect(pkg.formatVersion).toBe(1)
    expect(pkg.manifest.documentHash).toMatch(/^[0-9a-f]{64}$/)
    expect(pkg.document.devices.some((d) => d.id.startsWith('dev_test_sensor_project_'))).toBe(true)
    const symbolsResource = pkg.resources.find((r) => r.path === 'symbols/custom-symbols.json')
    expect(symbolsResource).toBeTruthy()
    expect(symbolsResource!.content).toContain('test_sensor_project')
    await expect(page.locator('.statusbar')).toContainText('已保存项目：')

    // Switch to another sample, then reopen the saved project through IoPanel.
    await page.locator('.sample-select').selectOption('10kv')
    await expect(page.locator(projectDevices)).toHaveCount(0)
    await page.locator('.tab-btn', { hasText: '导入导出' }).click()
    const projectFileChooser = page.waitForEvent('filechooser')
    await page.locator('label[for="project-file-input"]').click()
    await (await projectFileChooser).setFiles(projectPath!)
    await expect(page.locator('.statusbar')).toContainText('已打开项目：')
    await expect(page.locator('.statusbar')).toContainText('自定义符号 1 个')
    await expect(page.locator(projectDevices)).toHaveCount(1)
    await expect(page.locator('[data-symbol-id="test_sensor_project"] .symbol-card')).toBeVisible()
    expect(errors).toEqual([])
  })

  test('version history saves, diffs and restores snapshots with undo', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (err) => errors.push(err.message))
    await page.goto('/')
    await expect(page.locator('.canvas-host .x6-node')).not.toHaveCount(0)

    const devices = page.locator(
      '.canvas-host .x6-node[data-cell-id^="dev_"]:not([data-cell-id*="__label_"])',
    )
    const baselineCount = await devices.count()

    // Open the drawer and save a labelled snapshot.
    await page.locator('[data-testid="history-toggle-btn"]').click()
    const drawer = page.locator('.history-drawer')
    await expect(drawer).toBeVisible()
    await expect(drawer.locator('.history-empty')).toContainText('暂无版本记录')
    await drawer.locator('.history-input').fill('基线版本')
    await drawer.locator('.history-save-btn').click()
    await expect(drawer.locator('.history-item')).toHaveCount(1)
    await expect(drawer.locator('.history-item').first()).toContainText('基线版本')
    await expect(drawer.locator('.history-item').first()).toContainText('手动快照')
    await expect(page.locator('.statusbar')).toContainText('已保存版本：基线版本')

    await page.keyboard.press('Escape')
    await expect(drawer).toHaveCount(0)

    // Edit: add a generic component device.
    await page.locator('[data-symbol-id="generic_component"] .symbol-card').click()
    await expect(devices).toHaveCount(baselineCount + 1)

    // Reopen: compare against current, then restore.
    await page.locator('[data-testid="history-toggle-btn"]').click()
    const item = page.locator('.history-drawer .history-item').first()
    await item.getByRole('button', { name: '对比当前' }).click()
    await expect(item.locator('.history-diff')).toContainText('新增设备')
    await expect(item.locator('.history-diff-group.added li')).toHaveCount(1)

    await item.getByRole('button', { name: '回退到此版本' }).click()
    await expect(page.locator('.history-drawer')).toHaveCount(0)
    await expect(page.locator('.statusbar')).toContainText('已回退到版本：基线版本')
    await expect(devices).toHaveCount(baselineCount)

    // Restore is recorded in history and can be undone.
    await page.locator('[data-testid="history-toggle-btn"]').click()
    await expect(page.locator('.history-drawer .history-item')).toHaveCount(3)
    await expect(page.locator('.history-drawer .history-item').first()).toContainText('回退快照')
    await page.keyboard.press('Escape')

    await page.locator('.canvas-host').click({ position: { x: 20, y: 20 } })
    await page.keyboard.press('ControlOrMeta+z')
    await expect(devices).toHaveCount(baselineCount + 1)
    expect(errors).toEqual([])
  })

  test('draft recovery restores custom symbols saved with the draft', async ({ page }) => {
    await page.goto('/')
    await expect(page.locator('.canvas-host .x6-node')).not.toHaveCount(0)

    await page.locator('.palette-file-input').setInputFiles({
      name: 'project-sensor.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(customSymbol)),
    })
    await page.locator('[data-symbol-id="test_sensor_project"] .symbol-card').click()
    await expect(page.locator(projectDevices)).toHaveCount(1)

    // Wait for the 1.2 s debounced IndexedDB draft write, then drop the global
    // custom-symbol registry (both its localStorage mirror and IndexedDB record)
    // so only the draft itself carries the symbol back.
    await page.waitForTimeout(1700)
    await page.evaluate(async () => {
      window.localStorage.removeItem('elecanvs.customSymbols')
      await new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('elecanvs-symbols', 1)
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const db = open.result
          const tx = db.transaction('customSymbols', 'readwrite')
          tx.objectStore('customSymbols').delete('custom')
          tx.oncomplete = () => {
            db.close()
            resolve()
          }
          tx.onerror = () => reject(tx.error)
        }
      })
    })
    await page.reload()
    await expect(page.locator('.canvas-host .x6-node')).not.toHaveCount(0)
    await expect(page.locator('[data-symbol-id="test_sensor_project"] .symbol-card')).toHaveCount(0)

    // The draft banner restores the document together with its custom symbol.
    await page.getByRole('button', { name: /恢复草稿/ }).click()
    await expect(page.locator(projectDevices)).toHaveCount(1)
    await expect(page.locator('[data-symbol-id="test_sensor_project"] .symbol-card')).toBeVisible()
  })
})
