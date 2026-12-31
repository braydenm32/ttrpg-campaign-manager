import { Help } from '../help'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Empty } from '../components'
import { SeenMark } from '../reveal'
import { db, newId, type WorldMap } from '../db'
import { imageSize, saveFileAsAsset, useAssetUrl, useWorld } from '../hooks'
import { toClassic } from '../mapDrawing'
import { NewDrawnMap } from '../newDrawnMap'
import { useViewMode } from '../viewMode'
import { Ico } from '../icons'
import { MapTrifold, PencilSimple } from '@phosphor-icons/react'
import { worldPath } from '../paths'
import { playersImageId } from '../fog'
import { useVisibleMaps } from '../counts'
import { isVttFile, readVtt } from '../mapArt/vttImport'
import { TOOLS, whereFor } from '../nav'
import { forDevice, onPhone, toolboxName } from '../onPhone'
import { useWords } from '../building'
import { warnUntilClosed } from '../undo'
import { errorText } from '../errorWords'
import { askFirst } from '../review'
import { nestedOrder } from '../mapNesting'
import { useMapParents } from '../mapUp'
import { StillArriving, useArriving } from '../stillArriving'

/** The files “+ Upload map image” takes, in words. */
const MAP_FILES = 'PNG, JPG or WebP picture, or a .dd2vtt battle map'

export default function MapList() {
  const { worldId } = useWorld()
  const { isGM } = useViewMode()
  const { building } = useWords()
  const navigate = useNavigate()
  const maps = useVisibleMaps(worldId)
  // a map a pin on another map opens is listed after that map, saying so (17b)
  const parents = useMapParents()
  const arriving = useArriving(worldId)
  const [busy, setBusy] = useState(false)
  // New › Map… in the sidebar arrives with ?new=draw: the same box as “Draw a new map” (FRAME-10).
  const [params, setParams] = useSearchParams()
  const [drawing, setDrawing] = useState(false)
  const asked = isGM && params.get('new') === 'draw'
  // A map's tool picked in the Toolbox, search or a star arrives with ?for=<tool>: say it lives on a map, and where (FRAME-17).
  const toolFor = mapToolAsked(params.get('for'), building)
  useEffect(() => {
    if (!asked) return
    // The address asked for the box: it opens once, and the address forgets it so a reload doesn't open it again.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDrawing(true)
    setParams((p) => (p.delete('new'), p), { replace: true })
  }, [asked, setParams])
  useRedrawOldMaps(isGM ? maps : [])

  const upload = async (file: File) => {
    // Read first: a file that isn't a map is refused before a name is asked for (MAPSBUILD-27).
    let vtt: Awaited<ReturnType<typeof readVtt>> | undefined
    let size: { width: number; height: number }
    setBusy(true)
    try {
      // A Dungeondraft (.dd2vtt) file brings its squares, and its walls and doors (kept apart, so a door can be opened) for the fog's Room tool, light and tokens.
      vtt = isVttFile(file.name) ? await readVtt(await file.text(), imageSize) : undefined
      size = vtt ?? (await imageSize(file))
    } catch (err) {
      const why = isVttFile(file.name) && err instanceof Error ? err.message : 'It isn’t a picture this app can read.'
      return warnUntilClosed(`“${file.name}” wasn’t added. ${why} A map can be a ${MAP_FILES}.`)
    } finally {
      setBusy(false)
    }
    // then the map's name, starting from the file's (JOURNEYS-17)
    const asked = await askFirst({
      title: 'Name this map',
      input: { label: 'Map name', value: file.name.replace(/\.[^.]+$/, '').replace(/_+/g, ' ').trim() },
      confirm: 'Add the map',
    })
    const name = asked?.trim()
    if (!name) return
    setBusy(true)
    try {
      const picture = vtt?.picture ?? file
      const { width, height } = size
      const ext = vtt ? (vtt.picture.type === 'image/png' ? 'png' : vtt.picture.type === 'image/webp' ? 'webp' : 'jpg') : ''
      const imageId = await saveFileAsAsset(worldId, picture, vtt ? `${name}.${ext}` : file.name, ['map'])
      const id = newId()
      await db.maps.add({
        id,
        worldId,
        name,
        imageId,
        width,
        height,
        visibility: 'gm',
        ...(vtt ? { grid: vtt.grid, ...(vtt.walls.length || vtt.portals.length ? { fog: { on: false, shapes: [], walls: vtt.walls, ...(vtt.portals.length ? { portals: vtt.portals } : {}) } } : {}) } : {}),
        createdAt: Date.now(),
      })
      navigate(`${worldPath(worldId)}/maps/${id}`)
    } catch (err) {
      warnUntilClosed(errorText('Couldn’t add that map. Try again.', err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="page">
      <header className="page-header">
        <h1>
          <Ico as={MapTrifold} /> Maps <Help topic="maps" />
        </h1>
        {isGM && (
          <div className="row">
          <label className="button">
            {busy ? 'Uploading…' : '+ Upload map image'}
            <input
              type="file"
              accept="image/*,.dd2vtt,.uvtt,.df2vtt"
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0]
                // the same file can be picked again after Cancel
                e.target.value = ''
                if (file) void upload(file)
              }}
            />
          </label>
          <button className="primary" onClick={() => setDrawing(true)}><Ico as={PencilSimple} /> Draw a new map</button>
          </div>
        )}
      </header>
      {isGM && maps.length > 0 && <p className="muted small map-files">You can upload a {MAP_FILES}.</p>}
      {toolFor && (
        <p className="calm-note card map-tool-asked" role="status">
          {maps.length ? toolFor.open : toolFor.none}
        </p>
      )}
      {/* An example's first open draws its maps after its pages: say so rather than "no maps" (SPEED-4). */}
      <StillArriving worldId={worldId} what="maps" />
      {maps.length === 0 && arriving ? null : maps.length === 0 ? (
        <Empty>
          {isGM ? (
            <>
              Draw a map here, or upload one (from Inkarnate, Wonderdraft, Dungeon Alchemist, a scan, or a Dungeondraft .dd2vtt file), then add clickable pins and regions. Or let the app draw one: the{' '}
              <Link to={`${worldPath(worldId)}/generators?at=sites`}>dungeon and village generator</Link> in {toolboxName() === 'More' ? 'More' : 'the Toolbox'} makes a map with a page for each room or house.
            </>
          ) : (
            'No map has been shared with you yet.'
          )}
        </Empty>
      ) : (
        <div className="card-grid">
          {nestedOrder(maps, parents).map(({ map: m, depth }) => (
            <MapCard key={m.id} map={m} worldId={worldId} inside={depth ? maps.find((x) => x.id === parents.get(m.id))?.name : undefined} />
          ))}
        </div>
      )}
      {drawing && <NewDrawnMap worldId={worldId} onClose={() => setDrawing(false)} onCreated={(id) => navigate(`${worldPath(worldId)}/maps/${id}/draw`, { state: { fresh: true } })} />}
    </div>
  )
}

