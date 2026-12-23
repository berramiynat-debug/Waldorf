import { expect, test } from '@playwright/test'

const password = 'test-only-password'

async function register(page, email) {
  await page.goto('/register')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Create an account' }).click()
  await expect(page).toHaveURL(/\/wardrobe$/)
}

async function expectNoHorizontalOverflow(page) {
  const sizes = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }))
  expect(sizes.scrollWidth).toBeLessThanOrEqual(sizes.innerWidth + 1)
}

test('perfumery studio full journey: Fragnet, Twin, Constellation, Signature DNA, DOROTA', async ({ page }) => {
  const email = 'scent-e2e-' + Date.now() + '@example.test'
  await register(page, email)

  await page.locator('.desktop-nav').getByRole('link', { name: 'Fragrance', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Fragrance Studio' })).toBeVisible()
  await expect(page.getByRole('tablist', { name: 'Perfumery modules' })).toBeVisible()

  const noteCards = page.locator('.note-card')
  await expect(noteCards.first()).toBeVisible({ timeout: 15000 })
  const noteCount = await noteCards.count()
  expect(noteCount).toBeGreaterThan(0)
  const firstNoteName = (await noteCards.first().locator('h3').innerText()).trim()
  // Search notes
  const searchResponse = page.waitForResponse(response =>
    response.url().includes('/api/v1/notes?') && response.url().includes('q=') && response.request().method() === 'GET')
  await page.getByLabel('Search notes').fill(firstNoteName)
  await searchResponse
  await expect(page.locator('.note-card', { hasText: firstNoteName }).first()).toBeVisible()

  // Filter by family
  const clearSearchResponse = page.waitForResponse(response =>
    response.url().includes('/api/v1/notes?') && !response.url().includes('q=') && response.request().method() === 'GET')
  await page.getByLabel('Search notes').fill('')
  await clearSearchResponse
  const familySelect = page.getByLabel('Family')
  await expect(noteCards.first()).toBeVisible()
  const families = await familySelect.locator('option').evaluateAll(options =>
    options.map(option => option.value).filter(Boolean))
  expect(families.length).toBeGreaterThan(0)
  const chosenFamily = families[0]
  const familyResponse = page.waitForResponse(response =>
    response.url().includes('/api/v1/notes?') && response.url().includes('family='))
  await familySelect.selectOption(chosenFamily)
  await familyResponse
  await expect(noteCards.first()).toBeVisible()
  const visibleFamilies = await page.locator('.note-card .family-badge').allInnerTexts()
  expect(visibleFamilies.length).toBeGreaterThan(0)
  expect(visibleFamilies.every(value => value.includes(chosenFamily))).toBe(true)
  const allFamilyResponse = page.waitForResponse(response =>
    response.url().includes('/api/v1/notes?') && !response.url().includes('family='))
  await familySelect.selectOption('')
  await allFamilyResponse
  await expect(noteCards.first()).toBeVisible()

  // Build a pyramid using keyboard-accessible layer buttons
  const cardNamed = name => page.locator('.note-card').filter({
    has: page.locator('h3', { hasText: new RegExp('^' + name + '$') }),
  }).first()
  const favoriteNoteId = (await cardNamed('Bergamot').locator('.mono-note').first().innerText()).trim()
  for (const [noteName, layerButton] of [['Bergamot', '+ Top'], ['Rose', '+ Heart'], ['Cedar', '+ Base']]) {
    const button = cardNamed(noteName).getByRole('button', { name: layerButton, exact: true })
    await button.scrollIntoViewIfNeeded()
    await button.click()
  }
  await expect(page.locator('#layer-top .placed-note')).toHaveCount(1)
  await expect(page.locator('#layer-heart .placed-note')).toHaveCount(1)
  await expect(page.locator('#layer-base .placed-note')).toHaveCount(1)

  // Update intensity with the select control
  const topIntensity = page.locator('#layer-top .placed-note select').first()
  await topIntensity.selectOption('5')
  await expect(topIntensity).toHaveValue('5')

  // Reload and verify workspace draft persistence
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Fragrance Studio' })).toBeVisible()
  await expect(page.locator('#layer-top .placed-note')).toHaveCount(1)
  await expect(page.locator('#layer-heart .placed-note')).toHaveCount(1)
  await expect(page.locator('#layer-base .placed-note')).toHaveCount(1)
  await expect(page.locator('#layer-top .placed-note select').first()).toHaveValue('5')
  await expect(page.locator('.pyramid-summary')).toContainText(/3 notes/i)

  // Fragrance Twin
  await page.getByRole('tab', { name: /Fragrance Twin/ }).click()
  await expect(page).toHaveURL(/tab=twin/)
  await expect(page.getByText('Similarity reflects catalog note overlap only, not identical scent or shopping advice.')).toBeVisible()
  const matchResponse = page.waitForResponse(response =>
    response.url().endsWith('/api/v1/matches/fragrance') && response.request().method() === 'POST')
  await page.getByRole('button', { name: 'Find Fragrance Twins' }).click()
  const match = await matchResponse
  expect(match.status()).toBe(200)
  const firstTwin = page.locator('.twin-result-card').first()
  await expect(firstTwin).toBeVisible({ timeout: 15000 })
  await expect(firstTwin.locator('dt', { hasText: /^Score$/ })).toBeVisible()
  await expect(firstTwin.locator('dt', { hasText: /^Coverage$/ })).toBeVisible()
  const metricTexts = await firstTwin.locator('.metric-card dd').allInnerTexts()
  expect(metricTexts.some(text => text.includes('%'))).toBe(true)
  await expect(page.getByText(/algorithm/i).first()).toBeVisible()
  await expect(page.locator('.twin-result-card .layer-badge-unknown').first()).toBeVisible()
  const matchedPerfumeName = (await firstTwin.locator('.twin-name-button').innerText()).trim()

  // Open full perfume detail dialog via GET /perfumes/:id
  const detailResponse = page.waitForResponse(response =>
    /\/api\/v1\/perfumes\/[^/?]+$/.test(response.url()) && response.request().method() === 'GET')
  await firstTwin.getByRole('button', { name: 'View details' }).click()
  await detailResponse
  const detailDialog = page.locator('.perfume-detail-dialog')
  await expect(detailDialog).toBeVisible()
  await detailDialog.getByRole('button', { name: 'Close' }).click()
  await expect(detailDialog).toBeHidden()

  // Scent Constellation
  const relationResponse = page.waitForResponse(response =>
    response.url().includes('/api/v1/notes/relations?') && response.request().method() === 'GET')
  await page.getByRole('tab', { name: /Scent Constellation/ }).click()
  const relations = await (await relationResponse).json()
  const summary = page.locator('dl').filter({ hasText: 'Sample size' })
  await expect(summary.locator('dt:text-is("Sample size") + dd')).toHaveText(String(relations.meta.sampleSize))
  await expect(summary.locator('dt:text-is("Dataset version") + dd')).toHaveText(relations.meta.datasetVersion ?? 'unknown')
  const graph = page.locator('.constellation-svg')
  await expect(graph).toBeVisible({ timeout: 15000 })
  const nodes = page.locator('.constellation-node')
  await expect(nodes.first()).toBeVisible()
  await nodes.first().click()
  await expect(page.locator('.constellation-details')).toContainText('Selected note:')
  await page.getByRole('button', { name: 'Table view' }).click()
  await expect(page.locator('.constellation-tables table')).toHaveCount(2)
  await expect(page.locator('.constellation-tables caption', { hasText: 'Constellation notes' })).toBeVisible()
  await expect(page.locator('.constellation-tables caption', { hasText: 'Constellation edges' })).toBeVisible()
  await page.getByRole('button', { name: 'Clear focus' }).first().click()

  // Signature DNA
  const computeResponse = page.waitForResponse(response =>
    response.url().endsWith('/api/v1/signature/suggest') && response.request().method() === 'POST' &&
    response.request().postDataJSON()?.action === 'compute')
  await page.getByRole('tab', { name: /Signature DNA/ }).click()
  await computeResponse
  await expect(page.getByRole('heading', { name: 'Layer-aware note frequencies' })).toBeVisible()
  const favoriteInput = page.getByLabel('Favorite notes (comma separated)')
  await favoriteInput.fill(favoriteNoteId)
  const saveResponse = page.waitForResponse(response =>
    response.url().endsWith('/api/v1/signature/suggest') && response.request().method() === 'POST' &&
    response.request().postDataJSON()?.action === 'savePreferences')
  await page.getByRole('button', { name: 'Save Preferences' }).click()
  const saved = await saveResponse
  expect(saved.ok()).toBe(true)
  await expect(page.getByText('Preferences saved.')).toBeVisible()

  const recomputeResponse = page.waitForResponse(response =>
    response.url().endsWith('/api/v1/signature/suggest') && response.request().method() === 'POST' &&
    response.request().postDataJSON()?.action === 'compute')
  await page.reload()
  await recomputeResponse
  await expect(page.getByLabel('Favorite notes (comma separated)')).toHaveValue(favoriteNoteId)
  const recommendation = page.locator('.recommendation-card').first()
  await expect(recommendation).toBeVisible({ timeout: 15000 })
  await expect(recommendation.getByRole('link', { name: 'Open in Fragrance Twin' })).toBeVisible()

  // DOROTA: AI disabled fallback then deterministic mode
  const launcher = page.getByRole('button', { name: 'DOROTA', exact: true })
  await expect(launcher).toHaveAttribute('aria-expanded', 'false')
  await launcher.click()
  await expect(launcher).toHaveAttribute('aria-expanded', 'true')
  const drawer = page.getByRole('dialog', { name: 'DOROTA Assistant' })
  await expect(drawer).toBeVisible()
  await expect(drawer.getByText(/Current route:/)).toBeVisible()
  await drawer.getByLabel('Message DOROTA').fill('recommend ' + matchedPerfumeName)
  const aiResponse = page.waitForResponse(response =>
    response.url().endsWith('/api/v1/dorota') && response.request().method() === 'POST')
  await drawer.getByRole('button', { name: 'Send' }).click()
  await aiResponse
  const aiError = drawer.locator('.dorota-error')
  await expect(aiError).toBeVisible({ timeout: 15000 })
  await expect(aiError).toContainText('AI_DISABLED')
  await expect(aiError.getByRole('link', { name: 'Perfume studio' })).toHaveAttribute('href', '/perfume')
  await expect(aiError.getByRole('link', { name: 'Library' })).toHaveAttribute('href', '/library')
  await expect(aiError.getByRole('link', { name: 'Discovery' })).toHaveAttribute('href', '/discovery')

  const deterministicRequest = page.waitForRequest(request =>
    request.url().endsWith('/api/v1/dorota') && request.method() === 'POST')
  const deterministicResponse = page.waitForResponse(response =>
    response.url().endsWith('/api/v1/dorota') && response.request().method() === 'POST')
  await aiError.getByRole('button', { name: 'Run in Non-LLM Deterministic Mode' }).click()
  const deterministicBody = (await deterministicRequest).postDataJSON()
  expect(deterministicBody.mode).toBe('deterministic')
  const deterministic = await deterministicResponse
  expect(deterministic.ok()).toBe(true)
  const { conversationId } = (await deterministic.json()).data
  expect(conversationId).toBeTruthy()
  const followUp = page.waitForRequest(request =>
    request.url().endsWith('/api/v1/dorota') && request.method() === 'POST')
  await drawer.getByLabel('Message DOROTA').fill('recommend ' + matchedPerfumeName)
  await drawer.getByRole('button', { name: 'Send' }).click()
  expect((await followUp).postDataJSON().conversationId).toBe(conversationId)
  const referenceLink = drawer.locator('.dorota-ref-pill').first()
  await expect(referenceLink).toBeVisible({ timeout: 15000 })
  const referenceHref = await referenceLink.getAttribute('href')
  expect(referenceHref).toMatch(/^\/perfume/)
  await referenceLink.click()
  await expect(page).toHaveURL(/\/perfume/)
  if (referenceHref && referenceHref.includes('perfume=')) {
    const linkedDialog = page.locator('.perfume-detail-dialog')
    await expect(linkedDialog).toBeVisible()
    await linkedDialog.getByRole('button', { name: 'Close' }).click()
    await expect(linkedDialog).toBeHidden()
  }

  // Logout
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByRole('link', { name: 'Sign in', exact: true })).toBeVisible()
})

test('mobile viewport 375x812 has no horizontal overflow or unreachable controls', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  const email = 'scent-mobile-' + Date.now() + '@example.test'
  await register(page, email)
  await expectNoHorizontalOverflow(page)

  await page.locator('.mobile-nav summary').click()
  await page.locator('.mobile-nav').getByRole('link', { name: 'Fragrance', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Fragrance Studio' })).toBeVisible()
  await expectNoHorizontalOverflow(page)

  const noteCards = page.locator('.note-card')
  await expect(noteCards.first()).toBeVisible({ timeout: 15000 })
  const addTop = noteCards.first().getByRole('button', { name: '+ Top', exact: true })
  await addTop.scrollIntoViewIfNeeded()
  await addTop.click()
  await expect(page.locator('#layer-top .placed-note')).toHaveCount(1)
  await expectNoHorizontalOverflow(page)

  // One layer choice moves the note, and the focus goes with it.
  await page.locator('#layer-top .placed-note').getByLabel('Layer').selectOption('heart')
  await expect(page.locator('#layer-top .placed-note')).toHaveCount(0)
  await expect(page.locator('#layer-heart .placed-note').getByLabel('Layer')).toBeFocused()
  // The menu holds the order and the removal; removing keeps the focus in the layer.
  await page.locator('#layer-heart .placed-note summary').click()
  await page.locator('#layer-heart').getByRole('button', { name: 'Remove' }).click()
  await expect(page.locator('#layer-heart .placed-note')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Heart notes' })).toBeFocused()
  await addTop.click()
  await expect(page.locator('#layer-top .placed-note')).toHaveCount(1)

  await page.getByRole('tab', { name: /Fragrance Twin/ }).click()
  await expect(page.getByRole('button', { name: 'Find Fragrance Twins' })).toBeVisible()
  await expectNoHorizontalOverflow(page)

  const relationResponse = page.waitForResponse(response => response.url().includes('/api/v1/notes/relations?'))
  await page.getByRole('tab', { name: /Scent Constellation/ }).click()
  await relationResponse
  await expect(page.getByRole('button', { name: 'Table view' })).toBeVisible()
  await expectNoHorizontalOverflow(page)
  await page.getByRole('button', { name: 'Table view' }).click()
  await expect(page.locator('.constellation-tables table').first()).toBeVisible()
  await expectNoHorizontalOverflow(page)

  const computeResponse = page.waitForResponse(response =>
    response.url().endsWith('/api/v1/signature/suggest') && response.request().method() === 'POST' &&
    response.request().postDataJSON()?.action === 'compute')
  await page.getByRole('tab', { name: /Signature DNA/ }).click()
  await computeResponse
  await expect(page.getByLabel('Favorite notes (comma separated)')).toBeVisible()
  await expectNoHorizontalOverflow(page)

  const launcher = page.getByRole('button', { name: 'DOROTA', exact: true })
  await expect(launcher).toBeVisible()
  await launcher.click()
  const drawer = page.getByRole('dialog', { name: 'DOROTA Assistant' })
  await expect(drawer).toBeVisible()
  await expect(drawer.getByLabel('Message DOROTA')).toBeVisible()
  await expect(drawer.getByRole('button', { name: 'Send' })).toBeVisible()
  await expect(drawer.getByRole('button', { name: 'Cancel' })).toBeVisible()
  await expect(drawer.getByRole('button', { name: 'Clear' })).toBeVisible()
  await expectNoHorizontalOverflow(page)
  await drawer.getByRole('button', { name: 'Close' }).click()
  await expect(drawer).toBeHidden()
  await expect(launcher).toBeFocused()
})
