import { expect, test } from '@playwright/test'

test('numeric fields keep the raw draft while typing, clamp on blur and revert on Escape', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/')
  await expect(page.locator('.symbol-card').first()).toBeVisible()

  await page.getByTestId('wire-settings-trigger').click()
  const clearance = page.getByTestId('wire-clearance-input')
  const spacing = page.getByTestId('wire-spacing-input')
  const stroke = page.getByTestId('wire-stroke-input')
  await expect(clearance).toHaveValue('2')
  await expect(spacing).toHaveValue('16')

  // Typing "24" into a field with min 4 must not turn the first digit into "4"
  // (the old controlled clamp produced "44").
  await spacing.click()
  await spacing.press('ControlOrMeta+a')
  await spacing.pressSequentially('2')
  await expect(spacing).toHaveValue('2')
  await spacing.pressSequentially('4')
  await expect(spacing).toHaveValue('24')
  await spacing.blur()
  await expect(spacing).toHaveValue('24')

  // Out-of-range drafts stay visible while editing and clamp on blur.
  await clearance.click()
  await clearance.press('ControlOrMeta+a')
  await clearance.pressSequentially('40')
  await expect(clearance).toHaveValue('40')
  await clearance.blur()
  await expect(clearance).toHaveValue('32')

  // Arrow keys step from the committed value.
  await clearance.click()
  await clearance.press('ArrowDown')
  await expect(clearance).toHaveValue('31')
  await clearance.press('ArrowUp')
  await expect(clearance).toHaveValue('32')

  // Enter commits the draft.
  await clearance.click()
  await clearance.press('ControlOrMeta+a')
  await clearance.pressSequentially('12')
  await clearance.press('Enter')
  await expect(clearance).toHaveValue('12')

  // The optional stroke width field may be cleared and falls back to the placeholder.
  await stroke.click()
  await stroke.press('ControlOrMeta+a')
  await stroke.pressSequentially('1.8')
  await expect(stroke).toHaveValue('1.8')
  await stroke.blur()
  const edge = page.locator('.canvas-host .x6-edge[data-cell-id="w1"]')
  await expect(edge.locator('path').nth(1)).toHaveAttribute('stroke-width', '1.8')
  await stroke.click()
  await stroke.press('ControlOrMeta+a')
  await stroke.press('Backspace')
  await expect(stroke).toHaveValue('')
  await stroke.blur()
  await expect(stroke).toHaveValue('')
  await page.getByTestId('wire-settings-trigger').click()

  // Props panel numeric fields share the same draft behaviour (rotation + coordinates).
  const device = page.locator('.canvas-host .x6-node[data-cell-id="km1"]').first()
  await device.click()
  const rotation = page.locator('.rotation-control input')
  await rotation.click()
  await rotation.press('ControlOrMeta+a')
  await rotation.pressSequentially('45')
  await expect(rotation).toHaveValue('45')
  // Escape discards the draft and restores the committed value.
  await rotation.press('Escape')
  await expect(rotation).toHaveValue('0')
  await rotation.click()
  await rotation.press('ControlOrMeta+a')
  await rotation.pressSequentially('45')
  await rotation.press('Enter')
  await expect(rotation).toHaveValue('45')

  const xInput = page.getByTestId('device-x')
  const originalX = Number(await xInput.inputValue())
  await xInput.click()
  await xInput.press('ControlOrMeta+a')
  await xInput.pressSequentially(String(originalX + 10))
  await expect(xInput).toHaveValue(String(originalX + 10))
  await xInput.press('Enter')
  await expect(xInput).toHaveValue(String(originalX + 10))
  expect(errors).toEqual([])
})
