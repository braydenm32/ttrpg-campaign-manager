import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react'
import { CaretDown } from '@phosphor-icons/react'
import { matches as findMatches } from './finder'
import { Ico } from './icons'

/**
 * Folding panels for the Lectern. Each panel can be folded down to its title, and the Lectern's
 * search box hides the panels that don't match (and opens the ones that do). Which panels are
 * folded is remembered on this device. Outside the Lectern a panel is a plain card.
 */

interface Folding {
  folded: Set<string>
  toggle: (id: string) => void
  /** What the GM typed in the Lectern's search box, lower case. */
  query: string
  /** Whether the layout in use shows a panel (all of them when left out). The search shows every match anyway. */
  shown?: (id: string) => boolean
}

const FoldingContext = createContext<Folding | null>(null)

const KEY = 'lectern.folded'
/** Folded until the GM opens them: the panels used now and then rather than every scene. */
const FOLDED_AT_FIRST = ['tables', 'timers', 'gmscreen', 'recording', 'threads']

function loadFolded(): Set<string> {
  try {
    const saved = localStorage.getItem(KEY)
    if (saved) return new Set(JSON.parse(saved) as string[])
  } catch {
    // Nothing saved, or storage is off: start with the usual.
  }
  // A phone starts with only the scene open (and the initiative order, in a fight): every other panel is one tap away.
  const phone = typeof window !== 'undefined' && window.matchMedia?.('(max-width: 800px)').matches
  return new Set(phone ? LECTERN_PANELS.filter((id) => id !== 'scene' && id !== 'initiative') : FOLDED_AT_FIRST)
}

/** Holds which Lectern panels are folded, and the search, for the panels inside it. */
export function useFolding(query: string) {
  const [folded, setFolded] = useState(loadFolded)
  const save = (next: Set<string>) => {
    setFolded(next)
    try {
      localStorage.setItem(KEY, JSON.stringify([...next]))
    } catch {
      // Not remembered this time; folding still works.
    }
  }
  const toggle = useCallback(
    (id: string) =>
      setFolded((now) => {
        const next = new Set(now)
        if (next.has(id)) next.delete(id)
        else next.add(id)
        try {
          localStorage.setItem(KEY, JSON.stringify([...next]))
        } catch {
          // As above.
        }
        return next
      }),
    [],
  )
  const value = useMemo<Folding>(() => ({ folded, toggle, query: query.trim().toLowerCase() }), [folded, toggle, query])
  /** Opens one panel if it's folded (doing it twice is the same as once). */
  const unfold = useCallback(
    (id: string) =>
      setFolded((now) => {
        if (!now.has(id)) return now
        const next = new Set(now)
        next.delete(id)
        try {
          localStorage.setItem(KEY, JSON.stringify([...next]))
        } catch {
          // As above.
        }
        return next
      }),
    [],
  )
  return { value, unfold, foldAll: (ids: string[]) => save(new Set(ids)), openAll: () => save(new Set()) }
}

export const FoldingProvider = FoldingContext.Provider

/** Every panel's id, in the order they're registered, so "Fold all" can fold them all. */
export const LECTERN_PANELS = [
  'notes', 'scene', 'present', 'party', 'threads', 'prep', 'initiative', 'timers', 'datetime', 'clocks',
  'commonroom', 'callroll', 'show', 'loot', 'sound', 'dice', 'recording', 'tables', 'gmscreen',
]

/** Every panel's plain name, for the "More panels" list under a layout. */
export const PANEL_NAMES: Record<string, string> = {
  scene: 'Scene',
  present: 'In this scene',
  prep: 'Clues and fights',
  notes: 'What happened',
  threads: 'Quests',
  initiative: 'Initiative',
  party: 'The party',
  callroll: 'Call for a roll',
  datetime: 'Date and time',
  clocks: 'Progress clocks',
  timers: 'Timers',
  show: 'Show players',
  loot: 'Party loot',
  dice: 'Dice',
  sound: 'Soundboard',
  commonroom: 'Players’ Common Room',
  recording: 'Recording',
  gmscreen: 'Bookmarks',
  tables: 'Generators and tables',
}

export type LayoutId = 'talk' | 'fight' | 'travel' | 'all'

/**
 * The Lectern's ready-made layouts: which panels show for the moment at the table; the rest wait
 * under "More panels" at the foot. Talk is kept to four, so a scene of talking stays calm. Show
 * players is in every one, so the curtain is always in reach. "All" is every panel, the way the
 * Lectern used to be.
 */
export const LAYOUTS: { id: LayoutId; label: string; panels?: string[] }[] = [
  { id: 'talk', label: 'Talk', panels: ['scene', 'party', 'callroll', 'show'] },
  { id: 'fight', label: 'Fight', panels: ['initiative', 'party', 'scene', 'show', 'dice', 'timers', 'notes', 'sound'] },
  { id: 'travel', label: 'Travel', panels: ['datetime', 'scene', 'party', 'clocks', 'show', 'dice', 'tables', 'notes'] },
  { id: 'all', label: 'All' },
]

const LAYOUT_KEY = 'lectern.layout'
const AUTO_KEY = 'lectern.layout.auto'
const read = (key: string) => {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
const write = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value)
  } catch {
    // Not remembered this time.
  }
}

