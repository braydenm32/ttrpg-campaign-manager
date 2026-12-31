import { useState, type ReactNode } from 'react'
import { db, type WorldMap } from './db'
import { Help } from './help'
import { acrossFor, readHexes } from './hexGrid'
import { toast } from './undo'

/**
 * Map scale, the ruler and travel time. The GM tells a map how far it is across (or measures a
 * known distance and names it), then anyone can measure a route on it and see how long the
 * journey takes on foot, by horse, by wagon or by ship. Battle maps drawn in the app already know
 * their scale: one grid square is 5 feet. (The sums themselves are in src/travel.ts, which has no
 * screens, so the shared ruler's words can be worked out anywhere: src/tableMarks.ts.)
 */

import { roundPoints } from './tableMarks'
import { distanceText, OVERLAND, PACES, pathPixels, scaleOf, squaresText, toDistance, travelDays, UNITS } from './travel'
import { forDevice } from './onPhone'
export { distanceText, OVERLAND, PACES, paceIn, pathPixels, scaleOf, toDistance, travelDays, UNITS, type PaceId } from './travel'


/** "half a day", "1 day", "2½ days", "3 weeks". */
export function daysText(days: number) {
  if (days < 0.15) return 'a couple of hours'
  if (days < 0.35) return 'a few hours'
  if (days < 0.7) return 'half a day'
  if (days < 1.15) return '1 day'
  if (days < 14) {
    const whole = Math.floor(days)
    const frac = days - whole
    const half = frac >= 0.25 && frac < 0.75
    const n = frac >= 0.75 ? whole + 1 : whole
    return `${half ? `${whole}½` : n} days`
  }
  const weeks = Math.round((days / 7) * 2) / 2
  return `${weeks % 1 ? `${Math.floor(weeks)}½` : weeks} weeks`
}



/** The ruler's readout: distance, and for overland maps how long it takes at each pace. */
export function MeasureBar({
  map,
  points,
  isGM,
  onUndo,
  onClear,
  onJourney,
  share,
}: {
  map: WorldMap
  points: [number, number][]
  isGM: boolean
  onUndo: () => void
  onClear: () => void
  /** Turns the measured line into a trip (GM, overland maps). */
  onJourney?: (distance: number, unit: string) => void
  /** "Everyone sees it", while the map is the one shown to players (the shared ruler, src/tableMarks.ts). */
  share?: ReactNode
}) {
  const scale = scaleOf(map)
  const px = pathPixels(points)
  const [naming, setNaming] = useState(false)
  const [known, setKnown] = useState('')
  const [unit, setUnit] = useState<string>(scale?.unit ?? 'miles')
  const d = scale ? toDistance(px, scale) : 0
  const overland = !!scale && OVERLAND.includes(scale.unit)
  return (
    <div className="map-toolbar measure-bar">
      <span className="bar-name"><strong>Ruler</strong> <Help topic="ruler" /></span>
      {points.length < 2 ? (
        <span className="muted small">{forDevice('Click points along the route. Double-click or press Clear to start again.')}</span>
      ) : scale ? (
        <>
          {/* on squares, counted as a token's drag counts them (the same words every screen gives the shared ruler) */}
          <span className="measure-total">{squaresText(map, roundPoints(points)) ?? distanceText(d, scale.unit)}</span>
          {overland && (
            <span className="measure-paces small">
              {PACES.map((p) => (
                <span key={p.id}>
                  {p.label}: <b>{daysText(travelDays(d, scale.unit, p.id)!)}</b>
                </span>
              ))}
            </span>
          )}
          {isGM && overland && onJourney && (
            <button className="small" onClick={() => onJourney(d, scale.unit)} title="Turn this line into a trip: see the arrival date, then Set out or Skip to arrival">
              Plan a trip along this line
            </button>
          )}
        </>
      ) : (
        <span className="muted small">{isGM ? 'This map has no scale yet. Name the length of this line to set one:' : 'Your GM hasn’t set this map’s scale yet.'}</span>
      )}
      {points.length >= 2 && isGM && !map.grid && (
        naming || !scale ? (
          <form
            className="row"
            onSubmit={async (e) => {
              e.preventDefault()
              const n = Number(known)
              if (!(n > 0) || !(px > 0)) return
              await db.maps.update(map.id, { scale: { pixels: px, distance: n, unit } })
              setNaming(false)
              setKnown('')
            }}
          >
            <span className="small">This line is</span>
            <input className="hp-input" type="number" min={0} step="any" value={known} onChange={(e) => setKnown(e.target.value)} aria-label="Its real length" />
            <select value={unit} onChange={(e) => setUnit(e.target.value)} aria-label="Unit">
              {UNITS.map((u) => (
                <option key={u}>{u}</option>
              ))}
            </select>
            <button className="primary" disabled={!(Number(known) > 0)}>
              Set scale
            </button>
          </form>
        ) : (
          <button className="ghost small" onClick={() => setNaming(true)} title="Measure something you know the length of, and name it, to set the map’s scale">
            Set scale from this line
          </button>
        )
      )}
      <button onClick={onUndo} disabled={!points.length}>
        Undo point
      </button>
      <button onClick={onClear} disabled={!points.length}>
        Clear
      </button>
      {share}
    </div>
  )
}

