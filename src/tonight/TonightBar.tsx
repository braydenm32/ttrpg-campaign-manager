import { useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { Archive, CaretDown, MagnifyingGlass, X } from '@phosphor-icons/react'
import { db, type Entity, type Pin, type Session, type World, type WorldMap } from '../db'
// The hook alone: the engine (its sums, acts and rows) comes the first time something is typed (src/answers/useAnswers.ts).
import { useAnswers } from '../answers/useAnswers'
import type { Answer } from '../answers/answers'
import { setKept } from '../ai/kept'
import { aiHidden } from '../ai/hidden'
import { Ico } from '../icons'
import { Help } from '../help'
import { onPhone } from '../onPhone'
import { worldPath } from '../paths'
import { asksArchivist, pagesAnswering, panelsFor, type TonightPanel } from './panels'

/** One line the arrows and Enter can reach: an answer of the engine, a panel to open, or the Archivist. */
type Line = { key: string; answer: Answer } | { key: string; panel: TonightPanel } | { key: string; ask: string }

const NO_MAPS: WorldMap[] = []
const NO_PINS: Pin[] = []

const shorten = (text: string, n: number) => (text.length > n ? `${text.slice(0, n).trimEnd()}…` : text)

/**
 * Tonight's one bar, “Find, roll or ask…” (the owner's 3c): the answers of the engine search uses
 * (src/answers: a roll, the date, the purse, how far, a table, a beast, a rule as typed; give, show and
 * +1 day only after “>”, and Enter on a roll rolls again into What happened), the Lectern's panels by
 * name (“loot” opens Party loot in the drawer), the world's pages found by the app's one matcher, by name or by
 * what they are (“headman”), and shown in place (`found`, the Lectern's own FoundPages), and a question taken to the Archivist's box (only for
 * words ending in “?” or words that found nothing, never with AI tools hidden). Nothing here keeps
 * anything new: the acts are the engine's, each with its Undo. While the bar sits idle (no focus, no
 * words) it reads nothing: the maps and pins are read once each time it wakes, never watched.
 */
export function TonightBar({ world, session, entities, cloud, open, found }: { world: World; session: Pick<Session, 'id' | 'number' | 'campaignId'>; entities: Entity[]; cloud: boolean; open: (id: string) => void; found: (pages: Entity[], said: Map<string, string>) => ReactNode }) {
  const [text, setText] = useState('')
  // The line the arrows picked; none picked, the first (never the Archivist while pages show).
  const [picked, setPicked] = useState<number | null>(null)
  // The answers show under the bar while it has the focus or the pointer is on them; a click elsewhere puts them away.
  const [shown, setShown] = useState(true)
  const [focused, setFocused] = useState(false)
  const navigate = useNavigate()
  const box = useRef<HTMLInputElement>(null)
  const wrap = useRef<HTMLDivElement>(null)
  // Awake while it has the focus or words: only then are the maps and pins read, once.
  const awake = focused || !!text
  const [kept, setRead] = useState<{ maps: WorldMap[]; pins: Pin[] }>()
  // Idle, what was read is let go (a world's maps hold their drawings).
  const read = awake ? kept : undefined
  useEffect(() => {
    if (!awake) return
    let gone = false
    void Promise.all([db.maps.where({ worldId: world.id }).toArray(), db.pins.where({ worldId: world.id }).toArray()]).then(([maps, pins]) => !gone && setRead({ maps, pins }))
    return () => {
      gone = true
      setRead(undefined)
    }
  }, [awake, world.id])
  const answers = useAnswers({
    world,
    entities,
    maps: read?.maps ?? NO_MAPS,
    pins: read?.pins ?? NO_PINS,
    idle: !awake,
    // A roll made again is noted in this Lectern's own session, started or not.
    playing: session,
    isGM: true,
    onText: (t) => {
      setText(t)
      setPicked(null)
      box.current?.focus()
    },
  })
  const Row = answers.Row
  const noAi = aiHidden(world)
  // What is drawn follows the box a moment later, so a key is never lost to a slow redraw in a big world.
  const typed = useDeferredValue(text)
  const pages = useMemo(() => pagesAnswering(typed, entities), [typed, entities])
  const linesFor = (t: string): Line[] => {
    const q = t.trim()
    if (!q) return []
    const list: Line[] = answers.list(t).map((a) => ({ key: `a:${a.key}`, answer: a }))
    for (const p of panelsFor(t, cloud)) list.push({ key: `p:${p.id}`, panel: p })
    if (answers.gm && !noAi && asksArchivist(t, list.length > 0 || pagesAnswering(t, entities).length > 0)) list.push({ key: 'ask', ask: q })
    return list
  }
  /** The line Enter takes with none picked: the first, unless that is the Archivist while pages show. */
  const firstLit = (list: Line[], t: string) => (list.length && !('ask' in list[0] && pagesAnswering(t, entities).length) ? 0 : -1)
  const lines = linesFor(typed)
  const active = picked ?? firstLit(lines, typed)
  const query = text.trim()

  // “/” puts the cursor in the bar from anywhere on Tonight (not while typing in another box).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement)?.closest?.('input, textarea, select, [contenteditable]:not([contenteditable="false"])')) return
      e.preventDefault()
      box.current?.focus()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  useEffect(() => {
    const away = (e: PointerEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) setShown(false)
    }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [])

  const clear = () => {
    setText('')
    setPicked(null)
  }
  const run = (l: Line | undefined) => {
    if (!l) return
    if ('panel' in l) {
      clear()
      return open(l.panel.id)
    }
    if ('ask' in l) {
      // The question waits in the Archivist's own box: nothing is sent until the GM asks it there.
      setKept(`ask:${world.id}:draft`, l.ask)
      clear()
      return navigate(`${worldPath(world.id)}/archivist`)
    }
    if (!answers.staysOpen(l.answer)) clear()
    void answers.run(l.answer, navigate)
  }
  // Enter goes by what is in the box now, not a list a key behind it; with no line lit it does nothing.
  const enter = () => {
    if (typed === text) return run(lines[active])
    const now = linesFor(text)
    run(now[firstLit(now, text)])
  }
  const lit = lines[active]
  const hint = lit ? ('answer' in lit ? lit.answer.enter : 'panel' in lit ? `open ${lit.panel.label}` : 'take it to the Archivist') : ''

  return (
    <div className="tonight-answer-wrap" ref={wrap}>
      <form
        className="tonight-answer"
        role="search"
        onSubmit={(e) => {
          e.preventDefault()
          enter()
        }}
      >
        <Ico as={MagnifyingGlass} />
        <input
          ref={box}
          type="search"
          value={text}
          onFocus={() => {
            setShown(true)
            setFocused(true)
          }}
          onBlur={() => setFocused(false)}
          onChange={(e) => {
            setText(e.target.value)
            setPicked(null)
            setShown(true)
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') setPicked(Math.min(active + 1, Math.max(0, lines.length - 1)))
            else if (e.key === 'ArrowUp') setPicked(Math.max(active - 1, 0))
            else if (e.key === 'Escape' && text) clear()
            else return
            // Handled here (an Escape that only cleared the bar doesn't close the drawer too); with the bar empty it does.
            e.preventDefault()
          }}
          placeholder={onPhone() ? 'Find, roll or ask…' : 'Find, roll or ask… a name, “headman”, 2d6+3, “loot”, or a question'}
          aria-label="Find, roll or ask"
          aria-controls={query && shown ? 'tonight-answers' : undefined}
          aria-autocomplete="list"
          aria-activedescendant={shown && lit ? `tonight-line-${active}` : undefined}
        />
        {hint && <span className="tonight-enter muted small">Enter: {hint}</span>}
        {query && (
          <button type="button" className="ghost small" aria-label="Clear the bar" onClick={() => (clear(), box.current?.focus())}>
            <Ico as={X} />
          </button>
        )}
        <Help topic="tonightBar" keep />
      </form>
      {query && shown && (
        <div className="card tonight-answers" id="tonight-answers">
          {lines.length > 0 && (
            <ul className="tonight-lines" role="listbox" aria-label="Answers">
              {lines.map((l, i) => (
                <li key={l.key} id={`tonight-line-${i}`} role="option" aria-selected={i === active} className={i === active ? 'active' : ''}>
                  <button type="button" className="link" tabIndex={-1} onMouseEnter={() => setPicked(i)} onClick={() => run(l)}>
                    {'answer' in l ? (
                      Row && <Row answer={l.answer} active={i === active} phone={onPhone()} />
                    ) : 'panel' in l ? (
                      <span className="tonight-answer-line">
                        <Ico as={CaretDown} /> Open <b>{l.panel.label}</b> <span className="muted small">in the drawer beside the scene</span>
                      </span>
                    ) : (
                      <span className="tonight-answer-line">
                        <Ico as={Archive} /> Ask the Archivist: <b>“{shorten(l.ask, 60)}”</b> <span className="muted small">waits in its box; your secrets too, just you</span>
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {pages.length > 0 && found(pages.map((x) => x.p), new Map(pages.flatMap((x) => (x.said ? [[x.p.id, x.said]] : []))))}
          {!lines.length && !pages.length && (
            <p className="muted small tonight-none">{query.startsWith('>') ? 'Nothing to do for that. Try >2d6, >+1 day, >give …, >show …' : 'Nothing found. Keep typing: a name, what somebody is, some dice, a panel, or a question.'}</p>
          )}
        </div>
      )}
    </div>
  )
}
