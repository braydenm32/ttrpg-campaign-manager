import { useState, type ReactNode } from 'react'
import { Help } from './help'
import './mapToolbar.css'

/**
 * The GM's map toolbar on a laptop (src/pages/MapView.tsx), the owner's picks of 18 December:
 *
 *  - 11c, “Build | Play” at its start: Build shows the tools that mark and set up the map, Play the
 *    tools for the table; Select and What players see are on both. Which side shows is this device's
 *    own, for each world (localStorage); a map being shown live opens on Play. A worldbuilding world
 *    has no Play side, so no switch, and a phone keeps its bar of five (src/mapPhoneTools.tsx).
 *  - 12b, “What players see”: the fog, how it lifts and the light in one panel beside the map, in
 *    place of the Fog and Light bars. The parts are the same components as before (the fog tools,
 *    UncoverChoice and TheySeeBox, the Light bar's), only put together here.
 */

export type MapSide = 'build' | 'play'

const sideKey = (worldId: string) => `atlas.mapSide.${worldId}`

function savedSide(worldId: string): MapSide | undefined {
  try {
    const v = localStorage.getItem(sideKey(worldId))
    return v === 'build' || v === 'play' ? v : undefined
  } catch {
    return undefined
  }
}

/**
 * The side showing, and a way to change it. It starts, once the world is known, on Play when the map
 * is being shown live to players, else on the side last picked in this world on this device (Build
 * the first time). `remember` false changes it for now only (a tool of the other side picked some
 * other way than its button, as a page's “Put it on the map” picks Pin).
 */
export function useMapSide(worldId: string | undefined, ready: boolean, shownLive: boolean) {
  const [picked, setPicked] = useState<MapSide>()
  const [start, setStart] = useState<MapSide>()
  if (!start && ready && worldId) setStart(shownLive ? 'play' : (savedSide(worldId) ?? 'build'))
  const side: MapSide = picked ?? start ?? 'build'
  const choose = (next: MapSide, remember = true) => {
    setPicked(next)
    if (!remember || !worldId) return
    try {
      localStorage.setItem(sideKey(worldId), next)
    } catch {
      // private window or blocked storage: it just isn't remembered
    }
  }
  return [side, choose] as const
}

/** “Build | Play”, the first thing on the toolbar. */
export function MapSideSwitch({ side, onChange }: { side: MapSide; onChange: (side: MapSide) => void }) {
  return (
    <div className="segmented map-side" role="radiogroup" aria-label="Build or Play">
      {(
        [
          ['build', 'Build', 'The tools that mark and set up the map'],
          ['play', 'Play', 'The tools for the table'],
        ] as const
      ).map(([id, label, title]) => (
        <button key={id} type="button" role="radio" aria-checked={side === id} className={side === id ? 'on' : ''} title={title}
          // One Tab stop, as a set of choices is: the arrow keys move to the other side.
          tabIndex={side === id ? 0 : -1}
          onKeyDown={(e) => {
            if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return
            e.preventDefault()
            onChange(id === 'build' ? 'play' : 'build')
            const other = e.currentTarget.nextElementSibling ?? e.currentTarget.previousElementSibling
            ;(other as HTMLElement | null)?.focus()
          }}
          onClick={() => side !== id && onChange(id)}
        >
          {label}
        </button>
      ))}
    </div>
  )
}

/**
 * The “What players see” panel: Fog, then How it lifts (only where Party's view can be: a world with a
 * game, the owner's own map), then Light, and the longer notes behind “More”.
 */
export function PlayersSeePanel({
  title,
  onClose,
  fog,
  lifts,
  light,
  more,
  look,
}: {
  title: string
  onClose: () => void
  /** "As players see it" (src/asPlayers.tsx), first under the heading. */
  look?: ReactNode
  fog: ReactNode
  /** UncoverChoice and TheySeeBox. */
  lifts?: ReactNode
  light?: ReactNode
  /** The notes on walls, doors and the lights drawn on the map. */
  more?: ReactNode
}) {
  return (
    <div className="players-see">
      <header>
        <h2>
          {title} <Help topic="playersSee" />
        </h2>
        <button className="ghost" onClick={onClose} aria-label="Close">
          ×
        </button>
      </header>
      {look}
      {fog}
      {lifts && (
        <section className="see-part see-lifts">
          <h3>
            How it lifts <Help topic="partyView" />
          </h3>
          {lifts}
        </section>
      )}
      {light}
      {more && (
        <details className="see-more">
          <summary>More: walls, doors and lights drawn on the map</summary>
          {more}
        </details>
      )}
    </div>
  )
}
