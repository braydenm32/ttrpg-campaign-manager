import { expect, setView, test, type Page } from './fixtures'
import { patchRecord, putBack, type Row } from './lib/records'
import { LOOKS } from '../src/looks'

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
  ['moonlit', 'light', 'moonlit'],
  ['greenwood', 'light', 'greenwood'],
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
    expect(await page.evaluate(() => document.querySelector('meta[name="theme-color"]')?.getAttribute('content'))).toBe({ candlelit: '#16141a', parchment: '#efe2c6', moonlit: '#0c111c', greenwood: '#14211a' }[want])
    // The browser tab's icon goes with it, before the app as well.
    expect(await page.evaluate(() => document.querySelector('link[rel="icon"]')?.getAttribute('href'))).toContain(want === 'candlelit' ? 'tab.svg' : `/tab-${want}.svg`)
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

const LETTERS = ['A ramshackle', 'Jagged', 'Quiet', 'Wide', 'In', 'Élan']
for (const width of [390, 1366])
  test(`Illuminated: a page’s first letter stands in the middle of its square, whichever it is (${width} px)`, async ({ page, world }) => {
    await page.setViewportSize({ width, height: 900 })
    await look(page, 'illuminated')
    await setView(page, world, 'gm')
    const e = world.dump.entities.find((x) => x.type === 'location' && !x.template)!
    await page.goto('/')
    const was = await patchRecord(page, 'entities', e.id, { body: '' })
    try {
      for (const word of LETTERS) {
        await page.goto('/')
        await patchRecord(page, 'entities', e.id, { body: `${word} water runs under the hill for nine miles, and nobody who has followed it to its end has come back to say what is there.\n\nIt is only a drain.` })
        await page.goto(`/w/${world.slug}/p/${e.id}`)
        const p = page.locator('.entity-prose .markdown > p').first()
        await expect(p).toHaveAttribute('data-initial', word[0])
        // The words themselves are whole, for a screen reader and for copying.
        await expect(p).toHaveText(new RegExp(`^${word} water`))
        await page.waitForFunction(() => document.fonts.check('600 35px Texturina'))
        // Pictures and late parts above it can still push the words down, also while the picture is taken: only one with the words in the same place before and after it counts.
        const at = () =>
          p.evaluate((el) => {
            const s = getComputedStyle(el, '::before')
            const r = el.getBoundingClientRect()
            return { x: r.left, y: r.top + parseFloat(s.marginTop), width: parseFloat(s.width), height: parseFloat(s.height), face: s.fontFamily }
          })
        let picture = ''
        await expect(async () => {
          await p.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
          await page.waitForTimeout(300)
          const square = await at()
          expect(square.face).toContain('Texturina')
          expect(Math.abs(square.width - square.height), 'it is a square').toBeLessThan(0.6)
          picture = (await page.screenshot({ clip: { x: square.x, y: square.y, width: square.width, height: square.height } })).toString('base64')
          expect(await at()).toEqual(square)
        }).toPass({ timeout: 15_000 })
        // How much gold is left round the letter: left and right, over and under.
        const room = await page.evaluate(async (data) => {
          const img = new Image()
          img.src = `data:image/png;base64,${data}`
          await img.decode()
          const c = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height }).getContext('2d')!
          c.drawImage(img, 0, 0)
          const d = c.getImageData(0, 0, img.width, img.height).data
          const x: number[] = []
          const y: number[] = []
          for (let i = 0; i < d.length; i += 4) if (d[i + 2] > d[i] + 30) (x.push((i / 4) % img.width), y.push(Math.floor(i / 4 / img.width)))
          return { left: Math.min(...x), right: img.width - 1 - Math.max(...x), over: Math.min(...y), under: img.height - 1 - Math.max(...y), ink: x.length }
        }, picture)
        expect(room.ink, `${word[0]} is drawn`).toBeGreaterThan(60)
        expect(Math.abs(room.left - room.right), `${word[0]}: ${room.left} px on its left, ${room.right} on its right`).toBeLessThanOrEqual(4)
        expect(Math.abs(room.over - room.under), `${word[0]}: ${room.over} px over it, ${room.under} under it`).toBeLessThanOrEqual(3)
        expect(Math.min(room.left, room.right, room.over, room.under), `${word[0]} keeps off the edge`).toBeGreaterThanOrEqual(3)
      }
    } finally {
      await page.goto('/')
      await putBack(page, 'entities', [[e.id, was]])
    }
  })

test('a first letter with a mark beside it is left in line, and other looks draw no square', async ({ page, world }) => {
  await setView(page, world, 'gm')
  const e = world.dump.entities.find((x) => x.type === 'location' && !x.template)!
  await page.goto('/')
  const was = await patchRecord(page, 'entities', e.id, { body: '“Now,” she said, “run.”\n\nThey ran.' })
  try {
    await look(page, 'illuminated')
    await page.goto(`/w/${world.slug}/p/${e.id}`)
    const p = page.locator('.entity-prose .markdown > p').first()
    await expect(p).toHaveText(/^“Now/)
    await expect(p).not.toHaveAttribute('data-initial', /./)
    expect(await p.evaluate((el) => parseFloat(getComputedStyle(el, '::first-letter').fontSize))).toBeGreaterThan(20)
    await patchRecord(page, 'entities', e.id, { body: '## The drain\n\nWide water runs under the hill.' })
    await page.reload()
    // (a text that starts with a heading is opened by the paragraph under it)
    await expect(p).toHaveAttribute('data-initial', 'W')
    const drawn = () => p.evaluate((el) => [getComputedStyle(el, '::before').display, parseFloat(getComputedStyle(el, '::first-letter').fontSize)] as const)
    expect(await drawn()).toEqual(['block', 0])
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'candlelit'))
    expect((await drawn())[0]).toBe('none')
    expect((await drawn())[1]).toBeGreaterThan(14)
  } finally {
    await page.goto('/')
    await putBack(page, 'entities', [[e.id, was]])
  }
})

