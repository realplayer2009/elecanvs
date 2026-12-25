import { expect, test } from '@playwright/test'

test.describe('unsaved changes guard', () => {
  test('protects dirty sample replacement and keeps a pre-replacement snapshot', async ({
    page,
  }) => {
    const errors: string[] = []
    page.on('pageerror', (err) => errors.push(err.message))
    await page.goto('/')
    await expect(page.locator('.canvas-host .x6-node')).not.toHaveCount(0)

    const titleInput = page.locator('.topbar-title-input')
    await titleInput.fill('未保存修改测试')
    await titleInput.press('Enter')
    await expect(titleInput).toHaveValue('未保存修改测试')

    // Cancel keeps the current drawing and its dirty state.
    await page.locator('.sample-select').selectOption('10kv')
    const dialog = page.getByRole('dialog', { name: '当前图纸有未保存修改' })
    await expect(dialog).toBeVisible()
    await dialog.getByRole('button', { name: '取消' }).click()
    await expect(dialog).toBeHidden()
    await expect(page.locator('.sample-select')).toHaveValue('cabinet')
    await expect(titleInput).toHaveValue('未保存修改测试')

    // Save and continue downloads the project, then switches.
    await page.locator('.sample-select').selectOption('10kv')
    await expect(dialog).toBeVisible()
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      dialog.getByRole('button', { name: '保存并继续' }).click(),
    ])
    expect(download.suggestedFilename()).toMatch(/\.elecanvs$/)
    await expect(dialog).toBeHidden()
    await expect(page.locator('.sample-select')).toHaveValue('10kv')
    await expect(titleInput).not.toHaveValue('未保存修改测试')

    // Discard still flushes a draft and a pre-replacement snapshot.
    await titleInput.fill('放弃前修改')
    await titleInput.press('Enter')
    await page.locator('.sample-select').selectOption('cabinet')
    await expect(dialog).toBeVisible()
    await dialog.getByRole('button', { name: '放弃并继续' }).click()
    await expect(dialog).toBeHidden()
    await expect(page.locator('.sample-select')).toHaveValue('cabinet')

    await page.locator('.sample-select').selectOption('10kv')
    await page.locator('[data-testid="history-toggle-btn"]').click()
    await expect(page.locator('.history-item').first()).toContainText('替换前自动快照')
    await expect(page.locator('.history-item').first()).toContainText('替换前快照')
    expect(errors).toEqual([])
  })

  test('asks before replacing a dirty drawing with a starter template', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (err) => errors.push(err.message))
    await page.goto('/')
    await expect(page.locator('.canvas-host .x6-node')).not.toHaveCount(0)

    const titleInput = page.locator('.topbar-title-input')
    await titleInput.fill('模板替换前修改')
    await titleInput.press('Enter')

    await page.locator('.btn-open-templates').click()
    let templateDialog = page.getByRole('dialog', { name: '新建图纸' })
    await templateDialog.locator('[data-template-key="device-block"]').click()
    await templateDialog.getByRole('button', { name: '创建图纸' }).click()

    const unsavedDialog = page.getByRole('dialog', { name: '当前图纸有未保存修改' })
    await expect(unsavedDialog).toBeVisible()
    await unsavedDialog.getByRole('button', { name: '取消' }).click()
    await expect(unsavedDialog).toBeHidden()
    await expect(page.locator('.statusbar')).not.toContainText('已从模板创建')
    await expect(titleInput).toHaveValue('模板替换前修改')

    await page.locator('.btn-open-templates').click()
    templateDialog = page.getByRole('dialog', { name: '新建图纸' })
    await templateDialog.locator('[data-template-key="device-block"]').click()
    await templateDialog.getByRole('button', { name: '创建图纸' }).click()
    await expect(unsavedDialog).toBeVisible()
    await unsavedDialog.getByRole('button', { name: '放弃并继续' }).click()
    await expect(unsavedDialog).toBeHidden()
    await expect(page.locator('.statusbar')).toContainText('已从模板创建')
    expect(errors).toEqual([])
  })
})
