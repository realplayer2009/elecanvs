import { expect, test, type Page } from '@playwright/test'

function hasDiagonalLine(pathData: string | null): boolean {
  if (!pathData) return true
  const tokens = pathData.match(/[MLC]|-?(?:\d+\.?\d*|\.\d+)/g) ?? []
  let index = 0
  let current = { x: 0, y: 0 }

  while (index < tokens.length) {
    const command = tokens[index++]
    if (command === 'M' || command === 'L') {
      const x = Number(tokens[index++])
      const y = Number(tokens[index++])
      if (command === 'L' && Math.abs(current.x - x) > 0.01 && Math.abs(current.y - y) > 0.01) {
        return true
      }
      current = { x, y }
    } else if (command === 'C') {
      index += 6
      current = { x: Number(tokens[index - 2]), y: Number(tokens[index - 1]) }
    }
  }

  return false
}

async function openApp(page: Page): Promise<void> {
  await page.goto('/')
  await expect(page.locator('.symbol-card').first()).toBeVisible()
  await expect(page.locator('.canvas-host .x6-node').first()).toBeVisible()
}

test.describe('orthogonal wire routing', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page)
  })

  for (const mode of ['manhattan', 'orth', 'er'] as const) {
    test(`${mode} keeps wire line segments horizontal or vertical`, async ({ page }) => {
      await page.locator('.route-select').selectOption(mode)
      const wire = page.locator('.x6-edge[data-cell-id="w1"]').first()
      await expect(wire).toBeVisible()
      await expect
        .poll(async () => hasDiagonalLine(await wire.locator('path').nth(1).getAttribute('d')))
        .toBe(false)
    })
  }
})
