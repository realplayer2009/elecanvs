import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'

test('hides and restores the tag / name labels of a device and persists the choice', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/')

  const device = page.locator('.canvas-host .x6-node[data-cell-id="sb1"] image').first()
  await expect(device).toBeVisible()
  const tagLabel = page.locator('.canvas-host .x6-node[data-cell-id="sb1__label_tag"]')
  const nameLabel = page.locator('.canvas-host .x6-node[data-cell-id="sb1__label_name"]')
  await expect(tagLabel).toBeVisible()
  await expect(nameLabel).toBeVisible()

  await device.click()
  await expect(page.locator('.tab-btn', { hasText: '属性' })).toHaveClass(/active/)
  const tagToggle = page.getByTestId('device-tag-label-visible')
  const nameToggle = page.getByTestId('device-name-label-visible')
  await expect(tagToggle).toBeChecked()
  await expect(nameToggle).toBeChecked()

  // Hide only the tag: the name label stays on the canvas.
  await tagToggle.uncheck()
  await expect(tagLabel).toHaveCount(0)
  await expect(nameLabel).toBeVisible()
  await expect(tagToggle).not.toBeChecked()
  await expect(page.locator('.statusbar')).toContainText('SB1 的位号已隐藏')

  // Hide the name as well: no label cells remain for this device.
  await nameToggle.uncheck()
  await expect(nameLabel).toHaveCount(0)
  await expect(page.locator('.statusbar')).toContainText('SB1 的名称已隐藏')

  // Locking a device must not freeze label visibility; it is display metadata only.
  await page.getByRole('button', { name: '未锁定 · 点击锁定' }).click()
  await expect(tagToggle).toBeEnabled()
  await expect(nameToggle).toBeEnabled()

  // Show the tag again while the name stays hidden.
  await tagToggle.check()
  await expect(tagLabel).toBeVisible()
  await expect(nameLabel).toHaveCount(0)
  await expect(page.locator('.statusbar')).toContainText('SB1 的位号已显示')

  // The flags live in Device.meta and are exported with the IR.
  const downloadPromise = page.waitForEvent('download')
  await page.keyboard.press('Control+s')
  const download = await downloadPromise
  const downloadPath = await download.path()
  expect(downloadPath).toBeTruthy()
  const exported = JSON.parse(await readFile(downloadPath!, 'utf8')) as {
    devices: Array<{ id: string; meta?: Record<string, unknown> }>
  }
  const sb1 = exported.devices.find((item) => item.id === 'sb1')
  expect(sb1?.meta?.tagLabelHidden).toBeUndefined()
  expect(sb1?.meta?.nameLabelHidden).toBe(true)
  expect(sb1?.meta?.locked).toBe(true)

  // The hidden-name choice survives a draft restore.
  await page.waitForTimeout(1700)
  await page.reload()
  await expect(page.getByRole('button', { name: /恢复草稿/ })).toBeVisible()
  await page.getByRole('button', { name: /恢复草稿/ }).click()
  const restoredDevice = page.locator('.canvas-host .x6-node[data-cell-id="sb1"] image').first()
  await expect(restoredDevice).toBeVisible()
  await expect(page.locator('.canvas-host .x6-node[data-cell-id="sb1__label_tag"]')).toBeVisible()
  await expect(page.locator('.canvas-host .x6-node[data-cell-id="sb1__label_name"]')).toHaveCount(0)
  await restoredDevice.click()
  await expect(page.getByTestId('device-tag-label-visible')).toBeChecked()
  await expect(page.getByTestId('device-name-label-visible')).not.toBeChecked()
  expect(errors).toEqual([])
})

test('hides and restores pin names independently, keeps the choice while locked and persists it', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/')

  const device = page.locator('.canvas-host .x6-node[data-cell-id="sb1"] image').first()
  await expect(device).toBeVisible()
  await device.click()
  await expect(page.locator('.tab-btn', { hasText: '属性' })).toHaveClass(/active/)

  const sb1Node = page.locator('.canvas-host .x6-node[data-cell-id="sb1"]').first()
  const portLabels = sb1Node.locator('.x6-port-label')
  await expect(portLabels).toHaveText(['13', '14'])
  const pinToggle = page.getByTestId('device-port-labels-visible')
  await expect(pinToggle).toBeChecked()
  await expect(page.getByTestId('device-tag-label-visible')).toBeChecked()
  await expect(page.getByTestId('device-name-label-visible')).toBeChecked()

  // Hide only the pin names: the tag/name labels and port anchors stay.
  await pinToggle.uncheck()
  await expect(portLabels).toHaveText(['', ''])
  await expect(pinToggle).not.toBeChecked()
  await expect(page.locator('.statusbar')).toContainText('SB1 的引脚名称已隐藏')
  await expect(page.locator('.canvas-host .x6-node[data-cell-id="sb1__label_tag"]')).toBeVisible()
  await expect(page.locator('.canvas-host .x6-node[data-cell-id="sb1__label_name"]')).toBeVisible()

  // Locking the device does not freeze the display-only pin-name toggle.
  await page.getByRole('button', { name: '未锁定 · 点击锁定' }).click()
  await expect(pinToggle).toBeEnabled()
  await pinToggle.check()
  await expect(portLabels).toHaveText(['13', '14'])
  await expect(page.locator('.statusbar')).toContainText('SB1 的引脚名称已显示')

  // Hide again, then export the IR: the flag is stored in Device.meta.
  await pinToggle.uncheck()
  await expect(portLabels).toHaveText(['', ''])
  const downloadPromise = page.waitForEvent('download')
  await page.keyboard.press('Control+s')
  const download = await downloadPromise
  const downloadPath = await download.path()
  expect(downloadPath).toBeTruthy()
  const exported = JSON.parse(await readFile(downloadPath!, 'utf8')) as {
    devices: Array<{ id: string; meta?: Record<string, unknown> }>
  }
  const sb1 = exported.devices.find((item) => item.id === 'sb1')
  expect(sb1?.meta?.portLabelsHidden).toBe(true)
  expect(sb1?.meta?.tagLabelHidden).toBeUndefined()
  expect(sb1?.meta?.nameLabelHidden).toBeUndefined()
  expect(sb1?.meta?.locked).toBe(true)

  // The pin-name choice survives a draft restore.
  await page.waitForTimeout(1700)
  await page.reload()
  await expect(page.getByRole('button', { name: /恢复草稿/ })).toBeVisible()
  await page.getByRole('button', { name: /恢复草稿/ }).click()
  const restoredDevice = page.locator('.canvas-host .x6-node[data-cell-id="sb1"] image').first()
  await expect(restoredDevice).toBeVisible()
  const restoredNode = page.locator('.canvas-host .x6-node[data-cell-id="sb1"]').first()
  await expect(restoredNode.locator('.x6-port-label')).toHaveText(['', ''])
  await restoredDevice.click()
  await expect(page.getByTestId('device-port-labels-visible')).not.toBeChecked()
  await expect(page.getByTestId('device-tag-label-visible')).toBeChecked()
  await expect(page.getByTestId('device-name-label-visible')).toBeChecked()
  expect(errors).toEqual([])
})
