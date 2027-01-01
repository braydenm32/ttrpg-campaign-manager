import type { BrowserContext, Page, Route } from '@playwright/test'
import { PORT } from './lib/server'
import { expect, open, test } from './fixtures'

/**
 * The check against robots at sign-in (src/cloud/robotCheck.tsx, LAUNCH-12), with a pretend Turnstile
 * and a pretend cloud: off without a key, one fresh answer for each try, and never in the way when it
 * can't load.
 */

/** A pretend Turnstile that answers at once, "answer-1" then "answer-2"…, and says what it was asked. */
const PRETEND = `
  let n = 0
  const asked = (window.__asked = [])
  let options
  const soon = () => setTimeout(() => options.callback('answer-' + ++n), 50)
  window.turnstile = {
    render(el, o) { options = o; asked.push(o.sitekey); el.textContent = 'Pretend check'; soon(); return 'w1' },
    reset() { soon() },
    remove() {},
  }`

async function signInBox(context: BrowserContext, { key = '', check = 'works' }: { key?: string; check?: 'works' | 'blocked' }) {
  await context.route((url) => url.host !== `localhost:${PORT}`, (route) => route.abort())
  // The page as it is built, with the key the owner would write in it.
  await context.route(`http://localhost:${PORT}/`, async (route) => {
    const res = await route.fetch()
    const html = await res.text()
    expect(html).toContain('<meta name="turnstile-site-key" content="" />')
    await route.fulfill({ response: res, body: html.replace('name="turnstile-site-key" content=""', `name="turnstile-site-key" content="${key}"`) })
  })
  const fetched: string[] = []
  await context.route('https://challenges.cloudflare.com/**', (route) => {
    fetched.push(route.request().url())
    return check === 'works' ? route.fulfill({ contentType: 'text/javascript', body: PRETEND }) : route.abort()
  })
  const sent: [string, string | undefined][] = []
  const say = (what: string, body: unknown) => (route: Route) => {
    sent.push([what, (route.request().postDataJSON() as { gotrue_meta_security?: { captcha_token?: string } }).gotrue_meta_security?.captcha_token])
    return route.fulfill({ status: 400, json: body })
  }
  const no = { code: 'captcha_failed', message: 'captcha protection: request disallowed (no captcha_token found)' }
  await context.route('**/auth/v1/token**', say('sign in', check === 'works' ? { code: 'invalid_credentials', message: 'Invalid login credentials' } : no))
  await context.route('**/auth/v1/signup**', say('sign up', { code: 'x', message: 'Signups not allowed for this instance' }))
  await context.route('**/auth/v1/recover**', (route) => {
    void say('reset', {})(route)
  })
  const page: Page = await context.newPage()
  await open(page, '/')
  await page.getByRole('button', { name: 'Sign in to sync' }).click()
  const box = page.getByRole('dialog')
  await box.getByLabel('Email').fill('new@example.com')
  await box.getByLabel('Password', { exact: true }).fill('dragon12345')
  return { page, box, sent, fetched, press: () => box.locator('button.primary').click() }
}

test('without a key there is no check: nothing is fetched, nothing shows, nothing extra is sent', async ({ browser }) => {
  const context = await browser.newContext({ baseURL: `http://localhost:${PORT}`, serviceWorkers: 'block' })
  const { box, sent, fetched, press } = await signInBox(context, {})
  await press()
  await expect(box.locator('.error')).toContainText('don’t match an account')
  expect(sent).toEqual([['sign in', undefined]])
  expect(fetched).toEqual([])
  await expect(box.locator('.robot-check')).toHaveCount(0)
  await context.close()
})

test('with a key, each try goes with a fresh answer: signing in, signing up and a new password', async ({ browser }) => {
  const context = await browser.newContext({ baseURL: `http://localhost:${PORT}`, serviceWorkers: 'block' })
  const { page, box, sent, press } = await signInBox(context, { key: 'site-key-1' })
  await expect(box.locator('.robot-check')).toHaveText('Pretend check')
  await press()
  await expect(box.locator('.error')).toContainText('don’t match an account')
  await box.getByRole('button', { name: 'Create account' }).click()
  // Turned down here (no numbers): nothing is sent, and the answer isn't used up.
  await box.getByLabel('Password', { exact: true }).fill('onlyletterslong')
  await press()
  await expect(box.locator('.error')).toContainText('At least 10 characters')
  await box.getByLabel('Password', { exact: true }).fill('dragon12345')
  await press()
  await expect(box.locator('.error')).toContainText('New accounts are closed for the moment')
  await box.getByRole('button', { name: 'Sign in instead' }).click()
  await box.getByRole('button', { name: 'Forgot password' }).click()
  await press()
  await expect.poll(() => sent).toEqual([
    ['sign in', 'answer-1'],
    ['sign up', 'answer-2'],
    ['reset', 'answer-3'],
  ])
  expect(await page.evaluate(() => (window as unknown as { __asked: string[] }).__asked)).toEqual(['site-key-1'])
  await context.close()
})

test('if the check can’t load, the box still works, and the server’s no is said in plain words', async ({ browser }) => {
  const context = await browser.newContext({ baseURL: `http://localhost:${PORT}`, serviceWorkers: 'block' })
  const { box, sent, press } = await signInBox(context, { key: 'site-key-1', check: 'blocked' })
  await expect(box.locator('.robot-check')).toBeHidden()
  await press()
  await expect(box.locator('.error')).toContainText('The check that you’re not a robot didn’t go through')
  expect(sent).toEqual([['sign in', undefined]])
  await context.close()
})
