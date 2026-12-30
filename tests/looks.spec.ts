import { expect, setView, test, type Page } from './fixtures'
import { patchRecord, putBack, type Row } from './lib/records'
import { readdirSync, readFileSync } from 'node:fs'
import { faint, faintEdges } from './lib/paint'
import { LOOKS } from '../src/looks'
import { coverColor, WORLD_COLORS } from '../src/db'
import { naturalWord } from '../src/dice'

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
      ring: ['solid', 'double', 'solid'], corner: ['50%', '50%', '18%'], sign: ['""'], off: ['dotted', '1'], on: ['underline'], edges: ['2px'], shadow: 'none',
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

/* What is GM only, chosen, or a link, in a look where colour says nothing (the second review of the looks). */
const step = (id: string, text: string, known: boolean) => ({ id, text, done: false, known })
for (const { id, name } of LOOKS)
  test(`${name}: a quest’s step and reward players don’t know say GM only in words, with an edge the known ones lack`, async ({ page, world }) => {
    await look(page, id)
    await setView(page, world, 'gm')
    const q = world.dump.entities.find((x) => x.type === 'quest' && !x.template)!
    await page.goto('/')
    const was = await patchRecord(page, 'entities', q.id, { objectives: [step('a', 'Ask at the ford', true), step('b', 'Find who paid him', false)], rewards: [{ id: 'c', text: 'Forty silver', known: true }, { id: 'd', text: 'The key', known: false }] })
    try {
      await page.goto(`/w/${world.slug}/p/${q.id}`)
      for (const [known, secret] of [['Ask at the ford', 'Find who paid him'], ['Forty silver', 'The key']]) {
        const row = (t: string) => page.locator('.objective-list li', { hasText: t })
        await expect(row(secret)).toContainText('GM only')
        await expect(row(known)).not.toContainText('GM only')
        const edge = (t: string) => row(t).evaluate((el) => [getComputedStyle(el).borderTopStyle, getComputedStyle(el).borderTopColor])
        const [drawn, bare] = [await edge(secret), await edge(known)]
        expect(bare[1], 'a known one has no edge').toMatch(/, 0\)$|transparent/)
        expect(drawn[1]).not.toBe(bare[1])
        if (id.startsWith('contrast')) expect(drawn[0]).toBe('dashed')
      }
      // A world with no game says Private, as everywhere else.
      const w = await patchRecord(page, 'worlds', world.id, { hideGame: true })
      try {
        await page.reload()
        const row = page.locator('.objective-list li', { hasText: 'Find who paid him' })
        await expect(row).toContainText('Private')
        await expect(row).not.toContainText('GM only')
      } finally {
        await page.goto('/')
        await putBack(page, 'worlds', [[world.id, w]])
      }
    } finally {
      await page.goto('/')
      await putBack(page, 'entities', [[q.id, was]])
    }
  })

