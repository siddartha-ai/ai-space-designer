import net from 'node:net'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { create, password, saved, signUp } from './steps'

/** Another person, in a browser of their own */
async function person(browser: Browser, name: string) {
  const page = await (await browser.newContext()).newPage()
  await signUp(page)
  await page.goto('/app/account')
  await page.getByLabel('Your name').fill(name)
  await page.getByRole('button', { name: 'Save the name' }).click()
  await expect(page.getByText('Saved.')).toBeVisible()
  return page
}
async function invite(page: Page, role: 'Can edit' | 'Can look') {
  await page.getByRole('button', { name: 'Share', exact: true }).click()
  await page.getByLabel('The new person').selectOption(role)
  await page.getByRole('button', { name: 'Create an invitation' }).click()
  const url = await page.getByLabel(role === 'Can edit' ? 'Invitation to edit' : 'Invitation to look').inputValue()
  await page.getByRole('button', { name: 'Done' }).click()
  return url
}
async function rename(page: Page, from: string, to: string) {
  await page.getByRole('navigation', { name: 'Floors and rooms' }).getByRole('button', { name: from }).click()
  const name = page.getByRole('complementary', { name: 'Properties' }).getByLabel('Room name')
  await name.fill(to)
  await name.press('Enter')
}
const roomIn = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Floors and rooms' }).getByRole('button', { name })

/** Takes one email, as a mail server would. */
function mailbox() {
  let text = ''
  const server = net.createServer((s) => {
    let data = false
    s.write('220 test\r\n')
    s.on('data', (d) => {
      const t = d.toString()
      if (data) {
        text += t
        if (text.endsWith('\r\n.\r\n')) {
          data = false
          s.write('250 ok\r\n')
        }
      } else if (/^data/i.test(t)) {
        data = true
        s.write('354 go on\r\n')
      } else s.write(/^quit/i.test(t) ? '221 bye\r\n' : '250 ok\r\n')
    })
    s.on('error', () => {})
  })
  return new Promise<{ read: () => string; close: () => void }>((ok) =>
    server.listen(1025, '127.0.0.1', () => ok({ read: () => text, close: () => server.close() })),
  )
}

test('a forgotten password: the email, a new password, and the old one stops working', async ({ page, browser }) => {
  const mail = await mailbox()
  const email = await signUp(page)
  const other = await (await browser.newContext()).newPage()
  await other.goto('/login')
  await other.getByRole('link', { name: 'Forgot your password?' }).click()
  await expect(other.getByRole('heading')).toHaveText('Forgot your password?')
  await other.getByLabel('Email').fill(email)
  await other.getByRole('button', { name: 'Send the link' }).click()

  await expect(other.getByRole('heading')).toHaveText('Look in your email')
  const link = () => /https?:\/\/\S+\/reset#[\w-]+/.exec(mail.read().replace(/=\r\n/g, '').replace(/=3D/g, '='))?.[0]
  await expect.poll(link).toBeTruthy()
  mail.close()
  await other.goto(link()!)
  await other.getByLabel('New password').fill('another long one')
  await other.getByRole('button', { name: 'Save and log in' }).click()
  await expect(other.getByRole('heading', { name: 'Your work' })).toBeVisible()
  // the first browser is logged out
  await page.goto('/app')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Log in' }).click()
  await expect(page.getByRole('alert')).toContainText('password')
  await page.getByLabel('Password').fill('another long one')
  await page.getByRole('button', { name: 'Log in' }).click()
  await expect(page.getByRole('heading', { name: 'Your work' })).toBeVisible()
})

test('a client opens the link without an account, looks around, and makes a copy', async ({ page, browser }) => {
  await signUp(page)
  await create(page, 'Harbour cafe', 'Cafe')
  await page.getByRole('button', { name: 'Share', exact: true }).click()
  await page.getByRole('button', { name: 'Create a link' }).click()
  const url = await page.getByRole('textbox', { name: 'Link to look' }).inputValue()
  const client = await (await browser.newContext()).newPage()
  await client.goto(url)
  await expect(client.getByRole('heading', { name: 'Harbour cafe' })).toBeVisible()
  await expect(client.getByText('A design by Ana Costa')).toBeVisible()
  await expect(client.getByRole('button', { name: 'Budget' })).toHaveCount(0)
  await client.getByRole('button', { name: 'Walk', exact: true }).click()
  await expect(client.getByLabel('Walking through Harbour cafe')).toBeVisible()
  await client.getByRole('button', { name: 'Make my own copy' }).click()
  await signUp(client, client.url(), 'Harbour cafe')
  await client.getByRole('button', { name: 'Make my own copy' }).click()
  await expect(client.getByRole('heading', { name: 'Harbour cafe, copy' })).toBeVisible()
  await expect(client.getByRole('button', { name: 'Budget' })).toBeVisible()
  // turned off, it is finished
  await page.getByRole('button', { name: 'Turn off this link' }).click()
  await expect(page.getByRole('button', { name: 'Create a link' })).toBeVisible()
  await client.goto(url)
  await expect(client.getByRole('heading', { name: 'This link does not work any more' })).toBeVisible()
})

