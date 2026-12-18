import { Link } from 'react-router-dom'
import { Star } from '@phosphor-icons/react'
import { db, type World } from './db'
import { HELP } from './help'
import { Ico } from './icons'
import { allowed, moreFor, MORE_GROUPS, toolPlace, TOOLS, type NavFacts, type NavTab, type NavTool } from './nav'
import { sameLetters } from './text'

/**
 * The Toolbox (the GM's More page on a laptop, December 2026): every tool in the app in one list,
 * the ones with a screen of their own (the More groups in src/nav.ts) and the ones inside another
 * screen (TOOLS), each with where it lives. The GM stars the ones they use most and those stay
 * under Toolbox in the sidebar. Stars are `gmScreen.tools` (keys `m:<id>` for a More item,
 * `t:<id>` for a tool inside a screen): the GM's own, never sent to players.
 */

export interface ToolEntry {
  key: string
  item: NavTab
  to?: string
  /** For a tool inside another screen: that screen ("the Lectern (Show players)"). */
  where?: string
  /** The same in a phone's words, where the way there differs (a map's “All tools”). */
  wherePhone?: string
  /** It needs a session and the world has none yet: `to` is where one is planned, and the tile says so. */
  planFirst?: boolean
  /** The heading it sits under in the Toolbox. */
  group: string
}

/** Stars before the GM has starred anything themselves. */
export const DEFAULT_STARS = ['m:generators', 'm:lookup', 'm:handouts', 'm:sounds']

/**
 * When a tool arrived, so the Toolbox can mark it "New" for two months. Only tools that came after
 * the menus were first laid out (most of them in December 2026).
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
const NEW_FOR = 60 * 24 * 60 * 60 * 1000

/** Whether a tool is new enough to be marked "New". */
export function isNew(key: string, now = Date.now()) {
  const when = ADDED[key] && Date.parse(ADDED[key])
  return !!when && now - when >= 0 && now - when < NEW_FOR
}

/** The Toolbox heading for a tool inside another screen, from where it lives. */
function groupOf(where: string) {
  if (/^the Lectern|^every screen while/.test(where)) return 'At the Lectern'
  if (/^Maps/.test(where)) return 'On a map'
  if (/^Session|^the campaign/.test(where)) return 'In a session or campaign'
  if (/^World settings|^Date and time/.test(where)) return 'In World settings'
  return 'On pages, lists and stories'
}
const INSIDE_ORDER = ['At the Lectern', 'On a map', 'In a session or campaign', 'On pages, lists and stories', 'In World settings']

/** A tool inside another screen as the Toolbox lists it, if the GM has it now (one that needs a session waits for the first with “Plan a session first”). */
function insideEntry(t: NavTool, f: NavFacts): ToolEntry | undefined {
  const at = toolPlace(t, f)
  return at.to ? { key: `t:${t.id}`, item: t, to: at.to, where: t.where, wherePhone: t.wherePhone, planFirst: at.planFirst, group: groupOf(t.where) } : undefined
}

/** Every tool the GM has right now, the More groups first and then the tools inside screens. */
export function toolEntries(f: NavFacts): ToolEntry[] {
  const out: ToolEntry[] = []
  for (const g of moreFor(f)) for (const t of g.items) out.push({ key: `m:${t.id}`, item: t, to: t.to(f), group: g.label })
  const inside: ToolEntry[] = TOOLS.map((t) => insideEntry(t, f)).filter((e): e is ToolEntry => !!e)
  inside.sort((a, b) => INSIDE_ORDER.indexOf(a.group) - INSIDE_ORDER.indexOf(b.group))
  return [...out, ...inside]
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
  const q = sameLetters(query).split(/\s+/).filter(Boolean)
  const text = sameLetters(`${e.item.label} ${e.item.blurb ?? ''} ${e.item.keywords ?? ''} ${e.where ?? ''} ${e.wherePhone ?? ''} ${e.group}`)
  return q.every((w) => text.includes(w))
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
      title={on ? 'Starred: it’s in the sidebar under Toolbox. Click to take it off.' : 'Star it to keep it in the sidebar under Toolbox'}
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

/** The starred tools, under Toolbox in the laptop's sidebar. The one open is lit (it isn't listed again above). */
export function SidebarStarred({ world, facts, here, open }: { world: World; facts: NavFacts; here: string; open?: NavTab }) {
  const { stars } = useToolStars(world)
  const list = stars.map((k) => toolByKey(facts, k)).filter((e): e is ToolEntry => !!e?.to && !e.planFirst)
  if (!list.length) return null
  return (
    <nav className="area-subtabs sidebar-starred" aria-label="Starred tools" title={HELP.toolStars}>
      {list.map((e) => {
        const lit = !!open && e.key === `m:${open.id}`
        return (
          <Link
            key={e.key}
            to={e.to!}
            replace={e.to === here}
            className={lit ? 'on' : undefined}
            aria-current={lit ? 'page' : undefined}
            {...(e.item.external ? { target: '_blank', rel: 'noopener' } : {})}
          >
            <Ico as={Star} weight="fill" size=".8em" /> {e.item.label}
          </Link>
        )
      })}
    </nav>
  )
}
