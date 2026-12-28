import { expect, test } from '@playwright/test'
import type { Locator } from '@playwright/test'
import { readFile } from 'node:fs/promises'

async function decodedImageSvg(node: Locator): Promise<string> {
  const href = await node
    .locator('image')
    .first()
    .evaluate((el) => el.getAttribute('xlink:href') ?? el.getAttribute('href') ?? '')
  return decodeURIComponent(href.split(',')[1] ?? '')
}

test('sets tag, name, pin and symbol text sizes on a device and persists them', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/')

  const device = page.locator('.canvas-host .x6-node[data-cell-id="sb1"] image').first()
  await expect(device).toBeVisible()
  await device.click()
  await expect(page.locator('.tab-btn', { hasText: '属性' })).toHaveClass(/active/)

  const section = page.getByTestId('device-font-size-section')
  await expect(section).toBeVisible()
  await expect(section).toContainText('文字大小')
  const tagInput = page.getByTestId('device-tag-font-size')
  const nameInput = page.getByTestId('device-name-font-size')
  const portInput = page.getByTestId('device-port-font-size')
  const symbolInput = page.getByTestId('device-symbol-font-size')
  await expect(tagInput).toHaveValue('')
  await expect(tagInput).toHaveAttribute('placeholder', '默认 11.5')
  await expect(nameInput).toHaveAttribute('placeholder', '默认 10.5')
  await expect(portInput).toHaveAttribute('placeholder', '默认 8.5')
  await expect(symbolInput).toHaveValue('')

  const tagLabel = page.locator('.canvas-host .x6-node[data-cell-id="sb1__label_tag"]')
  const nameLabel = page.locator('.canvas-host .x6-node[data-cell-id="sb1__label_name"]')
  await expect(tagLabel.locator('text').first()).toHaveAttribute('font-size', '11.5')
  await expect(nameLabel.locator('text').first()).toHaveAttribute('font-size', '10.5')
  await expect(tagLabel.locator('rect')).toHaveAttribute('height', '20')

  // Tag font size via preset: 24px grows the label box and keeps it centred.
  await page.getByTestId('device-tag-font-size-preset-24').click()
  await expect(tagInput).toHaveValue('24')
  await expect(tagLabel.locator('text').first()).toHaveAttribute('font-size', '24')
  await expect(tagLabel.locator('rect')).toHaveAttribute('height', '35')
  // The label grows outward (up) rather than covering the device.
  const tagBox = await tagLabel.boundingBox()
  const deviceBox = await page
    .locator('.canvas-host .x6-node[data-cell-id="sb1"]')
    .first()
    .boundingBox()
  expect(tagBox).not.toBeNull()
  expect(deviceBox).not.toBeNull()
  if (!tagBox || !deviceBox) return
  expect(tagBox.y + tagBox.height).toBeLessThanOrEqual(deviceBox.y + 1)

  // Name font size typed as a decimal.
  await nameInput.fill('14')
  await nameInput.press('Enter')
  await expect(nameInput).toHaveValue('14')
  await expect(nameLabel.locator('text').first()).toHaveAttribute('font-size', '14')
  const nameBox = await nameLabel.boundingBox()
  expect(nameBox).not.toBeNull()
  if (!nameBox || !deviceBox) return
  expect(nameBox.y).toBeGreaterThanOrEqual(deviceBox.y + deviceBox.height - 1)

  // Pin (port) label font size.
  const sb1Node = page.locator('.canvas-host .x6-node[data-cell-id="sb1"]').first()
  await expect(sb1Node.locator('.x6-port-label').first()).toBeVisible()
  await portInput.fill('12')
  await portInput.press('Enter')
  await expect(portInput).toHaveValue('12')
  await expect(sb1Node.locator('.x6-port-label text').first()).toHaveAttribute('font-size', '12')

  // Symbol internal text (pushbutton_nc bakes in a 10px glyph).
  const beforeSvg = await decodedImageSvg(sb1Node)
  expect(beforeSvg).toContain('font-size="10"')
  await symbolInput.fill('18')
  await symbolInput.press('Enter')
  await expect(symbolInput).toHaveValue('18')
  await expect.poll(() => decodedImageSvg(sb1Node)).toContain('font-size="18"')
  expect(await decodedImageSvg(sb1Node)).not.toContain('font-size="10"')

  // Clearing an override restores the default size.
  await tagInput.fill('')
  await tagInput.press('Enter')
  await expect(tagInput).toHaveValue('')
  await expect(tagLabel.locator('text').first()).toHaveAttribute('font-size', '11.5')
  await expect(tagLabel.locator('rect')).toHaveAttribute('height', '20')

  // Values are clamped to the supported 6–48 px range.
  await tagInput.fill('99')
  await tagInput.press('Enter')
  await expect(tagInput).toHaveValue('48')
  await expect(tagLabel.locator('text').first()).toHaveAttribute('font-size', '48')
  await page.getByTestId('device-tag-font-size-preset-18').click()
  await expect(tagInput).toHaveValue('18')

  // The overrides live on the device's IR meta and survive an export.
  const downloadPromise = page.waitForEvent('download')
  await page.keyboard.press('Control+s')
  const download = await downloadPromise
  const exported = JSON.parse(await readFile((await download.path())!, 'utf8')) as {
    devices: Array<{ id: string; meta?: Record<string, unknown> }>
  }
  expect(exported.devices.find((item) => item.id === 'sb1')?.meta).toMatchObject({
    tagFontSize: 18,
    nameFontSize: 14,
    portLabelFontSize: 12,
    symbolFontSize: 18,
  })
  expect(errors).toEqual([])
})

