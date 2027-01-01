import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { CalendarBlank } from '@phosphor-icons/react'
import { CalendarEditor, cleanCalendar, MonthGrid, WorldToday } from '../calendar'
import { Empty, Skeleton } from '../components'
import { GameClockCard, GameTimeBar } from '../gameClock'
import { Help } from '../help'
import { useVisibleEntities, useWorld } from '../hooks'
import { Ico } from '../icons'
import { newEventOn } from '../newEvent'
import { worldPath } from '../paths'
import { useWorldSessions } from '../threads'
import { useViewMode } from '../viewMode'
import { useBuilding } from '../building'
import '../desk.css'

/**
 * Date and time (`/w/<world>/date`), opened from the date in the top bar: the world's date with
 * "move the date on", today's weather, the in-game time with all its controls, and this month of the
 * calendar. "Edit calendar" (?calendar=edit) sets the calendar itself up here, for the GM. Players get what they already see elsewhere: the
 * date, season, moons and weather, the in-game time only while the GM shows it, and a month with the
 * events and sessions they can see (never GM-only ones). The Lectern keeps its own In-game time panel
 * for play.
 */
export default function DateTime() {
  const { worldId, world } = useWorld()
  const { isGM } = useViewMode()
  const entities = useVisibleEntities(worldId)
  const sessions = useWorldSessions(worldId)
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  // A world with no game keeps no time of day for players' screens: the page is its Calendar (the owner's 6a).
  const building = useBuilding()
  if (!world) return <Skeleton />
  const gm = isGM && !world.shared
  const editing = gm && params.get('calendar') === 'edit'
  const setEditing = (on: boolean) => setParams(on ? { calendar: 'edit' } : {}, { replace: true })
  const cal = cleanCalendar(world.calendar)
  const w = worldPath(worldId)
  const events = entities.filter((e) => e.type === 'event')
  return (
    <div className="page date-time">
      <header className="page-header">
        <div>
          <h1>
            <Ico as={CalendarBlank} /> {gm && building ? 'Calendar' : 'Date and time'} <Help topic={gm ? 'dateAndTime' : 'dateAndTimePlayers'} />
          </h1>
          <p className="lead">{gm ? (building ? 'The world’s date, its weather and this month, in one place.' : 'The world’s date, its weather and the time of day, in one place.') : 'The date in the world, its weather and the time of day.'}</p>
        </div>
        {gm && (
          <button type="button" aria-expanded={editing} className={editing ? 'on' : ''} onClick={() => setEditing(!editing)}>
            {editing ? 'Done' : 'Edit calendar'}
          </button>
        )}
      </header>
      {editing && (
        <section className="card date-calendar" id="settings-calendar" aria-label="The calendar">
          <CalendarEditor world={world} />
        </section>
      )}
      {cal?.today ? (
        <section className="card date-today">
          <WorldToday world={world} isGM={gm} />
        </section>
      ) : (
        <Empty>
          {gm ? (
            <>
              This world has no calendar yet.{' '}
              <button type="button" className="link" onClick={() => setEditing(true)}>
                Set up the calendar
              </button>{' '}
              to keep its date, seasons and weather.{!building && ' The time of day below works without one.'}
            </>
          ) : (
            'Your GM hasn’t set a date for this world.'
          )}
        </Empty>
      )}
      {gm ? !building && <GameClockCard world={world} /> : <GameTimeBar world={world} />}
      {cal?.today && (
        <section className="card date-month">
          <div className="section-header">
            <h2>This month</h2>
            <span className="row wrap small">
              <Link to={`${w}/timeline?view=month`}>On the Timeline</Link>
            </span>
          </div>
          {/* Keyed by today's month, so moving the date on into a new month shows that month. */}
          <MonthGrid key={`${cal.today.year}-${cal.today.month}`} world={{ ...world, calendar: cal }} events={events} sessions={sessions} onAdd={gm ? (on) => newEventOn(navigate, world, building, on) : undefined} />
        </section>
      )}
    </div>
  )
}
