import type { MapLayer, Pin } from './db'

/**
 * A map's layers as a list, and which of them are hidden just now. Nothing here draws:
 * src/mapLayers.tsx has the row above the map and the GM's panel.
 */

/** Things with no layer are listed together under this (shown as "No layer"). */
export const NO_LAYER = '—'

export interface LayerRow {
  name: string
  /** How many things the viewer can see on it. */
  count: number
  /** Starts hidden (the GM's own list). */
  off?: boolean
  /** Everything on it is GM only (and there is something on it). */
  secret: boolean
}

export const layerOf = (p: Pick<Pin, 'category'>) => p.category?.trim() || NO_LAYER

/** The map's layers in order: the GM's list first, then any others by name, then the things on no layer. */
export function layersOf(pins: Pin[], listed: MapLayer[] = []): LayerRow[] {
  const on = new Map<string, Pin[]>()
  for (const p of pins) on.set(layerOf(p), [...(on.get(layerOf(p)) ?? []), p])
  const row = (name: string, off?: boolean): LayerRow => {
    const ps = on.get(name) ?? []
    return { name, count: ps.length, off, secret: ps.length > 0 && ps.every((p) => p.visibility === 'gm') }
  }
  const names = new Set(listed.map((l) => l.name))
  const rest = [...on.keys()].filter((n) => n !== NO_LAYER && !names.has(n)).sort((a, b) => a.localeCompare(b))
  const rows = [...listed.map((l) => row(l.name, l.off)), ...rest.map((n) => row(n))]
  return rows.length && on.has(NO_LAYER) ? [...rows, row(NO_LAYER)] : rows
}

/**
 * The layers hidden just now, from the address: `hide=` lists them (so Back keeps the choice), and
 * with nothing said the ones that start hidden are. An old `only=` link still shows just its kinds.
 */
export function hiddenLayers(params: URLSearchParams, layers: LayerRow[]): Set<string> {
  const hide = params.get('hide')
  if (hide !== null) return new Set(hide.split('|').filter(Boolean))
  const only = params.get('only')
  if (only !== null) {
    const keep = new Set(only.split('|').filter(Boolean))
    return new Set(layers.map((l) => l.name).filter((n) => !keep.has(n)))
  }
  return new Set(layers.filter((l) => l.off).map((l) => l.name))
}
