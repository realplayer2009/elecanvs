import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'

test('drags a function group label independently and persists its offset', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/')
  const graph = page.locator('.x6-graph').first()
  const group = graph.locator('[data-cell-id="g1"]').first()
  const label = graph.locator('[data-cell-id="g1__label"]').first()
  await expect(group).toBeVisible()
  await expect(label).toBeVisible()

  const groupBefore = await group.boundingBox()
  const labelBefore = await label.boundingBox()
  expect(groupBefore).not.toBeNull()
  expect(labelBefore).not.toBeNull()
  if (!groupBefore || !labelBefore) return

  await page.mouse.move(labelBefore.x + labelBefore.width / 2, labelBefore.y + labelBefore.height / 2)
  await page.mouse.down()
  await page.mouse.move(
    labelBefore.x + labelBefore.width / 2 + 90,
    labelBefore.y + labelBefore.height / 2 + 70,
    { steps: 8 },
  )
  await page.mouse.up()

  await expect.poll(async () => (await label.boundingBox())?.x ?? 0).toBeGreaterThan(
    labelBefore.x + 60,
  )
  await expect.poll(async () => (await label.boundingBox())?.y ?? 0).toBeGreaterThan(
    labelBefore.y + 50,
  )
  const groupAfter = await group.boundingBox()
  expect(groupAfter?.x).toBeCloseTo(groupBefore.x, 0)
  expect(groupAfter?.y).toBeCloseTo(groupBefore.y, 0)
  expect(groupAfter?.width).toBeCloseTo(groupBefore.width, 0)
  expect(groupAfter?.height).toBeCloseTo(groupBefore.height, 0)

  const downloadPromise = page.waitForEvent('download')
  await page.keyboard.press('Control+s')
  const download = await downloadPromise
  const downloadPath = await download.path()
  expect(downloadPath).toBeTruthy()
  const exported = JSON.parse(await readFile(downloadPath!, 'utf8')) as {
    groups: Array<{ id: string; labelDx?: number; labelDy?: number }>
  }
  const saved = exported.groups.find((item) => item.id === 'g1')
  expect(saved?.labelDx).toBeGreaterThan(42)
  expect(saved?.labelDy).toBeGreaterThan(18)
  expect(errors).toEqual([])
})
