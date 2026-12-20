import { Link } from 'react-router-dom'
import { ArrowUp } from '@phosphor-icons/react'
import { Ico } from './icons'
import { useMemo } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from './db'
import { pinRevealed } from './fogReveal'
import { playersPin } from './mapTime'
import { useViewMode } from './viewMode'
import { parentsOf } from './mapNesting'
import { useVisibleMaps } from './counts'
import { useVisibleEntities, useWorld } from './hooks'
import { worldPath } from './paths'

/** “Up to: The Reach” beside a map's name, for a map a pin on another map opens (17b). */
export function MapUpLink({ mapId }: { mapId: string }) {
  const { worldId } = useWorld()
  const parents = useMapParents()
  const maps = useVisibleMaps(worldId)
  const up = maps.find((m) => m.id === parents.get(mapId))
  if (!up) return null
  return (
    <Link className="map-up" to={`${worldPath(worldId)}/maps/${up.id}`} title={`This map is inside ${up.name}`}>
      <Ico as={ArrowUp} /> Up to: {up.name}
    </Link>
  )
}

/** The parents of the world's maps, as this reader (the GM, or a player or the GM's view as one) gets them. */
export function useMapParents(): Map<string, string> {
  const { worldId, world } = useWorld()
  const { isGM, canSee, previewAs } = useViewMode()
  const maps = useVisibleMaps(worldId)
  const pages = useVisibleEntities(worldId)
  const as = previewAs?.userId
  const today = world?.calendar
  const stored = useLiveQuery(() => db.pins.where({ worldId }).toArray(), [worldId])
  return useMemo(() => {
    const pins = stored ?? []
    const seen = new Map(maps.map((m) => [m.id, m]))
    const readable = new Set(pages.map((e) => e.id))
    const mine = isGM
      ? pins
      : pins.flatMap((p) => {
          const on = seen.get(p.mapId)
          if (!on || !(canSee(p.visibility) || (!!as && !!p.revealedTo?.includes(as))) || !pinRevealed(on.fog?.on ? on.fog : undefined, p)) return []
          const kept = playersPin(p, today)
          // a link to a page the reader can't see is no link (player_view drops it)
          return kept ? [{ ...kept, entityId: kept.entityId && readable.has(kept.entityId) ? kept.entityId : undefined }] : []
        })
    return parentsOf(maps, mine)
  }, [maps, stored, pages, isGM, canSee, as, today])
}
