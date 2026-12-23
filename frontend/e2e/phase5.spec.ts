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
const say = async (page: Page, text: string) => {
  await page.getByLabel('Your request').fill(text)
  await page.getByLabel('Your request').press('Enter')
}

test('simple mode: several changes from one message, taken back one by one or together', async ({ page }) => {
  await page.route('**/api/assistant', (r) => r.fulfill({ json: { ai: false } }))
  await create(page, 'Hall', 'Room')
  await page.getByRole('button', { name: '2D plan' }).click()
  const was = await scene(page)
  await page.getByRole('button', { name: 'ask', exact: true }).click()
  await expect(page.getByText('Simple mode, without AI')).toBeVisible()
  await say(page, 'Change flooring to marble, make walls beige, add wooden furniture and warm lighting.')
  await expect(page.getByRole('checkbox', { name: 'Floor: white marble' })).toBeChecked()
  let s = await scene(page)
  expect(s.rooms[0].floor.material).toBe('marble')
  expect(s.rooms[0].walls.color).toBe('#dfcfb8')
  expect(s.objects.length).toBeGreaterThan(was.objects.length)
  expect(s.lighting.preset).toBe('golden')

  // one change off, the others stay
  await page.getByRole('checkbox', { name: 'Floor: white marble' }).uncheck()
  s = await scene(page)
  expect(s.rooms[0].floor).toEqual(was.rooms[0].floor)
  expect(s.rooms[0].walls.color).toBe('#dfcfb8')
  // all of it back, and again
  await page.getByRole('button', { name: 'Undo all of this' }).click()
  expect(await scene(page)).toEqual(was)
  await page.getByRole('button', { name: 'Do it again' }).click()
  expect((await scene(page)).rooms[0].walls.color).toBe('#dfcfb8')
  // one press of Undo takes back a whole message
  await say(page, 'make this room luxurious')
  await expect(page.getByRole('checkbox', { name: 'Walls: clay plaster' })).toBeVisible()
  expect((await scene(page)).rooms[0].floor.polish).toBe(0.8)
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  s = await scene(page)
  expect([s.rooms[0].walls.color, s.rooms[0].floor.material]).toEqual(['#dfcfb8', was.rooms[0].floor.material])

  // removing asks first
  const before = (await scene(page)).objects.length
  await say(page, 'remove the bed')
  await page.getByRole('button', { name: 'No', exact: true }).click()
  expect((await scene(page)).objects).toHaveLength(before)
  await say(page, 'remove the bed')
  await page.getByRole('button', { name: 'Yes, do it' }).click()
  expect((await scene(page)).objects).toHaveLength(before - 1)
  // an open request gets a question, the next message answers it
  await say(page, 'change the floor')
  await expect(page.getByText('What would you like on the floor?')).toBeVisible()
  await say(page, 'juggle')
  await expect(page.getByText('I did not understand that.')).toBeVisible()
})

test('with an AI: its commands are carried out, bad ones never are, and trouble is said', async ({ page }) => {
  await page.route('**/api/assistant', (r) => r.fulfill({ json: { ai: true } }))
  let body: Record<string, unknown> = {},
    status = 200,
    sent: { picked?: { type: string }; history: unknown[]; room: string } | null = null
  await page.route('**/api/projects/*/assistant', async (r) => {
    sent = r.request().postDataJSON()
    await r.fulfill({ status, json: body })
  })
  await create(page, 'Corner cafe', 'Cafe')
  await page.getByRole('button', { name: '2D plan' }).click()
  const was = await scene(page),
    room = was.rooms[0].id
  await page.getByRole('button', { name: 'ask', exact: true }).click()
  await page.locator(`[data-wall="${was.rooms[0].name} 0"]`).click()
  await expect(page.getByText(/^About one wall of/)).toBeVisible()
  body = {
    reply: 'This wall is navy now, which makes the brass stand out.',
    commands: [{ op: 'finish', rooms: [room], part: 'wall', wall: 0, sample: 'Navy' }],
    ideas: ['Add a round mirror'],
  }
  await say(page, 'make this wall dark blue')
  await expect(page.getByText('This wall is navy now')).toBeVisible()
  expect((await scene(page)).rooms[0].own_walls['0'].color).toBe('#2c3a55')
  expect(sent!.picked!.type).toBe('wall')
  await expect(page.getByText('Simple mode')).toHaveCount(0)

  // its idea is one click, and the conversation goes along
  const good = await scene(page)
  body = { reply: 'Done.', commands: [{ op: 'finish', rooms: ['nowhere'], part: 'floor', sample: 'Lava' }] }
  await page.getByRole('button', { name: 'Add a round mirror' }).click()
  await expect(page.getByRole('alert').getByText('nothing was changed')).toBeVisible()
  expect(sent!.history).toHaveLength(2)
  expect(await scene(page)).toEqual(good)
  status = 503
  body = { detail: 'The AI is busy. Try again in a minute.' }
  await say(page, 'hello')
  await expect(page.getByText('The AI is busy.')).toBeVisible()
})