for (const { id, name } of LOOKS.filter((l) => l.contrast)) {
  test(`${name}: the chosen one, a link drawn as a button, an empty tick box and a page known only to the GM each have a mark besides colour`, async ({ page, world }) => {
    await look(page, id)
    await setView(page, world, 'gm')
    await page.goto(`/w/${world.slug}/npcs`)
    await page.locator('main button.primary').first().waitFor()
    const got = await page.evaluate(() => {
      const box = document.createElement('div')
      box.innerHTML = `<button class="on">x</button><button aria-pressed="true">x</button><button class="link">x</button><button class="ghost">x</button><button class="link row"><strong>x</strong></button><input type="checkbox"><input type="checkbox" disabled><input type="radio">
        <span class="tag gm">x</span><div class="passage-where">x</div><div class="month-item lasting gm">x</div><dl class="facts"><div class="gm-field"><dt>x</dt></div></dl>
        <div class="map-ping"><span></span></div><div class="map-ping gm"><span></span></div>`
      document.querySelector('main')!.append(box)
      const of = (s: string, k: keyof CSSStyleDeclaration) => [...box.querySelectorAll(s)].map((e) => String(getComputedStyle(e)[k]))
      // (its shape, wide by high, too: an edge round a stretched box would be a bar across the card)
      const tick = [...box.querySelectorAll('input')].map((e) => [getComputedStyle(e).outlineStyle, getComputedStyle(e).outlineWidth, Math.round(e.offsetWidth / e.offsetHeight)].join(' '))
      const got = {
        on: of(':scope > .on, [aria-pressed]', 'textDecorationLine'), edge: of(':scope > .on', 'boxShadow').map((x) => x.includes('inset')), words: of('.link, .ghost', 'textDecorationLine'), tick,
        gm: of('.tag.gm, .passage-where, .month-item.gm', 'borderTopStyle'), field: of('.gm-field', 'borderLeftWidth').concat(of('.gm-field', 'boxShadow')).some((x) => parseFloat(x) > 2 || x.includes('inset')),
        pings: new Set(of('.map-ping span', 'borderTopLeftRadius')).size,
      }
      box.remove()
      return got
    })
    expect(got).toEqual({
      on: ['underline', 'underline'], edge: [true], words: ['underline', 'underline', 'none'], tick: ['solid 2px 1', 'dotted 2px 1', 'solid 2px 1'],
      gm: ['dashed', 'dashed', 'dashed'], field: true, pings: 2,
    })
    // A page only the GM knows has a small lock in a list, with its words for a screen reader.
    const secret = world.dump.entities.find((x) => x.type === 'npc' && !x.template && x.visibility === 'gm')!
    await page.getByLabel('Filter npcs').fill(secret.name)
    await expect(page.locator('main .card', { hasText: secret.name }).first()).toContainText('GM only')
    // Search: the line picked with the arrows has a bar at its side.
    await page.locator('.topbar .search-button').click()
    await page.getByRole('textbox', { name: 'Search' }).fill('ferry')
    await expect.poll(() => page.locator('.search-results li.active button, .search-results li.active .search-answer').first().evaluate((el) => getComputedStyle(el).boxShadow)).toContain('inset')
  })

  test(`${name}: a page’s first letter is as bold as the word it starts, and nothing is in the browser’s typewriter face`, async ({ page, world }) => {
    await look(page, id)
    await setView(page, world, 'gm')
    const e = world.dump.entities.find((x) => x.type === 'location' && !x.template)!
    await page.goto('/')
    const was = await patchRecord(page, 'entities', e.id, { body: '**The question.** Who paid him, and with what?' })
    try {
      await page.goto(`/w/${world.slug}/p/${e.id}`)
      const p = page.locator('.entity-prose .markdown > p').first()
      const ink = async () => p.evaluate((el) => {
        const r = document.createRange()
        const text = el.querySelector('strong')!.firstChild!
        r.setStart(text, 0)
        r.setEnd(text, 1)
        return [r.getBoundingClientRect().width / parseFloat(getComputedStyle(el, '::first-letter').fontSize), getComputedStyle(el, '::first-letter').fontWeight] as const
      })
      const wide = (await ink())[0]
      await page.addStyleTag({ content: '.entity-prose .markdown > p:first-child::first-letter { font-weight: 700 !important; }' })
      expect(Math.abs((await ink())[0] - wide), 'the T is the bold one').toBeLessThan(0.005)
      expect(await page.locator('.topbar .search-button kbd').evaluate((el) => getComputedStyle(el).fontFamily)).toMatch(/^"?Inclusive Sans/)
    } finally {
      await page.goto('/')
      await putBack(page, 'entities', [[e.id, was]])
    }
  })

  test(`${name}: the words on a book are 7 to 1 on every colour a world can have, and none of them fades`, async ({ page }) => {
    await look(page, id)
    await page.goto('/')
    const book = page.locator('.book').first()
    await book.waitFor()
    for (const { value } of WORLD_COLORS) {
      const got = await book.evaluate((el, c) => {
        el.classList.remove('has-picture')
        ;(el as HTMLElement).style.setProperty('--world', c)
        const s = getComputedStyle(el)
        return { ink: s.color, ground: s.backgroundColor, dim: s.backgroundImage.slice(0, 80), fade: [...el.querySelectorAll('small, b')].map((x) => getComputedStyle(x).opacity) }
      }, coverColor(value))
      expect(got.dim, 'a shade is laid over the cloth').toContain('rgba(0, 0, 0, 0.5)')
      const shaded = `rgb(${got.ground.match(/[\d.]+/g)!.slice(0, 3).map((v) => Number(v) / 2).join(', ')})`
      expect(contrast(got.ink, shaded), value).toBeGreaterThanOrEqual(7)
      expect(new Set(got.fade)).toEqual(new Set(['1']))
    }
  })

  test(`${name} with the computer’s own contrast colours on: the logo, the chosen part, a button’s words, dots and signs are all still drawn`, async ({ page, world }) => {
    await look(page, id)
    await setView(page, world, 'gm')
    await page.emulateMedia({ forcedColors: 'active' })
    await page.goto(`/w/${world.slug}/npcs`)
    await page.locator('main button.primary').first().waitFor()
    const got = await page.evaluate(() => {
      const box = document.createElement('div')
      box.innerHTML = `<i class="want" style="color:CanvasText;background:Canvas"></i><button class="tl-ev"><span class="tl-dot"></span></button><button class="danger">x</button><a class="nav" aria-current="page"><span class="count">3</span></a><button class="on">x</button><button class="primary">x</button><button>x</button>`
      document.querySelector('main')!.append(box)
      const s = (q: string, pseudo?: string) => getComputedStyle(box.querySelector(q)!, pseudo)
      const words = s('.want').color
      const paper = s('.want').backgroundColor
      const got = {
        dot: s('.tl-dot').backgroundColor === words, sign: s('.danger', '::before').backgroundColor !== paper, count: s('.count').color !== s('.count').backgroundColor && s('.count').color === s('[aria-current]').color,
        on: s('.on').backgroundColor !== paper && s('.on').color !== s('.on').backgroundColor, main: s('.primary').color === s(':scope > button:last-child').color && s('.primary').backgroundColor === s(':scope > button:last-child').backgroundColor,
        needle: getComputedStyle(document.documentElement).getPropertyValue('--logo-needle').trim(), icon: getComputedStyle(document.querySelector('.sidebar .icon')!).color === getComputedStyle(document.querySelector('.sidebar .icon')!.parentElement!).color,
      }
      box.remove()
      return got
    })
    expect(got).toEqual({ dot: true, sign: true, count: true, on: true, main: true, needle: 'CanvasText', icon: true })
  })
}

test('Illuminated: printed from the browser, a page’s first letter is dark ink on plain paper; and a figure is as tall as a capital', async ({ page, world }) => {
  await look(page, 'illuminated')
  await setView(page, world, 'gm')
  const e = world.dump.entities.find((x) => x.type === 'location' && !x.template)!
  await page.goto('/')
  const was = await patchRecord(page, 'entities', e.id, { body: 'Wide water runs under the hill for nine miles.' })
  try {
    await page.goto(`/w/${world.slug}/p/${e.id}`)
    const p = page.locator('.entity-prose .markdown > p').first()
    await expect(p).toHaveAttribute('data-initial', 'W')
    await page.emulateMedia({ media: 'print' })
    const got = await p.evaluate((el) => ({ square: getComputedStyle(el, '::before').display, size: parseFloat(getComputedStyle(el, '::first-letter').fontSize), ink: getComputedStyle(el, '::first-letter').color }))
    expect(got.square).toBe('none')
    expect(got.size, 'the letter itself is back in the line').toBeGreaterThan(14)
    expect(contrast(got.ink, 'rgb(255, 255, 255)')).toBeGreaterThanOrEqual(4.5)
    // Texturina's own 0 is an old-style one, which read as an o: “o of 5 done”.
    const tall = await page.evaluate(async () => {
      await document.fonts.load('600 100px Texturina', 'H0123456789')
      const c = document.createElement('canvas').getContext('2d')!
      c.font = '600 100px Texturina'
      const at = (t: string) => { const m = c.measureText(t); return [m.actualBoundingBoxAscent, m.actualBoundingBoxDescent] }
      return { H: at('H'), figures: [...'0123456789'].map(at) }
    })
    for (const [i, [up, down]] of tall.figures.entries()) {
      expect(Math.abs(up - tall.H[0]), `${i} reaches as high as an H`).toBeLessThan(5)
      expect(Math.abs(down - tall.H[1]), `${i} stands on the line`).toBeLessThan(5)
    }
  } finally {
    await page.goto('/')
    await putBack(page, 'entities', [[e.id, was]])
  }
})

test('a natural 20 or 1 is said in words beside its total, and a roll that has its own words keeps them', () => {
  expect(naturalWord({ crit: 'high' })).toBe('Natural 20')
  expect(naturalWord({ crit: 'low' })).toBe('Natural 1')
  expect(naturalWord({ crit: 'high', outcome: 'Critical success' })).toBeUndefined()
  expect(naturalWord({})).toBeUndefined()
})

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

/** Every file of styles the app is built from. */
const styles = (readdirSync('src', { recursive: true }) as string[]).filter((f) => f.endsWith('.css')).map((f) => [`src/${f}`, readFileSync(`src/${f}`, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')] as const)

test('nothing hangs on a look’s name but its own block, and a block holds only variables and color-scheme', () => {
  const wrong: string[] = []
  for (const [file, css] of styles)
    for (const m of css.matchAll(/([^{};]*)\{([^{}]*)\}/g)) {
      if (!m[1].includes('data-theme')) continue
      const say = `${file}: ${m[1].trim().replace(/\s+/g, ' ')}`
      if (file !== 'src/looks.css') wrong.push(say)
      // The name alone: no class before or after it, or inside it.
      for (const one of m[1].split(/,(?![^()]*\))/).map((x) => x.trim()))
        if (one.includes('data-theme') && !/^(\[data-theme(='[a-z-]+')?\]|:root:not\(\[data-theme\]\))$/.test(one)) wrong.push(say)
      for (const d of m[2].split(/;(?![^()]*\))/).map((x) => x.trim())) if (d && !/^(--[\w-]+|color-scheme)\s*:/.test(d)) wrong.push(`${say}: ${d}`)
    }
  expect(wrong).toEqual([])
  expect(styles.length, 'the styles were found').toBeGreaterThan(20)
})

test('a look’s faces come in every weight the app asks for, so the browser never thickens one by itself, and each has its licence', () => {
  const faces = [...readFileSync('public/fonts/fonts.css', 'utf8').matchAll(/@font-face \{([^}]*)\}/g)].map((m) => {
    const of = (k: string) => new RegExp(`${k}:\\s*([^;]+);`).exec(m[1])![1].trim()
    const [from, to = from] = of('font-weight').split(' ').map(Number)
    return { family: of('font-family').replaceAll("'", ''), italic: of('font-style') === 'italic', from, to, file: /url\(([^)]+)\)/.exec(m[1])![1], range: of('unicode-range') }
  })
  const own = faces.filter((f) => f.file.startsWith('looks/'))
  expect(own.length).toBeGreaterThan(8)
  const lacks: string[] = []
  for (const f of own)
    for (const weight of [400, 500, 600, 700])
      if (!own.some((g) => g.family === f.family && g.italic === f.italic && g.range === f.range && g.from <= weight && weight <= g.to)) lacks.push(`${f.family}${f.italic ? ' italic' : ''} ${weight} (${f.file})`)
  expect(lacks).toEqual([])
  // Every file is there and used, and every family's licence is beside it under its own name (the Licences page prints the name from the file's).
  const there = readdirSync('public/fonts/looks')
  expect(there.filter((f) => f.endsWith('.woff2')).sort()).toEqual([...new Set(own.map((f) => f.file.replace('looks/', '')))].sort())
  for (const family of new Set(own.map((f) => f.family).filter((f) => f !== 'Marcellus Figures'))) {
    const licence = `OFL-${family.replaceAll(' ', '-')}.txt`
    expect(there, family).toContain(licence)
    expect(readFileSync(`public/fonts/looks/${licence}`, 'utf8'), licence).toMatch(/SIL OPEN FONT LICENSE Version 1\.1/i)
  }
})

