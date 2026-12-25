import { expect, test } from '@playwright/test'
import { fileURLToPath } from 'node:url'

const fixture = (name: string) =>
  fileURLToPath(new URL(`../../importers/test-fixtures/fidelity/${name}`, import.meta.url))

test('KiCad hierarchy import reads every selected .kicad_sch file and opens all sheets', async ({
  page,
}) => {
  await page.goto('/')
  await expect(page.locator('.symbol-card').first()).toBeVisible()
  await expect(page.locator('.canvas-host .x6-node').first()).toBeVisible()

  await page.locator('.tab-btn', { hasText: '导入导出' }).click()
  const input = page.locator('.io-file-button input[type="file"]')
  await expect(input).toHaveAttribute('multiple', '')

  // The sub-sheet is listed first: the root still has to be found via its Sheetfile reference.
  await input.setInputFiles([
    fixture('kicad-hierarchy-power.kicad_sch'),
    fixture('kicad-hierarchy-root.kicad_sch'),
  ])

  await expect(page.locator('.statusbar')).toContainText('2 张图纸')
  await expect(page.locator('.statusbar')).toContainText('3 个符号')
  await expect(page.locator('.statusbar')).toContainText('3 个网络')
  await expect(page.locator('.sheet-bar .sheet-tab')).toHaveCount(2)

  // Root sheet: R1 + the hierarchy sheet block, but nothing from the child yet.
  await expect(page.locator('.canvas-host .x6-node[data-cell-id="dev_1"]')).toBeVisible()
  await expect(page.locator('.canvas-host .x6-node[data-cell-id="dev_2"]')).toBeVisible()
  await expect(page.locator('.canvas-host .x6-node[data-cell-id="dev_3"]')).toHaveCount(0)

  const s2Tab = page.locator('.sheet-bar .sheet-tab').filter({
    has: page.locator('.sheet-id', { hasText: /^S2$/ }),
  })
  await expect(s2Tab).toContainText('电源板')
  await s2Tab.click()
  await expect(s2Tab).toHaveClass(/active/)
  await expect(page.locator('.canvas-host .x6-node[data-cell-id="dev_3"]')).toBeVisible()
  await expect(page.locator('.canvas-host .x6-node[data-cell-id="dev_1"]')).toHaveCount(0)
})
