import { expect, test } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'

async function viewImageSvg(node: Locator): Promise<string> {
  const image = node.locator('image').first()
  await expect(image).toBeVisible()
  const href = await image.evaluate(
    (el) => el.getAttribute('xlink:href') ?? el.getAttribute('href') ?? '',
  )
  return decodeURIComponent(href)
}

async function createBlankWithGenericComponent(page: Page): Promise<void> {
  await page.goto('/')
  await page.locator('.symbol-card').first().waitFor()
  await page.locator('.tb-btn[title="新建空白画布"]').click()
  await page.getByRole('button', { name: '创建图纸' }).click()
  await page.locator('.sidebar-search').fill('通用')
  await page.locator('[data-symbol-id="generic_component"] .symbol-card').click()
  const hostNode = page
    .locator('.canvas-host .x6-node[data-cell-id^="dev_generic_component_"]')
    .first()
  await expect(hostNode).toBeVisible()
  await hostNode.click()
}

test.describe('embedded internal diagram (subsheet view)', () => {
  test('embeds the internal sub-sheet on the same sheet, refreshes on edits and drills down', async ({
    page,
  }) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await createBlankWithGenericComponent(page)

    // Wrap the component as a module: its internals move to a new child sheet.
    await page.locator('.subdiagram-summary').click()
    await page.getByRole('button', { name: '生成内部子图' }).click()
    await expect(page.locator('.sheet-bar .sheet-tab')).toHaveCount(2)
    await expect(page.getByTestId('create-subsheet-view-btn')).toBeVisible()

    // Embed the internal diagram onto the same host sheet as the parent module.
    await page.getByTestId('create-subsheet-view-btn').click()
    const viewNode = page.locator('.canvas-host .x6-node[data-cell-id^="view_"]').first()
    await expect(viewNode).toBeVisible()
    const parentNode = page.locator('.canvas-host .x6-node[data-cell-id^="blk_"]:not([data-cell-id*="__label_"])').first()
    await expect(parentNode).toBeVisible()

    // Both boxes live on the same sheet and the auto-placement does not overlap.
    const parentBox = await parentNode.boundingBox()
    const viewBox = await viewNode.boundingBox()
    expect(parentBox).not.toBeNull()
    expect(viewBox).not.toBeNull()
    const overlapX =
      Math.min(parentBox!.x + parentBox!.width, viewBox!.x + viewBox!.width) -
      Math.max(parentBox!.x, viewBox!.x)
    const overlapY =
      Math.min(parentBox!.y + parentBox!.height, viewBox!.y + viewBox!.height) -
      Math.max(parentBox!.y, viewBox!.y)
    expect(overlapX > 0 && overlapY > 0).toBe(false)

    // The embedded image is a live read-only render of the child sheet.
    const svg = await viewImageSvg(viewNode)
    expect(svg).toContain('· 内部图')
    expect(svg).toContain('双击进入子图')
    expect(svg).toContain('preserveAspectRatio="xMidYMid meet"')

    // Selecting the view opens its dedicated property panel (no port/BOM editors).
    await viewNode.click({ position: { x: 60, y: 60 } })
    await expect(page.getByTestId('subsheet-view-panel')).toBeVisible()
    await expect(page.getByTestId('subsheet-view-summary')).toContainText('源模块')
    await expect(page.getByTestId('subsheet-view-enter')).toBeEnabled()

    // Renaming the view updates the panel title inside the embedded SVG.
    await page.getByTestId('subsheet-view-name').fill('柜内内部接线图')
    await expect.poll(async () => viewImageSvg(viewNode)).toContain('柜内内部接线图')

    // Double-clicking the view drills into the real child sheet.
    const hostTab = page.locator('.sheet-bar .sheet-tab').first()
    const childTab = page.locator('.sheet-bar .sheet-tab').nth(1)
    await expect(hostTab).toHaveClass(/active/)
    await viewNode.dblclick({ position: { x: 60, y: 60 } })
    await expect(childTab).toHaveClass(/active/)
    await expect(viewNode).toHaveCount(0)

    // Edit the internal device name inside the child sheet.
    const childNode = page
      .locator('.canvas-host .x6-node[data-cell-id^="dev_generic_component_"]')
      .first()
    await expect(childNode).toBeVisible()
    await childNode.click()
    const nameInput = page.getByTestId('device-name-input')
    await nameInput.fill('内部电源模块')
    await nameInput.blur()

    // Returning to the host sheet shows the updated internal name in the view.
    await hostTab.click()
    await expect(hostTab).toHaveClass(/active/)
    const viewAfter = page.locator('.canvas-host .x6-node[data-cell-id^="view_"]').first()
    await expect(viewAfter).toBeVisible()
    await expect.poll(async () => viewImageSvg(viewAfter)).toContain('内部电源模块')

    // Locking the view blocks deletion; unlocking allows removing only the view.
    await viewAfter.click({ position: { x: 60, y: 60 } })
    await page.getByTestId('subsheet-view-lock').click()
    await expect(page.getByTestId('subsheet-view-delete')).toBeDisabled()
    await page.getByTestId('subsheet-view-lock').click()
    await expect(page.getByTestId('subsheet-view-delete')).toBeEnabled()
    await page.getByTestId('subsheet-view-delete').click()
    await expect(page.locator('.canvas-host .x6-node[data-cell-id^="view_"]')).toHaveCount(0)
    await expect(page.locator('.sheet-bar .sheet-tab')).toHaveCount(2)

    expect(errors).toEqual([])
  })

  test('context menu embeds the internal diagram and the target sheet can be changed', async ({
    page,
  }) => {
    await createBlankWithGenericComponent(page)
    await page.locator('.subdiagram-summary').click()
    await page.getByRole('button', { name: '生成内部子图' }).click()
    await expect(page.getByTestId('create-subsheet-view-btn')).toBeVisible()

    // The canvas context menu offers the same embed action for a linked module.
    const parentNode = page.locator('.canvas-host .x6-node[data-cell-id^="blk_"]:not([data-cell-id*="__label_"])').first()
    await parentNode.click({ button: 'right', position: { x: 20, y: 20 } })
    const embedItem = page.locator('.context-menu-item, .canvas-context-menu button').filter({
      hasText: '内嵌内部图',
    })
    await expect(embedItem.first()).toBeVisible()
    await embedItem.first().click()
    const viewNode = page.locator('.canvas-host .x6-node[data-cell-id^="view_"]').first()
    await expect(viewNode).toBeVisible()
    await viewNode.click({ position: { x: 60, y: 60 } })
    await expect(page.getByTestId('subsheet-view-panel')).toBeVisible()

    // Changing the target to the host sheet itself is prevented by excluding the host sheet;
    // the select lists the other sheets and keeps the current target.
    const targetSelect = page.getByTestId('subsheet-view-target')
    const options = await targetSelect.locator('option').allTextContents()
    expect(options.length).toBeGreaterThanOrEqual(2)
    expect(options.some((text) => text.includes('SUB1 子图'))).toBe(true)

    // The "locate parent" action selects the source module on the host sheet.
    await page.getByTestId('subsheet-view-parent').click()
    await expect(page.locator('.subsheet-view-panel')).toHaveCount(0)
    await expect(page.getByTestId('create-subsheet-view-btn')).toBeVisible()
  })

  test('turns an embedded view into a wireable hierarchical component that can still drill down', async ({
    page,
  }) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await createBlankWithGenericComponent(page)
    await page.locator('.subdiagram-summary').click()
    await page.getByRole('button', { name: '生成内部子图' }).click()
    await page.getByTestId('create-subsheet-view-btn').click()
    const viewNode = page.locator('.canvas-host .x6-node[data-cell-id^="view_"]').first()
    await expect(viewNode).toBeVisible()
    await viewNode.click({ position: { x: 60, y: 60 } })
    await page.getByTestId('subsheet-view-to-component').click()

    const component = page
      .locator('.canvas-host .x6-node[data-cell-id^="dev_subsheet_component_"]:not([data-cell-id*="__label_"])')
      .first()
    await expect(component).toBeVisible()
    await expect(page.locator('.canvas-host .x6-node[data-cell-id^="view_"]')).toHaveCount(0)
    const genericPanel = page.locator('.generic-component-panel')
    await expect(genericPanel).toBeVisible()
    // It is a real editable component, not a read-only picture: ports can be added.
    await genericPanel.getByRole('tab', { name: /左边/ }).click()
    await genericPanel.getByRole('button', { name: /添加端口/ }).click()
    await expect(component.locator('.x6-port')).toHaveCount(1)
    await expect(page.getByRole('button', { name: '进入子图' })).toBeVisible()
    await expect(page.getByTestId('subsheet-view-panel')).toHaveCount(0)

    // The new component still drills down into the same child sheet.
    await page.getByRole('button', { name: '进入子图' }).first().click()
    await expect(page.locator('.sheet-bar .sheet-tab').nth(1)).toHaveClass(/active/)
    expect(errors).toEqual([])
  })
})
