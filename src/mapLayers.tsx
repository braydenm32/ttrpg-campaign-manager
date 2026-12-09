import { Lock, Stack } from '@phosphor-icons/react'
import { useState } from 'react'
import { DraftText } from './components'
import { useWords } from './building'
import { db, type MapLayer, type Pin, type World } from './db'
import { layerOf, layersOf, NO_LAYER, type LayerRow } from './mapLayerList'
import { Help } from './help'
import { Ico } from './icons'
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
export function LayersBar({ layers, hidden, setHidden }: { layers: LayerRow[]; hidden: Set<string>; setHidden: (next: Set<string>) => void }) {
  const words = useWords()
  return (
    <nav className="map-legend" aria-label="Layers">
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
    </nav>
  )
}

const listFor = (world: World, mapId: string) => world.gmScreen?.mapLayers?.[mapId] ?? []

function saveList(world: World, mapId: string, list: MapLayer[]) {
  return db.worlds.update(world.id, { gmScreen: { pages: [], rolls: [], ...(world.gmScreen ?? {}), mapLayers: { ...(world.gmScreen?.mapLayers ?? {}), [mapId]: list } }, updatedAt: Date.now() })
}

/** The GM's side panel for a map's layers: name them, put them in order, say which start hidden, add and remove them. */
export function LayersPanel({
  world,
  mapId,
  pins,
  hidden,
  setHidden,
  onClose,
}: {
  world: World
  mapId: string
  /** Every pin on the map. */
  pins: Pin[]
  hidden: Set<string>
  setHidden: (next: Set<string>) => void
  onClose: () => void
}) {
  const words = useWords()
  const [adding, setAdding] = useState('')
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
      {!named.length && <p className="muted small">No layers yet. Add one here, then pick it as the Layer of a pin, region or line. A new road, river or realm goes on a layer of its own by itself.</p>}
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
      <p className="muted small">
        “Starts hidden” is for your own screens: the map opens without that layer until you tap its chip. {words.building ? 'Readers of your wiki' : 'Players'} get the layers of what they can see, all showing, and can hide them for themselves.
      </p>
    </div>
  )
}
