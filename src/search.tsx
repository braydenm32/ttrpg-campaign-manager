import { useLiveQuery } from 'dexie-react-hooks'
import { usePlayerSwitch } from './playerSwitch'
import { CampaignFilter, useCampaignFilter } from './campaignPages'
import { useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useGuardedNavigate } from './ai/leave'
import { buildingWorlds, db, kindLabel, newWord, PICKER_TYPES, readerLabel, typeLabel, type Entity, type Session, type World, type WorldMap } from './db'
import { kindsFor } from './building'
import { Help, useTips } from './help'
import { Ico, TypeIcon } from './icons'
import { BookOpen, MagnifyingGlass, MapTrifold, Plus, ArrowRight, Timer } from '@phosphor-icons/react'
import { useCreatePage } from './NewPage'
import { MAKE_TYPES } from './wanted'
import { useDialog, VisibilityBadge } from './components'
import { stillReading, useVisibleEntities } from './hooks'
import { stripSecrets } from './Markdown'
import { listedEntries } from './tables'
import { withoutEmptyHeadings } from './emptyHeadings'
import { fold, plainLinks, sameLetters, titleOf } from './text'
import { everyWord, everyWordNear, folded, rankOf, RANK, readQuery, startsWord, type Folded } from './finder'
import { actHits, gameToolHint } from './searchActs'
import { StartPlayingBox } from './startPlaying'
import { useWorldSessions } from './threads'
import { useViewMode } from './viewMode'
import { hrefFor, pagePath, worldPath } from './paths'
import { navPlaces, PLAN_FIRST, type NavPlace } from './nav'
import { onPhone } from './onPhone'
import { showShortcuts } from './shortcuts'
import { useFrameContext } from './Sidebar'
import { useRecentPages } from './recent'
import { useAnswers } from './answers/useAnswers'
import type { Answer } from './answers/answers'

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
  /** An answer or an act of search's own (src/answers): drawn as its row, and Enter runs it. */
  answer?: Answer
}

