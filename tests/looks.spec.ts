import { expect, setView, test, type Page } from './fixtures'
import { patchRecord, putBack, type Row } from './lib/records'

/**
 * The two looks and the shared styles (the December 2026 audit's look and paint findings): the chosen
 * look on the page before the app's own code runs; tick boxes in the look's gold; what you write in a
 * card in the ordinary ink; pale words on the table screen over a picture in Parchment too; the three
 * main fonts drawing ō, ł and š themselves; and, at a phone's or a tablet's width, no box lying over
 * the button beside it in the page editor, the fight editor and the arms window.
 */
test.beforeEach(({ device }) => test.skip(device !== 'laptop', 'each test sets its own size'))

const look = (page: Page, theme: string) => page.addInitScript((t) => localStorage.setItem('theme', t), theme)

/** How strongly two colours stand apart (1 to 21), read from what the browser worked out. */
const contrast = (a: string, b: string) => {
  const light = (c: string) => {
    const [r, g, bl] = (c.match(/[\d.]+/g) ?? []).slice(0, 3).map((x) => {
      const v = Number(x) / 255
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl
  }
  const [x, y] = [light(a), light(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}

/** Pairs of boxes and buttons in `root`'s rows that lie over each other by more than a hair. */
const overlaps = (page: Page, row: string) =>
  page.evaluate((sel) => {
    const out: string[] = []
    for (const r of document.querySelectorAll(sel)) {
      const all = [...r.querySelectorAll('input, select, button')].filter((e) => e.getClientRects().length && !e.classList.contains('help-button'))
      for (let i = 0; i < all.length; i++)
        for (let j = i + 1; j < all.length; j++) {
          const a = all[i].getBoundingClientRect()
          const b = all[j].getBoundingClientRect()
          const w = Math.min(a.right, b.right) - Math.max(a.left, b.left)
          const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
          if (w > 2 && h > 2) out.push(`${all[i].getAttribute('aria-label') ?? all[i].tagName} over ${all[j].getAttribute('aria-label') ?? all[j].tagName} by ${Math.round(w)} px`)
        }
    }
    return out
  }, row)

// 'light' and 'dark' are how the two looks were kept before they had names of their own: still read, for good.
for (const [theme, system, want] of [
  ['light', 'dark', 'parchment'],
  ['dark', 'light', 'candlelit'],
  ['parchment', 'dark', 'parchment'],
  ['system', 'light', 'parchment'],
  ['system', 'dark', 'candlelit'],
  ['no-such-look', 'light', 'candlelit'],
] as const)
  test(`the chosen look (${theme}, on a ${system} device) is on the page before the app's own code runs`, async ({ page }) => {
    await look(page, theme)
    await page.emulateMedia({ colorScheme: system })
    // The app itself never arrives: only the page and the little script that sets the look.
    await page.route(/\/assets\/.*\.js/, (r) => r.abort())
    await page.goto('/')
    expect(await page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe(want)
    expect(await page.evaluate(() => document.querySelector('meta[name="theme-color"]')?.getAttribute('content'))).toBe(want === 'candlelit' ? '#16141a' : '#efe2c6')
  })

for (const [system, want] of [['dark', 'contrast'], ['light', 'contrast-light']] as const)
  test(`“Match this device” is High contrast on a ${system} device that asks for more contrast, before the app's own code runs`, async ({ page }) => {
    await look(page, 'system')
    await page.emulateMedia({ colorScheme: system, contrast: 'more' })
    await page.route(/\/assets\/.*\.js/, (r) => r.abort())
    await page.goto('/')
    expect(await page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe(want)
  })

for (const theme of ['dark', 'light'] as const)
  test(`tick boxes take the look's gold, and words in a card the ordinary ink (${theme})`, async ({ page, world }) => {
    await look(page, theme)
    await page.goto(`/w/${world.slug}/more`)
    await page.locator('.app-shell').waitFor()
    const found = await page.evaluate(() => {
      const shell = document.querySelector('.app-shell')!
      const card = document.createElement('div')
      card.className = 'card'
      card.innerHTML = '<p class="a">A hint</p><div class="markdown"><p class="b">What was written</p></div><p class="error">Wrong</p><input type="checkbox">'
      shell.append(card)
      const ink = (s: string) => getComputedStyle(card.querySelector(s)!).color
      const got = { hint: ink('.a'), written: ink('.b'), error: ink('.error'), text: getComputedStyle(shell).color, box: getComputedStyle(card.querySelector('input')!).accentColor }
      card.remove()
      return got
    })
    expect(found.written).toBe(found.text)
    expect(found.hint).not.toBe(found.text)
    expect(found.error).not.toBe(found.hint)
    expect(found.box).not.toBe('auto')
  })

test('the table screen over a picture has pale words in Parchment too', async ({ page, world }) => {
  const picture = (world.dump.entities as unknown as Row[]).find((e) => e.imageId && e.visibility === 'players')
  expect(picture, 'the example has a page with a picture players can see').toBeTruthy()
  await page.goto('/')
  const was = await patchRecord(page, 'worlds', world.id, { showing: null, spread: null, screen: undefined, sceneArt: { assetId: picture!.imageId, at: 1 } })
  try {
    await look(page, 'light')
    await page.goto(`/screen/${world.slug}`)
    await page.locator('.players-screen > .scene-backdrop').waitFor()
    const words = await page.evaluate(() => getComputedStyle(document.querySelector('.players-screen')!).color)
    // The veil over the picture is all but black.
    expect(contrast(words, 'rgb(20, 18, 24)')).toBeGreaterThan(7)
  } finally {
    await putBack(page, 'worlds', [[world.id, was]])
  }
})

test('a name with ō, ł or š is drawn in the app’s own fonts, fetched only when one is there', async ({ page }) => {
  const fetched: string[] = []
  page.on('request', (r) => r.url().includes('latin-ext') && fetched.push(r.url().replace(/.*\//, '')))
  await page.goto('/')
  await page.locator('h1').first().waitFor()
  await page.waitForTimeout(500)
  expect(fetched).toEqual([])
  const got = await page.evaluate(() => Promise.all(['600 20px Cinzel', '400 20px "EB Garamond"', 'italic 400 20px "EB Garamond"', '400 20px Inter'].map(async (f) => (await document.fonts.load(f, 'ōłš')).length)))
  expect(got).toEqual([1, 1, 1, 1])
  expect(fetched.length).toBe(4)
})

for (const width of [390, 820, 1366])
  test(`the page editor's details never lie over the button beside them (${width} px)`, async ({ page, world }) => {
    await page.setViewportSize({ width, height: 900 })
    const e = world.dump.entities.find((x) => x.type === 'npc' && !x.template)!
    await setView(page, world, 'gm')
    await page.goto(`/w/${world.slug}/p/${e.id}?edit=1`)
    await page.locator('.sheet-slot').first().waitFor()
    // A long page name in a link, and a date with its calendar boxes open, are what used to spill out.
    const date = page.locator('.sheet-slot .date-slot button').first()
    if (await date.count()) await date.click()
    expect(await overlaps(page, '.sheet-slot')).toEqual([])
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  })

test('on a phone the fight editor shows a foe’s whole row, nothing over anything', async ({ page, world }) => {
  const s = (world.dump.sessions as unknown as (Row & { prep?: { encounters?: unknown[] } })[]).find((x) => x.prep?.encounters?.length)!
  const prep = s.prep!
  await page.goto('/')
  const foe = { id: 'look-foe', name: 'The Cold Captain of the Seventh Lantern', count: 2, side: 'foe' }
  const was = await patchRecord(page, 'sessions', s.id, { prep: { ...prep, encounters: [{ id: 'look-fight', name: 'Look fight', notes: '', foes: [foe] }] } })
  try {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(`/w/${world.slug}/s/${s.id}?tab=prep`)
    const fight = page.locator('.encounter').first()
    await fight.getByRole('button', { name: /Edit/ }).first().click()
    await fight.locator('.foe-table').waitFor()
    expect(await overlaps(page, '.foe-table tr')).toEqual([])
    const narrow = await fight.locator('.foe-table').evaluate((t) => [t.scrollWidth - t.clientWidth, Math.min(...[...t.querySelectorAll('input:not([type=checkbox])')].map((i) => i.getBoundingClientRect().width))])
    expect(narrow[0]).toBeLessThanOrEqual(1)
    expect(narrow[1], 'every box is wide enough to read').toBeGreaterThan(34)
  } finally {
    await putBack(page, 'sessions', [[s.id, was]])
  }
})
