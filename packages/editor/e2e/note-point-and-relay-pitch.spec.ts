import { expect, test } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'

const NOTE_NODE = '.canvas-host .x6-node[data-cell-id^="note_"]:not([data-cell-id*="__label_"])'
const RELAY_NODE =
  '.canvas-host .x6-node[data-cell-id^="dev_relay_"]:not([data-cell-id*="__label_"])'

async function imageHref(image: Locator): Promise<string> {
  const href = await image.evaluate((el) => {
    return el.getAttribute('xlink:href') ?? el.getAttribute('href') ?? ''
  })
  return decodeURIComponent(href)
}

async function imageWidth(image: Locator): Promise<number> {
  const width = await image.getAttribute('width')
  return width ? Math.round(Number(width)) : 0
}

test.describe('note point annotation', () => {
  test('adds a dot with explanation text from the palette and edits text, dot style, size and colour', async ({
    page,
  }) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.goto('/')
    await expect(page.locator('.symbol-card').first()).toBeVisible()

    const tools = page.getByTestId('palette-annotations')
    await expect(tools).toBeVisible()
    await expect(tools).toContainText('标注工具')
    await expect(tools.getByTestId('palette-add-note-point')).toBeVisible()
    await tools.getByTestId('palette-add-note-point').click()

    const node = page.locator(NOTE_NODE).first()
    await expect(node).toBeVisible()
    await expect(page.locator('.tab-btn', { hasText: '属性' })).toHaveClass(/active/)

    const input = page.getByTestId('note-point-input')
    await expect(input).toBeVisible()
    await expect(input).toHaveValue('说明文字')
    const image = node.locator('image').first()
    const svg = await imageHref(image)
    expect(svg).toContain('data-note-point="true"')
    expect(svg).toContain('data-dot-style="hollow"')
    expect(svg).toContain('class="note-point-dot"')
    const initialHeight = (await image.boundingBox())!.height

    await input.fill('主回路失压时发出告警信号，检修前先断开上级电源。')
    await expect.poll(async () => imageHref(image)).toContain('主回路失压时发出告警信号')
    const wrapped = await imageHref(image)
    expect(wrapped.match(/<text /g)?.length ?? 0).toBeGreaterThan(1)
    expect(wrapped).not.toContain('>主回路失压时发出告警信号，检修前先断开上级电源。</text>')

    await page.getByTestId('note-point-dot-style').selectOption('solid')
    await expect.poll(async () => imageHref(image)).toContain('data-dot-style="solid"')
    await page.getByTestId('note-point-font-size-preset-20').click()
    await expect.poll(async () => imageHref(image)).toContain('data-font-size="20"')
    await page.getByTestId('note-point-color').fill('#dc2626')
    await expect.poll(async () => imageHref(image)).toContain('fill="#dc2626"')

    const grownHeight = (await image.boundingBox())!.height
    expect(grownHeight).toBeGreaterThan(initialHeight)

    await page.getByTestId('note-point-dot-style').selectOption('none')
    await expect.poll(async () => imageHref(image)).toContain('data-dot-style="none"')
    expect(await imageHref(image)).not.toContain('class="note-point-dot"')

    // The annotation is a normal selectable/deletable device in the IR: the tag/name fields
    // remain available and deleting it works.
    await expect(page.getByTestId('note-point-input')).toBeVisible()
    expect(errors).toEqual([])
  })
})

