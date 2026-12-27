import { expect, test } from '@playwright/test'

test('wire safety clearance, spacing and default stroke width are adjustable and persist', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/')
  await expect(page.locator('.symbol-card').first()).toBeVisible()

  const trigger = page.getByTestId('wire-settings-trigger')
  await trigger.click()
  const clearance = page.getByTestId('wire-clearance-input')
  const spacing = page.getByTestId('wire-spacing-input')
  const stroke = page.getByTestId('wire-stroke-input')
  await expect(clearance).toHaveValue('2')
  await expect(spacing).toHaveValue('16')
  await expect(stroke).toHaveValue('')

  await clearance.fill('8')
  await spacing.fill('24')
  await stroke.fill('4')
  await expect(clearance).toHaveValue('8')
  await expect(spacing).toHaveValue('24')
  await expect(stroke).toHaveValue('4')

  const edge = page.locator('.canvas-host .x6-edge[data-cell-id="w1"]')
  await expect(edge.locator('path').nth(1)).toHaveAttribute('stroke-width', '4')
  await trigger.click()

  // Document metadata is saved with the draft, so the settings survive a reload.
  await page.waitForTimeout(1200)
  await page.reload()
  await expect(page.locator('.symbol-card').first()).toBeVisible()
  await page.getByRole('button', { name: /恢复草稿/ }).click()
  await expect(page.locator('.canvas-host .x6-edge').first()).toBeVisible()
  await trigger.click()
  await expect(page.getByTestId('wire-clearance-input')).toHaveValue('8')
  await expect(page.getByTestId('wire-spacing-input')).toHaveValue('24')
  await expect(page.getByTestId('wire-stroke-input')).toHaveValue('4')

  await page.getByTestId('wire-settings-reset').click()
  await expect(page.getByTestId('wire-clearance-input')).toHaveValue('2')
  await expect(page.getByTestId('wire-spacing-input')).toHaveValue('16')
  await expect(page.getByTestId('wire-stroke-input')).toHaveValue('')
  expect(errors).toEqual([])
})
