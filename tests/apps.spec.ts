import { test as base, expect, type Page } from '@playwright/test'
import { fakeCloud, putRows, type CloudState } from './lib/cloud'
import { PORT } from './lib/server'

/**
 * The desktop and phone apps (src-tauri, docs/APPS.md): the same pages inside the computer's or
 * phone's own web view, which ignores downloads and links to other sites. Here a browser pretends
 * to be the app (a stand-in for the bridge the app gives its page) and the test checks the page
 * asks the app instead: saving a backup asks where to save it and writes the file there, closing
 * that box saves nothing and says nothing, and a link to another site (or window.open) goes to the
 * computer's browser. So do the app's own legal pages, at wardedatlas.com, while the table screen opens
 * in the app's window with a way back (LAUNCH-3); and links made to be sent to people are never at the
 * app's own address (`http://tauri.localhost` on Windows and Android: LAUNCH-2). The real apps are built by the "Desktop and phone apps" workflow.
 */

const test = base

type Call = { cmd: string; args: unknown; headers?: Record<string, string> }

/** Opens the app as the desktop app would, with a pretend bridge that writes down every call. */
async function asTheApp(page: Page, { cancel = false, host = `localhost:${PORT}`, world = true, cloud }: { cancel?: boolean; host?: string; world?: boolean; cloud?: CloudState } = {}) {
  await page.context().route((url) => url.host !== host, (route) => route.abort())
  if (cloud) await fakeCloud(page.context(), cloud)
  await page.addInitScript((cancelSave) => {
    const calls: Call[] = []
    ;(window as unknown as { __calls: Call[] }).__calls = calls
    let next = 1
    ;(window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main', windowLabel: 'main' } },
      transformCallback: () => next++,
      unregisterCallback: () => {},
      convertFileSrc: (p: string) => p,
      invoke: async (cmd: string, args: unknown, options?: { headers?: Record<string, string> }) => {
        // The bytes of a file being written come as the call's whole body: noted by size.
        const body = args instanceof Uint8Array ? { bytes: args.byteLength } : args
        calls.push({ cmd, args: body, headers: options?.headers })
        if (cmd === 'plugin:dialog|save') return cancelSave ? null : '/home/gm/Backups/world.warded-atlas.zip'
        if (cmd === 'plugin:app|version') return '1.0.1'
        if (cmd === 'plugin:updater|check') return null
        return null
      },
    }
  }, cancel)
  // The app opens its own pages by "#/" addresses.
  await page.goto(`http://${host}/`)
  if (!world) return
  await page.getByRole('button', { name: /New world/ }).click()
  await page.getByLabel('Name').fill('The Lantern Road')
  await page.getByLabel(/Just building it for now/).check()
  await page.getByRole('button', { name: 'Create world' }).click()
  await page.waitForURL(/#\/w\//, { timeout: 60_000 })
}

/** Where the Windows and Android apps keep their pages (this port only because the test server is on one). */
const WINDOWS = `tauri.localhost:${PORT}`
const opened = async (page: Page) => (await calls(page)).filter((c) => c.cmd === 'plugin:opener|open_url').map((c) => (c.args as { url: string }).url)

const calls = (page: Page) => page.evaluate(() => (window as unknown as { __calls: Call[] }).__calls)

/**
 * World settings › Data and backups. The world first opens by its id and then swaps that for its
 * name in the address, which can land after a jump straight to settings and take the page back to
 * the Desk: so jump again until the settings stay.
 */
async function openBackups(page: Page, hash = true) {
  await expect(async () => {
    const at = new URL(page.url())
    const world = (hash ? /#\/w\/([^/?]+)/.exec(at.hash) : /^\/w\/([^/?#]+)/.exec(at.pathname))?.[1]
    expect(world).toBeTruthy()
    await page.goto(hash ? `/#/w/${world}/settings?tab=data` : `/w/${world}/settings?tab=data`)
    await expect(page.getByRole('heading', { name: 'Data and backups' })).toBeVisible({ timeout: 5_000 })
    await page.waitForTimeout(300)
    await expect(page.getByRole('heading', { name: 'Data and backups' })).toBeVisible({ timeout: 1_000 })
  }).toPass({ timeout: 45_000 })
}

test('in the app, a backup asks where to save it and the app writes it there', async ({ page }) => {
  await asTheApp(page)
  await openBackups(page)
  const downloads: string[] = []
  page.on('download', (d) => downloads.push(d.suggestedFilename()))
  await page.getByRole('button', { name: /Download backup/ }).click()
  await expect(page.getByText('Backup saved.')).toBeVisible()
  const seen = await calls(page)
  const save = seen.find((c) => c.cmd === 'plugin:dialog|save')
  expect(save, 'the save box').toBeTruthy()
  expect(JSON.stringify(save!.args)).toContain('.warded-atlas.zip')
  const write = seen.find((c) => c.cmd === 'plugin:fs|write_file')
  expect(write, 'the file written').toBeTruthy()
  expect(decodeURIComponent(write!.headers?.path ?? '')).toBe('/home/gm/Backups/world.warded-atlas.zip')
  // A real file, not an empty one (a new world's backup is a few hundred bytes).
  expect((write!.args as { bytes: number }).bytes).toBeGreaterThan(200)
  // Not a download as well.
  expect(downloads).toEqual([])
  await expect(page.getByText(/Last backup from this device: today/)).toBeVisible()
})

test('in the app, closing the save box saves nothing and says nothing', async ({ page }) => {
  await asTheApp(page, { cancel: true })
  await openBackups(page)
  await page.getByRole('button', { name: /Download backup/ }).click()
  await expect.poll(async () => (await calls(page)).some((c) => c.cmd === 'plugin:dialog|save')).toBe(true)
  await page.waitForTimeout(500)
  expect((await calls(page)).some((c) => c.cmd === 'plugin:fs|write_file')).toBe(false)
  await expect(page.getByText('Backup saved.')).toHaveCount(0)
  await expect(page.getByText(/No backup downloaded from this device yet/)).toBeVisible()
  await expect(page.locator('.error')).toHaveCount(0)
})

test('in the app, links to other sites open in the browser, and links inside the app stay', async ({ page }) => {
  await asTheApp(page)
  await page.evaluate(() => {
    const a = document.createElement('a')
    a.href = 'https://example.com/rules'
    a.target = '_blank'
    a.textContent = 'Outside link'
    document.body.prepend(a)
    window.open('https://example.org/elsewhere', '_blank', 'noopener')
  })
  await page.getByText('Outside link').click()
  await expect
    .poll(async () => (await calls(page)).filter((c) => c.cmd === 'plugin:opener|open_url').map((c) => (c.args as { url: string }).url))
    .toEqual(['https://example.org/elsewhere', 'https://example.com/rules'])
  // The app's own window stayed in the app.
  expect(new URL(page.url()).host).toBe(`localhost:${PORT}`)
})

test('in the Windows and Android apps, an invite, a wiki link and a sign-up email lead to wardedatlas.com, never to the app’s own address', async ({ page }) => {
  test.setTimeout(120_000)
  const state: CloudState = { worldId: '', world_members: [], player_questions: [], downtime_actions: [], character_claims: [], character_requests: [], writes: [], links: { share_token: 'wiki-token', invite_token: 'invite-token' }, gm_invites: [] }
  await asTheApp(page, { host: WINDOWS, cloud: state })
  const row = await page.evaluate(
    () =>
      new Promise<Record<string, unknown>>((resolve) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onsuccess = () => {
          const get = req.result.transaction('worlds').objectStore('worlds').getAll()
          get.onsuccess = () => resolve(get.result[0])
        }
      }),
  )
  state.worldId = row.id as string
  state.gm_invites!.push({ world_id: state.worldId, token: 'co-gm-token' })
  await putRows(page, 'worlds', [{ ...row, cloud: { enabled: true } }])
  await page.goto(`http://${WINDOWS}/#/w/${state.worldId}/settings?tab=players`)
  await page.reload()
  await expect(page.getByText('Sync is on.')).toBeVisible()
  const links = () => page.locator('input[readonly]').evaluateAll((all) => all.map((i) => (i as HTMLInputElement).value).filter((v) => v.includes('://')).sort())
  await expect.poll(async () => (await links()).length).toBeGreaterThanOrEqual(3)
  const made = await links()
  expect(made).toContain('https://wardedatlas.com/join/invite-token')
  for (const l of made) expect(l).toMatch(/^https:\/\/wardedatlas\.com\//)
})

test('in the Windows and Android apps, signing up asks for the email to lead to wardedatlas.com, and the box says how to get in after Google', async ({ page }) => {
  await asTheApp(page, { host: WINDOWS, world: false })
  let back: string | null = null
  await page.route('**/auth/v1/signup**', (route) => {
    back = new URL(route.request().url()).searchParams.get('redirect_to')
    return route.fulfill({ status: 429, contentType: 'application/json', body: JSON.stringify({ code: 'over_email_send_rate_limit', message: 'email rate limit exceeded' }) })
  })
  // The front page talks about this app, not a browser, and offers no Google (it only works in a browser).
  await expect(page.getByText('Saved in this app on this device only')).toBeVisible()
  await expect(page.locator('body')).not.toContainText('Google account')
  await page.getByRole('button', { name: 'Sign in to sync' }).click()
  await expect(page.getByText('Signed up with Google? Press “Forgot password”')).toBeVisible()
  await page.getByRole('button', { name: 'Create account' }).click()
  await page.getByLabel('Email').fill('someone@example.com')
  await page.locator('input[type=password]').fill('abcdefgh12345')
  await page.locator('form button.primary').last().click()
  // (and the server's own words, "email rate limit exceeded", are put plainly: LAUNCH-12)
  await expect(page.locator('p.error')).toHaveText(/A lot of people are asking for an email right now/)
  expect(back).toBe('https://wardedatlas.com/')
})

test('in the app, the legal pages open in the browser at wardedatlas.com, and the table screen opens in the app with a way back', async ({ page }) => {
  await asTheApp(page, { host: WINDOWS, world: false })
  for (const name of ['Privacy', 'Terms', 'Delete your data']) await page.locator('.legal-links').getByRole('link', { name }).click()
  await expect.poll(() => opened(page)).toEqual(['https://wardedatlas.com/privacy.html', 'https://wardedatlas.com/terms.html', 'https://wardedatlas.com/data-deletion.html'])

  await page.getByRole('button', { name: /New world/ }).click()
  await page.getByLabel('Name').fill('The Lantern Road')
  await page.getByLabel(/Running a game in it/).check()
  await page.getByRole('button', { name: 'Create world' }).click()
  await page.waitForURL(/#\/w\//, { timeout: 60_000 })
  // Any link of the app's that asks for a new tab goes the same way: here the Toolbox's.
  await page.waitForTimeout(800)
  const w = /#(\/w\/[^/?]+)/.exec(page.url())![1]
  const windows: Page[] = []
  page.context().on('page', (p) => windows.push(p))
  await page.goto(`http://${WINDOWS}/#${w}/more`)
  await page.locator('main a[target="_blank"][href*="/screen/"]').first().click()
  await page.waitForURL(/#\/screen\//)
  await expect(page.locator('.players-screen')).toBeVisible()
  const leave = page.getByRole('button', { name: 'Leave the table screen' })
  await expect(leave).toBeVisible()
  // Gone from the table's sight after a few seconds, back at a touch.
  await expect(leave).toHaveCSS('opacity', '0', { timeout: 10_000 })
  await page.mouse.move(300, 300)
  await page.mouse.move(320, 320)
  await expect(leave).toHaveCSS('opacity', '1')
  await leave.click()
  await page.waitForURL((url) => url.hash.startsWith(`#${w}`))
  // The same from the search box, which opens it by itself; Escape leaves too.
  await page.evaluate((to) => window.open(`#/screen${to.slice(2)}`, '_blank', 'noopener'), w)
  await page.waitForURL(/#\/screen\//)
  await expect(page.locator('.players-screen')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.waitForURL((url) => url.hash.startsWith(`#${w}`))
  expect(windows).toEqual([])
})

test('in a browser, a backup is still an ordinary download', async ({ page }) => {
  await page.context().route((url) => url.host !== `localhost:${PORT}`, (route) => route.abort())
  await page.goto('/')
  await page.getByRole('button', { name: /New world/ }).click()
  await page.getByLabel('Name').fill('The Lantern Road')
  await page.getByLabel(/Just building it for now/).check()
  await page.getByRole('button', { name: 'Create world' }).click()
  await page.waitForURL(/\/w\/[^/]+/, { timeout: 60_000 })
  await openBackups(page, false)
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: /Download backup/ }).click()
  expect((await download).suggestedFilename()).toMatch(/\.warded-atlas\.zip$/)
})
