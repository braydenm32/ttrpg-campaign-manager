import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { basename, extname, join } from 'node:path'
import { expect, test, type BrowserContext } from '@playwright/test'

/**
 * The kept copy of the app (the service worker), which the other tests switch off (CODE-11): the app
 * opens with no internet at all, work included; and when a new version goes out, an open tab offers it,
 * goes on working meanwhile, and "Reload now" opens the new one with the work still there.
 *
 * Each test serves the built app itself, so it can pull the plug, or put out a "new version": the same
 * app in which every built file has a new name and the old names are gone, as after a real update.
 */

const DIST = join(import.meta.dirname, '..', 'dist')
const TYPES: Record<string, string> = {
  '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp',
  '.woff2': 'font/woff2', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon', '.wasm': 'application/wasm', '.txt': 'text/plain',
}

/** A website whose version and connection the test turns. */
async function website() {
  const site = { down: false, version: 1, address: '', close: () => {} }
  const names = readdirSync(join(DIST, 'assets'))
  // Version 2: the last letter of each name's fingerprint changes.
  const newer = new Map(names.map((n) => [n, n.replace(/-([\w-]{7})([\w-])(\.\w+)$/, (_m, a: string, z: string, ext: string) => `-${a}${z === 'Z' ? 'Y' : 'Z'}${ext}`)]))
  const older = new Map([...newer].map(([a, b]) => [b, a]))
  const anyName = new RegExp([...names].sort((a, b) => b.length - a.length).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g')
  const made = new Map<string, Buffer>()
  const server: Server = createServer((req, res) => {
    if (site.down) return void req.socket.destroy()
    const path = decodeURIComponent((req.url ?? '/').split('?')[0])
    const name = basename(path)
    let file = join(DIST, path === '/' ? 'index.html' : path)
    if (path.startsWith('/assets/') && site.version === 2) file = join(DIST, 'assets', older.get(name) ?? 'gone')
    const there = file.startsWith(DIST) && existsSync(file) && statSync(file).isFile()
    if (!there) file = join(DIST, path.startsWith('/w/') ? 'index.html' : '404.html')
    const ext = extname(file)
    let body = readFileSync(file)
    if (site.version === 2 && ['.js', '.css', '.html', '.webmanifest'].includes(ext)) {
      const text = made.get(file) ?? Buffer.from(body.toString('utf8').replace(anyName, (n) => newer.get(n)!).replace(/revision:"[0-9a-f]{4}/g, 'revision:"ffff').replace('<head>', '<head><meta name="test-version" content="2">'))
      made.set(file, text)
      body = text
    }
    res.writeHead(there || path.startsWith('/w/') ? 200 : 404, { 'content-type': TYPES[ext] ?? 'application/octet-stream', 'cache-control': 'no-cache' })
    res.end(body)
  })
  await new Promise<void>((done) => server.listen(0, 'localhost', done))
  site.address = `http://localhost:${(server.address() as AddressInfo).port}`
  site.close = () => {
    server.closeAllConnections()
    server.close()
  }
  return site
}

/** A world of the person's own, made the way a person does; its address. */
async function firstVisit(context: BrowserContext, address: string) {
  await context.route((url) => url.origin !== address, (route) => route.abort())
  const page = await context.newPage()
  await page.goto(address)
  await page.getByRole('button', { name: /New world/ }).first().click()
  await page.getByLabel('Name').first().fill('The Lantern Road')
  await page.getByLabel(/Running a game in it/).check()
  await page.getByRole('button', { name: 'Create world' }).click()
  await page.waitForURL(/\/w\//)
  // The app is kept once its worker is ready.
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined))
  await page.goto(address)
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)
  return page
}
const world = 'The Lantern Road'

test('with no internet the app still opens, front page and world, with the work in it', async ({ browser }) => {
  test.setTimeout(180_000)
  const site = await website()
  const context = await browser.newContext({ serviceWorkers: 'allow' })
  try {
    const first = await firstVisit(context, site.address)
    await first.close()
    site.down = true
    await context.setOffline(true)
    const page = await context.newPage()
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.goto(site.address)
    const book = page.getByRole('main').getByText(world).first()
    await expect(book).toBeVisible()
    await book.click()
    await page.waitForURL(/\/w\//)
    // The world's own address too, as from a bookmark, and a screen of it that is a part of its own.
    const there = page.url().replace(/\/$/, '')
    for (const path of ['', '/maps', '/timeline', '/settings']) {
      await page.goto(`${there}${path}`)
      await expect(page.locator('main h1, main h2').first(), path).toBeVisible()
      await expect(page.getByText('Something went wrong'), path).toHaveCount(0)
    }
    expect(errors).toEqual([])
  } finally {
    await context.close()
    site.close()
  }
})

test('a new version is offered in an open tab, and “Reload now” opens it with the work still there', async ({ browser }) => {
  test.setTimeout(180_000)
  const site = await website()
  const context = await browser.newContext({ serviceWorkers: 'allow' })
  try {
    const page = await firstVisit(context, site.address)
    const version = () => page.evaluate(() => document.querySelector('meta[name="test-version"]')?.getAttribute('content') ?? '1')
    const banner = page.locator('.update-banner')
    await expect(banner).toHaveCount(0)

    site.version = 2
    // The app asks again now and then; here, at once.
    await page.evaluate(async () => void (await (await navigator.serviceWorker.getRegistration())!.update()))
    await expect(banner).toContainText('new version')
    // Until the person says so nothing changes: the old version goes on, from its kept files.
    expect(await version()).toBe('1')
    await page.getByRole('main').getByText(world).first().click()
    await page.waitForURL(/\/w\//)

    await banner.getByRole('button', { name: 'Reload now' }).click()
    await expect.poll(() => version().catch(() => '')).toBe('2')
    await expect(banner).toHaveCount(0)
    await page.goto(site.address)
    await expect(page.getByRole('main').getByText(world).first()).toBeVisible()
    expect(await version()).toBe('2')
  } finally {
    await context.close()
    site.close()
  }
})
