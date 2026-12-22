import { test as base, expect, type Page } from '@playwright/test'
import { PORT } from './lib/server'

/**
 * The desktop and phone apps (src-tauri, docs/APPS.md): the same pages inside the computer's or
 * phone's own web view, which ignores downloads and links to other sites. Here a browser pretends
 * to be the app (a stand-in for the bridge the app gives its page) and the test checks the page
 * asks the app instead: saving a backup asks where to save it and writes the file there, closing
 * that box saves nothing and says nothing, and a link to another site (or window.open) goes to the
 * computer's browser. The real apps are built by the "Desktop and phone apps" workflow.
 */

const test = base

type Call = { cmd: string; args: unknown; headers?: Record<string, string> }

/** Opens the app as the desktop app would, with a pretend bridge that writes down every call. */
async function asTheApp(page: Page, { cancel = false } = {}) {
  await page.context().route((url) => url.host !== `localhost:${PORT}`, (route) => route.abort())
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
  await page.goto('/')
  await page.getByRole('button', { name: /New world/ }).click()
  await page.getByLabel('Name').fill('The Lantern Road')
  await page.getByLabel(/Just building it for now/).check()
  await page.getByRole('button', { name: 'Create world' }).click()
  await page.waitForURL(/#\/w\//, { timeout: 60_000 })
}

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
