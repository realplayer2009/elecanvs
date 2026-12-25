import { expect, test } from '@playwright/test'

test.describe('persistence reliability', () => {
  test('shows a visible warning and offers an IR download when IndexedDB fails', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, 'indexedDB', { configurable: true, get: () => undefined })
    })
    await page.goto('/')
    await page.locator('.tb-btn[title="新建空白画布"]').click()
    await page.getByRole('button', { name: '创建图纸' }).click()
    const card = page
      .locator('.symbol-card')
      .filter({ hasText: /接触器|断路器|线圈/ })
      .first()
    await card.scrollIntoViewIfNeeded()
    await card.click()
    await expect(page.locator('.canvas-host .x6-node[data-shape="image"]')).toHaveCount(1)

    const alert = page.locator('.canvas-overlay .pill.warning')
    await expect(alert).toBeVisible({ timeout: 5000 })
    await expect(alert).toContainText('自动保存失败')
    const downloadPromise = page.waitForEvent('download')
    await alert.getByRole('button', { name: '下载 IR' }).click()
    const download = await downloadPromise
    expect(download.suggestedFilename()).toMatch(/\.elecanvs\.json$/)
  })

  test('flushes the draft on visibilitychange before the debounce fires', async ({ page }) => {
    await page.goto('/')
    await page.locator('.tb-btn[title="新建空白画布"]').click()
    await page.getByRole('button', { name: '创建图纸' }).click()
    const card = page
      .locator('.symbol-card')
      .filter({ hasText: /接触器|断路器|线圈/ })
      .first()
    await card.scrollIntoViewIfNeeded()
    await card.click()
    await expect(page.locator('.canvas-host .x6-node[data-shape="image"]')).toHaveCount(1)

    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => 'hidden',
      })
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await page.waitForTimeout(300)
    await page.reload()
    await expect(
      page.locator('.canvas-overlay .pill', { hasText: '发现上次未保存草稿' }),
    ).toBeVisible()
  })
})
