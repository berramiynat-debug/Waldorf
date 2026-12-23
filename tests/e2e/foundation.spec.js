import { expect, test } from '@playwright/test'

test('Maison and the eight room routes are reachable', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('A textile house you can work in')
  await expect(page.getByRole('link', { name: 'Start a fabric' })).toHaveAttribute('href', '/fabric')
  const groups = page.getByRole('main').getByRole('listitem').getByRole('link')
  expect(await groups.evaluateAll(links => links.map(link => link.getAttribute('href'))))
    .toEqual(['/library', '/discovery', '/fabric', '/perfume', '/forensics', '/climate', '/wardrobe', '/runway'])
  for (const [path, title] of [
    ['/library', 'Textile Library'], ['/fabric', 'Fabric Studio'], ['/discovery', 'Fashion Discovery'],
    ['/perfume', 'Fragrance Studio'], ['/forensics', 'Forensics'], ['/climate', 'Climate Couture'],
  ]) {
    await page.goto(path)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(title)
  }
  for (const path of ['/wardrobe', '/runway', '/account']) {
    await page.goto(path)
    await expect(page).toHaveURL(/\/login$/)
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
  }
})

test('register, open the account page and log out from the shared shell', async ({ page }) => {
  await page.goto('/register')
  await page.getByLabel('Email').fill('base-browser@example.test')
  await page.getByLabel('Password').fill('test-only-password')
  await page.getByRole('button', { name: 'Create an account' }).click()
  await expect(page).toHaveURL(/\/wardrobe$/)
  await page.getByRole('link', { name: 'Account', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Your account' })).toBeVisible()
  await expect(page.getByText('base-browser@example.test')).toBeVisible()
  for (const kind of ['Fabrics', 'Fragrances', 'Looks', 'Collections', 'Inspections', 'Travel plans']) {
    await expect(page.getByRole('row', { name: kind }).getByRole('cell').first()).toHaveText('0')
  }
  await page.setViewportSize({ width: 375, height: 812 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByRole('link', { name: 'Sign in', exact: true })).toBeVisible()
})

test('every public page fits a phone and a desktop screen', async ({ page }) => {
  for (const width of [375, 1440]) {
    await page.setViewportSize({ width, height: 812 })
    for (const path of ['/', '/login', '/register', '/library', '/fabric', '/discovery', '/perfume', '/forensics', '/climate']) {
      await page.goto(path)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      expect(await page.evaluate(() => document.documentElement.scrollWidth), path + ' at ' + width).toBeLessThanOrEqual(width)
    }
  }
})
