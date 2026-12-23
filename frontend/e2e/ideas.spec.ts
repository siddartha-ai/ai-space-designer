import { expect, test, type Page } from '@playwright/test'
import { create, saved, signUp } from './steps'

test.beforeEach(async ({ page }) => {
  page.on('pageerror', (e) => {
    throw e
  })
  await signUp(page)
})
const id = (page: Page) => page.url().split('/').at(-1)
const scene = async (page: Page) => {
  await saved(page)
  return (await (await page.request.get(`/api/projects/${id(page)}`)).json()).scene
}
const open = async (page: Page, part: 'Tips' | 'Styles' | 'Designs' | 'Check') => {
  await page.getByRole('button', { name: '2D plan' }).click()
  await page.getByRole('button', { name: 'ideas', exact: true }).click()
  await page.getByRole('button', { name: part, exact: true }).click()
}

test('tips: accepted, tried first, turned down and brought back', async ({ page }) => {
  await create(page, 'Corner cafe', 'Cafe')
  await open(page, 'Tips')
  const was = await scene(page),
    tips = page.getByRole('list', { name: 'Tips' }),
    tip = (t: string) => tips.locator('> li').filter({ hasText: t })
  await tip('Fit in one more table').getByRole('button', { name: 'Accept' }).click()
  await expect(page.getByText('Done: Fit in one more table')).toBeVisible()
  await expect(tip('Fit in one more table')).toHaveCount(0)
  const more = await scene(page)
  expect(more.objects).toHaveLength(was.objects.length + 1)

  // a preview is not saved, and stops again
  const walls = tip('Set the walls apart')
  await walls.getByRole('button', { name: 'See it in the room first' }).click()
  await expect(walls.getByRole('button', { name: 'Stop the preview' })).toBeVisible()
  await page.waitForTimeout(900)
  expect(await scene(page)).toEqual(more)
  await walls.getByRole('button', { name: 'Stop the preview' }).click()

  await walls.getByRole('button', { name: 'No, thanks' }).click()
  await expect(walls).toHaveCount(0)
  await page.reload()
  await open(page, 'Tips')
  await expect(page.getByRole('button', { name: /^Bring back 1 tip/ })).toBeVisible()
  await expect(walls).toHaveCount(0)
  await page.getByRole('button', { name: /^Bring back/ }).click()
  await expect(walls).toHaveCount(1)
  expect(await scene(page)).toEqual(more)
})

test('tips from the AI come first, and trouble is said', async ({ page }) => {
  await page.route('**/api/assistant', (r) => r.fulfill({ json: { ai: true } }))
  let works = false,
    asked: { room: string; known: string[] } | null = null
  await page.route('**/assistant/tips', (r) => {
    if (!works) return r.fulfill({ status: 503, json: { detail: 'The AI is busy. Try again in a minute.' } })
    asked = r.request().postDataJSON()
    const tip = {
      subject: 'material',
      title: 'Warm the floor up',
      why: 'The floor is cold.',
      commands: [{ op: 'finish', rooms: [asked!.room], part: 'floor', sample: 'Oak herringbone' }],
    }
    return r.fulfill({
      json: { tips: [tip, { ...tip, title: 'Lost', commands: [{ op: 'remove', objects: ['no'] }] }] },
    })
  })
  await create(page, 'Corner cafe', 'Cafe')
  await open(page, 'Tips')
  await page.getByRole('button', { name: 'Ask the AI for more' }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'The AI is busy' })).toBeVisible()
  works = true
  await page.getByRole('button', { name: 'Ask the AI for more' }).click()
  const first = page.getByRole('list', { name: 'Tips' }).locator('> li').first()
  await expect(first).toContainText('Warm the floor up')
  await expect(page.getByText('Lost')).toHaveCount(0)
  expect(asked!.known.length).toBeGreaterThan(0)
  await first.getByRole('button', { name: 'Accept' }).click()
  await expect(first).not.toContainText('Warm the floor up')
  expect((await scene(page)).rooms[0].floor.material).toBe('herringbone')
})

