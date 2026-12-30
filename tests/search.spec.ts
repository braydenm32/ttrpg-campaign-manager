import { expect, here, open, test, type Device, type Page } from './fixtures'
import { getRecord, patchRecord, putBack, type Row } from './lib/records'
import type { World } from './lib/world'

/**
 * Search parity: the search box (Ctrl K / Cmd K, or the search button) finds everything it finds
 * today, and each result lands on the same address. The redesign must find at least all of this
 * (route map, section 4). On the laptop the box is opened with the keyboard; on the phone, with
 * the search button.
 */

/**
 * The "Go to" places search had before the areas (route map, section 4), now made from src/nav.ts.
 * Typing the old name still finds the place: [old name, what it's called now (GM), its address
 * inside the world, and for players what it's called and where it goes, or null if it's GM only].
 */
const PLACES: [string, string, string, [string, string] | null][] = [
  // The Desk and its Today tab are one screen, listed once (for players, the Common Room and Now).
  ['Home', 'Desk', '', ['Common Room', '']],
  ['Maps', 'Maps', '/maps', ['Maps', '/maps']],
  ['Timeline', 'Timeline', '/timeline', ['Timeline', '/timeline']],
  ['Relationships', 'Relationships', '/web', ['Relationships', '/web']],
  ['Loose threads', 'Quests', '/quests', ['Journal', '?tab=journal']],
  ['Clocks', 'Progress clocks', '/clocks', ['Journal', '?tab=journal']],
  ['Party loot', 'Party loot', '/loot', ['Party', '?tab=party']],
  // The GM's Handouts is the Show players screen now (23b), its list still called Handouts; players find
  // handouts in the Journal (a wiki reader gets Handouts once the GM has shown something).
  ['Handouts', 'Show players', '/handouts', null],
  ['Safety tools', 'Table rules', '/safety', ['Table rules', '/safety']],
  ['Soundboard', 'Soundboard', '/sounds', null],
  ['The Archivist', 'The Archivist', '/archivist', null],
  ['Generators and random tables', 'Generators and tables', '/generators', null],
  // Corkboards are retired; a world that still has some (the tests add one) finds them as Old corkboards.
  ['Corkboards', 'Old corkboards', '/boards', null],
  ['Files', 'Files', '/assets', null],
  ['World settings', 'World settings', '/settings', null],
]

/** Places search couldn't find before the areas: [what you type, the result, its address inside the world]. GM only. */
const NEW_PLACES: [string, string, string | RegExp][] = [
  ['Lectern', 'Play: the Lectern', /^\/s\/[^/]+\/lectern$/],
  // The Chronicle is now “What changed” in each session's Wrap up.
  ['Chronicle', 'Wrap up the session', /^\/s\/[^/]+\?tab=notes$/],
  ['Questions', 'Inbox', '/questions'],
  // (The players' scratchpad is offered only with cloud sync on, like the More page: search follows each item's `when`.)
  // The campaign's page is the Session tab called by the campaign's own name (16a).
  ['Campaigns', 'The Lantern Gutters', /^\/c\/[^/]+$/],
  ['All sessions', 'The Lantern Gutters', /^\/c\/[^/]+$/],
  ['Templates', 'Templates', '/settings?at=templates'],
  ['Recently deleted', 'Recently deleted', '/settings?tab=data&at=deleted'],
  ['Random tables', 'Generators and tables', '/generators'],
]

async function openSearch(page: Page, device: Device) {
  if (device === 'phone') await page.getByRole('button', { name: 'Search' }).click()
  else await page.keyboard.press('Control+k')
  const box = page.getByRole('dialog', { name: 'Search' }).getByRole('textbox')
  await expect(box).toBeVisible()
  return box
}

/** The result whose title is exactly `title` (and, if given, whose note is `note`: "Go to", "Map"…). */
function result(page: Page, title: string | RegExp, note?: string) {
  const exact = typeof title === 'string' ? new RegExp(`^\\s*${title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`) : title
  let hit = page
    .getByRole('dialog', { name: 'Search' })
    .locator('.search-results button')
    .filter({ has: page.locator('strong', { hasText: exact }) })
  if (note) hit = hit.filter({ has: page.locator('span', { hasText: new RegExp(`^${note}$`) }) })
  return hit.first()
}

