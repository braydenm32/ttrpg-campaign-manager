import { expect, go, open, test, type Page } from './fixtures'

/**
 * Small things a last look at every screen put right (m-screens), so they stay right, on a laptop and a phone:
 * a menu over the world's picture is readable in every look, a tall window's buttons are always in view, a button is
 * as tall as the box beside it, an icon never touches its words, and with bigger words the bar's name stays in the bar.
 */
const LOOKS = ['candlelit', 'parchment', 'moonlit', 'greenwood', 'illuminated', 'contrast', 'contrast-light']
const wear = (page: Page, look: string) => page.evaluate((l) => void (document.documentElement.dataset.theme = l), look)
const larger = (page: Page) => page.evaluate(() => void (document.documentElement.dataset.text = 'larger'))
const box = async (l: import('@playwright/test').Locator) => (await l.boundingBox())!

/** How far the words stand out from the ground, 1 to 21 (both must be plain colours). */
const contrast = (page: Page, words: string, ground: string) =>
  page.evaluate(
    ([w, g]) => {
      const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
      const light = (colour: string) => {
        c.fillStyle = colour
        c.fillRect(0, 0, 1, 1)
        const [r, gr, b] = [...c.getImageData(0, 0, 1, 1).data].map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
        return 0.2126 * r + 0.7152 * gr + 0.0722 * b
      }
      const a = light(getComputedStyle(document.querySelector(w)!).color)
      const b = light(getComputedStyle(document.querySelector(g)!).backgroundColor)
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
    },
    [words, ground],
  )

test('the Desk’s New page menu can be read in every look', async ({ page, world, isMobile }) => {
  test.skip(isMobile, 'the phone has the + New button')
  await open(page, `/w/${world.slug}`)
  await page.getByRole('button', { name: 'New page', exact: true }).click()
  await expect(page.locator('.new-page-menu .menu button').first()).toBeVisible()
  for (const look of LOOKS) {
    await wear(page, look)
    await expect.poll(() => contrast(page, '.new-page-menu .menu button', '.new-page-menu .menu'), { message: look }).toBeGreaterThan(4.5)
  }
})

test('a window taller than the screen keeps its buttons in view', async ({ page }) => {
  await page.setViewportSize({ width: page.viewportSize()!.width, height: 560 })
  await open(page, '/')
  await page.getByRole('button', { name: 'Report a problem' }).click()
  await page.getByText('Everything that is sent').click()
  const window = page.locator('.modal')
  expect(await window.evaluate((e) => e.scrollHeight - e.clientHeight), 'the window is taller than the screen').toBeGreaterThan(20)
  await window.evaluate((e) => e.scrollTo(0, 0))
  await expect(window.getByRole('button', { name: 'Cancel' })).toBeInViewport({ ratio: 1 })
  // and the last words can still be scrolled clear of them
  await window.evaluate((e) => e.scrollTo(0, e.scrollHeight))
  const row = await box(window.locator('.row.end').last())
  const before = await window.locator('.row.end').last().evaluate((e) => e.previousElementSibling!.getBoundingClientRect().bottom)
  expect(before).toBeLessThanOrEqual(row.y + 1)
})

test('an icon keeps a little room from its words', async ({ page, world }) => {
  await open(page, `/w/${world.slug}/loose-threads`)
  const name = page.locator('.thread-name:has(svg)').first()
  await expect(name).toBeVisible()
  const gap = await name.evaluate((e) => {
    const icon = e.querySelector('svg')!
    const words = [...e.childNodes].find((n) => n.nodeType === 3 && n.nodeValue!.trim())!
    const r = document.createRange()
    r.setStart(words, words.nodeValue!.search(/\S/))
    r.setEnd(words, words.nodeValue!.search(/\S/) + 1)
    return r.getBoundingClientRect().left - icon.getBoundingClientRect().right
  })
  expect(gap).toBeGreaterThan(2)
})

