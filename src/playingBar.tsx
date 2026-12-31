import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { BookOpenText, CaretDown, CaretUp, Eye, Presentation, Toolbox } from '@phosphor-icons/react'
import { blankLectern, ENTITY_LABELS, type Combatant, type Entity, type LecternState, type Session, type World } from './db'
import { DiceRoller, RollResult, SaidRoll } from './diceRoller'
import { useGameSystem, useSessionSystem } from './gameSystem'
import { Help } from './help'
import { Ico, TypeIcon } from './icons'
import { byKeyboard } from './keepFocus'
import { pagePath, worldPath } from './paths'
import { Said } from './said'
import { addNoteLine, editLectern, lastNoteLines, noteDraftKey, rollOnLectern, sendRoll, stepTurn, turnNow } from './playing'
import { useLiveSession } from './cloud/table'
import { useVisibleEntities } from './hooks'
import { markSaved, toast } from './undo'
import { usePlayingSession } from './playingSession'
import './playingBar.css'

// The sound player comes with the first screen that plays something, never with the app itself.
const MusicStop = lazy(() => import('./sound/MusicStop'))
// (as the app's other ways to it do, src/happenedLater.tsx)
const HappenedChip = lazy(() => import('./happened/HappenedChip').then((m) => ({ default: m.HappenedChip })))
const KitMusic = lazy(() => import('./sound/KitMusic'))

/**
 * The playing bar: what follows the GM off the Lectern while a session is being played. A thin bar
 * at the foot of every GM screen (above the areas on a phone) with Back to Play, whose turn it is
 * with Next, and a quick note for “What happened”. Its one “Table kit” button pops the whole kit up
 * at once (the fight order with hit points to change, the dice, the music, the notes so far, Show players
 * and the Bookmarks) and folds it away again.
 * On a laptop the kit is a dock on the right; on a phone it's one sheet over the page. The bar never moves when the kit
 * opens, so Next stays in one place. It isn't shown on that session's Lectern, which has it all.
 * Everything here is GM-only and changes the same session the Lectern does.
 */

/** Whether the kit is popped up, kept for this tab so it stays up as you go from page to page. */
const KIT_KEY = 'playingBar.kit'
function useKitOpen() {
  const [open, setOpenState] = useState(() => {
    try {
      return sessionStorage.getItem(KIT_KEY) === '1'
    } catch {
      return false
    }
  })
  const setOpen = (v: boolean) => {
    setOpenState(v)
    try {
      if (v) sessionStorage.setItem(KIT_KEY, '1')
      else sessionStorage.removeItem(KIT_KEY)
    } catch {
      // Not kept this time.
    }
  }
  return [open, setOpen] as const
}

const isPhone = () => typeof window !== 'undefined' && window.matchMedia('(max-width: 800px)').matches

export function PlayingBar({ world }: { world: World }) {
  const session = usePlayingSession(world.id)
  const { pathname } = useLocation()
  const onItsLectern = !!session && new RegExp(`/s/${session.id}/lectern/?$`).test(pathname)
  if (!session || onItsLectern) return null
  return <Bar world={world} session={session} />
}