async function find(page: Page, device: Device, world: World, query: string, title: string | RegExp, note?: string) {
  await open(page, `/w/${world.slug}`)
  const box = await openSearch(page, device)
  await box.fill(query)
  const hit = result(page, title, note)
  await expect(hit, `searching “${query}” should find “${title}”`).toBeVisible()
  return hit
}

test.describe('GM view', () => {
  for (const [old, title, path] of PLACES)
    test(`“Go to” ${old}`, async ({ page, world, device }) => {
      const hit = await find(page, device, world, old, title, 'Open')
      await hit.click()
      await expect.poll(() => here(page)).toBe(`/w/${world.slug}${path}`)
    })

  for (const [query, title, path] of NEW_PLACES)
    test(`“Go to” ${title} (new, “${query}”)`, async ({ page, world, device }) => {
      const hit = await find(page, device, world, query, title, 'Open')
      await hit.click()
      const at = (url: string) => url.replace(`/w/${world.slug}`, '')
      if (typeof path === 'string') await expect.poll(() => at(here(page))).toBe(path)
      else await expect.poll(() => at(here(page))).toMatch(path)
    })

  // December 2026: search knows the tools inside screens and every setting, each saying where it lives.
  const INSIDE: [string, string, string | RegExp][] = [
    ['hexcrawl', 'Hexcrawl', '/maps?for=hexcrawl'], // the Maps list then says to open a map (FRAME-17)
    ['scene art', 'Scene art', /^\/s\/[^/]+\/lectern\?at=lectern-show$/],
    ['dungeon', 'Dungeon and village generator', '/generators?at=sites'],
    ['dark', 'Dark or light look', '/settings?tab=device&at=theme'],
    ['discord', 'Discord posts', '/settings?tab=device&at=discord'],
    ['sign out', 'Your account', '/settings?tab=account&at=account'],
  ]
  for (const [query, title, path] of INSIDE)
    test(`“${query}” finds ${title}, inside a screen`, async ({ page, world, device }) => {
      const hit = await find(page, device, world, query, title, 'Go to .+')
      await hit.click()
      const at = (url: string) => url.replace(`/w/${world.slug}`, '')
      if (typeof path === 'string') await expect.poll(() => at(here(page))).toBe(path)
      else await expect.poll(() => at(here(page))).toMatch(path)
    })

  test('“who\'s” typed with a keyboard’s apostrophe finds Who’s speaking, which opens the Lectern at Show players and its faces, whatever the layout', async ({ page, world, device }) => {
    await open(page, `/w/${world.slug}`)
    // Show players is one of Talk's four panels (14a: the scene's faces are inside it).
    await page.evaluate(() => localStorage.setItem('lectern.layout', 'talk'))
    try {
      const box = await openSearch(page, device)
      await box.fill("who's speaking")
      const hit = result(page, 'Who’s speaking', 'Go to the Lectern › Show players \\(tap a face of the scene\\)')
      await expect(hit).toBeVisible()
      await hit.click()
      await expect.poll(() => here(page)).toMatch(new RegExp(`^/w/${world.slug}/s/[^/]+/lectern\\?at=lectern-show$`))
      await expect(page.locator('#lectern-show')).toBeInViewport()
      await expect(page.locator('#lectern-show .scene-faces')).toContainText('Who’s speaking: tap a face')
    } finally {
      await page.evaluate(() => localStorage.setItem('lectern.layout', 'all'))
    }
  })

  test('a hyphen is a space: “coat of arms maker” finds the Coat-of-arms maker', async ({ page, world, device }) => {
    await find(page, device, world, 'coat of arms maker', 'Coat-of-arms maker', 'Go to .+')
  })

  test('“campaign” puts the campaign’s own page first, by its name, and Enter goes there (16a)', async ({ page, world, device }) => {
    await open(page, `/w/${world.slug}`)
    const box = await openSearch(page, device)
    await box.fill('campaign')
    const results = page.getByRole('dialog', { name: 'Search' }).locator('.search-results button')
    await expect(results.first().locator('strong')).toHaveText('The Lantern Gutters')
    // Listed once, not again as a campaign of its own further down.
    await expect(results.filter({ has: page.locator('strong', { hasText: /^\s*The Lantern Gutters\s*$/ }) })).toHaveCount(1)
    await box.press('Enter')
    await expect.poll(() => here(page)).toMatch(new RegExp(`^/w/${world.slug}/c/[^/?]+$`))
  })

  test('“layers” puts Map layers first, and Enter goes there, not to the Player view (DIR-7)', async ({ page, world, device }) => {
    await open(page, `/w/${world.slug}`)
    const box = await openSearch(page, device)
    await box.fill('layers')
    const results = page.getByRole('dialog', { name: 'Search' }).locator('.search-results button')
    await expect(results.first().locator('strong')).toHaveText('Map layers')
    await expect(result(page, 'Player view')).toHaveCount(0)
    await box.press('Enter')
    await expect.poll(() => here(page)).toBe(`/w/${world.slug}/maps?for=layers`)
    await expect(page.getByText('Back to GM view')).toHaveCount(0)
  })

  test('“screen” and Enter never turns this window into the master screen; its GM corner opens in a window of its own (DIR-8); “master screen” and “touchscreen” find the one Table screen (13c)', async ({ page, world, device }) => {
    await open(page, `/w/${world.slug}`)
    let box = await openSearch(page, device)
    // Its old name typed in full: Enter still never takes this window there.
    await box.fill('master screen')
    await expect(result(page, 'GM corner (table screen with touch on)')).toBeVisible()
    await expect(result(page, 'Table screen')).toBeVisible()
    await box.press('Enter')
    await page.waitForTimeout(500)
    expect(here(page)).not.toMatch(/^\/master\//)
    await open(page, `/w/${world.slug}`)
    box = await openSearch(page, device)
    await box.fill('touchscreen')
    await expect(result(page, 'Table screen')).toBeVisible()
    await box.fill('master screen')
    // A window of its own (noopener, so it is the context's new page rather than this one's popup).
    const popup = page.context().waitForEvent('page')
    await result(page, 'GM corner (table screen with touch on)').click()
    const other = await popup
    await expect.poll(() => new URL(other.url()).pathname).toBe(`/master/${world.slug}`)
    await other.close()
    expect(here(page)).toBe(`/w/${world.slug}`)
  })

  for (const [query, title, part] of [['names', 'Random names', 'names'], ['treasure', 'Random treasure', 'treasure']])
    test(`“${query}” finds ${title}, which opens Generators at its part (MAKE-1)`, async ({ page, world, device }) => {
      await (await find(page, device, world, query, title, 'Go to Generators')).click()
      await expect.poll(() => here(page)).toBe(`/w/${world.slug}/generators?at=${part}`)
      await expect(page.locator(`#${part}`)).toBeInViewport()
    })

  test('“play” finds Play: the Lectern', async ({ page, world, device }) => {
    await (await find(page, device, world, 'play', 'Play: the Lectern', 'Open')).click()
    await expect.poll(() => here(page)).toMatch(new RegExp(`^/w/${world.slug}/s/[^/]+/lectern$`))
  })

  test('finds a campaign by name', async ({ page, world, device }) => {
    const c = world.dump.campaigns[0]
    await (await find(page, device, world, c.name, c.name, 'Open')).click()
    await expect.poll(() => here(page)).toBe(`/w/${world.slug}/c/${c.id}`)
  })

  test('finds a page and opens it', async ({ page, world, device }) => {
    await (await find(page, device, world, 'Ford Street', 'Ford Street')).click()
    await expect.poll(() => here(page)).toBe(`/w/${world.slug}/p/${world.pageSlug('Ford Street')}`)
    await expect(page.locator('main h1').first()).toContainText('Ford Street')
  })

  test('finds a GM-only page (marked GM only)', async ({ page, world, device }) => {
    const hit = await find(page, device, world, 'The Sleeper Below', 'The Sleeper Below')
    await expect(hit.getByLabel('GM only')).toBeVisible()
  })

  test('finds a session by “#1”', async ({ page, world, device }) => {
    const s = world.session(1)
    await (await find(page, device, world, '#1', `#1 ${s.title}`)).click()
    await expect.poll(() => here(page)).toBe(`/w/${world.slug}/s/${s.id}`)
  })

  test('finds a map', async ({ page, world, device }) => {
    await (await find(page, device, world, 'Cinderford', 'Cinderford', 'Map')).click()
    await expect.poll(() => here(page)).toBe(`/w/${world.slug}/maps/${world.map('Cinderford').id}`)
  })

  test('“new tavern” still offers a new shop, and “location” a new place, after the renames', async ({ page, world, device }) => {
    await find(page, device, world, 'new tavern', 'New shop')
    const box = page.getByRole('dialog', { name: 'Search' }).getByRole('textbox')
    await box.fill('location')
    await expect(result(page, 'New place')).toBeVisible()
    // In a world with a game in it an NPC is made by “New NPC” (“person” finds it too); a worldbuilding world says “New person”.
    await box.fill('person')
    await expect(result(page, 'New NPC')).toBeVisible()
    // Two letters of another word for it aren't enough: "in" isn't asking for an inn.
    await box.fill('in')
    await expect(page.getByRole('dialog', { name: 'Search' }).locator('.search-results')).toBeVisible()
    await expect(result(page, 'New shop')).toHaveCount(0)
  })

  test('“new npc” makes a new NPC page (and Cancel removes it again)', async ({ page, world, device }) => {
    await (await find(page, device, world, 'new npc', 'New NPC')).click()
    await expect.poll(() => here(page)).toMatch(new RegExp(`^/w/${world.slug}/p/[^/?]+\\?edit=1&new=1$`))
    await page.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect.poll(() => here(page)).toBe(`/w/${world.slug}/npcs`)
    await expect(page.getByText('New NPC', { exact: true })).toHaveCount(0)
  })

  test('Enter opens the top result; Escape closes', async ({ page, world, device }) => {
    await open(page, `/w/${world.slug}`)
    let box = await openSearch(page, device)
    await box.fill('Escape test')
    await box.press('Escape')
    await expect(page.getByRole('dialog', { name: 'Search' })).toHaveCount(0)
    box = await openSearch(page, device)
    await box.fill('Tharos')
    await expect(result(page, 'Tharos')).toBeVisible()
    await box.press('Enter')
    await expect.poll(() => here(page)).toBe(`/w/${world.slug}/p/${world.pageSlug('Tharos')}`)
  })
})

test.describe('keyboard shortcuts', () => {
  for (const keys of ['Control+k', 'Meta+k'])
    test(`${keys.replace('Control', 'Ctrl').replace('Meta', 'Cmd').replace('+k', ' K')} opens search on any world screen`, async ({ page, world, device }) => {
      test.skip(device === 'phone', 'no keyboard on a phone')
      for (const path of ['', '/maps', `/p/${world.pageSlug('Ford Street')}`, '/settings']) {
        await open(page, `/w/${world.slug}${path}`)
        await page.keyboard.press(keys)
        await expect(page.getByRole('dialog', { name: 'Search' }).getByRole('textbox')).toBeFocused()
        await page.keyboard.press('Escape')
      }
    })
})

test.describe('player view', () => {
  test.use({ view: 'player' })
  for (const [old, gmTitle, , players] of PLACES)
    test(`“Go to” ${old} ${players ? 'is offered' : 'is not offered'}`, async ({ page, world, device }) => {
      await open(page, `/w/${world.slug}`)
      const box = await openSearch(page, device)
      await box.fill(old)
      if (!players) {
        await expect(page.getByRole('dialog', { name: 'Search' }).locator('.search-results')).toBeVisible()
        await expect(result(page, gmTitle, 'Open')).toHaveCount(0)
        await expect(result(page, old, 'Open')).toHaveCount(0)
        return
      }
      await result(page, players[0], 'Open').click()
      const path = players[1]
      await expect.poll(() => here(page)).toBe(`/w/${world.slug}${path}`)
    })

  for (const [query, title] of NEW_PLACES.filter(([q]) => !['Scratchpad', 'Campaigns'].includes(q)))
    test(`“Go to” ${title} is not offered`, async ({ page, world, device }) => {
      await open(page, `/w/${world.slug}`)
      const box = await openSearch(page, device)
      await box.fill(query)
      await expect(page.getByRole('dialog', { name: 'Search' }).locator('.search-results')).toBeVisible()
      await expect(result(page, title, 'Open')).toHaveCount(0)
    })

  test('finds a revealed page, not a GM-only one, and offers no “New …”', async ({ page, world, device }) => {
    await open(page, `/w/${world.slug}`)
    const box = await openSearch(page, device)
    await box.fill('Ford Street')
    await expect(result(page, 'Ford Street')).toBeVisible()
    await box.fill('The Sleeper Below')
    await expect(page.getByRole('dialog', { name: 'Search' }).locator('.search-results')).toBeVisible()
    await expect(result(page, 'The Sleeper Below')).toHaveCount(0)
    await box.fill('new npc')
    await expect(page.getByRole('dialog', { name: 'Search' }).locator('.search-results')).toBeVisible()
    await expect(result(page, 'New NPC')).toHaveCount(0)
    // A lone “>” is no word to look for: it used to list any ten pages (FRAME-43).
    await box.fill('>')
    await page.waitForTimeout(500)
    await expect(page.getByRole('dialog', { name: 'Search' }).locator('.search-results button')).toHaveCount(0)
  })
})

test('the arrow keys keep the lit result in view, and Escape after Ctrl K gives the keyboard its place back (FRAME-11, POLISH-14)', async ({ page, world, device }) => {
  test.skip(device === 'phone', 'a keyboard’s')
  await open(page, `/w/${world.slug}/maps`)
  await page.keyboard.press('Control+k')
  const box = page.getByRole('dialog', { name: 'Search' })
  await box.getByRole('textbox', { name: 'Search' }).fill('map')
  for (let i = 0; i < 15; i++) await page.keyboard.press('ArrowDown')
  await expect(box.locator('li.active')).toBeInViewport({ ratio: 0.99 })
  await page.keyboard.press('Escape')
  await expect(box).toHaveCount(0)
  // Nothing had the focus before: it goes to the search button, not the page itself.
  await expect(page.locator('.search-button')).toBeFocused()
})

test.describe('the full pass (the owner’s 6a)', () => {
  /** The first line for what is typed. */
  const first = (page: Page) => page.getByRole('dialog', { name: 'Search' }).locator('.search-results button').first()

  // A slip of one letter, an everyday word, the party: each finds the thing (FRAME-3, 16e).
  const FOUND: [string, string][] = [
    ['fogg', 'Fog of war'],
    ['initative', 'Initiative'],
    ['dark mode', 'Dark or light look'],
    ['light mode', 'Dark or light look'],
    ['login', 'Your account'],
    ['transcribe', 'Transcripts'],
    ['journal', 'Wrap up the session'],
  ]
  for (const [query, title] of FOUND)
    test(`“${query}” finds ${title}`, async ({ page, world, device }) => {
      await find(page, device, world, query, title)
    })

  // The thing asked for comes first, not a neighbour (FRAME-4); the party comes before the NPCs.
  const FIRST: [string, string][] = [
    ['fight', 'Initiative'],
    ['encounter', 'Initiative'],
    ['export', 'Save the world as one web page'],
    ['undo', 'Undo a change'],
    ['party', 'Player characters'],
    ['player characters', 'Player characters'],
    ['pcs', 'Player characters'],
    ['Cinderford', 'Cinderford'],
  ]
  for (const [query, title] of FIRST)
    test(`“${query}” puts ${title} first`, async ({ page, world, device }) => {
      await open(page, `/w/${world.slug}`)
      const box = await openSearch(page, device)
      await box.fill(query)
      await expect(first(page).locator('strong')).toHaveText(new RegExp(`^\\s*${title}\\s*$`))
    })

  test('“player characters” and Enter open the list of player characters', async ({ page, world, device }) => {
    await open(page, `/w/${world.slug}`)
    const box = await openSearch(page, device)
    await box.fill('player characters')
    await expect(first(page).locator('strong')).toHaveText(/Player characters/)
    await box.press('Enter')
    await expect.poll(() => here(page)).toBe(`/w/${world.slug}/characters`)
  })

  test('“new map” says what it does and Enter does it: Maps with Draw a new map', async ({ page, world, device }) => {
    await open(page, `/w/${world.slug}`)
    const box = await openSearch(page, device)
    await box.fill('new map')
    await expect(first(page).locator('strong')).toHaveText(/Draw a new map/)
    await box.press('Enter')
    // Maps opens with its Draw a new map box up, and the address forgets ?new=draw so a reload doesn't open it again.
    await expect(page.getByRole('radiogroup', { name: 'Kind of map' })).toBeVisible()
    await expect.poll(() => here(page)).toBe(`/w/${world.slug}/maps`)
  })

  test('“start session” says it starts the session in hand, and Enter asks first in the Start playing box', async ({ page, world, device }) => {
    await open(page, `/w/${world.slug}`)
    const box = await openSearch(page, device)
    await box.fill('start session')
    await expect(first(page).locator('strong')).toHaveText(/^\s*(Start|Continue) playing #\d+/)
    const started = /Continue/.test(await first(page).locator('strong').innerText())
    await box.press('Enter')
    if (started) await expect.poll(() => here(page)).toMatch(/\/lectern$/)
    else {
      const ask = page.getByRole('dialog', { name: /^Start playing #\d+/ })
      await expect(ask).toBeVisible()
      await ask.getByRole('button', { name: 'Cancel' }).click()
      await expect(ask).toHaveCount(0)
    }
  })

  test('“player view” says it switches the view, and where to switch back (Enter no longer switches unsaid)', async ({ page, world, device }) => {
    await open(page, `/w/${world.slug}`)
    const box = await openSearch(page, device)
    await box.fill('player view')
    await expect(first(page).locator('strong')).toHaveText(/Switch to Player view/)
    await expect(first(page)).toContainText('Changes Viewing as to Player')
  })

  test('“new session” makes the next session, saying its number, and opens it at Prepare', async ({ page, world, device }) => {
    await open(page, `/w/${world.slug}`)
    const box = await openSearch(page, device)
    await box.fill('new session')
    await expect(first(page).locator('strong')).toHaveText(/Make the next session/)
    await expect(first(page)).toContainText(/Makes session #\d+ of /)
    await box.press('Enter')
    await expect.poll(() => here(page)).toMatch(new RegExp(`^/w/${world.slug}/s/[^/?]+\\?tab=prep$`))
    // The world is shared by the tests that follow: the new session goes again.
    const id = new URL(page.url()).pathname.split('/')[4]
    expect(await getRecord(page, 'sessions', id)).toBeTruthy()
    await putBack(page, 'sessions', [[id, null]])
  })

  test('in a world with game tools off, a game word says why nothing matches and what to do (FRAME-16)', async ({ page, world, device }) => {
    await open(page, `/w/${world.slug}`)
    const was = await patchRecord(page, 'worlds', world.id, { hideGame: true })
    try {
      await open(page, `/w/${world.slug}`)
      const box = await openSearch(page, device)
      await box.fill('fog')
      await expect(first(page).locator('strong')).toHaveText(/Fog of war is a game tool/)
      await expect(first(page)).toContainText('World settings › Features')
    } finally {
      await putBack(page, 'worlds', [[world.id, was]])
    }
  })

  test('in a world with no campaign, a game word leads to starting one, not to a switch that isn’t there (FRAME-14)', async ({ page, world, device }) => {
    await open(page, `/w/${world.slug}`)
    const id = 'search-no-campaign'
    await putBack(page, 'worlds', [[id, { ...world.world, id, name: 'Bare Marches', slug: 'bare-marches', gmScreen: undefined } as unknown as Row]])
    try {
      await open(page, `/w/${id}`)
      const box = await openSearch(page, device)
      await box.fill('fog')
      await expect(first(page).locator('strong')).toHaveText(/Fog of war is a game tool/)
      await expect(first(page)).toContainText('no campaign yet')
      await first(page).click()
      await expect(page.getByRole('dialog').getByText(/campaign/i).first()).toBeVisible()
    } finally {
      await putBack(page, 'worlds', [[id, null]])
    }
  })
})
