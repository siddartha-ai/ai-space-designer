import { expect, test, type Page } from '@playwright/test'

export const password = 'a long password'
let n = 0
/** `then` is a heading on the page that comes after it */
export async function signUp(page: Page, path = '/register', then: string | RegExp = /^(Your work|New project)$/) {
  const email = `e2e-${Date.now()}-${test.info().workerIndex}-${n++}@example.com`
  await page.goto(path)
  await page.getByLabel('Your name').fill('Ana Costa')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByRole('heading', { name: then })).toBeVisible()
  return email
}
interface Choices {
  units?: 'metres' | 'feet' | 'inches'
  length?: string
  width?: string
  rooms?: number
  floors?: number
}
/** Goes through the whole project setup. */
export async function create(page: Page, name: string, kind: string, o: Choices = {}) {
  await page.goto('/app')
  await page.getByRole('link', { name: 'New project' }).click()
  // the dashboard has buttons with the same names
  await expect(page.getByRole('heading', { name: 'What are you designing?' })).toBeVisible()
  const next = page.getByRole('button', { name: 'Next' })
  await page.getByText(kind, { exact: true }).first().click()
  await next.click()
  await page.getByLabel('Name (optional)').fill(name)
  if (o.units) await page.getByText(o.units, { exact: true }).click()
  await next.click()
  if (o.rooms) await page.getByLabel(/^Rooms/).selectOption(String(o.rooms))
  if (o.floors) await page.getByLabel('Floors').selectOption(String(o.floors))
  if (o.length) await page.getByLabel('Length').fill(o.length)
  if (o.width) await page.getByLabel('Width').fill(o.width)
  await next.click()
  await page.getByRole('button', { name: 'Create project' }).click()
  await expect(page.getByRole('heading', { name })).toBeVisible()
}
export const saved = (page: Page) => expect(page.getByRole('status', { name: 'Saving' })).toHaveText('Saved')
