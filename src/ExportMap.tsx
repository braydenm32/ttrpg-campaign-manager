import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useMemo, useState } from 'react'
import { canvasMost } from './canvasMost'
import { Modal } from './components'
import { db, type MapFog } from './db'
import { pinRevealed, renderPlayerFog } from './fog'
import { layerOf } from './mapLayerList'
import { isRealm } from './mapLineKinds'
import type { DrawnLine } from './mapArt/lines'
import { nowDay, pinAt, playersPin } from './mapTime'
import { Help } from './help'
import { forPlayers, hasSecrets, type Drawing } from './mapDrawing'
import type { VttParts } from './mapArt/vtt'
import type { KeyEntry } from './mapKey'
import { saveFile } from './saveFile'
import { writesRealm } from './paintedNames'
import { picturesOver, shownPictures, visiblePictures } from './pictureLayerList'

type Parts = VttParts & { feet: number; from: Drawing }

/** The longest side we'll try to draw (and canvasMost, how much in all): past this, browsers run short of memory or quietly hand back a blank picture. */
const MAX_SIDE = 16_000

/** What each size is good for, on battle maps (pixels to a square). */
const FOR: Record<number, string> = { 70: 'Roll20', 100: 'Foundry', 140: 'printing', 200: 'big prints' }

/** Sizes to offer: on battle maps, pixels to a square, the way virtual tabletops count; otherwise times as big. */
export function sizesFor(d: Drawing, W: number, H: number) {
  const g = d.gridSize || 70
  const list =
    d.scene === 'battle'
      ? [...new Set([g, 70, 100, 140, 200])]
          .sort((a, b) => a - b)
          .map((ppg) => ({ scale: ppg / g, label: `${ppg} px a square`, note: [FOR[ppg], ppg === g && 'as drawn'].filter(Boolean).join(', ') }))
      : [1, 2, 3].map((k) => ({ scale: k, label: k === 1 ? 'As drawn' : `${k} times as big`, note: '' }))
  const at = (scale: number) => {
    const [w, h] = [Math.round(W * scale), Math.round(H * scale)]
    return { w, h, fits: w * h <= canvasMost() && Math.max(w, h) <= MAX_SIDE }
  }
  const sized = list.map((s) => ({ ...s, ...at(s.scale) }))
  // A map too big for this device at every size (over 16.7 million dots on an iPhone or iPad, whose browser
  // hands back a blank picture without a word) is offered at the biggest it can make: whole pixels to a
  // square on a battle map, as a tabletop counts them.
  if (sized.some((s) => s.fits)) return sized
  const most = Math.min(1, Math.sqrt(canvasMost() / (W * H)), MAX_SIDE / Math.max(W, H))
  const ppg = d.scene === 'battle' ? Math.max(1, Math.floor(g * most)) : 0
  let scale = ppg ? ppg / g : most
  // (a side rounded up can come out a line over)
  while (!at(scale).fits && scale > 0.001) scale *= 0.999
  return [{ scale, label: ppg ? `${ppg} px a square` : 'Smaller than drawn', note: 'the most this device can make', ...at(scale) }, ...sized]
}

/** The players' copy also leaves out what stands in secret rooms (worked out by the map drawer, loaded only when needed). */
const finish = async (chosen: Drawing, drawing: Drawing, W: number, H: number) =>
  chosen === drawing ? drawing : (await import('./mapArt/classic')).playersCopy(drawing, W, H)

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** A line or realm that can go on the picture: as you have it, and whether (and under what name) players may have it. */
/** A road or realm for the picture: on the GM's copy (`gm`), on the players' (`players`), or both when it is the same for both. */
type ExportLine = DrawnLine & { gm: boolean; players: boolean; playersName: string }

/**
 * The map's roads, rivers, borders and realms as they stand on a day (today, when none is given),
 * leaving out the layers hidden just now. The players' copy takes only what players can see: a
 * revealed line, uncovered if the map has fog, under its own name or the name of a page they have.
 */
