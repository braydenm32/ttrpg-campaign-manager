/**
 * What the party sees, worked out whenever it may have changed (Party's view, src/partySight.ts): for
 * the GM, mounted once per tab with the world (App.tsx, beside LiveMapHost). Draws nothing.
 */
import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useSyncExternalStore } from 'react'
import { isBuilding } from './building'
import { db, type World } from './db'
import { fogHereSince, onFogHostChange } from './fog'
import { isLiveMap, useShownMap } from './liveMap'
import { eyesOf, worksOutHere } from './mapSight'
import { isOpenHere, keepOldTabsOut, onOpenChange, watched, workOutSight } from './partySight'

/** Bumps when a map is opened or closed here, the device keeping a map live changes, or this tab comes to the front or goes behind. */
let version = 0
const listen = (fn: () => void) => {
  const heard = () => {
    version++
    fn()
  }
  const a = onOpenChange(heard)
  const b = onFogHostChange(heard)
  document.addEventListener('visibilitychange', heard)
  return () => {
    a()
    b()
    document.removeEventListener('visibilitychange', heard)
  }
}

/** Whether this tab works out a map (worksOutHere): shown from this device (see fogChangedHere in src/fog.ts), or shown nowhere and open in this tab while it is in front. */
const looksAfter = (mapId: string, shownId: string | undefined) =>
  worksOutHere({ shown: mapId === shownId, keptHere: (fogHereSince(mapId) ?? 0) > 0, openHere: isOpenHere(mapId), inFront: document.visibilityState === 'visible' })

/**
 * Works out what the party sees on each map in Party's view that this tab looks after (looksAfter).
 * Once per change across this device's tabs (workOutSight sees to that), and nothing is written when
 * nothing new is seen. Nothing at all in a worldbuilding world (no campaign, or "Hide game tools"): its
 * stored choice stays, and picks up again when the game tools are back.
 */
export function PartySightHost({ world }: { world: World }) {
  const showing = isLiveMap(world.showing) && !world.spread ? world.showing : undefined
  const shown = useShownMap(world.id, showing)
  const shownId = shown?.id
  useSyncExternalStore(listen, () => version)
  const campaigns = useLiveQuery(() => db.campaigns.where({ worldId: world.id }).count(), [world.id])
  // (only the maps' ids: a quick read, however big the maps are)
  const ids = useLiveQuery(() => db.maps.where({ worldId: world.id }).primaryKeys(), [world.id])
  if (campaigns === undefined || isBuilding(world, campaigns)) return null
  const mine = (ids ?? []).filter((id) => looksAfter(id, shownId))
  return (
    <>
      {mine.map((id) => (
        <PartySight key={id} mapId={id} shownId={shownId} />
      ))}
    </>
  )
}

/**
 * One map: a moment after anything the party's sight depends on changes, it is worked out (if this tab
 * still looks after it). While it is mounted a tab of this device still on the version before is kept
 * from working it out (keepOldTabsOut).
 */
function PartySight({ mapId, shownId }: { mapId: string; shownId: string | undefined }) {
  useEffect(() => keepOldTabsOut(mapId), [mapId])
  // Read here so a change to any of them is heard: the map, its pins, the GM's numbers and loans (the world) and the eyes' pages.
  const heard = useLiveQuery(async () => {
    const map = await db.maps.get(mapId)
    if (!map || !watched(map)) return undefined
    const pins = await db.pins.where({ mapId }).toArray()
    const world = await db.worlds.get(map.worldId)
    const pages = await db.entities.bulkGet(eyesOf(pins, world?.gmScreen?.tokenLoans).flatMap((p) => (p.entityId ? [p.entityId] : [])))
    return { at: Date.now(), n: pins.length + pages.length + (world ? 1 : 0) }
  }, [mapId])
  useEffect(() => {
    if (!heard) return
    const t = setTimeout(() => {
      if (looksAfter(mapId, shownId)) void workOutSight(mapId)
    }, 120)
    return () => clearTimeout(t)
  }, [heard, mapId, shownId])
  return null
}
