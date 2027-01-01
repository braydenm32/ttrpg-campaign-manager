import { expect, test } from '@playwright/test'
import { appRoutes } from './lib/app-routes'
import { ROUTES } from './routes'
import { folded, pagesNamed, rankOf, readQuery } from '../src/finder'
import { AREAS, CONTEXTUAL, labelOf, locate, MORE_GROUPS, navPatterns, navPlaces, PHONE_BAR, phoneTopTabs, PLAN_FIRST, PLAYER_MORE_GROUPS, TOOLS, toolPlace, whereFor, type LocateHelp, type NavFacts, type Viewer } from '../src/nav'
import { sectionType } from '../src/paths'
import { screenCards, screenOf, screensFor, toolEntries } from '../src/toolScreens'
import { findSettings } from '../src/settingsIndex'

/**
 * The menus in src/nav.ts, checked without a browser: every address in App.tsx has a home in them
 * (an area's tab, a More item, or a "contextual" entry that says where it's reached from instead),
 * each address lights the right area and tab, and nothing in a player's menus leads to a GM tool.
 */

/** Whether a menu address (like /w/:worldId/npcs) is an instance of a route pattern (like /w/:worldId/:section). */
function fits(menu: string, route: string) {
  const a = menu.split('/')
  const b = route.split('/')
  if (b.at(-1) === '*') return a.length >= b.length - 1 && b.slice(0, -1).every((s, i) => s.startsWith(':') || s === a[i])
  return a.length === b.length && b.every((s, i) => (s.startsWith(':') ? !!a[i] : s === a[i]))
}

test('no orphans: every route in App.tsx is an area tab, a More item or a contextual address in src/nav.ts', () => {
  const menus = navPatterns()
  const contextual = CONTEXTUAL.map((c) => c.path)
  const routes = appRoutes()
  expect(routes.length, 'found no routes in src/App.tsx: has the file moved?').toBeGreaterThan(10)
  const orphans = routes.filter((r) => !contextual.includes(r) && !menus.some((m) => fits(m, r)))
  expect(orphans, 'Routes with no home in src/nav.ts: add each to an area, the More page, or CONTEXTUAL').toEqual([])
  // Each screen should be in a menu, not only contextual, unless it's a page (/p/) or a list of one type.
  const screens = ROUTES.filter((r) => r.kind === 'screen').map((r) => r.path)
  expect(screens.length).toBeGreaterThan(20)
  const unlisted = screens.filter((r) => !menus.some((m) => fits(m, r)) && !contextual.includes(r))
  expect(unlisted).toEqual([])
  // And a contextual address must still be a real route.
  expect(contextual.filter((c) => !routes.includes(c)), 'CONTEXTUAL lists an address App.tsx no longer has').toEqual([])
})

const W = '/w/vael-ardith'
const types: Record<string, string> = { ford: 'location', gerda: 'npc', varra: 'pc', lantern: 'faction', vesh: 'lore', tharos: 'deity', wagon: 'quest', drowned: 'quest', sayings: 'table', jars: 'item', guide: 'custom' }
const help = (viewer: Viewer, played = false): LocateHelp => ({
  viewer,
  pageType: (p) => types[p] as never,
  sessionTab: () => (played ? 'notes' : 'prep'),
})
const where = (url: string, h: LocateHelp) => {
  const [path, query = ''] = url.split('?')
  const spot = locate(path, query ? `?${query}` : '', h)
  return spot ? `${spot.area.id}${spot.tab ? `/${spot.tab.id}` : ''}` : undefined
}

