import { Link } from 'react-router-dom'
import { Star, X } from '@phosphor-icons/react'
import { db, type World } from './db'
import { useTips } from './help'
import { Ico } from './icons'
import { allowed, MORE_GROUPS, TOOLS, type NavFacts, type NavTab } from './nav'
import { insideEntry, type ToolEntry } from './toolScreens'
import { matches } from './finder'
import { toast } from './undo'
import { keepPlaceInList } from './sidebarRail'
import { forDevice } from './onPhone'

/**
 * The Toolbox (the GM's More page, December 2026): every tool in the app, the ones with a screen of
 * their own (the More groups in src/nav.ts) and the ones inside another screen (TOOLS), each with
 * where it lives; since the owner's 3c, one card per screen with its tools on it as small links. The
 * GM stars the ones they use most and those stay in the laptop's sidebar. Stars are
 * `gmScreen.tools` (keys `m:<id>` for a More item, `t:<id>` for a tool inside a screen): the GM's
 * own, never sent to players. What is listed, and on which card, is worked out in src/toolScreens.ts.
 */

/** Stars before the GM has starred anything themselves. */
export const DEFAULT_STARS = ['m:generators', 'm:lookup', 'm:handouts', 'm:sounds']

/**
 * When a tool arrived, so the Toolbox can mark it "New". Only tools that came after the menus were
 * first laid out (most of them in December 2026); a new tool gets its line here.
 */
const ADDED: Record<string, string> = {
  't:cards': '2026-12-09',
  't:sceneart': '2026-12-10',
  't:speaking': '2026-12-10',
  't:keepsake': '2026-12-09',
  't:sessioncard': '2026-12-09',
  't:hexcrawl': '2026-12-10',
  't:light': '2026-12-10',
  't:doors': '2026-12-12',
  't:partyview': '2026-12-12',
  't:partymarker': '2026-12-10',
  't:drawon': '2026-12-10',
  't:dungeon': '2026-12-10',
  't:pagetable': '2026-12-09',
  't:tags': '2026-12-09',
  't:copyworld': '2026-12-09',
  't:layers': '2026-12-09',
  't:picturelayers': '2026-12-31',
  't:roads': '2026-12-09',
  't:maptime': '2026-12-09',
  't:margin': '2026-12-09',
  't:wants': '2026-12-09',
  't:playingbar': '2026-11-30',
  't:references': '2026-12-15',
  't:dress': '2026-12-15',
  't:beastlore': '2026-12-15',
  't:tavernmenu': '2026-12-15',
  't:beastkind': '2026-12-15',
  't:realobject': '2026-12-15',
  't:fashionsearch': '2026-12-15',
  't:arms': '2026-12-15',
  't:familykind': '2026-12-15',
  'm:one-file': '2026-12-09',
}
/** How long a tool stays “New” on a device after its Toolbox first lists it. */
const NEW_FOR = 14 * 24 * 60 * 60 * 1000
const SEEN_KEY = 'atlas.toolbox.new'
type Seen = { since: number; first: Record<string, number> }
/**
 * What this device has noted (a first look starts it now, and says it must be kept). A device's first look
 * finds every tool there already, whatever day each came, so all of them go down as long known (0).
 */
const readSeen = (now: number): [Seen, boolean] => {
  try {
    const v = JSON.parse(localStorage.getItem(SEEN_KEY) ?? 'null') as Seen | null
    if (v && typeof v.since === 'number' && v.first && typeof v.first === 'object') return [v, false]
  } catch {
    // (no storage, or something unreadable: start again)
  }
  return [{ since: now, first: Object.fromEntries(Object.keys(ADDED).map((k) => [k, 0])) }, true]
}
const save = (seen: Seen) => {
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify(seen))
  } catch {
    // (a device with no storage marks nothing)
  }
}

/**
 * Whether a tool is marked "New" in the Toolbox (WORDS-8): only one that came in an update after
 * this device first opened the Toolbox (so a newcomer, to whom everything is new, sees none), and
 * only for two weeks from the first time this device listed it. Kept on the device (localStorage),
 * never in the world.
 */
export function isNew(key: string, now = Date.now()) {
  const when = ADDED[key] && Date.parse(ADDED[key])
  if (!when) return false
  const [seen, unsaved] = readSeen(now)
  // A tool that came before this device began, or that very day, is nobody's news.
  const old = when <= seen.since
  if (!old && seen.first[key] === undefined) seen.first[key] = now
  if (unsaved || (!old && seen.first[key] === now)) save(seen)
  return !old && now - seen.first[key] < NEW_FOR
}

/** A More item or tool by its key, if the GM has it now (a star can outlive a tool switched off). */
export function toolByKey(f: NavFacts, key: string): ToolEntry | undefined {
  const [kind, id] = [key.slice(0, 1), key.slice(2)]
  if (kind === 'm') {
    const item = MORE_GROUPS.flatMap((g) => g.items.map((t) => ({ t, g: g.label }))).find((x) => x.t.id === id && allowed(x.t, f))
    return item && { key, item: item.t, to: item.t.to(f), group: item.g }
  }
  for (const t of TOOLS) {
    const e = t.id === id ? insideEntry(t, f) : undefined
    if (e) return e
  }
}

