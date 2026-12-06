import { expect, test } from '@playwright/test'

test('Maison and gated teammate rooms are reachable', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Waldorf' })).toBeVisible()
  await page.getByRole('link', { name: 'Fabric', exact: true }).click()
  await expect(page.getByText('This room is not implemented in the current build.')).toBeVisible()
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
