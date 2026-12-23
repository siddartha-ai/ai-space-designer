import { expect, test } from '@playwright/test'
import { create, saved, signUp } from './steps'

test.beforeEach(async ({ page }) => {
  page.on('pageerror', (e) => {
    throw e
  })
  await signUp(page)
})

test('a walk: step inside, move, look around, go to another floor, and come back to editing there', async ({
  page,
}) => {
  await create(page, 'House', 'Home', { rooms: 3, floors: 2, length: '10', width: '8' })
  await saved(page)
  const id = page.url().split('/').at(-1)
  const before = (await (await page.request.get(`/api/projects/${id}`)).json()).scene
  await page.getByRole('button', { name: 'Walk', exact: true }).click()
  const view = page.getByRole('img', { name: 'Walking through House' }),
    canvas = view.locator('canvas')
  await expect(canvas).toBeVisible()
  await expect(page.getByText('Walk with W A S D')).toBeVisible()
  await page.getByRole('button', { name: 'Hide' }).click()
  await page.waitForTimeout(1500)
  const still = await canvas.screenshot()
  await page.keyboard.down('KeyS')
  await page.keyboard.down('KeyD')
  await page.waitForTimeout(700)
  await page.keyboard.up('KeyS')
  await page.keyboard.up('KeyD')
  await page.waitForTimeout(500)
  const moved = await canvas.screenshot()
  expect(moved.equals(still)).toBe(false)
  const box = (await canvas.boundingBox())!
  await page.mouse.move(box.x + 300, box.y + 300)
  await page.mouse.down()
  await page.mouse.move(box.x + 420, box.y + 300, { steps: 4 })
  await page.mouse.up()
  await page.waitForTimeout(500)
  expect((await canvas.screenshot()).equals(moved)).toBe(false)

  const rooms = page.getByLabel('Room to walk in'),
    upstairs = before.rooms.find((r: { level: number; use: string }) => r.level === 1 && r.use !== 'hallway')
  await rooms.selectOption(upstairs.id)
  await expect(rooms).toHaveValue(upstairs.id)
  await page.getByRole('button', { name: 'Back to editing' }).click()
  await expect(page.getByRole('button', { name: 'Outside' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByLabel('Properties').getByLabel('Name')).toHaveValue(upstairs.name)
  // a walk changes nothing
  expect((await (await page.request.get(`/api/projects/${id}`)).json()).scene).toEqual(before)
})

test('ready-made settings set size and quality together', async ({ page }) => {
  await create(page, 'Bedroom', 'Room')
  await page.getByRole('button', { name: 'Render', exact: true }).click()
  const size = page.getByLabel('Size', { exact: true })
  await page.getByRole('button', { name: 'Draft' }).click()
  await expect(size).toHaveValue('1280')
  await expect(page.getByRole('button', { name: 'Preview', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'High quality' }).click()
  await expect(size).toHaveValue('2560')
  await expect(page.getByRole('button', { name: 'Ultra', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await size.selectOption('1280')
  await expect(page.getByRole('button', { name: 'High quality' })).toHaveAttribute('aria-pressed', 'false')
})
