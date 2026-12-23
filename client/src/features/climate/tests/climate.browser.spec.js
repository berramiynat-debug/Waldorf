// Browser path for Climate Couture and Travel Capsule against the SYNTHETIC test API (test-server.mjs).
// This verifies UI behaviour and API wiring; it is not a live weather or live catalogue run.
import { expect, test } from '@playwright/test'

const iso = days => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10)
const fabricDesigns = /\/api\/v1\/designs\?kind=fabric&limit=50$/
const savedLooks = /\/api\/v1\/looks\?limit=50$/
let counter = 0

async function signUp(page) {
  counter += 1
  await page.goto('/register')
  await page.getByLabel('Email').fill(`climate-browser-${Date.now()}-${counter}@example.test`)
  await page.getByLabel('Password').fill('test-only-password')
  await page.getByRole('button', { name: 'Create an account' }).click()
  await expect(page).toHaveURL(/\/wardrobe$/)
}

async function pickCity(page, scope, name = 'Synthetic City') {
  await scope.getByLabel('City').fill(name)
  await scope.getByRole('button', { name: 'Find city' }).click()
}

test('Climate Couture: city, forecast, chart, freshness, fabric comparison and garments', async ({ page }) => {
  await signUp(page)
  // An empty but connected Wardrobe is distinct from a feature-unavailable response.
  await page.route(fabricDesigns, route => route.fulfill({ json: { data: [], meta: { total: 0 } } }))
  await page.route(savedLooks, route => route.fulfill({ json: { data: [], meta: { total: 0 } } }))
  await page.goto('/climate')
  await expect(page.getByRole('heading', { name: 'Climate Couture' })).toBeVisible()
  // Disambiguation is explicit.
  await pickCity(page, page, 'Twin')
  await expect(page.getByText('Several places match. Choose one:')).toBeVisible()
  await page.getByRole('button', { name: /Twin, North Synthetic/ }).click()
  await expect(page.getByText(/Selected: .*Twin, North Synthetic/)).toBeVisible()

  await pickCity(page, page)
  await expect(page.getByText(/Selected: .*Synthetic City/)).toBeVisible()
  await expect(page.getByRole('img', { name: /Hourly forecast/ })).toBeVisible()
  await expect(page.getByText(/^Forecast$/).first()).toBeVisible()
  await expect(page.getByText(/model output, not observations · fetched/)).toBeVisible()
  // Open-Meteo licence: a link next to the displayed data.
  await expect(page.getByRole('link', { name: 'Weather data by Open-Meteo.com' })).toHaveAttribute('href', 'https://open-meteo.com/')
  await expect(page.getByText(/23\/24 hours/)).toBeVisible() // the synthetic gap is reported, not hidden
  await page.getByLabel('Inspect an hour').selectOption({ index: 13 })
  await expect(page.getByText(/ 12:00 · .* °C · humidity .* · chance of precipitation 20 % · Mainly clear/)).toBeVisible()
  await expect(page.getByText('Chance of precipitation 70 %').first()).toBeVisible()
  await page.getByLabel('Inspect an hour').selectOption({ index: 14 })
  await expect(page.getByText(/ 13:00 · .* · chance of precipitation n\/a/)).toBeVisible()
  await page.getByText('Show hourly data table').click()
  await expect(page.getByRole('cell', { name: 'n/a' }).first()).toBeVisible()
  await page.getByLabel('Wind (km/h)').check()
  await page.getByLabel('Wind unit').selectOption('m/s')
  await expect(page.getByLabel('Wind (m/s)')).toBeChecked()

  await expect(page.getByText('You have no saved fabric designs yet.')).toBeVisible()
  await page.getByLabel('Name', { exact: true }).fill('Linen voile')
  await page.getByLabel('Fiber 1').selectOption('linen')
  await page.getByRole('button', { name: 'Add manual fabric' }).click()
  await page.getByLabel('Name', { exact: true }).fill('Wool flannel')
  await page.getByLabel('Fiber 1').selectOption('wool')
  await page.getByLabel('Mass g/m² (optional)').fill('320')
  await page.getByRole('button', { name: 'Add manual fabric' }).click()
  await expect(page.getByRole('list', { name: 'Fabrics to compare' }).getByRole('listitem')).toHaveCount(2)
  await page.getByRole('button', { name: 'Compare for these conditions' }).click()
  await expect(page.getByText('Best heuristic fit:')).toBeVisible()
  await expect(page.getByText('Best heuristic fit: Wool flannel')).toBeVisible()
  await expect(page.getByRole('cell', { name: /user_entered/ }).first()).toBeVisible()

  // Planning assumption is labeled and changes the result.
  await page.getByLabel('Planning assumption').check()
  await expect(page.getByText('Your planning assumption (not a weather forecast)')).toBeVisible()
  await page.getByLabel('Min temperature (°C)').fill('29')
  await page.getByLabel('Max temperature (°C)').fill('36')
  await page.getByRole('button', { name: 'Compare for these conditions' }).click()
  await expect(page.getByText('Best heuristic fit: Linen voile')).toBeVisible()
  await page.getByLabel('Selected forecast day').check()

  await page.getByLabel('Category').selectOption('outerwear_coat')
  await page.getByRole('button', { name: 'Find garments' }).click()
  await expect(page.getByRole('heading', { name: 'Synthetic wool coat' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Open Discovery' })).toHaveAttribute('href', '/discovery?product=' + 'e1'.repeat(12))
  await expect(page.getByText('archival record').first()).toBeVisible()
  await page.getByLabel('Source', { exact: true }).selectOption('wardrobe')
  await page.getByLabel('Category').selectOption('')
  await page.getByRole('button', { name: 'Find garments' }).click()
  await expect(page.getByText('in your looks').first()).toBeVisible()
  await page.getByRole('button', { name: 'Add to a look…' }).first().click()
  await expect(page.getByText(/You have no saved looks yet/)).toBeVisible()
})

test('Climate Couture is public and opens saved fabrics only after sign-in', async ({ page }) => {
  const wardrobeRequests = []
  page.on('request', request => {
    if (fabricDesigns.test(request.url()) || savedLooks.test(request.url())) wardrobeRequests.push(request.url())
  })
  await page.goto('/climate')
  await expect(page.getByRole('heading', { name: 'Climate Couture' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Sign in to Climate Couture' })).toBeVisible()
  expect(wardrobeRequests).toHaveLength(0)
  await page.getByRole('link', { name: 'Travel Capsule' }).click()
  await expect(page).toHaveURL(/\/login$/)

  await signUp(page)
  await page.route(fabricDesigns, route => route.fulfill({
    status: 503, json: { error: { code: 'FEATURE_UNAVAILABLE', message: 'Wardrobe is unavailable.' } },
  }), { times: 1 })
  await page.goto('/climate')
  await expect(page.getByText(/Your saved designs are not available right now/)).toBeVisible()
  await expect(page.getByText('You have no saved fabric designs yet.')).toHaveCount(0)

  await page.route(fabricDesigns, route => route.fulfill({
    json: { data: [{ id: 'd1'.repeat(12), name: 'Saved wool' }], meta: { total: 1 } },
  }))
  await page.reload()
  await page.getByRole('button', { name: 'Add “Saved wool”' }).click()
  const selected = page.getByRole('list', { name: 'Fabrics to compare' })
  await expect(selected.getByText('Saved wool (saved design)')).toBeVisible()
})

test('Climate Couture: stale, provider failure and out-of-horizon states', async ({ page }) => {
  await signUp(page)
  await page.goto('/climate')
  await page.getByRole('button', { name: 'Coordinates' }).click()
  await page.getByLabel('Latitude').fill('10')
  await page.getByLabel('Longitude').fill('20')
  await page.getByRole('button', { name: 'Use coordinates' }).click()
  await expect(page.getByText('Stale forecast')).toBeVisible()
  await expect(page.getByText(/older than its freshness window/)).toBeVisible()

  await page.getByLabel('Latitude').fill('-10')
  await page.getByRole('button', { name: 'Use coordinates' }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'Weather information is temporarily unavailable.' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible()

  await page.getByLabel('Latitude').fill('41')
  await page.getByRole('button', { name: 'Use coordinates' }).click()
  await page.getByLabel('First day').fill(iso(40))
  await expect(page.getByText(/No forecast is available for these dates \(beyond the forecast horizon\)/)).toBeVisible()
  await page.getByLabel('Latitude').fill('95')
  await page.getByRole('button', { name: 'Use coordinates' }).click()
  await expect(page.getByText('Latitude must be between -90 and 90.')).toBeVisible()
})

test('Travel Capsule: generate, lock/exclude rerun, save, reload, history, print and export', async ({ page }) => {
  await signUp(page)
  await page.goto('/climate/travel')
  await expect(page.getByRole('heading', { name: 'Travel Capsule' })).toBeVisible()
  await pickCity(page, page)
  await expect(page.getByText(/Selected: .*Synthetic City/)).toBeVisible()
  await page.getByLabel('Departure (local date)').fill(iso(1))
  await page.getByLabel('Return (inclusive)').fill(iso(17))
  await page.getByLabel('Item limit').fill('3')
  await page.getByLabel(/Include suggestions from the verified catalogue/).check()
  await page.getByRole('button', { name: 'Generate capsule' }).click()

  await expect(page.getByRole('heading', { name: /Capsule · \d\/3 items/ })).toBeVisible()
  // The trip runs to day 17 but the horizon ends at day 15, so days 16 and 17 must be listed as unknown.
  await expect(page.getByText(/^Unknown: /)).not.toContainText('none')
  await expect(page.getByText(/^Forecast: /)).not.toContainText('none')
  const cards = page.getByRole('region', { name: /^Capsule ·/ }).locator('.climate-card')
  expect(await cards.count()).toBeLessThanOrEqual(3)
  await expect(page.getByText('owned (saved look)').first()).toBeVisible()

  // Out-of-horizon day gets a labeled assumption.
  await page.getByRole('button', { name: /^Add assumption for / }).first().click()
  const assumption = page.getByRole('group', { name: /^Assumption for / })
  await expect(assumption).toBeVisible()
  // Fields start empty: no invented climate value until the user types one.
  await expect(assumption.getByLabel('Min temperature (°C)')).toHaveValue('')
  await expect(page.getByRole('button', { name: 'Rerun capsule' })).toBeDisabled()
  await assumption.getByLabel('Min temperature (°C)').fill('4')
  await assumption.getByLabel('Max temperature (°C)').fill('9')

  // Lock the first item, exclude the second, then rerun.
  const firstName = await cards.nth(0).getByRole('heading').innerText()
  const secondName = await cards.nth(1).getByRole('heading').innerText()
  await cards.nth(0).getByRole('button', { name: 'Lock' }).click()
  await cards.nth(1).getByRole('button', { name: 'Exclude' }).click()
  await expect(page.getByText('Inputs changed since the last run.')).toBeVisible()
  await page.getByRole('button', { name: 'Rerun capsule' }).click()
  await expect(page.getByText(/Your assumptions: /)).not.toContainText('none')
  await expect(cards.filter({ hasText: firstName }).getByText('locked')).toBeVisible()
  await expect(cards.filter({ hasText: secondName })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Daily outfits' })).toBeVisible()
  await expect(page.getByRole('cell', { name: 'Your assumption' })).toBeVisible()
  const checkbox = page.getByRole('region', { name: 'Packing checklist' }).getByRole('checkbox').first()
  await checkbox.check()
  await expect(checkbox).toBeChecked()

  // Print uses the browser dialog; stub it to assert the control works.
  await page.evaluate(() => { window.__printed = 0; window.print = () => { window.__printed += 1 } })
  await page.getByRole('button', { name: 'Print checklist' }).click()
  expect(await page.evaluate(() => window.__printed)).toBe(1)
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export JSON' }).click()
  expect((await download).suggestedFilename()).toBe('waldorf-travel-capsule.json')

  await page.getByLabel('Plan name').fill('Synthetic winter trip')
  await page.getByRole('button', { name: 'Save plan' }).click()
  await expect(page.getByText('Editing saved plan “Synthetic winter trip” · revision 1')).toBeVisible()

  await page.reload()
  await expect(page.getByRole('heading', { name: 'Synthetic winter trip' })).toBeVisible()
  const saved = page.locator('.climate-plan-list li').filter({ hasText: 'Synthetic winter trip' })
  await saved.getByRole('button', { name: 'Open' }).click()
  await expect(page.getByText('Editing saved plan “Synthetic winter trip” · revision 1')).toBeVisible()
  await expect(page.getByRole('heading', { name: /Capsule · \d\/3 items/ })).toBeVisible()
  // Regression: an unchanged reopened plan must not look edited, and saving a revision must be possible.
  await expect(page.getByText('Inputs changed since the last run.')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Save as new revision' })).toBeEnabled()
  await expect(page.getByRole('group', { name: /^Assumption for / })).toHaveCount(1)
  // Edit: change an input, rerun and save the result as the next revision of the same plan.
  await page.getByLabel('Item limit').fill('2')
  await expect(page.getByRole('button', { name: 'Save as new revision' })).toBeDisabled()
  await page.getByRole('button', { name: 'Rerun capsule' }).click()
  await expect(page.getByRole('heading', { name: /Capsule · \d\/2 items/ })).toBeVisible()
  await page.getByRole('button', { name: 'Save as new revision' }).click()
  await expect(page.getByText('Editing saved plan “Synthetic winter trip” · revision 2')).toBeVisible()
  await expect(page.getByRole('heading', { name: /Capsule · \d\/2 items/ })).toBeVisible()
  await saved.getByRole('button', { name: 'Refresh forecast' }).click()
  await expect(page.getByText('Forecast refreshed as a new revision.')).toBeVisible()
  await expect(page.getByText('Editing saved plan “Synthetic winter trip” · revision 3')).toBeVisible()
  await saved.getByRole('button', { name: 'History' }).click()
  const dialog = page.getByRole('dialog', { name: /History/ })
  await expect(dialog.getByText(/Revision 3 · refresh/)).toBeVisible()
  await expect(dialog.getByText(/Revision 2 · edit/)).toBeVisible()
  await dialog.getByRole('listitem').filter({ hasText: 'Revision 1 · create' }).getByRole('button', { name: 'Restore as new revision' }).click()
  await expect(page.getByText('Restored revision 1 as a new revision.')).toBeVisible()
  await expect(page.getByText('Editing saved plan “Synthetic winter trip” · revision 4')).toBeVisible()
  await expect(page.getByRole('heading', { name: /Capsule · \d\/3 items/ })).toBeVisible()

  await saved.getByRole('button', { name: 'Delete' }).click()
  await page.getByRole('dialog', { name: 'Delete this plan?' }).getByRole('button', { name: 'Delete plan' }).click()
  await expect(page.getByText('No saved plans yet.')).toBeVisible()
})

test('Travel Capsule: another account cannot list or open a saved plan', async ({ page, browser }) => {
  await signUp(page)
  await page.goto('/climate/travel')
  await pickCity(page, page)
  await expect(page.getByText(/Selected: .*Synthetic City/)).toBeVisible()
  await page.getByRole('button', { name: 'Generate capsule' }).click()
  await page.getByLabel('Plan name').fill('Private trip')
  const created = page.waitForResponse(response => response.url().endsWith('/climate/plans') && response.request().method() === 'POST')
  await page.getByRole('button', { name: 'Save plan' }).click()
  const { data: plan } = await (await created).json()
  await expect(page.getByRole('heading', { name: 'Private trip' })).toBeVisible()

  const context = await browser.newContext()
  const other = await context.newPage()
  await signUp(other)
  await other.goto('/climate/travel')
  await expect(other.getByText('No saved plans yet.')).toBeVisible()
  await expect(other.getByText('Private trip')).toHaveCount(0)
  // Reuse the second account's own request, with its real session, for the first account's plan ID.
  const listed = other.waitForRequest(request => request.url().includes('/climate/plans?'))
  await other.reload()
  const request = await listed
  const direct = await other.request.get(request.url().replace(/\/plans\?.*$/, '/plans/' + plan.id), { headers: await request.allHeaders() })
  expect(direct.status()).toBe(404)
  await context.close()
})

test('Travel Capsule: zero limit, invalid dates and mobile keyboard use', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await signUp(page)
  await page.goto('/climate/travel')
  await page.getByLabel('City').fill('Synthetic City')
  await page.getByLabel('City').press('Enter')
  await expect(page.getByText(/Selected: .*Synthetic City/)).toBeVisible()
  await page.getByLabel('Departure (local date)').fill(iso(5))
  await page.getByLabel('Return (inclusive)').fill(iso(2))
  await expect(page.getByText('The return date is before the departure date.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Generate capsule' })).toBeDisabled()
  await page.getByLabel('Return (inclusive)').fill(iso(6))
  await page.getByLabel('Item limit').fill('0')
  await page.getByRole('button', { name: 'Generate capsule' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByText('The item limit is 0, so nothing can be packed.')).toBeVisible()
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(await overflow()).toBeLessThanOrEqual(1)
  await page.goto('/climate')
  await page.getByLabel('City').fill('Synthetic City')
  await page.getByLabel('City').press('Enter')
  await expect(page.getByRole('img', { name: /Hourly forecast/ })).toBeVisible()
  expect(await overflow()).toBeLessThanOrEqual(1)
})
