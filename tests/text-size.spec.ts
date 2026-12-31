import type { Locator } from '@playwright/test'
import { expect, go, open, test, type Page } from './fixtures'
import { brokenByBigWords } from './lib/bigWords'
import { getRecord, patchRecord, putBack } from './lib/records'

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

/** The words of a name that are drawn in two pieces, broken in the middle. */
const inPieces = (name: Locator) =>
  name.evaluate((el) => {
    const out: string[] = []
    for (const n of el.childNodes)
      for (const m of (n.nodeType === 3 ? n.nodeValue! : '').matchAll(/[\p{L}\d]+/gu)) {
        const r = document.createRange()
        r.setStart(n, m.index)
        r.setEnd(n, m.index + m[0].length)
        if (new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size > 1) out.push(m[0])
      }
    return out
  })

test('at Larger a fight and a book on the front page break no name in the middle of a word, and the Table kit’s damage box shows a whole number', async ({ page, world }) => {
  const s = world.session(1).id
  const f = (id: string, name: string, init: number, hp: number) => ({ id, name, init, hp, maxHp: 120, side: 'foe', conditions: [] })
  await open(page, `/w/${world.slug}`)
  const was = (await getRecord(page, 'sessions', s))!
  try {
    await patchRecord(page, 'sessions', s, { playedAt: undefined, startedAt: Date.now(), lectern: { ...(was.lectern as object), combat: { round: 1, activeId: 'tA', combatants: [f('tA', 'Glass-sick digger 1', 20, 118), f('tB', 'Glass-sick digger 2', 15, 9)] } } })
    const box = page.getByRole('textbox', { name: 'Damage or healing for Glass-sick digger 1' })
    const kitAt = async (size: string) => {
      await page.evaluate((x) => {
        sessionStorage.removeItem('playingBar.kit')
        localStorage.setItem('text.size', x)
      }, size)
      await page.reload()
      await open(page, `/w/${world.slug}/npcs`)
      await page.getByRole('button', { name: 'Pop up the table kit' }).click()
      await page.locator('.kit-fighter').first().click()
      await box.fill('128')
      return brokenByBigWords(page)
    }
    const normal = await kitAt('normal')
    const larger = await kitAt('larger')
    expect(await box.evaluate((el) => el.scrollWidth <= el.clientWidth && el.clientWidth > 50)).toBe(true)
    expect(larger.filter((x) => !normal.includes(x))).toEqual([])
    await page.goto('/')
    const name = page.locator('.book b', { hasText: 'Meridew' }).first()
    await expect(name).toBeVisible()
    expect(await inPieces(name)).toEqual([])
    const [app, account] = [(await page.locator('.brand-title').boundingBox())!, (await page.locator('.account-button').boundingBox())!]
    expect(account.y + account.height <= app.y + 1 || account.x >= app.x + (await page.locator('.brand-title').evaluate((el) => { const r = document.createRange(); r.selectNodeContents(el); return r.getBoundingClientRect().width }))).toBe(true)
    // The fight itself, on Every panel and on Tonight.
    for (const view of ['panels', 'tonight']) {
      await page.evaluate((v) => localStorage.setItem('lectern.view', v), view)
      await go(page, `/w/${world.slug}/s/${s}/lectern`)
      const row = page.locator('.combatant-name', { hasText: 'Glass-sick digger 1' }).first()
      await expect(row).toBeVisible()
      expect(await inPieces(row), view).toEqual([])
      // The scene's button stands clear of its heading and the heading's “?”.
      const head = page.locator('.lectern-panel-head, .tonight-scene-head').filter({ has: page.getByRole('button', { name: /^(First|Next) scene/ }) }).first()
      await expect(head).toBeVisible()
      expect(
        await head.evaluate((el) => {
          const box = (x: Element) => x.getBoundingClientRect()
          const button = box([...el.querySelectorAll('button')].find((b) => /scene/i.test(b.textContent ?? '') && !b.closest('h2'))!)
          const words = document.createRange()
          words.selectNodeContents(el.querySelector('h2')!)
          return [...words.getClientRects()].some((r) => r.width > 1 && r.right > button.left + 1 && r.left < button.right - 1 && r.bottom > button.top + 1 && r.top < button.bottom - 1)
        }),
        view,
      ).toBe(false)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1)
    }
  } finally {
    await page.evaluate(() => {
      sessionStorage.removeItem('playingBar.kit')
      localStorage.setItem('lectern.view', 'panels')
    })
    await putBack(page, 'sessions', [[s, was]])
  }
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
        'A session': `${w}/s/${world.session(1).id}`, Everything: `${w}/everything`, 'The Journal, with Ask your GM': `${w}?tab=journal`,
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
