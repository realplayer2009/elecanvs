import { expect, test } from '@playwright/test'

test('keeps relay bank port labels outside and frameless', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /继电器组/ }).click()
  await page.getByTestId('relay-strip-create').click()
  const device = page
    .locator('.canvas-host .x6-node[data-cell-id^="dev_relay_"]:not([data-cell-id*="__label_"])')
    .first()
  await device.waitFor({ state: 'visible' })

  const result = await device.evaluate((node) => {
    const image = node.querySelector('image') ?? node.querySelector('rect')
    const deviceBox = (image ?? node).getBoundingClientRect()
    const labels = [...node.querySelectorAll('.x6-port')]
      .map((port) => {
        const circle = port.querySelector('[port]')
        const label = port.querySelector('.x6-port-label')
        const background = label?.querySelector('rect')
        if (!circle || !label || !background) return null
        const box = (element: Element) => {
          const rect = element.getBoundingClientRect()
          return { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
        }
        return {
          id: circle.getAttribute('port') || '',
          label: box(label),
          background: {
            ...box(background),
            fill: getComputedStyle(background).fill,
            stroke: getComputedStyle(background).stroke,
          },
        }
      })
      .filter(Boolean)
    return {
      device: {
        x: deviceBox.x,
        y: deviceBox.y,
        width: deviceBox.width,
        height: deviceBox.height,
      },
      labels,
    }
  })

  const overlaps = (a: typeof result.device, b: typeof result.device) =>
    a.x < b.x + b.width - 1 &&
    a.x + a.width > b.x + 1 &&
    a.y < b.y + b.height - 1 &&
    a.y + a.height > b.y + 1

  expect(result.labels.length).toBeGreaterThan(0)
  for (const label of result.labels) {
    expect(overlaps(result.device, label.label), `${label.id} overlaps relay image`).toBe(false)
    expect(label.background.fill).toBe('none')
    expect(label.background.stroke).toBe('none')
  }
})
