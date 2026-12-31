import { createVerify, generateKeyPairSync } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { test as base, devices, expect, type Page } from '@playwright/test'
import { fakeCloud, putRows, type CloudState } from './lib/cloud'
import { PORT } from './lib/server'
import { APP_ID, configProblems, identityProblems } from '../scripts/app-identity.mjs'
import { readKey, sendToPlay } from '../scripts/play-upload.mjs'

/**
 * The desktop and phone apps (src-tauri, docs/APPS.md): the same pages inside the computer's or
 * phone's own web view, which ignores downloads and links to other sites. Here a browser pretends
 * to be the app (a stand-in for the bridge the app gives its page) and the test checks the page
 * asks the app instead: saving a backup asks where to save it and writes the file there, closing
 * that box saves nothing and says nothing, and a link to another site (or window.open) goes to the
 * computer's browser. So do the app's own legal pages, at wardedatlas.com, while the table screen opens
 * in a second window of the desktop app's, or in the app's one window with a way back on a phone or when
 * that window can't be made (LAUNCH-3). A phone's app has no printing, so it says where to print instead
 * (LAUNCH-7), and it is asked to keep its screen on while a session is recorded (LAUNCH-17); and links made to be sent to people are never at the
 * app's own address (`http://tauri.localhost` on Windows and Android: LAUNCH-2). The real apps are built by the "Desktop and phone apps" workflow.
 */

const test = base

type Call = { cmd: string; args: unknown; headers?: Record<string, string> }

/** Opens the app as the desktop app would, with a pretend bridge that writes down every call. */
async function asTheApp(
  page: Page,
  { cancel = false, host = `localhost:${PORT}`, world = true, cloud, label = 'main', secondWindow = true }: { cancel?: boolean; host?: string; world?: boolean; cloud?: CloudState; label?: string; secondWindow?: boolean } = {},
) {
  await page.context().route((url) => url.host !== host, (route) => route.abort())
  if (cloud) await fakeCloud(page.context(), cloud)
  await page.addInitScript(({ cancelSave, label, secondWindow }) => {
    const calls: Call[] = []
    ;(window as unknown as { __calls: Call[] }).__calls = calls
    let next = 1
    // The app's other windows, and who listens to what (a stand-in for the app's own messages).
    const windows = [label]
    const heard: Record<number, (e: unknown) => void> = {}
    const listeners: Record<string, number[]> = {}
    ;(window as unknown as { __say: (event: string, payload: unknown) => void }).__say = (event, payload) => listeners[event]?.forEach((id) => heard[id]({ event, id, payload }))
    ;(window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label }, currentWebview: { label, windowLabel: label } },
      transformCallback: (fn: (e: unknown) => void) => {
        heard[next] = fn
        return next++
      },
      unregisterCallback: () => {},
      convertFileSrc: (p: string) => p,
      invoke: async (cmd: string, args: unknown, options?: { headers?: Record<string, string> }) => {
        // The bytes of a file being written come as the call's whole body: noted by size.
        const body = args instanceof Uint8Array ? { bytes: args.byteLength } : args
        calls.push({ cmd, args: body, headers: options?.headers })
        if (cmd === 'plugin:dialog|save') return cancelSave ? null : '/home/gm/Backups/world.warded-atlas.zip'
        if (cmd === 'plugin:app|version') return '1.0.1'
        if (cmd === 'plugin:updater|check') return null
        if (cmd === 'plugin:window|get_all_windows') return windows
        if (cmd === 'plugin:webview|create_webview_window') {
          if (!secondWindow) throw new Error('no room for another window')
          windows.push((args as { options: { label: string } }).options.label)
        }
        if (cmd === 'plugin:event|listen') {
          const { event, handler } = args as { event: string; handler: number }
          ;(listeners[event] ??= []).push(handler)
        }
        return null
      },
    }
  }, { cancelSave: cancel, label, secondWindow })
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

