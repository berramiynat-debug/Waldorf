import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'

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
  await page.getByLabel('Polyester percentage', { exact: true }).fill('38.5')
  await page.getByRole('button', { name: 'Increase Polyester' }).click()
  await expect(page.getByLabel('Polyester percentage', { exact: true })).toHaveValue('39.5')
  await page.getByLabel('Polyester percentage', { exact: true }).fill('41')
  await page.getByRole('button', { name: 'Decrease Polyester' }).click()
  await expect(page.getByText('Adds up to 100%')).toBeVisible()
  await page.getByText('Technical samples', { exact: true }).click()
  await page.getByRole('button', { name: 'Search samples' }).click()
  await expect(page.getByRole('link', { name: 'Open dataset source' })).toHaveAttribute('href', /data\.mendeley\.com/)
  // Every feature stays named on the bench, and the bench shows them together from 64rem.
  for (const name of ['Fibralchemy', 'Pattern Atelier', 'Digital Loom', 'Material Fingerprint', 'Metamorphosis', 'Garment Preview']) {
    await expect(page.getByRole('heading', { name })).toBeVisible()
  }
  await expect(page.getByRole('tab')).toHaveCount(0)
  await page.getByRole('combobox', { name: 'Construction', exact: true }).selectOption('twill')
  await page.getByRole('button', { name: 'Apply construction' }).click()
  const first = page.getByRole('button', { name: 'Weft row 1, warp column 1' })
  await first.focus()
  await first.press('ArrowRight')
  await expect(page.getByRole('button', { name: 'Weft row 1, warp column 2' })).toBeFocused()
  await page.keyboard.press('Space')
  await page.getByRole('button', { name: 'Undo' }).click()
  // The motif choice is a radio group: one Tab stop, arrow keys move and select.
  const motifs = page.getByRole('radiogroup', { name: 'Motif' })
  await expect(motifs.getByRole('radio')).toHaveCount(6)
  await motifs.getByRole('radio', { name: 'solid' }).focus()
  await page.keyboard.press('ArrowRight')
  await expect(motifs.getByRole('radio', { name: 'stripe' })).toBeFocused()
  await expect(motifs.getByRole('radio', { name: 'stripe' })).toBeChecked()
  await page.keyboard.press('ArrowRight')
  await expect(motifs.getByRole('radio', { name: 'plaid' })).toBeChecked()
  await page.keyboard.press('Tab')
  await expect(motifs.locator(':focus')).toHaveCount(0)
  const png = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export PNG' }).click()
  const original = await png
  expect(original.suggestedFilename()).toMatch(/^waldorf-[a-f0-9]{10}-[a-f0-9]{10}\.png$/)
  const originalTexture = await readFile(await original.path())
  await page.getByRole('button', { name: 'Pin comparison' }).click()
  await page.getByLabel('Target GSM (g/m²)').fill('185')
  await page.getByText('Property evidence and methods').click()
  // The open table scrolls inside the bench instead of widening it.
  expect(await page.locator('.studio-section').evaluateAll(sections =>
    sections.filter(section => section.scrollWidth > section.clientWidth).length)).toBe(0)
  await expect(page.getByRole('columnheader', { name: 'Pinned draft' })).toBeVisible()
  await expect(page.getByRole('row', { name: /Target mass per area/ })).toContainText('185 g/m²')
  const bars = page.getByRole('figure').filter({ hasText: 'Mass per area (g/m²)' }).getByRole('listitem')
  await expect(bars.filter({ hasText: 'Your target' })).toContainText('185 g/m²')
  await expect(bars.filter({ hasText: 'Your target' }).locator('.material-bar')).toHaveCount(1)
  // The pinned draft had no target, so it is named as unavailable and gets no bar.
  await expect(bars.filter({ hasText: 'Pinned target' })).toContainText('Unavailable')
  await expect(bars.filter({ hasText: 'Pinned target' }).locator('.material-bar')).toHaveCount(0)
  await page.getByRole('button', { name: 'Compare with a pinned draft' }).click()
  await expect(page.getByRole('img', { name: 'Pinned baseline swatch' })).toBeVisible()
  await page.getByRole('radio', { name: 'On garment' }).check()
  await expect(page.getByText(/3D garment proxy|Showing the 2D garment/)).toBeVisible()
  // The garment replaces the draped cloth, so the page keeps a single WebGL scene.
  expect(await page.locator('canvas[data-engine]').count()).toBeLessThanOrEqual(1)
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
  await page.goto('/wardrobe')
  await page.evaluate(designId => {
    for (const key of Object.keys(sessionStorage)) {
      if (key.startsWith('waldorf.material.v1.') && key.endsWith('.' + designId)) sessionStorage.removeItem(key)
    }
  }, id)
  await page.goto('/fabric?designId=' + id)
  await expect(page.getByLabel('Cotton percentage', { exact: true })).toHaveValue('60')
  const restored = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export PNG' }).click()
  const restoredPng = await restored
  const restoredTexture = await readFile(await restoredPng.path())
  expect(restoredTexture.equals(originalTexture)).toBe(true)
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
  await page.goto('/runway?designId=' + id)
  await page.getByRole('button', { name: 'Skip curtain' }).click()
  const mannequin = page.locator('.mannequin')
  await expect(mannequin.getByText(/3D garment proxy|Showing the 2D garment/)).toBeVisible()
  const flatView = mannequin.getByRole('button', { name: 'Use 2D view' })
  if (await flatView.isVisible()) await flatView.click()
  await expect(mannequin.getByRole('img')).toHaveCount(1)
  const silhouette = mannequin.getByRole('img', { name: /2D dress silhouette/ })
  const camera = page.getByRole('combobox', { name: 'Camera preset' })
  const portrait = await silhouette.boundingBox()
  await camera.selectOption('wide')
  await expect.poll(async () => (await silhouette.boundingBox()).width).toBeLessThan(portrait.width)
  await camera.selectOption('detail')
  await expect.poll(async () => (await silhouette.boundingBox()).width).toBeGreaterThan(portrait.width)
  await camera.selectOption('portrait')
  await expect.poll(async () => (await silhouette.boundingBox()).width).toBeCloseTo(portrait.width)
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
  for (const name of ['Pattern Atelier', 'Digital Loom', 'Material Fingerprint', 'Metamorphosis', 'Garment Preview', 'Fibralchemy']) {
    await page.getByRole('tab', { name }).click()
    for (const width of [390, 375]) {
      await page.setViewportSize({ width, height: 844 })
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    }
  }
  await page.goto('/fabric?designId=000000000000000000000000')
  await expect(page.getByRole('alert')).toContainText('Record not found')
  await page.goto('/fabric?designId=malformed')
  await expect(page.getByRole('alert')).toContainText('design ID is invalid')
})

