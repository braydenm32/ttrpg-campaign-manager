import { expect, go, open, test, type Page } from './fixtures'
import { brokenByBigWords } from './lib/bigWords'

/**
 * Text size at Larger (question 25, A11Y-12; src/textSize.css), on a laptop, a phone and a tablet: every kind of screen
 * is read from its top to its foot at Normal and again at Larger, and nothing may break that wasn't so at Normal: no
 * sideways scrolling, no button off the screen, no words cut without “…” and none drawn over others. The looks have
 * letters of their own, so the main screens are read in High contrast, Parchment and Illuminated too.
 * (How it is picked and kept: easier.spec.ts.)
 */

/** A screen from its top to its foot, a window's height at a time. */
async function read(page: Page) {
  const found = new Set<string>()
  for (let i = 0; i < 7; i++) {
    for (const x of await brokenByBigWords(page)) found.add(x)
    const more = await page.evaluate(() => {
      const from = window.scrollY
      window.scrollBy({ top: window.innerHeight * 0.8, behavior: 'instant' })
      return window.scrollY > from + 4
    })
    if (!more) break
    await page.waitForTimeout(120)
  }
  return [...found]
}

async function worse(page: Page, screens: Record<string, string>) {
  const normal: Record<string, string[]> = {}
  const bad: string[] = []
  for (const size of ['normal', 'larger']) {
    await page.evaluate((s) => localStorage.setItem('text.size', s), size)
    await page.reload()
    if (size === 'larger') await expect(page.locator('html')).toHaveAttribute('data-text', 'larger')
    for (const [name, url] of Object.entries(screens)) {
      await go(page, url)
      await expect(page.locator('.sidebar[data-settling], [data-settling]')).toHaveCount(0)
      await page.waitForTimeout(350)
      const found = await read(page)
      if (size === 'normal') normal[name] = found
      else bad.push(...found.filter((x) => !normal[name].includes(x)).map((x) => `${name}: ${x}`))
    }
  }
  return bad
}

const BROKEN = 'Larger text breaks these: give the words another line or more room, in src/textSize.css'

test.afterEach(({ page }) => page.evaluate(() => localStorage.removeItem('text.size')))

test('every kind of screen holds at Larger: the world', async ({ page, world }) => {
  test.setTimeout(300_000)
  const w = `/w/${world.slug}`
  await open(page, w)
  expect(
    await worse(page, {
      Desk: w, People: `${w}/npcs`, 'The table of people': `${w}/npcs?view=table`, 'A person': `${w}/p/${world.page('Ferrow Gant').id}`, 'A page being edited': `${w}/p/${world.page('Ferrow Gant').id}?edit=1`,
      Everything: `${w}/everything`, Maps: `${w}/maps`, 'A map': `${w}/maps/${world.map('Vael Ardith').id}`, Quests: `${w}/quests`, Clocks: `${w}/clocks`, Reputation: `${w}/reputation`,
      'The timeline': `${w}/timeline`, 'The date': `${w}/date`, 'The web': `${w}/web`,
    }),
    BROKEN,
  ).toEqual([])
})

test('every kind of screen holds at Larger: the game and the tools', async ({ page, world }) => {
  test.setTimeout(300_000)
  const w = `/w/${world.slug}`
  const s = world.session(1).id
  await open(page, w)
  expect(
    await worse(page, {
      'A session': `${w}/s/${s}`, Lectern: `${w}/s/${s}/lectern`, Generators: `${w}/generators`, 'Show players': `${w}/handouts`, Sounds: `${w}/sounds`, Loot: `${w}/loot`, Stories: `${w}/stories`, 'Look it up': `${w}/lookup`,
      More: `${w}/more`, 'Settings, this device': `${w}/settings?tab=device`, 'Settings, data': `${w}/settings?tab=data`, 'Settings, players': `${w}/settings?tab=players`, 'The front page': '/',
    }),
    BROKEN,
  ).toEqual([])
})

test.describe('as a player', () => {
  test.use({ view: 'player' })
  test('what a player sees holds at Larger', async ({ page, world }) => {
    test.setTimeout(240_000)
    const w = `/w/${world.slug}`
    await open(page, w)
    expect(
      await worse(page, {
        'The Common Room': w, People: `${w}/npcs`, 'A person': `${w}/p/${world.page('Ferrow Gant').id}`, 'A map': `${w}/maps/${world.map('Vael Ardith').id}`, Quests: `${w}/quests`, 'The timeline': `${w}/timeline`,
        'A session': `${w}/s/${world.session(1).id}`, Everything: `${w}/everything`, More: `${w}/more`,
      }),
      BROKEN,
    ).toEqual([])
  })
})

for (const look of ['contrast', 'contrast-light', 'parchment', 'illuminated'])
  test(`the main screens hold at Larger in ${look}`, async ({ page, world }) => {
    test.setTimeout(240_000)
    const w = `/w/${world.slug}`
    await page.addInitScript((t) => localStorage.setItem('theme', t), look)
    await open(page, w)
    await expect(page.locator('html')).toHaveAttribute('data-theme', look)
    expect(await worse(page, { Desk: w, People: `${w}/npcs`, 'A person': `${w}/p/${world.page('Ferrow Gant').id}`, 'A session': `${w}/s/${world.session(1).id}`, 'The timeline': `${w}/timeline`, 'Settings, this device': `${w}/settings?tab=device` }), BROKEN).toEqual([])
  })
