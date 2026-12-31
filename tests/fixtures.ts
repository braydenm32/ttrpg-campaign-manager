import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test as base, expect, type BrowserContext, type BrowserContextOptions, type Page } from '@playwright/test'
import { refuseKeptBlobs } from './lib/keptBlobs'
import { PORT, type Device } from './lib/server'
import { addCustomType, addOldBoard, addStory, readDatabase, World } from './lib/world'

export type { Device }
export type View = 'gm' | 'player'

/**
 * Shared set-up for every browser test.
 *
 * Each test worker opens one browser profile, loads the Vael Ardith example world from the worlds
 * shelf the way a person does (about ten seconds), and keeps it for all the tests it runs. Each test
 * then gets a fresh tab in that profile. Tests in one worker run one after another, so a test that
 * changes something (a new page from search, say) tidies up after itself.
 *
 * Nothing leaves the machine: requests to anything but the test server (the cloud, web fonts) are
 * refused, so the tests run the same offline, here and on GitHub.
 */

interface Fixtures {
  /** The example world: ids, names, slugs and the raw data. */
  world: World
  /** Uncaught errors in the page since the test started. */
  pageErrors: string[]
  /** Which view the tab opens worlds in. Set it with test.use({ view: 'player' }) or setView(). */
  view: View
}
interface WorkerFixtures {
  device: Device
  atlas: { context: BrowserContext; world: World }
}

/**
 * An address on the web that isn't the test server. Only http(s): in Safari's engine Playwright also asks about
 * `blob:` addresses, which is how the app shows every picture kept on the device. Those have no host, so a rule
 * that only compares hosts refuses them, and no picture is ever drawn there (Chromium and Firefox don't ask).
 */
const elsewhere = (url: URL) => /^https?:$/.test(url.protocol) && url.host !== `localhost:${PORT}`

export const test = base.extend<Fixtures, WorkerFixtures>({
  device: ['laptop', { scope: 'worker', option: true }],
  atlas: [
    async ({ browser, browserName, playwright, launchOptions, device }, provide) => {
      const phone = device === 'phone'
      const settings: BrowserContextOptions = {
        baseURL: `http://localhost:${PORT}`,
        serviceWorkers: 'block',
        viewport: phone ? { width: 390, height: 844 } : device === 'tablet' ? { width: 820, height: 1180 } : { width: 1366, height: 860 },
        ...(phone
          ? {
              isMobile: true,
              hasTouch: true,
              deviceScaleFactor: 3,
              userAgent:
                'Mozilla/5.0 (iPhone; CPU iPhone OS 15_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.0 Mobile/15E148 Safari/604.1',
            }
          : {}),
      }
      // Safari's engine can't keep a picture in the device's database in a private window (WebKit bug 156347), and
      // Playwright's ordinary profile is one there: the example's pictures and maps never came, and every test
      // waited four minutes for them. A profile in a folder of its own is an ordinary window.
      const folder = browserName === 'webkit' ? await mkdtemp(join(tmpdir(), 'atlas-webkit-')) : undefined
      const context = folder ? await playwright.webkit.launchPersistentContext(folder, { ...launchOptions, ...settings }) : await browser.newContext(settings)
      await context.route(elsewhere, (route) => route.abort())
      // As strict as Safari about a picture read from the device and saved again (WebKit is so by itself).
      if (browserName === 'chromium') await refuseKeptBlobs(context)
      // The print screen opens the print dialog by itself; there's no one to close it here.
      await context.addInitScript(() => {
        window.print = () => {}
      })
      const page = await context.newPage()
      // A drawing that fails is only said in the console: stop there and say why, instead of waiting for it to finish.
      const stopped = new Promise<never>((_, reject) =>
        page.on('console', (m) => m.text().startsWith('Drawing the example world failed') && reject(new Error(m.text()))),
      )
      stopped.catch(() => {})
      await page.goto('/')
      await page.getByRole('button', { name: /Vael Ardith/ }).first().click()
      await page.waitForURL(/\/w\/[^/]+/, { timeout: 120_000 })
      // Its maps and pictures are drawn in the background; wait until they're all there.
      await page.waitForTimeout(500)
      await Promise.race([stopped, page.getByText(/this world’s (maps and pictures|pictures and maps)/).waitFor({ state: 'detached', timeout: 240_000 })])
      // The note can come and go before this looks, so also wait for the list of what's left to draw
      // (src/example/load.ts keeps it on the device until the last map is in) to be gone.
      await Promise.race([stopped, page.waitForFunction(() => !Object.keys(localStorage).some((k) => k.startsWith('example.toDraw.')), undefined, { timeout: 240_000, polling: 500 })])
      const first = new World(await readDatabase(page))
      await page.goto('/')
      await addCustomType(page, first.id)
      // Corkboards are retired and the example has none; an older world keeps its boards, so the tests add one.
      await addOldBoard(page, first.id, first.page('Dannic Rook').id)
      // And no story yet: the tests add one, with a private passage and a chapter that is still GM only.
      await addStory(page, first.id)
      const world = new World(await readDatabase(page))
      await page.close()
      await provide({ context, world })
      await context.close()
      if (folder) await rm(folder, { recursive: true, force: true })
    },
    { scope: 'worker', timeout: 300_000 },
  ],
  world: async ({ atlas }, provide) => provide(atlas.world),
  view: ['gm', { option: true }],
  page: async ({ atlas, view }, provide) => {
    const page = await atlas.context.newPage()
    // Each test's tab starts the map toolbar on its usual side (Build | Play, src/mapToolbar.tsx), as a
    // new device does, whatever side a test before it in this browser profile left (once per tab, so a
    // reload still finds the side the test picked). And with nobody picked in the player view: a test that
    // previewed as one character left them picked for whichever test this browser ran next.
    await page.addInitScript(() => {
      try {
        if (sessionStorage.getItem('test.mapSide')) return
        sessionStorage.setItem('test.mapSide', '1')
        for (const k of Object.keys(localStorage)) if (k.startsWith('atlas.mapSide.') || k.startsWith('previewAs.')) localStorage.removeItem(k)
        // And in the usual look: a test that goes through the looks leaves the last one on, letters and all.
        localStorage.removeItem('theme')
        // And signed out, with no invite waiting: a test before it may have left either, and then the front
        // page opens that invite instead of the worlds. (A test that signs in does so after this.)
        for (const k of Object.keys(localStorage)) if (k === 'codex.pendingInvite' || /^sb-.*-auth-token$/.test(k)) localStorage.removeItem(k)
      } catch {
        /* about:blank */
      }
    })
    await setView(page, atlas.world, view)
    await provide(page)
    await page.close()
  },
  pageErrors: async ({ page }, provide) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    await provide(errors)
  },
})