test('Mirror handoff replaces an older local pattern and Studio edits survive reload', async ({ page, request }) => {
  const email = 'material-browser-mirror@example.test'
  await register(request, email)
  await signIn(page, email)
  await page.getByLabel('Design name').fill('Working fabric')
  await page.getByRole('button', { name: 'Add Cotton', exact: true }).click()
  await page.getByRole('button', { name: 'Open Material DNA' }).click()
  await expect(page).toHaveURL(/\/discovery$/)

  // Publishing to Discovery preserves the originating Studio draft.
  await page.goBack()
  await expect(page.getByLabel('Design name')).toHaveValue('Working fabric')
  await page.goForward()
  await page.getByRole('button', { name: 'Mirror', exact: true }).click()
  const mirror = page.getByRole('dialog', { name: 'Mirror', exact: true })
  await mirror.getByLabel('Pattern', { exact: true }).selectOption('floral')
  await mirror.getByRole('button', { name: 'Apply pattern to my Fabric Lab draft' }).click()
  await expect(page).toHaveURL(/\/fabric$/)
  await expect(page.getByLabel('Design name')).toHaveValue('Working fabric')
  const motif = name => page.getByRole('radiogroup', { name: 'Motif' }).getByRole('radio', { name })
  await expect(motif('floral')).toBeChecked()
  await motif('geometric').check()
  await page.reload()
  await expect(motif('geometric')).toBeChecked()

  await page.getByRole('link', { name: 'Discovery', exact: true }).click()
  await page.getByRole('button', { name: 'Mirror', exact: true }).click()
  await mirror.getByLabel('Pattern', { exact: true }).selectOption('floral')
  await mirror.getByRole('button', { name: 'Apply pattern to my Fabric Lab draft' }).click()
  await expect(page).toHaveURL(/\/fabric$/)
  await expect(page.getByLabel('Design name')).toHaveValue('Working fabric')
  await expect(motif('floral')).toBeChecked()
})

