import { expect, go, open, test, type Page } from './fixtures'
import { nameSpots } from '../src/printNameSpots'
import { TOOLS } from '../src/nav'

/**
 * The house style, on a laptop (and at a phone's width where it says so): every screen's heading has its
 * icon and one size, and its “+ New…” is the gold button at the top right (10.2a); every window ends with
 * Cancel, then the main button (10.3a); a page's More menu is a sheet on a phone, and a long Undo note keeps
 * its button under the words (10.5a); a wide map prints on its side, in the app's letters.
 */

test('every screen’s heading has its icon, and they are all one size', async ({ page, world }) => {
  test.slow()
  const w = `/w/${world.slug}`
  await open(page, w)
  const size = (l: ReturnType<Page['locator']>) => l.evaluate((el) => getComputedStyle(el).fontSize)
  const one = '28.5px'
  for (const url of ['/more', '/everything', '/summary', '/settings?tab=device', '/reputation', '/clocks', '/timeline', '/maps', '/generators', '/date', '/npcs', '/quests', `/s/${world.session(1).id}`]) {
    await go(page, w + url)
    const h1 = page.locator('main h1:visible').first()
    await h1.waitFor()
    // (asked again while the screen is still taking the place of its skeleton)
    await expect.poll(() => size(h1), { message: url }).toBe(one)
    // (a session's title is its number and name, typed in place, with its stage beside it)
    if (!url.startsWith('/s/')) await expect(h1.locator('svg:visible').first(), url).toBeVisible()
  }
  await go(page, `${w}/c/${world.dump.campaigns[0].id}`)
  await expect(page.locator('.title-with-icon svg').first()).toBeVisible()
  expect(await size(page.getByLabel('Campaign name'))).toBe(one)
})

test('a screen’s “+ New…” is the gold button at the top right', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  await open(page, w)
  for (const [url, name] of [['/timeline', '+ New event'], ['/timeline?view=list', '+ New event'], ['/clocks', '+ New clock'], [`/c/${world.dump.campaigns[0].id}`, '+ New session']]) {
    await go(page, w + url)
    const button = page.locator('.page-header').getByRole('button', { name, exact: true })
    await expect(button, url).toHaveClass(/primary/)
    const [b, h] = [(await button.boundingBox())!, (await page.locator('.page-header').boundingBox())!]
    expect(Math.abs(b.x + b.width - (h.x + h.width)), `${url}: at the right`).toBeLessThan(3)
  }
  // “+ New random table” has a button's letters, not its heading's.
  await go(page, `${w}/generators`)
  await expect(page.locator('#tables h2 button', { hasText: 'New' })).toHaveCount(0)
})

const lastTwo = (page: Page, row: string) => page.locator(row).locator('button').evaluateAll((all) => all.slice(-2).map((b) => b.textContent!.trim()))

test('Merge, Something happened and Coat of arms end with Cancel, then the main button', async ({ page, world }) => {
  await open(page, `/w/${world.slug}/p/${world.page('Ferrow Gant').id}`)
  for (const [line, row, main] of [[/Merge/, '.merge-go', 'Merge'], [/Something happened/, '.hap-go', 'Record it']] as const) {
    await page.locator('.page-more-toggle').click()
    await page.locator('.page-more').getByRole('button', { name: line }).click()
    await page.locator(row).waitFor()
    expect(await lastTwo(page, row)).toEqual(['Cancel', main])
    await page.locator(row).getByRole('button', { name: 'Cancel' }).click()
  }
  await page.locator('.page-more-toggle').click()
  await page.locator('.page-more').getByRole('button', { name: /Coat of arms/ }).click()
  await page.getByRole('button', { name: 'Make a coat of arms' }).click()
  await page.locator('.arms-foot').waitFor()
  expect(await lastTwo(page, '.arms-foot')).toEqual(['Cancel', 'Use these arms'])
})

test('on a phone, a page’s More menu is a sheet from the foot, over the bottom bar, that a tap outside or ✕ closes (LOOK-26)', async ({ page, world }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page, `/w/${world.slug}/p/${world.page('Ferrow Gant').id}`)
  const sheet = page.locator('.page-more')
  await page.locator('.page-more-toggle').click()
  const box = (await sheet.boundingBox())!
  expect([box.x, box.width, Math.round(box.y + box.height)]).toEqual([0, 390, 844])
  expect(box.y).toBeGreaterThan(100)
  // The last line is on top of everything, the bottom bar too.
  const last = sheet.getByRole('button', { name: 'Delete' })
  await last.scrollIntoViewIfNeeded()
  expect(await last.evaluate((el) => { const r = el.getBoundingClientRect(); return el.contains(document.elementFromPoint(r.x + 30, r.y + r.height / 2)) })).toBe(true)
  await page.mouse.click(200, 60)
  await expect(sheet).toBeHidden()
  await page.locator('.page-more-toggle').click()
  await sheet.getByRole('button', { name: 'Close' }).click()
  await expect(sheet).toBeHidden()
  await expect(page.locator('.page-more-toggle')).toBeFocused()
})

test('on a phone, a long Undo note keeps its button under the words (LOOK-23)', async ({ page, world }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page, `/w/${world.slug}`)
  const shape = (words: string) =>
    page.evaluate((words) => {
      const box = document.createElement('div')
      box.className = `undo-toast${words.length > 48 ? ' long-action' : ''}`
      box.innerHTML = `<span>${words}</span><button class="undo-button">Undo</button><button class="ghost undo-close">✕</button>`
      document.querySelector('.app-shell')!.append(box)
      const [span, undo] = [box.children[0].getBoundingClientRect(), box.children[1].getBoundingClientRect()]
      const out = { under: undo.top >= span.bottom - 1, wide: span.width / box.clientWidth }
      box.remove()
      return out
    }, words)
  const long = await shape('#1 marked played. Next up: #2 The Assessor, with 15 unfound clues, 6 scenes and one fight.')
  expect(long.under).toBe(true)
  expect(long.wide).toBeGreaterThan(0.85)
  expect((await shape('“Ilse Marrow” deleted.')).under).toBe(false)
})

