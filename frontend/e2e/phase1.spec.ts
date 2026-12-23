import { expect, test, type Page } from '@playwright/test'

const password = 'a long password'
let n = 0
async function signUp(page: Page, path = '/register') {
  const email = `e2e-${Date.now()}-${test.info().workerIndex}-${n++}@example.com`
  await page.goto(path)
  await page.getByLabel('Your name').fill('Ana Costa')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByRole('heading', { name: 'Your work' })).toBeVisible()
  return email
}
async function create(page: Page, name: string, kind: string) {
  await page.goto('/app')
  await page.getByRole('button', { name: 'New project' }).click()
  await page.getByLabel('Name', { exact: true }).fill(name)
  await page.getByRole('dialog').getByText(kind, { exact: true }).click()
  await page.getByRole('button', { name: 'Create project' }).click()
  await expect(page.getByRole('heading', { name })).toBeVisible()
}

test.beforeEach(({ page }) => {
  page.on('pageerror', (e) => {
    throw e
  })
})

test('the website shows a live room and leads to sign up', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(page.locator('canvas[data-engine]')).toBeVisible({ timeout: 20_000 })
  await page.getByRole('button', { name: 'Terrazzo' }).click()
  await expect(page.getByRole('button', { name: 'Terrazzo' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('link', { name: 'Start a design' }).click()
  await expect(page).toHaveURL(/register/)
})

test('no page is wider than a phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await signUp(page)
  for (const path of ['/', '/app', '/nowhere']) {
    await page.goto(path)
    await expect(page.getByRole('heading').first()).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThanOrEqual(360)
  }
})

test('accounts: private pages, log out, wrong password, log in', async ({ page }) => {
  await page.goto('/app?category=cafe')
  await expect(page).toHaveURL(/login/)
  const email = await signUp(page)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Your work' })).toBeVisible()
  await page.getByRole('button', { name: 'Log out' }).click()
  await expect(page.getByRole('heading', { name: 'Log in' })).toBeVisible()
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill('wrong')
  await page.getByRole('button', { name: 'Log in' }).click()
  await expect(page.getByRole('alert')).toHaveText('That email and password do not match.')
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Log in' }).click()
  await expect(page.getByRole('heading', { name: 'Your work' })).toBeVisible()
})

test('dashboard: empty state, create, search, filter, rename, delete, undo', async ({ page }) => {
  await signUp(page)
  await expect(page.getByRole('heading', { name: 'What would you like to design?' })).toBeVisible()
  await create(page, 'Harbour cafe', 'Cafe')
  await create(page, 'Beach hotel', 'Hotel')
  await page.goto('/app')
  const cards = page.getByRole('main').getByRole('heading', { level: 2 })
  await expect(cards).toHaveText(['Beach hotel', 'Harbour cafe'])
  await page.getByLabel('Search by name').fill('harb')
  await expect(cards).toHaveText(['Harbour cafe'])
  await page.getByLabel('Search by name').fill('zzz')
  await expect(page.getByRole('heading', { name: 'Nothing matches' })).toBeVisible()
  await page.getByRole('button', { name: 'Clear the search' }).click()
  await page.getByRole('button', { name: 'Hotel', exact: true }).click()
  await expect(cards).toHaveText(['Beach hotel'])
  await page.getByRole('button', { name: 'Rename Beach hotel' }).click()
  await page.getByLabel('Name', { exact: true }).fill('Dune hotel')
  await page.getByRole('dialog').getByRole('button', { name: 'Rename' }).click()
  await expect(cards).toHaveText(['Dune hotel'])
  await page.getByRole('button', { name: 'Delete Dune hotel' }).click()
  await expect(cards).toHaveText(['Nothing matches'])
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(cards).toHaveText(['Dune hotel'])
})

test('a project keeps its finishes and its saved versions', async ({ page }) => {
  await signUp(page)
  await create(page, 'Corner cafe', 'Cafe')
  await expect(page.locator('canvas[data-engine]')).toBeVisible({ timeout: 20_000 })
  await page.getByRole('combobox', { name: 'Floor' }).selectOption('terrazzo')
  await expect(page.getByText('Saved', { exact: true })).toBeVisible()
  await page.getByLabel('Save a version').fill('Terrazzo idea')
  await page.getByRole('button', { name: 'Save a version' }).click()
  await expect(page.getByText('is in your saved designs')).toBeVisible()
  await page.reload()
  await expect(page.getByRole('combobox', { name: 'Floor' })).toHaveValue('terrazzo')
  await page.goto('/app?show=designs')
  await expect(page.getByRole('heading', { name: 'Terrazzo idea' })).toBeVisible()
})
