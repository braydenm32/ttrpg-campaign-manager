import { revealDue } from './revealDue'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Empty } from './components'
import { db, newId, type Clock, type Entity } from './db'
import { Help } from './help'
import { LecternPanel } from './lecternPanel'
import { useVisibleEntities, useWorld } from './hooks'
import { useReadsAsWiki } from './building'
import { useViewMode } from './viewMode'
import { Ico, TypeIcon } from './icons'
import { ChartPieSlice } from '@phosphor-icons/react'
import { pagePath, worldPath } from './paths'
import { allClocks, clockSize, isTicking, tickingClocks } from './counts'
import { PagePicker } from './PagePicker'
import { sureOnPage } from './SecretNamesWarning'
import { toast } from './undo'
import { cleanCalendar, formatDate } from './calendar'
import { setClockFill } from './worldDate'

/**
 * Progress clocks (as in Blades in the Dark): a circle cut into slices that fill as a plan, a threat
 * or a rival moves on. Clocks live on pages, usually factions or loose threads.
 */

export const CLOCK_SIZES = [4, 6, 8, 12]

async function changeClocks(entityId: string, fn: (list: Clock[]) => Clock[]) {
  await db.entities
    .where('id')
    .equals(entityId)
    .modify((x) => {
      x.clocks = fn(x.clocks ?? [])
      x.updatedAt = Date.now()
    })
}

export const setFilled = (entityId: string, clockId: string, filled: number) =>
  changeClocks(entityId, (l) => l.map((c) => (c.id === clockId ? { ...c, filled: Math.max(0, Math.min(c.segments, filled)) } : c)))

/** The clock itself. Click a slice to fill up to it (click the last filled slice to empty it). */
export function ClockFace({ clock, size = 64, onSet }: { clock: Clock; size?: number; onSet?: (filled: number) => void }) {
  const r = size / 2 - 2
  const c = size / 2
  const n = clockSize(clock)
  const slice = (i: number) => {
    const a0 = (i / n) * Math.PI * 2 - Math.PI / 2
    const a1 = ((i + 1) / n) * Math.PI * 2 - Math.PI / 2
    const large = a1 - a0 > Math.PI ? 1 : 0
    return `M${c},${c} L${c + r * Math.cos(a0)},${c + r * Math.sin(a0)} A${r},${r} 0 ${large} 1 ${c + r * Math.cos(a1)},${c + r * Math.sin(a1)} Z`
  }
  const full = clock.filled >= n
  return (
    <svg className={`clock-face ${full ? 'full' : ''}`} width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`${clock.name}: ${clock.filled} of ${n}`}>
      {Array.from({ length: n }, (_, i) => (
        <path
          key={i}
          d={n === 1 ? `M${c},${c - r} A${r},${r} 0 1 1 ${c - 0.01},${c - r} Z` : slice(i)}
          className={i < clock.filled ? 'filled' : ''}
          onClick={onSet ? () => onSet(clock.filled === i + 1 ? i : i + 1) : undefined}
          style={onSet ? { cursor: 'pointer' } : undefined}
        />
      ))}
    </svg>
  )
}

