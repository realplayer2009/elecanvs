import { expect, test } from '@playwright/test'

test('shows port-by-port next-hop connections in properties and navigates on click', async ({
  page,
}) => {
  await page.goto('/')
  const km1 = page.locator('.canvas-host .x6-node[data-cell-id="km1"]')
  await km1.waitFor()

  // Click KM1 on the canvas and verify its Properties panel lists its zone badge and next hops.
  await km1.click()
  const section = page.getByTestId('device-connections-section')
  await expect(section).toBeVisible()
  await expect(page.getByTestId('device-zone-badge')).toHaveText(/^\/[A-Za-z0-9_-]+\.[A-Z]\d+$/)
  await expect(section.locator('.device-connection-row').first()).toBeVisible()

  // Click the first connected target device to hop directly to it in Properties.
  const firstTargetBtn = section.locator('button.device-connection-target').first()
  const targetTestId = await firstTargetBtn.getAttribute('data-testid')
  expect(targetTestId).toMatch(/^connection-target-/)
  const targetId = targetTestId!.replace('connection-target-', '')
  expect(targetId).not.toBe('km1')
  await firstTargetBtn.click()
  await expect(section).toBeVisible()
  await expect(page.locator(`.canvas-host .x6-node[data-cell-id="${targetId}"]`)).toBeVisible()
  // The Properties panel now reflects the target device rather than KM1.
  await expect(page.locator('.inspector .code-preview')).not.toContainText('设备 KM1（')

  // Clicking a connected wire selects that wire and opens its Properties panel.
  const firstWireBtn = section.locator('.device-connection-wire').first()
  const wireTestId = await firstWireBtn.getAttribute('data-testid')
  expect(wireTestId).toMatch(/^connection-wire-/)
  await firstWireBtn.click()
  await expect(page.getByRole('button', { name: '删除导线' })).toBeVisible()
})

test('exposes SOP checklist exports and auto-number wires command', async ({ page }) => {
  await page.goto('/')
  await page.locator('.tab-btn', { hasText: '导入导出' }).click()

  const sopMdBtn = page.getByRole('button', { name: 'SOP 清单 MD' })
  const sopCsvBtn = page.getByRole('button', { name: 'SOP 接线表 CSV' })
  await expect(sopMdBtn).toBeVisible()
  await expect(sopCsvBtn).toBeVisible()

  await sopMdBtn.click()
  const preview = page.locator('.io-code-preview')
  await expect(preview).toContainText('现场接线与核对 SOP')
  await expect(preview).toContainText('| [ ] |')

  await sopCsvBtn.click()
  await expect(preview).toContainText('checked,wireLabel,signalType')

  const cardHtmlBtn = page.getByRole('button', { name: '端子卡 HTML' })
  await expect(cardHtmlBtn).toBeVisible()
  await cardHtmlBtn.click()
  await expect(preview).toContainText('<!doctype html>')
  await expect(preview).toContainText('柜内线号')

  await page.keyboard.press('Control+k')
  const palette = page.locator('.command-palette')
  await expect(palette).toBeVisible()
  const autoNumOption = page.locator('#command-palette-option-auto-number-wires')
  await expect(autoNumOption).toBeVisible()
  await autoNumOption.click()
  const dialog = page.getByTestId('wire-number-dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog.getByTestId('wire-number-summary')).toBeVisible()
})