test('on an upright tablet a note with two buttons has room for its words (review of build 1, 6)', async ({ page, world }) => {
  await page.setViewportSize({ width: 820, height: 1180 })
  await open(page, `/w/${world.slug}`)
  const at = await page.evaluate(() => {
    const box = document.createElement('div')
    box.className = 'undo-toast long-action'
    box.innerHTML = '<span>“The Ashenreach” is on the players’ screens. It stays live: fog you clear or put back shows there at once.</span><button class="undo-button">Copy a link</button><button class="undo-button">Undo</button><button class="ghost undo-close">✕</button>'
    document.querySelector('.app-shell')!.append(box)
    const [b, s] = [box.getBoundingClientRect(), box.children[0].getBoundingClientRect()]
    box.remove()
    return { words: s.width, tall: b.height, in: b.left >= 0 && b.right <= innerWidth }
  })
  expect(at.in).toBe(true)
  expect(at.words).toBeGreaterThan(240)
  expect(at.tall).toBeLessThan(110)
})

test('no name on a printed map stands on another, and each keeps by its pin or has a line to it', async ({ page, world }) => {
  // The sum: five pins in a heap, one of them in the corner of the paper.
  const heap = ['Ninefingers Forge', 'Quist & Daughter, Surveyors', 'The Turncoat', 'The Baker’s Wife', 'The Salt Lake'].map((name, i) => ({ id: `n${i}`, name, x: 400 + i * 20, y: 300 + (i % 2) * 6, point: true }))
  const spots = nameSpots([...heap, { id: 'corner', name: 'The Far Corner', x: 6, y: 4, point: true }], 13, { width: 900, height: 600 })
  expect(spots.get('corner')!.y).toBeGreaterThan(4)
  for (const a of heap) for (const b of heap) if (a.id < b.id) {
    const [p, q] = [spots.get(a.id)!, spots.get(b.id)!]
    expect(Math.abs(p.y - q.y) >= 13 || Math.abs(p.x - q.x) >= ((a.name.length + b.name.length) * 13 * 0.5) / 2, `${a.name} / ${b.name}`).toBe(true)
  }
  // On paper: Cinderford, whose Ford Street was a heap of names.
  await open(page, `/w/${world.id}/print/m/${world.map('Cinderford').id}`)
  const names = page.locator('.print-map-names text')
  await expect(names.first()).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  const over = await names.evaluateAll((all) => {
    const boxes = all.map((t) => ({ t: t.textContent!, r: t.getBoundingClientRect() }))
    // (a line's box is taller than its letters: a third of a line may touch)
    return boxes.flatMap((a, i) => boxes.slice(i + 1).filter((b) => Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left) > 1 && Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top) > a.r.height / 3).map((b) => `${a.t} / ${b.t}`))
  })
  expect(over).toEqual([])
})

test('the browser’s own Print puts an ordinary page across the paper, upright or on its side, in every width of sidebar', async ({ page, world }) => {
  await open(page, `/w/${world.slug}/p/${world.pageSlug('Ostrakai')}`)
  await page.emulateMedia({ media: 'print' })
  const looks = () => page.evaluate(() => {
    const wide = (sel: string) => Math.round(document.querySelector(sel)!.getBoundingClientRect().width)
    return { content: wide('main.content'), words: wide('.entity-prose p'), bars: ['.sidebar', '.bottom-bar'].filter((s) => document.querySelector(s)?.checkVisibility()) }
  })
  // A4 upright, Letter without margins (where the sidebar is the narrow rail), either on its side.
  for (const width of [718, 816, 980, 1047]) {
    await page.setViewportSize({ width, height: 1000 })
    const seen = await looks()
    expect(seen.content, `${width} px of paper`).toBe(width)
    expect(seen.words, `${width} px of paper`).toBeGreaterThan(350)
    expect(seen.bars).toEqual([])
  }
})

test('a printed page is in the book’s letters; a wide map prints on its side, whole on one sheet (PAINT-9, MAPSBUILD-14)', async ({ page, world }) => {
  await open(page, `/w/${world.id}/print/e/${world.page('Ford Street').id}`)
  expect(await page.locator('.print-sheet p').first().evaluate((el) => getComputedStyle(el).fontFamily)).toContain('EB Garamond')
  await open(page, `/w/${world.id}/print/m/${world.map('Vael Ardith').id}`)
  await page.locator('.print-map-picture img').waitFor()
  expect(await page.locator('.print-map-names text').first().evaluate((el) => getComputedStyle(el).fontFamily)).toMatch(/Cinzel|EB Garamond/)
  const pdf = (await page.pdf({ preferCSSPageSize: true })).toString('latin1')
  const sheets = [...pdf.matchAll(/\/MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])])
  expect(sheets).toHaveLength(1)
  expect(sheets[0][0]).toBeGreaterThan(sheets[0][1])
})

test('the hourglass means the timeline and nothing else among the tools (PAINT-16)', () => {
  const icon = (id: string) => TOOLS.find((t) => t.id === id)!.icon
  const six = ['gametime', 'calendar', 'pagehistory', 'maptime', 'happened'].map(icon)
  expect(new Set(six).size).toBe(six.length)
  expect(six.map((i) => i.displayName ?? '')).not.toContain('HourglassIcon')
})
