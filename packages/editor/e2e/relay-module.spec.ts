import { expect, test } from '@playwright/test'

for (const variant of [
  { symbolId: 'relay_module_1co', height: '120', contacts: ['11', '12', '14'] },
  { symbolId: 'relay_module', height: '168', contacts: ['11', '12', '14', '21', '22', '24'] },
]) {
  test(`separates ${variant.symbolId} coil terminals from changeover contact terminals`, async ({
    page,
  }) => {
    await page.goto('/')
    await page.locator(`[data-symbol-id="${variant.symbolId}"] .symbol-card`).click()
    const device = page
      .locator(`.x6-node[data-cell-id^="dev_${variant.symbolId}_"]:not([data-cell-id*="__label_"])`)
      .first()
    await device.locator('.x6-port').first().waitFor()

    const result = await device.evaluate((node) => {
      const image = node.querySelector('image')
      const nodeBox = node.getBoundingClientRect()
      const ports = [...node.querySelectorAll('.x6-port')].map((port) => {
        const circle = port.querySelector('circle')
        const label = port.querySelector('.x6-port-label text')
        const circleBox = circle?.getBoundingClientRect()
        return {
          id: circle?.getAttribute('port') || port.getAttribute('data-port-id') || '',
          x: circleBox ? circleBox.x + circleBox.width / 2 - nodeBox.x : -1,
          label: label?.textContent || '',
        }
      })
      return {
        width: image?.getAttribute('width'),
        height: image?.getAttribute('height'),
        nodeWidth: nodeBox.width,
        ports,
      }
    })

    expect(result.width).toBe('180')
    expect(result.height).toBe(variant.height)
    const byId = new Map(result.ports.map((port) => [port.id, port]))
    for (const id of ['A1', 'A2']) {
      expect(byId.get(id)?.label).toBe(id)
      expect(byId.get(id)!.x).toBeLessThan(result.nodeWidth / 2)
    }
    for (const id of variant.contacts) {
      expect(byId.get(id)?.label).toBe(id)
      expect(byId.get(id)!.x).toBeGreaterThan(result.nodeWidth / 2)
    }
  })
}
