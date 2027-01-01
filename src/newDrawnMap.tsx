import { useState, type ReactNode } from 'react'
import { Modal } from './components'
import { db, newId } from './db'
import { Help } from './help'
import { saveFileAsAsset } from './hooks'
import { emptyDrawing, GROUNDS, type Background, type GroundId, type Scene } from './mapDrawing'

type Kind = 'world' | 'battle'
type Size = 'small' | 'medium' | 'large'
/** How big each kind of map starts. Battle maps are whole 5 ft squares of 70 px. */
const SIZES: Record<Scene, Record<Size, [number, number]>> = {
  world: { small: [1600, 1100], medium: [2400, 1600], large: [3600, 2400] },
  city: { small: [1800, 1200], medium: [2400, 1600], large: [3600, 2400] },
  battle: { small: [1400, 1050], medium: [2100, 1400], large: [2800, 2100] },
}
const SIZE_LABEL: Record<Size, string> = { small: 'Small', medium: 'Medium', large: 'Large' }
/** What the size means, in words a GM can picture. */
function sizeNote(scene: Scene, [w, h]: [number, number]) {
  if (scene === 'battle') return `${w / 70} × ${h / 70} squares`
  // a town map has a 5 ft square every 7 px
  if (scene === 'city') return `about ${(Math.round((w / 7) * 5 / 50) * 50).toLocaleString()} × ${(Math.round((h / 7) * 5 / 50) * 50).toLocaleString()} ft`
  return `${w} × ${h} px`
}

/** What a new map starts with: for a world map, sea, land or a town; for a battle map, rock or a ground. */
type Start = 'sea' | 'land' | 'town' | 'rock' | GroundId

/**
 * The "Draw a new map" box. Opened for a place (a pin just put down on another map), it starts with
 * that place's name, begins as a town, and the new map is tied to the place's page.
 */
export function NewDrawnMap({
  worldId,
  onClose,
  onCreated,
  startName = '',
  startAs,
  locationId,
  lede,
}: {
  worldId: string
  onClose: () => void
  onCreated: (id: string) => void
  /** The name it starts with. */
  startName?: string
  /** What it starts as, when it isn't a world map on open sea. */
  startAs?: 'town' | 'battle'
  /** The place this map shows: its page opens the map. */
  locationId?: string
  /** A line above the form saying what the map is for. */
  lede?: ReactNode
}) {
  const [name, setName] = useState(startName)
  const [kind, setKind] = useState<Kind>(startAs === 'battle' ? 'battle' : 'world')
  const [start, setStart] = useState<Start>(startAs === 'battle' ? 'rock' : startAs === 'town' ? 'town' : 'sea')
  const [size, setSize] = useState<Size>('medium')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const scene: Scene = kind === 'battle' ? 'battle' : start === 'town' ? 'city' : 'world'
  const [w, h] = SIZES[scene][size]
  return (
    <Modal title="Draw a new map" onClose={onClose}>
      <form
        className="form"
        onSubmit={async (e) => {
          e.preventDefault()
          if (busy || !name.trim()) return
          setBusy(true)
          setError('')
          // let the button show it's working before the drawing ties the page up
          await new Promise((r) => setTimeout(r, 30))
          try {
            const bg: Background = start === 'sea' ? 'sea' : start === 'rock' ? 'stone' : scene === 'world' ? 'parchment' : 'grass'
            const ground: GroundId = start === 'rock' ? 'floor' : start === 'sea' || start === 'land' || start === 'town' ? 'grass' : start
            const drawing = emptyDrawing(bg, scene, ground)
            // a dungeon starts as solid rock to dig rooms out of
            if (start === 'rock') drawing.outside = 'rock'
            const { renderClassic, classicBlob, loadMapFonts } = await import('./mapArt/classic')
            await loadMapFonts()
            const blob = await classicBlob(renderClassic(drawing, w, h))
            const ext = blob.type === 'image/webp' ? 'webp' : blob.type === 'image/png' ? 'png' : 'jpg'
            const imageId = await saveFileAsAsset(worldId, blob, `${name.trim() || 'Map'}.${ext}`, ['map', 'drawn'])
            const id = newId()
            await db.maps.add({ id, worldId, name: name.trim() || 'Untitled map', imageId, width: w, height: h, visibility: 'gm', ...(locationId ? { locationId } : {}), drawing, createdAt: Date.now() })
            onCreated(id)
          } catch (err) {
            console.warn('Could not make the map', err)
            setError(err instanceof Error && /quota/i.test(err.name + err.message) ? 'This device has run out of room for a new map.' : 'Couldn’t make the map. Try a smaller size, or try again.')
            setBusy(false)
          }
        }}
      >
        {lede && <p className="muted small">{lede}</p>}
        <label>
          Name
          <input autoFocus required value={name} onChange={(e) => setName(e.target.value)} placeholder={kind === 'battle' ? 'e.g. The Sunken Crypt' : 'e.g. The Vale of Meridew'} />
        </label>
        <div className="label">
          <span>
            What are you drawing? <Help topic="newMap" />
          </span>
          <div className="map-kinds" role="radiogroup" aria-label="Kind of map">
            {(
              [
                ['world', 'World or region (side view)', 'Coasts, mountains, forests and towns drawn as little pictures'],
                ['town', 'Town or city (from above)', 'Streets, walls and houses seen from above, like a bird flying over'],
                ['battle', 'Battle map or dungeon (5 ft squares)', 'On a grid, for fights and exploring dungeons and buildings'],
              ] as const
            ).map(([k, title, note]) => {
              const on = k === 'battle' ? kind === 'battle' : kind === 'world' && (k === 'town') === (start === 'town')
              return (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  className={on ? 'on' : ''}
                  onClick={() => {
                    setKind(k === 'battle' ? 'battle' : 'world')
                    setStart(k === 'battle' ? 'rock' : k === 'town' ? 'town' : 'sea')
                  }}
                >
                  <strong>{title}</strong>
                  <small>{note}</small>
                </button>
              )
            })}
          </div>
        </div>
        {start !== 'town' && <label>
          Start with
          <select value={start} onChange={(e) => setStart(e.target.value as Start)}>
            {kind === 'world' ? (
              <>
                <option value="sea">Open sea (paint the land)</option>
                <option value="land">All land (carve out the water)</option>
              </>
            ) : (
              <>
                <option value="rock">Solid rock (dig out a dungeon)</option>
                {(Object.keys(GROUNDS) as (keyof typeof GROUNDS)[]).map((g) => (
                  <option key={g} value={g}>
                    {GROUNDS[g]} everywhere (paint the rest)
                  </option>
                ))}
              </>
            )}
          </select>
        </label>}
        <div className="label">
          Size
          <div className="segmented">
            {(Object.keys(SIZE_LABEL) as Size[]).map((k) => (
              <button key={k} type="button" className={size === k ? 'on' : ''} aria-pressed={size === k} onClick={() => setSize(k)}>
                {SIZE_LABEL[k]}
              </button>
            ))}
          </div>
          <span className="muted">{sizeNote(scene, [w, h])}</span>
        </div>
        {error && <p className="error small" role="alert">{error}</p>}
        <div className="row end">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          {!name.trim() && <span className="muted small">Give it a name first.</span>}
          <button className="primary" disabled={busy || !name.trim()}>
            {busy ? 'Making your map…' : 'Start drawing'}
          </button>
        </div>
      </form>
    </Modal>
  )
}

