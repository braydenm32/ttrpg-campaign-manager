import { readFileSync } from 'node:fs'
import { LOOKS, tabIcon } from '../src/looks'
import { expect, go, here, open, setView, test, type Page } from './fixtures'
import { block, faint, faintEdges, lookBlock, notBlue, paintBlue } from './lib/paint'

/**
 * Every look, checked by itself: a new one in src/looks.ts gets all of this without a line here
 * (docs/notes/looks.md). On a laptop and a phone: its block of colours is whole, and says the same as the
 * little script that runs before the app; every word on the main screens, in search, a tip and the menus
 * can be read against what is behind it (FRAME-46); the two screens that are always dark still are. And
 * once, for them all: no screen has a colour of its own that a look can't change.
 */

const lum = (hex: string) => {
  const n = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 0.2126 * n[0] + 0.7152 * n[1] + 0.0722 * n[2]
}
const usual = lookBlock('candlelit')
// (what turns on the logo as a gold picture: Candlelit's alone)
delete usual['--logo-gold']
delete usual['--logo-ink']
const isColour = (v: string) => /^(#|rgb|color-mix|0 \d)/.test(v)

for (const { id, name, light, contrast } of LOOKS) {
  // High contrast is held to more: every word 7 to 1, however big, and every edge of a control 3 to 1.
  const most = contrast ? { small: 7, big: 7 } : undefined
  test(`${name}: its block sets every colour a look must, and the script before the app knows it`, () => {
    const mine = lookBlock(id)
    expect(Object.keys(usual).filter((k) => !(k in mine)), `src/looks.css: missing from [data-theme='${id}']`).toEqual([])
    expect(mine['color-scheme']).toBe(light ? 'light' : 'dark')
    expect(lum(mine['--bg']) > 0.5, `${name} says it is ${light ? 'light' : 'dark'}`).toBe(light)
    const bars = new RegExp(`\\b'?${id}'?: \\['(#\\w{6})', '(#\\w{6})'\\]`).exec(readFileSync('public/look.js', 'utf8'))
    expect(bars && [bars[1], bars[2]], `public/look.js: ${id}'s two bar colours, --bg and --chrome`).toEqual([mine['--bg'], mine['--chrome']])
    // Paper sets every colour the look does, or a look's pale words would print on white.
    const paper = block('.print-sheet')
    const notOnPaper = /^--(chrome|shade|shadow|accent-on|good-on|logo)/
    expect(Object.keys(usual).filter((k) => !notOnPaper.test(k) && !(k in paper)), 'src/looks.css: missing from .print-sheet').toEqual([])
    // The logo's two inks stand out on what they are drawn on (3 to 1), and the browser tab's icon wears them too.
    const ratio = (a: string, b: string) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05)
    for (const [ink, ground] of [['--logo-band', '--bg'], ['--logo-needle', '--bg'], ['--chrome-logo-band', '--chrome'], ['--chrome-logo-needle', '--chrome']]) expect(ratio(mine[ink], mine[ground]), `${ink} on ${ground}`).toBeGreaterThanOrEqual(3)
    const icon = readFileSync(`public${tabIcon(id)}`, 'utf8')
    if (id !== 'candlelit') for (const ink of ['--logo-band', '--logo-needle']) expect(icon, `public${tabIcon(id)}`).toContain(mine[ink])
  })

  test.describe(name, () => {
    test.beforeEach(({ page }) => page.addInitScript((t) => localStorage.setItem('theme', t), id))
    test.slow()

    test(`every word on the main screens can be read (${name})`, async ({ page, world, device }) => {
      const w = `/w/${world.slug}`
      const s = world.session(1).id
      const bad: string[] = []
      const read = async (screen: string) => {
        bad.push(...(await faint(page, most)).map((x) => `${screen}: ${x}`))
        // (Illuminated's edges are held to it too, but for a switched-off button's; the other four looks' are softer)
        if (contrast || id === 'illuminated') bad.push(...(await faintEdges(page, !contrast)).map((x) => `${screen}, an edge: ${x}`))
      }
      await open(page, '/')
      await read('Front page')
      await open(page, w)
      await expect(page.locator('html')).toHaveAttribute('data-theme', id)
      const SCREENS = {
        Desk: w, People: `${w}/npcs`, 'A page': `${w}/p/${world.page('Ferrow Gant').id}`, 'A page being edited': `${w}/p/${world.page('Ferrow Gant').id}?edit=1`, Everything: `${w}/everything`, Maps: `${w}/maps`,
        Quests: `${w}/quests`, Clocks: `${w}/clocks`, Reputation: `${w}/reputation`, 'The timeline': `${w}/timeline`, 'The date': `${w}/date`, 'The web': `${w}/web`, 'A session': `${w}/s/${s}`, Lectern: `${w}/s/${s}/lectern`,
        Generators: `${w}/generators`, 'Show players': `${w}/handouts`, Stories: `${w}/stories`, More: `${w}/more`, Settings: `${w}/settings?tab=device`, Printing: `/w/${world.id}/print/e/${world.page('Ferrow Gant').id}`,
      }
      for (const [screen, url] of Object.entries(SCREENS)) {
        await go(page, url)
        await page.waitForTimeout(500)
        await read(screen)
      }
      // What opens over a screen: search with an answer in it, a tip, New, a page's own menu.
      await open(page, w)
      await page.locator('.topbar .search-button').click()
      await page.locator('input.search').fill('ferry')
      await page.waitForTimeout(700)
      await read('Search')
      await page.keyboard.press('Escape')
      await page.locator('main .help-button').first().click()
      await page.waitForTimeout(300)
      await read('A tip')
      await page.keyboard.press('Escape')
      if (device === 'laptop') {
        await page.locator('.sidebar-new > button').click()
        await read('New')
      }
      await open(page, `${w}/p/${world.page('Ferrow Gant').id}`)
      await page.locator('.page-more-toggle').click()
      await read('A page’s More menu')
      expect(bad, `Words too faint in ${name}: change the colour in its block in src/looks.css`).toEqual([])
    })

    test(`and on a player’s screens (${name})`, async ({ page, world }) => {
      await setView(page, world, 'player')
      const w = `/w/${world.slug}`
      const bad: string[] = []
      for (const [screen, url] of Object.entries({ 'Common Room': w, 'A page': `${w}/p/${world.page('Ford Street').id}`, 'The world': `${w}/everything`, 'Who can they see': `${w}/npcs` })) {
        await open(page, url)
        await page.waitForTimeout(500)
        bad.push(...(await faint(page, most)).map((x) => `${screen}: ${x}`))
      }
      expect(bad, `Words too faint in ${name}: change the colour in its block in src/looks.css`).toEqual([])
    })

    test(`the touch table screen is dark all the same (${name})`, async ({ page, world }) => {
      await open(page, `/master/${world.slug}`)
      const ground = await page.locator('.master-screen').first().evaluate((el) => {
        const [r, g, b] = (getComputedStyle(el).backgroundColor.match(/[\d.]+/g) ?? []).map(Number)
        return { most: Math.max(r, g, b), scheme: getComputedStyle(el).colorScheme }
      })
      expect(ground.most).toBeLessThan(60)
      expect(ground.scheme).toBe('dark')
    })
  })
}