test('only the look worn fetches its faces, and none waits in the list kept for offline', async ({ page, world }) => {
  await look(page, 'candlelit')
  const asked: string[] = []
  page.on('request', (r) => r.url().includes('/fonts/looks/') && asked.push(r.url().replace(/.*\//, '')))
  await page.goto(`/w/${world.slug}/settings?tab=device`)
  await page.locator('.look-card').last().waitFor()
  await page.waitForTimeout(600)
  expect(asked, 'the picker’s cards fetch nothing').toEqual([])
  await page.locator('.look-card', { hasText: 'Illuminated' }).click()
  await expect.poll(() => asked.length).toBeGreaterThan(0)
  await page.waitForTimeout(600)
  expect(asked.filter((f) => !f.startsWith('texturina'))).toEqual([])
  asked.length = 0
  await page.locator('.look-card', { hasText: 'High contrast, light' }).click()
  await expect.poll(() => asked.length).toBeGreaterThan(0)
  expect(asked.filter((f) => !f.startsWith('inclusive-sans'))).toEqual([])
  expect(await (await page.request.get('/sw.js')).text()).not.toMatch(/url:\s*"fonts\/looks|"fonts\/looks/)
})

for (const { id, name } of LOOKS.filter((l) => l.contrast)) {
  test(`${name}: GM only, sides in a fight, danger and what is off are told by a shape, not by colour alone`, async ({ page, world }) => {
    await look(page, id)
    await setView(page, world, 'gm')
    await page.goto(`/w/${world.slug}`)
    await page.locator('.app-shell').waitFor()
    const got = await page.evaluate(() => {
      const box = document.createElement('div')
      box.innerHTML = `<div class="secret">x</div><button class="vis-toggle gm">x</button><button class="vis-control gm">x</button><ul><li class="combatant side-pc down">x</li><li class="combatant side-ally">x</li><li class="combatant side-foe">x</li></ul>
        <div class="turn-order"><ol><li class="side-pc">x</li><li class="side-ally">x</li><li class="side-foe">x</li></ol></div>
        <div class="map-token side-pc" style="--c:red"></div><div class="map-token side-ally" style="--c:red"></div><div class="map-token side-foe" style="--c:red"></div>
        <button class="danger">x</button><button disabled>x</button><button>x</button><div class="segmented"><button class="on">x</button></div>`
      document.querySelector('main')!.append(box)
      const of = (s: string, k: keyof CSSStyleDeclaration, pseudo?: string) => [...box.querySelectorAll(s)].map((e) => String(getComputedStyle(e, pseudo)[k]))
      const got = {
        gm: of('.secret, .vis-toggle, .vis-control', 'borderTopStyle'), fight: of('.combatant', 'borderLeftStyle'), order: of('.turn-order li', 'borderLeftStyle'), down: of('.down', 'opacity'),
        ring: of('.map-token', 'borderTopStyle'), corner: of('.map-token', 'borderTopLeftRadius'), sign: of('.danger', 'content', '::before'), off: of('[disabled]', 'borderTopStyle').concat(of('[disabled]', 'opacity')), on: of('.on', 'textDecorationLine'),
        edges: [...new Set(of(':scope > button', 'borderTopWidth'))], shadow: getComputedStyle(document.querySelector('.menu, .topbar')!).boxShadow,
      }
      box.remove()
      return got
    })
    expect(got).toEqual({
      gm: ['dashed', 'dashed', 'dashed'], fight: ['solid', 'double', 'dashed'], order: ['solid', 'double', 'dashed'], down: ['1'],
      ring: ['solid', 'double', 'solid'], corner: ['50%', '50%', '18%'], sign: ['""'], off: ['dashed', '1'], on: ['underline'], edges: ['2px'], shadow: 'none',
    })
  })

  test(`${name}: the keyboard’s ring is two rings, on a button and on a box`, async ({ page, world }) => {
    await look(page, id)
    await page.goto(`/w/${world.slug}/npcs`)
    await page.locator('main button.primary').first().waitFor()
    for (const what of ['main button.primary', 'main input']) {
      // (again if the list is drawn anew in between, as it is once when the page has just opened)
      await expect(async () => {
        await page.locator(what).first().focus()
        await page.keyboard.press('Shift')
        const ring = await page.locator(what).first().evaluate((el) => [getComputedStyle(el).outlineWidth, getComputedStyle(el).outlineStyle, (getComputedStyle(el).boxShadow.match(/7px/g) ?? []).length] as const)
        expect(ring, what).toEqual(['3px', 'solid', 1])
      }).toPass({ timeout: 10_000 })
    }
  })
}

test('the little “?” keeps its 44 px to tap with High contrast’s thicker edges', async ({ browser, world, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' })
  try {
    const page = await context.newPage()
    for (const id of ['candlelit', 'contrast']) {
      await page.goto('/')
      await page.evaluate((t) => { document.documentElement.setAttribute('data-theme', t) }, id)
      const size = await page.locator('.help-button').first().evaluate((el) => [parseFloat(getComputedStyle(el, '::after').width), parseFloat(getComputedStyle(el, '::after').height)])
      expect(Math.min(...size), id).toBeGreaterThanOrEqual(44)
    }
    expect(world.slug).toBeTruthy()
  } finally {
    await context.close()
  }
})