test('each address lights the right area and tab, GM view', () => {
  const gm = help('gm')
  const cases: [string, string][] = [
    [W, 'desk/today'],
    [`${W}/questions`, 'desk/inbox'],
    [`${W}/session`, 'session'],
    [`${W}/s/1`, 'session/prepare'],
    [`${W}/s/1?tab=prep`, 'session/prepare'],
    [`${W}/s/1/lectern`, 'session/play'],
    [`${W}/s/1?tab=notes`, 'session/wrap'],
    [`${W}/s/1?tab=recap`, 'session/wrap'],
    [`${W}/s/1?end=1`, 'session/wrap'],
    [`${W}/c/1`, 'session/sessions'],
    [`${W}/loot`, 'campaign/loot'],
    [`${W}/reputation`, 'campaign/reputation'],
    [`${W}/maps`, 'atlas/maps'],
    [`${W}/maps/m`, 'atlas/maps'],
    [`${W}/maps/m/draw`, 'atlas/maps'],
    [`${W}/locations`, 'atlas/places'],
    [`${W}/p/ford`, 'atlas/places'],
    [`${W}/p/ford?edit=1`, 'atlas/places'],
    [`${W}/npcs`, 'atlas/people'],
    [`${W}/npc`, 'atlas/people'],
    [`${W}/type/npc`, 'atlas/people'],
    [`${W}/characters`, 'atlas/people'],
    [`${W}/p/varra`, 'atlas/people'],
    [`${W}/p/lantern`, 'atlas/factions'],
    [`${W}/p/tharos`, 'atlas/lore'],
    [`${W}/items`, 'atlas/everything'],
    [`${W}/p/guide`, 'atlas/everything'],
    [`${W}/other/ward-notes`, 'atlas/everything'],
    [`${W}/everything`, 'atlas/everything'],
    // Loose threads are quests now: the old board and list light Quests.
    [`${W}/threads`, 'campaign/quests'],
    [`${W}/loose-threads`, 'campaign/quests'],
    [`${W}/p/wagon`, 'campaign/quests'],
    [`${W}/quests`, 'campaign/quests'],
    [`${W}/p/drowned`, 'campaign/quests'],
    [`${W}/clocks`, 'campaign/clocks'],
    [`${W}/date`, 'history/date'],
    [`${W}/timeline`, 'history/timeline'],
    [`${W}/web`, 'history/web'],
    // Stories is an area of its own under History (22a), its one tab the area itself.
    [`${W}/stories`, 'stories/stories'],
    [`${W}/stories/st`, 'stories/stories'],
    [`${W}/more`, 'more/more'],
    [`${W}/handouts`, 'more/handouts'],
    [`${W}/sounds`, 'more/sounds'],
    [`${W}/safety`, 'more/safety'],
    [`${W}/scratchpad`, 'more/scratchpad'],
    [`${W}/generators`, 'more/generators'],
    [`${W}/tables`, 'more/generators'],
    [`${W}/p/sayings`, 'more/generators'],
    [`${W}/boards`, 'more/boards'],
    [`${W}/boards/b`, 'more/boards'],
    [`${W}/assets`, 'more/assets'],
    [`${W}/archivist?tab=check`, 'more/archivist'],
    [`${W}/settings`, 'more/settings'],
    [`${W}/settings?tab=players`, 'more/players'],
    [`${W}/settings?tab=data`, 'more/backups'],
  ]
  for (const [url, want] of cases) expect(where(url, gm), url).toBe(want)
  // The Chronicle is now part of Wrap up: its old address only redirects, so it lights nothing itself.
  expect(where(`${W}/chronicle`, gm)).toBeUndefined()
  // A session that has been played opens on its notes, so plain /s/<id> is Wrap up.
  expect(where(`${W}/s/1`, help('gm', true))).toBe('session/wrap')
})

test('each address lights the right area and tab, player view and wiki', () => {
  const player = help('player')
  const cases: [string, string | undefined][] = [
    [W, 'room/now'],
    [`${W}?tab=scene`, 'room/now'],
    [`${W}?tab=me`, 'room/me'],
    [`${W}?tab=party`, 'room/party'],
    [`${W}/loot`, 'room/party'],
    [`${W}/reputation`, 'room/party'],
    [`${W}?tab=journal`, 'room/journal'],
    // The Journal took the place of Leads and Notes: their old addresses light it.
    [`${W}?tab=leads`, 'room/journal'],
    [`${W}/threads`, 'room/journal'],
    [`${W}/clocks`, 'room/journal'],
    [`${W}/p/drowned`, 'room/journal'],
    [`${W}?tab=notes`, 'room/journal'],
    [`${W}/questions`, 'room/journal'],
    [`${W}/scratchpad`, 'room/journal'],
    [`${W}/handouts`, 'room/journal'],
    [`${W}/safety`, 'rules/rules'],
    [`${W}/maps/m`, 'world/maps'],
    [`${W}/p/ford`, 'world/places'],
    [`${W}/p/lantern`, 'world/people'],
    [`${W}/timeline`, 'world/timeline'],
    [`${W}/s/1`, 'world/timeline'],
    [`${W}/c/1`, 'world/timeline'],
    [`${W}/everything`, 'world/everything'],
    // Players keep Stories as a tab of The World.
    [`${W}/stories`, 'world/stories'],
    [`${W}/stories/st`, 'world/stories'],
    // A player has no More page (question 29); a reader's is below.
    [`${W}/more`, undefined],
    // Relationships and Date and time live under People and Timeline (18h).
    [`${W}/web`, 'world/people'],
    [`${W}/date`, 'world/timeline'],
    // GM tools have no place in a player's menus.
    [`${W}/generators`, undefined],
    [`${W}/settings`, undefined],
    [`${W}/s/1/lectern`, undefined],
  ]
  for (const [url, want] of cases) expect(where(url, player), url).toBe(want)
  const wiki = help('wiki')
  expect(where(W, wiki)).toBe('world/front')
  expect(where(`${W}/maps`, wiki)).toBe('world/maps')
  expect(where(`${W}/more`, wiki)).toBe('world/more')
  expect(where(`${W}/threads`, wiki)).toBe('world')
})

