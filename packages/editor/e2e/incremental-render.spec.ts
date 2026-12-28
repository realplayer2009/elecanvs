import { expect, test } from '@playwright/test'

test('updates an edited device in place without rebuilding the graph', async ({ page }) => {
  await page.goto('/')
  const graph = page.locator('.x6-graph').first()
  const device = graph.locator('[data-cell-id="km1"]').first()
  await expect(device).toBeVisible()

  await device.evaluate((element) => {
    ;(element as HTMLElement).dataset.incrementalProbe = 'keep'
  })
  await device.click()
  await page.getByTitle('等比例放大').click()
  await expect(page.getByTestId('device-scale-input')).toHaveValue('120')

  await expect(device).toHaveAttribute('data-incremental-probe', 'keep')
  await expect(graph.locator('[data-cell-id="km1"]')).toHaveCount(1)
})

test('keeps the same graph instance while an AI patch preview is open', async ({ page }) => {
  await page.goto('/')
  const sample = page.locator('.toolbar-select').first()
  await sample.selectOption('10kv')
  await expect(sample).toHaveValue('10kv')

  const graph = page.locator('.x6-graph').first()
  await expect(graph.locator('.x6-node').first()).toBeVisible()
  await graph.evaluate((element) => {
    ;(element as HTMLElement).dataset.previewProbe = 'keep'
  })

  await page.locator('.tab-btn', { hasText: 'AI 补丁' }).click()
  await page.getByRole('button', { name: '预览 Diff' }).click()
  await expect(page.locator('.pill.diff')).toBeVisible()
  await expect(graph).toHaveAttribute('data-preview-probe', 'keep')
})
