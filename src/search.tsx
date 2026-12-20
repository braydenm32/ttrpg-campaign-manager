import { useLiveQuery } from 'dexie-react-hooks'
import { CampaignFilter, useCampaignFilter } from './campaignPages'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useGuardedNavigate } from './ai/leave'
import { buildingWorlds, db, kindLabel, newWord, PICKER_TYPES, readerLabel, typeLabel, type Entity, type Session, type World, type WorldMap } from './db'
import { kindsFor } from './building'
import { Help, HELP } from './help'
import { Ico, TypeIcon } from './icons'
import { BookOpen, Lock, MagnifyingGlass, MapTrifold, Plus, ArrowRight, Eye, Timer } from '@phosphor-icons/react'
import { useCreatePage } from './NewPage'
import { useDialog } from './components'
import { stillReading, useVisibleEntities } from './hooks'
import { stripSecrets } from './Markdown'
import { listedEntries } from './tables'
import { fold, plainLinks, sameLetters } from './text'
import { useWorldSessions } from './threads'
import { useViewMode } from './viewMode'
import { hrefFor, pagePath, worldPath } from './paths'
import { navPlaces, PLAN_FIRST, type NavPlace } from './nav'
import { onPhone } from './onPhone'
import { useFrameContext } from './Sidebar'
import { useRecentPages } from './recent'

/**
 * Search everything: page names, nicknames, summaries, details, tags and the text itself, plus
 * session notes and recaps, and map names. Players search only what they can read (no secret
 * passages, no GM notes). Opened from the top bar, or with Ctrl+K (⌘K on a Mac) anywhere in a world.
 */

export interface Hit {
  key: string
  to: string
  icon: string
  title: string
  /** A little of the text around the match. */
  snippet: string
  /** What kind of thing it is ("NPC", "Session"), shown before the snippet. */
  kind?: string
  score: number
  /** Drawn instead of the emoji icon where there's room for a line icon. */
  node?: ReactNode
  /** A page only the GM can see. */
  gmOnly?: boolean
  /** An action (like making a new page) instead of a page to open. */
  run?: () => void
  /** Opens in a new tab (the players' screen). */
  external?: boolean
}

/**
 * The query's words: "mercy glass" finds pages with both words, in any order. What was typed and
 * what it is looked for in are both read with `sameLetters`: a keyboard's apostrophe finds the curly
 * one the app writes, and a hyphen is a space ("coat of arms maker" finds "Coat-of-arms maker").
 */
const searchWords = (q: string) => [...new Set(sameLetters(q).split(/\s+/).filter(Boolean))]

/** Whether every word is somewhere in the texts (each word may be in a different one). */
const allIn = (words: string[], texts: string[]) => {
  const low = texts.map((t) => sameLetters(t))
  return words.every((w) => low.some((t) => t.includes(w)))
}