test('Stories is the GM’s own area under History (22a); a phone keeps it as the last tab of Story’s row', () => {
  const gm = AREAS.filter((a) => a.who.includes('gm')).map((a) => a.id)
  expect(gm).toEqual(['desk', 'session', 'atlas', 'campaign', 'history', 'stories', 'more'])
  const area = (id: string) => AREAS.find((a) => a.id === id)!
  expect(area('history').tabs.map((t) => t.label)).toEqual(['Timeline', 'Summary', 'Date and time', 'Relationships'])
  expect(area('stories').tabs.map((t) => t.id)).toEqual(['stories'])
  // The phone: one Story place for Campaign, History and Stories, its row of tabs ending with Stories.
  const story = PHONE_BAR.gm.find((b) => b.id === 'story')!
  expect([story.area, ...(story.also ?? [])]).toEqual(['campaign', 'history', 'stories'])
  expect(PHONE_BAR.gm).toHaveLength(5)
  const f: NavFacts = { worldId: 'w', viewer: 'gm' }
  const row = phoneTopTabs(area('stories'), f).map((t) => t.label)
  expect(row).toEqual(['Quests', 'Progress clocks', 'Reputation', 'Party loot', 'Timeline', 'Summary', 'Date and time', 'Relationships', 'Stories'])
  // The same row whichever of the three is open.
  for (const id of ['campaign', 'history']) expect(phoneTopTabs(area(id), f).map((t) => t.label)).toEqual(row)
  // A worldbuilding world: no Campaign tabs, History's then Stories, and Stories is no game tool.
  const b: NavFacts = { worldId: 'w', viewer: 'gm', building: true }
  expect(phoneTopTabs(area('history'), b).map((t) => labelOf(t, b))).toEqual(['Timeline', 'Calendar', 'Relationships', 'Stories'])
  // Search: one row for the story writer, found by the area's name too.
  const row2 = navPlaces(f).filter((p) => p.to === '/w/w/stories' && !p.where)
  expect(row2).toHaveLength(1)
  expect(row2[0]).toMatchObject({ title: 'Stories: the story writer' })
  expect(row2[0].names).toContain('Stories')
})

test('nothing in a player’s menus or search leads to a GM tool', () => {
  const gmOnly = ROUTES.filter((r) => r.who === 'gm').map((r) => r.path)
  for (const viewer of ['player', 'wiki'] as Viewer[]) {
    const tabs = [...AREAS.filter((a) => a.who.includes(viewer)).flatMap((a) => a.tabs), ...PLAYER_MORE_GROUPS.flatMap((g) => g.items)].filter((t) => t.who.includes(viewer))
    for (const t of tabs) {
      const to = t.to({ worldId: 'w', viewer, sessionId: 's', campaignId: 'c' })
      if (!to) continue
      const path = to.split('?')[0]
      expect(gmOnly.filter((r) => fits(path, r)), `${viewer}: ${t.label} goes to ${to}`).toEqual([])
    }
    const places = navPlaces({ worldId: 'w', viewer, sessionId: 's', campaignId: 'c' }).map((p) => p.title)
    // The GM's More items, apart from the ones players have too (handouts).
    const gmItems = MORE_GROUPS.flatMap((g) => g.items).filter((t) => !PLAYER_MORE_GROUPS.some((g) => g.items.some((x) => x.id === t.id)))
    for (const t of gmItems) expect(places, `${viewer} search offers ${t.label}`).not.toContain(t.label)
    for (const title of ['Play: the Lectern', 'Chronicle', 'Inbox', 'Prepare the session']) expect(places).not.toContain(title)
  }
  // Wiki readers have no table: no Table rules, Common Room or notes.
  const wiki = navPlaces({ worldId: 'w', viewer: 'wiki' }).map((p) => p.title)
  for (const title of ['Table rules', 'Now', 'Journal', 'Notes', 'Scratchpad']) expect(wiki).not.toContain(title)
})

