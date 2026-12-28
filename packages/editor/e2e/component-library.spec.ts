import { expect, test } from '@playwright/test'

const genericDeviceSelector =
  '.x6-node[data-cell-id^="dev_generic_component_"]:not([data-cell-id*="__label_"])'

test('left symbol sidebar scrolls within the available height', async ({ page }) => {
  await page.goto('/')
  const scroll = page.locator('.palette-scroll')
  await expect(scroll).toBeVisible()

  const metrics = await scroll.evaluate((element) => ({
    clientHeight: element.clientHeight,
    scrollHeight: element.scrollHeight,
  }))
  expect(metrics.scrollHeight).toBeGreaterThan(metrics.clientHeight)

  await scroll.evaluate((element) => {
    element.scrollTop = 600
  })
  await expect.poll(() => scroll.evaluate((element) => element.scrollTop)).toBeGreaterThan(0)
})

test('localizes the generic component name and keeps its SVG language-neutral', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'EN' }).click()
  await page.locator('[data-symbol-id="generic_component"] .symbol-card').click()

  const graph = page.locator('.x6-graph').first()
  const nameLabel = graph
    .locator('.x6-node[data-cell-id^="dev_generic_component_"][data-cell-id$="__label_name"]')
    .first()
  await expect(nameLabel).toHaveText('Configurable Custom Component')

  const href = await graph
    .locator(`${genericDeviceSelector} image`)
    .first()
    .getAttribute('xlink:href')
  const svg = decodeURIComponent(href ?? '')
  const svgText = svg
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  expect(svgText).toContain('Configurable Custom Component')
  expect(svg).not.toContain('可配置端口')
})

test('blocks removing a custom symbol while a device still uses it', async ({ page }) => {
  await page.goto('/')
  const symbol = {
    id: 'test_sensor',
    name: '测试传感器',
    nameEn: 'Test Sensor',
    defaultTagPrefix: 'TS',
    category: '自定义符号',
    domain: 'hybrid',
    standard: 'CUSTOM',
    width: 80,
    height: 60,
    accent: '#0f172a',
    svgBody: '<rect x="4" y="4" width="72" height="52" rx="4" fill="white" stroke="#0f172a"/>',
    ports: [{ id: 'A1', label: 'A1', side: 'left', offset: 0.5, electricalType: 'signal_io' }],
  }
  await page.locator('.palette-file-input').setInputFiles({
    name: 'test-sensor.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(symbol)),
  })

  const card = page.locator('[data-symbol-id="test_sensor"] .symbol-card')
  await expect(card).toBeVisible()
  await card.click()
  const graph = page.locator('.x6-graph').first()
  const device = graph
    .locator('.x6-node[data-cell-id^="dev_test_sensor_"]:not([data-cell-id*="__label_"])')
    .first()
  await expect(device).toBeVisible()

  await page.locator('[data-symbol-id="test_sensor"] .symbol-remove-btn').click()
  await expect(card).toBeVisible()
  await expect(page.locator('.statusbar')).toContainText('仍被 1 个设备使用')
  await expect(device.locator('image')).toBeVisible()

  await page.getByRole('button', { name: '删除设备' }).click()
  await page.locator('[data-symbol-id="test_sensor"] .symbol-remove-btn').click()
  await expect(card).toHaveCount(0)
})

test('edits generic port position and electrical type without an intermediate zero', async ({
  page,
}) => {
  await page.goto('/')
  await page.locator('[data-symbol-id="generic_component"] .symbol-card').click()

  const graph = page.locator('.x6-graph').first()
  const device = graph.locator(genericDeviceSelector).first()
  const panel = page.locator('.generic-component-panel')
  const firstPort = panel.locator('.generic-port-card').first()
  const position = firstPort.locator('input[type="number"]')

  await position.fill('')
  await expect(position).toHaveValue('')
  await position.fill('25')
  await position.press('Enter')
  await expect(position).toHaveValue('25')

  const electricalType = firstPort.getByLabel('电气类型')
  await expect(electricalType).toBeVisible()
  await electricalType.click()
  await firstPort.getByRole('option', { name: '电源正极' }).click()
  await graph.locator('[data-cell-id="km1"]').click()
  await device.click()
  await expect(firstPort.getByLabel('电气类型')).toHaveAttribute(
    'data-electrical-type',
    'power_pos',
  )
})

