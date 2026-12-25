import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'

const SINGLE_ENDPOINT_NODE =
  '.canvas-host .x6-node[data-cell-id^="dev_single_endpoint_"]:not([data-cell-id*="__label_"])'

test('adds a bare single-endpoint symbol with one visible port and no labels by default', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/')
  await page.locator('.symbol-card').first().waitFor()
  await page.locator('.tb-btn[title="新建空白画布"]').click()
  await page.getByRole('button', { name: '创建图纸' }).click()
  await expect(page.locator('.sidebar-header .badge')).toHaveText('105')
  await expect(page.locator('.symbol-card')).toHaveCount(105)

  // Discoverable by its Chinese name, with a terminal-dot preview instead of a blank image.
  await page.locator('.sidebar-search').fill('单端点')
  const wrap = page.locator('[data-symbol-id="single_endpoint"]')
  const card = wrap.locator('.symbol-card')
  await expect(card).toBeVisible()
  await expect(card.locator('.symbol-endpoint-preview')).toBeVisible()
  await expect(card.locator('img')).toHaveCount(0)

  // The details dialog shows the same terminal-dot preview and the bilingual description.
  await wrap.locator('.symbol-tool-btn').nth(1).click()
  await expect(page.locator('.symbol-detail-card')).toBeVisible()
  await expect(
    page.locator('.symbol-detail-preview .symbol-endpoint-preview.is-detail'),
  ).toBeVisible()
  await page.locator('.symbol-detail-card .icon-btn').click()
  await expect(page.locator('.symbol-detail-card')).toHaveCount(0)

  // Add it to the canvas: a compact 20×20 device with exactly one port.
  await card.click()
  const node = page.locator(SINGLE_ENDPOINT_NODE).first()
  await expect(node).toBeVisible()
  await expect(node.locator('[port]')).toHaveCount(1)
  const box = await node.boundingBox()
  expect(box?.width).toBeLessThanOrEqual(24)
  expect(box?.height).toBeLessThanOrEqual(24)

  // Nothing else is drawn: the image only carries a transparent placeholder,
  // and the tag / name / pin labels start hidden.
  const image = node.locator('image').first()
  const href = await image.evaluate(
    (el) => el.getAttribute('xlink:href') ?? el.getAttribute('href') ?? '',
  )
  const svg = decodeURIComponent(href)
  expect(svg).toContain('fill="transparent"')
  expect(svg).not.toMatch(/<(line|circle|path|text|polyline|polygon|ellipse)\b/i)
  await expect(node.locator('.x6-port-label')).toHaveText([''])
  await expect(
    page.locator(
      '.canvas-host .x6-node[data-cell-id*="dev_single_endpoint"][data-cell-id*="__label_"]',
    ),
  ).toHaveCount(0)

  // The properties panel opens with all three visibility switches off.
  await expect(page.locator('.tab-btn', { hasText: '属性' })).toHaveClass(/active/)
  const tagToggle = page.getByTestId('device-tag-label-visible')
  const nameToggle = page.getByTestId('device-name-label-visible')
  const pinToggle = page.getByTestId('device-port-labels-visible')
  await expect(tagToggle).not.toBeChecked()
  await expect(nameToggle).not.toBeChecked()
  await expect(pinToggle).not.toBeChecked()

  // Every label can still be turned on from the properties panel.
  await tagToggle.check()
  await expect(
    page.locator(
      '.canvas-host .x6-node[data-cell-id*="dev_single_endpoint"][data-cell-id*="__label_tag"]',
    ),
  ).toHaveText('EP1')
  await nameToggle.check()
  await expect(
    page.locator(
      '.canvas-host .x6-node[data-cell-id*="dev_single_endpoint"][data-cell-id*="__label_name"]',
    ),
  ).toHaveText('单端点')
  await pinToggle.check()
  await expect(node.locator('.x6-port-label')).toHaveText(['1'])

  // Turn them off again; the hidden flags are stored in Device.meta and exported.
  await tagToggle.uncheck()
  await nameToggle.uncheck()
  await pinToggle.uncheck()
  await expect(node.locator('.x6-port-label')).toHaveText([''])
  const downloadPromise = page.waitForEvent('download')
  await page.keyboard.press('Control+s')
  const download = await downloadPromise
  const downloadPath = await download.path()
  expect(downloadPath).toBeTruthy()
  const exported = JSON.parse(await readFile(downloadPath!, 'utf8')) as {
    devices: Array<{
      id: string
      symbolId: string
      width: number
      height: number
      ports: unknown[]
      meta?: Record<string, unknown>
    }>
  }
  const device = exported.devices.find((item) => item.symbolId === 'single_endpoint')
  expect(device).toBeDefined()
  expect(device?.ports).toHaveLength(1)
  expect(device?.width).toBe(20)
  expect(device?.height).toBe(20)
  expect(device?.meta?.tagLabelHidden).toBe(true)
  expect(device?.meta?.nameLabelHidden).toBe(true)
  expect(device?.meta?.portLabelsHidden).toBe(true)

  // The hidden-by-default choice survives a draft restore.
  await page.waitForTimeout(1700)
  await page.reload()
  await expect(page.getByRole('button', { name: /恢复草稿/ })).toBeVisible()
  await page.getByRole('button', { name: /恢复草稿/ }).click()
  const restoredNode = page.locator(SINGLE_ENDPOINT_NODE).first()
  await expect(restoredNode).toBeVisible()
  await expect(restoredNode.locator('.x6-port-label')).toHaveText([''])
  await restoredNode.locator('image').first().click()
  await expect(page.getByTestId('device-tag-label-visible')).not.toBeChecked()
  await expect(page.getByTestId('device-name-label-visible')).not.toBeChecked()
  await expect(page.getByTestId('device-port-labels-visible')).not.toBeChecked()
  expect(errors).toEqual([])
})

test('connects wires directly to the single endpoint port', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/')
  await page.locator('.symbol-card').first().waitFor()
  await page.locator('.tb-btn[title="新建空白画布"]').click()
  await page.getByRole('button', { name: '创建图纸' }).click()
  await page.locator('.sidebar-search').fill('单端点')
  const card = page.locator('[data-symbol-id="single_endpoint"] .symbol-card')
  await card.click()
  await card.click()

  const nodes = page.locator(SINGLE_ENDPOINT_NODE)
  await expect(nodes).toHaveCount(2)
  const from = await nodes.nth(0).locator('[port="1"]').boundingBox()
  const to = await nodes.nth(1).locator('[port="1"]').boundingBox()
  expect(from).not.toBeNull()
  expect(to).not.toBeNull()
  if (!from || !to) return
  const edgeCountBefore = await page.locator('.x6-graph .x6-edge').count()

  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 20 })
  await page.mouse.up()
  await expect
    .poll(() => page.locator('.x6-graph .x6-edge').count())
    .toBeGreaterThan(edgeCountBefore)

  // Both endpoints stay bare: no label cells and no pin names were added by wiring.
  for (const index of [0, 1]) {
    await expect(nodes.nth(index).locator('.x6-port-label')).toHaveText([''])
  }
  await expect(
    page.locator(
      '.canvas-host .x6-node[data-cell-id*="dev_single_endpoint"][data-cell-id*="__label_"]',
    ),
  ).toHaveCount(0)
  expect(errors).toEqual([])
})
