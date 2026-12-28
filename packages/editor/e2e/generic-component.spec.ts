import { expect, test } from '@playwright/test'

test('configures a custom component size and four-sided ports', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/')
  await page.locator('[data-symbol-id="generic_component"] .symbol-card').click()

  const graph = page.locator('.x6-graph').first()
  const panel = page.locator('.generic-component-panel')
  const device = graph
    .locator('.x6-node[data-cell-id^="dev_generic_component_"]:not([data-cell-id*="__label_"])')
    .first()
  await expect(panel).toBeVisible()
  await expect(device).toBeVisible()
  await expect(panel.locator('.generic-port-card')).toHaveCount(2)

  const widthInput = panel.locator('.generic-size-grid input').nth(0)
  const heightInput = panel.locator('.generic-size-grid input').nth(1)
  await widthInput.click()
  await page.keyboard.press('ControlOrMeta+A')
  await page.keyboard.press('Backspace')
  await widthInput.pressSequentially('500')
  await widthInput.press('Enter')
  await expect(widthInput).toHaveValue('500')
  await heightInput.click()
  await page.keyboard.press('ControlOrMeta+A')
  await page.keyboard.press('Backspace')
  await heightInput.pressSequentially('200')
  await heightInput.press('Enter')
  await expect(heightInput).toHaveValue('200')
  await expect.poll(() => device.locator('image').getAttribute('width')).toBe('500')
  await expect.poll(() => device.locator('image').getAttribute('height')).toBe('200')

  const firstPort = panel.locator('.generic-port-card[data-port-id="L1"]')
  await firstPort.getByLabel('端口名称').fill('PWR24')
  await expect(device.locator('.x6-port:has([port="L1"])')).toContainText('PWR24')
  await firstPort.getByLabel('侧别').selectOption('top')
  await expect(device.locator('[port="L1"]')).toHaveAttribute('port-group', 'top')
  await expect(panel.locator('.generic-port-card')).toHaveCount(1)
  await panel.getByRole('tab', { name: /上边/ }).click()
  const movedPort = panel.locator('.generic-port-card[data-port-id="L1"]')
  await movedPort.locator('input[type="number"]').fill('25')
  await expect(movedPort.locator('input[type="number"]')).toHaveValue('25')

  await panel.getByRole('tab', { name: /右边/ }).click()
  await expect(panel.locator('.generic-port-card')).toHaveCount(2)
  await panel.getByRole('button', { name: /添加端口/ }).click()
  await expect(panel.locator('.generic-port-card')).toHaveCount(3)
  await expect(device.locator('[port="R3"]')).toBeVisible()

  await panel.locator('.generic-port-card').last().getByTitle('删除端口').click()
  await expect(panel.locator('.generic-port-card')).toHaveCount(2)
  await panel.getByRole('button', { name: '按侧均分端口' }).click()

  await graph.locator('[data-cell-id="km1"]').click()
  await device.click()
  await expect(widthInput).toHaveValue('500')
  await panel.getByRole('tab', { name: /上边/ }).click()
  await expect(panel.locator('.generic-port-card[data-port-id="L1"]').getByLabel('端口名称')).toHaveValue('PWR24')
  expect(errors).toEqual([])
})

test('repositions a custom port with Alt-drag and connects two custom components', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/')
  const symbol = page.locator('[data-symbol-id="generic_component"] .symbol-card')
  await symbol.click()
  await symbol.click()

  const graph = page.locator('.x6-graph').first()
  const devices = graph.locator(
    '.x6-node[data-cell-id^="dev_generic_component_"]:not([data-cell-id*="__label_"])',
  )
  await expect(devices).toHaveCount(2)
  const source = devices.nth(0)
  const target = devices.nth(1)
  const panel = page.locator('.generic-component-panel')
  const firstPort = panel.locator('.generic-port-card').first()
  const before = Number(await firstPort.locator('input[type="number"]').inputValue())

  const sourcePortBox = await source.locator('[port="L1"]').boundingBox()
  expect(sourcePortBox).not.toBeNull()
  if (!sourcePortBox) return
  await page.keyboard.down('Alt')
  await page.mouse.move(
    sourcePortBox.x + sourcePortBox.width / 2,
    sourcePortBox.y + sourcePortBox.height / 2,
  )
  await page.mouse.down()
  await page.mouse.move(
    sourcePortBox.x + sourcePortBox.width / 2,
    sourcePortBox.y + sourcePortBox.height / 2 + 55,
    { steps: 12 },
  )
  const draggedPortBox = await source.locator('[port="L1"]').boundingBox()
  expect(draggedPortBox).not.toBeNull()
  if (draggedPortBox) expect(draggedPortBox.y).toBeGreaterThan(sourcePortBox.y + 20)
  await page.mouse.up()
  await page.keyboard.up('Alt')
  await expect
    .poll(async () => Number(await firstPort.locator('input[type="number"]').inputValue()))
    .not.toBe(before)

  const edgeCount = await graph.locator('.x6-edge').count()
  const from = await source.locator('[port="L1"]').boundingBox()
  const to = await target.locator('[port="L1"]').boundingBox()
  expect(from).not.toBeNull()
  expect(to).not.toBeNull()
  if (!from || !to) return
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 20 })
  await page.mouse.up()
  await expect.poll(() => graph.locator('.x6-edge').count()).toBeGreaterThan(edgeCount)
  expect(errors).toEqual([])
})

test('wraps explicit line breaks and long component names inside the symbol body', async ({
  page,
}) => {
  await page.goto('/')
  await page.locator('[data-symbol-id="generic_component"] .symbol-card').click()
  const device = page
    .locator('.canvas-host .x6-node[data-cell-id^="dev_generic_component_"]:not([data-cell-id*="__label_"])')
    .first()
  await expect(device).toBeVisible()
  const nameInput = page.getByTestId('device-name-input')
  const readRows = async () => {
    const href = await device.locator('image').getAttribute('xlink:href')
    const svg = decodeURIComponent(href?.split(',')[1] ?? '')
    return [...svg.matchAll(/<tspan[^>]*>(.*?)<\/tspan>/g)].map((row) => row[1])
  }

  await nameInput.fill('第一行\n第二行')
  await expect.poll(readRows).toEqual(['第一行', '第二行'])

  const longName = '这是一个很长的通用元件名称用于自动换行'
  await nameInput.fill(longName)
  await expect.poll(async () => (await readRows()).length).toBeGreaterThan(1)
  expect((await readRows()).join('')).toBe(longName)
})