test('records symbols added by drag in recent', async ({ page }) => {
  await page.addInitScript(() => window.localStorage.clear())
  await page.goto('/')

  const source = page.locator('[data-symbol-id="generic_component"] .symbol-card')
  await source.dragTo(page.locator('.canvas-stage'))

  await expect
    .poll(() =>
      page.evaluate(() => JSON.parse(window.localStorage.getItem('elecanvs.recent') ?? '[]')),
    )
    .toContain('generic_component')
  await expect(page.getByRole('button', { name: '最近使用 (1)' })).toBeVisible()
})

test('drops deleted custom symbols from favorite and recent counts', async ({ page }) => {
  await page.addInitScript(() => window.localStorage.clear())
  await page.goto('/')
  const symbol = {
    id: 'test_sensor',
    name: '测试传感器',
    nameEn: 'Test Sensor',
    defaultTagPrefix: 'TS',
    category: '自定义符号',
    domain: 'hybrid',
    standard: 'CUSTOM',
    width: 80,
    height: 60,
    accent: '#0f172a',
    svgBody: '<rect x="4" y="4" width="72" height="52" rx="4" fill="white" stroke="#0f172a"/>',
    ports: [{ id: 'A1', label: 'A1', side: 'left', offset: 0.5, electricalType: 'signal_io' }],
  }
  await page.locator('.palette-file-input').setInputFiles({
    name: 'test-sensor.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(symbol)),
  })

  const card = page.locator('[data-symbol-id="test_sensor"] .symbol-card')
  await expect(card).toBeVisible()
  await page.locator('[data-symbol-id="test_sensor"] .symbol-tool-btn').first().click()
  await expect(page.getByRole('button', { name: '收藏 (1)' })).toBeVisible()
  await card.click()
  await expect(page.getByRole('button', { name: '最近使用 (1)' })).toBeVisible()

  await page.getByRole('button', { name: '删除设备' }).click()
  await page.locator('[data-symbol-id="test_sensor"] .symbol-remove-btn').click()
  await expect(card).toHaveCount(0)
  await expect(page.getByRole('button', { name: '收藏 (0)' })).toBeVisible()
  await expect(page.getByRole('button', { name: '最近使用 (0)' })).toBeVisible()
})

test('saves a configured generic component to the left library for reuse', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/')
  await page.locator('[data-symbol-id="generic_component"] .symbol-card').click()

  const graph = page.locator('.x6-graph').first()
  const genericDevice = graph.locator(genericDeviceSelector).first()
  const panel = page.locator('.generic-component-panel')
  await page.locator('.inspector-body').getByLabel('名称', { exact: true }).fill('Servo Drive')
  await panel.getByLabel('宽度').fill('320')
  await panel.getByLabel('宽度').press('Enter')
  await panel.getByLabel('高度').fill('180')
  await panel.getByLabel('高度').press('Enter')
  await panel.locator('.generic-port-card').first().getByLabel('端口名称').fill('PWR')

  await panel.getByRole('button', { name: '保存到元件库' }).click()
  const customCard = page.locator('[data-symbol-id^="custom_"] .symbol-card').filter({
    hasText: 'Servo Drive',
  })
  await expect(page.locator('[data-palette-group="custom"]')).toContainText('自定义符号')
  await expect(customCard).toBeVisible()
  await expect(page.locator('.statusbar')).toContainText('已保存到元件库：Servo Drive')

  await panel.getByRole('button', { name: '保存到元件库' }).click()
  await expect(page.locator('[data-symbol-id^="custom_"] .symbol-card')).toHaveCount(1)

  await customCard.click()
  const customDevice = graph
    .locator('.x6-node[data-cell-id^="dev_custom_"]:not([data-cell-id*="__label_"])')
    .first()
  await expect(customDevice).toBeVisible()
  await expect(customDevice.locator('image')).toHaveAttribute('width', '320')
  await expect(customDevice.locator('image')).toHaveAttribute('height', '180')
  await expect(customDevice.locator('[port]')).toHaveCount(6)
  await expect(customDevice.locator('.x6-port:has([port="L1"])')).toContainText('PWR')
  await expect(genericDevice).toBeVisible()

  await page.reload()
  await expect(
    page.locator('[data-symbol-id^="custom_"] .symbol-card').filter({ hasText: 'Servo Drive' }),
  ).toBeVisible()
  expect(errors).toEqual([])
})