function ClockRow({ clock, owner, isGM, showOwner, worldId }: { clock: Clock; owner: Entity; isGM: boolean; showOwner?: boolean; worldId: string }) {
  const onSet = isGM ? (f: number) => setFilled(owner.id, clock.id, f) : undefined
  return (
    <div className={`clock-row ${isTicking(clock) ? '' : 'done'}`}>
      <ClockFace clock={clock} onSet={onSet} />
      <div className="clock-info">
        <strong>{clock.name}</strong>
        {isGM && <span className={`clock-seen small ${playersSeeClock(clock, owner) ? 'on' : ''}`}>{clockAudience(clock, owner)}</span>}
        <div className="muted small">
          {clock.filled} of {clockSize(clock)}
          {!isTicking(clock) && ' · it happens!'}
          {showOwner && (
            <>
              {' · '}
              <Link to={`${pagePath(worldId, owner.id)}`}>
                <TypeIcon type={owner.type} /> {owner.name}
              </Link>
            </>
          )}
        </div>
        {isGM && (
          <div className="row small">
            <button className="small" aria-label={`Take a slice off “${clock.name}”`} title="Take a slice off" onClick={() => setFilled(owner.id, clock.id, clock.filled - 1)} disabled={clock.filled <= 0}>
              −
            </button>
            <button className="small" aria-label={`Fill a slice of “${clock.name}”`} title="Fill a slice" onClick={() => setFilled(owner.id, clock.id, clock.filled + 1)} disabled={!isTicking(clock)}>
              +
            </button>
            <label className="inline-check" title="Players can see this clock (on pages they can see)">
              <input
                type="checkbox"
                checked={!!clock.known}
                onChange={async (e) => {
                  const known = e.target.checked
                  if (known && !(await sureOnPage(owner, clock.name))) return
                  await changeClocks(owner.id, (l) => l.map((c) => (c.id === clock.id ? { ...c, known: known || undefined } : c)))
                }}
              />{' '}
              Players know
            </label>
            <FillsByItself clock={clock} owner={owner} />
            <button
              className="ghost small clock-remove"
              title="Remove this clock"
              aria-label={`Remove the clock “${clock.name}”`}
              onClick={async () => {
                const at = (owner.clocks ?? []).findIndex((c) => c.id === clock.id)
                await changeClocks(owner.id, (l) => l.filter((c) => c.id !== clock.id))
                toast(`Clock “${clock.name}” removed.`, () =>
                  changeClocks(owner.id, (l) => {
                    if (l.some((c) => c.id === clock.id)) return l
                    const next = [...l]
                    next.splice(Math.max(0, Math.min(at, next.length)), 0, clock)
                    return next
                  }),
                )
              }}
            >
              ×
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

/**
 * "Fills by itself": a slice every so many days of the world's date (the ritual in six days), filled
 * when the date moves on, with the date's Undo. The schedule is the GM's (gmScreen.clockFills), so
 * players who know the clock still don't learn when it moves.
 */
function FillsByItself({ clock, owner }: { clock: Clock; owner: Entity }) {
  const { world } = useWorld()
  const c = cleanCalendar(world?.calendar)
  if (!world || !c?.today) return null
  const f = world.gmScreen?.clockFills?.[clock.id]
  const every = f?.every ?? 0
  return (
    <label className="inline-check clock-fills" title="Fill a slice by itself as the world’s date moves on. Players never see this schedule.">
      <select value={every} onChange={(e) => setClockFill(world.id, clock.id, owner.id, Number(e.target.value))} aria-label={`How often “${clock.name}” fills by itself`}>
        {FILL_EVERY.map((n) => (
          <option key={n} value={n}>
            {n === 0 ? 'Fills by hand' : n === 1 ? 'A slice every day' : n === 7 ? 'A slice every week' : `A slice every ${n} days`}
          </option>
        ))}
      </select>
      {f && isTicking(clock) && <span className="muted">next {formatDate(c, f.next, false)}</span>}
      <Help topic="clockFills" keep />
    </label>
  )
}

const FILL_EVERY = [0, 1, 2, 3, 4, 5, 6, 7, 10, 14, 30]

/**
 * Who really sees a clock, the way the server decides it: it's marked "Players know" and its page
 * is one they can read. 'all' players, 'some' (the page is revealed to a few by name), or nobody.
 */
export function clockReach(clock: Clock, owner: Entity): 'all' | 'some' | undefined {
  if (!clock.known) return undefined
  if (owner.visibility === 'players' || revealDue(owner)) return 'all'
  return owner.revealedTo?.length ? 'some' : undefined
}

/** Whether any player really sees a clock (see clockReach). */
export const playersSeeClock = (clock: Clock, owner: Entity) => !!clockReach(clock, owner)

/** Who sees a clock, in a few words, for the GM. */
function clockAudience(clock: Clock, owner: Entity) {
  if (!clock.known) return 'GM only'
  const reach = clockReach(clock, owner)
  if (!reach) return `GM only until “${owner.name}” is revealed`
  return reach === 'some' ? 'Some players know' : 'Players know'
}

/** On the Clocks page, under its “+ New clock”: start a clock on any page (a faction, a villain, a loose thread). */
function NewClock({ entities, onClose }: { entities: Entity[]; onClose: () => void }) {
  const [owner, setOwner] = useState('')
  const [name, setName] = useState('')
  const [segments, setSegments] = useState(6)
  return (
    <form
      className="row wrap card new-clock"
      onSubmit={async (e) => {
        e.preventDefault()
        if (!name.trim() || !owner) return
        await changeClocks(owner, (l) => [...l, { id: newId(), name: name.trim(), segments, filled: 0 }])
        onClose()
      }}
    >
      <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="What happens when it fills?" aria-label="What happens when it fills" />
      <PagePicker entities={entities} value={owner} onPick={setOwner} placeholder="On which page? (a faction, a villain…)" />
      <select value={segments} onChange={(e) => setSegments(Number(e.target.value))} aria-label="Slices">
        {CLOCK_SIZES.map((n) => (
          <option key={n} value={n}>
            {n} slices
          </option>
        ))}
      </select>
      <button className="primary" disabled={!name.trim() || !owner}>
        Add
      </button>
      <button type="button" onClick={onClose}>
        Cancel
      </button>
      {/* A clock lives on a page: say so while that is all Add waits for. */}
      {name.trim() && !owner && <span className="small clock-needs-page">Pick the page it belongs to (a faction, a villain, a quest), then Add.</span>}
      <span className="muted small">New clocks are GM only until you tick “Players know”.</span>
    </form>
  )
}

/** The Clocks box on a page. */
export function ClocksBox({ entity, isGM, worldId, noNew }: { entity: Entity; isGM: boolean; worldId: string; noNew?: boolean }) {
  const [name, setName] = useState('')
  const [segments, setSegments] = useState(6)
  const [adding, setAdding] = useState(false)
  const clocks = entity.clocks ?? []
  if (!clocks.length && !isGM) return null
  if (!clocks.length && !adding)
    return (
      <button className="add-extra" onClick={() => setAdding(true)}>
        + New clock
      </button>
    )
  return (
    <section className="clocks">
      <div className="section-header">
        <h2>
          <Ico as={ChartPieSlice} /> Progress clocks <Help topic="clocks" />
        </h2>
        {isGM && !noNew && !adding && <button onClick={() => setAdding(true)}>+ New clock</button>}
      </div>
      <div className="clock-list">
        {clocks.map((c) => (
          <ClockRow key={c.id} clock={c} owner={entity} isGM={isGM} worldId={worldId} />
        ))}
      </div>
      {isGM && adding && (
        <form
          className="row wrap"
          onSubmit={async (e) => {
            e.preventDefault()
            if (!name.trim()) return
            await changeClocks(entity.id, (l) => [...l, { id: newId(), name: name.trim(), segments, filled: 0 }])
            setName('')
            setAdding(false)
          }}
        >
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="What happens when it fills? e.g. The ritual is complete" />
          <select value={segments} onChange={(e) => setSegments(Number(e.target.value))} aria-label="Slices">
            {CLOCK_SIZES.map((n) => (
              <option key={n} value={n}>
                {n} slices
              </option>
            ))}
          </select>
          <button className="primary" disabled={!name.trim()}>
            Add
          </button>
          <button type="button" onClick={() => setAdding(false)}>
            Cancel
          </button>
        </form>
      )}
    </section>
  )
}

export function ClocksPanel({ worldId, entities }: { worldId: string; entities: Entity[] }) {
  const all = tickingClocks(entities)
  return (
    <LecternPanel id="clocks" sectionId="lectern-clocks" name="Progress clocks" keywords="clocks progress countdown plan faction" title={<><Ico as={ChartPieSlice} /> <Link to={`${worldPath(worldId)}/clocks`}>Progress clocks</Link> <Help topic="clocks" /></>}>
      {!all.length && (
        <p className="muted small">
          No clocks running. A clock fills slice by slice as a plan or a threat moves on; start one on the <Link to={`${worldPath(worldId)}/clocks`}>Progress clocks</Link> page.
        </p>
      )}
      <div className="clock-list compact">
        {all.map(({ clock, owner }) => (
          <ClockRow key={clock.id} clock={clock} owner={owner} isGM showOwner worldId={worldId} />
        ))}
      </div>
    </LecternPanel>
  )
}

/** The Clocks page: every ticking clock, by page. */
export default function ClocksPage() {
  const { worldId, world } = useWorld()
  const { isGM } = useViewMode()
  const wiki = useReadsAsWiki(world)
  const entities = useVisibleEntities(worldId)
  const all = allClocks(entities)
  const [making, setMaking] = useState(false)
  // A clock that fills while this page is open stays where it was, under the finger pressing it, until the
  // page is opened again (the owner's answer 16i): every clock seen ticking here is kept in the first grid.
  const [seen, setSeen] = useState<string[]>([])
  const fresh = tickingClocks(entities).map(({ clock }) => clock.id).filter((id) => !seen.includes(id))
  if (fresh.length) setSeen([...seen, ...fresh])
  const ticking = all.filter(({ clock }) => isTicking(clock) || seen.includes(clock.id))
  const done = all.filter(({ clock }) => !isTicking(clock) && !seen.includes(clock.id))
  // The party's clocks are the table's business, not a public wiki link's.
  if (wiki) return <Empty>Clocks are for the players at the table.</Empty>
  return (
    <div className="page clocks-page">
      <header className="page-header">
        <h1>
          <Ico as={ChartPieSlice} /> Progress clocks <Help topic="clocks" />
        </h1>
        {isGM && !making && (
          <button className="primary" onClick={() => setMaking(true)}>
            + New clock
          </button>
        )}
      </header>
      {isGM && (
        // The time of day used to lead this page; it now sits with the world's date. Old links to it land here.
        <p className="muted small clocks-moved">
          These are progress clocks, not the time of day. The time of day is with the world’s date: <Link to={`${worldPath(worldId)}/date`}>Date and time</Link>.
        </p>
      )}
      {isGM && making && <NewClock entities={entities} onClose={() => setMaking(false)} />}
      {all.length === 0 ? (
        <Empty>
          {isGM ? 'No clocks yet. Make one with + New clock above, or from the Progress clocks box on a faction’s, a villain’s or a quest’s page.' : 'Your GM hasn’t shared any clocks.'}
        </Empty>
      ) : (
        <>
          <div className="clock-list clock-grid">
            {ticking.map(({ clock, owner }) => (
              <ClockRow key={clock.id} clock={clock} owner={owner} isGM={isGM} showOwner worldId={worldId} />
            ))}
          </div>
          {done.length > 0 && (
            <>
              <h2>Run out</h2>
              <div className="clock-list clock-grid">
                {done.map(({ clock, owner }) => (
                  <ClockRow key={clock.id} clock={clock} owner={owner} isGM={isGM} showOwner worldId={worldId} />
                ))}
              </div>
            </>
          )}
        </>
      )}
    </div>
  )
}
