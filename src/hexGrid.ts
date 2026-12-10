import type { MapHexes } from './db'

/**
 * Hexes on a map, for a hexcrawl (src/hexcrawl.tsx): the sums alone. A hex is named by its column and
 * row as a hexcrawl key names it, "0304" (column 3, row 4, counted from the top left from 01), and
 * that name is its id everywhere: the GM's terrain list, the hexes explored, a hex key note's label.
 *
 * Flat-topped hexes stand in columns, every second column half a hex lower; pointy-topped ones lie
 * in rows, every second row half a hex to the right. `size` is a hex's radius (middle to corner) in
 * picture pixels and (x, y) the middle of the first hex, in picture pixels from the left and the top.
 * Map points (pins, fog shapes) are Leaflet's [y up from the bottom, x]: `toPoint` turns one round.
 */

const R3 = Math.sqrt(3)

/** The most hexes drawn or counted on one map: past this they'd be too small to use. */
export const MOST_HEXES = 20000

/** Hexes as the map has them, or nothing when they are missing or can't be used (from another device, they may be anything). */
export function readHexes(h: unknown): MapHexes | undefined {
  if (!h || typeof h !== 'object') return undefined
  const v = h as Record<string, unknown>
  const num = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) ? n : undefined)
  const size = num(v.size)
  const x = num(v.x)
  const y = num(v.y)
  if (!size || size < 3 || size > 1e5 || x === undefined || y === undefined || Math.abs(x) > 1e6 || Math.abs(y) > 1e6) return undefined
  const miles = num(v.miles)
  return {
    size,
    x,
    y,
    pointy: v.pointy === true,
    lines: v.lines !== false,
    numbers: v.numbers !== false,
    ...(miles && miles > 0 && miles < 1e4 ? { miles } : {}),
    ...(Array.isArray(v.explored) ? { explored: v.explored.filter((s): s is string => typeof s === 'string' && /^\d{4,8}$/.test(s)).slice(0, MOST_HEXES) } : {}),
  }
}

/** A hex by its column and row (from 0, as the sums count them). */
export interface Hex {
  col: number
  row: number
}

/** How far apart the middles are, across and down. */
function steps(h: MapHexes) {
  return h.pointy ? { dx: R3 * h.size, dy: 1.5 * h.size } : { dx: 1.5 * h.size, dy: R3 * h.size }
}

const odd = (n: number) => ((n % 2) + 2) % 2 === 1

/** The middle of a hex, in picture pixels [x, y down from the top]. */
export function hexMiddle(h: MapHexes, { col, row }: Hex): [number, number] {
  const { dx, dy } = steps(h)
  if (h.pointy) return [h.x + dx * (col + (odd(row) ? 0.5 : 0)), h.y + dy * row]
  return [h.x + dx * col, h.y + dy * (row + (odd(col) ? 0.5 : 0))]
}

/** A hex's six corners, in picture pixels. */
export function hexCorners(h: MapHexes, hex: Hex): [number, number][] {
  const [cx, cy] = hexMiddle(h, hex)
  return Array.from({ length: 6 }, (_, i) => {
    const a = ((h.pointy ? 30 : 0) + 60 * i) * (Math.PI / 180)
    return [cx + h.size * Math.cos(a), cy + h.size * Math.sin(a)] as [number, number]
  })
}

/** Cube coordinates (q + r + s = 0), where distances and neighbours are easy. */
type Cube = { q: number; r: number; s: number }

function toCube(h: MapHexes, { col, row }: Hex): Cube {
  if (h.pointy) {
    const q = col - (row - (odd(row) ? 1 : 0)) / 2
    return { q, r: row, s: -q - row }
  }
  const r = row - (col - (odd(col) ? 1 : 0)) / 2
  return { q: col, r, s: -col - r }
}

function fromCube(h: MapHexes, { q, r }: Cube): Hex {
  if (h.pointy) return { col: q + (r - (odd(r) ? 1 : 0)) / 2, row: r }
  return { col: q, row: r + (q - (odd(q) ? 1 : 0)) / 2 }
}

