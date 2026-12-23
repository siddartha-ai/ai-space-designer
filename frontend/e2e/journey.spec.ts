// One person's whole way through the app. It also runs against the containers (scripts/check-deploy.mjs),
// so nothing in it is a stand-in, and anything the browser refuses for safety is a failure.
import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { PDFDocument } from 'pdf-lib'
import { create, password, saved, signUp } from './steps'

const scene = async (page: Page) => {
  await saved(page)
  return (await (await page.request.get(`/api/projects/${page.url().split('/').at(-1)}`)).json()).scene
}
/** A name that would run as code if any page treated it as HTML */
const NAME = '<img src=x onerror=alert(1)> & "Sea"'

test('from signing up to the download: room, furniture, floor, picture, words, coming back', async ({ page }) => {
  const wrong: string[] = []
  page.on('pageerror', (e) => wrong.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().includes('401')) wrong.push(m.text())
  })
  page.on('dialog', (d) => {
    wrong.push(`dialog: ${d.message()}`)
    void d.dismiss()
  })
  const email = await signUp(page)

  // a room of the entered size, in 3D
  await create(page, NAME, 'Room', { length: '6', width: '4.5' })
  await expect(page.locator('canvas[data-engine]')).toBeVisible()
  let s = await scene(page)
  const xs = s.rooms[0].points.map((p: number[]) => p[0])
  expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(6)

  // furniture
  await page.getByRole('button', { name: '2D plan' }).click()
  await page.getByRole('button', { name: 'furniture', exact: true }).click()
  await page.getByLabel('Search furniture').fill('chesterfield')
  await page.getByRole('button', { name: /^Chesterfield/ }).click()
  await expect
    .poll(async () => (await scene(page)).objects.map((o: { kind: string }) => o.kind))
    .toContain('chesterfield')

  // the floor, by hand
  await page.keyboard.press('Escape')
  await page.locator('[data-wall="Bedroom 0"]').click()
  const panel = page.getByRole('complementary', { name: 'Properties' })
  await panel.getByRole('button', { name: 'Go to Bedroom' }).click()
  await panel.getByRole('button', { name: 'Browse finishes for floor' }).click()
  await page.getByLabel('Search finishes').fill('polished marble')
  await page.getByRole('button', { name: 'Polished white marble' }).click()
  await expect.poll(async () => (await scene(page)).rooms[0].floor.material).toBe('marble')

  // a picture of one's own
  await page.getByRole('button', { name: 'photos', exact: true }).click()
  const picture = await page.screenshot({ type: 'jpeg' })
  await page.locator('input[type=file]').setInputFiles({ name: 'Mine.jpg', mimeType: 'image/jpeg', buffer: picture })
  await expect(page.getByRole('button', { name: 'Mine', exact: true })).toBeVisible()

  // the walls, in words
  await page.getByRole('button', { name: 'ask', exact: true }).click()
  await page.getByLabel('Your request').fill('make walls beige')
  await page.getByLabel('Your request').press('Enter')
  await expect.poll(async () => (await scene(page)).rooms[0].walls.color).toBe('#dfcfb8')
  s = await scene(page)

  // away and back again, as on another computer
  const address = page.url()
  await page.context().clearCookies()
  await page.goto('/login')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Log in' }).click()
  await expect(page.getByRole('heading', { name: 'Your work' })).toBeVisible()
  await page.goto(address)
  await expect(page.getByRole('heading', { name: NAME })).toBeVisible()
  expect(await scene(page)).toEqual(s)

  // the plan and the 3D model to take away
  await page.getByRole('button', { name: 'Download', exact: true }).click()
  const take = async (name: string) => {
    const [file] = await Promise.all([
      page.waitForEvent('download'),
      page
        .getByRole('dialog')
        .getByRole('button', { name: `Download ${name}`, exact: true })
        .click(),
    ])
    return readFile(await file.path())
  }
  await expect(page.getByRole('dialog').locator('canvas')).toBeVisible()
  expect((await PDFDocument.load(await take('Floor plan'))).getPageCount()).toBe(1)
  expect((await take('3D model')).toString('latin1', 0, 4)).toBe('glTF')
  expect(wrong).toEqual([])
})

test('pages without a 3D view do not load the 3D program', async ({ page }) => {
  let size = 0
  page.on('response', async (r) => {
    if (r.url().endsWith('.js')) size += (await r.body()).length
  })
  await page.goto('/login', { waitUntil: 'networkidle' })
  await expect(page.getByLabel('Email')).toBeVisible()
  expect(size).toBeGreaterThan(100_000)
  expect(size).toBeLessThan(500_000)
})

test('a photo-real picture made by Blender on the server', async ({ page }) => {
  test.skip(process.env.API_KIND !== 'api-with-renderer', 'only for a server that has Blender')
  test.setTimeout(900_000)
  await signUp(page)
  await create(page, 'Studio', 'Room')
  await saved(page)
  await page.getByRole('button', { name: 'Render', exact: true }).click()
  const panel = page.getByRole('dialog', { name: 'Render a picture' })
  await panel.getByLabel('Size').selectOption('Small, 1280')
  await panel.getByRole('button', { name: 'Preview', exact: true }).click()
  await panel.getByRole('button', { name: 'Render', exact: true }).click()
  await expect(panel.getByRole('button', { name: 'Download' })).toBeVisible({ timeout: 800_000 })
  const id = page.url().split('/').at(-1)
  const [made] = await (await page.request.get(`/api/projects/${id}/renders`)).json()
  expect(made).toMatchObject({ engine: 'cycles', status: 'done', width: 1280 })
  const picture = await (await page.request.get(`/api/renders/${made.id}/picture`)).body()
  expect(picture.length).toBeGreaterThan(30_000) // an empty picture would be far smaller
})
