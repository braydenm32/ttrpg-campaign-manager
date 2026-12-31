import { useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useWords } from './building'
import { db, type Entity, type MapAge, type PinWhen, type World, type WorldMap } from './db'
import { Help } from './help'
import { saveFileAsAsset, useAssetUrl } from './hooks'
import { ImagePicker } from './ImagePicker'
import { changeAges, neverForPlayers, ownFile, ownPictures, showAge } from './mapPictures'
import { cleanWhen, dayAfter, endOf, nowDay, startOf, whenText } from './mapTime'
import { WhenInput } from './mapTimeBar'
import { VisibilityControl } from './reveal'
import { outOfRoom, toast } from './undo'
import { errorText } from './errorWords'

/**
 * Earlier pictures of a map: the land itself as it was up to a date (before the sea came in, before
 * the forest was cleared). The time bar under the map swaps the picture as the date passes; the
 * map's own picture is today's. Pins keep their places, so an earlier picture should be the same
 * shape as the map's (it is stretched to fit when it isn't).
 *
 * They are the owner's own: kept in gmScreen.mapAges, which players are never sent, as GM-only files.
 * Each one starts GM only, and has its own review and switch here; how a shown one reaches players
 * and readers, and what holds it back, is in src/mapPictures.ts.
 */

function AgeRow({ world, map, age, shown, never }: { world: World; map: WorldMap; age: MapAge; shown: boolean; never: boolean }) {
  const words = useWords()
  const url = useAssetUrl(age.imageId)
  const [failed, setFailed] = useState('')
  const c = world.calendar
  const upTo = whenText(c, age.until)
  const them = words.building ? 'Readers' : 'Players'
  const first = dayAfter(c, age.until)
  const now = nowDay(c)
  // Why nobody but the owner has it, or would have it yet.
  const blocked = never
    ? 'This one stays yours: it is your own copy of a map with fog or hidden pieces, so it would show what they hide.'
    : map.fog?.on
      ? `${shown ? `${them} don’t have it while this map has fog` : 'It can’t be shown while this map has fog'}: it would show the ground you covered.`
      : ''
  const waits = [
    map.visibility !== 'players' ? `${them} get it once this map is ${words.building ? 'public' : 'revealed'} too.` : '',
    now !== undefined && startOf(c, first) > now ? `Your world hasn’t reached the end of it: ${them.toLowerCase()} get it from ${whenText(c, first)}.` : '',
  ].filter(Boolean)
  return (
    <li className="map-age">
      {url ? <img src={url} alt="" /> : <span className="map-age-blank" />}
      <span className="map-age-when">
        <span className="small muted">The map up to</span>
        <WhenInput calendar={c} label="The map looked like this up to" value={age.until} onChange={(until) => until && void changeAges(world, map, (l) => l.map((a) => (a.id === age.id ? { ...a, until } : a)))} />
      </span>
      <button
        type="button"
        className="ghost small"
        aria-label={`Remove the picture up to ${upTo}`}
        onClick={async () => {
          await changeAges(world, map, (l) => l.filter((a) => a.id !== age.id))
          toast('That earlier picture is off the map. The file is still in Files.', async () => {
            await changeAges(world, map, (l) => (l.some((a) => a.id === age.id) ? l : [...l, age]))
            if (shown) await showAge(world, map, age.id, true)
          })
        }}
      >
        ×
      </button>
      <div className="map-age-shown">
        {(shown || !blocked) && (
          <VisibilityControl
            compact
            value={shown ? 'players' : 'gm'}
            onChange={async (v) => {
              const done = await showAge(world, map, age.id, v === 'players')
              setFailed(done ? '' : 'That picture couldn’t be shown: it has gone from this list, or isn’t on this device yet.')
              return done
            }}
            name={`the map’s picture up to ${upTo}`}
            see={[
              <span className="map-age-look" key="look">
                The whole picture, as it is here, with anything drawn or written on it
                {url && <img src={url} alt={`The map up to ${upTo}`} />}
              </span>,
              `Its date: the map looked like this up to ${upTo}`,
            ]}
            kept={['The file’s name', 'The map’s other earlier pictures: each is shown on its own']}
            warn={waits.length ? waits.join(' ') : undefined}
          />
        )}
        {(blocked || (shown && waits.length > 0)) && <small className="muted">{blocked || waits.join(' ')}</small>}
        {failed && (
          <p className="error small" role="alert">
            {failed}
          </p>
        )}
      </div>
    </li>
  )
}

/** In Map settings: the map's earlier pictures, each with the date it lasted to, and the way to add one. */
export function AgesSetting({ world, map, entities }: { world: World; map: WorldMap; entities: Entity[] }) {
  const pins = useLiveQuery(() => db.pins.where({ mapId: map.id }).filter((p) => !!p.picture).toArray(), [map.id])
  const never = useLiveQuery(async () => neverForPlayers(await db.maps.where({ worldId: world.id }).toArray()), [world.id])
  const ages = ownPictures(world.gmScreen?.mapAges?.[map.id], pins ?? [], world.calendar)
  const [until, setUntil] = useState<PinWhen>()
  const [picking, setPicking] = useState(false)
  const [error, setError] = useState('')
  const file = useRef<HTMLInputElement>(null)
  const add = async (imageId: string) => {
    if (!until) return
    setError('')
    // (a map's own picture is painted over as that map is drawn on: this one keeps a copy of it as it is now)
    const file = await ownFile(map, { imageId })
    if (file === 'never') return setError('That is your own copy of a map with fog or hidden pieces, so it can’t be an earlier picture. Upload the picture instead.')
    if (file === 'missing') return setError('That picture isn’t on this device yet. Try again once it has arrived.')
    // (one picture to a date: another given the same date takes its place)
    const last = endOf(world.calendar, until)
    const had = ages.some((a) => endOf(world.calendar, a.until) === last)
    await changeAges(world, map, (l) => [...l.filter((a) => !cleanWhen(a.until) || endOf(world.calendar, cleanWhen(a.until)!) !== last), { id: crypto.randomUUID(), until, ...file }])
    if (had) toast(`That is now the picture up to ${whenText(world.calendar, until)}. The one it had is still in Files.`)
    setUntil(undefined)
  }
  return (
    <div className="map-ages">
      <span>
        Earlier pictures <Help topic="mapAges" keep />
      </span>
      {/* (nothing is said of who has which until that is read) */}
      {pins && ages.length > 0 && (
        <>
          <ul>
            {ages.map((a) => (
              <AgeRow key={a.id} world={world} map={map} age={a} shown={pins.some((p) => p.id === a.id && p.visibility === 'players')} never={!!never?.has(a.imageId) || (!!a.from && !!never?.has(a.from) && !pins.some((p) => p.id === a.id && p.visibility === 'players'))} />
            ))}
          </ul>
          <small className="muted">
            Each one is yours alone until you show it. <Help topic="mapAgesShown" />
          </small>
        </>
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
            void add(id).catch((err) => setError(errorText(outOfRoom(err) ? 'Couldn’t keep that picture: this device has run out of room. Free some space, then try again.' : 'Couldn’t keep that picture. Try again.', err)))
          }}
        />
      )}
    </div>
  )
}