/** The words around the first match, for showing under a result. */
function around(text: string, q: string) {
  const flat = text.replace(/^[ \t]*:::.*$/gim, (line) => line.replace(/^[ \t]*:::[ \t]*(gm|for[^:]*)?:{0,3}/i, '').replace(/:::[ \t]*$/, '')).replace(/[#>*_`~|]+/g, ' ').replace(/\s+/g, ' ').trim()
  const low = sameLetters(flat)
  let i = low.indexOf(q)
  if (i < 0) return ''
  // The piece shown is where a word starts with it, when there is one (“undo”, not “sundown”: FRAME-25).
  for (let at = i; at >= 0; at = low.indexOf(q, at + 1))
    if (at === 0 || !/[\p{L}\p{N}]/u.test(low[at - 1])) {
      i = at
      break
    }
  const start = Math.max(0, i - 50)
  return `${start ? '…' : ''}${flat.slice(start, i + q.length + 70)}${i + q.length + 70 < flat.length ? '…' : ''}`
}

/** Whether every word is somewhere in the folded texts (each word may be in a different one). */
const allIn = (words: string[], texts: string[]) => words.every((w) => texts.some((t) => t.includes(w)))

/** One page as search reads it: every text folded once (SPEED-3: not again on every key). */
interface ReadyPage {
  e: Entity
  names: Folded[]
  summary: string
  tags: string[]
  fields: { raw: string; low: string }[]
  body: string
  bodyLow: string
  extra: string
  extraLow: string
}

/** Everything search looks through, folded once per change of the world (`readyWorld`), read on every key. */
export interface ReadyWorld {
  pages: ReadyPage[]
  sessions: { s: Session; title: string; titleLow: string; recap: string; recapLow: string; notes: string; notesLow: string }[]
  maps: { m: WorldMap; name: Folded }[]
  clocks: { e: Entity; c: NonNullable<Entity['clocks']>[number]; name: Folded }[]
  isGM: boolean
}

export function readyWorld({ entities, sessions, maps, isGM }: { entities: Entity[]; sessions: Session[]; maps: WorldMap[]; isGM: boolean }): ReadyWorld {
  const text = (t: string | undefined) => plainLinks(isGM ? (t ?? '') : stripSecrets(t ?? ''))
  return {
    isGM,
    pages: entities.map((e) => {
      // (what a player searches is what they read: no heading with nothing under it)
      const body = isGM ? text(e.body) : withoutEmptyHeadings(text(e.body))
      const extra = plainLinks([isGM ? e.gmNotes : '', text(e.playerBody), ...(isGM ? (e.entries ?? []) : listedEntries(e, false))].join('\n'))
      return {
        e,
        names: [e.name, ...(isGM ? (e.aliases ?? []) : [])].map((n) => folded(n)),
        summary: sameLetters(e.summary ?? ''),
        tags: [...e.tags, ...(isGM ? (e.gmTags ?? []) : [])].map((t) => sameLetters(t)),
        fields: e.fields.filter((f) => isGM || !f.gm).map((f) => `${f.key}: ${f.value}`).map((raw) => ({ raw, low: sameLetters(raw) })),
        body,
        bodyLow: sameLetters(body),
        extra,
        extraLow: sameLetters(extra),
      }
    }),
    sessions: sessions.map((s) => {
      const title = `#${s.number} ${titleOf(s)}`
      const recap = text(s.recap)
      // Both of the GM's notes boxes, Plan and What happened.
      const notes = isGM ? text([s.notes, s.happened].filter(Boolean).join('\n')) : ''
      return { s, title, titleLow: sameLetters(title), recap, recapLow: sameLetters(recap), notes, notesLow: sameLetters(notes) }
    }),
    maps: maps.map((m) => ({ m, name: folded(m.name) })),
    clocks: entities.flatMap((e) => (e.clocks ?? []).filter((c) => isGM || c.known).map((c) => ({ e, c, name: folded(c.name) }))),
  }
}

/** The pages, sessions, maps and clocks that match, best first (at most 40). */
export function searchReady(query: string, ready: ReadyWorld, { worldId, world }: { worldId: string; world?: World | null }): Hit[] {
  const qq = readQuery(query)
  const { q, words } = qq
  // Nothing but signs (a lone “>” in the player view) asks for no page (FRAME-43).
  if (!words.length) return []
  const { isGM } = ready
  // The words round a match are cut out only for the hits that are kept: a letter or two matches nearly
  // every page, and cleaning each one's whole text for a line nobody sees was most of the wait.
  const hits: (Hit & { words?: () => string })[] = []
  for (const p of ready.pages) {
    const { e, names, summary, tags, fields, body, bodyLow, extra, extraLow } = p
    const nameLow = names.map((n) => n.text)
    let score = 0
    let snippet: string | (() => string) = ''
    // The page named that first, then a name that starts with it, then a name with a word that starts with it (FRAME-4).
    if (nameLow.some((n) => n === q)) score = 100
    else if (nameLow.some((n) => n.startsWith(q))) score = 80
    else if (nameLow.some((n) => startsWord(n, q))) score = 70
    else if (nameLow.some((n) => n.includes(q))) score = 60
    if (!score && (summary.includes(q) || tags.some((t) => t.includes(q)))) score = 40
    if (!score && fields.some((f) => f.low.includes(q))) {
      score = 30
      snippet = fields.find((f) => f.low.includes(q))!.raw
    }
    if (!score && (bodyLow.includes(q) || extraLow.includes(q))) {
      score = 20
      snippet = () => around(body, q) || around(extra, q)
    }
    // Several words, not side by side: every one must be somewhere on the page, in any order.
    if (!score && words.length > 1 && allIn(words, [...nameLow, summary, ...tags, ...fields.map((f) => f.low), bodyLow, extraLow])) {
      if (allIn(words, nameLow)) score = 58
      else if (allIn(words, [...nameLow, summary, ...tags])) score = 38
      else {
        score = 18
        const inText = words.find((w) => ![...nameLow, summary, ...tags].some((t) => t.includes(w)))
        snippet = inText ? fields.find((f) => f.low.includes(inText))?.raw || (() => around(body, inText) || around(extra, inText)) : ''
      }
    }
    // A slip in a longer word of its name (“Cindreford”), below anything found as typed.
    if (!score && everyWordNear(qq, names)) score = 12
    if (score) {
      const cut = typeof snippet === 'function' ? snippet : undefined
      hits.push({ key: e.id, to: `${pagePath(worldId, e.id)}`, icon: typeLabel(e, world).icon, node: <TypeIcon type={e.type} custom={world?.customTypes?.find((c) => c.id === e.customType)} />, title: e.name, kind: readerLabel(e, world, isGM).one, snippet: (typeof snippet === 'string' && snippet) || e.summary, words: cut, score, gmOnly: isGM && e.visibility === 'gm' })
    }
  }
  for (const x of ready.sessions) {
    const { s, title, titleLow, recap, recapLow, notes, notesLow } = x
    const inTitle = titleLow.includes(q) || (words.length > 1 && allIn(words, [titleLow]))
    const w = recapLow.includes(q) || notesLow.includes(q) ? q : words.find((y) => !titleLow.includes(y)) ?? q
    if (inTitle || recapLow.includes(q) || notesLow.includes(q) || allIn(words, [titleLow, recapLow, notesLow]))
      hits.push({ key: s.id, to: `${worldPath(worldId)}/s/${s.id}`, icon: '📖', node: <Ico as={BookOpen} />, title, kind: 'Session', snippet: inTitle ? s.date : '', words: inTitle ? undefined : () => around(recap, w) || around(notes, w), score: inTitle ? 50 : 15 })
  }
  for (const { m, name } of ready.maps)
    if (everyWord(qq, [name]) || allIn(words, [name.text])) hits.push({ key: m.id, to: `${worldPath(worldId)}/maps/${m.id}`, icon: '🗺️', node: <Ico as={MapTrifold} />, title: m.name, snippet: 'Map', score: 45 })
  // Clocks live on pages; finding one by its name opens the Clocks screen.
  for (const { e, c, name } of ready.clocks)
    if (everyWord(qq, [name]) || allIn(words, [name.text]))
      hits.push({ key: `clock:${c.id}`, to: `${worldPath(worldId)}/clocks`, icon: '⏳', node: <Ico as={Timer} />, title: c.name, snippet: `Clock, ${c.filled} of ${c.segments} · on ${e.name}`, score: 47 })
  return hits
    .sort((a, b) => b.score - a.score || a.title.localeCompare(b.title))
    .slice(0, 40)
    .map(({ words: cut, ...h }) => (cut ? { ...h, snippet: cut() || h.snippet } : h))
}

/** The same in one go, for a screen that searches once (the public wiki's front page). */
export function searchWorld(query: string, { worldId, world, entities, sessions, maps, isGM }: { worldId: string; world?: World | null; entities: Entity[]; sessions: Session[]; maps: WorldMap[]; isGM: boolean }): Hit[] {
  return searchReady(query, readyWorld({ entities, sessions, maps, isGM }), { worldId, world })
}

/** Other words for a kind of page in "new …": what its button says, and what it used to be called. */
const NEW_WORDS: Partial<Record<Entity['type'], string[]>> = {
  npc: ['person', 'character'],
  location: ['location'],
  shop: ['tavern', 'inn'],
}

/** A search place with its names and words folded once (they're read again on every key). */
export interface ReadyPlace {
  p: NavPlace
  names: Folded[]
  words: Folded
}
export const readyPlaces = (places: NavPlace[]): ReadyPlace[] => places.map((p) => ({ p, names: [p.title, ...(p.names ?? [])].map((n) => folded(n)), words: folded(p.words) }))

/** Where a place comes for each way it matched (src/finder.ts): a place named so before pages that only mention it. */
const PLACE_SCORE: Record<number, number> = { [RANK.exact]: 95, [RANK.starts]: 90, [RANK.word]: 75, [RANK.names]: 72, [RANK.any]: 70, [RANK.nearName]: 47, [RANK.near]: 45 }

/** Things to do rather than pages to open: "new npc", "clocks", "settings"… */
function commandHits(query: string, world: World | null | undefined, isGM: boolean, places: ReadyPlace[], create: (type: Entity['type'], customType?: string) => void, phone = false): Hit[] {
  const qq = readQuery(query)
  const { q } = qq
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
      // Its whole name typed (“person”) comes before a tool that only has the word (FRAME-4), still after a list named so.
      const whole = !wantsNew && words.includes(q)
      hits.push({ key: `new:${type}:${custom ?? ''}`, to: '', icon: '+', node: <Ico as={Plus} />, title: `New ${newWord(one, type)}`, snippet: 'Make a new page', score: wantsNew ? 120 : whole ? 85 : 55, run: () => create(type, custom) })
    }
  }
  // Every area, tab, More item and tool the viewer has (src/nav.ts), found by its name or the names it used to have.
  // Words match from their start ("end" finds Wrap up's "end of session", not "calendar"). A place found
  // by its own words ranks above pages that only mention them; only a page named that comes first.
  for (const { p, names, words } of places) {
    let score = PLACE_SCORE[rankOf(qq, names, words)] ?? 0
    if (!score) continue
    // A place that opens a second browser tab (the TV screen) is never the one Enter opens by surprise.
    if (p.external) score -= 15
    // A map's tools are behind “All tools” on a phone; a tool that needs a session says so before there is one.
    const where = (phone && p.wherePhone) || p.where
    hits.push({ key: `go:${p.title}:${p.to}`, to: p.to, icon: '→', node: <Ico as={ArrowRight} />, title: p.title, snippet: p.planFirst ? PLAN_FIRST : where ? `Go to ${where}` : ((phone && p.notePhone) || p.note || 'Open'), score, external: p.external, ...(p.shortcuts ? { run: showShortcuts } : {}) })
  }
  return hits
}