/**
 * Where a colour is meant to stay as it is in every look: the words over a world's cover picture, and a map.
 * (Printed paper is another: its screen isn't opened here.) A new one goes here only if a look really
 * shouldn't change it.
 */
const OWN_COLOURS = /world-cover|leaflet|#f3e9d6/ // (--cover-ink: the “?” beside the name over a cover)

test('no screen has a colour of its own that a look can’t change', async ({ page, world, device }) => {
  test.skip(device !== 'laptop', 'the same styles draw both')
  test.slow()
  const w = `/w/${world.slug}`
  await page.addInitScript(() => localStorage.setItem('theme', 'candlelit'))
  const names = [...new Set(LOOKS.flatMap((l) => Object.entries(lookBlock(l.id)).filter(([k, v]) => k !== 'color-scheme' && isColour(v)).map(([k]) => k)))]
  const found = new Set<string>()
  const s = world.session(1).id
  const check = async (p: Page, screen: string) => {
    for (const x of await notBlue(p)) if (!OWN_COLOURS.test(x)) found.add(`${screen}: ${x}`)
  }
  await open(page, w)
  await paintBlue(page, names)
  for (const [screen, url] of Object.entries({
    Desk: w, People: `${w}/npcs`, 'A page': `${w}/p/${world.page('Ferrow Gant').id}`, 'A page being edited': `${w}/p/${world.page('Ferrow Gant').id}?edit=1`, Everything: `${w}/everything`, Quests: `${w}/quests`, Clocks: `${w}/clocks`, Reputation: `${w}/reputation`,
    'The timeline': `${w}/timeline`, 'The date': `${w}/date`, 'The web': `${w}/web`, 'A session': `${w}/s/${s}`, Lectern: `${w}/s/${s}/lectern`, Generators: `${w}/generators`, 'Show players': `${w}/handouts`, More: `${w}/more`, Settings: `${w}/settings?tab=device`,
  })) {
    await go(page, url)
    await page.waitForTimeout(500)
    await check(page, screen)
  }
  expect(here(page)).toContain('/settings')
  expect([...found], 'A colour written by hand: name it in src/looks.css and use the name (docs/notes/looks.md)').toEqual([])
})