/** A map's own tool by its id in TOOLS (src/nav.ts), with where it sits on an open map in this device's words. */
function mapToolAsked(id: string | null, building: boolean) {
  const tool = id ? TOOLS.find((t) => t.id === id && t.where.startsWith('Maps (open ')) : undefined
  if (!tool) return undefined
  const where = (onPhone() && tool.wherePhone) || whereFor(tool.where, { building })
  const way = where.replace(/^Maps \(open [^›,]+(?: › |, )/, '').replace(/\)$/, '')
  // Four whose names don't fit the sentence the others share (FRAME-12).
  const own: Record<string, [string, string]> = {
    doors: [`Open a map, then ${way} to open or shut that door.`, `Doors are on a map: draw or upload one first, then ${way}.`],
    drawing: [`Open the map you’re showing players to draw on it: press ${way}.`, `Draw or upload a map first. Once you’re showing it to players, press ${way}.`],
    drawon: [`Open an uploaded map to draw on it: press ${way}.`, `Upload a map picture first, then open it and press ${way}.`],
    picturelayers: [`Open an uploaded map to lay more pictures over it: they are in ${way}.`, `Upload a map picture first, then open it and press ${way}.`],
    partyview: [`Open a map to use Party’s view, where the map uncovers itself: it is in ${way}.`, `Party’s view is on a map: draw or upload one first, then it is in ${way}.`],
  }
  const [open, none] = own[tool.id] ?? [`Open a map to use ${tool.label}: it is in ${way}.`, `${tool.label} is on a map: draw or upload one first, then it is in ${way}.`]
  return { open: forDevice(open), none: forDevice(none) }
}

/**
 * Maps drawn in the old flat-colour style are redrawn by hand, once: the drawing becomes a classic
 * one (its shapes all carry over) and the picture players see is rendered again from it.
 */
function useRedrawOldMaps(maps: WorldMap[]) {
  const done = useRef(new Set<string>())
  useEffect(() => {
    const old = maps.filter((m) => m.drawing && m.drawing.style !== 'classic' && !done.current.has(m.id))
    if (!old.length) return
    for (const m of old) done.current.add(m.id)
    ;(async () => {
      const { renderClassic, classicBlob, loadMapFonts } = await import('../mapArt/classic')
      await loadMapFonts()
      for (const m of old) {
        const drawing = toClassic(m.drawing!)
        const blob = await classicBlob(renderClassic(drawing, m.width, m.height))
        await db.transaction('rw', [db.maps, db.assets], async () => {
          await db.maps.update(m.id, { drawing })
          await db.assets.update(m.imageId, { blob, size: blob.size, mime: blob.type, updatedAt: Date.now() })
        })
      }
    })().catch((err) => console.error('Could not redraw an old map', err))
  }, [maps])
}

function MapCard({ map, worldId, inside }: { map: WorldMap; worldId: string; inside?: string }) {
  const { isGM } = useViewMode()
  // Previewing as a player shows the picture players get: fogged, or without the GM's secrets.
  const url = useAssetUrl(isGM ? map.imageId : map.fog?.on ? map.fog.imageId : playersImageId(map))
  return (
    <Link className={`card map-card${inside ? ' map-card-inside' : ''}`} to={`${worldPath(worldId)}/maps/${map.id}`}>
      {url && <img src={url} alt="" />}
      <h2 className="card-title">
        {map.name} {isGM && <SeenMark entity={map} />}
      </h2>
      {inside && <p className="muted small map-inside">Inside {inside}</p>}
    </Link>
  )
}
