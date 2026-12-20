import { Eye, X } from '@phosphor-icons/react'
import { useEffect, useMemo } from 'react'
import type { Showing, WorldMap } from './db'
import { playersCopyId, renderPlayerFog } from './fog'
import { Help } from './help'
import { Ico } from './icons'
import { LiveMap } from './liveMap'

/**
 * "As players see it" in What players see (the owner's 11a, MAPSPLAY-10): the GM's map drawn for a
 * moment exactly as the table screen draws it, with the players' picture (the fog solid, the dark as
 * players get it) and only the pins and tokens pinsForPlayers gives them (LiveMap, as the GM's preview of
 * a shown map does). Only a look on this screen: nothing is kept, nothing is sent to anyone. A map that
 * is GM only has nothing to look at: players don't get it at all.
 */

export function AsPlayersSwitch({ map, on, setOn }: { map: WorldMap; on: boolean; setOn: (on: boolean) => void }) {
  const gmOnly = map.visibility !== 'players'
  return (
    <section className="see-part as-players-pick">
      <h3>
        As players see it <Help topic="asPlayers" />
      </h3>
      <button
        type="button"
        role="switch"
        aria-checked={on && !gmOnly}
        aria-label="As players see it"
        className="token-switch"
        disabled={gmOnly}
        title={gmOnly ? 'This map is GM only: players don’t get it at all until you reveal it.' : 'Draw the map as the table screen and players’ phones get it now. Nothing is sent.'}
        onClick={() => setOn(!on)}
      >
        <span className="switch-knob" aria-hidden="true" />
        Draw the map as they get it
      </button>
      {gmOnly && <p className="muted small">This map is GM only: players don’t get it at all until you reveal it.</p>}
    </section>
  )
}

/** The map as players get it, over the GM's own while the switch is on, with a frame and a way back. */
export function AsPlayersView({ map, onClose }: { map: WorldMap; onClose: () => void }) {
  const assetId = playersCopyId(map)
  // (a fogged map whose players' picture was never made yet: made now, on this device, as a print would)
  const missing = map.visibility === 'players' && !!map.fog?.on && !map.fog.imageId
  useEffect(() => {
    if (missing) void renderPlayerFog(map.id).catch(() => {})
  }, [missing, map.id])
  const showing = useMemo<Showing>(() => ({ id: `as-players:${map.id}`, kind: 'image', title: map.name, live: true, mapId: map.id, assetId, at: 0 }), [map.id, map.name, assetId])
  if (map.visibility !== 'players') return null
  return (
    <section className="as-players" aria-label="As players see it">
      <header className="as-players-bar" role="status">
        <Ico as={Eye} />
        <span>As players see it now: only what they get. Nothing is sent.</span>
        <button type="button" className="small" onClick={onClose}>
          <Ico as={X} /> Back to your map
        </button>
      </header>
      <div className="as-players-map">
        <LiveMap showing={showing} worldId={map.worldId} play />
      </div>
    </section>
  )
}