test('search finds every area, tab and More item by name, and the old place names', () => {
  const gm = navPlaces({ worldId: 'w', viewer: 'gm', cloud: true, boards: 1, sessionId: 's', campaignId: 'c', sessionHome: '/w/w/s/s?tab=prep' })
  const titles = gm.map((p) => p.title)
  // An area that opens on one of its tabs is one row with both names (Atlas is Maps), so either counts.
  for (const a of AREAS.filter((a) => a.who.includes('gm'))) expect(gm.some((p) => p.title === a.label || p.names?.includes(a.label)), a.label).toBe(true)
  // No screen is listed twice under two names (Desk and Today were).
  const plain = gm.filter((p) => !p.where && !p.note).map((p) => p.to)
  expect(plain.length).toBe(new Set(plain).size)
  for (const t of MORE_GROUPS.flatMap((g) => g.items)) if (t.to({ worldId: 'w', viewer: 'gm' })) expect(titles).toContain(t.label)
  for (const title of ['Play: the Lectern', 'Wrap up the session', 'Inbox', 'Group notes', 'All sessions', 'Templates', 'Recently deleted']) expect(titles).toContain(title)
  // The names search used before the areas still find somewhere.
  for (const old of ['home', 'loose threads', 'generators and random tables', 'questions', 'campaigns'])
    expect(gm.some((p) => p.title.toLowerCase().includes(old) || p.words.includes(old)), old).toBe(true)
})

/** The GM in a world with a game in it, a session in hand and sync on: every tool has somewhere to go. */
const GM: NavFacts = { worldId: 'w', viewer: 'gm', cloud: true, boards: 1, sessionId: 's', campaignId: 'c', sessionHome: '/w/w/s/s?tab=prep' }

test('every Toolbox tile and every tool inside a screen goes to a real screen, never “Not found”', () => {
  // The catch-alls answer anything, with “Not found” or the shelf: they don't count as a screen.
  const routes = appRoutes().filter((r) => !r.endsWith('*'))
  const items = [...MORE_GROUPS.flatMap((g) => g.items), ...TOOLS.filter((t) => t.who.includes('gm'))]
  expect(items.length).toBeGreaterThan(80)
  for (const t of items) {
    const to = t.to(GM)
    if (!to) continue
    const path = to.split('?')[0]
    const answers = routes.filter((r) => fits(path, r))
    expect(answers, `${t.label} goes to ${to}, which no screen answers`).not.toEqual([])
    // A list named by its section word (/w/w/npcs): the word must be a kind of page, or the list says Not found (“people” was).
    if (answers.every((r) => r === '/w/:worldId/:section')) expect(sectionType(path.split('/')[3]), `${t.label} goes to ${to}`).toBeTruthy()
  }
})

test('the Toolbox’s cards (3c): every tool sits on its screen’s card, every screen of its own is a card or a tile, and nothing twice', () => {
  // Every tool the GM can have finds a card by where it lives: none falls to “Other screens”.
  for (const t of TOOLS.filter((x) => x.who.includes('gm'))) expect(screenOf(t.where, t.kit), `${t.label} (${t.where})`).not.toBe('other')
  for (const f of [GM, { worldId: 'w', viewer: 'gm', building: true, sessionHome: '/w/w/session' } as NavFacts, { worldId: 'w', viewer: 'gm', campaignId: 'c', sessionHome: '/w/w/session' } as NavFacts]) {
    const all = toolEntries(f)
    const { cards, alone } = screenCards(f, all)
    const onCards = cards.flatMap((c) => c.tools)
    // Each tool inside a screen once, on a card; each More item once, as a card's own screen, a link on the kit or a tile.
    expect(onCards.filter((e) => e.where).map((e) => e.key).sort()).toEqual(all.filter((e) => e.where).map((e) => e.key).sort())
    const items = [...cards.flatMap((c) => (c.entry ? [c.entry.key] : [])), ...onCards.filter((e) => !e.where).map((e) => e.key), ...alone.map((e) => e.key)]
    expect(items.sort()).toEqual(all.filter((e) => !e.where).map((e) => e.key).sort())
    expect(cards.map((c) => c.id)).not.toContain('other')
    // A card is there only with a tool on it, in this world's order, and every card but the kit (a shelf of screens) can be opened.
    for (const c of cards) {
      expect(c.tools.length, c.id).toBeGreaterThan(0)
      if (c.id === 'kit') expect(c.to, c.id).toBeUndefined()
      else expect(c.to, c.id).toBeTruthy()
    }
    const screens = screensFor(f)
    const order = cards.map((c) => screens.findIndex((s) => s.id === c.id))
    expect(order).toEqual([...order].sort((a, b) => a - b))
  }
  // A world with a game, a session in hand: the Lectern first, the Worldbuilding kit after A page (24a: Generators and Look it up are on it).
  const { cards } = screenCards(GM, toolEntries(GM))
  expect(cards.map((c) => c.id)).toEqual(['lectern', 'map', 'session', 'page', 'kit', 'settings', 'lists', 'stories', 'date', 'handouts', 'screen'])
  expect(cards.find((c) => c.id === 'map')).toMatchObject({ open: 'Open Maps', to: '/w/w/maps' })
  expect(cards.find((c) => c.id === 'lists')).toMatchObject({ open: 'Open People', to: '/w/w/npcs' })
  expect(cards.find((c) => c.id === 'lectern')).toMatchObject({ label: 'The Lectern', to: '/w/w/s/s/lectern' })
  // A world with no game has no Lectern, session, handouts or table screen card, its calendar is called so, and the kit comes first.
  const building: NavFacts = { worldId: 'w', viewer: 'gm', building: true, sessionHome: '/w/w/session' }
  const quiet = screenCards(building, toolEntries(building)).cards
  for (const id of ['lectern', 'session', 'handouts', 'screen']) expect(quiet.map((c) => c.id)).not.toContain(id)
  expect(quiet[0].id).toBe('kit')
  expect(quiet[0].blurb).toMatch(/^Making things for your world/)
  expect(quiet.find((c) => c.id === 'date')!.label).toBe('Calendar')
  // Before the first session the Lectern's card opens where one is planned, as their tools do.
  const none: NavFacts = { worldId: 'w', viewer: 'gm', campaignId: 'c', sessionHome: '/w/w/session' }
  const first = screenCards(none, toolEntries(none)).cards.find((c) => c.id === 'lectern')!
  expect(first.to).toBe('/w/w/session')
  expect(first.tools.every((e) => e.planFirst)).toBe(true)
})

