import { expect, test } from '@playwright/test'

test('locks a component against accidental movement and unlocks it again', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/')
  const graph = page.locator('.x6-graph').first()
  const device = graph.locator('[data-cell-id="km1"]').first()
  await expect(device).toBeVisible()
  // The lock state is intentionally invisible on the canvas: no lock badge node is rendered.
  await expect(graph.locator('[data-cell-id^="lock:"]')).toHaveCount(0)

  const geometry = async () => {
    const box = await device.boundingBox()
    expect(box).not.toBeNull()
    return box!
  }

  const original = await geometry()
  await device.click()
  await page.getByRole('button', { name: '未锁定 · 点击锁定' }).click()
  await expect(page.getByRole('button', { name: '已锁定 · 点击解锁' })).toBeVisible()
  await expect(graph.locator('[data-cell-id^="lock:"]')).toHaveCount(0)
  await expect(graph.locator('[data-lock-toggle]')).toHaveCount(0)
  await page.waitForTimeout(100)
  await expect(page.getByTitle('等比例放大')).toBeDisabled()

  const locked = await geometry()
  await page.mouse.move(locked.x + locked.width / 2, locked.y + locked.height / 2)
  await page.mouse.down()
  await page.mouse.move(locked.x + locked.width / 2 + 70, locked.y + locked.height / 2 + 45, {
    steps: 8,
  })
  await expect.poll(async () => (await geometry()).x).toBeCloseTo(locked.x, 0)
  await expect.poll(async () => (await geometry()).y).toBeCloseTo(locked.y, 0)
  await page.mouse.up()
  await page.keyboard.press('ArrowRight')
  await expect.poll(async () => (await geometry()).x).toBeCloseTo(locked.x, 0)
  await expect.poll(async () => (await geometry()).y).toBeCloseTo(locked.y, 0)

  await page.getByRole('button', { name: '已锁定 · 点击解锁' }).click()
  await expect(page.getByRole('button', { name: '未锁定 · 点击锁定' })).toBeVisible()
  const unlocked = await geometry()
  await page.mouse.move(unlocked.x + unlocked.width / 2, unlocked.y + unlocked.height / 2)
  await page.mouse.down()
  await page.mouse.move(
    unlocked.x + unlocked.width / 2 + 70,
    unlocked.y + unlocked.height / 2 + 45,
    {
      steps: 8,
    },
  )
  await page.mouse.up()
  await expect.poll(async () => (await geometry()).x).toBeGreaterThan(unlocked.x + 20)
  expect(errors).toEqual([])
})

test('refuses to delete a locked device until it is unlocked', async ({ page }) => {
  await page.goto('/')
  const graph = page.locator('.x6-graph').first()
  const device = graph.locator('[data-cell-id="km1"]').first()
  await expect(device).toBeVisible()

  await device.click()
  await page.getByRole('button', { name: '未锁定 · 点击锁定' }).click()
  await expect(page.getByRole('button', { name: '已锁定 · 点击解锁' })).toBeVisible()
  await expect(graph.locator('[data-cell-id^="lock:"]')).toHaveCount(0)

  // Properties-panel delete button is disabled while locked.
  const lockedButton = page.getByRole('button', { name: '已锁定', exact: true })
  await expect(lockedButton).toBeDisabled()

  // Context menu delete is disabled while locked.
  await device.click({ button: 'right' })
  const lockedMenuDelete = page.getByRole('menuitem', { name: /删除（已锁定）/ })
  await expect(lockedMenuDelete).toBeVisible()
  await expect(lockedMenuDelete).toBeDisabled()
  await page.keyboard.press('Escape')

  // Delete / Backspace skips locked devices and reports it.
  await device.click()
  await page.keyboard.press('Delete')
  await page.keyboard.press('Backspace')
  await expect(device).toBeVisible()
  await expect(page.locator('.statusbar')).toContainText('已跳过 1 个锁定元件')

  // Unlocking restores deletion.
  await page.getByRole('button', { name: '已锁定 · 点击解锁' }).click()
  await expect(page.getByRole('button', { name: '未锁定 · 点击锁定' })).toBeVisible()
  await device.click()
  await page.getByRole('button', { name: '删除设备' }).click()
  await expect(graph.locator('[data-cell-id="km1"]')).toHaveCount(0)
})