test('locks generic port geometry and Alt-drag while keeping port metadata editable', async ({
  page,
}) => {
  await page.goto('/')
  await page.locator('[data-symbol-id="generic_component"] .symbol-card').click()

  const graph = page.locator('.x6-graph').first()
  const device = graph.locator(genericDeviceSelector).first()
  await expect(device).toBeVisible()
  const panel = page.locator('.generic-component-panel')
  const firstPort = panel.locator('.generic-port-card').first()
  const position = firstPort.locator('.generic-port-range-row input[type="number"]')
  await position.fill('25')
  await position.press('Enter')
  await expect(position).toHaveValue('25')

  await device.click()
  await page.getByRole('button', { name: '未锁定 · 点击锁定' }).click()
  await expect(page.getByRole('button', { name: '已锁定 · 点击解锁' })).toBeVisible()
  await expect(page.getByTestId('generic-locked-hint')).toContainText('元件已锁定')

  // Geometry controls are disabled while metadata stays editable.
  await expect(panel.getByRole('button', { name: '添加端口' })).toBeDisabled()
  await expect(panel.locator('.generic-port-distribute')).toBeDisabled()
  await expect(panel.locator('.generic-spacing-field input')).toBeDisabled()
  await expect(firstPort.locator('select.generic-port-side')).toBeDisabled()
  await expect(firstPort.locator('button.danger')).toBeDisabled()
  await expect(firstPort.locator('input[type="range"]')).toBeDisabled()
  await expect(position).toBeDisabled()
  await expect(firstPort.getByLabel('端口名称')).toBeEnabled()
  await expect(firstPort.getByLabel('电气类型')).toBeEnabled()

  // Alt+dragging a port is rejected while the device is locked.
  const port = device.locator('.x6-port').first()
  const portBox = await port.boundingBox()
  expect(portBox).not.toBeNull()
  if (portBox) {
    // Dispatch straight onto the port element: the sample diagram may have wire labels
    // stacked above it, which would otherwise receive the pointer event.
    const eventInit = {
      altKey: true,
      button: 0,
      buttons: 1,
      clientX: portBox.x + portBox.width / 2,
      clientY: portBox.y + portBox.height / 2,
      bubbles: true,
      cancelable: true,
    }
    await port.dispatchEvent('mousedown', eventInit)
    await port.dispatchEvent('mouseup', { ...eventInit, buttons: 0 })
  }
  await expect(page.locator('.statusbar')).toContainText('元件已锁定，请先解锁后再调整端口位置')
  await expect(position).toHaveValue('25')

  // Unlocking restores precise port positioning.
  await page.getByRole('button', { name: '已锁定 · 点击解锁' }).click()
  await expect(page.getByTestId('generic-locked-hint')).toHaveCount(0)
  await expect(position).toBeEnabled()
  await position.fill('40')
  await position.press('Enter')
  await expect(position).toHaveValue('40')
})
