import { expect, test } from '@playwright/test'

const password = 'test-only-material-password'

async function signIn(page, email) {
  await page.goto('/login')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page).toHaveURL(/\/wardrobe$/)
  await page.goto('/fabric')
  await expect(page.getByRole('heading', { name: 'Fabric Lab' })).toBeVisible()
}

async function register(request, email) {
  const response = await request.post('/api/v1/auth/register', { data: { email, password } })
  expect(response.status()).toBe(201)
  return (await response.json()).data.token
}

test('sign-in, permitted fibers, 60/40 blend, evidence, render, revision and record ownership', async ({ page, request }) => {
  const email = 'material-browser-owner@example.test'
  const token = await register(request, email)
  const headers = { authorization: 'Bearer ' + token }
  await signIn(page, email)
  await page.getByLabel('Design name').fill('Denim study')
  await page.getByRole('button', { name: 'Add Cotton', exact: true }).click()
  await page.getByLabel('Cotton percentage', { exact: true }).fill('60')
  await page.getByRole('button', { name: 'Save design' }).click()
  await expect(page.getByRole('alert')).toContainText('total must equal 100%')
  await page.getByRole('button', { name: 'Add Polyester', exact: true }).click()
  await expect(page.getByLabel('Polyester percentage', { exact: true })).toHaveValue('40')
  await page.getByRole('button', { name: 'Search samples' }).click()
  await expect(page.getByRole('link', { name: 'Open dataset source' })).toHaveAttribute('href', /data\.mendeley\.com/)
  await page.getByRole('tab', { name: 'Digital Loom' }).click()
  await page.getByLabel('Construction', { exact: true }).selectOption('twill')
  await page.getByRole('button', { name: 'Apply construction' }).click()
  const first = page.getByRole('button', { name: 'Weft row 1, warp column 1' })
  await first.focus()
  await first.press('ArrowRight')
  await expect(page.getByRole('button', { name: 'Weft row 1, warp column 2' })).toBeFocused()
  await page.keyboard.press('Space')
  await page.getByRole('button', { name: 'Undo' }).click()
  await page.getByRole('tab', { name: 'Pattern Atelier' }).click()
  await page.getByLabel('Motif', { exact: true }).selectOption('plaid')
  const png = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export PNG' }).click()
  expect((await png).suggestedFilename()).toMatch(/^waldorf-[a-f0-9]{10}-[a-f0-9]{10}\.png$/)
  await page.getByRole('button', { name: 'Pin comparison' }).click()
  await page.getByRole('tab', { name: 'Fibralchemy' }).click()
  await page.getByLabel('Target GSM (g/m²)').fill('185')
  await page.getByRole('tab', { name: 'Material Fingerprint' }).click()
  await expect(page.getByRole('columnheader', { name: 'Pinned draft' })).toBeVisible()
  await expect(page.getByRole('row', { name: /Target mass per area/ })).toContainText('185 g/m²')
  await page.getByRole('tab', { name: 'Metamorphosis' }).click()
  await expect(page.getByRole('img', { name: 'Pinned baseline swatch' })).toBeVisible()
  await page.getByRole('tab', { name: 'Garment Preview' }).click()
  await expect(page.getByText(/3D garment proxy|Showing the 2D garment/)).toBeVisible()
  const canvas = page.locator('.material-webgl canvas')
  if (await canvas.count()) {
    await canvas.evaluate(node => node.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext())
    if (await page.getByRole('button', { name: 'Use 2D view' }).isVisible()) {
      await page.getByRole('button', { name: 'Use 2D view' }).click()
    }
  }
  await expect(page.getByRole('img', { name: /2D dress silhouette/ })).toBeVisible()
  await page.getByRole('button', { name: 'Save design' }).click()
  await expect(page).toHaveURL(/\/fabric\?designId=[0-9a-f]{24}$/)
  const id = new URL(page.url()).searchParams.get('designId')
  await expect(page.getByText('Saved revision 1.')).toBeVisible()
  await page.reload()
  await expect(page.getByLabel('Cotton percentage', { exact: true })).toHaveValue('60')
  await page.getByLabel('Design name').fill('Denim study revised')
  await page.getByRole('button', { name: 'Save design' }).click()
  await expect(page.getByText('Saved revision 2.')).toBeVisible()
  const history = await request.get('/api/v1/designs/' + id + '/revisions', { headers })
  expect(history.status()).toBe(200)
  const versions = (await history.json()).data
  expect(versions.map(row => row.version)).toEqual([2, 1])
  expect(versions[0].snapshot.spec).toMatchObject({ structure: 'twill', pattern: { kind: 'plaid' },
    composition: [{ fiberId: 'cotton', pct: 60 }, { fiberId: 'polyester', pct: 40 }] })
  const other = await register(request, 'material-browser-other@example.test')
  const inaccessible = await request.get('/api/v1/designs/' + id, { headers: { authorization: 'Bearer ' + other } })
  expect(inaccessible.status()).toBe(404)
  const stale = await request.patch('/api/v1/designs/' + id, { headers, data: { expectedVersion: 1, name: 'Stale' } })
  expect(stale.status()).toBe(409)
  await page.getByRole('button', { name: 'Open Material DNA' }).click()
  await expect(page).toHaveURL(/\/discovery$/)
  const requestedMatch = page.waitForResponse(response => response.url().endsWith('/api/v1/matches/material') && response.ok())
  await page.getByRole('button', { name: 'Find matches', exact: true }).click()
  expect((await requestedMatch).request().postDataJSON().spec.composition).toEqual(versions[0].snapshot.spec.composition)
})

test('mobile keyboard navigation, recoverable draft and missing source', async ({ page, request }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const email = 'material-browser-mobile@example.test'
  await register(request, email)
  await signIn(page, email)
  await page.getByRole('button', { name: 'Add Cotton', exact: true }).click()
  await page.getByLabel('Cotton percentage', { exact: true }).fill('60')
  await page.reload()
  await expect(page.getByLabel('Cotton percentage', { exact: true })).toHaveValue('60')
  await page.getByRole('tab', { name: 'Fibralchemy' }).focus()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('tab', { name: 'Pattern Atelier' })).toBeFocused()
  await expect(page.getByRole('tabpanel', { name: 'Pattern Atelier' })).toBeVisible()
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.goto('/fabric?designId=000000000000000000000000')
  await expect(page.getByRole('alert')).toContainText('Record not found')
  await page.goto('/fabric?designId=malformed')
  await expect(page.getByRole('alert')).toContainText('design ID is invalid')
})