test('ornaments are off, and one turned on is drawn on a page and never at the Lectern or on a map', async ({ page, world, device }) => {
  test.skip(device !== 'laptop', 'the same styles draw both')
  const w = `/w/${world.slug}`
  const under = () => page.locator('.entity-head').first().evaluate((el) => getComputedStyle(el, '::after').content)
  const corner = (of: string) => page.locator(of).first().evaluate((el) => getComputedStyle(el).backgroundImage)
  // A look worn by the test before is still on this browser.
  await page.addInitScript(() => localStorage.setItem('theme', 'candlelit'))
  await open(page, `${w}/p/${world.page('Ferrow Gant').id}`)
  await page.locator('.entity-main').waitFor()
  expect(await under()).toBe('none')
  expect(await corner('.entity-main')).not.toContain('gradient')
  const turnOn = () => page.addStyleTag({ content: `:root { --ornament-title-on: ''; --ornament-title: linear-gradient(red, red); --ornament-corner-1: linear-gradient(red, red) 0 0 / 40px 40px no-repeat; }` })
  await turnOn()
  expect(await under()).toBe('""')
  expect(await corner('.entity-main')).toContain('gradient')
  for (const url of [`${w}/s/${world.session(1).id}/lectern`, `${w}/maps/${world.map('Vael Ardith').id}`]) {
    await go(page, url)
    await page.locator('.lectern-page, .map-page').first().waitFor()
    expect(await page.evaluate(() => getComputedStyle(document.body).getPropertyValue('--ornament-corner-1').trim())).toBe('none')
  }
})

test('the logo is the gold picture in Candlelit and on a book, and the look’s two inks everywhere else; the tab’s icon goes with it', async ({ page, world }) => {
  const drawn = (of: string) =>
    page.locator(of).first().evaluate((el) => {
      const shown = (s: string) => {
        const e = el.querySelector(s)
        return !!e && getComputedStyle(e).display !== 'none'
      }
      const colour = (name: string) => {
        const probe = document.createElement('i')
        probe.style.color = `var(${name})`
        document.body.append(probe)
        const c = getComputedStyle(probe).color
        probe.remove()
        return c
      }
      return {
        gold: shown('.logo-gold'), ink: shown('.logo-ink'), wide: el.getBoundingClientRect().width > 20,
        band: el.querySelector('.logo-band') && getComputedStyle(el.querySelector('.logo-band')!).stroke, needle: el.querySelector('.logo-needle') && getComputedStyle(el.querySelector('.logo-needle')!).fill,
        page: [colour('--logo-band'), colour('--logo-needle')], bar: [colour('--chrome-logo-band'), colour('--chrome-logo-needle')],
      }
    })
  await page.goto('/')
  for (const { id } of LOOKS) {
    await page.evaluate((t) => localStorage.setItem('theme', t), id)
    const gold = id === 'candlelit'
    await open(page, '/')
    expect(await page.locator('link[rel="icon"]').getAttribute('href')).toContain(gold ? 'tab.svg' : tabIcon(id))
    const front = await drawn('.brand-mark')
    expect(front, id).toMatchObject({ gold, ink: !gold, wide: true })
    if (!gold) expect([front.band, front.needle], `${id}: on the page`).toEqual(front.page)
    expect(await drawn('.book-sigil'), `${id}: on a book`).toMatchObject({ gold: true, ink: false, wide: true })
    await open(page, `/w/${world.slug}`)
    const bar = await drawn('.world-tile .logo')
    expect(bar, id).toMatchObject({ gold, ink: !gold, wide: true })
    if (!gold) expect([bar.band, bar.needle], `${id}: on the bar`).toEqual(bar.bar)
  }
})

