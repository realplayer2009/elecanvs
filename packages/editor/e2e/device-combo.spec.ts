import { expect, test } from '@playwright/test'

const statusText = async (page: import('@playwright/test').Page) =>
  (await page.locator('.statusbar').innerText()).split('\n')[0] ?? ''

const visibleComboCount = (graph: import('@playwright/test').Locator) =>
  graph.locator('.x6-node[data-cell-id^="combo_"]:not([data-cell-id$="__label"]):visible').count()

test('moves a combo as one unit and deletes it while focus sits on a toolbar button', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/')
  const graph = page.locator('.x6-graph').first()
  const sb1 = graph.locator('[data-cell-id="sb1"]').first()
  const km1 = graph.locator('[data-cell-id="km1"]').first()
  await expect(sb1).toBeVisible()
  await expect(km1).toBeVisible()

  await sb1.click()
  await km1.click({ modifiers: ['Shift'] })
  await page.getByTestId('combo-create-btn').click()
  await expect(graph.locator('[data-cell-id="combo_1"]')).toHaveCount(1)
  await expect(page.getByTestId('combo-detach-btn')).toBeVisible()

  const before = { sb1: await sb1.boundingBox(), km1: await km1.boundingBox() }
  expect(before.sb1).not.toBeNull()
  expect(before.km1).not.toBeNull()
  await page.mouse.move(before.sb1!.x + before.sb1!.width / 2, before.sb1!.y + before.sb1!.height / 2)
  await page.mouse.down()
  await page.mouse.move(
    before.sb1!.x + before.sb1!.width / 2 + 60,
    before.sb1!.y + before.sb1!.height / 2 + 40,
    { steps: 8 },
  )
  await page.mouse.up()
  await page.waitForTimeout(200)
  const afterMove = { sb1: await sb1.boundingBox(), km1: await km1.boundingBox() }
  expect(afterMove.sb1!.x - before.sb1!.x).toBeGreaterThan(20)
  expect(afterMove.km1!.x - before.km1!.x).toBeCloseTo(afterMove.sb1!.x - before.sb1!.x, 0)
  expect(afterMove.km1!.y - before.km1!.y).toBeCloseTo(afterMove.sb1!.y - before.sb1!.y, 0)

  // Delete while keyboard focus sits on a toolbar button (not the canvas container).
  await expect(page.getByTestId('combo-detach-btn')).toBeVisible()
  await page.getByTestId('combo-detach-btn').focus()
  await page.keyboard.press('Delete')
  await expect(sb1).toHaveCount(0)
  await expect(km1).toHaveCount(0)
  await expect(graph.locator('[data-cell-id="combo_1"]')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('copies, pastes and duplicates a combo as a whole', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/')
  const graph = page.locator('.x6-graph').first()
  const sb1 = graph.locator('[data-cell-id="sb1"]').first()
  const km1 = graph.locator('[data-cell-id="km1"]').first()
  await expect(sb1).toBeVisible()

  await sb1.click()
  await km1.click({ modifiers: ['Shift'] })
  await page.getByTestId('combo-create-btn').click()
  await expect.poll(() => visibleComboCount(graph)).toBe(1)

  await page.keyboard.press('Control+c')
  await page.keyboard.press('Control+v')
  await expect(graph.locator('[data-cell-id="combo_1_copy"]').first()).toBeVisible()
  await expect.poll(() => visibleComboCount(graph)).toBe(2)
  await expect(graph.locator('[data-cell-id="sb1_copy"]').first()).toBeVisible()
  await expect(graph.locator('[data-cell-id="km1_copy"]').first()).toBeVisible()
  await page.waitForTimeout(250)

  await page.keyboard.press('Control+d')
  await expect.poll(() => visibleComboCount(graph)).toBe(3)
  await expect(graph.locator('[data-cell-id="combo_1_copy_2"]').first()).toBeVisible()
  await expect(graph.locator('[data-cell-id="sb1_copy_2"]').first()).toBeVisible()
  await expect(graph.locator('[data-cell-id="km1_copy_2"]').first()).toBeVisible()
  expect(errors).toEqual([])
})

test('a locked member freezes the whole combo against dragging and Delete until unlocked', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/')
  const graph = page.locator('.x6-graph').first()
  const sb1 = graph.locator('[data-cell-id="sb1"]').first()
  const km1 = graph.locator('[data-cell-id="km1"]').first()
  await expect(sb1).toBeVisible()

  await sb1.click()
  await km1.click({ modifiers: ['Shift'] })
  await page.getByTestId('combo-create-btn').click()
  await expect(graph.locator('[data-cell-id="combo_1"]')).toHaveCount(1)
  // The last clicked device (km1) stays the primary selection; lock it.
  await page.getByRole('button', { name: '未锁定 · 点击锁定' }).click()
  await expect(page.getByRole('button', { name: '已锁定 · 点击解锁' })).toBeVisible()

  const before = { sb1: await sb1.boundingBox(), km1: await km1.boundingBox() }
  await page.mouse.move(before.sb1!.x + before.sb1!.width / 2, before.sb1!.y + before.sb1!.height / 2)
  await page.mouse.down()
  await page.mouse.move(
    before.sb1!.x + before.sb1!.width / 2 + 70,
    before.sb1!.y + before.sb1!.height / 2 + 45,
    { steps: 8 },
  )
  await page.mouse.up()
  await page.waitForTimeout(250)
  const after = { sb1: await sb1.boundingBox(), km1: await km1.boundingBox() }
  expect(after.sb1!.x).toBeCloseTo(before.sb1!.x, 0)
  expect(after.sb1!.y).toBeCloseTo(before.sb1!.y, 0)
  expect(after.km1!.x).toBeCloseTo(before.km1!.x, 0)
  expect(after.km1!.y).toBeCloseTo(before.km1!.y, 0)
  expect(await statusText(page)).toContain('锁定')

  // Delete is refused while a combo member is locked, even when focus is on the inspector button.
  await page.getByRole('button', { name: '已锁定 · 点击解锁' }).focus()
  await page.keyboard.press('Delete')
  await page.waitForTimeout(150)
  await expect(sb1).toBeVisible()
  await expect(km1).toBeVisible()
  await expect(graph.locator('[data-cell-id="combo_1"]')).toHaveCount(1)
  expect(await statusText(page)).toContain('已跳过')

  // Unlock, re-select the combo and delete it while focus sits on a toolbar button.
  await page.getByRole('button', { name: '已锁定 · 点击解锁' }).click()
  await expect(page.getByRole('button', { name: '未锁定 · 点击锁定' })).toBeVisible()
  await sb1.click()
  await expect(page.getByTestId('combo-detach-btn')).toBeVisible()
  await page.getByTestId('combo-detach-btn').focus()
  await page.keyboard.press('Delete')
  await expect(sb1).toHaveCount(0)
  await expect(km1).toHaveCount(0)
  await expect(graph.locator('[data-cell-id="combo_1"]')).toHaveCount(0)
  expect(errors).toEqual([])
})