function roundCube(q: number, r: number): Cube {
  const s = -q - r
  let rq = Math.round(q)
  let rr = Math.round(r)
  const rs = Math.round(s)
  const [dq, dr, ds] = [Math.abs(rq - q), Math.abs(rr - r), Math.abs(rs - s)]
  if (dq > dr && dq > ds) rq = -rr - rs
  else if (dr > ds) rr = -rq - rs
  return { q: rq, r: rr, s: -rq - rr }
}

/** The hex a spot in the picture (pixels [x, y down]) is in. */
export function hexAt(h: MapHexes, [x, y]: [number, number]): Hex {
  const px = x - h.x
  const py = y - h.y
  const q = h.pointy ? ((R3 / 3) * px - py / 3) / h.size : ((2 / 3) * px) / h.size
  const r = h.pointy ? ((2 / 3) * py) / h.size : (-px / 3 + (R3 / 3) * py) / h.size
  // the "0" of a cube sum can come out as -0, which would name no hex
  const c = fromCube(h, roundCube(q, r))
  return { col: c.col + 0, row: c.row + 0 }
}

/** How many hexes apart two hexes are (a step to a neighbour is one). */
export function hexDistance(h: MapHexes, a: Hex, b: Hex) {
  const ca = toCube(h, a)
  const cb = toCube(h, b)
  return Math.max(Math.abs(ca.q - cb.q), Math.abs(ca.r - cb.r), Math.abs(ca.s - cb.s))
}

const AROUND: [number, number][] = [
  [1, 0],
  [1, -1],
  [0, -1],
  [-1, 0],
  [-1, 1],
  [0, 1],
]

/** The six hexes around one. */
export function hexNeighbours(h: MapHexes, hex: Hex): Hex[] {
  const c = toCube(h, hex)
  return AROUND.map(([dq, dr]) => fromCube(h, { q: c.q + dq, r: c.r + dr, s: -(c.q + dq) - (c.r + dr) }))
}

/** The columns and rows that may have a hex on the picture. */
export function hexSpan(h: MapHexes, width: number, height: number) {
  const { dx, dy } = steps(h)
  // a hex counts when any of it is on the picture: its middle less than a radius beyond an edge
  const first = (o: number, d: number) => Math.ceil((-h.size - o) / d - 1e-9) - 1
  const last = (o: number, d: number, side: number) => Math.floor((side + h.size - o) / d + 1e-9) + 1
  const cols = { from: first(h.x, dx), to: last(h.x, dx, width) }
  const rows = { from: first(h.y, dy), to: last(h.y, dy, height) }
  return { cols, rows }
}

/** Whether a hex counts: its middle is on the picture (a sliver at the edge is no hex of its own). */
function onPicture(h: MapHexes, hex: Hex, width: number, height: number) {
  const [cx, cy] = hexMiddle(h, hex)
  return cx > 0.01 && cx < width - 0.01 && cy > 0.01 && cy < height - 0.01
}

/**
 * Every hex whose middle is on the picture, with its number, in order (none when there would be too
 * many). The numbering starts at 01 with the first column and the first row that have one.
 */
export function hexesOn(h: MapHexes, width: number, height: number): { hex: Hex; id: string }[] {
  const span = hexSpan(h, width, height)
  // (counted before anything is built: tiny hexes on a big picture would be millions)
  if ((span.cols.to - span.cols.from + 1) * (span.rows.to - span.rows.from + 1) > MOST_HEXES * 1.3) return []
  const all: Hex[] = []
  for (let col = span.cols.from; col <= span.cols.to; col++) for (let row = span.rows.from; row <= span.rows.to; row++) if (onPicture(h, { col, row }, width, height)) all.push({ col, row })
  if (!all.length || all.length > MOST_HEXES) return []
  const c0 = Math.min(...all.map((x) => x.col))
  const r0 = Math.min(...all.map((x) => x.row))
  // two digits each ("0304"), three past 99 columns or rows
  const most = Math.max(Math.max(...all.map((x) => x.col)) - c0 + 1, Math.max(...all.map((x) => x.row)) - r0 + 1)
  const digits = Math.max(2, String(most).length)
  return all.map((hex) => ({ hex, id: hexName(hex.col - c0, hex.row - r0, digits) }))
}

const hexName = (c: number, r: number, digits: number) => `${String(c + 1).padStart(digits, '0')}${String(r + 1).padStart(digits, '0')}`