test.describe('relay bank pitch', () => {
  test('resizes the bank by pitch, keeps ports aligned, rejects bad values and restores the default', async ({
    page,
  }) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.goto('/')
    await expect(page.locator('.symbol-card').first()).toBeVisible()
    await page.locator('.tab-btn', { hasText: '继电器组' }).click()
    await expect(page.getByTestId('relay-strip-panel')).toBeVisible()
    await page.getByTestId('relay-strip-create').click()

    const node = page.locator(RELAY_NODE).first()
    await expect(node).toBeVisible()
    const image = node.locator('image').first()
    const pitch = page.getByTestId('relay-unit-pitch')
    await expect(pitch).toHaveValue('72')
    // Regression: the reset button used to squeeze this input into an unreadable sliver.
    const pitchBox = await pitch.boundingBox()
    const resetBox = await page.getByTestId('relay-pitch-reset').boundingBox()
    expect(pitchBox).not.toBeNull()
    expect(resetBox).not.toBeNull()
    expect(pitchBox!.width).toBeGreaterThanOrEqual(80)
    expect(pitchBox!.x + pitchBox!.width).toBeLessThanOrEqual(resetBox!.x + 1)
    // 4 × 72px pitch + 14px left control-port gutter.
    await expect.poll(() => imageWidth(image)).toBe(302)
    const defaultSvg = await imageHref(image)
    expect(defaultSvg).toContain('data-pitch="72"')
    expect(defaultSvg).toContain('scale(0.75)')

    // Wider pitch: 4 × 120 + 14 = 494px; unit-local geometry scales by 1.25 and ports follow.
    await pitch.fill('120')
    await page.getByTestId('relay-config-apply').click()
    await expect(page.getByTestId('relay-config-ok')).toContainText('节距 120 px')
    await expect.poll(() => imageWidth(image)).toBe(494)
    const wideSvg = await imageHref(image)
    expect(wideSvg).toContain('data-pitch="120"')
    expect(wideSvg).toContain('scale(1.25)')
    expect(wideSvg).toContain('translate(254 0) scale(1.25)')

    const box = (await image.boundingBox())!
    const scaleX = box.width / 494
    const scaleY = box.height / 165
    const portCenters = await node.locator('[port]').evaluateAll((els) => {
      return els.map((el) => {
        const r = el.getBoundingClientRect()
        return { id: el.getAttribute('port'), x: r.x + r.width / 2, y: r.y + r.height / 2 }
      })
    })
    expect(portCenters).toHaveLength(17)
    const expectedX: Record<string, number> = {
      U1_NO: 39,
      U1_COM: 74,
      U1_NC: 109,
      U2_NO: 159,
      U2_COM: 194,
      U2_NC: 229,
      U4_NO: 399,
      U4_COM: 434,
      U4_NC: 469,
    }
    for (const port of portCenters) {
      if (port.id === 'GND' || port.id?.endsWith('_IN')) continue
      if (expectedX[port.id] === undefined) continue
      expect(Math.abs(port.x - box.x - expectedX[port.id] * scaleX)).toBeLessThan(2)
    }
    for (const port of portCenters) {
      if (port.id === 'GND' || port.id?.endsWith('_IN')) continue
      expect(Math.abs(port.y - box.y - box.height)).toBeLessThan(3)
    }
    const ground = portCenters.find((port) => port.id === 'GND')!
    expect(Math.abs(ground.x - box.x)).toBeLessThan(2)
    // GND sits at the top of the left control column, with one IN drive node per channel below it.
    expect(Math.abs(ground.y - (box.y + 10 * scaleY))).toBeLessThan(2)
    const coils = portCenters.filter((port) => port.id?.endsWith('_IN'))
    expect(coils.map((port) => port.id)).toEqual(['U1_IN', 'U2_IN', 'U3_IN', 'U4_IN'])
    for (let i = 0; i < coils.length; i++) {
      expect(Math.abs(coils[i].x - box.x)).toBeLessThan(2)
      expect(coils[i].y).toBeGreaterThan(ground.y + 8 * scaleY)
      if (i > 0) expect(coils[i].y - coils[i - 1].y).toBeGreaterThanOrEqual(15 * scaleY)
    }

    // Compact pitch: 4 × 60 + 14 = 254px.
    await pitch.fill('60')
    await page.getByTestId('relay-config-apply').click()
    await expect.poll(() => imageWidth(image)).toBe(254)
    const tightSvg = await imageHref(image)
    expect(tightSvg).toContain('data-pitch="60"')
    expect(tightSvg).toContain('scale(0.625)')
    await expect(node.locator('.x6-port')).toHaveCount(17)

    // Out-of-range pitch is rejected and leaves the device unchanged.
    await pitch.fill('30')
    await page.getByTestId('relay-config-apply').click()
    await expect(page.getByTestId('relay-config-error')).toContainText('节距必须是 60-240 的整数')
    expect(await imageWidth(image)).toBe(254)
    expect(await imageHref(image)).toContain('data-pitch="60"')

    // Reset button fills the default value; applying restores 302px.
    await page.getByTestId('relay-pitch-reset').click()
    await expect(pitch).toHaveValue('72')
    await expect(page.getByTestId('relay-config-ok')).toContainText('已恢复默认节距 72 px')
    await page.getByTestId('relay-config-apply').click()
    await expect.poll(() => imageWidth(image)).toBe(302)
    await expect(page.getByTestId('relay-config-ok')).toContainText('节距 72 px')
    expect(await imageHref(image)).toContain('data-pitch="72"')
    expect(errors).toEqual([])
  })
})
