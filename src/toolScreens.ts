import { BookOpenText, CalendarBlank, FileText, Hammer, MapTrifold, PenNib, Play, SquaresFour, type Icon } from '@phosphor-icons/react'
import { AREAS, labelOf, moreFor, MORE_GROUPS, toolPlace, TOOLS, whereFor, type NavFacts, type NavTab, type NavTool } from './nav'

/**
 * What the Toolbox lists (src/toolbox.tsx draws it, src/pages/More.tsx lays it out), kept apart from
 * anything that draws so tests/nav.spec.ts can check it without a browser: every tool the GM has,
 * and the cards they sit on (the owner's 3c).
 */

export interface ToolEntry {
  key: string
  item: NavTab
  /** Its name in the Starred row and the sidebar, where that differs (NavTool.starLabel). */
  starLabel?: string
  to?: string
  /** For a tool inside another screen: that screen ("the Lectern (Show players)"). */
  where?: string
  /** The same in a phone's words, where the way there differs (a map's “All tools”). */
  wherePhone?: string
  /** It needs a session and the world has none yet: `to` is where one is planned, and the tile says so. */
  planFirst?: boolean
  /** Words “Find a tool” also reads: its More group, or for a tool inside a screen that screen's card. */
  group: string
  /** For a tool inside another screen: the card it sits on in the Toolbox (`screenOf`). */
  screen?: string
}

/**
 * The screens that have tools inside them, one card each in the Toolbox (the owner's 3c, 18
 * December 2026), in this order. A screen that is a More item (Look it up, World settings…) takes
 * its name, line, count and star from it (`item`); the rest are named here, and their Open button
 * goes where `opens` (a tab in src/nav.ts) goes, saying the tab's name where `named` (“Open Maps”).
 * A tool's card is worked out from where it lives (`screenOf`), so a new tool in TOOLS finds its
 * card by itself; tests/nav.spec.ts checks every tool has one.
 */
export interface ToolScreen {
  id: string
  item?: string
  label?: string
  icon?: Icon
  blurb?: string
  opens?: string
  named?: boolean
  /** Called by that tab's own name (Date and time is the Calendar in a world with no game). */
  tabName?: boolean
  /** Its line in a world with no game, where it differs. */
  buildBlurb?: string
  /**
   * A card that is no one screen but a shelf of them (the Worldbuilding kit): these More items are
   * links on it, each with its star, and it has no Open button of its own.
   */
  holds?: string[]
}
export const SCREENS: ToolScreen[] = [
  { id: 'lectern', label: 'The Lectern', icon: Play, blurb: 'Your screen while you run a session.', opens: 'play' },
  { id: 'map', label: 'A map', icon: MapTrifold, blurb: 'Open any map in Maps: these are in its tools.', opens: 'maps', named: true },
  { id: 'session', label: 'A session', icon: BookOpenText, blurb: 'Prepare, Wrap up and the campaign’s page.', opens: 'prepare' },
  { id: 'page', label: 'A page', icon: FileText, blurb: 'On any page of the world, or when you edit it.', opens: 'everything', named: true },
  {
    // The owner's 24a: the making tools under one name. Generators, Look it up and the Archivist are on it
    // as links, with what is inside the first two, a page's Dress and coat of arms, and the ready-made kinds.
    // First in a world with no game (screensFor).
    id: 'kit',
    label: 'Worldbuilding kit',
    icon: Hammer,
    blurb: 'Making things between sessions: random tables, look-ups, coats of arms and more.',
    buildBlurb: 'Making things for your world: random tables, look-ups, coats of arms and more.',
    holds: ['generators', 'lookup', 'archivist'],
  },
  { id: 'settings', item: 'settings' },
  { id: 'lists', label: 'Lists', icon: SquaresFour, blurb: 'On any list of pages: People, Places, Everything…', opens: 'people', named: true },
  { id: 'stories', label: 'Stories', icon: PenNib, blurb: 'The story writer.', opens: 'stories', tabName: true },
  { id: 'date', label: 'Date and time', icon: CalendarBlank, blurb: 'The world’s date, weather and in-game time.', opens: 'date', tabName: true },
  { id: 'handouts', item: 'handouts' },
  { id: 'screen', item: 'screen' },
]

/** The cards' order for this world: the Worldbuilding kit first in a world with no game (24a). */
export function screensFor(f: Pick<NavFacts, 'building'>) {
  return f.building ? [...SCREENS.filter((s) => s.id === 'kit'), ...SCREENS.filter((s) => s.id !== 'kit')] : SCREENS
}

/** Where a tool no card fits would go (none does today: tests/nav.spec.ts). */
const OTHER: ToolScreen = { id: 'other', label: 'Other screens', icon: SquaresFour, blurb: 'Each one opens the screen that holds it.' }

