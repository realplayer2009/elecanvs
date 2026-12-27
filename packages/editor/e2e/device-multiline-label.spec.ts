import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'

function translateY(transform: string | null): number {
  const match = /translate\(\s*-?[\d.]+\s*,\s*(-?[\d.]+)\s*\)/.exec(transform ?? '')
  return match ? Number(match[1]) : Number.NaN
}

test('device name supports Ctrl+Enter multi-line editing and resizes/centers its canvas label', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/')

  const device = page.locator('.canvas-host .x6-node[data-cell-id="sb1"] image').first()
  await expect(device).toBeVisible()
  await device.click()
  const input = page.getByTestId('device-name-input')
  await expect(input).toBeVisible()
  await expect(input).toHaveValue('风机启动按钮')

  const label = page.locator('.canvas-host .x6-node[data-cell-id="sb1__label_name"]')
  await expect(label).toBeVisible()
  const labelYBefore = translateY(await label.getAttribute('transform'))
  await expect(label.locator('rect')).toHaveAttribute('height', '20')

  // Ctrl+Enter inserts a newline at the caret; a plain Enter must not add one.
  await input.fill('电机')
  await input.press('End')
  await input.press('Control+Enter')
  await page.keyboard.type('启动')
  await expect(input).toHaveValue('电机\n启动')
  await input.press('Enter')
  await expect(input).toHaveValue('电机\n启动')
  const textareaHeight = await input.evaluate((el) => (el as HTMLTextAreaElement).offsetHeight)
  expect(textareaHeight).toBeGreaterThan(32)

  // The existing X6 label node is resized in place (96x34) and its text is
  // recentered at (48, 17) instead of keeping the old 20px box center.
  await expect(label.locator('rect')).toHaveAttribute('height', '34')
  await expect(label.locator('rect')).toHaveAttribute('width', '96')
  await expect(label.locator('text tspan.v-line')).toHaveText(['电机', '启动'])
  const transform = await label.locator('text').getAttribute('transform')
  expect(transform).toContain('matrix(1,0,0,1,48,17)')
  // A multi-line name keeps its top edge and grows downward, away from the device.
  const labelYAfter = translateY(await label.getAttribute('transform'))
  expect(labelYAfter + 34).toBeGreaterThan(labelYBefore + 20)

  // The newline is part of the IR name, not a visual-only edit.
  const downloadPromise = page.waitForEvent('download')
  await page.keyboard.press('Control+s')
  const download = await downloadPromise
  const downloadPath = await download.path()
  const exported = JSON.parse(await readFile(downloadPath!, 'utf8')) as {
    devices: Array<{ id: string; name: string }>
  }
  expect(exported.devices.find((item) => item.id === 'sb1')?.name).toBe('电机\n启动')
  expect(errors).toEqual([])
})
