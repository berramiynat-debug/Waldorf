import { existsSync } from 'node:fs'
import { expect, test } from '@playwright/test'

test('Loomtrace saves a calibrated scan and links the result to a fabric passport', async ({ page }, info) => {
  test.skip(!existsSync('client/src/features/forensics/Loomtrace.jsx'), 'Requires the Forensics feature branch')
  test.setTimeout(120000)
  page.setDefaultTimeout(20000)
  await page.goto('/register')
  await page.getByLabel('Email').fill('loomtrace-browser@example.test')
  await page.getByLabel('Password').fill('test-only-password')
  await page.getByRole('button', { name: 'Create an account' }).click()
  await expect(page).toHaveURL(/\/wardrobe$/, { timeout: 20000 })
  await page.goto('/forensics')
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 800
    canvas.height = 600
    const brush = canvas.getContext('2d')
    // The detector requires a textured reference. Use a repeatable synthetic weave.
    const image = brush.createImageData(canvas.width, canvas.height)
    for (let y = 0; y < canvas.height; y++) {
      for (let x = 0; x < canvas.width; x++) {
        const value = ((x >> 1) + (y >> 1)) % 2 ? 156 : 144
        const offset = 4 * (y * canvas.width + x)
        image.data[offset] = value
        image.data[offset + 1] = value * 0.95
        image.data[offset + 2] = value * 0.85
        image.data[offset + 3] = 255
      }
    }
    brush.putImageData(image, 0, 0)
    brush.fillStyle = '#483c3f'
    brush.fillRect(360, 275, 40, 40)
    return canvas.toDataURL().split(',')[1]
  })
  await page.getByLabel(/Fabric photo/).setInputFiles({
    name: 'test-swatch.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64'),
  })
  const ruler = page.getByRole('group', { name: 'Ruler', exact: true })
  await ruler.getByLabel('Measured length (px)').fill('200')
  await ruler.getByLabel('Known length (mm)').fill('100')
  await page.getByLabel(/ruler lies flat/).check()
  const click = name => page.getByRole('button', { name, exact: true }).click()
  await click('Scan region')
  await expect(page.getByRole('button', { name: 'Select all', exact: true })).toBeVisible({ timeout: 15000 })
  await click('Select all')
  await click('Approve selected')
  await page.getByLabel('Roll ID', { exact: true }).fill('E2E-ROLL-1')
  await click('Use calibrated ROI size')
  await click('Save inspection')
  const scoring = page.waitForResponse(response => response.url().endsWith('/score'))
  await click('Score on server')
  const inspection = (await (await scoring).json()).data
  expect(inspection.result.score100).toBeGreaterThan(0)
  await page.reload()
  await page.getByRole('row').filter({ hasText: 'E2E-ROLL-1' }).getByRole('button', { name: 'Open' }).click()
  await expect(page.getByLabel('Roll ID', { exact: true })).toHaveValue('E2E-ROLL-1')
  await page.getByLabel('Piece name').fill('Kol')
  await page.getByLabel('Width (mm)', { exact: true }).fill('40')
  await page.getByLabel('Height along grain (mm)').fill('50')
  await click('Add piece')
  const planning = page.waitForResponse(response =>
    response.request().method() === 'POST' && response.url().endsWith('/cut-plans'))
  await click('Plan on server')
  const plan = (await (await planning).json()).data
  expect(plan.inspectionId).toBe(inspection.id)
  const layout = page.getByRole('group', { name: 'Cut layout' })
  await expect(layout).toBeVisible()
  await page.getByLabel('Inspected length (mm)').fill('1')
  await expect(layout).toHaveCount(0)
  await expect(page.getByText(/Plan the cut again/)).toBeVisible()
  await page.goto('/wardrobe')
  await click('New fabric')
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Design name').fill('İncelenen kumaş')
  await dialog.getByLabel('Fiber', { exact: true }).selectOption('cotton')
  await click('Add fiber')
  await dialog.getByText(/Passport references/).click()
  await dialog.getByLabel('Saved inspection').selectOption(inspection.id)
  await dialog.getByLabel('Saved cut plan').selectOption(plan.id)
  await click('Save design')
  const article = page.getByRole('article').filter({ hasText: 'İncelenen kumaş' })
  const lookup = page.waitForResponse(response => response.url().endsWith('/inspections/' + inspection.id))
  const planLookup = page.waitForResponse(response => response.url().endsWith('/cut-plans/' + plan.id))
  const download = page.waitForEvent('download')
  await article.getByRole('button', { name: 'Design passport' }).click()
  expect((await lookup).status()).toBe(200)
  expect((await planLookup).status()).toBe(200)
  await (await download).saveAs(info.outputPath('inspection-passport.pdf'))
})