test('two people work on one design at the same time, and nothing is lost', async ({ page, browser }) => {
  await signUp(page)
  await create(page, 'Family home', 'Home', { rooms: 3 })
  const bo = await person(browser, 'Bo')
  await bo.goto(await invite(page, 'Can edit'))
  await expect(bo.getByRole('heading', { name: 'Ana Costa invites you to “Family home”' })).toBeVisible()
  await bo.getByRole('button', { name: 'Open the project' }).click()
  await expect(bo.getByRole('status', { name: 'Other people' })).toHaveText('Ana Costa is here too')
  await expect(page.getByRole('status', { name: 'Other people' })).toHaveText('Bo is here too')
  await expect(bo.getByRole('button', { name: 'Share', exact: true })).toHaveCount(0)
  const rooms = page.getByRole('navigation', { name: 'Floors and rooms' }).locator('ul ul button')
  const [first, second] = (await rooms.allInnerTexts()).map((t) => t.split('\n')[0])

  // Bo loses the connection and works on. Ana does something else meanwhile.
  await bo.context().setOffline(true)
  await rename(bo, first, 'Room of Bo')
  await expect(bo.getByRole('status', { name: 'Saving' })).toContainText('Not saved')
  await rename(page, second, 'Room of Ana')
  await saved(page)
  await bo.context().setOffline(false)
  await saved(bo)
  for (const p of [page, bo]) {
    await expect(roomIn(p, 'Room of Bo')).toBeVisible()
    await expect(roomIn(p, 'Room of Ana')).toBeVisible()
  }
  // undo takes back only what was done here
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(roomIn(page, 'Room of Bo')).toBeVisible()
  await expect(roomIn(page, 'Room of Ana')).toHaveCount(0)
  await saved(page)
  await expect(roomIn(bo, 'Room of Ana')).toHaveCount(0)
  await expect(roomIn(bo, 'Room of Bo')).toBeVisible()

  // from now on Bo may only look, and then not even that
  await page.getByRole('button', { name: 'Share', exact: true }).click()
  await page.getByLabel('What Bo may do').selectOption('Can look')
  await expect(bo.getByText('You can look, but not change it.')).toBeVisible()
  await page.getByRole('button', { name: 'Remove Bo' }).click()
  await expect(bo.getByRole('heading', { name: 'This project cannot be found' })).toBeVisible()
})

test('changes that could not be saved come back, and the history goes back in time', async ({ page }) => {
  await signUp(page)
  await create(page, 'Loft', 'Room')
  const room = page.getByRole('navigation', { name: 'Floors and rooms' }).locator('ul ul button').first(),
    before = (await room.innerText()).split('\n')[0]
  // the server is gone, and the page is closed
  await page.evaluate(() => {
    const real = window.fetch
    window.fetch = (to, o) => (o?.method === 'PATCH' ? Promise.reject(new TypeError('gone')) : real(to, o))
  })
  await rename(page, before, 'Atelier')
  await expect(page.getByRole('status', { name: 'Saving' })).toContainText('Not saved')
  const url = page.url()
  await page.evaluate(() => window.addEventListener('beforeunload', (e) => e.stopImmediatePropagation(), true))
  page.on('dialog', (d) => void d.accept())
  await page.goto('/credits')
  await page.goto(url)
  await expect(page.getByRole('status', { name: 'Messages' })).toContainText('are back')
  await expect(roomIn(page, 'Atelier')).toBeVisible()
  await saved(page)

  await page.getByRole('button', { name: 'History' }).click()
  await page.getByRole('dialog').getByRole('listitem').first().getByRole('button').click()
  await expect(page.getByRole('heading', { name: /^As it was at/ })).toBeVisible()
  await page.getByRole('button', { name: 'Use this version' }).click()
  await expect(roomIn(page, before)).toBeVisible()
  await saved(page)
  // and the one before going back is there as well
  await page.getByRole('button', { name: 'History' }).click()
  await expect(page.getByRole('dialog').getByRole('listitem')).toHaveCount(2)
})

test('what was asked of the assistant is still there next time', async ({ page }) => {
  await signUp(page)
  await create(page, 'Corner cafe', 'Cafe')
  await page.getByRole('button', { name: 'ask', exact: true }).click()
  await page.getByLabel('Your request').fill('dark grey walls')
  const kept = page.waitForResponse((r) => r.url().endsWith('/talks') && r.request().method() === 'POST')
  await page.getByRole('button', { name: 'Send' }).click()
  await kept
  await saved(page)
  await page.reload()
  await page.getByRole('button', { name: 'ask', exact: true }).click()
  await expect(page.getByRole('list', { name: 'Conversation' })).toContainText('dark grey walls')
  await expect(page.getByRole('list', { name: 'Earlier changes' })).toBeVisible()
})
