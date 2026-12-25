import { expect, test } from '@playwright/test'

test('edits extended device selection / BOM parameters and restores them from the draft', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/')
  const device = page.locator('.x6-node[data-cell-id="sb1"] image').first()
  await expect(device).toBeVisible()
  await device.click()
  await expect(page.locator('.tab-btn', { hasText: '属性' })).toHaveClass(/active/)
  await expect(page.locator('.device-params-box')).toBeVisible()
  await expect(page.getByTestId('device-manufacturer')).toBeVisible()
  await expect(page.locator('.device-params-grid .field')).toHaveCount(12)

  const values: Record<string, string> = {
    'device-manufacturer': '施耐德',
    'device-cross-ref': 'SB1-A',
    'device-param-ratedVoltage': 'AC 400V',
    'device-param-ratedCurrent': '10A',
    'device-param-ratedPower': '0.5kW',
    'device-param-coilVoltage': 'DC 24V',
    'device-param-contactRating': 'AC 250V / 5A',
    'device-param-poles': '2P',
    'device-param-ipRating': 'IP65',
    'device-param-operatingTemp': '-20~60°C',
    'device-param-mounting': '面板',
    'device-param-notes': '急停按钮',
  }
  for (const [testId, value] of Object.entries(values)) {
    await page.getByTestId(testId).fill(value)
    await expect(page.getByTestId(testId)).toHaveValue(value)
  }

  await page.locator('.tab-btn', { hasText: '导入导出' }).click()
  await page.getByRole('button', { name: 'IR JSON' }).click()
  const preview = page.locator('.inspector .code-preview')
  await expect(preview).toContainText('"manufacturer": "施耐德"')
  await expect(preview).toContainText('"crossRefGroup": "SB1-A"')
  await expect(preview).toContainText('"ratedVoltage": "AC 400V"')
  await expect(preview).toContainText('"ratedCurrent": "10A"')
  await expect(preview).toContainText('"ratedPower": "0.5kW"')
  await expect(preview).toContainText('"coilVoltage": "DC 24V"')
  await expect(preview).toContainText('"contactRating": "AC 250V / 5A"')
  await expect(preview).toContainText('"poles": "2P"')
  await expect(preview).toContainText('"ipRating": "IP65"')
  await expect(preview).toContainText('"operatingTemp": "-20~60°C"')
  await expect(preview).toContainText('"mounting": "面板"')
  await expect(preview).toContainText('"notes": "急停按钮"')

  // The new fields persist through the IndexedDB draft like the other device fields.
  await page.waitForTimeout(1700)
  await page.reload()
  await expect(page.getByRole('button', { name: /恢复草稿/ })).toBeVisible()
  await page.getByRole('button', { name: /恢复草稿/ }).click()
  await page.locator('.x6-node[data-cell-id="sb1"] image').first().click()
  await expect(page.locator('.tab-btn', { hasText: '属性' })).toHaveClass(/active/)
  await expect(page.getByTestId('device-manufacturer')).toHaveValue('施耐德')
  await expect(page.getByTestId('device-cross-ref')).toHaveValue('SB1-A')
  await expect(page.getByTestId('device-param-ratedVoltage')).toHaveValue('AC 400V')
  await expect(page.getByTestId('device-param-ipRating')).toHaveValue('IP65')
  await expect(page.getByTestId('device-param-notes')).toHaveValue('急停按钮')
  expect(errors).toEqual([])
})