function useExportLines(mapId: string | undefined, day: number | undefined, hidden: string): ExportLine[] {
  return (
    useLiveQuery(async () => {
      const map = mapId ? await db.maps.get(mapId) : undefined
      if (!map) return []
      const calendar = (await db.worlds.get(map.worldId))?.calendar
      const fog = map.fog?.on ? map.fog : undefined
      const t = day ?? nowDay(calendar)
      const off = new Set(hidden.split('|').filter(Boolean))
      const out: ExportLine[] = []
      for (const p of await db.pins.where({ mapId: map.id }).toArray()) {
        if (p.pieceId || !(p.kind === 'line' || isRealm(p))) continue
        if (off.has(layerOf(p))) continue
        const q = pinAt(p, calendar, t)
        // As players have it on that day: nothing still to come and nothing marked Private, so it can
        // differ from the GM's (still there for them after a Private last day, or at an older shape).
        const known = p.visibility === 'players' && pinRevealed(fog, p) ? playersPin(p, calendar) : undefined
        const pq = known && pinAt(known, calendar, t)
        const theirs = pq && pinRevealed(fog, pq) ? pq : undefined
        if (!q && !theirs) continue
        const page = p.entityId ? await db.entities.get(p.entityId) : undefined
        const names = { name: p.label || page?.name || '', playersName: p.label || (page && page.visibility === 'players' && !page.template ? page.name : '') }
        const same = !!q && !!theirs && q.points === theirs.points && q.position === theirs.position
        if (q) out.push({ pin: q, gm: true, players: same, ...names })
        if (theirs && !same) out.push({ pin: theirs, gm: false, players: true, ...names })
      }
      return out
    }, [mapId, day, hidden]) ?? []
  )
}

