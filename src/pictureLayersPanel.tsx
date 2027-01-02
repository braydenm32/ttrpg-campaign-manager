import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Eye, Lock } from '@phosphor-icons/react'
import { binFile, restoreFromBin } from './bin'
import { assetUses } from './assetUses'
import { useWords } from './building'
import { DraftText } from './components'
import { db, newId, type PictureLayer, type World, type WorldMap } from './db'
import { errorText } from './errorWords'
import { Help } from './help'
import { formatBytes, imageSize, saveFileAsAsset, useAssetUrl } from './hooks'
import { Ico } from './icons'
import { onePress } from './onePress'
import { changePictures, paintForPlayers, playersHave, savedPictures, touchesPlayers } from './pictureLayers'
import { cleanPictures, liftablePictures, liftSteps, MOST_LAYERS, MOST_LIFTS, namesOf, pictureKey, shownPictures, solidOf } from './pictureLayerList'
import { besideOf, liftFileId, liftFileIds, liftsOn, ordinaryOf, touchesLifts } from './liftPins'
import { useLiftsAllowed } from './liftsAllowed'
import { paintAllLifted } from './pictureLifts'
import { secretNamesInPlain } from './links'
import { sureTheyMayKnow } from './SecretNamesWarning'
import { useReview } from './review'
import { outOfRoom, toast } from './undo'
import './pictureLayers.css'

/**
 * The pictures laid over an uploaded map, in the map's Layers panel beside the named layers: add one from
 * a file, name it, put it over or under the others, make it see-through, and show it to players. Each
 * starts GM only. Anything that changes what players have in front of them opens the usual review first,
 * with the very picture they would get in it: taking a roof off shows what was under it, so that asks too.
 */

type Change = (list: PictureLayer[]) => PictureLayer[]
const withPart = (id: string, patch: Partial<PictureLayer>): Change => (l) => l.map((x) => (x.id === id ? { ...x, ...patch } : x))
/** For an Undo that lets players lift a layer again: only under the name that was looked over, never one it was given since (players read it). */
const liftBack = (l: PictureLayer, patch: Partial<PictureLayer> = {}): Change => (all) => all.map((x) => (x.id === l.id ? { ...x, ...patch, lift: l.lift && x.name === l.name ? true : undefined } : x))
const moved =
  (id: string, by: number): Change =>
  (l) => {
    const i = l.findIndex((x) => x.id === id)
    if (i < 0 || i + by < 0 || i + by >= l.length) return l
    const next = [...l]
    const [x] = next.splice(i, 1)
    next.splice(i + by, 0, x)
    return next
  }

/** What the review says for a change to what players see. */
interface Asked {
  title: string
  warn?: string
  confirm: string
  /** A layer going out to players: always asked, also on a map they can't see yet. */
  showing?: boolean
  /** A layer they can lift from now on, by name: that name goes out with it. */
  lifting?: string
}