test('a text in letters the square’s face doesn’t have opens in line, in Illuminated too', async ({ page, world }) => {
  await setView(page, world, 'gm')
  const e = world.dump.entities.find((x) => x.type === 'location' && !x.template)!
  await page.goto('/')
  const was = await patchRecord(page, 'entities', e.id, { body: 'שלום לכל מי שבא אל הגשר.\n\nПривет.' })
  try {
    await look(page, 'illuminated')
    for (const body of ['שלום לכל מי שבא אל הגשר.', 'Привет всем, кто пришёл к мосту.']) {
      await page.goto('/')
      await patchRecord(page, 'entities', e.id, { body })
      await page.goto(`/w/${world.slug}/p/${e.id}`)
      const p = page.locator('.entity-prose .markdown > p').first()
      await expect(p).toHaveText(body)
      await expect(p).not.toHaveAttribute('data-initial', /./)
    }
  } finally {
    await page.goto('/')
    await putBack(page, 'entities', [[e.id, was]])
  }
})

test('the edges of what is pressed can be seen in every look (3 to 1), a warning wears the warning’s colour, and the line across a text is as thick as the browser’s own', async ({ page, world }) => {
  await page.goto(`/w/${world.slug}`)
  await page.locator('.app-shell').waitFor()
  await page.evaluate(() => {
    const box = document.createElement('div')
    box.id = 'edges'
    box.className = 'card'
    box.innerHTML = `<button class="danger">Delete</button><button class="vis-toggle gm">GM only</button><button class="vis-control gm">GM only</button><button class="vis-control some">Some</button><button class="vis-control players">Players</button>
      <button class="help-button">?</button><button class="look-card">Look</button><button class="asset-tile-open">Tile</button><button class="show-all-pics">All</button>
      <div class="version-grid"><button class="on"><span>Any</span><span class="muted">any one</span></button></div><p class="secret-names">Names</p><hr>`
    document.querySelector('main')!.append(box)
  })
  for (const { id } of LOOKS) {
    await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), id)
    await page.waitForTimeout(300)
    expect((await faintEdges(page)).filter((x) => x.includes('div#edges') || x.includes('div.card >')), id).toEqual([])
    expect((await faint(page)).filter((x) => x.includes('version-grid')), id).toEqual([])
    const got = await page.locator('#edges').evaluate((box) => {
      const probe = box.appendChild(document.createElement('i'))
      const colour = (v: string) => ((probe.style.color = v), getComputedStyle(probe).color)
      const hr = getComputedStyle(box.querySelector('hr')!)
      const out = [getComputedStyle(box.querySelector('.secret-names')!).borderLeftColor === colour('var(--warn)'), parseFloat(hr.borderTopWidth) + parseFloat(hr.borderBottomWidth)]
      probe.remove()
      return out
    })
    expect(got, id).toEqual([true, 2])
  }
})