/** The words around the first match, for showing under a result. */
function around(text: string, q: string) {
  const flat = text.replace(/^[ \t]*:::.*$/gim, (line) => line.replace(/^[ \t]*:::[ \t]*(gm|for[^:]*)?:{0,3}/i, '').replace(/:::[ \t]*$/, '')).replace(/[#>*_`~|]+/g, ' ').replace(/\s+/g, ' ').trim()
  const i = sameLetters(flat).indexOf(q)
  if (i < 0) return ''
  const start = Math.max(0, i - 50)
  return `${start ? '…' : ''}${flat.slice(start, i + q.length + 70)}${i + q.length + 70 < flat.length ? '…' : ''}`
}

export function searchWorld(
  query: string,
  { worldId, world, entities, sessions, maps, isGM }: { worldId: string; world?: World | null; entities: Entity[]; sessions: Session[]; maps: WorldMap[]; isGM: boolean },
): Hit[] {
  const q = sameLetters(query).trim().replace(/\s+/g, ' ')
  if (!q) return []
  const words = searchWords(q)
  const text = (t: string | undefined) => plainLinks(isGM ? (t ?? '') : stripSecrets(t ?? ''))
  const hits: Hit[] = []
  for (const e of entities) {
    const names = [e.name, ...(isGM ? (e.aliases ?? []) : [])]
    const tags = [...e.tags, ...(isGM ? (e.gmTags ?? []) : [])]
    const fields = e.fields.filter((f) => isGM || !f.gm).map((f) => `${f.key}: ${f.value}`)
    const body = text(e.body)
    const extra = plainLinks([isGM ? e.gmNotes : '', text(e.playerBody), ...(isGM ? (e.entries ?? []) : listedEntries(e, false))].join('\n'))
    let score = 0
    let snippet = ''
    if (names.some((n) => sameLetters(n) === q)) score = 100
    else if (names.some((n) => sameLetters(n).startsWith(q))) score = 80
    else if (names.some((n) => sameLetters(n).includes(q))) score = 60
    if (!score && (sameLetters(e.summary).includes(q) || tags.some((t) => sameLetters(t).includes(q)))) score = 40
    if (!score && fields.some((f) => sameLetters(f).includes(q))) {
      score = 30
      snippet = fields.find((f) => sameLetters(f).includes(q))!
    }
    if (!score && (sameLetters(body).includes(q) || sameLetters(extra).includes(q))) {
      score = 20
      snippet = around(body, q) || around(extra, q)
    }
    // Several words, not side by side: every one must be somewhere on the page, in any order.
    if (!score && words.length > 1 && allIn(words, [...names, e.summary, ...tags, ...fields, body, extra])) {
      if (allIn(words, names)) score = 58
      else if (allIn(words, [...names, e.summary, ...tags])) score = 38
      else {
        score = 18
        const inText = words.find((w) => ![...names, e.summary, ...tags].some((t) => sameLetters(t).includes(w)))
        snippet = inText ? fields.find((f) => sameLetters(f).includes(inText)) || around(body, inText) || around(extra, inText) : ''
      }
    }
    if (score)
      hits.push({ key: e.id, to: `${pagePath(worldId, e.id)}`, icon: typeLabel(e, world).icon, node: <TypeIcon type={e.type} custom={world?.customTypes?.find((c) => c.id === e.customType)} />, title: e.name, kind: readerLabel(e, world, isGM).one, snippet: snippet || e.summary, score, gmOnly: isGM && e.visibility === 'gm' })
  }
  for (const s of sessions) {
    const title = `#${s.number} ${s.title}`
    const recap = text(s.recap)
    // Both of the GM's notes boxes, Plan and What happened.
    const notes = isGM ? text([s.notes, s.happened].filter(Boolean).join('\n')) : ''
    const inTitle = sameLetters(title).includes(q) || (words.length > 1 && allIn(words, [title]))
    const w = sameLetters(recap).includes(q) || sameLetters(notes).includes(q) ? q : words.find((x) => !sameLetters(title).includes(x)) ?? q
    if (inTitle || sameLetters(recap).includes(q) || sameLetters(notes).includes(q) || allIn(words, [title, recap, notes]))
      hits.push({ key: s.id, to: `${worldPath(worldId)}/s/${s.id}`, icon: '📖', node: <Ico as={BookOpen} />, title, kind: 'Session', snippet: inTitle ? s.date : around(recap, w) || around(notes, w), score: inTitle ? 50 : 15 })
  }
  for (const m of maps)
    if (allIn(words, [m.name])) hits.push({ key: m.id, to: `${worldPath(worldId)}/maps/${m.id}`, icon: '🗺️', node: <Ico as={MapTrifold} />, title: m.name, snippet: 'Map', score: 45 })
  // Clocks live on pages; finding one by its name opens the Clocks screen.
  for (const e of entities)
    for (const c of e.clocks ?? []) {
      if (!isGM && !c.known) continue
      if (allIn(words, [c.name]))
        hits.push({ key: `clock:${c.id}`, to: `${worldPath(worldId)}/clocks`, icon: '⏳', node: <Ico as={Timer} />, title: c.name, snippet: `Clock, ${c.filled} of ${c.segments} · on ${e.name}`, score: 47 })
    }
  return hits.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title)).slice(0, 40)
}

/** Whether a word in the text starts with what was typed ("fog" in "fog of war", "card" in "x-card"). */
const startsWord = (text: string, q: string) => {
  for (let i = text.indexOf(q); i >= 0; i = text.indexOf(q, i + 1)) if (i === 0 || !/[a-z0-9]/.test(text[i - 1])) return true
  return false
}

/** Other words for a kind of page in "new …": what its button says, and what it used to be called. */
const NEW_WORDS: Partial<Record<Entity['type'], string[]>> = {
  npc: ['person', 'character'],
  location: ['location'],
  shop: ['tavern', 'inn'],
}

