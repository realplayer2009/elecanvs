import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'

test('exported SVG hoists rotations onto rotated image nodes for external converters', async ({
  page,
}) => {
  await page.goto('/')
  const device = page.locator('.canvas-host .x6-node[data-cell-id="km1"]').first()
  await expect(device).toBeVisible()
  await device.click()
  await page.locator('button[title="顺时针旋转 90°"]').click()
  await expect(device).toHaveAttribute('transform', /rotate\(90,/)

  await page.getByTestId('export-menu-btn').click()
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: '导出 SVG' }).click()
  const download = await downloadPromise
  const svgPath = await download.path()
  expect(svgPath).toBeTruthy()
  const svgText = await readFile(svgPath!, 'utf8')

  const result = await page.evaluate((markup) => {
    const doc = new DOMParser().parseFromString(markup, 'image/svg+xml')
    const xlinkNs = 'http://www.w3.org/1999/xlink'
    const images = Array.from(doc.querySelectorAll('image'))
    const svgImages = images.filter((image) =>
      (image.getAttribute('href') ?? image.getAttributeNS(xlinkNs, 'href') ?? '').startsWith(
        'data:image/svg+xml',
      ),
    )
    const rotatedAncestors: string[] = []
    const hoistedTransforms: string[] = []
    for (const image of svgImages) {
      let node = image.parentElement
      let rotatedAncestor = false
      while (node && node.tagName.toLowerCase() !== 'svg') {
        const transform = node.getAttribute('transform') ?? ''
        if (/rotate\(/.test(transform) && !/rotate\(\s*180([,\s)]|$)/.test(transform)) {
          rotatedAncestor = true
        }
        node = node.parentElement
      }
      if (rotatedAncestor) rotatedAncestors.push(image.getAttribute('transform') ?? '')
      const own = image.getAttribute('transform') ?? ''
      if (own.startsWith('matrix(')) hoistedTransforms.push(own)
    }
    return {
      parseError: doc.querySelector('parsererror') !== null,
      svgImageCount: svgImages.length,
      rotatedAncestors,
      hoistedTransforms,
      rotatedNodeTransform:
        doc.querySelector('[data-cell-id="km1"]')?.getAttribute('transform') ?? '',
    }
  }, svgText)

  expect(result.parseError).toBe(false)
  expect(result.svgImageCount).toBeGreaterThan(0)
  expect(result.rotatedAncestors).toEqual([])
  expect(result.hoistedTransforms.length).toBeGreaterThan(0)
  expect(result.rotatedNodeTransform).toMatch(/rotate\(90,/)
})
