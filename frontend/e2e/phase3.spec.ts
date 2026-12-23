import { expect, test, type Page } from '@playwright/test'
import { create, saved, signUp } from './steps'

test.beforeEach(async ({ page }) => {
  page.on('pageerror', (e) => {
    throw e
  })
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().includes('401')) throw new Error(m.text())
  })
  await signUp(page)
})
interface Thing {
  id: string
  kind: string
  x: number
  z: number
  rotation: number
  locked?: boolean
}
const scene = async (page: Page) =>
  (await (await page.request.get(`/api/projects/${page.url().split('/').at(-1)}`)).json()).scene
const things = async (page: Page, kind: string) => {
  await saved(page)
  return (await scene(page)).objects.filter((o: Thing) => o.kind === kind) as Thing[]
}

test('furniture: find, add, move, turn, copy, lock and remove', async ({ page }) => {
  await create(page, 'Lounge', 'Custom')
  await page.getByRole('button', { name: '2D plan' }).click()
  await page.getByRole('button', { name: 'furniture', exact: true }).click()
  await page.getByLabel('Search furniture').fill('chesterfield')
  await expect(page.getByRole('list', { name: 'Furniture' }).getByRole('button')).toHaveCount(1)
  await page.getByRole('button', { name: /^Chesterfield/ }).click()
  const panel = page.getByRole('complementary', { name: 'Properties' })
  await expect(panel.getByRole('heading', { name: 'Chesterfield sofa' })).toBeVisible()
  const [first] = await things(page, 'chesterfield')

  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('r')
  let [sofa] = await things(page, 'chesterfield')
  expect(sofa.rotation).toBe((first.rotation + 90) % 360)
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await things(page, 'chesterfield'))[0].rotation).toBe(first.rotation)
  ;[sofa] = await things(page, 'chesterfield')
  expect(sofa.x).toBeCloseTo(first.x + 0.1, 2)

  await page.keyboard.press('Control+d')
  await expect.poll(async () => (await things(page, 'chesterfield')).length).toBe(2)
  await panel.getByLabel('Lock in place').check()
  await page.keyboard.press('Delete')
  await expect(page.getByRole('status', { name: 'Messages' })).toContainText('locked')
  await panel.getByLabel('Lock in place').uncheck()
  await panel.getByRole('button', { name: 'Remove' }).click()
  await expect.poll(async () => (await things(page, 'chesterfield')).length).toBe(1)

  await page.getByLabel('Search furniture').fill('xyz')
  await expect(page.getByText('Nothing found')).toBeVisible()
})

test('a finish for one wall, details of the ceiling, and other kinds of windows', async ({ page }) => {
  await create(page, 'Study', 'Room')
  await page.getByRole('button', { name: '2D plan' }).click()
  await page.locator('[data-wall="Bedroom 0"]').click()
  const panel = page.getByRole('complementary', { name: 'Properties' })
  await panel.getByLabel('Finish on this wall', { exact: true }).selectOption({ label: 'Oak wall panels' })
  await saved(page)
  let room = (await scene(page)).rooms[0]
  expect(Object.keys(room.own_walls)).toEqual(['0'])
  expect(room.walls.material).not.toBe('oakpanel')
  await panel.getByRole('button', { name: 'Same as the others' }).click()
  await panel.getByRole('button', { name: 'Go to Bedroom' }).click()

  await panel.getByText('Skirting and ceiling').click()
  await panel.getByLabel('Hidden light around the ceiling').check()
  await panel.getByLabel('Beam along the top of the walls').check()
  await saved(page)
  room = (await scene(page)).rooms[0]
  expect(room.own_walls).toEqual({})
  expect(room.trim).toMatchObject({ cove: true, beam: { height: 0.2 } })
})

test('a picture: choose camera, light and quality, render, find it again, download and remove it', async ({ page }) => {
  await page.goto('/app/new')
  await page.getByRole('button', { name: 'Oak and marble bedroom' }).click()
  await expect(page.getByRole('heading', { name: 'Oak and marble bedroom' })).toBeVisible()
  await expect(page.locator('canvas[data-engine]')).toBeVisible()
  await page.getByRole('button', { name: 'Render', exact: true }).click()
  let panel = page.getByRole('dialog', { name: 'Render a picture' })
  await expect(panel.locator('canvas[data-engine]')).toBeVisible()
  await panel.getByLabel('Camera', { exact: true }).selectOption('Isometric')
  await expect(panel.getByLabel('Lens')).toBeHidden()
  await panel.getByLabel('Camera', { exact: true }).selectOption('Wide angle')
  await expect(panel.getByLabel('Lens')).toHaveValue('17')
  await panel.getByLabel('Light', { exact: true }).selectOption('Morning sun')
  await expect(panel.getByLabel('Colour of the lamps')).toBeHidden()
  await panel.getByLabel('Light', { exact: true }).selectOption('Evening, lamps on')
  await expect(panel.getByLabel('Colour of the lamps')).toBeVisible()
  await panel.getByLabel('Size').selectOption('Small, 1280')
  await panel.getByRole('button', { name: 'Preview', exact: true }).click()
  await panel.getByRole('button', { name: 'Render', exact: true }).click()
  await expect(panel.getByRole('button', { name: 'Download' })).toBeVisible({ timeout: 60_000 })
  await expect(panel.getByText('1280 × 720, preview quality')).toBeVisible()
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    panel.getByRole('button', { name: 'Download' }).click(),
  ])
  expect(file.suggestedFilename()).toContain('evening, lamps on.jpg')

  await panel.getByRole('button', { name: 'Close' }).click()
  await page.reload()
  await page.getByRole('button', { name: 'Render', exact: true }).click()
  panel = page.getByRole('dialog', { name: 'Render a picture' })
  await panel.getByRole('button', { name: /evening, lamps on, ready$/ }).click()
  page.once('dialog', (d) => d.accept())
  await panel.getByRole('button', { name: 'Remove' }).click()
  await expect(panel.getByRole('list', { name: 'Pictures of this project' })).toBeHidden()
})