/** Download a drawn map as a PNG, or (battle maps and dungeons) as a Universal VTT file with its walls, doors and lights. */
export function ExportMap({
  mapId,
  name,
  drawing,
  fog,
  width,
  height,
  mapKey,
  playersKey,
  day,
  hiddenLayers,
  onClose,
}: {
  /** The saved map this is from, for its fogged picture. */
  mapId?: string
  name: string
  drawing: Drawing
  /** The map's fog of war, when it is on. */
  fog?: MapFog
  width: number
  height: number
  /** The map's numbered key, when numbers are on: drawn on the picture with the key below it. */
  mapKey?: KeyEntry[]
  /** The same key as players get it (see MapView): the only one the players' copy is made from. */
  playersKey?: KeyEntry[]
  /** The day the map is showing (the time bar's), for its roads and realms: today when not given. */
  day?: number
  /** The layers hidden on the map just now: what is on them is left off the picture. */
  hiddenLayers?: Set<string>
  onClose: () => void
}) {
  const battle = drawing.scene === 'battle'
  const sizes = sizesFor(drawing, width, height)
  const [format, setFormat] = useState<'png' | 'vtt'>('png')
  const [scale, setScale] = useState(1)
  const [grid, setGrid] = useState(drawing.grid !== 'none')
  const [busy, setBusy] = useState(false)
  const [withKey, setWithKey] = useState(!!mapKey?.length)
  const [error, setError] = useState('')
  const lines = useExportLines(mapId, day, [...(hiddenLayers ?? [])].sort().join('|'))
  const [withLines, setWithLines] = useState(true)
  // roads and realms still GM only: they go on your own copy, never the players'
  const mine = lines.filter((l) => l.gm)
  const privateLines = lines.some((l) => l.gm !== l.players)
  // …and so do key entries that are yours alone
  const privateKey = !!mapKey?.some((k) => !playersKey?.some((x) => x.pin.id === k.pin.id))
  // the pictures laid over the map (src/pictureLayers.ts): yours as the map shows them now, theirs the ones you show them
  const over = useLiveQuery(async () => {
    const map = mapId ? await db.maps.get(mapId) : undefined
    return map ? picturesOver(await db.worlds.get(map.worldId), map.id) : []
  }, [mapId])
  const myLayers = visiblePictures(over ?? [], hiddenLayers)
  const theirLayers = shownPictures(over ?? [])
  const layersDiffer = myLayers.map((l) => l.id).join() !== theirLayers.map((l) => l.id).join()
  const secrets = hasSecrets(drawing)
  // something on the map is yours alone: the dialog then offers your own copy beside the players'
  const yours = secrets || privateLines || privateKey || layersDiffer
  // a map with secrets on it goes out as the players' copy unless you ask for your own
  // 'fogged' is the picture players are sent now, fog and all (PNG only: it is made already)
  const [copy, setCopy] = useState<'players' | 'gm' | 'fogged'>('players')
  const foggedPicture = useLiveQuery(async () => (fog?.imageId ? ((await db.assets.get(fog.imageId)) ?? null) : null), [fog?.imageId])
  const fogged = copy === 'fogged'
  const chosen = useMemo(() => (copy === 'gm' ? drawing : forPlayers(drawing)), [copy, drawing])
  const [found, setParts] = useState<Parts>()
  const parts = found?.from === chosen ? found : undefined
  // the size asked for if this device can make it, else the biggest it can: never one that comes out blank
  const size = sizes.find((s) => s.fits && s.scale === scale) ?? sizes.findLast((s) => s.fits) ?? sizes[0]

  useEffect(() => {
    if (format !== 'vtt') return
    let live = true
    Promise.all([import('./mapArt/vtt'), finish(chosen, drawing, width, height)]).then(([m, d]) => {
      if (!live) return
      const p = m.vttParts(d, width, height)
      setParts({ ...p, from: chosen, feet: Math.round((p.walls.reduce((n, w) => n + m.length(w), 0) / (d.gridSize || 70)) * 5) })
    })
    return () => {
      live = false
    }
  }, [format, chosen, drawing, width, height])

  const download = async () => {
    setBusy(true)
    setError('')
    // let the button show it's working before the drawing ties the page up
    await new Promise((r) => setTimeout(r, 30))
    try {
      if (fogged) {
        // make sure the picture is up to date with the fog as it is right now
        if (!mapId) throw new Error('The players’ picture isn’t ready yet.')
        await renderPlayerFog(mapId)
        const latest = await db.maps.get(mapId)
        const asset = latest?.fog?.imageId ? await db.assets.get(latest.fog.imageId) : undefined
        if (!asset) throw new Error('The players’ picture isn’t ready yet. Try again in a moment.')
        if (!(await saveFile(asset.blob, `${name.trim().replace(/[^\w-]+/g, '_') || 'map'}_players_with_fog.jpg`))) return
        return onClose()
      }
      const { exportMap } = await import('./mapArt/export')
      // The players' copy leaves out the GM's own entries, on the picture and in the key.
      const key = format === 'png' && withKey ? (copy === 'gm' ? (mapKey ?? []) : (playersKey ?? [])) : undefined
      // …and the roads and realms players haven't been shown.
      const drawn = format === 'png' && withLines ? lines.filter((l) => (copy === 'gm' ? l.gm : l.players)).map((l) => {
              const named = copy === 'gm' ? l.name : l.playersName
              // a realm whose name the picture writes itself isn't written again (17h)
              return { pin: l.pin, name: isRealm(l.pin) && !(copy === 'gm' ? myLayers : theirLayers).length && writesRealm(chosen, named, copy === 'gm') ? '' : named }
            }) : undefined
      await exportMap(copy === 'gm' ? `${name} (GM)` : name, await finish(chosen, drawing, width, height), width, height, { format, scale: size.scale, grid, key, lines: drawn, over: copy === 'gm' ? myLayers : theirLayers })
      onClose()
    } catch (e) {
      console.warn('Map export failed', e)
      setError(e instanceof Error && (e.message.startsWith('This device') || e.message.startsWith('The players')) ? e.message : 'Couldn’t make the file at that size. Try a smaller one.')
      setBusy(false)
    }
  }

  const doors = parts?.portals.filter((p) => p.closed).length ?? 0
  const windows = parts ? parts.portals.length - doors : 0

  return (
    <Modal title="Export map" onClose={onClose}>
      <div className="form">
        {battle && (
          <div className="label">
            <span>
              What to download <Help topic="exportMap" />
            </span>
            <div className="map-kinds" role="radiogroup" aria-label="What to download">
              {(
                [
                  ['png', 'Picture (PNG)', 'To print, share, or put on any virtual tabletop'],
                  ['vtt', 'Virtual tabletop file (.dd2vtt)', 'The picture with its walls, doors and lights, for Foundry, Roll20 and others'],
                ] as const
              ).map(([k, title, note]) => (
                <button key={k} type="button" role="radio" aria-checked={format === k} className={format === k ? 'on' : ''} onClick={() => {
                    setFormat(k)
                    if (k === 'vtt' && copy === 'fogged') setCopy('players')
                    // tabletops draw their own grid
                    setGrid(k === 'png' && drawing.grid !== 'none')
                  }}
                >
                  <strong>{title}</strong>
                  <small>{note}</small>
                </button>
              ))}
            </div>
          </div>
        )}
        {(yours || fog) && (
          <div className="label">
            <span>Which copy</span>
            <div className="segmented">
              <button type="button" className={copy === 'players' ? 'on' : ''} aria-pressed={copy === 'players'} onClick={() => setCopy('players')}>
                {yours ? 'Players’ copy' : 'The map'}
              </button>
              {yours && (
                <button type="button" className={copy === 'gm' ? 'on' : ''} aria-pressed={copy === 'gm'} onClick={() => setCopy('gm')}>
                  Your copy
                </button>
              )}
              {fog && (
                <button
                  type="button"
                  className={fogged ? 'on' : ''}
                  aria-pressed={fogged}
                  disabled={format === 'vtt' || !foggedPicture}
                  title={format === 'vtt' ? 'Only for a picture, not a tabletop file' : !foggedPicture ? 'The players’ picture is still being made' : undefined}
                  onClick={() => setCopy('fogged')}
                >
                  As players see it now (with fog)
                </button>
              )}
            </div>
            <span className="muted small">
              {fogged
                ? 'Exactly the picture players are sent, with the parts you haven’t uncovered still hidden (a JPEG).'
                : copy === 'gm'
                  ? secrets
                    ? 'Keep this one to yourself: secret doors go in a tabletop file as doors players can see.'
                    : `Keep this one to yourself: it has the ${layersDiffer ? 'layers as your map shows them, and any ' : ''}roads, realms and key entries you haven’t revealed.`
                  : secrets
                    ? `Without the secret doors, traps and anything else that’s GM only.${theirLayers.length ? ' The picture layers you show are on it.' : ''}`
                    : yours
                      ? `Without the ${layersDiffer ? 'layers, ' : ''}roads, realms and key entries you haven’t revealed.`
                      : 'The whole map, as drawn.'}
            </span>
            {fog && !fogged && <span className="muted small">Fog of war isn’t included (virtual tabletops add their own).</span>}
            {fog && format === 'vtt' && <span className="muted small">The fogged picture is only there for a picture download, not a tabletop file.</span>}
            {fog && format !== 'vtt' && !foggedPicture && <span className="muted small">The fogged picture isn’t ready yet. It appears a moment after you change the fog.</span>}
          </div>
        )}
        {!fogged && <label>
          <span>
            Size {!battle && <Help topic="exportMap" />}
          </span>
          <select value={size.scale} onChange={(e) => setScale(Number(e.target.value))}>
            {sizes.map((s) => (
              <option key={s.scale} value={s.scale} disabled={!s.fits}>
                {s.label}
                {s.note ? ` (${s.note})` : ''}
                {s.fits ? '' : ' (too big)'}
              </option>
            ))}
          </select>
          <span className="muted small">
            {size.w} × {size.h} px
          </span>
        </label>}
        {!fogged && (battle || drawing.grid !== 'none') && (
          <label className="check">
            <input type="checkbox" checked={grid} onChange={(e) => setGrid(e.target.checked)} /> Show the grid{format === 'vtt' && <span className="muted small">(tabletops draw their own)</span>}
          </label>
        )}
        {!fogged && format === 'png' && !!mapKey?.length && (
          <label className="check">
            <input type="checkbox" checked={withKey} onChange={(e) => setWithKey(e.target.checked)} /> Numbers and the key
            <span className="muted small">{copy === 'gm' ? '(all of them)' : '(only what players can see)'}</span>
          </label>
        )}
        {!fogged && format === 'png' && lines.length > 0 && (
          <label className="check">
            <input type="checkbox" checked={withLines} onChange={(e) => setWithLines(e.target.checked)} /> Roads, rivers, borders and realms
            <span className="muted small">
              {copy === 'gm' || !privateLines ? `(${mine.length}, as the map shows them now)` : `(${lines.filter((l) => l.players).length} of ${mine.length}: only what players can see)`}
            </span>
          </label>
        )}
        {format === 'vtt' && (
          <p className="muted small">
            {!parts
              ? 'Finding the walls…'
              : parts.walls.length || parts.portals.length || parts.lights.length || parts.solid
                ? `Going in the file: ${[
                    parts.feet ? `about ${parts.feet} ft of wall` : 'no walls',
                    plural(doors, 'door'),
                    windows && plural(windows, 'set of bars', 'sets of bars'),
                    parts.solid && plural(parts.solid, 'pillar or building', 'pillars and buildings'),
                    plural(parts.lights.length, 'light'),
                  ]
                    .filter(Boolean)
                    .join(', ')}.`
                : 'No walls yet: draw rooms with the Rooms tool, or walls with Line, and they’ll go in the file.'}
          </p>
        )}
        {format === 'vtt' && (
          <p className="muted small">
            In Foundry, open the file with the Universal Battlemap Importer module. In Roll20 (Pro), use the UniversalVTTImporter script, and download the picture at the same size. Fantasy Grounds and others read it as well.
          </p>
        )}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="row end">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="primary" disabled={busy || !over} onClick={download}>
            {busy ? 'Drawing it…' : 'Download'}
          </button>
        </div>
      </div>
    </Modal>
  )
}
