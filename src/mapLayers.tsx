import { ImageSquare, Lock, Stack } from '@phosphor-icons/react'
import { useState, type ReactNode } from 'react'
import { DraftText } from './components'
import { useWords } from './building'
import { changeScreen } from './changeScreen'
import { db, type MapLayer, type PictureLayer, type Pin, type World } from './db'
import { layerOf, layersOf, NO_LAYER, type LayerRow } from './mapLayerList'
import { Help } from './help'
import { Ico } from './icons'
import { pictureKey } from './pictureLayerList'
import { toast } from './undo'

/**
 * Layers on a map: every pin, region, road and border can sit on a named layer ("Roads", "Realms",
 * "Quest sites"), and the row above the map shows and hides them.
 *
 * A layer's name lives on the things that are on it (Pin.category), so players learn of a layer
 * only through something on it that they can see: a layer of GM-only things never reaches them.
 * The GM's own list for a map (the order, layers with nothing on them yet, ones that start hidden)
 * is in gmScreen.mapLayers, which players are never sent.
 */

/** The row above the map: a chip for each layer, lit while it shows. */
export function LayersBar({ layers, pictures = [], hidden, setHidden, fold }: { layers: LayerRow[]; /** The pictures laid over the map: the GM's own screen only (src/pictureLayers.ts). */ pictures?: PictureLayer[]; hidden: Set<string>; setHidden: (next: Set<string>) => void; fold?: boolean }) {
  const words = useWords()
  // fold: on a phone the row is left to the Layers tool while every layer shows (17j); a hidden one keeps it up.
  return (
    <nav className={`map-legend${fold && !hidden.size ? ' map-legend-fold' : ''}`} aria-label="Layers">
      <strong className="map-legend-title">
        <Ico as={Stack} /> Layers
      </strong>
      <Help topic="pinLayers" />
      <button type="button" className={`chip ${hidden.size ? '' : 'on'}`} aria-pressed={!hidden.size} onClick={() => setHidden(new Set())} title="Show every layer">
        All
      </button>
      {layers.map((l) => {
        const shown = !hidden.has(l.name)
        return (
          <button
            key={l.name}
            type="button"
            className={`chip ${shown ? 'on' : ''}`}
            aria-pressed={shown}
            title={`${shown ? 'Showing: tap to hide this layer' : 'Hidden: tap to show this layer'}${l.secret ? `. Everything on it is ${words.hidden.toLowerCase()}.` : ''}`}
            onClick={() => {
              const next = new Set(hidden)
              if (shown) next.add(l.name)
              else next.delete(l.name)
              setHidden(next)
            }}
          >
            {l.secret && <Ico as={Lock} />} {l.name === NO_LAYER ? 'No layer' : l.name} <span className="muted">{l.count}</span>
          </button>
        )
      })}
      {pictures.map((l) => {
        const key = pictureKey(l)
        const shown = !hidden.has(key)
        return (
          <button
            key={key}
            type="button"
            className={`chip ${shown ? 'on' : ''}`}
            aria-pressed={shown}
            title={`A picture over the map. ${shown ? 'Showing: tap to hide it' : 'Hidden: tap to show it'} on your own screen. ${l.players ? `${words.building ? 'Readers' : 'Players'} see it on this map.` : `It is ${words.hidden === 'Private' ? 'private' : words.hidden}.`}`}
            onClick={() => {
              const next = new Set(hidden)
              if (shown) next.add(key)
              else next.delete(key)
              setHidden(next)
            }}
          >
            <Ico as={ImageSquare} /> {!l.players && <Ico as={Lock} />} {l.name}
          </button>
        )
      })}
    </nav>
  )
}

const listFor = (world: World, mapId: string) => world.gmScreen?.mapLayers?.[mapId] ?? []

const saveList = (world: World, mapId: string, list: MapLayer[]) => changeScreen(world.id, (g) => void (g.mapLayers = { ...g.mapLayers, [mapId]: list }))

/** How many of the world's other maps have a layer of that name (on a pin, or on the GM's list). */
async function onOtherMaps(worldId: string, mapId: string, name: string) {
  const maps = new Set<string>()
  for (const p of await db.pins.where({ worldId }).toArray()) if (p.mapId !== mapId && layerOf(p) === name) maps.add(p.mapId)
  const lists = (await db.worlds.get(worldId))?.gmScreen?.mapLayers ?? {}
  for (const [id, list] of Object.entries(lists)) if (id !== mapId && (list ?? []).some((l) => l.name === name)) maps.add(id)
  return maps.size
}

/**
 * Gives a layer its new name on every other map of the world: on the pins that are on it and in each
 * map's list. Hands back the way to undo exactly that (those pins and those lists, nothing else).
 */
