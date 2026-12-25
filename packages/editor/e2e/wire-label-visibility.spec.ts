import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'

test('wire number / circuit label can be hidden and shown persistently', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.symbol-card').first()).toBeVisible()

  const edge = page.locator('.canvas-host .x6-edge[data-cell-id="w1"]')
  const wireLabel = edge.locator('.x6-edge-label').first()
  await expect(wireLabel).toBeVisible()
  await wireLabel.dispatchEvent('mousedown', { bubbles: true, button: 0 })
  await wireLabel.dispatchEvent('mouseup', { bubbles: true, button: 0 })
  await wireLabel.dispatchEvent('click', { bubbles: true, button: 0 })

  const visibilityToggle = page
    .locator('.inspector-body')
    .getByRole('checkbox', { name: '在画布上显示线号 / 回路标号' })
  await expect(visibilityToggle).toBeChecked()

  await visibilityToggle.uncheck()
  await expect(edge.locator('.x6-edge-label')).toHaveCount(1)
  await expect(edge.locator('.x6-edge-label text')).toBeHidden()

  const downloadPromise = page.waitForEvent('download')
  await page.keyboard.press('Control+s')
  const download = await downloadPromise
  const downloadPath = await download.path()
  expect(downloadPath).toBeTruthy()
  const exported = JSON.parse(await readFile(downloadPath!, 'utf8')) as {
    wires: Array<{ id: string; label: string; labelVisible?: boolean }>
  }
  expect(exported.wires.find((wire) => wire.id === 'w1')).toMatchObject({
    label: 'L101',
    labelVisible: false,
  })

  await visibilityToggle.check()
  await expect(edge.locator('.x6-edge-label')).toHaveCount(1)
  await expect(edge.locator('.x6-edge-label text')).toBeVisible()
})