/** In Map settings: how far the whole map is across, as a quick way to set the scale. */
export function ScaleSetting({ map }: { map: WorldMap }) {
  const scale = scaleOf(map)
  const across = scale ? toDistance(map.width, scale) : 0
  const [value, setValue] = useState(scale ? String(Math.round(across * 100) / 100) : '')
  const [unit, setUnit] = useState<string>(scale?.unit ?? 'miles')
  // A hex map counts its own miles by its hexes (Map settings › Hexes): said beside the scale, so the two can't be mistaken for one.
  const hexes = readHexes(map.hexes)
  const hexMiles = hexes ? Math.round(Math.max(0, acrossFor(hexes.size, map.width, !!hexes.pointy)) * (hexes.miles ?? 6) * 10) / 10 : undefined
  const save = (v: string, u: string) => {
    const n = Number(v)
    if (n > 0) void db.maps.update(map.id, { scale: { pixels: map.width, distance: n, unit: u } })
  }
  return (
    <label>
      <span>
        Scale <Help topic="mapScale" />
      </span>
      <span className="row wrap">
        <span className="small">From left to right, the map is</span>
        <input
          className="hp-input scale-value"
          type="number"
          min={0}
          step="any"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onBlur={() => save(value, unit)}
          aria-label="How far across"
        />
        <select
          className="scale-unit"
          value={unit}
          onChange={(e) => {
            setUnit(e.target.value)
            save(value, e.target.value)
          }}
          aria-label="Unit"
        >
          {UNITS.map((u) => (
            <option key={u}>{u}</option>
          ))}
        </select>
        <span className="small">across</span>
      </span>
      {hexMiles !== undefined && hexMiles > 0 && (
        <small className="muted hex-scale-note">
          By its hexes (each {distanceText(hexes!.miles ?? 6, 'miles')} across) the map is about {distanceText(hexMiles, 'miles')} from left to right. This scale is the ruler’s and Trip’s.{' '}
          {!(scale && scale.unit === 'miles' && Math.abs(across - hexMiles) < 0.05 * hexMiles) && (
            <button
              type="button"
              className="link small"
              onClick={async () => {
                const was = map.scale
                await db.maps.update(map.id, { scale: { pixels: map.width, distance: hexMiles, unit: 'miles' } })
                setValue(String(hexMiles))
                setUnit('miles')
                toast(`The scale follows the hexes: ${distanceText(hexMiles, 'miles')} across.`, () => db.maps.update(map.id, { scale: was }))
              }}
            >
              Use the hexes’ {distanceText(hexMiles, 'miles')}
            </button>
          )}
        </small>
      )}
      {map.scale && (
        <button
          type="button"
          className="link small"
          onClick={async () => {
            const was = map.scale
            await db.maps.update(map.id, { scale: undefined })
            toast('Scale removed.', () => db.maps.update(map.id, { scale: was }))
          }}
        >
          Remove the scale
        </button>
      )}
    </label>
  )
}
