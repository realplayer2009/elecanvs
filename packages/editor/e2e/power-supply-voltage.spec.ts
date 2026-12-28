import { expect, test } from '@playwright/test'

test('configures a switching power supply output voltage and updates its ports', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/')
  await page.locator('[data-symbol-id="power_supply"] .symbol-card').click()

  const device = page
    .locator('.canvas-host .x6-node[data-cell-id^="dev_power_supply_"]:not([data-cell-id*="__label_"])')
    .first()
  await expect(device).toBeVisible()

  const voltageInput = page.getByTestId('device-param-ratedVoltage')
  const tagInput = page.getByTestId('device-tag-input')
  const nameInput = page.getByTestId('device-name-input')
  const tagLock = page.getByTestId('device-tag-lock')
  const originalTag = await tagInput.inputValue()
  await expect(voltageInput).toHaveAttribute('aria-label', '输出电压')
  await expect(voltageInput).toHaveValue('DC24V')
  await expect(page.locator('#power-supply-output-voltage-options option')).toHaveCount(3)

  const positiveLabel = device.locator('.x6-port:has([port="V+"]) .x6-port-label text')
  const negativeLabel = device.locator('.x6-port:has([port="V-"]) .x6-port-label text')
  await expect(positiveLabel).toHaveText('+24V')

  await voltageInput.fill('DC48V')
  await expect(voltageInput).toHaveValue('DC48V')
  await expect(positiveLabel).toHaveText('+48V')
  await expect(negativeLabel).toHaveText('0V')

  await nameInput.fill('现场电源')
  await tagLock.click()
  await expect(tagInput).toBeDisabled()
  await expect(nameInput).toBeEnabled()
  await expect(tagLock).toHaveAttribute('aria-pressed', 'true')

  await voltageInput.fill('12V')
  await expect(positiveLabel).toHaveText('+12V')
  await expect(tagInput).toHaveValue(originalTag)
  await expect(nameInput).toHaveValue('现场电源')

  await page.locator('.tab-btn', { hasText: '导入导出' }).click()
  await page.getByRole('button', { name: 'IR JSON' }).click()
  const preview = page.locator('.inspector .code-preview')
  await expect(preview).toContainText('"ratedVoltage": "12V"')
  await expect(preview).toContainText('"label": "+12V"')
  await expect(preview).toContainText('"voltage": "DC12V"')
  await expect(preview).toContainText('"spec": "AC220V/DC12V 10A"')
  await expect(preview).toContainText('"tagLocked": true')
  await expect(preview).toContainText('"name": "现场电源"')

  await device.click()
  await expect(tagLock).toBeVisible()
  await tagLock.click()
  await expect(tagInput).toBeEnabled()
  await tagInput.fill(`${originalTag}-A`)
  await expect(tagInput).toHaveValue(`${originalTag}-A`)
  await expect(nameInput).toHaveValue('现场电源')
  expect(errors).toEqual([])
})