/** The hexes of a map by number, both ways round. */
export function hexIndex(h: MapHexes, width: number, height: number) {
  const list = hexesOn(h, width, height)
  const byId = new Map(list.map((x) => [x.id, x.hex]))
  const idOf = new Map(list.map((x) => [`${x.hex.col},${x.hex.row}`, x.id]))
  return { list, byId, id: (hex: Hex) => idOf.get(`${hex.col},${hex.row}`) }
}

/** Picture pixels to a map point (Leaflet's [y up from the bottom, x]), as pins and fog shapes keep them. */
export const toPoint = ([x, y]: [number, number], height: number): [number, number] => [height - y, x]

/** A hex's outline as map points (a fog shape, a region). */
export const hexOutline = (h: MapHexes, hex: Hex, height: number) => hexCorners(h, hex).map((p) => toPoint(p, height))

/** The hex lines as one SVG path in picture pixels. */
export function hexPath(h: MapHexes, list: { hex: Hex }[]) {
  return list
    .map(({ hex }) => {
      const pts = hexCorners(h, hex)
      return `M${pts.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}Z`
    })
    .join('')
}

/** The radius that puts so many hexes across a picture this wide. */
export function sizeFor(across: number, width: number, pointy: boolean) {
  return pointy ? width / (R3 * (across + 0.5)) : width / (1.5 * across + 0.5)
}

/** How many hexes go across a picture this wide at a radius (the inverse of sizeFor). */
export function acrossFor(size: number, width: number, pointy: boolean) {
  return pointy ? width / (R3 * size) - 0.5 : (width / size - 0.5) / 1.5
}

/** Where the first hex's middle goes so that it touches the top left corner. */
export const cornerStart = (size: number, pointy: boolean) => (pointy ? { x: (R3 / 2) * size, y: size } : { x: size, y: (R3 / 2) * size })

/** A first guess: about 20 hexes across, the first one touching the top left corner. */
export function guessHexes(width: number): MapHexes {
  const size = Math.round(sizeFor(20, width, false) * 100) / 100
  return { size, ...cornerStart(size, false), lines: true, numbers: true, miles: 6 }
}

// ---------- the GM's hexcrawl: terrain, how long a hex takes, encounters ----------

export interface Terrain {
  key: string
  label: string
  /** How many times longer than open ground a hex of it takes to cross. */
  slow: number
  /** The GM's tint for it on the map (never drawn for players). */
  colour: string
}

export const TERRAINS: Terrain[] = [
  { key: 'open', label: 'Open ground', slow: 1, colour: '#c9d77a' },
  { key: 'road', label: 'Road', slow: 0.75, colour: '#d8b47a' },
  { key: 'forest', label: 'Forest', slow: 1.5, colour: '#4f8a4b' },
  { key: 'hills', label: 'Hills', slow: 1.5, colour: '#a98b5b' },
  { key: 'mountains', label: 'Mountains', slow: 2, colour: '#8c8c96' },
  { key: 'swamp', label: 'Swamp', slow: 2, colour: '#5e7d6a' },
  { key: 'desert', label: 'Desert', slow: 1.5, colour: '#e3c88a' },
  { key: 'snow', label: 'Snow and ice', slow: 2, colour: '#dfe9f2' },
  { key: 'water', label: 'Water', slow: 1, colour: '#5b8fc7' },
  { key: 'town', label: 'Town', slow: 1, colour: '#c77a5b' },
]
export const terrainOf = (key: string | undefined) => TERRAINS.find((t) => t.key === key)

/** Hours to cross one hex of open ground, when the GM hasn't said: a 6 mile hex at 3 miles an hour. */
export const hoursFor = (miles: number | undefined) => Math.round(((miles ?? 6) / 3) * 4) / 4

/**
 * How long the party takes to go from one hex to another: the hexes between them, each as slow as the
 * hex they arrive in (the last one's ground counts for every step, since only it is known for sure).
 * In game seconds.
 */
export function travelSecs(hoursOpen: number, steps: number, terrain: Terrain | undefined) {
  return Math.round(Math.max(0, steps) * hoursOpen * (terrain?.slow ?? 1) * 3600)
}
