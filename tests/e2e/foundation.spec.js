import { expect, test } from '@playwright/test'

test('Maison and the eight room routes are reachable', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Waldorf' })).toBeVisible()
  for (const [path, title] of [
    ['/library', 'Textile Library'], ['/fabric', 'Fabric Studio'], ['/discovery', 'Fashion Discovery'],
    ['/perfume', 'Fragrance Studio'], ['/forensics', 'Forensics'], ['/climate', 'Climate Couture'],
  ]) {
    await page.goto(path)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(title)
  }
  for (const path of ['/wardrobe', '/runway']) {
    await page.goto(path)
    await expect(page).toHaveURL(/\/login$/)
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
  }
})

test('register and log out from the shared shell', async ({ page }) => {
  await page.goto('/register')
  await page.getByLabel('Email').fill('base-browser@example.test')
  await page.getByLabel('Password').fill('test-only-password')
  await page.getByRole('button', { name: 'Create an account' }).click()
  await expect(page).toHaveURL(/\/wardrobe$/)
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByRole('link', { name: 'Sign in', exact: true })).toBeVisible()
})
