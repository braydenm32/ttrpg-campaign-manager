import L from 'leaflet'
import { useEffect, useState } from 'react'
import { Circle, Marker, Polygon, Tooltip } from 'react-leaflet'
import type { MapPing, MapShape, ShapeKind } from './cloud/table'
import type { MapGrid, WorldMap } from './db'
import { scaleOf } from './mapMeasure'
import { squareCorner, squareMiddle } from './mapGrid'

/**
 * Spell shapes on a map (Mithos's AOE shapes): a circle, cone, line or square of so many feet, placed
 * by the GM or a player, seen by everyone looking at that map (the TV and players' phones included)
 * until it's cleared. Only the shape travels: where, how big, which way and who placed it. How they
 * travel and who may clear what is in src/cloud/table.ts; drawing them (and pings) is here.
 */

export const SHAPE_KINDS: { kind: ShapeKind; label: string; feet: number; icon: string }[] = [
  { kind: 'circle', label: 'Circle', feet: 20, icon: '◯' },
  { kind: 'cone', label: 'Cone', feet: 15, icon: '◺' },
  { kind: 'line', label: 'Line', feet: 30, icon: '━' },
  { kind: 'square', label: 'Square', feet: 10, icon: '▢' },
]

/** A map's squares: set on an uploaded map, or a battle map drawn here (whose squares start at its corner). */
export function gridOf(map: WorldMap): MapGrid | undefined {
  if (map.grid && map.grid.size > 0) return map.grid
  const d = map.drawing
  if (d?.scene === 'battle' && d.gridSize > 0) return { size: d.gridSize, x: 0, y: 0, lines: true }
  return undefined
}

/** How many map pixels a number of feet is, on a map measured in feet or metres (else undefined: no shapes). */
export function feetToPixels(map: WorldMap, feet: number) {
  const s = scaleOf(map)
  if (!s) return undefined
  const inFeet = s.unit === 'ft' ? s.distance : s.unit === 'm' ? s.distance / 0.3048 : undefined
  return inFeet ? (feet / inFeet) * s.pixels : undefined
}

/** Where a shape goes for a tap at `at`: on a map with squares, onto a corner (or a square's middle, for an odd-sized square). */
export function snapShape(map: WorldMap, kind: ShapeKind, at: [number, number], size: number): [number, number] {
  const g = gridOf(map)
  if (!g) return at
  if (kind === 'square' && Math.round(size / g.size) % 2 === 1) return squareMiddle(g, map.height, at)
  return squareCorner(g, map.height, at)
}

const unit = (from: [number, number], to: [number, number]) => {
  const dy = to[0] - from[0]
  const dx = to[1] - from[1]
  const d = Math.hypot(dx, dy) || 1
  return [dy / d, dx / d] as const
}

/** A shape's outline in map points (none for a circle, which is drawn as one). */
export function outline(s: Pick<MapShape, 'kind' | 'at' | 'to' | 'size' | 'width'>): [number, number][] | undefined {
  const [y, x] = s.at
  if (s.kind === 'square') {
    const h = s.size / 2
    return [
      [y - h, x - h],
      [y - h, x + h],
      [y + h, x + h],
      [y + h, x - h],
    ]
  }
  if (s.kind === 'circle') return undefined
  const [uy, ux] = unit(s.at, s.to ?? [y, x + 1])
  const end: [number, number] = [y + uy * s.size, x + ux * s.size]
  // a cone is as wide at its end as it is long; a line is a strip (5 ft unless said)
  const half = s.kind === 'cone' ? s.size / 2 : (s.width ?? s.size / 6) / 2
  const [py, px] = [-ux, uy]
  if (s.kind === 'cone')
    return [
      [y, x],
      [end[0] + py * half, end[1] + px * half],
      [end[0] - py * half, end[1] - px * half],
    ]
  return [
    [y + py * half, x + px * half],
    [end[0] + py * half, end[1] + px * half],
    [end[0] - py * half, end[1] - px * half],
    [y - py * half, x - px * half],
  ]
}

const GM_COLOUR = '#d9ad55'
const PLAYER_COLOURS = ['#4fc3f7', '#81c784', '#ba68c8', '#ff8a65', '#f06292', '#4db6ac']
/** The GM's shapes are gold; each player's have a colour of their own (from who placed them). */
export function shapeColour(s: Pick<MapShape, 'gm' | 'from' | 'who'>) {
  if (s.gm) return GM_COLOUR
  const key = s.from?.uid ?? s.who
  let h = 0
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) | 0
  return PLAYER_COLOURS[Math.abs(h) % PLAYER_COLOURS.length]
}

/** "Wren’s 20 ft cone". */
export const shapeName = (s: Pick<MapShape, 'who' | 'label' | 'kind' | 'gm'>) => `${s.gm ? 'GM' : s.who}’s ${s.label ? `${s.label} ` : ''}${s.kind}`

/** The shapes on a map, see-through so the map shows under them, each with who placed it on hover. */
export function ShapesLayer({ shapes, preview }: { shapes: MapShape[]; preview?: Pick<MapShape, 'kind' | 'at' | 'to' | 'size' | 'width'> }) {
  return (
    <>
      {shapes.map((s) => {
        const c = shapeColour(s)
        const style = { color: c, weight: 2, fillColor: c, fillOpacity: 0.22 }
        const tip = <Tooltip sticky>{shapeName(s)}</Tooltip>
        const pts = outline(s)
        return pts ? (
          <Polygon key={s.id} positions={pts} pathOptions={style} className="map-shape" interactive>
            {tip}
          </Polygon>
        ) : (
          <Circle key={s.id} center={s.at} radius={s.size} pathOptions={style} className="map-shape" interactive>
            {tip}
          </Circle>
        )
      })}
      {preview &&
        (() => {
          const style = { color: '#fff', weight: 1.5, dashArray: '6 5', fillColor: '#fff', fillOpacity: 0.12 }
          const pts = outline(preview)
          return pts ? <Polygon positions={pts} pathOptions={style} interactive={false} /> : <Circle center={preview.at} radius={preview.size} pathOptions={style} interactive={false} />
        })()}
    </>
  )
}

/** Pings on a map: a ring that pulses for a few seconds, with who sent it. */
export function Pings({ pings }: { pings: MapPing[] }) {
  const [now, setNow] = useState(() => Date.now())
  const fresh = pings.filter((p) => now - p.time < PING_FOR)
  const key = fresh.map((p) => p.id).join(',')
  useEffect(() => {
    if (!key) return
    const t = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(t)
  }, [key])
  // A new ping arrives: count from now, so it isn't gone before it's drawn.
  useEffect(() => setNow(Date.now()), [pings.length])
  return (
    <>
      {fresh.map((p) => (
        <Marker key={p.id} position={p.at} icon={pingIcon(p.gm)} interactive={false}>
          <Tooltip permanent direction="top" offset={[0, -18]} className="ping-name">
            {p.who}
          </Tooltip>
        </Marker>
      ))}
    </>
  )
}
const PING_FOR = 5000
const pingIcon = (gm?: boolean) => L.divIcon({ className: '', html: `<div class="map-ping${gm ? ' gm' : ''}"><span></span><span></span></div>`, iconSize: [40, 40], iconAnchor: [20, 20] })
