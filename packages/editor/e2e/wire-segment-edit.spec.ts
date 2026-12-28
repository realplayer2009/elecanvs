import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'

test('keeps a wire selected and editable across repeated segment adjustments', async ({ page }) => {
  await page.goto('/')
  const edge = page.locator('.canvas-host .x6-edge[data-cell-id="w1"]')
  const path = edge.locator('path').nth(1)
  await path.waitFor({ state: 'visible' })
  await path.dispatchEvent('mousedown', { bubbles: true, button: 0 })
  await path.dispatchEvent('mouseup', { bubbles: true, button: 0 })
  await path.dispatchEvent('click', { bubbles: true, button: 0 })
  await expect(edge).toHaveClass(/x6-edge-selected/)

  const dragSegment = async () => {
    const handle = page.locator('.x6-edge-tool-segment:visible').first()
    await expect(handle).toBeVisible()
    await expect.poll(async () => (await handle.boundingBox()) !== null).toBe(true)
    const box = await handle.boundingBox()
    expect(box).not.toBeNull()
    await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2)
    await page.mouse.down()
    await page.mouse.move(box!.x + box!.width / 2 + 25, box!.y + box!.height / 2 + 15, {
      steps: 5,
    })
    await page.mouse.up()
  }

  const exportWire = async () => {
    const downloadPromise = page.waitForEvent('download')
    await page.keyboard.press('Control+s')
    const download = await downloadPromise
    const downloadPath = await download.path()
    const doc = JSON.parse(await readFile(downloadPath!, 'utf8')) as {
      wires: Array<{ id: string; vertices?: Array<{ x: number; y: number }> }>
    }
    return doc.wires.find((wire) => wire.id === 'w1')!
  }

  await dragSegment()
  await expect(edge).toHaveClass(/x6-edge-selected/)
  const first = await exportWire()
  expect(first.vertices?.length).toBeGreaterThan(0)

  await dragSegment()
  await expect(edge).toHaveClass(/x6-edge-selected/)
  const second = await exportWire()
  expect(second.vertices).not.toEqual(first.vertices)
})
