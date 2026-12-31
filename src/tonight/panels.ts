import { useCallback, useState } from 'react'
import { folded, matches, pagesLike, rankOf, readQuery, RANK, type Folded } from '../finder'

/**
 * Tonight (the owner's 23a, answers 1a to 5b): which of the Lectern's panels open in a drawer from
 * its row of buttons and from More…, how the Find, roll or ask bar finds a panel or a page, and the
 * device's choice between Tonight and Every panel. Pure sums and one hook: nothing here reaches
 * players or the server.
 */

/** A panel Tonight can open in its drawer: the Lectern's own panel by its id (`PANEL_NAMES`). */
export interface TonightPanel {
  id: string
  /** What its button or More… line says. */
  label: string
  /** More words the bar finds it by. */
  words: string
}

/** The six buttons under the quick note (the seventh is More…). */
export const TONIGHT_BUTTONS: TonightPanel[] = [
  { id: 'show', label: 'Show players', words: 'curtain picture handout table screen tv scene art cards' },
  { id: 'dice', label: 'Dice', words: 'roll roller d20 saved rolls my rolls' },
  { id: 'party', label: 'The party', words: 'characters pcs inspiration ac who is here at the table tonight' },
  { id: 'loot', label: 'Party loot', words: 'loot treasure coin gold purse item give found' },
  { id: 'sound', label: 'Music', words: 'sound soundboard ambience syrinscape mood audio' },
  { id: 'datetime', label: 'Date and time', words: 'clock time of day calendar travel journey rest weather' },
]

/** Every other panel, by name, under More… (the Players’ Common Room only in a world with the cloud). */
export const TONIGHT_MORE: TonightPanel[] = [
  { id: 'present', label: 'In this scene', words: 'people npcs who is here speaking notes' },
  { id: 'initiative', label: 'Initiative', words: 'fight combat turn order encounter battle' },
  { id: 'prep', label: 'Clues and fights', words: 'plan secrets clues encounters fights' },
  { id: 'notes', label: 'What happened', words: 'notes session log' },
  { id: 'threads', label: 'Quests', words: 'hooks loose threads leads' },
  { id: 'callroll', label: 'Call for a roll', words: 'ask players check save perception' },
  { id: 'clocks', label: 'Progress clocks', words: 'clock progress countdown faction' },
  { id: 'timers', label: 'Timers', words: 'countdown minutes stopwatch' },
  { id: 'commonroom', label: 'Players’ Common Room', words: 'live share rolls players' },
  { id: 'recording', label: 'Recording', words: 'record microphone transcript audio' },
  { id: 'gmscreen', label: 'Bookmarks', words: 'kept pages gm screen reference' },
  { id: 'tables', label: 'Generators and tables', words: 'random name tavern npc improvise roll on a table' },
]

export const TONIGHT_PANELS: TonightPanel[] = [...TONIGHT_BUTTONS, ...TONIGHT_MORE]

/** The panel by its id (an old `?at=lectern-journey` is Date and time's Travel fold). */
export const tonightPanel = (id: string) => TONIGHT_PANELS.find((p) => p.id === (id === 'journey' ? 'datetime' : id))

/** The panels whose name or words the bar's text finds, best first (at most four). */
export function panelsFor(text: string, cloud: boolean): TonightPanel[] {
  const q = text.trim()
  if (!q || q.startsWith('>')) return []
  return TONIGHT_PANELS.filter((p) => (cloud || p.id !== 'commonroom') && matches(q, p.label, p.words)).slice(0, 4)
}

/** A page's names folded once, for the bar's page finding. */
interface Named<T> {
  p: T
  names: Folded[]
}
const prepared = new WeakMap<object, Named<unknown>[]>()

/**
 * Pages the bar's words name, with the app's one matcher (src/finder.ts, as search and the Lectern's
 * find box): the names are folded once per list of pages (kept in a WeakMap on the array, so the list
 * must not be changed in place), never on a key.
 */
export function pagesFor<T extends { name: string; aliases?: string[]; template?: boolean }>(text: string, pages: T[], most = 6): T[] {
  const query = readQuery(text)
  if (!query.q || text.trim().startsWith('>')) return []
  let ready = prepared.get(pages) as Named<T>[] | undefined
  if (!ready) {
    ready = pages.filter((p) => !p.template).map((p) => ({ p, names: [p.name, ...(p.aliases ?? [])].map((n) => folded(n)) }))
    prepared.set(pages, ready)
  }
  return ready
    .map(({ p, names }) => ({ p, rank: wholeWord(query.q, names) || rankOf(query, names) || (names.some((n) => n.text.includes(query.q)) ? RANK.near + 1 : 0) }))
    .filter((x) => x.rank > 0)
    .sort((a, b) => b.rank - a.rank || a.p.name.localeCompare(b.p.name))
    .slice(0, most)
    .map((x) => x.p)
}

/** What was typed is a whole word of a name (“Marrow” in Ilse Marrow): before a word that only begins the same (Marrowport). 0: it isn't. */
const wholeWord = (q: string, names: Folded[]) => {
  if (names.some((n) => n.text === q)) return RANK.exact
  const at = names.map((n) => ` ${n.words.join(' ')} `.indexOf(` ${q} `)).filter((i) => i >= 0)
  return at.length ? (at.includes(0) ? RANK.starts + 5 : RANK.starts + 3) : 0
}

/**
 * What the bar shows under its answers: the pages whose name was typed, and with none of those the pages
 * that are what was typed (“headman”, “glass cutter”; `pagesLike` in src/finder.ts), each with the passage
 * that says so. A name found only by forgiving a slip comes first, and the others after it.
 */
export function pagesAnswering<T extends { name: string; aliases?: string[]; template?: boolean }>(text: string, pages: T[], most = 6): { p: T; said?: string }[] {
  const query = readQuery(text)
  const named = pagesFor(text, pages, most)
  const sure = named.some((p) => {
    const names = [p.name, ...(p.aliases ?? [])].map((n) => folded(n))
    return rankOf(query, names) >= RANK.names || names.some((n) => n.text.includes(query.q))
  })
  if (sure || !query.q || text.trim().startsWith('>') || /^\d*d\d/i.test(query.q)) return named.map((p) => ({ p }))
  const have = new Set(named)
  return [...named.map((p) => ({ p })), ...pagesLike(text, pages, most).filter((x) => !have.has(x.p))].slice(0, most)
}

/**
 * Whether the bar offers the Archivist: words that end in a question mark, or words that found nothing
 * at all (no page, no panel, no answer), and never dice or an act. A page's name of three words is no
 * question (“The Emperor's Digs”).
 */
export const asksArchivist = (text: string, foundAnything: boolean) => {
  const q = text.trim()
  return q.length > 3 && !q.startsWith('>') && !/^\d*d\d/i.test(q) && (/\?$/.test(q) || !foundAnything)
}

/** The device's choice at the Lectern: Tonight (to start with) or Every panel, the four layouts as they were. */
export type LecternView = 'tonight' | 'panels'
export const VIEW_KEY = 'lectern.view'

export function readView(): LecternView {
  try {
    return localStorage.getItem(VIEW_KEY) === 'panels' ? 'panels' : 'tonight'
  } catch {
    return 'tonight'
  }
}

/** Tonight or Every panel, kept on this device as the layouts are (the layouts and each session's panels are left as they were). */
export function useLecternView() {
  const [view, setView] = useState<LecternView>(readView)
  const choose = useCallback((next: LecternView) => {
    setView(next)
    try {
      localStorage.setItem(VIEW_KEY, next)
    } catch {
      // Not remembered this time.
    }
  }, [])
  return { view, choose }
}