export function PictureLayers({ world, map, list, hidden, setHidden, onTry }: { world: World; map: WorldMap; list: PictureLayer[]; /** What is hidden on the GM's map now, named layers and pictures alike. */ hidden: Set<string>; setHidden: (next: Set<string>) => void; /** How solid a layer is while its slider is dragged, for the map beside it. */ onTry: (id: string, solid: number | undefined) => void }) {
  const words = useWords()
  const { ask, dialog } = useReview()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const file = useRef<HTMLInputElement>(null)
  const them = words.building ? 'readers' : 'players'
  const Them = words.building ? 'Readers' : 'Players'
  const sizes = useLiveQuery(async () => {
    const [theirs, ...files] = await db.assets.bulkGet([map.playerImageId ?? '', ...list.map((l) => l.imageId)])
    const lifted = (await db.assets.bulkGet(liftFileIds(map.id))).filter((a) => a !== undefined)
    return { lifted: { files: new Set(lifted.map((a) => a.id)), count: lifted.length, size: lifted.reduce((n, a) => n + a.size, 0) }, of: new Map(files.flatMap((a) => (a ? [[a.id, a.size] as const] : []))), theirs: shownPictures(list).length ? (theirs?.size ?? 0) : 0 }
  }, [map.playerImageId, list])

  // What players can lift now, by the pins that carry it: one the list asks for that isn't among them couldn't be made yet.
  const ordinary = ordinaryOf(map)
  const lifts = useLiveQuery(async () => liftsOn(await db.pins.where({ mapId: map.id }).toArray(), {}, besideOf(await db.assets.get(ordinary))), [map.id, ordinary])
  const allowed = useLiftsAllowed()
  const steps = liftSteps(list)
  const notYet = (l: PictureLayer) => {
    const step = steps.find((s) => s.n === liftablePictures(list).findIndex((x) => x.id === l.id) + 1)
    return !!step && !!lifts && !!sizes && !(lifts.some((x) => x.n === step.n) && sizes.lifted.files.has(liftFileId(map.id, step.n)))
  }

  /** Makes a change; when it touches what players have, the review comes first, with the picture they would get. Answers whether it was made. */
  const apply = async (change: Change, asked: Asked) => {
    setError('')
    setBusy(true)
    const urls: string[] = []
    const show = (blob: Blob) => {
      urls.push(URL.createObjectURL(blob))
      return urls.at(-1)
    }
    try {
      const was = await savedPictures(map)
      const next = cleanPictures(change(was))
      const now = await db.maps.get(map.id)
      if (!now) return false
      if ((touchesPlayers(was, next) || touchesLifts(was, next)) && (asked.showing || (await playersHave(now)))) {
        const painted = await paintForPlayers(now, next)
        if (!painted) throw new Error('This map’s picture isn’t on this device yet. Try again once it has arrived.')
        const mine = next.filter((l) => !l.players)
        // The most they could see: every layer they can lift taken off.
        const off = liftablePictures(next)
        const bare = off.length ? await paintAllLifted(now, next) : undefined
        const secret = asked.lifting ? secretNamesInPlain(asked.lifting, await db.entities.where({ worldId: world.id }).toArray()) : []
        const names = namesOf(off)
        const warn = [asked.warn, secret.length ? `The name “${asked.lifting}” goes to ${them} with it, and it names ${secret.map((n) => `“${n}”`).join(', ')}, which ${them} can’t see. Rename the layer first if they shouldn’t read that.` : '', off.length && !bare ? `What is under ${names} can’t be shown here: a picture it needs isn’t on this device. ${Them} can lift ${off.length === 1 ? 'it' : 'them'} once it is.` : '', painted.missing.length ? `The picture of ${painted.missing.map((n) => `“${n}”`).join(', ')} isn’t on this device, so it isn’t in this one and whatever it covered shows.` : ''].filter(Boolean).join(' ')
        const ok = await ask({
          title: asked.title,
          warn: warn || undefined,
          see: [
            <span className="map-age-look" key="look">
              The map’s picture like this{now.fog?.on ? ', under the fog: only what you’ve uncovered of it' : ''}, with anything drawn or written on it
              <img src={show(painted.look)} alt={`The map as ${them} would see it`} />
            </span>,
            ...(bare
              ? [
                  <span className="map-age-look" key="bare">
                    {now.fog?.on ? `Once the fog is off this map: what is under ${names}, for whoever lifts ${off.length === 1 ? 'it' : 'them'}` : `What is under ${names}, for whoever lifts ${off.length === 1 ? 'it' : 'them'}`}
                    <img src={show(bare)} alt={`The map as ${them} would see it with ${names} lifted off`} />
                  </span>,
                ]
              : []),
            ...(off.length ? [`The ${off.length === 1 ? 'name' : 'names'} ${names}`] : []),
          ],
          kept: [off.length ? 'The names of your other layers, and how many there are' : 'The names of your layers, and how many there are', ...(mine.length ? [`${mine.length === 1 ? 'The layer' : 'The layers'} ${mine.map((l) => `“${l.name}”`).join(', ')}`] : [])],
          note: now.visibility === 'players' ? undefined : `${Them} get it once this map is ${words.building ? 'public' : 'revealed'} too.`,
          confirm: asked.confirm,
        })
        if (!ok) return false
        // (what was looked over is what goes out: a layer changed somewhere else meanwhile is looked at again)
        if (JSON.stringify(await savedPictures(map)) !== JSON.stringify(was)) {
          setError('The layers were changed somewhere else while you were looking, so nothing was done. Try again.')
          return false
        }
      }
      await changePictures(map.id, change)
      return true
    } catch (err) {
      setError(errorText(outOfRoom(err) ? 'Couldn’t save that: this device has run out of room. Free some space, then try again.' : 'Couldn’t change the layers. Try again.', err))
      return false
    } finally {
      for (const url of urls) URL.revokeObjectURL(url)
      setBusy(false)
    }
  }
  const undoing = (change: Change) => () => changePictures(map.id, change)

  const show = (l: PictureLayer) =>
    onePress(`picture-show:${l.id}`, async () => {
      if (l.players) {
        const done = await apply(withPart(l.id, { players: undefined }), { title: `Take “${l.name}” off what ${them} see?`, warn: 'Whatever this layer covers shows again.', confirm: 'Take it off' })
        if (done) toast(`“${l.name}” is ${words.building ? 'private' : 'GM only'} again.`, undoing(liftBack(l, { players: true })))
      } else {
        const done = await apply(withPart(l.id, { players: true }), { title: words.building ? `Make “${l.name}” public?` : `Show “${l.name}” to players?`, confirm: words.building ? 'Make it public' : 'Show it to players', showing: true })
        if (done) toast(map.visibility === 'gm' ? `${Them} get “${l.name}” once this map is ${words.building ? 'public' : 'revealed'}.` : `${Them} see “${l.name}” on this map.`, undoing(withPart(l.id, { players: undefined })))
      }
    })
  const letLift = (l: PictureLayer, on: boolean) =>
    onePress(`picture-lift:${l.id}`, async () => {
      // (taking it back shows nobody anything new, so it is done at once)
      const done = on
        ? await apply(withPart(l.id, { lift: true }), { title: `Let ${them} lift “${l.name}”?`, warn: `Whoever lifts it sees what it covers.${liftablePictures(list).some((x) => list.indexOf(x) < list.indexOf(l)) ? ' The layers above it that they can lift come off with it.' : ''}`, confirm: `Let ${them} lift it`, showing: true, lifting: l.name })
        : await changePictures(map.id, withPart(l.id, { lift: undefined })).then(() => true, (err) => (setError(errorText('Couldn’t change the layers. Try again.', err)), false))
      if (done) toast(on ? `${Them} can lift “${l.name}” off this map.` : `${Them} can’t lift “${l.name}” any more.`, undoing(on ? withPart(l.id, { lift: undefined }) : liftBack(l)))
    })
  const rename = async (l: PictureLayer, name: string) => {
    if (l.lift && !(await sureTheyMayKnow(world.id, name))) return
    await changePictures(map.id, withPart(l.id, { name }))
  }
  const remove = (l: PictureLayer) =>
    onePress(`picture-remove:${l.id}`, async () => {
      const at = list.findIndex((x) => x.id === l.id)
      if (!(await apply((all) => all.filter((x) => x.id !== l.id), { title: `Delete “${l.name}”?`, warn: `${Them} see this layer now. Whatever it covers shows again.`, confirm: 'Delete the layer' }))) return
      // Its file goes too, so it takes no more room, unless something else in the world uses it.
      const used = (await assetUses(world.id)).get(l.imageId)?.length
      const bin = used ? undefined : await binFile(l.imageId)
      toast(`The layer “${l.name}” is deleted.${bin ? ' Its picture waits in Recently deleted for a month.' : ''}`, async () => {
        if (bin) await restoreFromBin(bin)
        await changePictures(map.id, (all) => (all.some((x) => x.id === l.id) ? all : [...all.slice(0, at), l, ...all.slice(at)]))
      })
    })
  const move = (l: PictureLayer, by: number) => void apply(moved(l.id, by), { title: `Move “${l.name}” ${by < 0 ? 'up' : 'down'}?`, warn: `This changes what ${them} see: the layer on top covers the ones under it.`, confirm: 'Move it' })
  const add = async (f: File) => {
    setError('')
    setBusy(true)
    try {
      // (read once before it is kept, so a file that is no picture never becomes a layer)
      await imageSize(f)
      const name = f.name.replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ').trim().slice(0, 60) || 'Picture'
      const imageId = await saveFileAsAsset(world.id, f, f.name, ['map', 'layer'])
      await changePictures(map.id, (l) => [{ id: newId(), name, imageId }, ...l])
    } catch (err) {
      setError(errorText(outOfRoom(err) ? 'Couldn’t keep that picture: this device has run out of room. Free some space, then try again.' : 'Couldn’t keep that picture. Use a JPEG, PNG or WebP, then try again.', err))
    } finally {
      setBusy(false)
    }
  }
  const total = list.reduce((n, l) => n + (sizes?.of.get(l.imageId) ?? 0), 0)
  return (
    <section className="picture-layers" aria-label="Pictures over the map">
      <h3>
        Pictures over the map <Help topic="pictureLayers" />
      </h3>
      {list.length === 0 && <p className="muted small">Lay more pictures over this one: a roof, the floor above, snow, or your own key with the secret doors.</p>}
      {list.length > 0 && (
        <ul className="picture-layer-list">
          {list.map((l, i) => (
            <PictureRow
              key={l.id}
              layer={l}
              map={map}
              size={sizes?.of.get(l.imageId)}
              waiting={!!sizes && !sizes.of.has(l.imageId)}
              busy={busy}
              first={i === 0}
              last={i === list.length - 1}
              on={!hidden.has(pictureKey(l))}
              setOn={(on) => {
                const next = new Set(hidden)
                if (on) next.delete(pictureKey(l))
                else next.add(pictureKey(l))
                setHidden(next)
              }}
              onRename={(name) => void rename(l, name)}
              onOff={(off) => void changePictures(map.id, withPart(l.id, { off: off ? true : undefined }))}
              onMove={(by) => move(l, by)}
              onRemove={() => void remove(l)}
              onShow={() => void show(l)}
              tip={allowed && l.id === shownPictures(list)[0]?.id}
              offer={allowed || !!l.lift}
              full={!l.lift && liftablePictures(list).length >= MOST_LIFTS}
              notYet={notYet(l)}
              onLift={(on) => void letLift(l, on)}
              onTry={(solid) => onTry(l.id, solid)}
              onSolid={(solid) => apply(withPart(l.id, { opacity: solid }), { title: `Change how solid “${l.name}” is?`, warn: `This changes what ${them} see: what is under the layer shows through it.`, confirm: 'Change it' })}
            />
          ))}
        </ul>
      )}
      <div className="row wrap">
        <label className={`button${busy || list.length >= MOST_LAYERS ? ' off' : ''}`} aria-disabled={busy || list.length >= MOST_LAYERS || undefined}>
          + Add a picture…
          <input
            ref={file}
            type="file"
            accept="image/*"
            className="sr-only"
            aria-label="Add a picture over this map"
            disabled={busy || list.length >= MOST_LAYERS}
            onChange={(e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (f) void add(f)
            }}
          />
        </label>
        {busy && <span className="muted small" role="status">Working on the picture…</span>}
      </div>
      {error && <p className="error small" role="alert">{error}</p>}
      {list.length >= MOST_LAYERS && <p className="muted small">A map takes up to {MOST_LAYERS} pictures.</p>}
      {total > 0 && (
        <p className="muted small">
          {list.length === 1 ? 'This picture takes' : `These ${list.length} pictures take`} {formatBytes(total)}
          {sizes!.theirs ? `, and the one made from them for ${them} ${formatBytes(sizes!.theirs)}` : ''}
          {sizes!.lifted.count ? `, and the ${sizes!.lifted.count === 1 ? 'one' : sizes!.lifted.count} with a layer lifted off ${formatBytes(sizes!.lifted.size)}` : ''}
          {world.cloud?.enabled ? ', on this device and of your cloud space.' : ' on this device.'}
        </p>
      )}
      {dialog}
    </section>
  )
}