/** The card a tool inside a screen sits on, from where it lives (the first that fits), or the Worldbuilding kit for one filed there (`kit`). */
export function screenOf(where: string, kit?: boolean) {
  if (kit) return 'kit'
  if (/^the Lectern|^every screen while/.test(where)) return 'lectern'
  if (/^Maps/.test(where)) return 'map'
  if (/^Session|^the campaign/.test(where)) return 'session'
  if (/^Look it up|^Generators/.test(where)) return 'kit'
  if (/^any list/.test(where)) return 'lists'
  if (/^Stories/.test(where)) return 'stories'
  if (/^Date and time/.test(where)) return 'date'
  if (/^Show players/.test(where)) return 'handouts'
  if (/^the table screen/.test(where)) return 'screen'
  if (/World settings/.test(where)) return 'settings'
  if (/page/.test(where)) return 'page'
  return 'other'
}

/** A card's name for “Find a tool”, before the world is known (a More item's own label). */
const screenWords = (id: string) => {
  const s = SCREENS.find((x) => x.id === id)
  return s?.label ?? MORE_GROUPS.flatMap((g) => g.items).find((t) => t.id === s?.item)?.label ?? OTHER.label!
}

/** The tool by the name this world calls it (“Edit the calendar” in a world with no game, FRAME-16). */
const called = <T extends NavTab>(t: T, f: NavFacts): T => (labelOf(t, f) === t.label ? t : { ...t, label: labelOf(t, f) })

/** A tool inside another screen as the Toolbox lists it, if the GM has it now (one that needs a session waits for the first with “Plan a session first”). */
export function insideEntry(t: NavTool, f: NavFacts): ToolEntry | undefined {
  const at = toolPlace(t, f)
  const screen = screenOf(t.where, t.kit)
  return at.to ? { key: `t:${t.id}`, item: called(t, f), starLabel: t.starLabel, to: at.to, where: whereFor(t.where, f), wherePhone: t.wherePhone, planFirst: at.planFirst, group: screenWords(screen), screen } : undefined
}

/** Every tool the GM has right now, the More groups first and then the tools inside screens. */
export function toolEntries(f: NavFacts): ToolEntry[] {
  const out: ToolEntry[] = []
  for (const g of moreFor(f)) for (const t of g.items) out.push({ key: `m:${t.id}`, item: called(t, f), to: t.to(f), group: g.label })
  const inside: ToolEntry[] = TOOLS.map((t) => insideEntry(t, f)).filter((e): e is ToolEntry => !!e)
  const screens = screensFor(f)
  const order = (e: ToolEntry) => (e.screen === 'other' ? screens.length : screens.findIndex((s) => s.id === e.screen))
  inside.sort((a, b) => order(a) - order(b))
  return [...out, ...inside]
}

/** One card of the Toolbox: a screen, the More item it is (if it is one), its Open button and the tools inside it. */
export interface ScreenCard {
  id: string
  label: string
  icon: Icon
  blurb?: string
  /** The More item the screen is: its star, count and New badge. */
  entry?: ToolEntry
  /** The Open button's words and where it goes (none on the Worldbuilding kit, a shelf of screens). */
  open: string
  to?: string
  external?: boolean
  tools: ToolEntry[]
}

/**
 * The Toolbox's cards (3c): every screen with a tool of the GM's inside it, in `screensFor`'s order,
 * and the More items that are no card's screen, as plain tiles (“On their own”). The Worldbuilding
 * kit's own screens (`holds`) come first among its links.
 */
export function screenCards(f: NavFacts, all: ToolEntry[]): { cards: ScreenCard[]; alone: ToolEntry[] } {
  const items = all.filter((e) => !e.where)
  const cards: ScreenCard[] = []
  const held = new Set<string>()
  for (const s of [...screensFor(f), OTHER]) {
    const holds = (s.holds ?? []).map((id) => items.find((e) => e.item.id === id)).filter((e): e is ToolEntry => !!e)
    const tools = [...holds, ...all.filter((e) => e.where && e.screen === s.id)]
    if (!tools.length) continue
    for (const e of holds) held.add(e.key)
    const entry = s.item ? items.find((e) => e.item.id === s.item) : undefined
    const item = s.item ? MORE_GROUPS.flatMap((g) => g.items).find((t) => t.id === s.item) : undefined
    const tab = s.opens ? AREAS.flatMap((a) => a.tabs).find((t) => t.id === s.opens && t.who.includes('gm')) : undefined
    // The Lectern and a session before the first one is planned: Open goes where one is planned, as their tools do.
    const to = entry?.to ?? item?.to(f) ?? (tab && (tab.to(f) ?? (tools.some((e) => e.planFirst) ? f.sessionHome : undefined)))
    const label = item ? labelOf(item, f) : tab && s.tabName ? labelOf(tab, f) : s.label!
    cards.push({
      id: s.id,
      label,
      icon: item?.icon ?? s.icon ?? SquaresFour,
      blurb: item?.blurb ?? ((f.building && s.buildBlurb) || s.blurb),
      entry,
      open: tab && s.named ? `Open ${labelOf(tab, f)}` : 'Open',
      to,
      external: item?.external,
      tools,
    })
  }
  const used = new Set(cards.map((c) => c.entry?.key))
  return { cards, alone: items.filter((e) => !used.has(e.key) && !held.has(e.key)) }
}

