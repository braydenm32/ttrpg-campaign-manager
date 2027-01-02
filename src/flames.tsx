/**
 * Lights that flicker (the tick beside a light's colour): on the GM's own map and the table screens on
 * the GM's device, the edge of the light wavers. A show and nothing else:
 *  - three small pictures of the edges (flameEdges in src/fog.ts), made once and again only when the light
 *    or the map changes, are faded in and out by the stylesheet. No frame runs any of the app's code,
 *    works out a wall, writes or sends anything.
 *  - they only darken lit ground, so they show nothing the painted picture doesn't.
 *  - what counts as seen goes by the light's steady reach (src/mapLight.ts, src/sightNow.ts), which never
 *    hears of this.
 * It isn't drawn on players' own devices: they are sent only the painted picture, which doesn't say where a
 * flame is or which light is one, and telling them would be telling more than the picture shows.
 * It stops where the device asks for less motion, and with “Show flicker on this device” off.
 */
import L from 'leaflet'
import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useMemo, useState } from 'react'
import { ImageOverlay } from 'react-leaflet'
import { db, type WorldMap } from './db'
import { useFlames, useStill } from './deviceChoices'
import { flameEdges } from './fog'
import { carriedLooksOf, lookOf } from './lightColour'
import { carriedLights, lightsOf, lit } from './mapLight'
import './flames.css'

/** Over the dark, which is over the GM's pictures laid on the map (src/mapLightBar.tsx, src/pages/MapView.tsx): under them it was hidden by a solid one. */
const OVER_THE_DARK = 62

/** Whether any light of a map is set to flicker (the one a token no longer carries counts for nothing later on). */
const flickers = (map: WorldMap) => lit(map.fog) && (lightsOf(map.fog.light).some((l) => l.flicker === true) || !!lookOf(map.fog.light.party).flicker || [...carriedLooksOf(map.fog.light).values()].some((l) => l.flicker))

/**
 * The wavering edges over a map. `forTable`: a screen players look at (the table screens), where they
 * are cut to the ground players have been shown. Draws nothing, and reads nothing, when no light flickers.
 */
export function Flames({ map, forTable = false }: { map: WorldMap; forTable?: boolean }) {
  const on = useFlames()
  const still = useStill()
  return on && !still && flickers(map) ? <Edges map={map} forTable={forTable} /> : null
}

function Edges({ map, forTable }: { map: WorldMap; forTable: boolean }) {
  const bounds = useMemo(() => L.latLngBounds([0, 0], [map.height, map.width]), [map.height, map.width])
  // (by what they hold, not which copy of them this is, as DarkLayer: the map is read again on every change)
  const fog = map.fog
  const light = JSON.stringify([fog?.light ?? null, fog?.walls ?? null, fog?.portals ?? null, fog?.doors ?? null, forTable ? (fog?.shapes.map((s) => s.id) ?? null) : null])
  // Where the lights that move stand now: the party's, and those tokens carry that players get.
  const moving = useLiveQuery(async () => {
    const pins = await db.pins.where({ mapId: map.id }).toArray()
    return JSON.stringify([pins.find((p) => p.party && p.visibility === 'players')?.position ?? null, carriedLights(map, map.fog?.light, pins)])
  }, [map])
  const drawing = map.drawing
  const [urls, setUrls] = useState<string[]>([])
  useEffect(() => {
    if (moving === undefined) return
    let gone = false
    let made: string[] = []
    const t = setTimeout(() => {
      flameEdges(map, forTable)
        .then((blobs) => {
          if (gone) return
          made = blobs.map((b) => URL.createObjectURL(b))
          setUrls(made)
        })
        .catch(() => {})
    }, 150)
    return () => {
      gone = true
      clearTimeout(t)
      if (made.length) setTimeout(() => made.forEach((u) => URL.revokeObjectURL(u)), 2000)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [light, moving, drawing, forTable, map.width, map.height])
  return (
    <>
      {urls.map((u, i) => (
        <ImageOverlay key={i} url={u} bounds={bounds} interactive={false} className={`flame-edge flame-edge-${i}`} zIndex={OVER_THE_DARK} />
      ))}
    </>
  )
}
