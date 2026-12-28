import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'

test('wire number / circuit label defaults to hidden and can be shown persistently', async ({
  page,
}) => {
  await page.goto('/')
  await expect(page.locator('.symbol-card').first()).toBeVisible()

  const edge = page.locator('.canvas-host .x6-edge[data-cell-id="w1"]')
  const mainPath = edge.locator('path').nth(1)
  await mainPath.dispatchEvent('mousedown', { bubbles: true, button: 0 })
  await mainPath.dispatchEvent('mouseup', { bubbles: true, button: 0 })
  await mainPath.dispatchEvent('click', { bubbles: true, button: 0 })
  await expect(edge.locator('.x6-edge-label text')).toBeHidden()

  const visibilityToggle = page
    .locator('.inspector-body')
    .getByRole('checkbox', { name: '在画布上显示线号 / 回路标号' })
  await expect(visibilityToggle).not.toBeChecked()

  await visibilityToggle.check()
  await expect(edge.locator('.x6-edge-label')).toHaveCount(1)
  await expect(edge.locator('.x6-edge-label text')).toBeVisible()

  await visibilityToggle.uncheck()
  // Hidden labels are not emitted to X6 at all: no label view, no getBBox() cost.
  await expect(edge.locator('.x6-edge-label')).toHaveCount(0)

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
