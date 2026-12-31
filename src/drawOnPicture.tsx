/**
 * "Draw on this map": an uploaded map picture opened in the map builder. A copy of the picture,
 * a file only the drawing points at (Drawing.underlay), goes under the drawing, and the map's own
 * picture is drawn again on every change, so everything that shows a map (pins, fog, the players'
 * copy without the GM's secrets, Show this map (live)) works as it does for a drawn map. The copy never
 * reaches players by itself: they get the map's picture, with it inside. "Take the drawing off"
 * puts the picture back as it was.
 */
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Modal } from './components'
import { db, newId, type Pin, type WorldMap } from './db'
import { Help } from './help'
import { freshRow } from './keptFiles'
import { drawingOn, likelyScene, underlayOf, type Drawing, type Scene } from './mapDrawing'
import { keepMapVersion } from './mapVersions'
import { worldPath } from './paths'
import { followPicture, keepForPlayers, withShownPictures } from './pictureLayers'
import { settlePictures } from './pictureSettle'
import { toast } from './undo'
import { errorText } from './errorWords'

/** Pictures bigger than this many pixels are too big to draw on in a browser (Safari stops at about 16.7 million per canvas). */
export const MOST_PIXELS = 16_000_000

/**
 * Starts drawing on an uploaded map. The upload is copied to a file of its own that only the
 * drawing points at (so nothing else, such as a handout or a page's picture, ever shares it), and
 * the map's own picture is drawn again from then on, with the copy underneath.
 */
export async function startDrawingOn(map: WorldMap, scene: Scene) {
  if (map.drawing) throw new Error('This map is drawn already.')
  if (map.width * map.height > MOST_PIXELS) throw new Error('This picture is too big to draw on here. Make it smaller (16 million pixels at most, about 4600 × 3400) and upload it again.')
  const kept = await db.assets.get(map.imageId)
  if (!kept) throw new Error('The map’s picture isn’t on this device yet.')
  const file = await freshRow(kept)
  const under = newId()
  const now = Date.now()
  const squares = map.grid && map.grid.size > 0
  await db.transaction('rw', [db.maps, db.assets], async () => {
    await db.assets.add({
      ...file,
      id: under,
      name: `${map.name} (your picture, under the drawing).${file.mime === 'image/png' ? 'png' : file.mime === 'image/webp' ? 'webp' : 'jpg'}`,
      tags: ['map', 'underlay'],
      // never sent to players by itself: they get the map's picture, with it inside
      visibility: 'gm',
      createdAt: now,
      updatedAt: now,
    })
    await db.maps.update(map.id, {
      drawing: drawingOn({ imageId: under, grid: map.grid }, scene),
      // a battle map has squares: with none set, the builder's are the picture's (no lines drawn over it)
      ...(scene === 'battle' && !squares ? { grid: { size: 70, x: 0, y: 0, lines: false } } : {}),
    })
  })
  return under
}

/**
 * Takes the drawing off a map drawn on an uploaded picture: the map's picture becomes the upload
 * again, and the players' copy, the copy under the drawing and the pins of linked pieces go. The
 * drawing is kept as a version on this device, and Undo puts everything back.
 */
export async function takeDrawingOff(map: WorldMap): Promise<(() => Promise<void>) | undefined> {
  const under = underlayOf(map)
  if (!under || !map.drawing) return undefined
  const keptUnder = await db.assets.get(under)
  if (!keptUnder?.blob) throw new Error('Your picture isn’t on this device yet, so the drawing has to stay for now.')
  // Made afresh before anything goes: the map takes this one's picture, and Undo puts all three back.
  const underFile = await freshRow(keptUnder)
  const drawing = map.drawing
  const keptMain = await db.assets.get(map.imageId)
  const mainFile = keptMain && (await freshRow(keptMain))
  const keptPlayers = map.playerImageId ? await db.assets.get(map.playerImageId) : undefined
  const playersFile = keptPlayers && (await freshRow(keptPlayers))
  const pins: Pin[] = await db.pins.where({ mapId: map.id }).filter((p) => !!p.pieceId).toArray()
  // The pictures the GM lays over the map and shows stay on what players get (src/pictureLayers.ts): the upload is
  // never theirs uncovered, not even for a moment.
  const over = await withShownPictures(map, underFile.blob, undefined)
  await keepMapVersion(map, drawing, 'Before the drawing came off').catch(() => undefined)
  const now = Math.max(Date.now(), (keptMain?.updatedAt ?? 0) + 1)
  await db.transaction('rw', [db.worlds, db.maps, db.assets, db.pins], async () => {
    await db.assets.update(map.imageId, { blob: underFile.blob, size: underFile.size, mime: underFile.mime, updatedAt: now })
    await db.assets.bulkDelete([under])
    await db.pins.bulkDelete(pins.map((p) => p.id))
    await db.maps.update(map.id, { drawing: undefined })
    if (!over.leave) await keepForPlayers(map, over.blob, over.mark(now, underFile.size))
  })
  await over.after().catch(() => {})
  return async () => {
    // drawn on again since: putting this drawing back would leave the new one's files behind
    if ((await db.maps.get(map.id))?.drawing) return void toast('The map has been drawn on again since, so this can’t be undone.')
    const at = Date.now()
    // (a players' copy made since for the picture alone goes: the one from before comes back)
    const since = (await db.maps.get(map.id))?.playerImageId
    await db.transaction('rw', [db.worlds, db.maps, db.assets, db.pins], async () => {
      if (since && since !== map.playerImageId) await db.assets.delete(since)
      await db.assets.bulkPut([underFile, ...(mainFile ? [mainFile] : []), ...(playersFile ? [playersFile] : [])].map((f) => ({ ...f, updatedAt: at })))
      await db.pins.bulkPut(pins)
      await db.maps.update(map.id, { drawing, playerImageId: map.playerImageId })
      if (map.playerImageId) await followPicture(map.worldId, since ?? map.imageId, map.playerImageId)
    })
    // (the layers may have changed since)
    await settlePictures(map.id).catch(() => {})
  }
}