test('a style: tried on, changed, compared, put back, kept, and the old design in the history', async ({ page }) => {
  await create(page, 'Bedroom', 'Room')
  await open(page, 'Styles')
  const was = await scene(page)
  await page.getByRole('button', { name: /^Japandi/ }).click()
  await expect(page.getByText('This is a try-out')).toBeVisible()
  await page.getByRole('button', { name: /^Industrial/ }).click()
  await expect(page.getByRole('button', { name: /^Industrial/ })).toHaveAttribute('aria-pressed', 'true')
  await page.getByLabel('Swap furniture for pieces in this style').uncheck()
  await page.getByRole('button', { name: 'See how it was' }).click()
  await page.getByRole('button', { name: 'See the new one' }).click()
  await page.waitForTimeout(900)
  expect(await scene(page)).toEqual(was)
  await page.getByRole('button', { name: 'Put it back' }).click()
  await expect(page.getByText('This is a try-out')).toHaveCount(0)

  await page.getByRole('button', { name: /^Industrial/ }).click()
  await page.getByRole('button', { name: 'Keep it' }).click()
  await expect(page.getByText('Your room is Industrial now')).toBeVisible()
  const now = await scene(page)
  expect(now.rooms[0].floor.material).toBe('concrete')
  expect(now.rooms[0].points).toEqual(was.rooms[0].points)
  expect(now.openings).toEqual(was.openings)
  expect(now.objects.map((o: { kind: string }) => o.kind)).toEqual(was.objects.map((o: { kind: string }) => o.kind))
  const { versions } = await (await page.request.get(`/api/projects/${id(page)}/versions`)).json().then((v) => ({ versions: v.versions ?? v })) // prettier-ignore
  expect(versions.length).toBeGreaterThan(0)
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  expect(await scene(page)).toEqual(was)
})

test('three designs: compared, priced, tried, and today stays until one is kept', async ({ page }) => {
  await create(page, 'Bedroom', 'Room')
  await open(page, 'Designs')
  const was = await scene(page)
  await page.getByRole('button', { name: 'Make three designs' }).click()
  const dialog = page.getByRole('dialog', { name: /^Three designs/ })
  await expect(dialog.getByRole('region')).toHaveCount(4)
  const names = () => dialog.getByRole('heading', { level: 3 }).allInnerTexts()
  const one = await names()
  await dialog.getByRole('button', { name: 'Three others' }).click()
  expect((await names()).slice(1)).not.toEqual(one.slice(1))

  const card = dialog.getByRole('region').nth(2)
  await expect(card).toContainText('No prices yet')
  await card.getByText('Fill in prices').click()
  const price = card.getByRole('textbox').first()
  await price.fill('100')
  await price.press('Enter')
  await expect(card).toContainText(/About [\d,.]+ so far/)
  const name = (await names())[2]
  await card.getByRole('button', { name: 'See it in the room' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('heading', { name })).toBeVisible()
  await page.waitForTimeout(900)
  expect(await scene(page)).toEqual(was)
  await page.getByRole('button', { name: 'Keep it' }).click()
  await expect(page.getByText(`${name} is your design now`)).toBeVisible()
  const now = await scene(page)
  expect(now.openings).toEqual(was.openings)
  expect(now.rooms[0].floor).not.toEqual(was.rooms[0].floor)
})

test('the check finds a missing door, adds one, and never claims to be an approval', async ({ page }) => {
  await create(page, 'House', 'Home', { rooms: 3, length: '12', width: '9' })
  const s = await scene(page)
  await page.evaluate(
    async ([id, scene]) => {
      const p = await (await fetch(`/api/projects/${id}`)).json()
      await fetch(`/api/projects/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scene, revision: p.revision }),
      })
    },
    [id(page), { ...s, openings: s.openings.filter((o: { kind: string }) => o.kind === 'window') }] as const,
  )
  await page.reload()
  await open(page, 'Check')
  await expect(page.getByText('They are not an approval')).toBeVisible()
  const list = page.getByRole('region', { name: 'How rooms connect' })
  await expect(list).toContainText('has no door')
  const before = (await scene(page)).openings.length
  await list.getByRole('button', { name: 'Add a door' }).first().click()
  await expect(page.getByText('Drag it on the plan')).toBeVisible()
  expect((await scene(page)).openings).toHaveLength(before + 1)
})
