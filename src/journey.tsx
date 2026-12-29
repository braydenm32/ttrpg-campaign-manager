import { useState } from 'react'
import { blankLectern, db, type Entity, type Journey, type LecternState, type PlannedTrip, type Session, type World } from './db'
import { rollDie } from './dice'
import { Markdown } from './Markdown'
import { addDays, cleanCalendar, formatDate } from './calendar'
import { moveScene } from './sceneCards'
import { moveParty } from './partyMarker'
import { toast } from './undo'
import { Help } from './help'
import { rollOnTable } from './tables'
import { daysText, distanceText, OVERLAND, PACES, paceIn } from './mapMeasure'
import { weatherFor } from './weather'
import { moveWorldDate, warnOfNames, weatherOn } from './worldDate'
import { onePress } from './onePress'

/**
 * Journeys at the Lectern (the Travel fold of Date and time): how far, how fast, then one click per
 * day on the road, or Skip to arrival. Each day moves the world's date on through the date step,
 * brings that day's weather (bad weather halves the day's travel), checks for an encounter on one of
 * the GM's tables and counts down rations. A trip planned on a map (src/mapTrip.tsx) fills it in, and
 * arriving moves the party to its destination, so the party marker moves on the map.
 */

type Edit = (fn: (l: LecternState) => void) => unknown

const round = (n: number) => Math.round(n * 10) / 10

/** One day on the road, as the journey's log keeps it. */
type Day = Journey['days'][number]

/**
 * The days a journey takes from where it stands, worked out ahead: each day's weather is the day's
 * own (the same the date step brings, src/worldDate.ts), bad weather halves the day, an encounter is
 * rolled on the GM's table and rations go down. `days` caps it (else until they arrive, or a year).
 */
export function planDays(world: World, j: Journey, tables: Entity[], partySize: number, days?: number) {
  const c = cleanCalendar(world.calendar)
  const perDay = paceIn(j.pace, j.unit)
  const table = tables.find((t) => t.id === j.encounterTableId)
  let travelled = j.travelled
  let rations = j.rations
  const out: Day[] = []
  for (let k = 1; k <= (days ?? 366) && travelled < j.distance - 1e-6; k++) {
    const date = c?.today ? addDays(c, c.today, k) : undefined
    const weather = date ? weatherOn(world, date) : weatherFor(c, undefined, world.climate)
    const went = Math.min(j.distance - travelled, perDay * (weather.slow ? 0.5 : 1))
    travelled += went
    if (rations !== undefined) rations = Math.max(0, rations - Math.max(1, partySize))
    const encounter = table && j.encounterChance && rollDie(j.encounterChance) === 1 ? rollOnTable(table, tables) : undefined
    out.push({ n: j.days.length + out.length + 1, date: c && date ? formatDate(c, date, false) : undefined, went, weather: weather.text, encounter })
  }
  return { days: out, travelled, rations }
}

/** "Arrived at Saltmere": the party is there now, so the map's party marker moves (a new scene, with what was planned there). */
async function arriveThere(sessionId: string, j: Pick<Journey, 'toId'>) {
  if (!j.toId) return
  await db.sessions
    .where('id')
    .equals(sessionId)
    .modify((s) => moveScene(s, j.toId))
}

/**
 * Skip to arrival: every day of the journey at once (the date moves through the date step once,
 * to the arrival day), the log filled in, and the party at the destination. One Undo takes it all back.
 */
export async function skipToArrival(world: World, sessionId: string, j: Journey, tables: Entity[], partySize: number) {
  const plan = planDays(world, j, tables, partySize)
  if (!plan.days.length) return
  const before = structuredClone((await db.sessions.get(sessionId))?.lectern)
  const moved = cleanCalendar(world.calendar)?.today ? await moveWorldDate(world.id, plan.days.length, { quiet: true, weather: true }) : undefined
  await db.sessions
    .where('id')
    .equals(sessionId)
    .modify((s) => {
      s.lectern = { ...blankLectern(), ...s.lectern }
      s.lectern.journey = { ...j, travelled: j.distance, rations: plan.rations, days: [...j.days, ...plan.days] }
      if (j.toId) moveScene(s, j.toId)
    })
  // The party marker goes where the trip ended, on its map (or onto the place's pin on any map).
  const unmove = await moveParty(world.id, j)
  const n = plan.days.length
  const met = plan.days.filter((d) => d.encounter).length
  const when = plan.days[n - 1].date
  toast(
    `Arrived at ${j.to} after ${n} day${n === 1 ? '' : 's'}${when ? `, on ${when}` : ''}.${met ? ` ${met} encounter${met === 1 ? '' : 's'} on the way: see the Travel log.` : ''}${j.toId ? ` The party is at ${j.to} now (the scene too).` : ''}${unmove ? ' The party marker moved there on the map.' : ''}`,
    async () => {
      await db.sessions.update(sessionId, { lectern: before })
      await unmove?.()
      await moved?.undo?.()
    },
  )
  if (moved) await warnOfNames(moved.step.reveals)
}

