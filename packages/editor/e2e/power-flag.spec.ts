import { expect, test } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'

const POWER_FLAG_L1_NODE =
  '.canvas-host .x6-node[data-cell-id^="dev_power_flag_l1_"]:not([data-cell-id*="__label_"])'
const POWER_FLAG_N_NODE =
  '.canvas-host .x6-node[data-cell-id^="dev_power_flag_n_"]:not([data-cell-id*="__label_"])'

async function imageSvg(node: Locator): Promise<string> {
  const image = node.locator('image').first()
  await expect(image).toBeVisible()
  const href = await image.evaluate(
    (el) => el.getAttribute('xlink:href') ?? el.getAttribute('href') ?? '',
  )
  return decodeURIComponent(href)
}

test.describe('single-terminal power flags', () => {
  test('adds a frameless single-port L1 flag and keeps custom text across draft restore', async ({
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

    // The new power flags are discoverable through search and live in the power category.
    await page.locator('.sidebar-search').fill('L1')
    const card = page.locator('[data-symbol-id="power_flag_l1"] .symbol-card')
    await expect(card).toBeVisible()
    await card.click()

    const node = page.locator(POWER_FLAG_L1_NODE).first()
    await expect(node).toBeVisible()
    await node.click({ position: { x: 22, y: 18 } })
    await expect(page.locator('.tab-btn', { hasText: '属性' })).toHaveClass(/active/)

    // Compact 56×46 image, one bottom port, no frame and no boxed port label.
    expect(decodeURIComponent((await card.locator('img').getAttribute('src')) ?? '')).toContain(
      '>L1</text>',
    )
    await expect(node.locator('[port]')).toHaveCount(1)
    expect(await node.locator('.x6-port-label').allTextContents()).toEqual([''])
    await expect(
      page.locator('.x6-node[data-cell-id*="dev_power_flag_l1"][data-cell-id*="__label_"]'),
    ).toHaveCount(0)
    expect(await imageSvg(node)).toContain('>L1</text>')
    expect(await imageSvg(node)).not.toContain('<rect')

    // Edit the text inside the symbol; the live SVG updates and XML is escaped.
    const input = page.getByTestId('power-flag-text')
    await expect(input).toHaveValue('L1')
    await input.fill('L11 & QF1')
    await expect.poll(async () => imageSvg(node)).toContain('>L11 &amp; QF1</text>')
    await expect(node.locator('[port]')).toHaveCount(1)
    expect(await node.locator('.x6-port-label').allTextContents()).toEqual([''])

    // Wait for the debounced IndexedDB draft write, reload, and restore the draft.
    await page.waitForTimeout(1700)
    await page.reload()
    await expect(page.getByRole('button', { name: /恢复草稿/ })).toBeVisible()
    await page.getByRole('button', { name: /恢复草稿/ }).click()
    const restored = page.locator(POWER_FLAG_L1_NODE).first()
    await expect(restored).toBeVisible()
    await restored.click({ position: { x: 22, y: 18 } })
    await expect(page.getByTestId('power-flag-text')).toHaveValue('L11 & QF1')
    await expect.poll(async () => imageSvg(restored)).toContain('>L11 &amp; QF1</text>')
    await expect(restored.locator('[port]')).toHaveCount(1)
    expect(errors).toEqual([])
  })

  test('defaults N flag to N and allows clearing the inner text', async ({ page }) => {
    await page.goto('/')
    await page.locator('.symbol-card').first().waitFor()
    await page.locator('.tb-btn[title="新建空白画布"]').click()
    await page.getByRole('button', { name: '创建图纸' }).click()
    await page.locator('.sidebar-search').fill('零线')
    await page.locator('[data-symbol-id="power_flag_n"] .symbol-card').click()
    const node = page.locator(POWER_FLAG_N_NODE).first()
    await expect(node).toBeVisible()
    await node.click({ position: { x: 22, y: 18 } })
    const input = page.getByTestId('power-flag-text')
    await expect(input).toHaveValue('N')
    expect(await imageSvg(node)).toContain('>N</text>')

    await input.fill('')
    await expect.poll(async () => imageSvg(node)).not.toContain('<text')
    await input.fill('中性线')
    await expect.poll(async () => imageSvg(node)).toContain('>中性线</text>')
    await expect(node.locator('[port]')).toHaveCount(1)
  })

  test('adds a generic 电源 flag with no inner text and accepts optional custom text', async ({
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

    await page.locator('.sidebar-search').fill('电源')
    const card = page.locator('[data-symbol-id="power_flag_generic"] .symbol-card')
    await expect(card).toBeVisible()
    await expect(card).toContainText('电源')
    await expect(card).not.toContainText('+24V')
    const preview = decodeURIComponent((await card.locator('img').getAttribute('src')) ?? '')
    expect(preview).not.toContain('<text')
    expect(preview).not.toContain('+24V')

    await card.click()
    const node = page
      .locator(
        '.canvas-host .x6-node[data-cell-id^="dev_power_flag_generic_"]:not([data-cell-id*="__label_"])',
      )
      .first()
    await expect(node).toBeVisible()
    await expect(node.locator('[port]')).toHaveCount(1)
    expect(await imageSvg(node)).not.toContain('<text')

    await node.click({ position: { x: 22, y: 18 } })
    await expect(page.locator('.tab-btn', { hasText: '属性' })).toHaveClass(/active/)
    const input = page.getByTestId('power-flag-text')
    await expect(input).toHaveValue('')
    await expect(input).toHaveAttribute('placeholder', '')
    // Power flags draw their own text instead of canvas tag/name labels.
    await expect(
      page.locator(
        '.canvas-host .x6-node[data-cell-id^="dev_power_flag_generic_"][data-cell-id*="__label_"]',
      ),
    ).toHaveCount(0)
    await expect(page.getByRole('textbox', { name: '名称', exact: true })).toHaveValue('电源')
    await expect(page.getByTestId('device-label-toggles')).toHaveCount(0)

    // The blank generic flag can still be given any power text when needed.
    await input.fill('VCC')
    await expect.poll(async () => imageSvg(node)).toContain('>VCC</text>')
    await input.fill('')
    await expect.poll(async () => imageSvg(node)).not.toContain('<text')
    expect(errors).toEqual([])
  })
})