test('sets generic component title and port label text sizes', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/')
  await page.locator('[data-symbol-id="generic_component"] .symbol-card').click()
  const graph = page.locator('.x6-graph').first()
  const device = graph
    .locator('.x6-node[data-cell-id^="dev_generic_component_"]:not([data-cell-id*="__label_"])')
    .first()
  await expect(device).toBeVisible()

  const symbolInput = page.getByTestId('device-symbol-font-size')
  await expect(symbolInput).toHaveAttribute('placeholder', '自动适配')
  const beforeSvg = await decodedImageSvg(device)
  const beforeSize = /font-size="([\d.]+)"/.exec(beforeSvg)?.[1]
  expect(beforeSize).toBeDefined()

  await symbolInput.fill('28')
  await symbolInput.press('Enter')
  await expect.poll(() => decodedImageSvg(device)).toContain('font-size="28"')

  // Generic components keep their dedicated port font size input.
  const genericPortSize = page.getByLabel('端口名称字号')
  await expect(genericPortSize).toBeVisible()
  await expect(page.getByTestId('device-port-font-size')).toHaveCount(0)
  await symbolInput.fill('')
  await symbolInput.press('Enter')
  await expect.poll(() => decodedImageSvg(device)).toContain(`font-size="${beforeSize}"`)
  expect(errors).toEqual([])
})

test('sets device scale from an integer percentage input', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/')
  const device = page.locator('.canvas-host .x6-node[data-cell-id="km1"] image').first()
  await expect(device).toBeVisible()
  await device.click()

  const input = page.getByTestId('device-scale-input')
  await expect(input).toHaveValue('100')
  await expect(input).toHaveAttribute('inputmode', 'numeric')

  await input.fill('150')
  await input.press('Enter')
  await expect(input).toHaveValue('150')
  await expect.poll(() => device.getAttribute('width')).toBe('126')
  await expect.poll(() => device.getAttribute('height')).toBe('102')

  // Out-of-range values clamp to 25%–400%.
  await input.fill('999')
  await input.press('Enter')
  await expect(input).toHaveValue('400')
  await expect.poll(() => device.getAttribute('width')).toBe('336')
  await input.fill('10')
  await input.press('Enter')
  await expect(input).toHaveValue('25')
  await expect.poll(() => device.getAttribute('width')).toBe('21')

  // Non-numeric or cleared input reverts to the current scale.
  await input.fill('abc')
  await input.press('Enter')
  await expect(input).toHaveValue('25')
  await input.fill('')
  await input.press('Enter')
  await expect(input).toHaveValue('25')

  // Undo restores the previous size and the input follows.
  await page.locator('.tb-btn[title="撤销"]').click()
  await expect(input).toHaveValue('400')
  expect(errors).toEqual([])
})