test('with bigger words: boxes and buttons in a row are one height, and what is typed grows too', async ({ page, world }) => {
  await open(page, `/w/${world.slug}/loot`)
  await larger(page)
  const heights = await page.locator('.coin-line').first().locator('.coin-step, .coin-amount').evaluateAll((all) => all.map((e) => Math.round(e.getBoundingClientRect().height)))
  expect(Math.max(...heights) - Math.min(...heights), `the purse's row: ${heights}`).toBeLessThanOrEqual(1)
  expect(await page.getByPlaceholder(/An item/).evaluate((e) => parseFloat(getComputedStyle(e).fontSize))).toBeGreaterThan(17)
  await go(page, `/w/${world.slug}/generators`)
  await larger(page)
  const select = await box(page.locator('.name-generator select').first())
  const more = await box(page.locator('.name-generator .row > button').first())
  expect(Math.abs(select.height - more.height), `the list ${select.height}, its button ${more.height}`).toBeLessThanOrEqual(1)
})

test('with bigger words the bar’s name stays inside the bar', async ({ page, world }) => {
  await open(page, `/w/${world.slug}/generators`)
  await larger(page)
  const bar = await box(page.locator('.topbar'))
  for (const line of await page.locator('.topbar .world-tile :is(b, small)').all()) {
    if (!(await line.isVisible())) continue
    const b = await box(line)
    expect(b.y).toBeGreaterThanOrEqual(bar.y)
    expect(b.y + b.height).toBeLessThanOrEqual(bar.y + bar.height)
  }
})

test('the ring round a link in a switch is drawn inside it, whole', async ({ page, world, isMobile }) => {
  test.skip(isMobile, 'a phone has no Tab key')
  await open(page, `/w/${world.slug}/npcs?view=table`)
  const table = page.locator('.list-tools .segmented a').last()
  await page.keyboard.press('Tab')
  await table.focus()
  for (const look of LOOKS) {
    await wear(page, look)
    expect(await table.evaluate((e) => parseFloat(getComputedStyle(e).outlineOffset)), look).toBeLessThanOrEqual(-2)
  }
})

test('a tick with a whole sentence keeps its words inside its note', async ({ page, world }) => {
  await open(page, `/w/${world.slug}/s/${world.session(1).id}`)
  await page.getByRole('button', { name: /Reveal to players…/ }).first().click()
  // (the example's campaign may be shown already, so the note about a hidden one is put there with the same classes)
  await page.locator('.reveal-review').evaluate((e) => {
    const label = document.createElement('label')
    label.className = 'inline-check notice small tidy-try'
    label.innerHTML = '<input type="checkbox"> Reveal the campaign “The Lantern Gutters” too. It is still GM only, so without it players won’t see this session.'
    e.append(label)
  })
  const note = page.locator('.tidy-try')
  await expect(note).toBeVisible()
  expect(await note.evaluate((e) => {
    const words = document.createRange()
    words.selectNodeContents(e)
    const [w, n] = [words.getBoundingClientRect(), e.getBoundingClientRect()]
    return w.left >= n.left && w.right <= n.right + 1 && getComputedStyle(e).flexDirection === 'row'
  })).toBe(true)
})

test('“Something happened…” keeps its buttons in view', async ({ page, world, isMobile }) => {
  await open(page, `/w/${world.slug}/p/tibbet-marlowe`)
  await page.setViewportSize({ width: page.viewportSize()!.width, height: 560 })
  await page.locator('.page-actions').getByRole('button', { name: /More/ }).click()
  await page.getByRole('button', { name: 'Something happened…' }).click()
  const go = page.locator('.modal .hap-go')
  await expect(go.getByRole('button', { name: 'Cancel' })).toBeInViewport({ ratio: 1 })
  await expect(go).toHaveCSS('position', 'sticky')
  if (isMobile) expect((await box(go.getByRole('button', { name: 'Cancel' }))).height).toBeGreaterThanOrEqual(44)
})

test('on a narrow window with bigger words, Off and the link beside it never stand on each other', async ({ page, world, isMobile }) => {
  test.skip(isMobile, 'a phone has its own rows')
  await page.setViewportSize({ width: 820, height: 1000 })
  await open(page, `/w/${world.slug}/settings?tab=features`)
  await larger(page)
  await expect(page.locator('.feature-tools').first()).toBeVisible()
  const crossed = await page.locator('.feature-tools').evaluateAll((rows) =>
    rows.filter((r) => {
      const b = [...r.children].map((c) => c.getBoundingClientRect())
      return b.some((x, i) => b.some((y, k) => k > i && x.left < y.right - 1 && y.left < x.right - 1 && x.top < y.bottom - 1 && y.top < x.bottom - 1))
    }).length,
  )
  expect(crossed).toBe(0)
})