test('the Worldbuilding kit (24a): the making tools on one card, each listed once', () => {
  const kitOf = (f: NavFacts) => screenCards(f, toolEntries(f)).cards
  const cards = kitOf(GM)
  const kit = cards.find((c) => c.id === 'kit')!
  expect(kit.label).toBe('Worldbuilding kit')
  const ids = kit.tools.map((e) => e.item.id)
  // Its screens first, then what is inside them, a page's Dress and coat of arms, and the ready-made kinds.
  expect(ids.slice(0, 3)).toEqual(['generators', 'lookup', 'archivist'])
  for (const id of ['tavernmenu', 'names', 'treasure', 'dungeon', 'references', 'beastlore', 'realobject', 'fashionsearch', 'beastkind', 'dress', 'arms', 'familykind']) expect(ids, id).toContain(id)
  // Moved, not copied: the page and settings cards no longer list them.
  const on = (id: string) => cards.find((c) => c.id === id)!.tools.map((e) => e.item.id)
  for (const id of ['dress', 'arms']) expect(on('page')).not.toContain(id)
  expect(on('settings')).not.toContain('familykind')
  expect(on('settings')).toContain('kinds')
  // The Workshop group is called the kit too (“Find a tool” reads it), and with AI tools hidden the Archivist is off it.
  expect(MORE_GROUPS.find((g) => g.id === 'workshop')!.label).toBe('Worldbuilding kit')
  expect(kitOf({ ...GM, noAi: true }).find((c) => c.id === 'kit')!.tools.map((e) => e.item.id)).not.toContain('archivist')
})

test('before the first session the table tools are still listed, saying “Plan a session first” and going where one is planned; not in a worldbuilding world', () => {
  const none: NavFacts = { worldId: 'w', viewer: 'gm', campaignId: 'c', sessionHome: '/w/w/session' }
  const session = TOOLS.filter((t) => t.session)
  // The whole “At the Lectern” group, and the session's own tools (NEW-3 counted 19 missing).
  expect(session.length).toBeGreaterThanOrEqual(19)
  for (const t of session) {
    if (t.when && !t.when(none)) continue
    expect(toolPlace(t, none), t.label).toEqual({ to: '/w/w/session', planFirst: true })
    // Once there is a session, the tool goes to it as before.
    expect(toolPlace(t, GM).planFirst, t.label).toBeUndefined()
    expect(toolPlace(t, GM).to, t.label).toBe(t.to(GM))
  }
  // Search finds them too, saying so.
  const places = navPlaces(none)
  for (const label of ['Dice', 'Initiative', 'Scene art', 'Cards and omens', 'Who’s speaking']) {
    const p = places.find((x) => x.title === label)
    expect(p, label).toBeTruthy()
    expect(p!.planFirst, label).toBe(true)
    expect(p!.to, label).toBe('/w/w/session')
  }
  expect(PLAN_FIRST).toBe('Plan a session first')
  // Sessions there, none in hand (every campaign paused or finished): not “plan a session first”.
  const paused: NavFacts = { ...none, anySession: true }
  for (const t of session) expect(toolPlace(t, paused).planFirst, t.label).toBeUndefined()
  // A worldbuilding world keeps its game tools out of sight, sessions or not.
  const building: NavFacts = { worldId: 'w', viewer: 'gm', building: true, sessionHome: '/w/w/session' }
  for (const t of session) expect(toolPlace(t, building).planFirst, t.label).toBeUndefined()
  const quiet = navPlaces(building).map((p) => p.title)
  for (const label of ['Dice', 'Initiative', 'Scene art', 'Cards and omens', 'Who’s speaking']) expect(quiet, label).not.toContain(label)
  // Players are never offered the GM's.
  for (const t of session) expect(toolPlace(t, { ...none, viewer: 'player' }), t.label).toEqual({})
})