/**
 * What this device keeps for the session at the Lectern now (only one session at a time): the panels
 * brought out from "More panels", and the layout to go back to when a fight that switched to Fight
 * ends. Kept on the device, so leaving the Lectern, a reload or a fight starting loses neither.
 */
const TONIGHT_KEY = 'lectern.tonight'
interface Tonight {
  session: string
  extra: string[]
  before?: LayoutId
}
function readTonight(session: string): Tonight {
  try {
    const saved = JSON.parse(read(TONIGHT_KEY) ?? 'null') as Partial<Tonight> | null
    if (saved && saved.session === session) {
      return {
        session,
        extra: Array.isArray(saved.extra) ? saved.extra.filter((x): x is string => typeof x === 'string') : [],
        before: LAYOUTS.some((l) => l.id === saved.before) ? saved.before : undefined,
      }
    }
  } catch {
    // Nothing saved, or not readable: start afresh.
  }
  return { session, extra: [] }
}
const writeTonight = (t: Tonight) => write(TONIGHT_KEY, JSON.stringify(t))

/**
 * The layout in use on this device (Talk to start with), panels brought out from "More panels" for
 * this session, and whether a fight switches to Fight by itself (and back again when it ends).
 */
export function useLayout(session = '') {
  const saved = read(LAYOUT_KEY)
  const [id, setId] = useState<LayoutId>(() => (LAYOUTS.some((l) => l.id === saved) ? (saved as LayoutId) : 'talk'))
  const [tonight, setTonight] = useState<Tonight>(() => readTonight(session))
  // Another session opened in the same screen: its own panels.
  const now = tonight.session === session ? tonight : readTonight(session)
  if (now !== tonight) setTonight(now)
  const extra = useMemo(() => new Set(now.extra), [now])
  const [auto, setAutoState] = useState(() => read(AUTO_KEY) !== 'off')
  const layout = LAYOUTS.find((l) => l.id === id)!
  const keep = useCallback(
    (change: (t: Tonight) => Tonight) =>
      setTonight((t) => {
        const next = change(t.session === session ? t : readTonight(session))
        writeTonight(next)
        return next
      }),
    [session],
  )
  /** The GM picks a layout: it starts with its own panels. */
  const choose = useCallback(
    (next: LayoutId) => {
      setId(next)
      keep((t) => ({ session: t.session, extra: [] }))
      write(LAYOUT_KEY, next)
    },
    [keep],
  )
  /** A fight starts (from `from`) or ends: the panels brought out stay, and the layout to go back to is kept. */
  const switchFor = useCallback(
    (next: LayoutId, from?: LayoutId) => {
      setId(next)
      keep((t) => ({ ...t, before: from }))
      write(LAYOUT_KEY, next)
    },
    [keep],
  )
  /** Brings one panel out (from "More panels", search's "Go to" or the jump row) for this session. */
  const reveal = useCallback((panel: string) => keep((t) => (t.extra.includes(panel) ? t : { ...t, extra: [...t.extra, panel] })), [keep])
  const shown = useCallback((panel: string) => !layout.panels || layout.panels.includes(panel) || extra.has(panel), [layout, extra])
  const setAuto = (on: boolean) => {
    setAutoState(on)
    write(AUTO_KEY, on ? 'on' : 'off')
  }
  return { id, layout, choose, switchFor, before: now.before, reveal, shown, auto, setAuto }
}

export function LecternPanel({
  id,
  name,
  keywords = '',
  title,
  extra,
  children,
  sectionId,
}: {
  /** Stable id for remembering whether it's folded. */
  id: string
  /** Plain name the search box matches, e.g. "Initiative". */
  name: string
  /** More words the search matches, e.g. "combat fight turn order hp". */
  keywords?: string
  /** The heading: icon, name and help tip. */
  title: ReactNode
  /** Buttons or links at the right of the heading. */
  extra?: ReactNode
  children: ReactNode
  sectionId?: string
}) {
  const folding = useContext(FoldingContext)
  // Every panel can be jumped to (`?at=lectern-dice`, from search's "Go to").
  sectionId ??= `lectern-${id}`
  if (!folding) {
    return (
      <section className="card lectern-panel" id={sectionId}>
        {extra ? (
          <div className="row spread">
            <h2>{title}</h2>
            <div className="row">{extra}</div>
          </div>
        ) : (
          <h2>{title}</h2>
        )}
        {children}
      </section>
    )
  }
  const { folded, toggle, query, shown } = folding
  const matches = query ? findMatches(query, name, keywords) : !shown || shown(id)
  if (!matches) return null
  const open = query ? true : !folded.has(id)
  return (
    <section className={`card lectern-panel ${open ? '' : 'folded'}`} id={sectionId}>
      <div className="lectern-panel-head">
        <button
          className="ghost fold-toggle"
          aria-expanded={open}
          aria-label={open ? `Fold ${name}` : `Open ${name}`}
          title={open ? 'Fold this panel' : 'Open this panel'}
          onClick={() => toggle(id)}
        >
          <Ico as={CaretDown} />
        </button>
        <h2
          onClick={(e) => {
            if ((e.target as HTMLElement).closest('a, button, input, select')) return
            toggle(id)
          }}
        >
          {title}
        </h2>
        {extra && <div className="row">{extra}</div>}
      </div>
      {open && children}
    </section>
  )
}