/** A drawing that would draw over its own picture: never saved (the upload would be lost). */
export const drawsOverItself = (map: Pick<WorldMap, 'imageId' | 'playerImageId'>, d: Pick<Drawing, 'underlay'> | undefined) =>
  !!d?.underlay && (d.underlay.imageId === map.imageId || d.underlay.imageId === map.playerImageId)

const KINDS: [Scene, string, string][] = [
  ['world', 'World or region', 'Mountains, forests, towns and labels drawn as little pictures, roads and rivers'],
  ['city', 'Town or city', 'Houses, a castle, docks and fields seen from above, streets and town walls'],
  ['battle', 'Battle map or dungeon', 'Trees, doors, furniture and traps; walls, fences and rooms on its squares'],
]

/** The "Draw on this map" box: which pieces the GM wants (the kind of map), then into the builder. */
export function DrawOnPicture({ map, onClose }: { map: WorldMap; onClose: () => void }) {
  const navigate = useNavigate()
  const [scene, setScene] = useState<Scene>(() => likelyScene(map))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const tooBig = map.width * map.height > MOST_PIXELS
  return (
    <Modal title="Draw on this map" onClose={onClose}>
      <form
        className="form"
        onSubmit={async (e) => {
          e.preventDefault()
          if (busy) return
          setBusy(true)
          setError('')
          try {
            await startDrawingOn(map, scene)
            navigate(`${worldPath(map.worldId)}/maps/${map.id}/draw`, { state: { fresh: true } })
          } catch (err) {
            setError(errorText('Couldn’t start drawing on this map. Try again.', err))
            setBusy(false)
          }
        }}
      >
        <p className="muted small">
          Your picture stays underneath, as it is. Add pieces, labels, roads, walls and rooms on top; anything you tick GM only (a secret door, a trap) stays off the players’ copy. <Help topic="drawOnPicture" />
        </p>
        <div className="label">
          <span>Which pieces do you want?</span>
          <div className="map-kinds" role="radiogroup" aria-label="Kind of map">
            {KINDS.map(([k, title, note]) => (
              <button key={k} type="button" role="radio" aria-checked={scene === k} className={scene === k ? 'on' : ''} onClick={() => setScene(k)}>
                <strong>{title}</strong>
                <small>{note}</small>
              </button>
            ))}
          </div>
        </div>
        {scene === 'battle' && !(map.grid && map.grid.size > 0) && (
          <p className="muted small">Tip: set the picture’s squares first (Map settings › Squares), so walls and rooms line up with them.</p>
        )}
        {tooBig && <p className="error small" role="alert">This picture is too big to draw on here ({map.width} × {map.height}). Make it smaller (16 million pixels at most, about 4600 × 3400) and upload it again.</p>}
        {error && <p className="error small" role="alert">{error}</p>}
        <div className="row end">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="primary" disabled={busy || tooBig}>
            {busy ? 'Opening the builder…' : 'Start drawing'}
          </button>
        </div>
      </form>
    </Modal>
  )
}

/** Map settings: go back to the uploaded picture alone. */
export function TakeDrawingOff({ map }: { map: WorldMap }) {
  const [busy, setBusy] = useState(false)
  if (!underlayOf(map)) return null
  return (
    <div className="label">
      <span>
        Drawn on your picture <Help topic="drawOnPicture" />
      </span>
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          // No question: the note's Undo puts the drawing back.
          setBusy(true)
          try {
            const undo = await takeDrawingOff(map)
            if (undo) toast('The drawing is off: the map is your picture again. Pins stay; pieces linked to pages stop being clickable.', undo)
          } catch (err) {
            toast(errorText('Couldn’t take the drawing off. Try again.', err))
          } finally {
            setBusy(false)
          }
        }}
      >
        Take the drawing off
      </button>
    </div>
  )
}