test('on a phone the timeline’s list has the date over the name, a reveal’s buttons stand full width with the main one last, and the page’s switch keeps one line', async ({ page, world, isMobile }) => {
  test.skip(!isMobile, 'a laptop has room beside')
  await open(page, `/w/${world.slug}/timeline`)
  await page.getByRole('button', { name: 'List', exact: true }).click()
  const event = page.locator('.timeline li').first()
  const [when, what] = [await box(event.locator('.when')), await box(event.locator('.what'))]
  expect(when.y + when.height).toBeLessThanOrEqual(what.y + 1)
  expect(what.width).toBeGreaterThan(220)

  await go(page, `/w/${world.slug}/p/why-is-dannics-wanted-poster-dated-after-his-death`)
  await page.locator('.vis-control').first().click()
  await expect(page.locator('.review-step-buttons')).toBeVisible()
  const buttons = await page.locator('.review-step-buttons > button').evaluateAll((all) => all.map((b) => ({ words: b.textContent!.trim(), ...b.getBoundingClientRect().toJSON() })))
  expect(buttons.map((b) => b.words)).toEqual(['Cancel', 'Reveal and show on their screens', 'Reveal to players'])
  expect(new Set(buttons.map((b) => Math.round(b.width))).size).toBe(1)
  expect(buttons[2].y).toBeGreaterThan(buttons[1].y)
  await page.getByRole('button', { name: 'Cancel' }).click()

  await go(page, `/w/${world.slug}/p/ada-pennock`)
  await page.locator('.page-actions').getByRole('button', { name: /Edit/ }).click()
  expect((await box(page.locator('.vis-choice').getByRole('button', { name: 'Players see it' }))).height).toBeLessThanOrEqual(48)
})

test('on a phone a map tool’s “?” stands beside its name in the sheet’s head', async ({ page, world, isMobile }) => {
  test.skip(!isMobile, 'a laptop has the bar over the map')
  await open(page, `/w/${world.slug}/maps/${world.map('Cinderford').id}`)
  await page.locator('.map-dock').getByText('Ruler', { exact: true }).click()
  const sheet = page.locator('.map-tool-sheet')
  const help = sheet.locator('.map-sheet-head .help-button')
  const [name, tip] = [await box(sheet.locator('.map-sheet-head strong')), await box(help)]
  expect(Math.abs(name.y + name.height / 2 - tip.y - tip.height / 2)).toBeLessThan(6)
  await expect(sheet.locator('.map-sheet-body .bar-name')).toBeHidden()
  // opening the tip doesn't fold the sheet
  await help.click()
  await expect(page.locator('.help-bubble')).toBeVisible()
  await expect(sheet).not.toHaveClass(/folded/)
})

test('the ages on the Line are written one way, and Peek is one word, lit while the copy is open', async ({ page, world }) => {
  await open(page, `/w/${world.slug}/timeline`)
  await page.getByRole('button', { name: 'Line', exact: true }).click()
  await expect(page.locator('.tl-band-name').first()).toBeVisible()
  const ways = await page.locator('.tl-band-name').evaluateAll((all) => [...new Set(all.map((e) => { const s = getComputedStyle(e); return `${s.fontFamily} ${s.fontWeight} ${s.textTransform}` }))])
  expect(ways).toHaveLength(1)
  expect(ways[0]).toContain('none')
  await go(page, `/w/${world.slug}/handouts`)
  const peek = page.locator('.tv-buttons').getByRole('button', { name: 'Peek', exact: true })
  const was = await peek.getAttribute('aria-pressed')
  await peek.click()
  await expect(peek).toHaveAttribute('aria-pressed', was === 'true' ? 'false' : 'true')
  if (was === 'true') await peek.click()
  await expect(peek).toHaveClass(/on/)
  // (the device remembers it, and the next test shares the device: left as it was)
  if (was !== 'true') await peek.click()
})