test('printed from the browser’s own menu, no sheet has the top bar or the playing bar over its words', async ({ page, world }) => {
  await page.goto(`/w/${world.slug}/p/${world.page('Ferrow Gant').id}`)
  await page.locator('.topbar').waitFor()
  await page.evaluate(() => document.querySelector('.app-shell')!.insertAdjacentHTML('beforeend', '<div class="playing-dock">x</div><div class="table-prompts"><p>x</p></div><div class="undo-toast">x</div>'))
  await page.emulateMedia({ media: 'print' })
  const fixed = await page.evaluate(() => [...document.body.querySelectorAll('*')].filter((e) => getComputedStyle(e).position === 'fixed' && e.checkVisibility() && e.getBoundingClientRect().height > 0).map((e) => e.className))
  expect(fixed).toEqual([])
  await expect(page.locator('.topbar')).toBeHidden()
  await expect(page.locator('main h1').first()).toBeVisible()
})

test('names are whole, or end in “…”: a board’s on a tablet, a book’s on the front page, the names tool’s choices, a page opened lately', async ({ page, world }) => {
  await page.goto('/')
  const board = world.dump.boards[0] as unknown as Row
  const e = world.page('Ferrow Gant')
  const was = await patchRecord(page, 'boards', board.id, { name: 'Who burned the Lantern Tower?' })
  const wasPage = await patchRecord(page, 'entities', e.id, { name: 'Ferrow Gant, Keeper of the Long Wet Causeway and of its Seventh Lantern' })
  try {
    await page.setViewportSize({ width: 820, height: 1180 })
    for (const { id } of LOOKS) {
      await page.goto('/')
      await page.evaluate((t) => localStorage.setItem('theme', t), id)
      await page.reload()
      await page.locator('.book').first().waitFor()
      expect(await page.locator('.book').evaluateAll((all) => all.filter((b) => [...b.children].some((c) => c.getBoundingClientRect().bottom > b.getBoundingClientRect().bottom + 1)).map((b) => b.textContent)), id).toEqual([])
      await page.goto(`/w/${world.slug}/boards/${board.id}`)
      const name = page.locator('.board-page .title-input')
      await expect(name).toHaveValue('Who burned the Lantern Tower?')
      expect(await name.evaluate((i) => i.scrollWidth - i.clientWidth), id).toBeLessThanOrEqual(1)
    }
    await page.goto(`/w/${world.slug}/generators`)
    const cut = await page.locator('.name-generator select').evaluateAll((all) =>
      (all as HTMLSelectElement[]).flatMap((s) => {
        const c = document.createElement('canvas').getContext('2d')!
        const st = getComputedStyle(s)
        c.font = st.font
        const need = c.measureText(s.selectedOptions[0].text).width + parseFloat(st.paddingLeft) + parseFloat(st.paddingRight)
        return need > s.clientWidth + 1 ? [s.selectedOptions[0].text] : []
      }),
    )
    expect(cut).toEqual([])
    // A long name under Recently opened: the icon whole, the name in “…”, and all of it on hover.
    for (const width of [390, 820, 1366]) {
      await page.setViewportSize({ width, height: 900 })
      await page.goto(`/w/${world.slug}/p/${e.id}`)
      await expect.poll(() => page.evaluate((id) => localStorage.getItem(`atlas.recentPages.${id}`) ?? '', world.id)).toContain(e.id)
      await page.goto(`/w/${world.slug}`)
      const link = page.locator('.recently-opened a').filter({ hasText: 'Ferrow Gant' }).first()
      await expect(link).toBeVisible()
      const got = await link.evaluate((a) => {
        const n = a.querySelector<HTMLElement>(':scope > span:last-child')!
        return { ends: getComputedStyle(n).textOverflow, cut: n.scrollWidth > n.clientWidth, inside: n.getBoundingClientRect().right <= a.getBoundingClientRect().right + 1, whole: n.title }
      })
      expect(got, `${width} px`).toEqual({ ends: 'ellipsis', cut: true, inside: true, whole: 'Ferrow Gant, Keeper of the Long Wet Causeway and of its Seventh Lantern' })
    }
  } finally {
    await page.goto('/')
    await page.evaluate(() => localStorage.removeItem('theme'))
    await putBack(page, 'boards', [[board.id, was]])
    await putBack(page, 'entities', [[e.id, wasPage]])
  }
})

test('Moonlit draws bold words inside slanted ones with a face of their own', async ({ page }) => {
  await look(page, 'moonlit')
  await page.goto('/')
  const got = await page.evaluate(async () => (await document.fonts.load('italic 700 16px Spectral', 'abc')).map((f) => [f.style, f.weight, f.status]))
  expect(got).toEqual([['italic', '500 700', 'loaded']])
})