/** Opens worlds in the GM view or the player view (the app remembers it per world on the device). */
export async function setView(page: Page, world: World, view: View) {
  await page.addInitScript(
    ({ key, view, preview }) => {
      try {
        localStorage.setItem(key, view)
        // The preview opens as the first character unless "Every player" was picked; tests start
        // from every player (room.spec checks the first-character default).
        if (view === 'player' && localStorage.getItem(preview) === null) localStorage.setItem(preview, '')
        // The Lectern opens on the Talk layout; most tests look at every panel, so they start from All
        // (tests/lectern-layouts.spec.ts checks the layouts themselves).
        if (localStorage.getItem('lectern.layout') === null) localStorage.setItem('lectern.layout', 'all')
        // The Lectern opens on Tonight (src/tonight/); the tests written for its panels look at Every panel,
        // where they all are (tests/tonight.spec.ts checks Tonight, and sets this itself).
        if (localStorage.getItem('lectern.view') === null) localStorage.setItem('lectern.view', 'panels')
      } catch {
        /* about:blank */
      }
    },
    { key: `viewMode.${world.id}`, view, preview: `previewAs.${world.id}` },
  )
}

/** The laptop map toolbar's Play side (src/mapToolbar.tsx); every other tool is on Build, Select and What players see on both. */
const PLAY_TOOLS = ['Ruler', 'Trip', 'Ping', 'Draw', 'Tokens', 'Shapes', 'Show this map (live)']

/** Turns the GM's map toolbar on a laptop to one side of Build | Play (nothing to do where there is no switch). */
export async function mapSide(page: Page, side: 'Build' | 'Play') {
  const tools = page.locator('.map-tools')
  await tools.waitFor()
  const radio = tools.getByRole('radiogroup', { name: 'Build or Play' }).getByRole('radio', { name: side })
  if ((await radio.count()) && (await radio.getAttribute('aria-checked')) !== 'true') await radio.click()
}

/** A button of the GM's map toolbar on a laptop, its side of Build | Play turned up first (Select and What players see are on both). */
export async function mapTool(page: Page, name: string) {
  if (name !== 'Select' && name !== 'What players see') await mapSide(page, PLAY_TOOLS.includes(name) ? 'Play' : 'Build')
  else await page.locator('.map-tools').waitFor()
  // (Map settings is in the row above, beside Names, Layers and Time)
  return page.locator(name === 'Map settings' ? '.map-quick' : '.map-tools').getByRole('button', { name, exact: true })
}

/** Waits until the screen has finished loading: no "Loading…", the address settled. */
export async function settle(page: Page) {
  await page.waitForLoadState('load')
  await expect(page.getByText('Loading…', { exact: true })).toHaveCount(0, { timeout: 20_000 })
  let last = ''
  for (let i = 0; i < 20; i++) {
    await page.waitForTimeout(150)
    const now = page.url()
    if (now === last) break
    last = now
  }
  await expect(page.getByText('Loading…', { exact: true })).toHaveCount(0, { timeout: 20_000 })
}

/**
 * Closes the note along the bottom, if one is up. It goes by itself (after a few seconds, or once its Undo is
 * done), so it may be gone between the look and the press: then there is nothing to close, and nothing to wait for.
 */
export async function closeNote(page: Page) {
  const close = page.locator('.undo-toast .undo-close')
  if (await close.isVisible()) await close.click({ timeout: 2000 }).catch(() => {})
}

/** Opens an address and waits for the screen. */
export async function open(page: Page, url: string) {
  await page.goto(url)
  await settle(page)
}

/** Goes to an address inside the app without reloading it (much faster than page.goto). */
export async function go(page: Page, url: string) {
  await page.evaluate((u) => {
    window.history.pushState(null, '', u)
    window.dispatchEvent(new PopStateEvent('popstate'))
  }, url)
  await settle(page)
}

/** The path and query of the current address. */
export const here = (page: Page) => {
  const u = new URL(page.url())
  return decodeURIComponent(u.pathname) + u.search
}

export { expect }
export type { Page }