test('a drawing at the foot of the sidebar is there only when the whole of it fits, and never behind a word', async ({ page, world, device }) => {
  test.skip(device !== 'laptop', 'a phone has no sidebar')
  const drawings = LOOKS.filter((l) => lookBlock(l.id)['--ornament-side'])
  test.skip(!drawings.length)
  await page.goto('/')
  for (const { id } of drawings) {
    await page.evaluate((t) => localStorage.setItem('theme', t), id)
    let seen = 0
    for (const [height, url] of [[1100, ''], [900, ''], [768, ''], [768, '/npcs'], [900, '/npcs'], [600, '/npcs'], [520, '']] as const) {
      await page.setViewportSize({ width: 1366, height })
      await open(page, `/w/${world.slug}${url}`)
      await page.locator('.sidebar:not([data-settling])').waitFor()
      const got = await page.locator('.sidebar-scroll').evaluate((el) => {
        const s = getComputedStyle(el, '::after')
        // (what is left over is the drawing's own box: the browser says how tall it came out)
        const room = parseFloat(s.height)
        const last = [...el.querySelectorAll('.areas .area, .areas-help')].pop()!.getBoundingClientRect().bottom
        const need = parseFloat(s.getPropertyValue('--ornament-side-h'))
        return { room, need, words: el.getBoundingClientRect().bottom - last, scrolls: el.scrollHeight - el.clientHeight }
      })
      // Drawn only in a box taller than itself, and that box starts under the last of the words.
      if (got.room > got.need + 16) seen++
      expect(got.room, `${id} ${height} ${url}`).toBeLessThanOrEqual(Math.max(0, got.words) + 1)
      if (got.scrolls > 1) expect(got.room).toBe(0)
    }
    expect(seen, `${id}: a tall window shows it`).toBeGreaterThan(0)
  }
})

test('only the worn look’s own faces are fetched, and none of them is kept offline up front', async ({ page, world, request, device }) => {
  test.skip(device !== 'laptop', 'the same files on both')
  const own: Record<string, RegExp> = { moonlit: /marcellus|spectral/, greenwood: /vollkorn/ }
  const got: string[] = []
  page.on('request', (r) => r.url().includes('/fonts/looks/') && got.push(r.url().replace(/.*\//, '')))
  await page.goto('/')
  for (const { id } of LOOKS) {
    await page.evaluate((t) => localStorage.setItem('theme', t), id)
    got.length = 0
    await open(page, `/w/${world.slug}/p/${world.page('Ferrow Gant').id}`)
    // The picker shows every look's card: that fetches nothing either.
    await open(page, `/w/${world.slug}/settings?tab=device`)
    await page.waitForTimeout(500)
    if (id === 'candlelit' || id === 'parchment') expect(got, id).toEqual([])
    else if (own[id]) {
      expect(got.length, id).toBeGreaterThan(0)
      expect(got.filter((f) => !own[id].test(f)), id).toEqual([])
    }
  }
  const worker = await request.get('/sw.js')
  if (worker.ok()) expect(await worker.text()).not.toMatch(/fonts\/looks\/[\w-]+\.woff2/)
})
