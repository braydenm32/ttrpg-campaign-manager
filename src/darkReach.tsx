/**
 * How far the picked token sees in the dark, as a dashed line on the GM's own map: walls and shut doors
 * stopping it. Only drawn there (src/pages/MapView.tsx, never on the table screen, a preview or a
 * player's device), so a foe's own number (gmScreen.tokenDark) never leaves the GM's screens. It uncovers
 * nothing and changes nothing players see.
 */
import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'
import { db, type Entity, type Pin, type WorldMap } from './db'
import { pixelsPerFoot } from './mapLight'
import { darkFeetOf, darkPatches, eyeAt, seesFar } from './mapSight'
import { wallsOf } from './mapWalls'
import { MarkLine } from './markLine'

export function DarkReach({ map, token, page }: { map: WorldMap; token: Pin; page?: Entity }) {
  const dark = !!map.fog?.on && map.fog.light?.level === 'dark'
  const feet = useLiveQuery(() => db.worlds.get(map.worldId).then((w) => darkFeetOf(w?.gmScreen?.tokenDark, token.id, page)), [map.worldId, token.id, page]) ?? 0
  const at = token.position
  const [line, setLine] = useState<[number, number][]>()
  useEffect(() => {
    if (!dark || !feet || !at) return setLine(undefined)
    let gone = false
    void wallsOf(map).then(({ walls }) => {
      if (gone) return
      const reach = Math.min(feet * pixelsPerFoot(map), seesFar(map, walls) ?? Infinity)
      const [seen] = darkPatches([eyeAt({ id: token.id, position: at }, map.height, reach)], walls)
      setLine(seen && [...seen, seen[0]].map(([x, y]) => [map.height - y, x]))
    })
    return () => {
      gone = true
    }
  }, [map, dark, feet, at, token.id])
  return line ? <MarkLine positions={line} colour="var(--gm-mark)" weight={2} dash="6 7" className="dark-reach" /> : null
}
