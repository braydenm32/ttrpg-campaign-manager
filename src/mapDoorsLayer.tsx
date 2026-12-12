import L from 'leaflet'
import { useMemo } from 'react'
import { Marker } from 'react-leaflet'
import type { LiveDoor } from './cloud/livePins'
import { db, type WorldMap } from './db'
import { fogChangedHere } from './fog'
import { Help } from './help'
import { doorIconSvg } from './icons'
import { doorEntry, withDoor, type MapDoor } from './mapDoors'
import { toast } from './undo'

/**
 * Doors on a map (sums in src/mapDoors.ts): the GM's badges to open and shut them with a click, on the
 * map's own screen, and the badges players see on a shown map for the doors the GM opened or shut.
 * Badges are not pins: nothing is written to db.pins, and a click on one never reaches the map.
 */

/**
 * Opens or shuts a door (MapFog.doors) and leaves the rest of the fog as it was: a map with no fog gets
 * one, off. This device keeps the shown map live from now on, as with any fog change. Returns Undo,
 * which puts that door back as it was (with a fog that came only for it gone again).
 */
export async function setDoor(map: Pick<WorldMap, 'id'>, key: string, open: boolean) {
  let before: { had: boolean; entry?: 'open' | 'shut' } | undefined
  fogChangedHere(map.id)
  await db.maps
    .where('id')
    .equals(map.id)
    .modify((m) => {
      before = { had: !!m.fog, entry: doorEntry(m.fog?.doors, key) }
      m.fog = withDoor(m, key, open ? 'open' : 'shut')
    })
  return () => {
    const was = before
    if (!was) return
    fogChangedHere(map.id)
    return db.maps
      .where('id')
      .equals(map.id)
      .modify((m) => {
        const fog = withDoor(m, key, was.entry)
        if (!was.had && !fog.on && !fog.shapes.length && Object.keys(fog).every((k) => k === 'on' || k === 'shapes')) delete m.fog
        else m.fog = fog
      })
  }
}

/** What a badge says: how the door is, and on the GM's screen what a click does. */
export const doorWords = (open: boolean, click: boolean) => (open ? `Door: open.${click ? ' Click to shut.' : ''}` : `Door: shut.${click ? ' Click to open.' : ''}`)

const badge = (open: boolean, label: string, more = '') =>
  L.divIcon({
    className: '',
    html: `<div class="door-badge ${open ? 'open' : 'shut'}${more}" role="img" aria-label="${label}">${doorIconSvg(open)}</div>`,
    iconSize: [26, 26],
    iconAnchor: [13, 13],
  })

/**
 * The GM's badges, one on each door: a click opens a shut door or shuts an open one, with an Undo in
 * the note. A secret door's badge is dashed (players see plain wall there until it is opened).
 */
export function DoorBadges({ map, doors }: { map: Pick<WorldMap, 'id'>; doors: MapDoor[] }) {
  return (
    <>
      {doors.map((d) => (
        <Marker
          // (made again when it flips, so its words follow)
          key={`${d.key}:${d.open}`}
          position={d.at}
          icon={badge(d.open, doorWords(d.open, true), `${d.secret ? ' secret-door' : ''} for-gm`)}
          title={doorWords(d.open, true)}
          // (over the tokens, so a door stays in reach with someone standing at it; under a token being dragged)
          zIndexOffset={1100}
          eventHandlers={{
            click: async (e) => {
              L.DomEvent.stopPropagation(e)
              const undo = await setDoor(map, d.key, !d.open)
              toast(d.open ? 'Door shut.' : 'Door opened.', undo)
            },
          }}
        />
      ))}
    </>
  )
}

/** A short word in the Tokens and Light bars, on a map with doors: what a badge does, and its help tip. */
export function DoorsNote() {
  return (
    <span className="row small doors-note">
      <strong>Doors</strong> <Help topic="mapDoors" /> <span className="muted">Click one to open or shut it.</span>
    </span>
  )
}

/** Players' badges on a shown map (phones, the TV, the table screen, the GM's preview): only looked at, never clicked, and under the tokens. */
export function PlayersDoors({ doors }: { doors: LiveDoor[] }) {
  const icons = useMemo(() => ({ open: badge(true, doorWords(true, false)), shut: badge(false, doorWords(false, false)) }), [])
  return (
    <>
      {doors.map((d, i) => (
        <Marker key={`${i}:${d.at[0]},${d.at[1]}:${d.open}`} position={d.at} icon={d.open ? icons.open : icons.shut} title={doorWords(d.open, false)} interactive={false} keyboard={false} zIndexOffset={200} />
      ))}
    </>
  )
}
