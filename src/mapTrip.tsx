import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Path } from '@phosphor-icons/react'
import { blankPrep, db, type Entity, type Journey, type PlannedTrip, type Session, type World, type WorldMap } from './db'
import { Help } from './help'
import { Ico } from './icons'
import { daysText, distanceText, OVERLAND, PACES, pathPixels, scaleOf, toDistance, travelDays, type PaceId } from './mapMeasure'
import { arrivalWords, skipToArrival } from './journey'
import { presentCharacters } from './attendance'
import { worldPath } from './paths'
import { onePress } from './onePress'

/**
 * A trip from the map (the GM's "Trip" tool): tap where the party sets out (it starts at the party's
 * pin when there is one), then each stop along the way, ending on the place they're heading for. The
 * bar shows the stops, how far, how long at the chosen pace and the arrival date in the world. Then:
 *  - "Set out" keeps the trip with the session (session.prep.trip) and opens the Lectern's Travel
 *    fold with the journey filled in, to run day by day with encounters and rations;
 *  - "Skip to arrival" runs every day at once: the date, each day's weather, and the party arrives,
 *    so its marker moves on every map (the party marker on this one goes to where the trip ends).
 *    One Undo takes it back.
 */

export type TripStop = PlannedTrip['stops'][number]

/** Where a trip ends, in words, and its place page if the last stop is a pin with one. */
function destination(stops: TripStop[]) {
  const last = stops[stops.length - 1]
  return { to: last?.name?.trim() || 'the road ahead', toId: last?.entityId }
}

export function TripBar({
  map,
  world,
  stops,
  onUndo,
  onClear,
  session,
  entities,
  onDone,
}: {
  map: WorldMap
  world: World
  stops: TripStop[]
  onUndo: () => void
  onClear: () => void
  /** The session in hand, which the trip goes into (none: plan a session first). */
  session: Session | null | undefined
  entities: Entity[]
  onDone: () => void
}) {
  const navigate = useNavigate()
  const [pace, setPace] = useState<PaceId>('foot')
  const scale = scaleOf(map)
  const overland = !!scale && OVERLAND.includes(scale.unit)
  const distance = scale ? toDistance(pathPixels(stops.map((s) => s.at)), scale) : 0
  const days = overland ? travelDays(distance, scale!.unit, pace)! : 0
  const { to, toId } = destination(stops)
  const busy = !!session?.lectern?.journey && session.lectern.journey.travelled < session.lectern.journey.distance - 1e-6
  const ready = overland && stops.length >= 2 && distance > 0 && !!session && !busy
  const trip = (): PlannedTrip => ({ mapId: map.id, stops, distance, unit: scale!.unit, pace, to, toId })

  const setOut = async () => {
    if (!ready) return
    const t = trip()
    await db.sessions
      .where('id')
      .equals(session!.id)
      .modify((s) => void (s.prep = { ...blankPrep(), ...s.prep, trip: t }))
    onDone()
    navigate(`${worldPath(world.id)}/s/${session!.id}/lectern?at=lectern-journey`)
  }
  const skip = async () => {
    if (!ready) return
    const t = trip()
    const j: Journey = { to: t.to, toId: t.toId, mapId: t.mapId, toAt: t.stops[t.stops.length - 1].at, distance: t.distance, unit: t.unit, pace: t.pace, travelled: 0, days: [] }
    await onePress(`arrive:${session!.id}`, () => skipToArrival(world, session!.id, j, [], presentCharacters(session!, entities).length))
    onDone()
  }

  return (
    <div className="map-toolbar measure-bar trip-bar">
      <span className="bar-name">
        <strong>
          <Ico as={Path} /> Trip
        </strong>{' '}
        <Help topic="trip" />
      </span>
      {!overland ? (
        <span className="muted small">
          {scale ? 'This map is measured in feet or metres, too small for days on the road.' : 'Set this map’s scale first (Map settings › Scale, the Ruler, or a scale bar in the map builder), so the trip knows how far it is.'}
        </span>
      ) : stops.length < 2 ? (
        <span className="muted small">{stops.length ? `From ${stops[0].name ?? 'here'}: tap each stop along the way, ending on where they’re going.` : 'Tap where the party sets out, then each stop along the way.'}</span>
      ) : (
        <>
          <span className="trip-stops small">{stops.map((s, i) => s.name ?? (i ? '·' : 'here')).join(' → ')}</span>
          <span className="measure-total">{distanceText(distance, scale!.unit)}</span>
          <select value={pace} onChange={(e) => setPace(e.target.value as PaceId)} aria-label="Pace">
            {PACES.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
          <span className="small trip-when">
            About <b>{daysText(days)}</b>
            {arrivalWords(world, days)}
          </span>
          {session ? (
            busy ? (
              <span className="muted small">A journey is under way at the Lectern; end it there first.</span>
            ) : (
              <>
                <button className="primary small" onClick={setOut} title="Open the Lectern’s Travel fold with this journey filled in, to run day by day">
                  Set out
                </button>
                <button className="small" onClick={skip} title="Every day at once: the date, each day’s weather, and the party arrives (Undo takes it back)">
                  Skip to arrival
                </button>
              </>
            )
          ) : (
            <span className="muted small">
              Plan a session first (Session › Prepare): the trip goes into the session you’re playing.
            </span>
          )}
        </>
      )}
      <button className="small" onClick={onUndo} disabled={!stops.length}>
        Undo stop
      </button>
      <button className="small" onClick={onClear} disabled={!stops.length}>
        Clear
      </button>
    </div>
  )
}

/** Where a pin is for a trip: its spot, or a region's middle. */
export function pinSpot(p: { position?: [number, number]; points?: [number, number][] }): [number, number] | undefined {
  if (p.position) return p.position
  if (!p.points?.length) return undefined
  const y = p.points.reduce((n, q) => n + q[0], 0) / p.points.length
  const x = p.points.reduce((n, q) => n + q[1], 0) / p.points.length
  return [y, x]
}