test('in the app, the legal pages open in the browser at wardedatlas.com, and the table screen opens in the app with a way back when it can’t have a window of its own', async ({ page }) => {
  await asTheApp(page, { host: WINDOWS, world: false, secondWindow: false })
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

/** A world with a game in it, made on the app's front page. Gives its address after the "#". */
async function gameWorld(page: Page) {
  await page.getByRole('button', { name: /New world/ }).first().click()
  await page.getByLabel('Name').fill('The Lantern Road')
  await page.getByLabel(/Running a game in it/).check()
  await page.getByRole('button', { name: 'Create world' }).click()
  await page.waitForURL(/#\/w\//, { timeout: 60_000 })
  await page.waitForTimeout(800)
  return /#(\/w\/[^/?]+)/.exec(page.url())![1]
}
const jump = (page: Page, to: string) => page.evaluate((to) => void (location.hash = to), to)
const windowsMade = async (page: Page) => (await calls(page)).filter((c) => c.cmd === 'plugin:webview|create_webview_window').map((c) => (c.args as { options: Record<string, unknown> }).options)

test('in the desktop app, the table screen opens in a window of its own beside the GM’s, once', async ({ page }) => {
  await asTheApp(page, { world: false })
  const w = await gameWorld(page)
  await jump(page, `${w}/more`)
  const link = page.locator('main a[target="_blank"][href*="/screen/"]').first()
  // (the words beside it say so too, not "a new tab")
  await expect(page.locator('main')).not.toContainText('new tab')
  await link.click()
  await expect.poll(() => windowsMade(page)).toHaveLength(1)
  const [made] = await windowsMade(page)
  expect(made).toMatchObject({ label: 'table', url: `index.html#/screen/${w.slice(3)}`, title: 'Table screen · The Warded Atlas' })
  // Any of these would give the window worlds of its own, and it would show nothing.
  for (const key of ['useHttpsScheme', 'incognito', 'dataDirectory', 'dataStoreIdentifier']) expect(made).not.toHaveProperty(key)
  // The GM's screen stayed where it was.
  expect(new URL(page.url()).hash).toBe(`#${w}/more`)

  // Asked for again, with Ctrl held, with the middle button and from search: the same window comes to the front.
  await link.click({ modifiers: ['Control'] })
  await link.click({ button: 'middle' })
  await page.evaluate((to) => window.open(`#/screen${to.slice(2)}`, '_blank', 'noopener'), w)
  const asked = async () => (await calls(page)).filter((c) => c.cmd === 'plugin:event|emit_to').map((c) => (c.args as { payload: string }).payload)
  await expect.poll(asked).toEqual([1, 2, 3].map(() => `#/screen${w.slice(2)}`))
  expect((await calls(page)).filter((c) => c.cmd === 'plugin:window|set_focus')).toHaveLength(3)
  expect(await windowsMade(page)).toHaveLength(1)
  expect(page.context().pages()).toHaveLength(1)
  expect(await opened(page)).toEqual([])
  expect(new URL(page.url()).hash).toBe(`#${w}/more`)
})

test('the table screen’s own window has no Leave button, and shows another world when the GM’s window asks', async ({ page }) => {
  await asTheApp(page, { world: false, label: 'table' })
  const w = await gameWorld(page)
  await jump(page, `/screen${w.slice(2)}`)
  await expect(page.locator('.players-screen')).toBeVisible()
  await expect(page.locator('.leave-table-screen')).toHaveCount(0)
  await page.keyboard.press('Escape')
  const say = (payload: unknown) => page.evaluate((p) => (window as unknown as { __say: (e: string, p: unknown) => void }).__say('table-screen', p), payload)
  // Only a table screen: never the GM's own pages, whoever says it.
  await say(`#${w}/more`)
  await say({ hash: '#/' })
  await page.waitForTimeout(300)
  expect(new URL(page.url()).hash).toBe(`#/screen${w.slice(2)}`)
  await say(`#/master${w.slice(2)}`)
  await page.waitForURL(/#\/master\//)
})

test('in the app, a middle click or a click with Ctrl held opens a link in the app, and another site once in the browser', async ({ page }) => {
  await asTheApp(page, { host: WINDOWS, world: false })
  const w = await gameWorld(page)
  await jump(page, `${w}/more`)
  const everything = page.locator(`.sidebar a[href$="${w}/maps"], main a[href$="${w}/maps"]`).first()
  await everything.click({ modifiers: ['Control'] })
  await page.waitForURL((u) => u.hash === `#${w}/maps`)
  await jump(page, `${w}/more`)
  await everything.click({ button: 'middle' })
  await page.waitForURL((u) => u.hash === `#${w}/maps`)
  await page.evaluate(() => {
    const a = document.createElement('a')
    a.href = 'https://example.com/rules'
    a.target = '_blank'
    a.textContent = 'Outside link'
    document.body.prepend(a)
  })
  await page.getByText('Outside link').click({ button: 'middle' })
  await page.getByText('Outside link').click({ modifiers: ['Control'] })
  await expect.poll(() => opened(page)).toEqual(['https://example.com/rules', 'https://example.com/rules'])
  expect(page.context().pages()).toHaveLength(1)
})

test('on a phone’s app, Print is gone and the app says where to print, the table screen opens in the app, and recording keeps the screen on', async ({ browser }) => {
  test.setTimeout(180_000)
  const context = await browser.newContext({ ...devices['Pixel 7'], serviceWorkers: 'block' })
  const page = await context.newPage()
  try {
    // The Android app's way to keep the screen on (MainActivity.kt), a pretend microphone, and a print window nothing may open.
    await page.addInitScript(() => {
      const w = window as unknown as { __awake: boolean[]; __printed: number; AtlasScreen: { keepOn: (on: boolean) => void } }
      w.__awake = []
      w.AtlasScreen = { keepOn: (on) => void w.__awake.push(on) }
      w.__printed = 0
      window.print = () => void w.__printed++
      navigator.mediaDevices.getUserMedia = async () => {
        const ctx = new AudioContext()
        const tone = ctx.createOscillator()
        const out = ctx.createMediaStreamDestination()
        tone.connect(out)
        tone.start()
        return out.stream
      }
    })
    await asTheApp(page, { world: false })
    // Said once on the front page: a browser's worlds are not in here.
    const note = page.getByRole('complementary', { name: 'Worlds made in a browser' })
    await expect(note).toContainText('It stays there')
    await note.getByRole('button', { name: 'Got it' }).click()
    await expect(note).toHaveCount(0)
    await page.reload()
    await expect(page.getByRole('heading', { name: 'The Warded Atlas', exact: true })).toBeVisible()
    await expect(note).toHaveCount(0)

    const w = await gameWorld(page)
    const worldId = await page.evaluate(
      () =>
        new Promise<string>((resolve) => {
          const req = indexedDB.open('ttrpg-campaign-manager')
          req.onsuccess = () => {
            const all = req.result.transaction('worlds').objectStore('worlds').getAll()
            all.onsuccess = () => resolve((all.result[0] as { id: string }).id)
          }
        }),
    )
    const now = Date.now()
    await putRows(page, 'campaigns', [{ id: 'c1', worldId, name: 'The Lantern Road', status: 'active', visibility: 'gm', description: '', createdAt: now, updatedAt: now }])
    await putRows(page, 'sessions', [{ id: 's1', worldId, campaignId: 'c1', number: 1, title: 'The Ford', date: '', notes: '', recap: '', visibility: 'gm', entityIds: [], recordings: [], createdAt: now, updatedAt: now }])
    await putRows(page, 'entities', [{ id: 'e1', worldId, type: 'npc', name: 'Marta Quill', summary: '', body: '', tags: [], fields: [], visibility: 'gm', gmNotes: '', createdAt: now, updatedAt: now }])
    await page.reload()

    // A page's More menu, and its print address if something still leads there.
    await jump(page, `${w}/p/e1`)
    await expect(page.getByRole('heading', { name: 'Marta Quill' })).toBeVisible()
    await page.getByRole('button', { name: /^More/ }).last().click()
    await expect(page.locator('.print-elsewhere').first()).toHaveText('To print, use a computer or wardedatlas.com.')
    await expect(page.locator('a[href*="/print/"]')).toHaveCount(0)
    await jump(page, `${w}/print/e/e1`)
    await expect(page.locator('.print-controls')).toContainText('This app can’t print. To print, open the world on a computer, or at wardedatlas.com')
    await expect(page.getByRole('button', { name: /Print or save as PDF/ })).toHaveCount(0)
    await page.waitForTimeout(900)
    expect(await page.evaluate(() => (window as unknown as { __printed: number }).__printed)).toBe(0)

    // The table screen: one window here, with its way back.
    await page.evaluate((to) => window.open(`#/screen${to.slice(2)}`, '_blank', 'noopener'), w)
    await expect(page.getByRole('button', { name: 'Leave the table screen' })).toBeVisible()
    expect(await windowsMade(page)).toEqual([])
    const awake = () => page.evaluate(() => (window as unknown as { __awake: boolean[] }).__awake)
    // (it keeps the screen on too, and lets go when it is left)
    await expect.poll(awake).toEqual([true])
    await page.getByRole('button', { name: 'Leave the table screen' }).click()
    await expect.poll(awake).toEqual([true, false])

    // Recording: said beside the button, and the screen kept on from Start to Stop, on any screen.
    await jump(page, `${w}/s/s1?tab=notes`)
    const panel = page.locator('#recording')
    await expect(panel).toContainText('Keep this screen open while you record: a locked phone stops recording.')
    await panel.getByRole('button', { name: /Start recording/ }).click()
    await expect.poll(awake).toEqual([true, false, true])
    await jump(page, `${w}/maps`)
    await page.waitForTimeout(500)
    expect(await awake()).toEqual([true, false, true])
    await page.locator('.recording-bar').getByRole('button', { name: /Stop & save/ }).click()
    await expect.poll(awake).toEqual([true, false, true, false])
  } finally {
    await context.close()
  }
})

test('the two settings that keep everyone’s worlds where they are haven’t changed, and a change would stop the apps’ builds', () => {
  expect(identityProblems()).toEqual([])
  expect(APP_ID).toBe('com.wardedatlas.atlas')
  const ok = { identifier: APP_ID, app: { windows: [{ title: 'The Warded Atlas' }] } }
  expect(configProblems(ok)).toEqual([])
  expect(configProblems({ ...ok, identifier: 'com.wardedatlas.app' })).toHaveLength(1)
  expect(configProblems({ ...ok, app: { windows: [{ useHttpsScheme: true }] } })).toHaveLength(1)
  // One computer's own additions needn't name the id, but may not change it.
  expect(configProblems({ app: { windows: [{}] } }, 'tauri.windows.conf.json', false)).toEqual([])
  expect(configProblems({ identifier: 'com.other' }, 'tauri.windows.conf.json', false)).toHaveLength(1)
})

test('the Android app lets Google copy nothing of its data, and doesn’t call itself a TV app', () => {
  const read = (file: string) => readFileSync(join(import.meta.dirname, '..', 'src-tauri', file), 'utf8')
  const manifest = read('gen/android/app/src/main/AndroidManifest.xml')
  expect(manifest).toContain('android:allowBackup="false"')
  expect(manifest).toContain('android:dataExtractionRules="@xml/data_extraction_rules"')
  expect(manifest).not.toMatch(/leanback/i)
  const rules = read('gen/android/app/src/main/res/xml/data_extraction_rules.xml')
  // (the web view keeps the worlds, the sign-in and the keys under "root")
  for (const part of ['cloud-backup', 'device-transfer']) expect(rules.split(`<${part}>`)[1].split(`</${part}>`)[0]).toContain('<exclude domain="root" />')
  expect(rules).not.toContain('<include')
  // The program's own name, as Task Manager and Linux show it.
  expect(read('Cargo.toml')).toMatch(/^name = "warded-atlas"$/m)
})

/** A stand-in for Google: signs the robot in, then takes an edit as Google Play's publishing API does. */
async function pretendGoogle(say: (call: string, body: string) => { status: number; text: string } | undefined) {
  const calls: { call: string; body: string; auth?: string }[] = []
  const server = createServer((req, res) => {
    const chunks: Buffer[] = []
    req.on('data', (c: Buffer) => chunks.push(c))
    req.on('end', () => {
      const body = Buffer.concat(chunks).toString()
      const call = `${req.method} ${req.url}`
      calls.push({ call, body, auth: req.headers.authorization })
      const answer = say(call, body) ?? { status: 200, text: JSON.stringify(call.includes('/token') ? { access_token: 'let-in' } : call.includes('/bundles') ? { versionCode: 1000057 } : { id: 'edit-1' }) }
      res.writeHead(answer.status, { 'Content-Type': 'application/json' }).end(answer.text)
    })
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  const at = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  return { calls, google: { token: `${at}/token`, play: at }, close: () => new Promise((done) => server.close(done)) }
}

test('a new version goes to Google Play’s internal testers, and to nobody else; what Google refuses is said in words', async () => {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const key = readKey(JSON.stringify({ type: 'service_account', client_email: 'robot@atlas.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) }))
  const bundle = Buffer.from('the bundle')
  const edits = `androidpublisher/v3/applications/${APP_ID}/edits`

  let g = await pretendGoogle(() => undefined)
  try {
    expect(await sendToPlay({ key, bundle, version: '1.0.57', google: g.google })).toEqual({ versionCode: 1000057, draft: false })
    expect(g.calls.map((c) => c.call)).toEqual(['POST /token', `POST /${edits}`, `POST /upload/${edits}/edit-1/bundles?uploadType=media`, `PUT /${edits}/edit-1/tracks/internal`, `POST /${edits}/edit-1:commit`])
    expect(g.calls.slice(1).every((c) => c.auth === 'Bearer let-in')).toBe(true)
    expect(g.calls[2].body).toBe('the bundle')
    expect(JSON.parse(g.calls[3].body)).toEqual({ track: 'internal', releases: [{ name: '1.0.57', versionCodes: ['1000057'], status: 'completed' }] })
    // The sign-in is signed with the robot's own key and asks for publishing and nothing more.
    const [head, claim, signed] = new URLSearchParams(g.calls[0].body).get('assertion')!.split('.')
    expect(createVerify('RSA-SHA256').update(`${head}.${claim}`).verify(publicKey, signed, 'base64url')).toBe(true)
    expect(JSON.parse(Buffer.from(claim, 'base64url').toString())).toMatchObject({ iss: 'robot@atlas.iam.gserviceaccount.com', scope: 'https://www.googleapis.com/auth/androidpublisher', aud: 'https://oauth2.googleapis.com/token' })
  } finally {
    await g.close()
  }

  // An app Google hasn't let through yet takes drafts only: it goes up as one.
  let tries = 0
  g = await pretendGoogle((call) => (call.endsWith(':commit') && !tries++ ? { status: 400, text: '{"error":{"message":"Only releases with status draft may be created on draft app."}}' } : undefined))
  try {
    expect(await sendToPlay({ key, bundle, version: '1.0.57', google: g.google })).toEqual({ versionCode: 1000057, draft: true })
    expect(g.calls.filter((c) => c.call.startsWith('PUT')).map((c) => JSON.parse(c.body).releases[0].status)).toEqual(['completed', 'draft'])
  } finally {
    await g.close()
  }

  // No app in the Play Console yet, and an account that wasn't let in: nothing is committed, and the words say what to do.
  for (const [status, words] of [[404, /upload the first bundle there by hand/], [403, /Users and permissions/]] as const) {
    g = await pretendGoogle((call) => (call === `POST /${edits}` ? { status, text: '{"error":{"message":"no"}}' } : undefined))
    try {
      await expect(sendToPlay({ key, bundle, version: '1.0.57', google: g.google })).rejects.toThrow(words)
      expect(g.calls.some((c) => c.call.endsWith(':commit'))).toBe(false)
    } finally {
      await g.close()
    }
  }
  expect(() => readKey('{"type":')).toThrow(/paste all of its text/)
  expect(() => readKey('{"installed":{}}')).toThrow(/service account/)
})

test('the workflow sends to Google Play only on “Run workflow”, after the release is out, and only the last step is given the key', () => {
  const yml = readFileSync(join(import.meta.dirname, '..', '.github', 'workflows', 'desktop.yml'), 'utf8')
  const job = yml.slice(yml.indexOf('\n  play:\n'))
  expect(job).toContain("needs: publish\n    if: github.event_name == 'workflow_dispatch'")
  expect(yml.split('secrets.PLAY_SERVICE_ACCOUNT_JSON')).toHaveLength(2)
  expect(job.slice(job.indexOf('- name: Send to Google Play'))).toContain('secrets.PLAY_SERVICE_ACCOUNT_JSON')
  expect(job).toContain('::warning::Not sent to Google Play')
  // The bundle asked for is the one the Android job puts in the release.
  for (const name of ['name="The-Warded-Atlas-$VERSION-for-Google-Play.aab"', '--pattern "The-Warded-Atlas-$VERSION-for-Google-Play.aab"']) expect(yml).toContain(name)
})
