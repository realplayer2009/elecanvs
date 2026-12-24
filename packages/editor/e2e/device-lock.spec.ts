import { expect, test } from '@playwright/test'

test('locks a component against accidental movement and unlocks it again', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/')
  const graph = page.locator('.x6-graph').first()
  const device = graph.locator('[data-cell-id="km1"]').first()
  const lockToggle = graph.locator('[data-cell-id="lock:km1"] [data-lock-toggle="true"]').first()
  await expect(device).toBeVisible()
  await expect(lockToggle).toBeVisible()

  const geometry = async () => {
    const box = await device.boundingBox()
    expect(box).not.toBeNull()
    return box!
  }

  const original = await geometry()
  await lockToggle.dispatchEvent('click')
  await expect(page.getByRole('button', { name: '已锁定 · 点击解锁' })).toBeVisible()
  await expect(graph.locator('[data-cell-id="lock:km1"]')).toContainText('🔒')
  await page.waitForTimeout(100)
  await expect(page.getByTitle('等比例放大')).toBeDisabled()

  const locked = await geometry()
  await page.mouse.move(locked.x + locked.width / 2, locked.y + locked.height / 2)
  await page.mouse.down()
  await page.mouse.move(locked.x + locked.width / 2 + 70, locked.y + locked.height / 2 + 45, {
    steps: 8,
  })
  await page.mouse.up()
  await page.keyboard.press('ArrowRight')
  await expect.poll(async () => (await geometry()).x).toBeCloseTo(locked.x, 0)
  await expect.poll(async () => (await geometry()).y).toBeCloseTo(locked.y, 0)

  await lockToggle.dispatchEvent('click')
  await expect(page.getByRole('button', { name: '未锁定 · 点击锁定' })).toBeVisible()
  const unlocked = await geometry()
  await page.mouse.move(unlocked.x + unlocked.width / 2, unlocked.y + unlocked.height / 2)
  await page.mouse.down()
  await page.mouse.move(unlocked.x + unlocked.width / 2 + 70, unlocked.y + unlocked.height / 2 + 45, {
    steps: 8,
  })
  await page.mouse.up()
  await expect.poll(async () => (await geometry()).x).toBeGreaterThan(unlocked.x + 20)
  expect(errors).toEqual([])
})