function Bar({ world, session }: { world: World; session: Session }) {
  const { pathname } = useLocation()
  const [open, setOpen] = useKitOpen()
  const lectern: LecternState = { ...blankLectern(), ...session.lectern }
  const edit = editLectern(session.id)
  const system = useGameSystem(world, session.campaignId)
  const turn = turnNow(lectern, system)
  const play = `${worldPath(world.id)}/s/${session.id}/lectern`

  // The kit stands before the bar, so opened from the keyboard it takes the focus; folded from inside, its button gets it back.
  const dock = useRef<HTMLDivElement>(null)
  const [byKeys, setByKeys] = useState(false)
  useEffect(() => {
    if (open && byKeys) dock.current?.querySelector<HTMLElement>('.table-kit')?.focus()
  }, [open, byKeys])
  const fold = () => {
    if (dock.current?.querySelector('.table-kit')?.contains(document.activeElement)) dock.current.querySelector<HTMLElement>('.play-kit')?.focus()
    setOpen(false)
  }

  // On a phone the kit covers the page, so it folds away once you've gone where it sent you.
  useEffect(() => {
    if (isPhone()) setOpen(false)
    // Only when the address changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname])
  // Escape folds it away (unless you're in the middle of typing in one of its boxes).
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      if ((e.target as HTMLElement | null)?.closest?.('input, textarea, select')) return
      fold()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const next = () => void stepTurn(edit, 1, system)
  return (
    <>
      {open && <button type="button" className="kit-backdrop phone-only" aria-label="Fold the table kit away" tabIndex={-1} onClick={() => setOpen(false)} />}
      <div className={`playing-dock ${open ? 'kit-open' : ''}`} ref={dock}>
        {open && <TableKit world={world} session={session} lectern={lectern} play={play} onFold={fold} />}
        <section className="playing-bar" aria-label="Playing bar">
          <Link className="button play-back" to={play} title={`Back to the Lectern for #${session.number} ${session.title}`} aria-label="Back to Play">
            <Ico as={BookOpenText} /> <span className="play-back-words">Back to Play</span>
            <span className="play-back-short">Play</span>
          </Link>
          <Said at={turn ? `${turn.round} ${turn.now.id}` : ''} text={turn ? `${turn.now.name}’s turn, round ${turn.round}` : ''} />
          <div className="play-turn">
            {turn ? (
              <>
                <span className="muted play-round">Round {turn.round}</span>
                <b className="play-now">
                  <span className="play-arrow" aria-hidden="true">▶</span> <NumberedName name={turn.now.name} />
                </b>
                {turn.next && <span className="muted play-then">then {turn.next.name}</span>}
              </>
            ) : (
              <>
                <span className="muted play-round">Playing</span>
                <b className="play-now">
                  <span className="play-name">
                    #{session.number} {session.title}
                  </span>
                </b>
              </>
            )}
            <Help topic="playingBar" />
          </div>
          {turn && (
            <button type="button" className="primary play-next" onClick={next} title="Pass the turn on (the same as Next turn on the Lectern)">
              Next <span aria-hidden="true">▶</span>
            </button>
          )}
          <Suspense fallback={null}>
            <MusicStop className="play-music" />
          </Suspense>
          <BarNote session={session} className="not-phone" />
          <button
            type="button"
            className={`play-kit ${open ? 'on' : ''}`}
            aria-expanded={open}
            aria-label={open ? 'Fold the table kit away' : 'Pop up the table kit'}
            title={open ? 'Fold the table kit away' : 'The turn order and hit points, dice, music, notes so far and Bookmarks, all at once'}
            onClick={(e) => {
              setByKeys(byKeyboard(e))
              setOpen(!open)
            }}
          >
            <Ico as={open && isPhone() ? CaretDown : Toolbox} className="play-kit-icon" />
            <span className="play-kit-words">Table kit</span>
            <span className="play-kit-short">{open ? 'Fold' : 'Kit'}</span>
            <Ico as={open ? CaretDown : CaretUp} className="play-kit-caret" />
          </button>
        </section>
      </div>
    </>
  )
}

/** The quick note: a line for “What happened”, with the time. Shares its unsent words with the Lectern's quick note. */
function BarNote({ session, className = '', quiet = false }: { session: Session; className?: string; /** No “Added” note (the kit shows the line itself). */ quiet?: boolean }) {
  const key = noteDraftKey(session.id)
  const [text, setTextState] = useState(() => {
    try {
      return sessionStorage.getItem(key) ?? ''
    } catch {
      return ''
    }
  })
  const setText = (v: string) => {
    setTextState(v)
    try {
      if (v) sessionStorage.setItem(key, v)
      else sessionStorage.removeItem(key)
    } catch {
      // Not kept this time.
    }
  }
  // The line just added, for the offer to record it.
  const [added, setAdded] = useState('')
  return (
    <form
      className={`play-note ${className}`}
      onSubmit={async (e) => {
        e.preventDefault()
        const line = text.trim()
        if (!line) return
        await addNoteLine(session.id, line)
        setText('')
        setAdded(line)
        markSaved()
        if (!quiet) toast(`Added to What happened in #${session.number}.`)
      }}
    >
      <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Quick note…" aria-label="Quick note" title="Enter adds it to What happened, with the time" />
      <button disabled={!text.trim()}>Add</button>
      {/* “Marta died in the night”: the same offer as the Lectern's quick note, on any page (JOURNEYS-20). */}
      {(text || added) && (
        <Suspense fallback={null}>
          <HappenedChip text={text || added} added={!text} worldId={session.worldId} sessionId={session.id} campaignId={session.campaignId} onRecorded={() => (setText(''), setAdded(''))} onDismiss={() => setAdded('')} />
        </Suspense>
      )}
    </form>
  )
}

/** A name whose number at the end is never cut away: “Glass-sick dig… 2”. */
function NumberedName({ name }: { name: string }) {
  const [, words = name, no] = /^(.*\S)(\s+#?\d+)$/.exec(name) ?? []
  return (
    <>
      <span className="play-name" title={name}>{words}</span>
      {no && <span className="play-name-no">{no}</span>}
    </>
  )
}

/** The whole kit, popped up at once. */
function TableKit({ world, session, lectern, play, onFold }: { world: World; session: Session; lectern: LecternState; play: string; onFold: () => void }) {
  const entities = useVisibleEntities(world.id)
  const system = useGameSystem(world, session.campaignId)
  return (
    <aside className="table-kit" aria-label="Table kit" tabIndex={-1}>
      <div className="kit-head not-phone">
        <h2>
          <Ico as={Toolbox} /> Table kit <Help topic="tableKit" />
        </h2>
        <button type="button" className="ghost small kit-fold" aria-label="Fold the kit away" title="Fold the kit away" onClick={onFold}>
          <Ico as={CaretDown} />
        </button>
      </div>
      <KitFight sessionId={session.id} lectern={lectern} play={play} system={system} />
      <KitDice world={world} session={session} lectern={lectern} />
      <section className="kit-part kit-note phone-only">
        <h3 className="kit-label">Quick note</h3>
        <BarNote session={session} quiet />
        <NotesSoFar session={session} n={1} />
      </section>
      <section className="kit-part not-phone">
        <h3 className="kit-label">Notes so far</h3>
        <NotesSoFar session={session} n={2} />
      </section>
      <Suspense fallback={null}>
        <KitMusic worldId={world.id} />
      </Suspense>
      <Link className="button kit-show" to={`${worldPath(world.id)}/handouts`}>
        <Ico as={Presentation} /> Show players…
      </Link>
      <KitBookmarks world={world} entities={entities} />
    </aside>
  )
}

/**
 * The fight: the round and the fighters from whoever's turn it is, three until “Show all”. A tap on one
 * with hit points opens −5 / −1 / +1 under it (SESSION-39): the Lectern's own change, with its one Undo.
 */
function KitFight({ sessionId, lectern, play, system }: { sessionId: string; lectern: LecternState; play: string; system: string }) {
  const [every, setEvery] = useState(false)
  const [open, setOpen] = useState<string>()
  const all = lectern.combat.combatants
  if (!all.length) return null
  const turn = turnNow(lectern, system)
  const round = turn ? [...turn.order.slice(turn.at), ...turn.order.slice(0, turn.at)] : []
  const shown = every ? round : round.slice(0, 3)
  // (fetched on the first press: the Lectern's fight rows are not part of the first page)
  const hit = (c: Combatant, d: number) => void import('./fighters').then((m) => m.nudgeHp(editLectern(sessionId), c, d))
  return (
    <section className="kit-part kit-fight">
      <div className="kit-label-row">
        <h3 className="kit-label">{turn ? `Fight · round ${turn.round}` : 'Fight · not started'}</h3>
        <Link className="small" to={`${play}?at=lectern-initiative`}>
          On the Lectern
        </Link>
      </div>
      {turn ? (
        <>
          <ol className="kit-order">
            {shown.map((c) => (
              <KitFighter key={c.id} c={c} now={c.id === turn.now.id} open={open === c.id} toggle={() => setOpen(open === c.id ? undefined : c.id)} hit={(d) => hit(c, d)} />
            ))}
          </ol>
          {round.length > 3 && (
            <button type="button" className="link small kit-every" aria-expanded={every} onClick={() => setEvery(!every)}>
              {every ? 'Show three' : `Show all ${round.length}`}
            </button>
          )}
        </>
      ) : (
        <p className="muted small">Start it on the Lectern, then Next is on this bar.</p>
      )}
    </section>
  )
}

function KitFighter({ c, now, open, toggle, hit }: { c: Combatant; now: boolean; open: boolean; toggle: () => void; hit: (d: number) => void }) {
  const hp = c.hp ?? null
  const most = c.maxHp ?? hp
  const pct = hp !== null && most ? Math.max(0, Math.min(100, Math.round((hp / most) * 100))) : undefined
  const [, words = c.name, no] = /^(.*\S)\s+(#?\d+)$/.exec(c.name) ?? []
  const row = (
    <>
      <span className="kit-init muted">{c.init ?? '–'}</span>
      {now && (
        <span className="play-arrow" aria-hidden="true">
          ▶
        </span>
      )}
      {/* (the number at its end stays when the name is cut, as on the bar) */}
      <span className="kit-name" title={c.name}>{words}</span>
      {no && <span className="kit-name-no">{no}</span>}
      <span className="kit-gap" />
      {pct !== undefined && (
        <span className="kit-hp-bar" aria-hidden="true">
          <span className={pct <= 25 ? 'low' : pct <= 50 ? 'mid' : ''} style={{ width: `${pct}%` }} />
        </span>
      )}
      {hp !== null && <span className="kit-hp muted" title="Hit points now / most">{`${hp}/${most ?? hp}`}</span>}
    </>
  )
  return (
    <li aria-current={now ? 'true' : undefined}>
      {hp === null ? (
        <div className={`kit-fighter side-${c.side} ${now ? 'now' : ''}`}>{row}</div>
      ) : (
        <button type="button" className={`kit-fighter side-${c.side} ${now ? 'now' : ''}`} aria-expanded={open} title={`Change ${c.name}’s hit points`} onClick={toggle}>
          {row}
          <Ico as={open ? CaretUp : CaretDown} className="kit-open" />
        </button>
      )}
      {open && hp !== null && (
        <div className="kit-hit" role="group" aria-label={`Hit points of ${c.name}`}>
          {[-5, -1, 1].map((d) => (
            <button key={d} type="button" aria-label={`${d < 0 ? 'Damage' : 'Heal'} ${c.name} by ${Math.abs(d)}`} onClick={() => hit(d)}>
              {d > 0 ? `+${d}` : `−${-d}`}
            </button>
          ))}
        </div>
      )}
    </li>
  )
}

/** The dice: the same quick buttons and box as the Lectern's, and the newest roll, which can go to players. */
function KitDice({ world, session, lectern }: { world: World; session: Session; lectern: LecternState }) {
  const system = useSessionSystem(world, session)
  const live = useLiveSession(world.id) === session.id && !!world.cloud?.enabled && !lectern.share?.off
  // Players already see every roll when the GM chose that in Players' Common Room; otherwise the eye sends this one.
  const autoShare = live && !!lectern.share?.rolls
  const shareTo = autoShare ? world.id : undefined
  const edit = editLectern(session.id)
  const last = lectern.rolls[0]
  const [sent, setSent] = useState<string>()
  return (
    <section className="kit-part kit-dice">
      <h3 className="kit-label">Dice</h3>
      <DiceRoller system={system} log={[]} big={false} className="kit-roller" onRoll={(r) => void rollOnLectern(edit, r, shareTo)} />
      <SaidRoll r={last} />
      {last && (
        <div className="kit-roll">
          <RollResult r={last} />
          {live && !autoShare && (
            <button
              type="button"
              className="kit-show-roll"
              aria-label="Show this roll to players"
              title="Show this roll to players"
              disabled={sent === last.id}
              onClick={async () => {
                await sendRoll(world.id, last)
                setSent(last.id)
                toast('Players see that roll.')
              }}
            >
              <Ico as={Eye} />
            </button>
          )}
        </div>
      )}
    </section>
  )
}

/** The last lines of “What happened”, newest first, with the time the quick note gave them. */
function NotesSoFar({ session, n }: { session: Session; n: number }) {
  const lines = lastNoteLines(session.happened, n)
  if (!lines.length) return <p className="muted small kit-empty">Nothing noted yet.</p>
  return (
    <ul className="kit-notes">
      {lines.map((l, i) => {
        const m = l.match(/^(\d{1,2}[:.]\d{2}(?:\s?[ap]\.?m\.?)?)\s+(.*)$/i)
        return (
          <li key={i}>
            {m ? (
              <>
                <span className="muted">{m[1]}</span> · {m[2]}
              </>
            ) : (
              l
            )}
          </li>
        )
      })}
    </ul>
  )
}

/** The pages pinned in Bookmarks (the Lectern's panel), one tap away; the one open now is marked. */
function KitBookmarks({ world, entities }: { world: World; entities: Entity[] }) {
  const { pathname } = useLocation()
  const ids = world.gmScreen?.pages ?? []
  const pages = ids.map((id) => entities.find((e) => e.id === id)).filter((e): e is Entity => !!e)
  return (
    <section className="kit-part kit-bookmarks">
      <h3 className="kit-label">Bookmarks</h3>
      {!pages.length ? (
        <p className="muted small kit-empty">Pin pages you look up every session in Bookmarks on the Lectern.</p>
      ) : (
        <ul>
          {pages.map((e) => {
            const to = pagePath(world.id, e.id)
            const here = pathname === to
            return (
              <li key={e.id}>
                <Link to={to} aria-current={here ? 'page' : undefined} className={here ? 'here' : ''}>
                  <TypeIcon type={e.type} />
                  <span className="kit-page-name">{e.name}</span>
                  <span className="muted kit-page-kind">{here ? 'open now' : ENTITY_LABELS[e.type]?.one}</span>
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
