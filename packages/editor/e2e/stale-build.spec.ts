import { expect, test } from '@playwright/test'

test('offers a one-click refresh when a newer build is deployed', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/')
  await expect(page.locator('.x6-graph').first()).toBeVisible()
  await expect(page.getByTestId('stale-build-banner')).toHaveCount(0)

  const response = await page.request.get('/')
  const html = await response.text()
  const staleHtml = html.replace(
    /(<script[^>]*\btype="module"[^>]*\bsrc=")([^"]+)(")/,
    '$1/assets/main-stale-build.js$3',
  )
  expect(staleHtml).not.toBe(html)

  await page.route(
    (url) => url.origin === 'http://127.0.0.1:4173' && url.pathname === '/',
    async (route) => {
      if (route.request().resourceType() === 'fetch') {
        await route.fulfill({
          status: 200,
          contentType: 'text/html; charset=utf-8',
          body: staleHtml,
        })
      } else {
        await route.continue()
      }
    },
  )
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  const banner = page.getByTestId('stale-build-banner')
  await expect(banner).toBeVisible()
  await expect(banner).toContainText('检测到应用已更新')

  await page.unrouteAll({ behavior: 'wait' })
  await page.getByTestId('stale-build-reload').click()
  await expect(page.getByTestId('stale-build-banner')).toHaveCount(0)
  await expect(page.locator('.x6-graph').first()).toBeVisible()
  expect(errors).toEqual([])
})

test('shows a refresh prompt when a lazy chunk fails to load', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.x6-graph').first()).toBeVisible()
  await page.evaluate(() => window.dispatchEvent(new Event('vite:preloadError')))
  const banner = page.getByTestId('stale-build-banner')
  await expect(banner).toBeVisible()
  await expect(banner).toContainText('检测到应用已更新')

  await page.getByTestId('stale-build-reload').click()
  await expect(page.getByTestId('stale-build-banner')).toHaveCount(0)
  await expect(page.locator('.x6-graph').first()).toBeVisible()
})