test('a world with its game tools switched off is offered none of the table’s tools, even with sessions of its own (WORLDBUILDING-1)', () => {
  // Every tool that needs a session, or lives at the Lectern, in a session or on Show players, is a game tool and says so.
  for (const t of TOOLS) if (t.session || /^(the Lectern|Session|Show players)/.test(t.where)) expect(t.game, `${t.id} needs game: true in src/nav.ts`).toBe(true)
  // Game tools off in a world that has had a campaign: a session is in hand, and shared or not nothing leads to it.
  const off: NavFacts = { worldId: 'w', viewer: 'gm', building: true, campaignId: 'c', sessionId: 's', anySession: true, sessionHome: '/w/w/session', cloud: true }
  const atTable = navPlaces(off).filter((p) => /\/(lectern|session|handouts|s\/)/.test(p.to))
  expect(atTable.map((p) => p.title)).toEqual([])
  const cards = screenCards(off, toolEntries(off)).cards.map((c) => c.id)
  for (const id of ['lectern', 'session', 'handouts', 'screen']) expect(cards).not.toContain(id)
  for (const t of TOOLS.filter((x) => x.session)) expect(toolPlace(t, off), t.label).toEqual({})
})

test('a map’s tools say where they are on a laptop (a button along the top) and on a phone (“All tools”)', () => {
  const onMap = TOOLS.filter((t) => t.where.startsWith('Maps'))
  expect(onMap.length).toBeGreaterThan(10)
  // A laptop's map has no button called Tools (MAP-6).
  for (const t of onMap) expect(t.where, t.label).not.toMatch(/Tools ›/)
  // The ones that are behind “All tools” on a phone say so there.
  // On a laptop the GM's toolbar shows Build or Play (11c), so the tools of one side say which; a phone has no sides.
  for (const id of ['hexcrawl', 'roads', 'light', 'tokens', 'partyview', 'drawing', 'partymarker', 'drawon', 'fog', 'maptime', 'showmap', 'printmap', 'ruler']) {
    const t = TOOLS.find((x) => x.id === id)!
    expect(t.wherePhone, id).toMatch(/› All tools ›/)
    expect(t.wherePhone, id).not.toMatch(/› (Build|Play) ›/)
    expect(t.wherePhone!.replace(' › All tools', ''), id).toBe(t.where.replace(/ › (Build|Play)/, ''))
  }
  expect(TOOLS.find((t) => t.id === 'hexcrawl')!.where).toBe('Maps (open a map › Build › Map settings › Hexes)')
  expect(TOOLS.find((t) => t.id === 'tokens')!.where).toBe('Maps (open a map › Play › Tokens)')
  // Fog, how it lifts and the light are in What players see, on both sides (12b).
  expect(['fog', 'partyview', 'light'].map((id) => TOOLS.find((t) => t.id === id)!.where)).toEqual([
    'Maps (open a map › What players see)',
    'Maps (open a map › What players see › How it lifts)',
    'Maps (open a map › What players see › Light)',
  ])
  // A worldbuilding world's map has no Build | Play: its tools leave the side out.
  expect(whereFor(TOOLS.find((t) => t.id === 'roads')!.where, { building: true })).toBe('Maps (open a map › Line)')
  expect(whereFor(TOOLS.find((t) => t.id === 'roads')!.where, { building: false })).toBe('Maps (open a map › Build › Line)')
})

