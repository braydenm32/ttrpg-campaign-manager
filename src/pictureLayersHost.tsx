import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useRef, useState } from 'react'
import { isBuilding } from './building'
import { db, type World } from './db'
import { pictureTroubles, settlePictures, settleWorld, troubleWords } from './pictureSettle'
import { dropWarning, warnUntilClosed } from './undo'

/** How long a picture another device made, that doesn't fit this one's list, is given before this one paints it (sync, which looks at the cloud again first, is mostly there before). */
const A_MOMENT = 8000

/**
 * While a world is open on a GM device, whatever screen shows: the pictures players get of its maps with
 * layers are put right as soon as they are out of date (src/pictureSettle.ts), and where this device can't,
 * a note says so until it can (`say`: never in the player view, where somebody else may be looking).
 */
export function PictureLayersHost({ world, say }: { world: World; say: boolean }) {
  const id = world.id
  // (looked at again after a try, whatever came of it)
  const [tried, setTried] = useState(0)
  const seen = useLiveQuery(async () => JSON.stringify(await pictureTroubles(id)), [id, tried])
  const campaigns = useLiveQuery(() => db.campaigns.where({ worldId: id }).count(), [id])
  const building = isBuilding(world, campaigns)

  // Once as it opens, every map: also one whose last layer was taken off on another device.
  useEffect(() => {
    const t = setTimeout(() => void settleWorld(id, true).catch((e) => console.warn('Players’ pictures of maps with layers', e)), 1500)
    return () => clearTimeout(t)
  }, [id])

  const work = seen === undefined ? '' : JSON.stringify([(JSON.parse(seen) as Awaited<ReturnType<typeof pictureTroubles>>).mine, (JSON.parse(seen) as Awaited<ReturnType<typeof pictureTroubles>>).soon])
  useEffect(() => {
    if (!work) return
    const [mine, soon] = JSON.parse(work) as [string[], string[]]
    let gone = false
    const go = async (ids: string[], now: boolean) => {
      for (const m of ids) if (!gone) await settlePictures(m, now).catch((e) => console.warn('Players’ picture of a map with layers', e))
      if (!gone) setTried((n) => n + 1)
    }
    const a = mine.length ? setTimeout(() => void go(mine, false), 300) : undefined
    const b = soon.length ? setTimeout(() => void go(soon, true), A_MOMENT) : undefined
    return () => {
      gone = true
      clearTimeout(a)
      clearTimeout(b)
    }
  }, [work])

  // The notes: one a map, taken away by itself once it is right. One that was closed isn't said again until it changes.
  const said = useRef<string[]>([])
  const words = say && campaigns !== undefined && seen !== undefined ? JSON.stringify((JSON.parse(seen) as Awaited<ReturnType<typeof pictureTroubles>>).troubles.map((t) => troubleWords(t, building))) : '[]'
  useEffect(() => {
    const now = JSON.parse(words) as string[]
    for (const t of said.current) if (!now.includes(t)) dropWarning(t)
    for (const t of now) if (!said.current.includes(t)) warnUntilClosed(t)
    said.current = now
  }, [words])
  useEffect(
    () => () => {
      for (const t of said.current) dropWarning(t)
      said.current = []
    },
    [id],
  )
  return null
}
