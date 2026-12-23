import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { PDFDocument } from 'pdf-lib'
import { create, saved, signUp } from './steps'

test.beforeEach(async ({ page }) => {
  page.on('pageerror', (e) => {
    throw e
  })
  await signUp(page)
})
const press = async (page: Page, name: string) => {
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page
      .getByRole('dialog')
      .getByRole('button', { name: `Download ${name}`, exact: true })
      .click(),
  ])
  return { name: file.suggestedFilename(), bytes: await readFile(await file.path()) }
}

test('a budget: own prices, quantities and costs add up, are kept, and follow the design', async ({ page }) => {
  await create(page, 'Corner cafe', 'Cafe')
  await saved(page)
  await page.getByRole('button', { name: 'Budget' }).click()
  const box = page.getByRole('dialog', { name: 'Quantities and budget' }),
    total = box.getByRole('region', { name: 'Total' })
  await expect(total).toContainText('lines have no price yet')
  const floors = box.getByRole('region', { name: 'Floors', exact: true })
  await floors.getByLabel(/^Quantity of/).fill('10')
  await floors.getByLabel(/^Price of/).fill('1,500')
  await floors.getByLabel(/^Price of/).press('Enter')
  await box.getByLabel('Currency').fill('₹')
  await expect(total).toContainText('₹ 15,000.00')
  await box.getByRole('button', { name: 'Add another cost' }).click()
  await box.getByLabel('Name of this cost').fill('Transport')
  await box.getByLabel('Price of Transport').fill('500')
  await box.getByLabel('Limit').fill('15000')
  await box.getByLabel('Limit').press('Enter')
  await expect(total).toContainText('₹ 500.00 over your limit')
  await floors.getByLabel(/^Price of/).fill('-3')
  await floors.getByLabel(/^Price of/).press('Enter')
  await expect(floors.getByLabel(/^Price of/)).toHaveAttribute('aria-invalid', 'true')
  await expect(total).toContainText('₹ 15,500.00')
  await expect(box.getByRole('status', { name: 'Saving the budget' })).toHaveText('Saved')

  await page.reload()
  await page.getByRole('button', { name: 'Budget' }).click()
  await expect(total).toContainText('₹ 15,500.00')
  await expect(box.getByLabel('Name of this cost')).toHaveValue('Transport')
  const [csv] = await Promise.all([
    page.waitForEvent('download'),
    box.getByRole('button', { name: 'Download list' }).click(),
  ])
  expect(csv.suggestedFilename()).toBe('Corner cafe budget.csv')
  expect(await readFile(await csv.path(), 'utf8')).toContain('Other costs,Transport,,1,piece,500,500.00,')
  // back to what the plan says
  await floors.getByRole('button', { name: 'Use the plan' }).click()
  await expect(floors.getByLabel(/^Quantity of/)).not.toHaveValue('10')
})

test('downloads open again: plan, lists, summary, picture, 3D model and design', async ({ page }) => {
  await create(page, 'Lake house', 'Home', { rooms: 3, floors: 2, length: '9', width: '8' })
  await saved(page)
  await page.getByRole('button', { name: 'Download', exact: true }).click()
  await expect(page.getByRole('dialog').locator('canvas')).toBeVisible()
  const plan = await press(page, 'Floor plan')
  expect(plan.name).toBe('Lake house floor plan.pdf')
  expect((await PDFDocument.load(plan.bytes)).getPageCount()).toBe(2)
  for (const list of ['Material list', 'Furniture list', 'Project summary'])
    expect((await PDFDocument.load((await press(page, list)).bytes)).getPageCount()).toBeGreaterThan(0)
  expect((await press(page, 'Spreadsheet')).bytes.toString('utf8')).toContain('Floors,')

  await page.getByLabel('Size of the picture').selectOption('1280')
  const png = (await press(page, 'Picture')).bytes
  expect(png.subarray(1, 4).toString()).toBe('PNG')
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1280, 720])
  expect(png.length).toBeGreaterThan(50_000) // an empty view would be far smaller

  const data = JSON.parse((await press(page, 'Design data')).bytes.toString('utf8'))
  const id = page.url().split('/').at(-1)
  const kept = await (await page.request.get(`/api/projects/${id}`)).json()
  expect(data.scene).toEqual(kept.scene)

  const glb = (await press(page, '3D model')).bytes
  expect(glb.toString('latin1', 0, 4)).toBe('glTF')
  expect(glb.readUInt32LE(8)).toBe(glb.length)
  const model = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12)))
  // both floors are in it: something stands higher than the ground floor is tall
  const heights = model.nodes.map((n: { matrix?: number[]; translation?: number[] }) => n.matrix?.[13] ?? n.translation?.[1] ?? 0) // prettier-ignore
  expect(Math.max(...heights)).toBeGreaterThan(3)
  expect(model.images.length).toBeGreaterThan(3)
})
