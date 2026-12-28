import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'

test('wraps a group label inside the frame in black and adjusts its font size', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/')
  const graph = page.locator('.x6-graph').first()
  const group = graph.locator('[data-cell-id="g1"]').first()
  const label = graph.locator('[data-cell-id="g1__label"]').first()
  await expect(group).toBeVisible()
  await expect(label).toBeVisible()

  const groupBox = await group.boundingBox()
  expect(groupBox).not.toBeNull()
  if (!groupBox) return
  await page.mouse.click(groupBox.x + 8, groupBox.y + 8)
  const labelInput = page.getByTestId('group-label-input')
  await expect(labelInput).toBeVisible()

  // A long name wraps to multiple lines and stays inside the frame width.
  const longLabel = 'I1:33~41 4~20mA 电流输出（备用传感器输出）4~20mA 电流输出（备用）'
  await labelInput.fill(longLabel)
  await expect(labelInput).toHaveValue(longLabel)
  const lines = label.locator('tspan.v-line')
  await expect.poll(async () => lines.count()).toBeGreaterThan(1)

  const text = label.locator('text').first()
  await expect(text).toHaveAttribute('fill', '#000000')
  await expect(text).toHaveAttribute('font-size', '12')

  const labelBox = await label.boundingBox()
  const groupAfter = await group.boundingBox()
  expect(labelBox).not.toBeNull()
  expect(groupAfter).not.toBeNull()
  if (!labelBox || !groupAfter) return
  expect(labelBox.x + labelBox.width).toBeLessThanOrEqual(groupAfter.x + groupAfter.width + 1)
  expect(labelBox.y + labelBox.height).toBeLessThanOrEqual(groupAfter.y + groupAfter.height + 1)

  // Font size presets and the numeric input both resize the label.
  await page.getByTestId('group-label-font-size-preset-18').click()
  await expect(text).toHaveAttribute('font-size', '18')
  await expect(page.getByTestId('group-label-font-size')).toHaveValue('18')
  const largerBox = await label.boundingBox()
  expect(largerBox?.height ?? 0).toBeGreaterThan(labelBox.height)

  await page.getByTestId('group-label-font-size').fill('22')
  await expect(text).toHaveAttribute('font-size', '22')

  // Shrinking the frame with the canvas handle re-wraps the label live, before drop.
  const handle = graph.locator('.x6-widget-transform-cursor-se').first()
  await expect(handle).toBeVisible()
  const handleBox = await handle.boundingBox()
  expect(handleBox).not.toBeNull()
  if (!handleBox) return
  const linesBeforeResize = await lines.count()
  await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2)
  await page.mouse.down()
  await page.mouse.move(
    handleBox.x + handleBox.width / 2 - 140,
    handleBox.y + handleBox.height / 2,
    { steps: 8 },
  )
  await expect.poll(async () => lines.count()).toBeGreaterThan(linesBeforeResize)
  await page.mouse.up()
  await expect.poll(async () => lines.count()).toBeGreaterThan(linesBeforeResize)

  const resizedLabel = await label.boundingBox()
  const resizedGroup = await group.boundingBox()
  expect(resizedLabel).not.toBeNull()
  expect(resizedGroup).not.toBeNull()
  if (!resizedLabel || !resizedGroup) return
  expect(resizedLabel.x + resizedLabel.width).toBeLessThanOrEqual(
    resizedGroup.x + resizedGroup.width + 1,
  )

  // The wrapped label text and the chosen size persist in the exported IR.
  const downloadPromise = page.waitForEvent('download')
  await page.keyboard.press('Control+s')
  const download = await downloadPromise
  const downloadPath = await download.path()
  expect(downloadPath).toBeTruthy()
  const exported = JSON.parse(await readFile(downloadPath!, 'utf8')) as {
    groups: Array<{ id: string; label: string; labelFontSize?: number }>
  }
  const saved = exported.groups.find((item) => item.id === 'g1')
  expect(saved?.label).toBe(longLabel)
  expect(saved?.labelFontSize).toBe(22)
  expect(errors).toEqual([])
})
