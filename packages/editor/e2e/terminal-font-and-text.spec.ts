import { expect, test } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'

interface ErrorCollectors {
  consoleErrors: string[]
  pageErrors: string[]
}

function attachCollectors(page: Page): ErrorCollectors {
  const collectors: ErrorCollectors = { consoleErrors: [], pageErrors: [] }
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return
    const locUrl = msg.location()?.url ?? ''
    if (locUrl.endsWith('/favicon.ico') && msg.text().includes('404')) return
    collectors.consoleErrors.push(locUrl ? `${msg.text()} (${locUrl})` : msg.text())
  })
  page.on('pageerror', (error) => collectors.pageErrors.push(error.message || String(error)))
  return collectors
}

async function openApp(page: Page) {
  await page.goto('/')
  await expect(page.locator('.symbol-card').first()).toBeVisible()
  await expect(page.locator('.canvas-host .x6-node').first()).toBeVisible()
}

/** Decoded SVG inside the terminal strip node's `<image>` element. */
async function terminalImageSvg(node: Locator): Promise<string> {
  const image = node.locator('image').first()
  const href = await image.evaluate(
    (el) => el.getAttribute('xlink:href') ?? el.getAttribute('href') ?? '',
  )
  return decodeURIComponent(href)
}

test.describe('terminal strip font size and prominent text tool', () => {
  test('terminal label font size auto-scales, overrides and clears back to auto', async ({
    page,
  }) => {
    const errors = attachCollectors(page)
    await openApp(page)

    await page.locator('.tab-btn', { hasText: '端子排' }).click()
    await page.locator('.field select').first().selectOption('X1')

    const box = page.locator('.term-config-box')
    await expect(box).toBeVisible()
    const pitchInput = page.locator('#terminal-unit-pitch')
    const fontInput = page.getByTestId('terminal-font-size')
    const apply = box.getByRole('button', { name: '应用参数' })
    const device = page.locator('.canvas-host .x6-node[data-cell-id="x1"]').first()

    // Blank font size with pitch 140 → auto 21px placeholder and 21px rendered labels.
    await pitchInput.fill('140')
    await expect(fontInput).toHaveValue('')
    await expect(fontInput).toHaveAttribute('placeholder', '自动 (21px)')
    await apply.click()
    await expect.poll(async () => terminalImageSvg(device)).toContain('font-size="21"')
    await expect(fontInput).toHaveValue('')

    // Explicit 18px override wins over the auto scale.
    await fontInput.fill('18')
    await expect(fontInput).toHaveValue('18')
    await apply.click()
    await expect.poll(async () => terminalImageSvg(device)).toContain('font-size="18"')

    // Clearing the field restores pitch-based auto scaling (21px at pitch 140).
    await fontInput.fill('')
    await expect(fontInput).toHaveValue('')
    await expect(fontInput).toHaveAttribute('placeholder', '自动 (21px)')
    await apply.click()
    await expect.poll(async () => terminalImageSvg(device)).toContain('font-size="21"')
    await expect(page.locator('.term-config-ok')).toBeVisible()

    expect(errors.pageErrors).toEqual([])
    expect(errors.consoleErrors, `console errors: ${errors.consoleErrors.join('\n')}`).toEqual([])
  })

  test('topbar text button adds a multi-line annotation with font presets and background card', async ({
    page,
  }) => {
    const errors = attachCollectors(page)
    await openApp(page)

    await page.getByTestId('topbar-add-text').click()
    const input = page.getByTestId('text-annotation-input')
    await expect(input).toBeVisible()
    await input.fill('进线柜 1# 说明\n第二行注意相序')

    const node = page.locator('.canvas-host .x6-node[data-cell-id^="txt"]').first()
    await expect(node).toBeVisible()
    await expect(node).toContainText('进线柜')

    // Preset 24px updates both the input and the rendered label.
    await page.getByTestId('text-annotation-font-size-preset-24').click()
    await expect(page.getByTestId('text-annotation-font-size')).toHaveValue('24')
    await expect(node.locator('text').first()).toHaveAttribute('font-size', '24')

    // Background card is off by default, then toggles on to a visible fill + border.
    const body = node.locator('rect').first()
    await expect(body).toHaveAttribute('fill', 'transparent')
    await page.getByTestId('text-annotation-bg').check()
    await expect(body).toHaveAttribute('fill', '#ffffff')
    await expect(body).toHaveAttribute('stroke', '#cbd5e1')
    await expect(body).toHaveAttribute('rx', '6')
    await expect(node).toContainText('第二行注意相序')

    expect(errors.pageErrors).toEqual([])
    expect(errors.consoleErrors, `console errors: ${errors.consoleErrors.join('\n')}`).toEqual([])
  })
})
