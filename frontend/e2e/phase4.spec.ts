import { expect, test, type Page } from '@playwright/test'
import { create, saved, signUp } from './steps'

test.beforeEach(async ({ page }) => {
  page.on('pageerror', (e) => {
    throw e
  })
  await signUp(page)
})
const scene = async (page: Page) => {
  await saved(page)
  return (await (await page.request.get(`/api/projects/${page.url().split('/').at(-1)}`)).json()).scene
}
const slide = async (page: Page, name: string, to: number) => {
  const s = page.getByRole('complementary', { name: 'Properties' }).getByRole('slider', { name, exact: true })
  await s.fill(String(to))
  await s.blur()
}

test('finishes: browse, search, choose, change shine and pattern size, and find it all after a reload', async ({
  page,
}) => {
  await create(page, 'Hall', 'Room')
  await page.getByRole('button', { name: '2D plan' }).click()
  await page.locator('[data-wall="Bedroom 0"]').click()
  const panel = page.getByRole('complementary', { name: 'Properties' })
  await panel.getByRole('button', { name: 'Go to Bedroom' }).click()
  await panel.getByRole('button', { name: 'Browse finishes for floor' }).click()
  const dialog = page.getByRole('dialog', { name: 'Finishes: floor' })
  await dialog.getByLabel('Search finishes').fill('xyz')
  await expect(dialog.getByText('Nothing found')).toBeVisible()
  await dialog.getByLabel('Search finishes').fill('polished marble')
  await expect(dialog.getByRole('listitem')).toHaveCount(1)
  await dialog.getByRole('button', { name: 'Polished white marble' }).click()
  await expect(dialog).toBeHidden()
  await panel.getByText('Shine and pattern').first().click()
  await slide(page, 'Tile size', 120)
  await slide(page, 'Roughness', 0.3)
  await expect
    .poll(async () => (await scene(page)).rooms[0].floor)
    .toMatchObject({
      material: 'marble',
      tile_cm: 120,
      rough: 0.3,
      polish: 0.8,
    })
  await panel.getByLabel('Ceiling', { exact: true }).selectOption({ label: 'Wood planks' })
  await expect.poll(async () => (await scene(page)).rooms[0].ceiling.material).toBe('wood')
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Hall' })).toBeVisible()
  expect((await scene(page)).rooms[0].floor.tile_cm).toBe(120)
})

test('light: time of day, the sun, and a lamp with its own brightness and colour', async ({ page }) => {
  await create(page, 'Bar', 'Room')
  await page.getByRole('button', { name: 'Golden hour' }).click()
  await page.getByLabel('Choose where the sun stands').check()
  await slide(page, 'Sun comes from', 90)
  await expect.poll(async () => (await scene(page)).lighting).toMatchObject({ preset: 'golden', turn: 90, height: 35 })
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect.poll(async () => (await scene(page)).lighting.turn).toBe(225)

  await page.getByRole('button', { name: 'furniture', exact: true }).click()
  await page.getByLabel('Search furniture').fill('track')
  await page.getByRole('button', { name: /^Track with three spots/ }).click()
  await page.getByLabel('When the lamp is on').selectOption('Always on')
  await slide(page, 'Brightness', 2)
  await slide(page, 'Colour of the light', 4000)
  await expect
    .poll(async () => (await scene(page)).objects.find((o: { kind: string }) => o.kind === 'tracklight')?.lamp)
    .toEqual({ on: true, level: 2, kelvin: 4000 })
})
