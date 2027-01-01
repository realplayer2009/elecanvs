import { expect, test } from '@playwright/test'

test('shows port-by-port next-hop connections in properties and navigates on click', async ({
  page,
}) => {
  await page.goto('/')
  const km1 = page.locator('.canvas-host .x6-node[data-cell-id="km1"]')
  await km1.waitFor()

  // Click KM1 on the canvas and verify its Properties panel lists its next hops.
  await km1.click()
  const section = page.getByTestId('device-connections-section')
  await expect(section).toBeVisible()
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
