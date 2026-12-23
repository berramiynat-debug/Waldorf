import { expect, test } from '@playwright/test'

test('a saved travel plan revision is linked to a fabric and exported in its passport', async ({ page }, info) => {
  await page.goto('/register')
  await page.getByLabel('Email').fill('travel-passport@example.test')
  await page.getByLabel('Password').fill('test-only-password')
  await page.getByRole('button', { name: 'Create an account' }).click()
  await expect(page).toHaveURL(/\/wardrobe$/)
  // The Climate suite covers the planner itself; this test starts from a plan saved through the real API.
  const token = await page.evaluate(() => Object.values(sessionStorage).map(value => {
    try { return JSON.parse(value).token } catch { return null }
  }).find(Boolean))
  const day = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10)
  const headers = { authorization: 'Bearer ' + token }
  const created = await page.request.post('http://127.0.0.1:3000/api/v1/climate/plans', { headers, data: {
    name: 'İzmir gezisi', input: { destination: { label: 'Synthetic coast', coordinates: { latitude: 38.42, longitude: 27.14 },
      timezone: 'Europe/Istanbul' }, startDate: day, endDate: day, limit: 2 } } })
  expect(created.status()).toBe(201)
  const plan = (await created.json()).data

  await page.getByRole('button', { name: 'New fabric' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Design name').fill('Yol kumaşı')
  await dialog.getByLabel('Fiber', { exact: true }).selectOption('cotton')
  await dialog.getByRole('button', { name: 'Add fiber' }).click()
  await dialog.getByText(/Passport references/).click()
  await dialog.getByLabel('Saved travel plan').selectOption({ label: `İzmir gezisi · ${day} to ${day} · v1` })
  await expect(dialog.getByText('Passport references (1)')).toBeVisible()
  await dialog.getByRole('button', { name: 'Save design' }).click()
  await expect(dialog).toHaveCount(0)

  // The passport keeps revision 1 after the plan changes.
  const renamed = await page.request.patch('http://127.0.0.1:3000/api/v1/climate/plans/' + plan.id,
    { headers, data: { expectedVersion: 1, name: 'Changed later' } })
  expect(renamed.status()).toBe(200)
  const article = page.getByRole('article').filter({ hasText: 'Yol kumaşı' })
  const lookup = page.waitForResponse(response => response.url().endsWith(`/plans/${plan.id}/revisions/${plan.revisionId}/passport`))
  const download = page.waitForEvent('download')
  await article.getByRole('button', { name: 'Design passport' }).click()
  const facts = await lookup
  expect(facts.status()).toBe(200)
  expect((await facts.json()).data).toMatchObject({ name: 'İzmir gezisi', version: 1 })
  await (await download).saveAs(info.outputPath('travel-passport.pdf'))

  await article.getByRole('button', { name: 'Edit details' }).click()
  await page.getByRole('dialog').getByText('Passport references (1)').click()
  await expect(page.getByRole('dialog').getByLabel('Saved travel plan').locator('option:checked'))
    .toHaveText('Linked revision (plan edited or removed since)')
})
