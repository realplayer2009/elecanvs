import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'

test('edits component coordinates from properties and locks them with the device', async ({
  page,
}) => {
  await page.goto('/')
  await page.locator('.canvas-host .x6-node[data-cell-id="km1"]').click()

  const xInput = page.getByLabel('X 坐标', { exact: true })
  const yInput = page.getByLabel('Y 坐标', { exact: true })
  await expect(xInput).toBeVisible()
  await expect(yInput).toBeVisible()
  await xInput.fill('321')
  await xInput.press('Enter')
  await yInput.fill('123')
  await yInput.press('Enter')

  const downloadPromise = page.waitForEvent('download')
  await page.keyboard.press('Control+s')
  const download = await downloadPromise
  const downloadPath = await download.path()
  const doc = JSON.parse(await readFile(downloadPath!, 'utf8')) as {
    devices: Array<{ id: string; x: number; y: number }>
  }
  expect(doc.devices.find((device) => device.id === 'km1')).toMatchObject({ x: 321, y: 123 })

  await page.getByRole('button', { name: '未锁定 · 点击锁定' }).click()
  await expect(xInput).toBeDisabled()
  await expect(yInput).toBeDisabled()
})