/**
 * The journey, as the Travel fold of the Lectern's Date and time panel: plan one (or take the trip
 * planned on a map), then day by day on the road, or Skip to arrival.
 */
export function JourneyBody({ world, session, lectern, edit, entities, partySize }: { world: World; session: Session; lectern: LecternState; edit: Edit; entities: Entity[]; partySize: number }) {
  const j = lectern.journey
  const tables = entities.filter((e) => e.type === 'table')
  return j ? (
    <OnTheRoad world={world} session={session} share={!!lectern.share?.journey} j={j} edit={edit} tables={tables} entities={entities} partySize={partySize} />
  ) : (
    <PlanJourney key={session.prep?.trip ? 'trip' : 'none'} world={world} session={session} edit={edit} tables={tables} />
  )
}

/** A trip planned on a map, in words: "Cinderford → Saltmere, 42 miles". */
const tripWords = (t: PlannedTrip) => `${t.stops.map((s, i) => s.name ?? (i ? 'a point on the road' : 'here')).join(' → ')}, ${distanceText(t.distance, t.unit)}`

function PlanJourney({ world, session, edit, tables }: { world: World; session: Session; edit: Edit; tables: Entity[] }) {
  const trip = session.prep?.trip
  const [to, setTo] = useState(trip ? trip.to : '')
  const [distance, setDistance] = useState(trip ? String(round(trip.distance)) : '')
  const [unit, setUnit] = useState(trip?.unit ?? 'miles')
  const [pace, setPace] = useState(trip?.pace ?? 'foot')
  const [tableId, setTableId] = useState('')
  const [chance, setChance] = useState('6')
  const [rations, setRations] = useState('')
  const d = Number(distance)
  const forgetTrip = () =>
    db.sessions
      .where('id')
      .equals(session.id)
      .modify((s) => void (s.prep && delete s.prep.trip))
  return (
    <form
      className="form journey-plan"
      onSubmit={async (e) => {
        e.preventDefault()
        if (!(d > 0)) return
        const place = trip?.toId && to.trim() === trip.to ? trip.toId : undefined
        await edit(
          (l) =>
            void (l.journey = {
              to: to.trim() || 'the road ahead',
              toId: place,
              // a trip from a map ends on a spot of it: arriving moves the party marker there
              ...(trip?.stops.length && to.trim() === trip.to ? { mapId: trip.mapId, toAt: trip.stops[trip.stops.length - 1].at } : {}),
              distance: d,
              unit,
              pace,
              travelled: 0,
              encounterTableId: tableId || undefined,
              encounterChance: tableId ? Math.max(1, Number(chance) || 6) : undefined,
              rations: rations === '' ? undefined : Math.max(0, Math.round(Number(rations))),
              days: [],
            }),
        )
        // The trip from the map is the journey now.
        if (trip) await forgetTrip()
      }}
    >
      {trip && (
        <p className="notice small trip-note">
          From the map: <b>{tripWords(trip)}</b>.{' '}
          <button type="button" className="link small" onClick={forgetTrip}>
            Forget this trip
          </button>
        </p>
      )}
      <input value={to} onChange={(e) => setTo(e.target.value)} placeholder="Where to? (Cinderford)" aria-label="Where to" />
      <div className="row wrap">
        <input className="hp-input" type="number" min={0} step="any" value={distance} onChange={(e) => setDistance(e.target.value)} placeholder="How far" aria-label="How far" />
        <select value={unit} onChange={(e) => setUnit(e.target.value)} aria-label="Unit">
          {OVERLAND.map((u) => (
            <option key={u}>{u}</option>
          ))}
        </select>
        <select value={pace} onChange={(e) => setPace(e.target.value)} aria-label="Pace">
          {PACES.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
      </div>
      {d > 0 && (
        <p className="muted small">
          About {daysText(d / paceIn(pace, unit))} at this pace, in good weather{arrivalWords(world, d / paceIn(pace, unit))}.
        </p>
      )}
      {!trip && <p className="muted small">Or plan it on a map: open a map, press Trip and tap the stops.</p>}
      <div className="row wrap small">
        <span>Encounters from</span>
        <select value={tableId} onChange={(e) => setTableId(e.target.value)} aria-label="Encounter table">
          <option value="">{tables.length ? 'no table (none)' : 'no tables yet'}</option>
          {tables.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        {tableId && (
          <>
            <span>a 1 in</span>
            <input className="hp-input" type="number" min={1} value={chance} onChange={(e) => setChance(e.target.value)} aria-label="Chance each day: 1 in" />
            <span>chance each day</span>
          </>
        )}
      </div>
      <label className="row small">
        Rations (optional)
        <input className="hp-input" type="number" min={0} value={rations} onChange={(e) => setRations(e.target.value)} aria-label="Rations" />
      </label>
      <button className="primary" disabled={!(d > 0)}>
        Set off
      </button>
    </form>
  )
}

/** ", arriving on Wardday, 20 Ashfall": the world's date after so many days on the road. */
export function arrivalWords(world: Pick<World, 'calendar'>, days: number) {
  const c = cleanCalendar(world.calendar)
  if (!c?.today || !(days > 0)) return ''
  return `, arriving about ${formatDate(c, addDays(c, c.today, Math.max(1, Math.ceil(days - 0.15))))}`
}

/**
 * Each day's own Undo from the date step (it hides pages that day revealed and empties the clocks it
 * filled), by session and day, for "Undo last day". Kept while the app is open; after a reload the
 * date just goes back a day.
 */
const dayUndos = new Map<string, () => Promise<unknown>>()

/** "Players can now see Marla. The ritual filled up.": what a day on the road did besides the date, or ''. */
async function dayNews(reveals: string[], fills: { pageId: string; clockId: string }[]) {
  const shown = (await db.entities.bulkGet(reveals)).filter((e) => !!e).map((e) => e.name)
  const filled: string[] = []
  for (const f of fills) {
    const page = await db.entities.get(f.pageId)
    const clock = page?.clocks?.find((k) => k.id === f.clockId)
    if (clock && clock.filled >= clock.segments) filled.push(clock.name || page!.name)
  }
  const moved = fills.length - filled.length
  return [
    shown.length ? `Players can now see ${shown.join(', ')}.` : '',
    filled.length ? `Filled up: ${filled.join(', ')}.` : '',
    moved > 0 ? `${moved === 1 ? 'A clock' : `${moved} clocks`} moved on.` : '',
  ]
    .filter(Boolean)
    .join(' ')
}

function OnTheRoad({ world, session, share, j, edit, tables, entities, partySize }: { world: World; session: Session; share: boolean; j: Journey; edit: Edit; tables: Entity[]; entities: Entity[]; partySize: number }) {
  const c = world.calendar
  const arrived = j.travelled >= j.distance - 1e-6
  const left = Math.max(0, j.distance - j.travelled)
  const perDay = paceIn(j.pace, j.unit)
  const table = tables.find((t) => t.id === j.encounterTableId)

  /** One day passes: on the road (moving) or in camp. The date moves through the one date step (its weather always comes). */
  const nextDay = async (moving: boolean) => {
    const moved = c?.today ? await moveWorldDate(world.id, 1, { quiet: true, weather: true }) : undefined
    const today = moved?.step.to
    let weather = moved?.step.weather
    if (!weather) {
      // A world without a date: just the weather, as before.
      weather = weatherFor(c, undefined, world.climate)
      await db.worlds.update(world.id, { weather, updatedAt: Date.now() })
    }
    const went = moving ? Math.min(left, perDay * (weather.slow ? 0.5 : 1)) : 0
    const encounter = table && j.encounterChance && rollDie(j.encounterChance) === 1 ? rollOnTable(table, tables) : undefined
    await edit((l) => {
      const now = l.journey
      if (!now) return
      now.travelled += went
      if (now.rations !== undefined) now.rations = Math.max(0, now.rations - Math.max(1, partySize))
      now.days = [...now.days, { n: now.days.length + 1, date: c && today ? formatDate(c, today, false) : undefined, went, weather: weather.text, encounter }]
    })
    if (moved?.undo) dayUndos.set(`${session.id}:${j.days.length + 1}`, moved.undo)
    // A page whose day came, or a clock that moved on, is said, as every other change of date says it.
    const news = moved ? await dayNews(moved.step.reveals, moved.step.fills) : ''
    if (news) toast(`On the road: ${news}`, undo, 'Undo the day')
    if (moved) await warnOfNames(moved.step.reveals)
    // The last day: the party is there, and its marker moves on the map.
    if (moving && (j.toId || j.toAt) && j.travelled + went >= j.distance - 1e-6) {
      const before = structuredClone((await db.sessions.get(session.id))?.lectern)
      await arriveThere(session.id, j)
      const unmove = await moveParty(world.id, j)
      toast(
        `Arrived at ${j.to}.${j.toId ? ' The party is there now (the scene too).' : ''}${unmove ? ' The party marker moved there on the map.' : ''}`,
        async () => {
          await db.sessions.update(session.id, { lectern: before })
          await unmove?.()
        },
      )
    }
  }

  // Reads the journey as saved now: the note's Undo can come after the screen last drew it.
  async function undo() {
    const last = (await db.sessions.get(session.id))?.lectern?.journey?.days.at(-1)
    if (!last) return
    // That day's own Undo: the date and its weather back, and pages it revealed and clocks it filled
    // as they were. Without it (the app was opened again since), back a day through the date step.
    const key = `${session.id}:${last.n}`
    const back = dayUndos.get(key)
    dayUndos.delete(key)
    if (back) await back()
    else if (c?.today) await moveWorldDate(world.id, -1, { quiet: true, weather: true })
    await edit((l) => {
      const now = l.journey
      if (!now) return
      now.travelled = Math.max(0, now.travelled - last.went)
      if (now.rations !== undefined) now.rations += Math.max(1, partySize)
      now.days = now.days.slice(0, -1)
    })
  }

  return (
    <div className="journey">
      <div className="row spread wrap">
        <strong>To {j.to}</strong>
        <select
          value={j.pace}
          onChange={(e) => {
            // Read now: the save runs later, when the list has gone back to how it was (CAMPAIGN-1).
            const pace = e.target.value
            void edit((l) => void (l.journey && (l.journey.pace = pace)))
          }}
          aria-label="Pace"
        >
          {PACES.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
      </div>
      <div className="journey-progress" aria-label={`${Math.round((j.travelled / j.distance) * 100)}% of the way`}>
        <span style={{ width: `${Math.min(100, (j.travelled / j.distance) * 100)}%` }} />
      </div>
      <p className="small">
        {distanceText(j.travelled, j.unit)} of {distanceText(j.distance, j.unit)}
        {!arrived && <span className="muted"> · {distanceText(left, j.unit)} to go, about {daysText(left / perDay)}</span>}
        {j.rations !== undefined && (
          <span className={j.rations < Math.max(1, partySize) ? 'error' : 'muted'}>
            {' '}
            · {j.rations} ration{j.rations === 1 ? '' : 's'} left
          </span>
        )}
      </p>
      {arrived ? (
        <p className="notice small">
          Arrived at {j.to} after {j.days.length} day{j.days.length === 1 ? '' : 's'}.
        </p>
      ) : (
        <div className="row wrap">
          <button className="primary" onClick={() => nextDay(true)} title="Move the date on a day, roll the weather and any encounter">
            Next day on the road
          </button>
          <button onClick={() => nextDay(false)} title="A day spent in camp: the date, weather and encounter roll, but no distance">
            Rest a day
          </button>
          <button onClick={() => void onePress(`arrive:${session.id}`, () => skipToArrival(world, session.id, j, tables, partySize))} title="Every day of the road at once: the date, each day’s weather and encounter roll, and the party arrives">
            Skip to arrival
          </button>
        </div>
      )}
      <label className="row small">
        <input type="checkbox" checked={share} onChange={(e) => {
          const on = e.target.checked
          void edit((l) => void (l.share = { ...l.share, journey: on || undefined }))
        }} />
        <span>
          Players see how it’s going <span className="muted">(on their phones and the Table screen: the day, how far, and where to only if they know the place)</span> <Help topic="journeyPlayers" />
        </span>
      </label>
      <div className="row wrap">
        {j.days.length > 0 && (
          <button className="ghost small" onClick={undo} title="Take back the last day (and move the date back)">
            Undo last day
          </button>
        )}
        <button className="ghost small" onClick={async () => {
            // No question: Undo puts the journey and its log back as they were.
            const was = structuredClone(j)
            await edit((l) => void (l.journey = undefined))
            toast('Journey ended and its log cleared.', () => edit((l) => void (l.journey = was)))
          }}>
          End journey
        </button>
      </div>
      {j.days.length > 0 && (
        <ol className="journey-log" reversed>
          {[...j.days].reverse().map((d) => (
            <li key={d.n}>
              <div className="small">
                <b>Day {d.n}</b>
                {d.date && <span className="muted"> · {d.date}</span>} · {d.went ? distanceText(d.went, j.unit) : 'in camp'}
              </div>
              {d.weather && <div className="muted small">{d.weather}</div>}
              {d.encounter && (
                <div className="journey-encounter small">
                  <b>Encounter:</b> <Markdown text={d.encounter} entities={entities} worldId={world.id} showSecrets />
                </div>
              )}
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}
