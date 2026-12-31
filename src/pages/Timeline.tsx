import { useMemo, useRef, useState } from 'react'
import { Help } from '../help'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Empty, Modal, VisibilityBadge } from '../components'
import { blankEntity, db, newId, type Entity, type TimelineAge, type World } from '../db'
import { stillReading, useVisibleEntities, useWorld } from '../hooks'
import { useViewMode } from '../viewMode'
import { useBuilding, useNoCampaign, useReadsAsWiki } from '../building'
import { MonthGrid } from '../calendar'
import { useWorldSessions } from '../threads'
import { Ico } from '../icons'
import { CalendarBlank, Hourglass } from '@phosphor-icons/react'
import { JumpRow } from '../jump'
import { pagePath, worldPath } from '../paths'
import { newEventOn } from '../newEvent'
import { openNewPage } from '../pendingPages'
import { TextArea } from '../stretch'
import { toast } from '../undo'
import { TimelineLine } from '../timelineLine'
import { ageOfDate, eventDays, eventToday, historyParts, inTimeOrder, whenOf, type Era } from '../timelineScale'

type View = 'line' | 'list' | 'month'

export default function Timeline() {
  const { worldId, world } = useWorld()
  const { isGM } = useViewMode()
  const wiki = useReadsAsWiki(world)
  const building = useBuilding() && isGM
  // A player or reader of a world with no campaign reads it in readers' words (PLAYERS-8): one history.
  const noCampaign = useNoCampaign()
  const oneHistory = building || (!isGM && noCampaign === true)
  const sessions = useWorldSessions(worldId)
  // The view, the month and the place live in the address: Back steps back to the view you had, and a reload keeps it.
  const [params, setParams] = useSearchParams()
  // The Line is the first view where there's room for it; on a phone the List stays first. The address says the view only when it isn't that one.
  const first: View = useMemo(() => (typeof matchMedia === 'function' && matchMedia('(max-width: 800px)').matches ? 'list' : 'line'), [])
  const asked = params.get('view')
  const view: View = asked === 'month' && world?.calendar ? 'month' : asked === 'list' || asked === 'line' ? asked : asked === 'month' ? 'list' : first
  const place = params.get('place') ?? ''
  const monthParam = params.get('month')?.match(/^(-?\d+)-(\d+)$/)
  const month = monthParam ? { year: Number(monthParam[1]), month: Number(monthParam[2]) - 1 } : undefined
  const setParam = (k: string, v: string, step = false) => {
    const next = new URLSearchParams(params)
    if (v) next.set(k, v)
    else next.delete(k)
    if (k === 'view' && !v) next.delete('month')
    setParams(next, { replace: !step })
  }
  const setView = (v: View) => setParam('view', v === first ? '' : v, true)
  const setPlace = (v: string) => setParam('place', v)
  const navigate = useNavigate()
  const entities = useVisibleEntities(worldId)
  const byId = new Map(entities.map((e) => [e.id, e]))

  // An event counts as "at" a place if it happened there or anywhere inside it.
  const isWithin = (e: Entity, placeId: string) => {
    for (let p = e.parentId, n = 0; p && n < 12; p = byId.get(p)?.parentId, n++) if (p === placeId) return true
    return false
  }
  const when = (e: Entity) => eventDays(e, world?.calendar).t
  // Dated events go by their date (a day, or a year in words), as on the Line; undated ones by their order. Each part is sorted by itself below.
  const events = entities.filter((e) => e.type === 'event' && (!place || isWithin(e, place)))
  const [editingAges, setEditingAges] = useState(false)
  const ages = world?.ages ?? []
  // A dated event sits in the age its date falls in, whatever age it was filed under (ageOfDate);
  // one of the campaign moves only into an age that has ended.
  const dateAge = new Map(events.map((e) => [e.id, ageOfDate(e, ages, world?.calendar)]))
  const inCampaign = (e: Entity) => e.eventEra === 'campaign' && !dateAge.get(e.id)
  const history = events.filter((e) => !inCampaign(e))
  const ageId = (e: Entity) => dateAge.get(e.id)?.id ?? e.eventAge
  // With named ages, history splits into one section per age, oldest first; events in no age (or a
  // deleted one) stand where their years belong, so nothing goes missing (historyParts).
  const parts: Era[] = ages.length
    ? [
        ...historyParts(ages, history, ageId, world?.calendar),
        { key: 'campaign', era: 'campaign', title: 'During the campaign', items: events.filter(inCampaign) },
      ]
    : [
        { key: 'pre', era: 'pre', title: oneHistory ? 'History' : 'History (before the campaign)', items: history },
        { key: 'campaign', era: 'campaign', title: 'During the campaign', items: events.filter((e) => e.eventEra === 'campaign') },
      ]
  const allEras = parts.map((era) => ({ ...era, items: inTimeOrder(era.items, world?.calendar) }))
  // A worldbuilding world has one history: "During the campaign" shows only if something is already filed there.
  const eras = allEras.filter((era) => !oneHistory || era.era !== 'campaign' || era.items.length > 0)

  const shownEras = eras.filter((era) => isGM || !era.age || era.items.length > 0)

  // Two events with different dates keep their date order, so the arrows can't swap them.
  const byDate = (a: Entity, b?: Entity) => {
    const wa = when(a)
    const wb = b && when(b)
    return wa !== undefined && wb !== undefined && wa !== wb
  }
  const move = async (list: Entity[], i: number, dir: -1 | 1) => {
    const j = i + dir
    if (j < 0 || j >= list.length) return
    const a = list[i]
    const b = list[j]
    const ao = a.eventOrder ?? a.createdAt
    const bo = b.eventOrder ?? b.createdAt
    // As asked: these two changed places, and nothing else moved.
    const want = list.map((x, n) => (n === i ? b : n === j ? a : x))
    const swapped = list.map((x) => (x.id === a.id ? { ...x, eventOrder: bo === ao ? bo + dir : bo } : x.id === b.id ? { ...x, eventOrder: ao } : x))
    if (inTimeOrder(swapped, world?.calendar).some((x, n) => x.id !== want[n].id)) {
      // Dates can put events in another order than their numbers say: the part is numbered as it is shown.
      const from = Math.min(...list.map((x) => x.eventOrder ?? x.createdAt))
      await db.entities.bulkUpdate(want.map((x, n) => ({ key: x.id, changes: { eventOrder: from + n } })))
      return
    }
    await db.entities.bulkUpdate([
      { key: a.id, changes: { eventOrder: bo === ao ? bo + dir : bo } },
      { key: b.id, changes: { eventOrder: ao } },
    ])
  }

  const addOnLine = useRef<(() => void) | undefined>(undefined)
  // Today in the world, and the part of the timeline it falls in (the campaign's, in a world with a game).
  const today = world ? eventToday(world, building) : undefined
  const todayIn = (era: 'pre' | 'campaign', age?: TimelineAge) => !!today && today.eventEra === era && today.eventAge === age?.id && (era === 'campaign' || !!age || !ages.length)
  /** A new event in one part of the list (on today's date when today is in that part), or with none given, on today. */
  const add = async (era?: 'pre' | 'campaign', age?: TimelineAge) => {
    const e = blankEntity(worldId, 'event', 'New event')
    const here = era === undefined || todayIn(era, age)
    e.eventEra = era ?? today?.eventEra ?? (building ? 'pre' : 'campaign')
    if (age) e.eventAge = age.id
    e.eventOrder = Date.now()
    if (here && today) Object.assign(e, today)
    if (place) e.parentId = place
    openNewPage(navigate, e)
  }

  return (
    <div className="page">
      <header className="page-header">
        <h1>
          <Ico as={Hourglass} /> Timeline <Help topic="timeline" />
        </h1>
        <div className="row wrap timeline-controls">
        <div className="segmented">
          <button className={view === 'line' ? 'on' : ''} aria-pressed={view === 'line'} onClick={() => setView('line')}>
            Line
          </button>
          <button className={view === 'list' ? 'on' : ''} aria-pressed={view === 'list'} onClick={() => setView('list')}>
            List
          </button>
          {world?.calendar && (
            <button className={view === 'month' ? 'on' : ''} aria-pressed={view === 'month'} onClick={() => setView('month')}>
              Month
            </button>
          )}
        </div>
        <select value={place} onChange={(e) => setPlace(e.target.value)} aria-label="Where">
          <option value="">Everywhere</option>
          {entities
            .filter((e) => e.type === 'location')
            .map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
              </option>
            ))}
        </select>
        {/* A player's Date and time (today, the weather, the time of day) is here and in the top bar's date (18h). */}
        {!isGM && world && !wiki && (
          <Link className="button" to={`${worldPath(world.id)}/date`}>
            <Ico as={CalendarBlank} /> Date and time
          </Link>
        )}
        {isGM && !world?.shared && (
          <button onClick={() => setEditingAges(true)} title="Split history into named ages, like “The Age of Kings”">
            Ages of history
          </button>
        )}
        {isGM && !world?.shared && (
          // The Line puts one where it is looking, unless today is on it (src/timelineLine.tsx); the others, on today.
          <button className="primary" onClick={() => (view === 'line' && addOnLine.current ? addOnLine.current() : add())} title={view === 'line' ? 'Adds an event on today’s date in the world, or in the middle of what you are looking at when today is out of sight' : today ? 'Adds an event on today’s date in the world' : undefined}>
            + New event
          </button>
        )}
        </div>
      </header>
      {view === 'list' && shownEras.length > 1 && (
        // Long histories: straight to an age, or to the campaign (the part that's still being written).
        <JumpRow targets={shownEras.map((era) => ({ id: `era-${era.key}`, label: era.era === 'campaign' ? 'The campaign' : era.title }))} label="Parts of the timeline" className="timeline-jumps" />
      )}
      {view !== 'month' && world && !shownEras.length ? (
        // A reader's world has no empty parts to show: with no event they may see (or while the pages are still coming), there is nothing to draw.
        <Empty>{stillReading(entities) ? 'Reading the timeline…' : place ? 'No events here yet.' : 'Nothing on the timeline yet.'}</Empty>
      ) : view === 'line' && world ? (
        <TimelineLine addRef={addOnLine} key={place} world={world} eras={shownEras} entities={entities} canAdd={isGM && !world.shared} place={place || undefined} sessions={building ? undefined : sessions} focus={params.get('event') ?? undefined} />
      ) : view === 'month' && world?.calendar ? (
        <MonthGrid
          world={world}
          events={inTimeOrder(events, world.calendar)}
          sessions={sessions}
          month={month}
          // A new month lets the day go; the day tapped stays in the address (?day=), so Back from an event comes back to it.
          onMonth={(m) => {
            const next = new URLSearchParams(params)
            next.set('month', `${m.year}-${m.month + 1}`)
            next.delete('day')
            setParams(next, { replace: true })
          }}
          day={Number(params.get('day')) || undefined}
          onDay={(d) => setParam('day', d ? String(d) : '')}
          onAdd={isGM && !world.shared ? (on) => newEventOn(navigate, world, building, on, place || undefined) : undefined}
        />
      ) : shownEras.map((era) => (
        <section key={era.key} id={`era-${era.key}`} className="timeline-era">
          <div className="section-header">
            <div>
              <h2>
                {era.title}
                {era.age?.span && <span className="muted age-span"> · {era.age.span}</span>}
              </h2>
              {era.age?.summary && <p className="muted small age-summary">{era.age.summary}</p>}
            </div>
            {isGM && (
              <button onClick={() => add(era.era, era.age)} title={`Adds an event to ${era.era === 'campaign' ? 'the campaign' : era.title}`}>
                + Add here
              </button>
            )}
          </div>
          {era.items.length === 0 ? (
            // An empty age is one quiet line, so a long history doesn't turn into a column of boxes.
            <p className="muted small timeline-none">No events{place ? ' here' : ''} yet.</p>
          ) : (
            <ol className="timeline">
              {era.items.map((e, i) => (
                <li key={e.id}>
                  {/* (the year and its era stay together: “AW” stood on a line of its own, HISTORY-29) */}
                  <div className="when">{whenOf(world, e).replace(/(\d) (\S{1,4})(?=$| to )/g, '$1\u00a0$2') || '—'}</div>
                  <div className="what">
                    <Link to={`${pagePath(worldId, e.id)}`}>{e.name}</Link> <VisibilityBadge value={e.visibility} />
                    {e.parentId && byId.get(e.parentId) && <span className="muted"> · {byId.get(e.parentId)!.name}</span>}
                    {e.summary && <div className="muted small">{e.summary}</div>}
                  </div>
                  {isGM && (
                    <div className="reorder">
                      <button className="ghost" onClick={() => move(era.items, i, -1)} disabled={i === 0 || byDate(e, era.items[i - 1])} title={i > 0 && byDate(e, era.items[i - 1]) ? 'Ordered by date. Change the date to move it.' : undefined} aria-label="Earlier">
                        ↑
                      </button>
                      <button className="ghost" onClick={() => move(era.items, i, 1)} disabled={i === era.items.length - 1 || byDate(e, era.items[i + 1])} title={i < era.items.length - 1 && byDate(e, era.items[i + 1]) ? 'Ordered by date. Change the date to move it.' : undefined} aria-label="Later">
                        ↓
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ol>
          )}
        </section>
      ))}
      {editingAges && world && <AgesEditor world={world} onClose={() => setEditingAges(false)} />}
    </div>
  )
}

/** Name the ages of history, oldest first. Each becomes its own section of the timeline. */
function AgesEditor({ world, onClose }: { world: World; onClose: () => void }) {
  const building = useBuilding()
  const [ages, setAges] = useState<TimelineAge[]>(world.ages ?? [])
  const edit = (i: number, changes: Partial<TimelineAge>) => setAges(ages.map((a, j) => (j === i ? { ...a, ...changes } : a)))
  // A new age is there to be named: its name box takes the focus.
  const [fresh, setFresh] = useState('')
  const addAge = () => {
    const id = newId()
    setAges([...ages, { id, name: '' }])
    setFresh(id)
  }
  const swap = (i: number, j: number) => {
    const next = [...ages]
    ;[next[i], next[j]] = [next[j], next[i]]
    setAges(next)
  }
  return (
    <Modal title="Ages of history" onClose={onClose}>
      <form
        className="form"
        onSubmit={async (e) => {
          e.preventDefault()
          const clean = ages.filter((a) => a.name.trim()).map((a) => ({ ...a, name: a.name.trim(), span: a.span?.trim() || undefined, summary: a.summary?.trim() || undefined }))
          const was = world.ages ?? []
          await db.worlds.update(world.id, { ages: clean, updatedAt: Date.now() })
          onClose()
          const gone = was.flatMap((a, at) => (clean.some((x) => x.id === a.id) ? [] : [{ a, at }]))
          if (gone.length)
            toast(gone.length === 1 ? `Removed “${gone[0].a.name}”. Its events are kept.` : `Removed ${gone.length} ages. Their events are kept.`, async () => {
              // Each goes back where it stood; ages changed since stay as they are.
              const now = [...((await db.worlds.get(world.id))?.ages ?? [])]
              for (const { a, at } of gone) if (!now.some((x) => x.id === a.id)) now.splice(Math.min(at, now.length), 0, a)
              await db.worlds.update(world.id, { ages: now, updatedAt: Date.now() })
            })
        }}
      >
        <p className="muted small">
          Oldest first. Each age becomes its own section of the timeline (a band on the Line), and an event’s page lets you pick its age. Write its years like “940 to 1740 AW” and the Line’s ruler follows them. <Help topic="ages" />
        </p>
        {ages.length === 0 && <Empty>No ages yet. History stays in one list until you add one.</Empty>}
        <ol className="ages-list">
          {ages.map((a, i) => (
            <li key={a.id} className="card">
              <div className="row">
                <input aria-label="Name of the age" autoFocus={a.id === fresh} value={a.name} onChange={(e) => edit(i, { name: e.target.value })} placeholder="e.g. The Age of Kings" />
                <input aria-label="When" value={a.span ?? ''} onChange={(e) => edit(i, { span: e.target.value })} placeholder="e.g. 940 to 1740 AW" />
              </div>
              <TextArea aria-label="Summary" rows={2} value={a.summary ?? ''} onChange={(e) => edit(i, { summary: e.target.value })} placeholder={building ? 'A line or two about this age (readers see it)' : 'A line or two about this age (players see it)'} />
              <div className="row end">
                <button type="button" className="ghost" onClick={() => swap(i, i - 1)} disabled={i === 0} aria-label="Earlier">↑</button>
                <button type="button" className="ghost" onClick={() => swap(i, i + 1)} disabled={i === ages.length - 1} aria-label="Later">↓</button>
                <button type="button" className="ghost" onClick={() => setAges(ages.filter((_, j) => j !== i))}>Remove</button>
              </div>
            </li>
          ))}
        </ol>
        <div className="row end">
          <button type="button" onClick={addAge}>+ New age</button>
          <button type="button" onClick={onClose}>Cancel</button>
          <button className="primary">Save</button>
        </div>
      </form>
    </Modal>
  )
}