async function renameElsewhere(worldId: string, mapId: string, from: string, to: string) {
  const moved: { id: string; was: string | undefined }[] = []
  const lists: Record<string, MapLayer[]> = {}
  await db.transaction('rw', [db.pins, db.worlds], async () => {
    for (const p of await db.pins.where({ worldId }).toArray())
      if (p.mapId !== mapId && layerOf(p) === from) {
        moved.push({ id: p.id, was: p.category })
        await db.pins.update(p.id, { category: to })
      }
    const w = await db.worlds.get(worldId)
    const all = w?.gmScreen?.mapLayers
    if (!w || !all) return
    const next: Record<string, MapLayer[]> = {}
    for (const [id, list] of Object.entries(all)) {
      if (id === mapId || !(list ?? []).some((l) => l.name === from)) {
        next[id] = list
        continue
      }
      lists[id] = list
      // (a map that has both names already keeps the one entry)
      const has = list.some((l) => l.name === to)
      next[id] = list.flatMap((l) => (l.name !== from ? [l] : has ? [] : [{ ...l, name: to }]))
    }
    await db.worlds.update(worldId, { gmScreen: { pages: [], rolls: [], ...(w.gmScreen ?? {}), mapLayers: next }, updatedAt: Date.now() })
  })
  return () =>
    db.transaction('rw', [db.pins, db.worlds], async () => {
      for (const m of moved) await db.pins.update(m.id, { category: m.was })
      const w = await db.worlds.get(worldId)
      if (w && Object.keys(lists).length) await db.worlds.update(worldId, { gmScreen: { pages: [], rolls: [], ...(w.gmScreen ?? {}), mapLayers: { ...(w.gmScreen?.mapLayers ?? {}), ...lists } }, updatedAt: Date.now() })
    })
}

