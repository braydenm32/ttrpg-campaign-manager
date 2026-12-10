/**
 * "Draw on this map": an uploaded map picture opened in the map builder. The picture stays as it
 * was, under the drawing (Drawing.underlay keeps its file id), and the map gets a picture of its own
 * that the builder draws again on every change, so everything that shows a map (pins, fog, the
 * players' copy without the GM's secrets, Show players) works as it does for a drawn map. The
 * uploaded file never reaches players by itself: they get the map's picture, with it inside.
 * "Take the drawing off" puts the picture back as it was.
 */
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Modal } from './components'
import { db, newId, type Asset, type Pin, type WorldMap } from './db'
import { Help } from './help'
import { drawingOn, likelyScene, underlayOf, type Scene } from './mapDrawing'
import { keepMapVersion } from './mapVersions'
import { worldPath } from './paths'
import { toast } from './undo'

/**
 * Starts drawing on an uploaded map: the map gets a picture of its own (to begin with, a copy of
 * the upload), and the upload goes under the drawing. Returns the map's new picture id.
 */
export async function startDrawingOn(map: WorldMap, scene: Scene) {
  if (map.drawing) throw new Error('This map is drawn already.')
  const file = await db.assets.get(map.imageId)
  if (!file) throw new Error('The map’s picture isn’t on this device yet.')
  const id = newId()
  const now = Date.now()
  await db.transaction('rw', [db.maps, db.assets], async () => {
    await db.assets.add({
      ...file,
      id,
      name: `${map.name} (drawn).${file.mime === 'image/png' ? 'png' : file.mime === 'image/webp' ? 'webp' : 'jpg'}`,
      tags: [...new Set([...file.tags, 'map', 'drawn'])],
      // like every map picture, it reaches players only through the map
      visibility: 'gm',
      createdAt: now,
      updatedAt: now,
    })
    await db.maps.update(map.id, { imageId: id, drawing: drawingOn(map, scene) })
  })
  return id
}

/**
 * Takes the drawing off a map drawn on an uploaded picture: the picture becomes the map's again,
 * and the drawn pictures and the pins of linked pieces go. The drawing is kept as a version on this
 * device, and Undo puts everything back.
 */
export async function takeDrawingOff(map: WorldMap): Promise<(() => Promise<void>) | undefined> {
  const under = underlayOf(map)
  if (!under || !map.drawing) return undefined
  if (!(await db.assets.get(under))) throw new Error('Your picture isn’t on this device yet, so the drawing has to stay for now.')
  const drawing = map.drawing
  const files = (await db.assets.bulkGet([map.imageId, map.playerImageId].filter((x): x is string => !!x))).filter((a): a is Asset => !!a)
  const pins: Pin[] = await db.pins.where({ mapId: map.id }).filter((p) => !!p.pieceId).toArray()
  await keepMapVersion(map, drawing, 'Before the drawing came off').catch(() => undefined)
  await db.transaction('rw', [db.maps, db.assets, db.pins], async () => {
    await db.maps.update(map.id, { imageId: under, drawing: undefined, playerImageId: undefined })
    await db.assets.bulkDelete(files.map((f) => f.id))
    await db.pins.bulkDelete(pins.map((p) => p.id))
  })
  return async () => {
    const now = Date.now()
    await db.transaction('rw', [db.maps, db.assets, db.pins], async () => {
      await db.assets.bulkPut(files.map((f) => ({ ...f, updatedAt: now })))
      await db.pins.bulkPut(pins)
      await db.maps.update(map.id, { imageId: map.imageId, drawing, playerImageId: map.playerImageId })
    })
  }
}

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
            navigate(`${worldPath(map.worldId)}/maps/${map.id}/draw`)
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not start drawing. Try again.')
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
        {error && <p className="error small">{error}</p>}
        <div className="row end">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="primary" disabled={busy}>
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
          if (!confirm('Take the drawing off and go back to your picture alone? Pins stay; pieces linked to pages stop being clickable. Undo puts it all back.')) return
          setBusy(true)
          try {
            const undo = await takeDrawingOff(map)
            if (undo) toast('The drawing is off: the map is your picture again.', undo)
          } catch (err) {
            toast(err instanceof Error ? err.message : 'Could not take the drawing off.')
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