test('“Who’s speaking” points at Show players (14a); names and treasure land on their part of Generators', () => {
  expect(TOOLS.find((t) => t.id === 'speaking')!.to(GM)).toBe('/w/w/s/s/lectern?at=lectern-show')
  expect(TOOLS.find((t) => t.id === 'speaking')!.where).toMatch(/Show players/)
  const places = navPlaces(GM)
  expect(places.find((p) => p.title === 'Random names')!.to).toBe('/w/w/generators?at=names')
  expect(places.find((p) => p.title === 'Random treasure')!.to).toBe('/w/w/generators?at=treasure')
  // A tool that opens a window of its own does so from search too (the GM corner, on the table screen with touch on, DIR-8).
  expect(places.find((p) => p.title === 'GM corner (table screen with touch on)')!.external).toBe(true)
})

test('“Show players” names the panel and the GM’s screen of that name (23b); a map’s own button says what it sends', () => {
  const item = MORE_GROUPS.flatMap((g) => g.items).find((t) => t.id === 'handouts')!
  expect(item.label).toBe('Show players')
  expect(item.keywords).toMatch(/handouts/)
  expect(item.to(GM)).toBe('/w/w/handouts')
  // A wiki reader's list keeps its name.
  expect(PLAYER_MORE_GROUPS.flatMap((g) => g.items).find((t) => t.id === 'handouts')!.label).toBe('Handouts')
  expect(screenOf(TOOLS.find((t) => t.id === 'showhandouts')!.where)).toBe('handouts')
  expect(TOOLS.find((t) => t.id === 'showmap')!.where).toBe('Maps (open a map › Play › Show this map (live))')
  expect(navPlaces(GM).find((p) => p.title === 'Show players' && p.to === '/w/w/handouts')).toBeTruthy()
})

test('one Table screen (13c): it opens with touch on only while “Usable with a touchscreen” is ticked on this device; no Master screen of its own; found by its old name', () => {
  const items = MORE_GROUPS.flatMap((g) => g.items)
  expect(items.filter((t) => /screen/i.test(t.label)).map((t) => t.label)).toEqual(['Table screen'])
  const screen = items.find((t) => t.id === 'screen')!
  expect(screen.to(GM)).toBe('/screen/w')
  expect(screen.to({ ...GM, touch: true })).toBe('/master/w')
  const places = (f: NavFacts) => navPlaces(f).filter((p) => p.title === 'Table screen')
  expect(places(GM).map((p) => p.to)).toEqual(['/screen/w'])
  expect(places({ ...GM, touch: true }).map((p) => [p.to, p.external])).toEqual([['/master/w', true]])
  for (const words of ['master screen', 'touchscreen', 'usable with a touchscreen']) expect(places(GM)[0].words).toContain(words)
  // The GM corner always opens it with touch on.
  expect(TOOLS.find((t) => t.id === 'gmcorner')!.to(GM)).toBe('/master/w')
  // A worldbuilding world: neither.
  expect(places({ ...GM, building: true, touch: true })).toEqual([])
})

test('with two campaigns, the “All sessions” tab is the one whose page is open', () => {
  const tab = AREAS.flatMap((a) => a.tabs).find((t) => t.label === 'All sessions')!
  expect(tab.to({ worldId: 'w', viewer: 'gm', campaignId: 'a' })).toBe('/w/w/c/a')
  expect(tab.to({ worldId: 'w', viewer: 'gm', campaignId: 'a', pageCampaignId: 'b' })).toBe('/w/w/c/b')
})

test('the campaign tab is called by the campaign’s own name, and search answers “campaign” with it first (16a)', () => {
  const tab = AREAS.flatMap((a) => a.tabs).find((t) => t.id === 'sessions')!
  const campaigns = [
    { id: 'a', name: 'The Lantern Gutters' },
    { id: 'b', name: 'The Second Road' },
  ]
  const f: NavFacts = { worldId: 'w', viewer: 'gm', campaignId: 'a', campaigns }
  expect(labelOf(tab, f)).toBe('The Lantern Gutters')
  expect(labelOf(tab, { ...f, pageCampaignId: 'b' })).toBe('The Second Road')
  // No campaign known yet (or a blank name): its old name.
  expect(labelOf(tab, { worldId: 'w', viewer: 'gm', campaignId: 'a' })).toBe('All sessions')
  expect(labelOf(tab, { ...f, campaigns: [{ id: 'a', name: '  ' }] })).toBe('All sessions')
  const places = navPlaces(f)
  // One row for the campaign's page, found by its name, its old name and “Campaign” (a tool inside it, the keepsake, is a row of its own).
  const row = places.filter((p) => p.to === '/w/w/c/a' && !p.where)
  expect(row.length).toBe(1)
  expect(row[0].title).toBe('The Lantern Gutters')
  expect(row[0].names).toEqual(expect.arrayContaining(['All sessions', 'Campaign']))
  // The other campaign is still found by its own name.
  expect(places.some((p) => p.title === 'The Second Road' && p.to === '/w/w/c/b')).toBe(true)
  // Exactly “campaign”: the campaign's page comes before the Campaign area (Quests), as search sorts places in this order.
  const exact = places.filter((p) => [p.title, ...(p.names ?? [])].some((n) => n.toLowerCase() === 'campaign'))
  expect(exact[0].to).toBe('/w/w/c/a')
})