/** Things to do rather than pages to open: "new npc", "clocks", "settings"… */
function commandHits(
  query: string,
  world: World | null | undefined,
  isGM: boolean,
  places: NavPlace[],
  create: (type: Entity['type'], customType?: string) => void,
  playerView?: () => void,
  phone = false,
): Hit[] {
  const q = sameLetters(query).trim()
  if (!q) return []
  const hits: Hit[] = []
  const own = isGM && !world?.shared
  if (own) {
    const want = q.replace(/^(new|add|make|create)\s*/, '')
    const wantsNew = want !== q
    const types: [Entity['type'], string | undefined, string][] = [
      // (a world with no game offers no new player character or quest, the owner's 6a)
      ...kindsFor(PICKER_TYPES, !!world && buildingWorlds.has(world.id)).map((t) => [t, undefined, kindLabel(t, world?.id).one] as [Entity['type'], undefined, string]),
      ...(world?.customTypes ?? []).map((c) => ['custom', c.id, c.one] as [Entity['type'], string, string]),
    ]
    for (const [type, custom, one] of types) {
      // Its name, and the other words a GM might type for it ("new tavern", "location", "person").
      const words = [sameLetters(one), ...(custom ? [] : (NEW_WORDS[type] ?? []))]
      if (want && !words.some((w) => w.includes(want))) continue
      // Without "new", the start of its name is enough; another word for it needs three letters ("in" isn't asking for an inn).
      if (!wantsNew && !words.some((w, i) => w.startsWith(q) && (i === 0 || q.length > 2))) continue
      hits.push({ key: `new:${type}:${custom ?? ''}`, to: '', icon: '+', node: <Ico as={Plus} />, title: `New ${newWord(one, type)}`, snippet: 'Make a new page', score: wantsNew ? 120 : 55, run: () => create(type, custom) })
    }
  }
  // The GM's Player view switch lives in the sidebar, so search says where it is and does it.
  // From the start of a word, like every place below: “layers” is not asking for “players view”.
  if (own && playerView && q.length >= 3 && ['player view', 'players view', 'preview as players', 'see as players'].some((w) => startsWord(w, q)))
    hits.push({ key: 'cmd:player-view', to: '', icon: '👁', node: <Ico as={Eye} />, title: 'Player view', snippet: 'See the world as your players do', score: 85, run: playerView })
  // Every area, tab, More item and tool the viewer has (src/nav.ts), found by its name or the names it used to have.
  // Words match from their start ("end" finds Wrap up's "end of session", not "calendar"). A place found
  // by its own words ranks above pages that only mention them; only a page named that comes first.
  for (const p of places) {
    const title = sameLetters(p.title)
    const names = [title, ...(p.names ?? []).map((n) => sameLetters(n))]
    const all = `${names.join(' ')} ${sameLetters(p.words)}`
    let score = 0
    if (names.includes(q)) score = 95
    else if (names.some((n) => n.startsWith(q))) score = 90
    else if (names.some((n) => startsWord(n, q))) score = 75
    else if (startsWord(all, q) || searchWords(q).every((w) => startsWord(all, w))) score = 70
    if (!score) continue
    // A place that opens a second browser tab (the TV screen) is never the one Enter opens by surprise.
    if (p.external) score -= 15
    // A map's tools are behind “All tools” on a phone; a tool that needs a session says so before there is one.
    const where = (phone && p.wherePhone) || p.where
    hits.push({ key: `go:${p.title}:${p.to}`, to: p.to, icon: '→', node: <Ico as={ArrowRight} />, title: p.title, snippet: p.planFirst ? PLAN_FIRST : where ? `Go to ${where}` : 'Go to', score, external: p.external })
  }
  return hits
}

/** Everything the search looks through, for the current viewer. */
export function useSearchable(worldId: string) {
  const { isGM, canSee } = useViewMode()
  const all = useVisibleEntities(worldId)
  const allSessions = useWorldSessions(worldId)
  const maps = useLiveQuery(() => db.maps.where({ worldId }).toArray(), [worldId]) ?? []
  // The GM narrowed to one campaign (the Campaign box): its pages and sessions, and the shared world's.
  const camp = useCampaignFilter(worldId)
  const entities = useMemo(() => (stillReading(all) ? all : camp.pick(all)), [all, camp.campaignId]) // eslint-disable-line react-hooks/exhaustive-deps
  const sessions = camp.campaignId ? allSessions.filter((x) => x.campaignId === camp.campaignId) : allSessions
  return { entities, sessions, maps: maps.filter((m) => canSee(m.visibility)), isGM }
}