/** The GM's side panel for a map's layers: name them, put them in order, say which start hidden, add and remove them. */
export function LayersPanel({
  world,
  mapId,
  pins,
  elsewhere = [],
  pictures,
  hidden,
  setHidden,
  onClose,
}: {
  world: World
  mapId: string
  /** Every pin on the map. */
  pins: Pin[]
  /** Layers the world's other maps have and this one doesn't, to add with a tap. */
  elsewhere?: string[]
  /** The pictures laid over the map (src/pictureLayersPanel.tsx), on a map that takes them. */
  pictures?: ReactNode
  hidden: Set<string>
  setHidden: (next: Set<string>) => void
  onClose: () => void
}) {
  const words = useWords()
  const [adding, setAdding] = useState('')
  /** A layer just renamed here that other maps of the world have under its old name. */
  const [also, setAlso] = useState<{ from: string; to: string; maps: number }>()
  const rows = layersOf(pins, listFor(world, mapId))
  const named = rows.filter((r) => r.name !== NO_LAYER)
  const loose = rows.find((r) => r.name === NO_LAYER)
  // Any change writes the whole order down, so layers named only on pins keep their place from then on.
  const save = (next: LayerRow[]) => saveList(world, mapId, next.map((r) => ({ name: r.name, ...(r.off ? { off: true } : {}) })))
  const swapHidden = (from: string, to?: string) => {
    if (!hidden.has(from)) return
    const next = new Set(hidden)
    next.delete(from)
    if (to) next.add(to)
    setHidden(next)
  }
  const rename = async (r: LayerRow, typed: string) => {
    const name = typed.trim().slice(0, 60)
    if (!name || name === r.name || name === NO_LAYER) return
    const on = pins.filter((p) => layerOf(p) === r.name)
    await db.transaction('rw', [db.pins, db.worlds], async () => {
      for (const p of on) await db.pins.update(p.id, { category: name })
      // a name another layer has: the two become one
      const merged = named.some((x) => x.name === name)
      await save(merged ? named.filter((x) => x.name !== r.name) : named.map((x) => (x.name === r.name ? { ...x, name } : x)))
    })
    swapHidden(r.name, name)
    // The world's other maps may have the same layer: the panel asks whether it gets the new name there too.
    const others = await onOtherMaps(world.id, mapId, r.name)
    setAlso(others ? { from: r.name, to: name, maps: others } : undefined)
  }
  const renameThere = async () => {
    if (!also) return
    setAlso(undefined)
    const undo = await renameElsewhere(world.id, mapId, also.from, also.to)
    toast(`“${also.from}” is now “${also.to}” on ${also.maps === 1 ? 'the other map' : `${also.maps} other maps`} too.`, undo)
  }
  const remove = async (r: LayerRow) => {
    const on = pins.filter((p) => layerOf(p) === r.name)
    const was = listFor(world, mapId)
    const list = named
    await db.transaction('rw', [db.pins, db.worlds], async () => {
      for (const p of on) await db.pins.update(p.id, { category: undefined })
      await save(named.filter((x) => x.name !== r.name))
    })
    swapHidden(r.name)
    toast(on.length ? `Layer “${r.name}” removed. Its ${on.length === 1 ? 'one thing stays' : `${on.length} things stay`} on the map, on no layer.` : `Layer “${r.name}” removed.`, () =>
      db.transaction('rw', [db.pins, db.worlds], async () => {
        for (const p of on) await db.pins.update(p.id, { category: r.name })
        const w = await db.worlds.get(world.id)
        if (w) await saveList(w, mapId, was.length ? was : list.map((x) => ({ name: x.name, ...(x.off ? { off: true } : {}) })))
      }),
    )
  }
  const move = (i: number, by: number) => {
    const next = [...named]
    const [r] = next.splice(i, 1)
    next.splice(i + by, 0, r)
    void save(next)
  }
  const add = async () => {
    const name = adding.trim().slice(0, 60)
    if (!name || name === NO_LAYER) return
    setAdding('')
    if (!named.some((r) => r.name === name)) await save([...named, { name, count: 0, secret: false }])
  }
  return (
    <div className="form map-layers">
      <header>
        <h2>
          Layers <Help topic="pinLayers" />
        </h2>
        <button className="ghost" onClick={onClose} aria-label="Close">
          ×
        </button>
      </header>
      {pictures}
      {pictures && <h3 className="layers-named">Pins, roads and realms</h3>}
      {!named.length && <p className="muted small">{pictures ? 'No layers for these yet' : 'No layers yet'}. Add one here, then pick it as the Layer of a pin, region or line. A new road, river or realm goes on a layer of its own by itself.</p>}
      <ul className="layer-list">
        {named.map((r, i) => (
          <li key={r.name}>
            <div className="row">
              <input
                type="checkbox"
                checked={!hidden.has(r.name)}
                aria-label={`Show “${r.name}”`}
                title="Show this layer on the map now"
                onChange={(e) => {
                  const next = new Set(hidden)
                  if (e.target.checked) next.delete(r.name)
                  else next.add(r.name)
                  setHidden(next)
                }}
              />
              <DraftText value={r.name} aria-label={`Name of the layer “${r.name}”`} onCommit={(v) => rename(r, v)} saveOn="leave" maxLength={60} />
              <span className="muted small layer-count" title={`${r.count} on this layer`}>
                {r.count}
              </span>
              <button type="button" className="ghost small" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Move “${r.name}” up`}>
                ↑
              </button>
              <button type="button" className="ghost small" disabled={i === named.length - 1} onClick={() => move(i, 1)} aria-label={`Move “${r.name}” down`}>
                ↓
              </button>
              <button type="button" className="ghost small" onClick={() => void remove(r)} aria-label={`Remove the layer “${r.name}”`}>
                ×
              </button>
            </div>
            <div className="row wrap layer-more">
              <label className="inline-check small">
                <input type="checkbox" checked={!!r.off} onChange={(e) => void save(named.map((x) => (x.name === r.name ? { ...x, off: e.target.checked || undefined } : x)))} /> Starts hidden
              </label>
              {r.secret && (
                <span className="tag small" title={`Everything on this layer is ${words.hidden.toLowerCase()}, so ${words.them} never learn the layer exists.`}>
                  <Ico as={Lock} /> {words.hidden}
                </span>
              )}
            </div>
          </li>
        ))}
      </ul>
      {loose && <p className="muted small">{loose.count} on no layer (“No layer” in the row above the map).</p>}
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault()
          void add()
        }}
      >
        <input value={adding} onChange={(e) => setAdding(e.target.value)} placeholder="New layer, e.g. Trade routes" aria-label="New layer" maxLength={60} />
        <button type="submit" disabled={!adding.trim()}>
          + Layer
        </button>
      </form>
      {also && (
        <div className="layers-also calm-note" role="status">
          <span className="small">
            {also.maps === 1 ? 'One other map has' : `${also.maps} other maps have`} a layer “{also.from}”. Call it “{also.to}” there too?
          </span>
          <div className="row">
            <button type="button" className="primary small" onClick={() => void renameThere()}>
              Rename it there too
            </button>
            <button type="button" className="small" onClick={() => setAlso(undefined)}>
              Leave them
            </button>
          </div>
        </div>
      )}
      {elsewhere.length > 0 && (
        <div className="layers-elsewhere">
          <span className="small muted">
            On your other maps <Help topic="layersElsewhere" keep />
          </span>
          <div className="row wrap">
            {elsewhere.slice(0, 12).map((name) => (
              <button key={name} type="button" className="chip" onClick={() => void save([...named, { name, count: 0, secret: false }])} title={`Add the layer “${name}” to this map`}>
                + {name}
              </button>
            ))}
          </div>
        </div>
      )}
      <p className="muted small">
        “Starts hidden” is for your own screens: the map opens without that layer until you tap its chip. {words.building ? 'Readers of your wiki' : 'Players'} get the layers of what they can see, all showing, and can hide them for themselves.
      </p>
    </div>
  )
}