function PictureRow({
  layer: l,
  map,
  size,
  waiting,
  busy,
  first,
  last,
  on,
  setOn,
  onRename,
  onOff,
  onMove,
  onRemove,
  onShow,
  tip,
  offer,
  full,
  notYet,
  onLift,
  onTry,
  onSolid,
}: {
  layer: PictureLayer
  map: WorldMap
  size?: number
  waiting: boolean
  busy: boolean
  first: boolean
  last: boolean
  on: boolean
  setOn: (on: boolean) => void
  onRename: (name: string) => void
  onOff: (off: boolean) => void
  onMove: (by: number) => void
  onRemove: () => void
  onShow: () => void
  /** The first layer players see: the tip about lifting stands there, once. */
  tip: boolean
  /** The tick is there at all: the server is ready for it (src/liftsAllowed.ts), or this one is ticked already and can be taken back. */
  offer: boolean
  /** As many layers as can be lifted already, without this one. */
  full: boolean
  /** Ticked, and its picture couldn't be made here yet. */
  notYet: boolean
  onLift: (on: boolean) => void
  onTry: (solid: number | undefined) => void
  onSolid: (solid: number) => Promise<boolean>
}) {
  const words = useWords()
  const url = useAssetUrl(l.imageId)
  // The slider's own place while it is dragged; saved when it is let go of (a review may say no: then it goes back).
  const [solid, setSolid] = useState<number>()
  const [odd, setOdd] = useState(false)
  const value = solid ?? solidOf(l)
  const settle = async () => {
    if (solid === undefined) return
    if (solid !== solidOf(l)) await onSolid(solid)
    setSolid(undefined)
    onTry(undefined)
  }
  const trying = useRef(onTry)
  useEffect(() => {
    trying.current = onTry
  })
  useEffect(() => () => trying.current(undefined), [])
  const percent = `${Math.round(value * 100)}%`
  return (
    <li className="picture-layer">
      <div className="picture-layer-top">
        <label className="picture-layer-see">
          <input type="checkbox" checked={on} aria-label={`Show “${l.name}” on my map`} title="Show this picture on your own map now" onChange={(e) => setOn(e.target.checked)} />
          {url ? (
            <img
              src={url}
              alt=""
              onLoad={(e) => {
                const { naturalWidth: w, naturalHeight: h } = e.currentTarget
                setOdd(!!w && !!h && Math.abs((w / h) * (map.height / map.width) - 1) > 0.02)
              }}
            />
          ) : (
            <span className="picture-layer-blank" />
          )}
        </label>
        <DraftText value={l.name} aria-label={`Name of the picture “${l.name}”`} onCommit={(v) => v.trim() && onRename(v.trim().slice(0, 60))} saveOn="leave" maxLength={60} />
      </div>
      <div className="picture-layer-row">
        <button type="button" className={`vis-control compact ${l.players ? 'players' : 'gm'}`} disabled={busy} onClick={onShow}>
          <Ico as={l.players ? Eye : Lock} /> {l.players ? words.shown : words.hidden}
          <span className="vis-change">{l.players ? (words.building ? 'Make private' : 'Hide') : words.building ? 'Make public…' : 'Show…'}</span>
        </button>
        <span className="picture-layer-moves">
          <button type="button" className="ghost small" disabled={first || busy} onClick={() => onMove(-1)} aria-label={`Move “${l.name}” up`}>
            ↑
          </button>
          <button type="button" className="ghost small" disabled={last || busy} onClick={() => onMove(1)} aria-label={`Move “${l.name}” down`}>
            ↓
          </button>
          <button type="button" className="ghost small" disabled={busy} onClick={onRemove} aria-label={`Delete the picture “${l.name}”`}>
            ×
          </button>
        </span>
      </div>
      <div className="picture-layer-row">
        <label className="picture-layer-solid small">
          <span>Solid {percent}</span>
          <input
            type="range"
            min={0.1}
            max={1}
            step={0.05}
            value={value}
            disabled={busy}
            aria-label={`How solid “${l.name}” is`}
            aria-valuetext={percent}
            onChange={(e) => {
              const v = Math.round(Number(e.target.value) * 100) / 100
              setSolid(v)
              onTry(v)
            }}
            onPointerUp={() => void settle()}
            onBlur={() => void settle()}
          />
        </label>
        <label className="inline-check small">
          <input type="checkbox" checked={!!l.off} onChange={(e) => onOff(e.target.checked)} /> Starts hidden
        </label>
      </div>
      {l.players && offer && (
        <div className="picture-layer-row picture-layer-lift">
          <label className="inline-check small">
            <input type="checkbox" checked={!!l.lift} disabled={busy || full} aria-describedby={full || l.lift ? `${l.id}-lift` : undefined} onChange={(e) => onLift(e.target.checked)} /> {words.building ? 'Readers can lift this' : 'Players can lift this'}
          </label>
          {tip && <Help topic="liftable" keep />}
          {(full || (l.lift && (map.fog?.on || notYet))) && (
            <p className="muted small" id={`${l.id}-lift`}>
              {full ? `They can lift up to ${MOST_LIFTS} layers of a map.` : map.fog?.on ? 'Not while this map has fog.' : 'Not yet: a picture it needs isn’t on this device, or is still on its way.'}
            </p>
          )}
        </div>
      )}
      {(waiting || odd || size !== undefined) && (
        <p className="muted small">
          {waiting ? 'Its picture isn’t on this device yet.' : formatBytes(size ?? 0)}
          {odd && '. Not the same shape as the map, so it is stretched to fit.'}
        </p>
      )}
    </li>
  )
}
