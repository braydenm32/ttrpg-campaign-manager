import { useRef, useState } from 'react'
import { db, type Entity, type MapAge, type PinWhen, type World, type WorldMap } from './db'
import { Help } from './help'
import { saveFileAsAsset, useAssetUrl } from './hooks'
import { ImagePicker } from './ImagePicker'
import { agesOf, cleanWhen, endOf, whenText } from './mapTime'
import { WhenInput } from './mapTimeBar'
import { outOfRoom, toast } from './undo'
import { errorText } from './errorWords'

/**
 * Earlier pictures of a map: the land itself as it was up to a date (before the sea came in, before
 * the forest was cleared). The time bar under the map swaps the picture as the date passes; the
 * map's own picture is today's. Pins keep their places, so an earlier picture should be the same
 * shape as the map's (it is stretched to fit when it isn't).
 *
 * They are the owner's own: kept in gmScreen.mapAges, which players are never sent, as GM-only files.
 * Players and readers get today's picture at every date.
 */

const listFor = (world: World, mapId: string): MapAge[] => world.gmScreen?.mapAges?.[mapId] ?? []

async function saveAges(worldId: string, mapId: string, change: (list: MapAge[]) => MapAge[]) {
  const w = await db.worlds.get(worldId)
  if (!w) return
  const next = change(listFor(w, mapId))
  const all = { ...(w.gmScreen?.mapAges ?? {}) }
  if (next.length) all[mapId] = next
  else delete all[mapId]
  await db.worlds.update(worldId, { gmScreen: { pages: [], rolls: [], ...(w.gmScreen ?? {}), mapAges: all }, updatedAt: Date.now() })
}

function AgeRow({ world, map, age }: { world: World; map: WorldMap; age: MapAge }) {
  const url = useAssetUrl(age.imageId)
  return (
    <li className="map-age">
      {url ? <img src={url} alt="" /> : <span className="map-age-blank" />}
      <span className="map-age-when">
        <span className="small muted">The map up to</span>
        <WhenInput calendar={world.calendar} label="The map looked like this up to" value={age.until} onChange={(until) => until && void saveAges(world.id, map.id, (l) => l.map((a) => (a.id === age.id ? { ...a, until } : a)))} />
      </span>
      <button
        type="button"
        className="ghost small"
        aria-label={`Remove the picture up to ${whenText(world.calendar, age.until)}`}
        onClick={async () => {
          await saveAges(world.id, map.id, (l) => l.filter((a) => a.id !== age.id))
          toast('That earlier picture is off the map. The file is still in Files.', () => saveAges(world.id, map.id, (l) => (l.some((a) => a.id === age.id) ? l : [...l, age])))
        }}
      >
        ×
      </button>
    </li>
  )
}

/** In Map settings: the map's earlier pictures, each with the date it lasted to, and the way to add one. */
export function AgesSetting({ world, map, entities }: { world: World; map: WorldMap; entities: Entity[] }) {
  const ages = agesOf(listFor(world, map.id), world.calendar).map((a) => a.age)
  const [until, setUntil] = useState<PinWhen>()
  const [picking, setPicking] = useState(false)
  const [error, setError] = useState('')
  const file = useRef<HTMLInputElement>(null)
  const add = async (imageId: string) => {
    if (!until) return
    // (one picture to a date: another given the same date takes its place)
    const last = endOf(world.calendar, until)
    const had = ages.some((a) => endOf(world.calendar, a.until) === last)
    await saveAges(world.id, map.id, (l) => [...l.filter((a) => !cleanWhen(a.until) || endOf(world.calendar, cleanWhen(a.until)!) !== last), { id: crypto.randomUUID(), until, imageId }])
    if (had) toast(`That is now the picture up to ${whenText(world.calendar, until)}. The one it had is still in Files.`)
    setUntil(undefined)
  }
  return (
    <div className="map-ages">
      <span>
        Earlier pictures <Help topic="mapAges" keep />
      </span>
      {ages.length > 0 && (
        <ul>
          {ages.map((a) => (
            <AgeRow key={a.id} world={world} map={map} age={a} />
          ))}
        </ul>
      )}
      <div className="map-age-new">
        <span className="small muted">{ages.length ? 'Another: the map looked different up to' : 'Did the land look different once? The map looked like another picture up to'}</span>
        <WhenInput calendar={world.calendar} label="A new earlier picture lasts up to" value={until} onChange={setUntil} />
        <div className="row wrap">
          <button type="button" disabled={!until} onClick={() => file.current?.click()}>
            Upload that picture…
          </button>
          <button type="button" disabled={!until} onClick={() => setPicking(true)}>
            Use an existing image…
          </button>
        </div>
        {!until && <small className="muted">Give the date first, then the picture.</small>}
        <input
          ref={file}
          type="file"
          accept="image/*"
          hidden
          aria-label="An earlier picture of this map"
          onChange={async (e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (!f) return
            setError('')
            try {
              await add(await saveFileAsAsset(world.id, f, `${map.name} (earlier): ${f.name}`, ['map']))
            } catch (err) {
              setError(errorText(outOfRoom(err) ? 'Couldn’t keep that picture: this device has run out of room. Free some space, then try again.' : 'Couldn’t keep that picture. Use a JPEG, PNG or WebP, then try again.', err))
            }
          }}
        />
        {error && <p className="error" role="alert">{error}</p>}
      </div>
      {picking && (
        <ImagePicker
          worldId={world.id}
          entities={entities}
          pageName={map.name}
          onClose={() => setPicking(false)}
          onPick={(id) => {
            setPicking(false)
            void add(id)
          }}
        />
      )}
    </div>
  )
}