test('in a world with no game, search’s “Go to” calls World settings’ sharing section by its name there, Readers and sharing (6a)', () => {
  const building: NavFacts = { worldId: 'w', viewer: 'gm', building: true }
  const to = '/w/w/settings?tab=players'
  const there = navPlaces(building).filter((p) => p.to === to && !p.where)
  expect(there.map((p) => p.title)).toEqual(['Readers and sharing'])
  expect(there[0].names).toEqual(['Readers and sharing'])
  // Found by “readers” too, and by its old words.
  expect(there[0].words).toContain('readers')
  expect(there[0].words).toContain('players')
  // A world with a game keeps “Players and sharing”.
  const game = navPlaces({ worldId: 'w', viewer: 'gm' }).filter((p) => p.to === to && !p.where)
  expect(game.map((p) => p.title)).toEqual(['Players and sharing'])
})

test('Find a setting matches from the start of words, and offers the example’s reset only in an example (FRAME-7, FIRSTRUN-14)', () => {
  const ids = (q: string, opts?: { building?: boolean; example?: boolean }) => findSettings(q, opts).map((e) => e.id)
  // Letters inside a word don't count: “layers” is not Players, “ale” not Calendar, “gm” not the PIN's “pin”.
  expect(ids('layers')).toEqual([])
  expect(ids('ale')).not.toContain('calendar')
  expect(ids('date')).not.toContain('update-notes')
  // The start of a word does, every word typed.
  expect(ids('play')).toContain('invites')
  expect(ids('cal')).toContain('calendar')
  expect(ids('dark')).toContain('theme')
  expect(ids('game sys')).toEqual(['game-system'])
  // “Reset the example world” is on the page only in a copy of an example (never the small sample).
  expect(ids('reset')).not.toContain('example')
  expect(ids('reset', { example: true })).toContain('example')
  const sample: NavFacts = { worldId: 'w', viewer: 'gm', sessionHome: '/w/w/session' }
  expect(navPlaces(sample).map((p) => p.title)).not.toContain('Reset the example world')
  expect(navPlaces({ ...sample, example: true }).map((p) => p.title)).toContain('Reset the example world')
})

test('the one matcher (6a): a slip forgiven in a longer word, never the first letter; the thing named so first; settings kept elsewhere found too (FRAME-3, FRAME-7)', () => {
  const rank = (q: string, ...names: string[]) => rankOf(readQuery(q), names.map((n) => folded(n)))
  expect(rank('initative', 'Initiative')).toBeGreaterThan(0)
  expect(rank('calender', 'Calendar')).toBeGreaterThan(0)
  expect(rank('fogg', 'Fog of war')).toBeGreaterThan(0)
  // Never the first letter, never letters inside a word, and a word of four only one letter too many.
  expect(rank('layers', 'Players')).toBe(0)
  expect(rank('date', 'Data and backups')).toBe(0)
  expect(rank('ale', 'Calendar')).toBe(0)
  // Exact, then starts with it, then a word that starts with it, then a slip.
  expect(rank('cinderford', 'Cinderford')).toBeGreaterThan(rank('cinderford', 'Cinderford Rumours'))
  expect(rank('cinderford', 'Cinderford Rumours')).toBeGreaterThan(rank('cinderford', 'Old Cinderford'))
  expect(rank('cinderford', 'Old Cinderford')).toBeGreaterThan(rank('cinderfrod', 'Cinderford'))
  expect(pagesNamed('cinderford', [{ name: 'Dannic Rook' }, { name: 'Cinderford Rumours' }, { name: 'Cinderford' }]).map((p) => p.name)).toEqual(['Cinderford', 'Cinderford Rumours'])
  const ids = (q: string) => findSettings(q).map((e) => e.id)
  expect(ids('dark mode')[0]).toBe('theme')
  expect(ids('log in')[0]).toBe('account')
  expect(ids('coins')[0]).toBe('menu-coins')
  expect(ids('hold still')[0]).toBe('token-rules')
  expect(findSettings('price')[0].where).toMatch(/Generators/)
  expect(ids('tags')).toContain('tags')
})