/**
 * Whether a tool matches what was typed (every word somewhere in its name, line, words or place).
 * Typed with a keyboard's own apostrophe or the curly one, a hyphen or a space, it is the same
 * (“who's speaking”, “coat of arms maker”): `sameLetters`, as search reads it.
 */
export function toolMatches(e: ToolEntry, query: string) {
  // The app's one matcher (src/finder.ts): from the start of a word, a slip forgiven in a longer one.
  return matches(query, e.item.label, ...(e.item.searchNames ?? []), e.item.blurb ?? '', e.item.keywords ?? '', e.where ?? '', e.wherePhone ?? '', e.group)
}

/** The GM's starred tools (their own list, or the starting few), and a way to star or unstar one. */
export function useToolStars(world: World | null | undefined) {
  const stars = world?.gmScreen?.tools ?? DEFAULT_STARS
  const toggle = (key: string) =>
    world &&
    db.worlds
      .where('id')
      .equals(world.id)
      .modify((w) => {
        const g = { pages: [], rolls: [], ...w.gmScreen }
        const now = g.tools ?? DEFAULT_STARS
        g.tools = now.includes(key) ? now.filter((x) => x !== key) : [...now, key]
        w.gmScreen = g
        w.updatedAt = Date.now()
      })
  return { stars, toggle }
}

/** The star beside a tool in the Toolbox. */
export function StarButton({ label, on, onClick }: { label: string; on: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      className={`ghost tool-star ${on ? 'on' : ''}`}
      aria-pressed={on}
      aria-label={on ? `Unstar ${label}` : `Star ${label}`}
      title={on ? forDevice('Starred: it’s in the sidebar under Starred tools. Click to take it off.') : 'Star it to keep it in the sidebar under Starred tools'}
      onClick={onClick}
    >
      <Ico as={Star} weight={on ? 'fill' : 'regular'} />
    </button>
  )
}

/** Whether the screen open in the Toolbox (`tab`, a More item) is one of the GM's starred tools. */
export function starredHere(world: World, facts: NavFacts, tab: NavTab) {
  const stars = world.gmScreen?.tools ?? DEFAULT_STARS
  return stars.includes(`m:${tab.id}`) && !!toolByKey(facts, `m:${tab.id}`)?.to
}

/** The starred tools in the laptop's sidebar, under the areas (2a). The one open is lit. */
export function SidebarStarred({ world, facts, here, open }: { world: World; facts: NavFacts; here: string; open?: NavTab }) {
  const { HELP } = useTips()
  const { stars } = useToolStars(world)
  const setStars = (next: (now: string[]) => string[]) =>
    db.worlds
      .where('id')
      .equals(world.id)
      .modify((w) => {
        const g = { pages: [], rolls: [], ...w.gmScreen }
        g.tools = next(g.tools ?? DEFAULT_STARS)
        w.gmScreen = g
        w.updatedAt = Date.now()
      })
  const unstar = async (key: string, label: string) => {
    let at = -1
    await setStars((now) => ((at = now.indexOf(key)), now.filter((x) => x !== key)))
    toast(`Took “${label}” off Starred tools.`, () => setStars((now) => (now.includes(key) ? now : [...now.slice(0, Math.max(0, at)), key, ...now.slice(Math.max(0, at))])))
  }
  const list = stars.map((k) => toolByKey(facts, k)).filter((e): e is ToolEntry => !!e?.to && !e.planFirst)
  if (!list.length) return null
  return (
    <nav className="sidebar-bookmarks sidebar-starred" aria-label="Starred tools" title={HELP.toolStars}>
      <h2>
        <Ico as={Star} weight="fill" /> Starred tools
      </h2>
      {list.map((e) => {
        const lit = !!open && e.key === `m:${open.id}`
        return (
          <div key={e.key} className="sidebar-line">
            <Link to={e.to!} replace={e.to === here} className={lit ? 'on' : undefined} aria-current={lit ? 'page' : undefined} {...(e.item.external ? { target: '_blank', rel: 'noopener' } : {})}>
              <Ico as={Star} weight="fill" size=".9em" /> <span>{e.starLabel ?? e.item.label}</span>
            </Link>
            {/* Taken off where it is seen (FRAME-14), with Undo putting it back in its place. */}
            <button type="button" className="ghost sidebar-line-off" aria-label={`Unstar ${e.starLabel ?? e.item.label}`} title="Take it off Starred tools" onClick={(ev) => (keepPlaceInList(ev), void unstar(e.key, e.starLabel ?? e.item.label))}>
              <Ico as={X} size=".85em" />
            </button>
          </div>
        )
      })}
    </nav>
  )
}
