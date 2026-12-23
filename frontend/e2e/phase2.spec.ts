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
const list = (page: Page) => page.getByRole('navigation', { name: 'Floors and rooms' })
/** The design as the server has it. */
const scene = async (page: Page) =>
  (await (await page.request.get(`/api/projects/${page.url().split('/').at(-1)}`)).json()).scene
const drag = async (page: Page, from: [number, number], to: [number, number]) => {
  await page.mouse.move(...from)
  await page.mouse.down()
  await page.mouse.move((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, { steps: 4 })
  await page.mouse.move(...to, { steps: 4 })
  await page.mouse.up()
}
const middle = async (page: Page, css: string): Promise<[number, number]> => {
  const b = (await page.locator(css).first().boundingBox())!
  return [b.x + b.width / 2, b.y + b.height / 2]
}

test('setup: sizes in feet, a brief that does not fit, details changed later', async ({ page }) => {
  await create(page, 'Lake house', 'Home', { units: 'feet', length: `20' 6"`, width: '15' })
  const s = await scene(page)
  expect(s.units).toBe('ft')
  const xs = s.rooms[0].points.map((p: number[]) => p[0])
  expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(6.248, 2)
  await page.getByRole('button', { name: 'Details' }).click()
  await page.getByRole('dialog').getByLabel('Name').fill('Lake cabin')
  await page.getByRole('dialog').getByLabel('Measure in').selectOption('m')
  await page.getByRole('button', { name: 'Save details' }).click()
  await expect(page.getByRole('heading', { name: 'Lake cabin' })).toBeVisible()
  await saved(page)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Lake cabin' })).toBeVisible()
  expect((await scene(page)).units).toBe('m')

  await page.goto('/app/new?kind=home')
  await page.getByRole('button', { name: 'Next' }).click()
  await page.getByLabel('Rooms').selectOption('20')
  await expect(page.getByRole('alert')).toContainText('do not fit')
  await expect(page.getByRole('button', { name: 'Next' })).toBeDisabled()
})

test('the plan: draw a room, add a door and a window, move a wall, undo, and find it all after a reload', async ({
  page,
}) => {
  await create(page, 'Studio', 'Room')
  await page.getByRole('button', { name: '2D plan' }).click()
  const plan = page.getByRole('application', { name: 'Floor plan' }),
    box = (await plan.boundingBox())!
  await page.mouse.move(box.x + 300, box.y + 200)
  await page.mouse.wheel(0, 700) // zoom out to make room
  await expect.poll(async () => (await page.locator('[data-room="Bedroom"]').boundingBox())!.width).toBeLessThan(300)
  const room = (await page.locator('[data-room="Bedroom"]').boundingBox())!

  await page.getByRole('button', { name: 'Room', exact: true }).click()
  await drag(page, [room.x + room.width + 3, room.y + 2], [room.x + room.width + 110, room.y + 120])
  await expect(page.getByLabel('Room name')).toHaveValue('Room 2')
  await saved(page)
  let s = await scene(page)
  expect(s.rooms).toHaveLength(2)
  // it snapped back to back with the first room
  const left = s.rooms[1].x + Math.min(...s.rooms[1].points.map((p: number[]) => p[0])),
    right = s.rooms[0].x + Math.max(...s.rooms[0].points.map((p: number[]) => p[0]))
  expect(left - right).toBeCloseTo(0.15, 2)

  await page.getByRole('button', { name: 'Window', exact: true }).click()
  await page.mouse.click(
    ...((await middle(page, '[data-room="Room 2"]')).map((v, i) => (i === 1 ? room.y - 2 : v)) as [number, number]),
  )
  await expect(page.getByRole('heading', { name: 'Window' })).toBeVisible()
  await page.getByLabel('Width').fill('1')
  await page.getByLabel('Width').press('Enter')
  await page.getByRole('button', { name: 'Door', exact: true }).click()
  await page.mouse.click(room.x + room.width + 3, room.y + 60)
  await expect(page.getByRole('heading', { name: 'Door' })).toBeVisible()
  await saved(page)
  s = await scene(page)
  expect(s.openings.filter((o: { kind: string }) => o.kind === 'door')).toHaveLength(2)
  expect(s.openings.some((o: { kind: string; width: number }) => o.kind === 'window' && o.width === 1)).toBe(true)

  // drag the far wall of the new room
  const width = async () => (await page.locator('[data-room="Room 2"]').boundingBox())!.width,
    before = await width()
  const wall = await middle(page, '[data-wall="Room 2 1"]')
  await drag(page, wall, [wall[0] + 50, wall[1]])
  await expect.poll(width).toBeGreaterThan(before + 35)
  await page.keyboard.press('Control+z')
  await expect.poll(width).toBeCloseTo(before, 0)
  await page.getByRole('button', { name: 'Redo' }).click()
  await expect.poll(width).toBeGreaterThan(before + 35)

  // exact sizes, and both views show the same design
  await list(page)
    .getByRole('button', { name: /^Room 2/ })
    .click()
  await page.getByLabel('Length').fill('3.2')
  await page.getByLabel('Length').press('Enter')
  await page.getByLabel('Room name').fill('Dressing room')
  await page.getByLabel('Room name').press('Enter')
  await expect(page.locator('[data-room="Dressing room"]')).toBeVisible()
  await page.getByRole('button', { name: '3D', exact: true }).click()
  await expect(page.locator('canvas[data-engine]')).toBeVisible({ timeout: 20_000 })
  await expect(page.getByLabel('Length')).toHaveValue('3.2')
  await saved(page)
  await page.reload()
  await list(page)
    .getByRole('button', { name: /^Dressing room/ })
    .click()
  await expect(page.getByLabel('Length')).toHaveValue('3.2')
})

test('buildings: many rooms, stairs, floors that are copied, renamed and removed', async ({ page }) => {
  await create(page, 'Harbour hotel', 'Hotel', { rooms: 6, floors: 2 })
  let s = await scene(page)
  expect(s.levels).toHaveLength(2)
  expect(s.stairs).toHaveLength(1)
  expect(s.rooms.filter((r: { use: string }) => r.use === 'room')).toHaveLength(12)
  await expect(page.getByText('Needs a look')).toBeHidden()
  await page.getByText('All floors').click()
  await expect(page.locator('canvas[data-engine]')).toBeVisible({ timeout: 20_000 })

  await list(page)
    .getByRole('button', { name: /^First floor/ })
    .click()
  await list(page).getByRole('button', { name: 'Copy this floor on top' }).click()
  page.once('dialog', (d) => d.accept('Roof suites'))
  await list(page).getByRole('button', { name: 'Rename floor' }).click()
  await expect(list(page).getByRole('button', { name: /^Roof suites/ })).toBeVisible()
  await saved(page)
  s = await scene(page)
  expect(s.levels.map((l: { name: string }) => l.name)).toEqual(['Ground floor', 'First floor', 'Roof suites'])
  await list(page).getByRole('button', { name: 'Remove floor' }).click()
  await expect(list(page).getByRole('button', { name: /^Roof suites/ })).toBeHidden()
  await page.keyboard.press('Control+z')
  await expect(list(page).getByRole('button', { name: /^Roof suites/ })).toBeVisible()

  // rooms: duplicate and delete with the keyboard
  await list(page)
    .getByRole('button', { name: /^Ground floor/ })
    .click()
  await list(page)
    .getByRole('button', { name: /^Room 101/ })
    .click()
  await page.getByRole('button', { name: 'Duplicate' }).click()
  await expect(list(page).getByRole('button', { name: /^Room 101 copy/ })).toBeVisible()
  await page.keyboard.press('Delete')
  await expect(list(page).getByRole('button', { name: /^Room 101 copy/ })).toBeHidden()
  await saved(page)
})

test('picture quality is kept on this computer, and credits are public', async ({ page }) => {
  await create(page, 'Looks', 'Cafe')
  const quality = page.getByLabel('Picture quality')
  await quality.selectOption('Balanced')
  await expect(page.locator('canvas')).toBeVisible()
  await page.reload()
  await expect(quality).toHaveValue('balanced')
  await page.goto('/credits')
  await expect(page.getByRole('link', { name: /Amazon Berkeley Objects/ })).toBeVisible()
})
