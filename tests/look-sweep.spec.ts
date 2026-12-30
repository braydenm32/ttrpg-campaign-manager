import { readFileSync } from 'node:fs'
import { LOOKS } from '../src/looks'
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
    const notOnPaper = /^--(chrome|shade|shadow|accent-on|good-on)/
    expect(Object.keys(usual).filter((k) => !notOnPaper.test(k) && !(k in paper)), 'src/looks.css: missing from .print-sheet').toEqual([])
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
        if (contrast) bad.push(...(await faintEdges(page)).map((x) => `${screen}, an edge: ${x}`))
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