test('Mirror handoff from the Discovery menu tracks current valid unsaved edits without an explicit export', async ({ page, request }) => {
  const email = 'material-browser-menu@example.test'
  await register(request, email)
  await signIn(page, email)
  const discovery = page.getByRole('link', { name: 'Discovery', exact: true })
  const mirror = page.getByRole('dialog', { name: 'Mirror', exact: true })
  const apply = mirror.getByRole('button', { name: 'Apply pattern to my Fabric Lab draft' })
  async function openMirror() {
    await discovery.click()
    await page.getByRole('button', { name: 'Mirror', exact: true }).click()
    await mirror.getByLabel('Pattern', { exact: true }).selectOption('plaid')
  }
  await page.getByLabel('Design name').fill('Menu fabric')
  await page.getByRole('button', { name: 'Add Cotton', exact: true }).click()
  await page.getByLabel('Cotton percentage', { exact: true }).fill('65')
  await page.getByRole('button', { name: 'Add Wool', exact: true }).click()
  await expect(page.getByLabel('Wool percentage', { exact: true })).toHaveValue('35')
  await openMirror()
  await expect(apply).toBeEnabled()
  await apply.click()
  await expect(page).toHaveURL(/\/fabric$/)
  await expect(page.getByLabel('Design name')).toHaveValue('Menu fabric')
  await expect(page.getByLabel('Cotton percentage', { exact: true })).toHaveValue('65')
  await expect(page.getByLabel('Wool percentage', { exact: true })).toHaveValue('35')
  await expect(page.getByRole('radio', { name: 'plaid' })).toBeChecked()
  // Mirror should follow a later edit, rather than reuse the last exported blend.
  await page.getByLabel('Cotton percentage', { exact: true }).fill('60')
  await page.getByLabel('Wool percentage', { exact: true }).fill('40')
  await openMirror()
  await expect(apply).toBeEnabled()
  await apply.click()
  await expect(page.getByLabel('Design name')).toHaveValue('Menu fabric')
  await expect(page.getByLabel('Cotton percentage', { exact: true })).toHaveValue('60')
  await expect(page.getByLabel('Wool percentage', { exact: true })).toHaveValue('40')
  // An incomplete blend cannot offer a stale earlier snapshot to Mirror.
  await page.getByLabel('Cotton percentage', { exact: true }).fill('50')
  await openMirror()
  await expect(apply).toBeDisabled()
  await page.goto('/fabric')
  await expect(page.getByLabel('Cotton percentage', { exact: true })).toHaveValue('50')
  await page.getByLabel('Cotton percentage', { exact: true }).fill('60')
  await page.reload()
  await expect(page.getByLabel('Design name')).toHaveValue('Menu fabric')
  await openMirror()
  await expect(apply).toBeEnabled()
})

test('Studio discards a malformed cached draft and remains editable', async ({ page, request }) => {
  const email = 'material-browser-invalid-cache@example.test'
  await register(request, email)
  await signIn(page, email)
  await expect(page.getByLabel('Design name')).toBeVisible()
  await page.evaluate(() => {
    const key = Object.keys(sessionStorage).find(name => name.startsWith('waldorf.material.v1.') && name.endsWith('.new'))
    if (!key) throw new Error('Local draft key missing')
    sessionStorage.setItem(key, JSON.stringify({ version: 0, draft: { name: 'Obsolete draft' } }))
  })
  await page.reload()
  await expect(page.getByLabel('Design name')).toHaveValue('')
  await page.getByRole('button', { name: 'Add Cotton', exact: true }).click()
  await expect(page.getByLabel('Cotton percentage', { exact: true })).toHaveValue('100')
})

test('a changed pattern is woven in and ends as the same cloth that reduced motion draws at once', async ({ page, request }) => {
  const email = 'material-browser-motion@example.test'
  await register(request, email)
  await signIn(page, email)
  await page.getByText('Flat', { exact: true }).click()
  const cloth = page.getByRole('img', { name: 'Current fabric, flat' })
  const pixels = () => cloth.evaluate(canvas => canvas.toDataURL())
  const motif = name => page.locator('.motifs').getByText(name, { exact: true }).click()
  await expect(cloth).toBeVisible()
  const plain = await pixels()
  await page.waitForTimeout(500)
  await motif('plaid')
  await expect.poll(pixels).not.toBe(plain)
  const plaid = await pixels()
  await page.waitForTimeout(500)
  expect(await pixels()).toBe(plaid)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect.poll(pixels).toBe(plain)

  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.waitForTimeout(500)
  await page.evaluate(() => {
    const draw = CanvasRenderingContext2D.prototype.drawImage
    window.wovenRows = 0
    CanvasRenderingContext2D.prototype.drawImage = function (...args) {
      if (args.length === 9 && args[0] instanceof HTMLCanvasElement) window.wovenRows += 1
      return draw.apply(this, args)
    }
  })
  await motif('plaid')
  await expect.poll(pixels).toBe(plaid)
  expect(await page.evaluate(() => window.wovenRows)).toBeGreaterThan(48)
})

test('saving without a name leads to the name field and marks it until a name is typed', async ({ page, request }) => {
  const email = 'material-browser-name@example.test'
  await register(request, email)
  await signIn(page, email)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.getByRole('button', { name: 'Add Cotton', exact: true }).click()
  await page.getByRole('button', { name: 'Save design' }).click()
  const name = page.getByLabel('Design name')
  await expect(page.getByRole('alert')).toContainText('Name this fabric')
  await expect(name).toBeFocused()
  await expect(name).toHaveAttribute('aria-invalid', 'true')
  const flashes = () => page.locator('.studio-name').evaluate(label => label.getAnimations().length)
  expect(await flashes()).toBe(1)
  await expect.poll(flashes).toBe(0)
  await page.keyboard.type('Named cloth')
  await expect(name).not.toHaveAttribute('aria-invalid', 'true')
  await expect(page.getByRole('alert')).toHaveCount(0)
  await page.getByRole('button', { name: 'Save design' }).click()
  await expect(page).toHaveURL(/designId=/)
})
