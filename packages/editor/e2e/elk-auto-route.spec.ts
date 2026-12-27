import { expect, test } from '@playwright/test'
import path from 'node:path'

const CORPUS_FILE = path.resolve(
  process.cwd(),
  '..',
  '..',
  'examples',
  'circuit-corpus',
  'temperature-control.elecanvs.json',
)

test('ELK layout marks wires as autoRouted trunks and falls back to orthogonal manhattan when an endpoint moves', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))

  await page.setViewportSize({ width: 1600, height: 1000 })
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  await page.locator('.canvas-host .x6-node').first().waitFor()

  // Load temperature-control corpus diagram and run ELK auto layout.
  await page.locator('.tab-btn', { hasText: /导入导出|Import/ }).click()
  await page.locator('.io-file-button input[type="file"]').setInputFiles(CORPUS_FILE)
  const discard = page.getByRole('button', { name: /放弃并继续|Discard/ })
  if ((await discard.count()) > 0 && (await discard.isVisible())) await discard.click()
  await page.locator('.canvas-host .x6-node[data-cell-id="ps1"]').waitFor()

  await page.getByRole('button', { name: /更多操作|More actions/ }).click()
  await page.getByRole('menuitem', { name: /ELK/ }).click()
  await page
    .locator('.statusbar')
    .filter({
      hasText:
        /自动正交布局完成|已自动调整 \d+ 个标签|automatic orthogonal layout complete|Moved \d+ label/,
    })
    .waitFor({ timeout: 15_000 })
  await page.waitForTimeout(400)

  // Select wire w1 (l -> ps1): Properties must report the ELK trunk mode and offer reset.
  const selectWire = async (wireId: string) => {
    const point = await page.evaluate((id) => {
      const el = document.querySelector(`.canvas-host .x6-edge[data-cell-id="${id}"] path`)
      if (!(el instanceof SVGPathElement)) return null
      const len = el.getTotalLength()
      const pt = el.getPointAtLength(len * 0.5)
      const ctm = el.getScreenCTM()
      if (!ctm) return null
      const screenPt = new DOMPoint(pt.x, pt.y).matrixTransform(ctm)
      return { x: screenPt.x, y: screenPt.y }
    }, wireId)
    expect(point).not.toBeNull()
    await page.mouse.click(point!.x, point!.y)
  }

  await selectWire('temperature-control-w1')
  const wireHint = page.locator('.wire-hint')
  await expect(wireHint).toContainText(/自动正交（ELK 干线，\d+ 个折点）/)
  await expect(page.getByRole('button', { name: '重置自动走线' })).toBeVisible()

  // Drag ps1 by (+40, +30): attached ELK routes must clear and fall back to manhattan orthogonally.
  const ps1 = page.locator('.canvas-host .x6-node[data-cell-id="ps1"]')
  const pb = (await ps1.boundingBox())!
  await page.mouse.move(pb.x + pb.width / 2, pb.y + pb.height / 2)
  await page.mouse.down()
  await page.mouse.move(pb.x + pb.width / 2 + 40, pb.y + pb.height / 2 + 30, { steps: 10 })
  await page.mouse.up()
  await page.waitForTimeout(300)

  // Verify no diagonal segments exist on wires attached to ps1.
  const diagonals = await page.evaluate(() => {
    const bad: Array<{ id: string; from: number[]; to: number[] }> = []
    for (const id of [
      'temperature-control-w1',
      'temperature-control-w2',
      'temperature-control-w3',
    ]) {
      const el = document.querySelector(
        `.canvas-host .x6-edge[data-cell-id="${id}"] path.x6-edge-line, .canvas-host .x6-edge[data-cell-id="${id}"] path`,
      )
      const d = el?.getAttribute('d') ?? ''
      const pts = [...d.matchAll(/[ML]\s*([-\d.]+)\s+([-\d.]+)/g)].map((m) => [
        Number(m[1]),
        Number(m[2]),
      ])
      for (let i = 1; i < pts.length; i += 1) {
        const dx = Math.abs(pts[i][0] - pts[i - 1][0])
        const dy = Math.abs(pts[i][1] - pts[i - 1][1])
        if (dx > 8 && dy > 8) bad.push({ id, from: pts[i - 1], to: pts[i] })
      }
    }
    return bad
  })
  expect(diagonals).toEqual([])

  await selectWire('temperature-control-w1')
  await expect(wireHint).toContainText('自动正交（manhattan）')
  await expect(wireHint).not.toContainText('ELK 干线')
  expect(errors).toEqual([])
})