/** The search box: a pop-up with results as you type. Enter opens the first one. */
export function QuickSearch({ worldId, world, onClose }: { worldId: string; world?: World | null; onClose: (opened?: boolean) => void }) {
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const navigate = useGuardedNavigate()
  const data = useSearchable(worldId)
  const create = useCreatePage(world)
  const frame = useFrameContext()
  const places = frame ? navPlaces(frame.facts) : []
  const { setMode } = useViewMode()
  const found = useMemo(() => searchWorld(query, { worldId, world, ...data }), [query, worldId, world, data])
  // Before anything is typed: the pages opened lately on this device, to flip back to.
  const recent = useRecentPages(worldId, data.entities, 8)
  const recentHits: Hit[] = recent.map((e) => ({ key: e.id, to: pagePath(worldId, e.id), icon: typeLabel(e, world).icon, node: <TypeIcon type={e.type} custom={world?.customTypes?.find((c) => c.id === e.customType)} />, title: e.name, snippet: e.summary, score: 0, gmOnly: data.isGM && e.visibility === 'gm' }))
  const typed = !!query.trim()
  // At most 40 pages, but every matching place and action stays: a big world never pushes them off the list.
  const hits = typed ? [...commandHits(query, world, data.isGM, places, create, () => setMode('player'), onPhone()), ...found].sort((a, b) => b.score - a.score) : recentHits
  const open = (h: Hit | undefined) => {
    if (!h) return
    onClose(true)
    if (h.run) h.run()
    else if (h.external) window.open(hrefFor(h.to), '_blank', 'noopener')
    else navigate(h.to)
  }
  const dialog = useDialog(onClose)
  const listed = hits.length > 0
  // The lit line is kept in view as the arrows move it (FRAME-11: it went below the list's foot).
  useEffect(() => {
    dialog.current?.querySelector(`#search-hit-${active}`)?.scrollIntoView({ block: 'nearest' })
  }, [active, dialog])
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal quick-search" role="dialog" aria-modal="true" aria-label="Search" ref={dialog} tabIndex={-1}>
        <div className="row">
          <input
            autoFocus
            className="search"
            aria-label="Search"
            aria-controls="search-results"
            aria-autocomplete="list"
            aria-activedescendant={listed && hits[active] ? `search-hit-${active}` : undefined}
            placeholder="Search, or type “new npc”, “clocks”…"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setActive(0)
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') setActive((a) => Math.min(a + 1, hits.length - 1))
              else if (e.key === 'ArrowUp') setActive((a) => Math.max(a - 1, 0))
              else if (e.key === 'Enter') open(hits[active])
              else return
              e.preventDefault()
            }}
          />
          <Help topic="search" keep />
        </div>
        <CampaignFilter worldId={worldId} help={false} />
        {!typed && hits.length > 0 && <h3 className="search-recent-head small muted">Recently opened</h3>}
        {(typed || hits.length > 0) && (
          <ul className="search-results" id="search-results" role="listbox" aria-label={typed ? 'Results' : 'Recently opened'}>
            {hits.map((h, i) => (
              <li key={h.key} id={`search-hit-${i}`} role="option" aria-selected={i === active} className={i === active ? 'active' : ''}>
                <button className="link" tabIndex={-1} onMouseEnter={() => setActive(i)} onClick={() => open(h)}>
                  <strong className="row">
                    {h.node ?? h.icon} {h.title}
                    {h.gmOnly && <span title="GM only" aria-label="GM only"><Ico as={Lock} /></span>}
                  </strong>
                  {(h.kind || h.snippet) && (
                    <span className="muted small">
                      {h.kind && <b className="hit-kind">{h.kind}</b>}
                      {h.kind && h.snippet && ' · '}
                      {h.snippet}
                    </span>
                  )}
                </button>
              </li>
            ))}
            {hits.length === 0 && <li className="muted" role="option" aria-selected="false" aria-disabled="true">Nothing matches.</li>}
          </ul>
        )}
      </div>
    </div>
  )
}

/** The top bar's search button, plus Ctrl+K / ⌘K to open the search from anywhere in the world. */
export function SearchButton({ worldId, world }: { worldId: string; world?: World | null }) {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && fold(e.key) === 'k') {
        e.preventDefault()
        setOpen(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
  const button = useRef<HTMLButtonElement>(null)
  // Closed with nowhere to give the focus back to (opened by Ctrl K with nothing focused): it goes to
  // the search button, so the keyboard keeps its place (POLISH-14). Opening a result moves on as before.
  const close = (opened?: boolean) => {
    setOpen(false)
    if (opened) return
    requestAnimationFrame(() => {
      const at = document.activeElement
      if ((!at || at === document.body) && button.current?.isConnected) button.current.focus()
    })
  }
  return (
    <>
      <button ref={button} className="search-button" onClick={() => setOpen(true)} aria-label="Search" title={HELP.search}>
        <Ico as={MagnifyingGlass} /> <span className="search-label">Search or jump to…</span> <kbd>{mac ? '⌘K' : 'Ctrl K'}</kbd>
      </button>
      {open && <QuickSearch worldId={worldId} world={world} onClose={close} />}
    </>
  )
}
