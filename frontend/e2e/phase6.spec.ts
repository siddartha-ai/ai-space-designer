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
/** A drawn room: white ceiling, blue walls, light brown floor */
const picture = async (page: Page) =>
  Buffer.from(
    await page.evaluate(() => {
      const c = document.createElement('canvas')
      c.width = 400
      c.height = 300
      const g = c.getContext('2d')!
      for (const [color, y, h] of [
        ['#fafaf8', 0, 60],
        ['#2c3a55', 60, 140],
        ['#be9669', 200, 100],
      ] as const) {
        g.fillStyle = color
        g.fillRect(0, y, 400, h)
      }
      return c.toDataURL('image/png').split(',')[1]
    }),
    'base64',
  )
const reading = {
  space: 'Bedroom',
  style: 'Oak and marble',
  style_sure: 'sure',
  palette: ['#b99772', '#e6ddd2'],
  floor: { text: 'White stone', sample: 'White marble', color: null, sure: 'likely' },
  walls: { text: 'Dark blue paint', sample: 'Navy', color: null, sure: 'sure' },
  light: { text: 'Low sun', preset: 'golden', sure: 'sure' },
  furniture: [
    { text: 'Wide bed', kind: 'channelbed', count: 1, spot: 'back', sure: 'sure' },
    { text: 'Somebody may sit here', kind: 'armchair', count: 1, sure: 'guess' },
  ],
  unclear: ['The side behind the camera'],
}

test('a picture: sent, read, tried in the room, put back, kept, undone, removed', async ({ page }) => {
  await page.route('**/api/assistant', (r) => r.fulfill({ json: { ai: true } }))
  let fail = true
  await page.route('**/api/references/*/reading', (r) =>
    fail
      ? r.fulfill({ status: 503, json: { detail: 'The AI is busy. Try again in a minute.' } })
      : r.fulfill({ json: { reading } }),
  )
  await create(page, 'Bedroom', 'Room')
  await page.getByRole('button', { name: '2D plan' }).click()
  const was = await scene(page)
  await page.getByRole('button', { name: 'photos', exact: true }).click()
  const input = page.locator('input[type=file]')

  // not a picture, by its name and by what is in it
  await input.setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') })
  await expect(page.getByRole('alert')).toContainText('notes.txt is not a JPEG, PNG or WebP picture.')
  await input.setInputFiles({ name: 'fake.png', mimeType: 'image/png', buffer: Buffer.from('hello') })
  await expect(page.getByRole('alert')).toContainText(/picture/)
  await expect(page.getByRole('list', { name: 'Your pictures' })).toHaveCount(0)

  await input.setInputFiles({ name: 'Hotel in Lisbon.png', mimeType: 'image/png', buffer: await picture(page) })
  await page.getByRole('button', { name: 'Hotel in Lisbon' }).click()
  await page.getByRole('button', { name: 'See what it shows' }).click()
  await expect(page.getByRole('alert')).toContainText('The AI is busy.')
  fail = false
  await page.getByRole('button', { name: 'See what it shows' }).click()
  await expect(page.getByText('The side behind the camera')).toBeVisible()
  await expect(page.getByRole('checkbox', { name: /Channel|bed/i }).first()).toBeChecked()
  // a guess is offered, not taken
  await expect(page.getByRole('checkbox', { name: /Somebody may sit here/ })).not.toBeChecked()

  // a try-out is not saved
  await page.getByRole('button', { name: 'Try it in the room' }).click()
  await expect(page.getByText('This is a try-out.')).toBeVisible()
  await page.waitForTimeout(1500)
  expect(await scene(page)).toEqual(was)
  await page.getByRole('button', { name: 'Put it back' }).click()
  expect(await scene(page)).toEqual(was)

  // without the walls, and compared with how it was
  await page.getByRole('checkbox', { name: 'Walls' }).uncheck()
  await page.getByRole('button', { name: 'Try it in the room' }).click()
  await page.getByRole('button', { name: 'See how it was' }).click()
  await page.getByRole('button', { name: 'See the new one' }).click()
  await page.getByRole('button', { name: 'Keep it' }).click()
  await expect(page.getByText('You can still undo it.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeEnabled()
  await expect.poll(async () => (await scene(page)).rooms[0].floor.material).toBe('marble')
  const now = await scene(page)
  expect(now.rooms[0].walls).toEqual(was.rooms[0].walls)
  expect(now.objects.map((o: { kind: string }) => o.kind)).toEqual(['channelbed'])
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect.poll(async () => await scene(page)).toEqual(was)

  // it is still there after coming back, until it is removed
  await page.reload()
  await page.getByRole('button', { name: 'photos', exact: true }).click()
  await page.getByRole('button', { name: 'Hotel in Lisbon' }).click()
  await page.getByRole('button', { name: 'Remove', exact: true }).click()
  await page.getByRole('button', { name: 'Yes, remove' }).click()
  await expect(page.getByText('You can also drop pictures here.')).toBeVisible()
})

test('without AI a picture gives its colours', async ({ page }) => {
  await page.route('**/api/assistant', (r) => r.fulfill({ json: { ai: false } }))
  await create(page, 'Bedroom', 'Room')
  await page.getByRole('button', { name: 'photos', exact: true }).click()
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'blue.png', mimeType: 'image/png', buffer: await picture(page) })
  await page.getByRole('button', { name: 'blue' }).click()
  await page.getByRole('button', { name: 'See what it shows' }).click()
  await expect(page.getByText('Without AI only the colours can be read.')).toBeVisible()
  await expect(page.getByText('Guess', { exact: true }).first()).toBeVisible()
  await expect(page.getByRole('checkbox', { name: 'Furniture' })).toHaveCount(0)
})

test('a furnished cafe from one sentence', async ({ page }) => {
  await page.route('**/api/assistant', (r) => r.fulfill({ json: { ai: false } }))
  await page.goto('/app/new')
  await page
    .getByLabel('Describe your space')
    .fill('A modern 40 x 30 ft cafe with white marble flooring, wooden tables, a counter and large glass windows')
  await page.getByRole('button', { name: 'Design it' }).click()
  const proposal = page.getByRole('region', { name: 'Proposal' })
  await expect(proposal.getByText('40 ft × 30 ft')).toBeVisible()
  await expect(proposal.getByText('Made without AI')).toBeVisible()
  await proposal.getByRole('button', { name: 'Other layout' }).click()
  await proposal.getByRole('button', { name: 'Create this project' }).click()
  await page.waitForURL('**/projects/**')
  await page.getByRole('button', { name: '2D plan' }).click()
  const s = await scene(page)
  expect(s.rooms[0].floor.material).toBe('marble')
  expect(s.objects.length).toBeGreaterThan(15)
})
