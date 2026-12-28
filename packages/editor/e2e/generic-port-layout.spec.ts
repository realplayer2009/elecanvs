import { expect, test } from '@playwright/test'

test('renders generic port labels inside the component body', async ({ page }) => {
  await page.goto('/')
  await page.locator('[data-symbol-id="generic_component"] .symbol-card').click()

  const graph = page.locator('.x6-graph').first()
  const device = graph
    .locator('.x6-node[data-cell-id^="dev_generic_component_"]:not([data-cell-id*="__label_"])')
    .first()
  const deviceBox = await device.locator('image').first().boundingBox()
  expect(deviceBox).not.toBeNull()
  if (!deviceBox) return

  const labels = device.locator('.x6-port-label text')
  await expect(labels).toHaveCount(6)
  for (let index = 0; index < 6; index += 1) {
    const labelBox = await labels.nth(index).boundingBox()
    expect(labelBox).not.toBeNull()
    if (!labelBox) continue
    expect(labelBox.x).toBeGreaterThanOrEqual(deviceBox.x - 1)
    expect(labelBox.y).toBeGreaterThanOrEqual(deviceBox.y - 1)
    expect(labelBox.x + labelBox.width).toBeLessThanOrEqual(deviceBox.x + deviceBox.width + 1)
    expect(labelBox.y + labelBox.height).toBeLessThanOrEqual(deviceBox.y + deviceBox.height + 1)
  }
})

test('enforces minimum spacing, capacity, and saved-symbol persistence', async ({ page }) => {
  await page.goto('/')
  await page.locator('[data-symbol-id="generic_component"] .symbol-card').click()

  const panel = page.locator('.generic-component-panel')
  const heightInput = panel.getByLabel('高度', { exact: true })
  await heightInput.fill('160')
  await heightInput.press('Enter')

  const spacingInput = panel.getByLabel('最小端口间距')
  await spacingInput.fill('40')
  await spacingInput.press('Enter')
  await expect(spacingInput).toHaveValue('40')

  await panel.getByRole('tab', { name: /左边/ }).click()
  const addPort = panel.getByRole('button', { name: /添加端口/ })
  await addPort.click()
  await expect(panel.locator('.generic-port-card')).toHaveCount(3)
  await expect(addPort).toBeDisabled()

  const leftOffsets: number[] = []
  for (const card of await panel.locator('.generic-port-card').all()) {
    if ((await card.getByLabel('侧别').inputValue()) === 'left') {
      leftOffsets.push(Number(await card.locator('input[type="range"]').inputValue()))
    }
  }
  leftOffsets.sort((a, b) => a - b)
  expect(leftOffsets).toHaveLength(3)
  expect(((leftOffsets[1] - leftOffsets[0]) / 100) * 160).toBeGreaterThanOrEqual(39.9)
  expect(((leftOffsets[2] - leftOffsets[1]) / 100) * 160).toBeGreaterThanOrEqual(39.9)

  await panel.getByRole('button', { name: '保存到元件库' }).click()
  const saved = await page.evaluate(() =>
    JSON.parse(window.localStorage.getItem('elecanvs.customSymbols') || '[]'),
  )
  const userSymbols = saved.filter((symbol: { id?: string }) =>
    String(symbol.id ?? '').startsWith('custom_'),
  )
  expect(userSymbols).toHaveLength(1)
  expect(userSymbols[0].minPortSpacing).toBe(40)

  await page.reload()
  await page.locator('[data-symbol-id^="custom_"] .symbol-card').first().click()
  await expect(panel.getByLabel('最小端口间距')).toHaveValue('40')
  await expect(panel.locator('.generic-port-card')).toHaveCount(3)
})

test('snaps an Alt-dragged port to the configured minimum spacing', async ({ page }) => {
  await page.goto('/')
  await page.locator('[data-symbol-id="generic_component"] .symbol-card').click()

  const panel = page.locator('.generic-component-panel')
  const heightInput = panel.getByLabel('高度', { exact: true })
  await heightInput.fill('200')
  await heightInput.press('Enter')
  const spacingInput = panel.getByLabel('最小端口间距')
  await spacingInput.fill('40')
  await spacingInput.press('Enter')

  const graph = page.locator('.x6-graph').first()
  const device = graph
    .locator('.x6-node[data-cell-id^="dev_generic_component_"]:not([data-cell-id*="__label_"])')
    .first()
  const sourceBox = await device.locator('[port="L1"]').boundingBox()
  const targetBox = await device.locator('[port="L2"]').boundingBox()
  expect(sourceBox).not.toBeNull()
  expect(targetBox).not.toBeNull()
  if (!sourceBox || !targetBox) return

  await page.keyboard.down('Alt')
  await page.mouse.move(sourceBox.x + sourceBox.width / 2, sourceBox.y + sourceBox.height / 2)
  await page.mouse.down()
  await page.mouse.move(targetBox.x + targetBox.width / 2, targetBox.y + targetBox.height / 2, {
    steps: 12,
  })
  await page.mouse.up()
  await page.keyboard.up('Alt')

  const firstOffset = Number(
    await panel.locator('.generic-port-card').first().locator('input[type="range"]').inputValue(),
  )
  const secondOffset = Number(
    await panel.locator('.generic-port-card').nth(1).locator('input[type="range"]').inputValue(),
  )
  expect(((secondOffset - firstOffset) / 100) * 200).toBeGreaterThanOrEqual(39.9)
})

test('lets port label font size be customized and auto-arranges a side when adding ports', async ({
  page,
}) => {
  await page.goto('/')
  await page.locator('[data-symbol-id="generic_component"] .symbol-card').click()
  const panel = page.locator('.generic-component-panel')
  const device = page
    .locator('.canvas-host .x6-node[data-cell-id^="dev_generic_component_"]:not([data-cell-id*="__label_"])')
    .first()
  await expect(panel).toBeVisible()

  const fontInput = panel.getByLabel('端口名称字号')
  await fontInput.fill('14')
  await fontInput.press('Enter')
  await expect(fontInput).toHaveValue('14')
  await expect(device.locator('.x6-port .x6-port-label text').first()).toHaveAttribute(
    'font-size',
    '14',
  )

  await panel.getByRole('tab', { name: /左边/ }).click()
  await expect(panel.locator('.generic-port-card')).toHaveCount(2)
  await panel.getByRole('button', { name: /添加端口/ }).click()
  await expect(panel.locator('.generic-port-card')).toHaveCount(3)
  const offsets = (
    await panel.locator('.generic-port-card input[type="range"]').evaluateAll((els) =>
      els.map((el) => Number((el as HTMLInputElement).value)),
    )
  ).sort((a, b) => a - b)
  expect(offsets[1] - offsets[0]).toBeCloseTo(offsets[2] - offsets[1], 0)

  // The chosen font size is kept in the saved symbol definition as well.
  await panel.getByRole('button', { name: '保存到元件库' }).click()
  const saved = await page.evaluate(() =>
    JSON.parse(window.localStorage.getItem('elecanvs.customSymbols') || '[]'),
  )
  const custom = saved.find((symbol: { id?: string }) => String(symbol.id ?? '').startsWith('custom_'))
  expect(custom?.portLabelFontSize).toBe(14)
})