/** A name that could be a page's: it has a letter and isn't a sentence. */
const couldBeName = (text: string) => /\p{L}/u.test(text) && text.length <= 80

/**
 * Nothing in the world has these words (FRAME-34): make the page, as one of the likeliest kinds. It opens
 * the editor with the name filled in, as “New person” does, and nothing is kept until it is saved.
 */
function makeHits(name: string, world: World | null | undefined, create: (type: Entity['type'], name: string) => void): Hit[] {
  return kindsFor(MAKE_TYPES, !!world && buildingWorlds.has(world.id))
    .slice(0, 4)
    .map((t) => ({ key: `make:${t}`, to: '', icon: '+', node: <TypeIcon type={t} />, title: `New ${newWord(kindLabel(t, world?.id).one, t)}: ${name}`, snippet: 'Opens the editor. Nothing is kept until you save.', score: 0, run: () => create(t, name) }))
}

/** Everything the search looks through, for the current viewer. */
export function useSearchable(worldId: string) {
  const { isGM, canSee } = useViewMode()
  const all = useVisibleEntities(worldId)
  const allSessions = useWorldSessions(worldId)
  const maps = useLiveQuery(() => db.maps.where({ worldId }).toArray(), [worldId])
  // The GM narrowed to one campaign (the Campaign box): its pages and sessions, and the shared world's.
  const camp = useCampaignFilter(worldId)
  const entities = useMemo(() => (stillReading(all) ? all : camp.pick(all)), [all, camp.campaignId]) // eslint-disable-line react-hooks/exhaustive-deps
  const sessions = useMemo(() => (camp.campaignId ? allSessions.filter((x) => x.campaignId === camp.campaignId) : allSessions), [allSessions, camp.campaignId])
  const seen = useMemo(() => (maps ?? []).filter((m) => canSee(m.visibility)), [maps, isGM]) // eslint-disable-line react-hooks/exhaustive-deps
  return useMemo(() => ({ entities, sessions, maps: seen, isGM }), [entities, sessions, seen, isGM])
}

