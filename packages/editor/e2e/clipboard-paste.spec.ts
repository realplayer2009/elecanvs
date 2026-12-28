import { expect, test } from '@playwright/test'
import type { Locator } from '@playwright/test'

const nodeCenter = async (node: Locator) => {
  const box = await node.boundingBox()
  expect(box).not.toBeNull()
  return { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2, box: box! }
}

test('centres a pasted selection under the mouse cursor', async ({ page }) => {
  await page.goto('/')
  const graph = page.locator('.x6-graph').first()
  const km1 = graph.locator('.x6-node[data-cell-id="km1"]').first()
  await expect(km1).toBeVisible()
  const original = await nodeCenter(km1)

  await km1.click()
  await page.keyboard.press('Control+c')

  const host = await graph.boundingBox()
  expect(host).not.toBeNull()
  const target = { x: host!.x + host!.width * 0.72, y: host!.y + host!.height * 0.7 }
  await page.mouse.move(target.x, target.y)
  await page.keyboard.press('Control+v')

  const pasted = graph.locator('.x6-node[data-cell-id="km1_copy"]').first()
  await expect(pasted).toBeVisible()
  const pastedCenter = await nodeCenter(pasted)
  expect(Math.abs(pastedCenter.x - target.x)).toBeLessThan(10)
  expect(Math.abs(pastedCenter.y - target.y)).toBeLessThan(10)
  // The copy moved away from the original instead of stacking near it.
  expect(Math.hypot(pastedCenter.x - original.x, pastedCenter.y - original.y)).toBeGreaterThan(50)
})

test('centres a context-menu paste on the right-click point', async ({ page }) => {
  await page.goto('/')
  const graph = page.locator('.x6-graph').first()
  const km1 = graph.locator('.x6-node[data-cell-id="km1"]').first()
  await expect(km1).toBeVisible()
  await km1.click()
  await page.keyboard.press('Control+c')

  const host = await graph.boundingBox()
  expect(host).not.toBeNull()
  const target = { x: host!.x + host!.width * 0.7, y: host!.y + host!.height * 0.72 }
  await page.mouse.click(target.x, target.y, { button: 'right' })
  await page.getByRole('menuitem', { name: '粘贴' }).click()

  const pasted = graph.locator('.x6-node[data-cell-id="km1_copy"]').first()
  await expect(pasted).toBeVisible()
  const pastedCenter = await nodeCenter(pasted)
  expect(Math.abs(pastedCenter.x - target.x)).toBeLessThan(10)
  expect(Math.abs(pastedCenter.y - target.y)).toBeLessThan(10)
})