/** The search box: a pop-up with results as you type. Enter opens the first one. */
export function QuickSearch({ worldId, world, onClose, onStart }: { worldId: string; world?: World | null; onClose: (opened?: boolean) => void; onStart?: (session: Session) => void }) {
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  /** With only pages to make, no line is lit until an arrow, the pointer or a first Enter lights one: Enter pressed by habit makes nothing. */
  const [stepped, setStepped] = useState(false)
  /** The box itself: words an answer puts in it (an example) leave the typing there. */
  const box = useRef<HTMLInputElement>(null)
  const navigate = useGuardedNavigate()
  const data = useSearchable(worldId)
  const create = useCreatePage(world)
  const frame = useFrameContext()
  const facts = frame?.facts
  // What search reads is folded once per change of the world, not on every key (SPEED-3), and the
  // results follow the box a moment later, so a letter is drawn first in a big world.
  const ready = useMemo(() => readyWorld(data), [data])
  const placeList = useMemo(() => (facts ? navPlaces(facts) : []), [facts])
  const places = useMemo(() => readyPlaces(placeList), [placeList])
  const toPlayer = usePlayerSwitch(world)
  const typing = useDeferredValue(query)
  const found = useMemo(() => searchReady(typing, ready, { worldId, world }), [typing, ready, worldId, world])
  // Before anything is typed: the pages opened lately on this device, to flip back to.
  const recent = useRecentPages(worldId, data.entities, 8)
  const recentHits: Hit[] = recent.map((e) => ({ key: e.id, to: pagePath(worldId, e.id), icon: typeLabel(e, world).icon, node: <TypeIcon type={e.type} custom={world?.customTypes?.find((c) => c.id === e.customType)} />, title: e.name, snippet: e.summary, score: 0, gmOnly: data.isGM && e.visibility === 'gm' }))
  const phone = onPhone()
  // Answers as you type, and acts after a “>” (src/answers, the owner's 23b): the GM's alone, but for a plain dice roll.
  const answers = useAnswers({ world, entities: data.entities, maps: data.maps, isGM: data.isGM, onText: (t) => (setQuery(t), setActive(0), setStepped(false), box.current?.focus()) })
  const answerHits = (text: string): Hit[] => answers.list(text).map((a) => ({ key: a.key, to: '', icon: '', title: a.title, snippet: a.sub ?? '', score: a.score, answer: a }))
  const acts = (q: ReturnType<typeof readQuery>) => (facts ? actHits(q, { world, facts, sessions: data.sessions, inHandId: frame?.inHandId, phone, navigate, playerView: () => void toPlayer(), startBox: onStart }) : [])
  /** A “>” first: only what search can do (and an answer the words still give), never pages. */
  const doing = (text: string) => answers.gm && text.trim().startsWith('>')
  const listFor = (text: string, pages: Hit[]) => {
    if (doing(text)) return [...answerHits(text), ...acts(readQuery(text.trim().slice(1)))].sort((a, b) => b.score - a.score)
    if (!text.trim()) return recentHits
    const q = readQuery(text)
    const list = [...commandHits(text, world, data.isGM, places, create, phone), ...acts(q)]
    // A worldbuilding world: a game word says why nothing matches and what to do (FRAME-16).
    const hint = !list.length && facts ? gameToolHint(q, facts, placeList) : undefined
    // At most 40 pages, but every matching place and action stays: a big world never pushes them off the list.
    return [...answerHits(text), ...list, ...(hint ? [hint] : []), ...pages].sort((a, b) => b.score - a.score)
  }
  const typed = !!typing.trim()
  const matched = listFor(typing, found)
  // (not while the pages are still being read, and never behind the box: the name offered is the name typed)
  const wanted = typing.trim()
  const making = !matched.length && typed && typing === query && data.isGM && !world?.shared && !doing(typing) && !stillReading(data.entities) && couldBeName(wanted)
  const hits = making ? makeHits(wanted, world, (type, name) => void create(type, undefined, undefined, name)) : matched
  const lit = making && !stepped ? -1 : active
  // Enter opens the lit line. While the list is a key behind the box, the lit line is no line of the
  // list Enter would work out afresh, so it takes that list's first line and nothing further down.
  const hitNow = () => (typing === query ? hits[lit] : listFor(query, searchReady(query, ready, { worldId, world }))[0])
  const open = (h: Hit | undefined) => {
    if (!h) return
    if (h.answer) {
      // A roll made again, or words put in the box, keep it open; anything else closes it first.
      if (!answers.staysOpen(h.answer)) onClose(true)
      return void answers.run(h.answer, navigate)
    }
    onClose(true)
    if (h.run) h.run()
    else if (h.external) window.open(hrefFor(h.to), '_blank', 'noopener')
    else navigate(h.to)
  }
  const dialog = useDialog(onClose)
  const listed = hits.length > 0
  // The lit line is kept in view as the arrows move it (FRAME-11: it went below the list's foot).
  useEffect(() => {
    dialog.current?.querySelector(`#search-hit-${lit}`)?.scrollIntoView({ block: 'nearest' })
  }, [lit, dialog])
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal quick-search" role="dialog" aria-modal="true" aria-label="Search" ref={dialog} tabIndex={-1}>
        <div className="row">
          <input
            ref={box}
            autoFocus
            className="search"
            aria-label="Search"
            aria-controls="search-results"
            aria-autocomplete="list"
            aria-activedescendant={listed && hits[lit] ? `search-hit-${lit}` : undefined}
            placeholder={answers.gm ? (phone ? 'Search, roll, ask, or > to do…' : 'Search, roll “2d6+3”, ask “today”, or type > to do…') : 'Search, or type “new npc”, “clocks”…'}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setActive(0)
              setStepped(false)
            }}
            onKeyDown={(e) => {
              if (making && !stepped && (e.key === 'ArrowDown' || e.key === 'Enter')) setStepped(true)
              else if (e.key === 'ArrowDown') setActive((a) => Math.max(0, Math.min(a + 1, hits.length - 1)))
              else if (e.key === 'ArrowUp') setActive((a) => Math.max(a - 1, 0))
              else if (e.key === 'Enter') open(hitNow())
              else return
              e.preventDefault()
            }}
          />
          <Help topic="search" keep />
        </div>
        <CampaignFilter worldId={worldId} help={false} />
        {answers.gm && !query.trim() && (
          <p className="answer-hint">
            It answers as you type: <code>2d6+3</code> <code>today</code>
            {!answers.building && <> <code>purse</code></>}. Type <code>&gt;</code> to see what it can do.
          </p>
        )}
        {!typed && hits.length > 0 && <h3 className="search-recent-head small muted">Recently opened</h3>}
        {(typed || hits.length > 0) && (
          <ul className="search-results" id="search-results" role="listbox" aria-label={typed ? 'Results' : 'Recently opened'}>
            {making && <li className="muted" role="option" aria-selected="false" aria-disabled="true">Nothing matches. Make a page called “{wanted}”?</li>}
            {hits.map((h, i) => (
              <li key={h.key} id={`search-hit-${i}`} role="option" aria-selected={i === lit} className={i === lit ? 'active' : ''}>
                <button className="link" tabIndex={-1} onMouseEnter={() => (setActive(i), setStepped(true))} onClick={() => open(h)}>
                  {h.answer ? answers.Row && <answers.Row answer={h.answer} active={i === lit} phone={phone} /> : (<>
                  <strong className="row">
                    {h.node ?? h.icon} {h.title}
                    {h.gmOnly && <VisibilityBadge value="gm" />}
                  </strong>
                  {(h.kind || h.snippet) && (
                    <span className="muted small result-line">
                      {h.kind && <b className="hit-kind">{h.kind}</b>}
                      {h.kind && h.snippet && ' · '}
                      {h.snippet}
                    </span>
                  )}
                  </>)}
                </button>
              </li>
            ))}
            {hits.length === 0 && <li className="muted" role="option" aria-selected="false" aria-disabled="true">{doing(query) ? (answers.building ? 'Nothing to answer or do for that. Try >2d6, >today or >+1 day.' : 'Nothing to answer or do for that. Try >2d6, >+1 day, >give …, >show …') : 'Nothing matches.'}</li>}
          </ul>
        )}
      </div>
    </div>
  )
}

/** The top bar's search button, plus Ctrl+K / ⌘K to open the search from anywhere in the world. */
export function SearchButton({ worldId, world }: { worldId: string; world?: World | null }) {
  const { HELP } = useTips()
  const [open, setOpen] = useState(false)
  // “Start playing #4 …” from search opens the same box the button does (FRAME-3), once search has closed.
  const [starting, setStarting] = useState<Session>()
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
      {open && <QuickSearch worldId={worldId} world={world} onClose={close} onStart={setStarting} />}
      {starting && <StartPlayingBox session={starting} onClose={() => setStarting(undefined)} />}
    </>
  )
}
