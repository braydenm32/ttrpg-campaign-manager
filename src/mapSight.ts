/**
 * Party's view (Round 4): the map uncovers itself where the player characters' tokens can see. The sums
 * alone, with nothing to load, so they can be checked without a page; the device side (when it is
 * worked out, the writes, Undo) is src/partySight.ts.
 *
 *  - Whose eyes: `eyesOf`, the one list (player characters' tokens, and tokens lent to a player, that players can see).
 *  - What an eye sees: the ground it stands on (`groundOf`), and from the token's middle in a straight
 *    line until a wall (the light's walls, every one of them however many: `WallIndex`, `blocked`),
 *    reaching the whole map; on a dark map only what is lit for players, plus what is within the
 *    token's "Sees in the dark" (`sightOf`).
 *  - What stays uncovered: the map in cells (`latticeOf`), a cell seen when its middle is seen, kept as
 *    ordinary `reveal` fog shapes whose ids begin "seen:" (`seenShapes`), merged into rectangles (on
 *    hexes, runs of whole hexes) and always written as one group at the END of the fog's list (`nextSeen`). Reading them back
 *    (`seenCells`) walks the list in order, and a `hide` shape forgets every seen cell it touches at
 *    all, so the group written next never holds them again unless a character sees them again: a hide
 *    wins over the seen cells that were there when it was made, whether it comes after the group (just
 *    drawn) or before it (the group rewritten since).
 *  - A foe nobody sees (`foesNow`, `foesBack`): hidden for real (its pin's visibility) and listed in
 *    MapFog.unseen, shown again when a character sees it.
 *
 * Map points are [y, x] with y counting up from the bottom, like pins and fog shapes; the sums work in
 * picture pixels (x right, y down), as src/mapLight.ts does.
 */
import type { Entity, FogShape, MapFog, MapHexes, Pin, TokenLoans, WorldMap } from './db'
import { hexAt, hexCorners, hexMiddle, hexesOn, readHexes } from './hexGrid'
import { carriedOf, inside, type Segment } from './mapLight'
import { gridOf, tokenSize } from './mapSquares'
import { lentTo } from './tokenLoans'
import { TOKEN_SIZES } from './tokenSizes'
import { scaleOf } from './travel'

type XY = [number, number]

/** The start of a seen cell's fog shape id. */
export const SEEN = 'seen:'
export const isSeen = (id: string) => id.startsWith(SEEN)
/** Past this many rectangles at half a square, a map with squares keeps whole squares. */
export const MOST_RECTS = 600
/** The most cells looked at on one map: past this, a map with squares is looked at in bigger squares. */
const MOST_CELLS = 160_000

// ---------- whose eyes ----------

type EyePin = Pick<Pin, 'id' | 'token' | 'kind' | 'position' | 'visibility' | 'secretForYou'>

/**
 * Whether a token can be an eye: a point token on the map that is a player character's, or one the GM
 * has lent to at least one player ("Let … move this" on its card: gmScreen.tokenLoans, read through
 * lentTo, whoever it is lent to), shown or hidden.
 */
const canBeEye = (p: Pick<Pin, 'id' | 'token' | 'kind' | 'position'>, loans: TokenLoans | undefined) => !!p.token && p.kind === 'point' && !!p.position && (p.token.side === 'pc' || lentTo(loans, p.id).length > 0)

/**
 * The tokens whose eyes uncover the map: player characters' tokens, and tokens the GM has lent to a
 * player (`loans`, the GM's gmScreen.tokenLoans: a pet, a hireling, a charmed foe), that players can see
 * (shown, not kept for one player only). Not whether it stands in uncovered map: a token put down in the
 * dark sees round it like any other. The one place that says so.
 */
export function eyesOf<P extends EyePin>(pins: P[], loans?: TokenLoans): (P & { position: XY })[] {
  return pins.filter((p): p is P & { position: XY } => canBeEye(p, loans) && p.visibility === 'players' && !p.secretForYou)
}

/**
 * An eye, in picture pixels: where it stands, how far it sees in the dark (0: not at all), and the
 * ground it stands on (`own`, outlines: groundOf), which it always sees, lit or not, walls or not.
 */
export interface Eye {
  id: string
  x: number
  y: number
  dark: number
  own?: XY[][]
}

/** A token's eye, in picture pixels (`darkPx`: its "Sees in the dark" in picture pixels; `own`: the ground it stands on, groundOf). */
export const eyeAt = (pin: { id: string; position: XY }, height: number, darkPx = 0, own?: XY[][]): Eye => ({
  id: pin.id,
  x: pin.position[1],
  y: height - pin.position[0],
  dark: darkPx > 0 ? darkPx : 0,
  ...(own?.length ? { own } : {}),
})

/**
 * The ground a token stands on, as outlines in picture pixels: its square on a map with squares (each
 * square a Large, Huge or Gargantuan one covers), its hex on a map with hexes and no squares, else a
 * token's width round its middle. A character always sees where it stands, so its own token never
 * goes under the fog, even in the dark with no light.
 */
export function groundOf(map: Pick<WorldMap, 'width' | 'height' | 'grid' | 'drawing' | 'hexes'>, pin: { position: XY; token?: Pin['token'] }): XY[][] {
  const box = (x: number, y: number, h: number): XY[] => [
    [x - h, y - h],
    [x + h, y - h],
    [x + h, y + h],
    [x - h, y + h],
  ]
  const g = gridOf(map as WorldMap)
  if (g) return tokenSpots(map, pin).map(([x, y]) => box(x, y, g.size / 2))
  const x = pin.position[1]
  const y = map.height - pin.position[0]
  const hexes = readHexes(map.hexes)
  if (hexes) return [hexCorners(hexes, hexAt(hexes, [x, y]))]
  return [box(x, y, tokenSize(map) / 2)]
}

// ---------- sees in the dark ----------

/** A number of feet that may be used: whole, from 0 to 1000. */
const feetIn = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(1000, Math.round(v))) : undefined)

/** A distance as it is written: a number (1,000 or 18,5 or 18.5), then the word right after it, and a fraction ("1/2") told apart. */
const DISTANCE = String.raw`(?<![\p{L}\d/.,])(\d[\d.,]*)(\s*/\s*\d)?[-\u2010\u2011\s]*([\p{L}'’′]*)`
/** The one after the word darkvision, with nothing between but the small words people put there. */
const AFTER = new RegExp(String.raw`darkvision[\s:;,(=\u2010-\u2014-]*(?:(?:with|an?|range|radius|distance|reach|out|up|of|to|is|about)[\s:,]+)*` + DISTANCE, 'iu')

/** What a written number is: a comma before exactly three figures parts the thousands, any other comma is a decimal's; else none. */
function written(n: string): number | undefined {
  const s = n.replace(/[.,]+$/, '')
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) return Number(s.replaceAll(',', ''))
  if (/^\d+([.,]\d+)?$/.test(s)) return Number(s.replace(',', '.'))
}

/** How many feet one of a unit is (`square`: what a square of the map is); none for a word that isn't a unit read here. */
function feetPer(unit: string, square: number): number | undefined {
  if (/^(ft|feet|foot|['’′])$/i.test(unit)) return 1
  // As the books turn metres into feet: 1.5 m is a square of 5 ft (18 m is 60 ft).
  if (/^(m|mt|mts|meters?|metres?|metros?|metri|mètres?|metern?)$/i.test(unit)) return 5 / 1.5
  if (/^(yd|yds|yards?)$/i.test(unit)) return 3
  if (/^(sq|squares?|tiles?|spaces?)$/i.test(unit)) return square
}
/** Words that may follow a number that stands alone ("60 radius", "60 in the dark"): it is feet. */
const NO_UNIT = /^(|radius|range|in|and|or|but|with|when|while|if|even|unless|from|as|at|see|only)$/i

/**
 * How far a page says its character sees in the dark, in feet; else none: the first distance in its
 * "Darkvision" detail (any case), one with a unit before a bare number; with no such detail, the one
 * after the word darkvision in its "Senses" detail, which is where a sheet brought in and a creature from
 * the rules keep it ("darkvision 60 ft., passive Perception 14"). Metres, yards and squares are turned into
 * feet (`square`: the feet to a square of the map it stands on), a bare number is feet, and what can't be
 * read ("1/2 mile", "60 km", or the word with no number) says nothing: the GM types it.
 */
export function darkvisionOf(page: Pick<Entity, 'fields'> | undefined, square = 5): number | undefined {
  const named = (key: string) => (page?.fields ?? []).find((f) => f.key.trim().toLowerCase() === key)?.value
  const own = named('darkvision')
  const senses = own === undefined ? named('senses')?.match(AFTER) : undefined
  const found = (own !== undefined ? [...own.matchAll(new RegExp(DISTANCE, 'gu'))] : senses ? [senses] : []).flatMap(([, n, part, unit]) => {
    const [much, per] = [part ? undefined : written(n), feetPer(unit, square)]
    return much === undefined || (per === undefined && !NO_UNIT.test(unit)) ? [] : [{ feet: much * (per ?? 1), told: per !== undefined }]
  })
  return feetIn((found.find((d) => d.told) ?? found[0])?.feet)
}

/** How many feet a square of a map is, for a page that counts what it sees in squares. */
export const squareFeet = (map: Pick<WorldMap, 'grid'> | undefined) => (map?.grid && map.grid.feet && map.grid.feet > 0 ? map.grid.feet : 5)

/** How far a token sees in the dark, in feet: the GM's own number (gmScreen.tokenDark) if there is one, else its page's Darkvision, else 0. */
export function darkFeetOf(mine: Record<string, number> | undefined, pinId: string, page: Pick<Entity, 'fields'> | undefined, square?: number): number {
  const own = mine && typeof mine === 'object' && Object.hasOwn(mine, pinId) ? feetIn(mine[pinId]) : undefined
  return own ?? darkvisionOf(page, square) ?? 0
}

/**
 * The GM's "Sees in the dark" numbers with one token's set to `feet` (none: 0): kept only where it
 * differs from what its page says, and an entry for a pin that is gone (`alive`) is dropped on the way.
 * None left: undefined (nothing kept).
 */
export function withDark(mine: Record<string, number> | undefined, pinId: string, feet: number | undefined, page: Pick<Entity, 'fields'> | undefined, alive: (pinId: string) => boolean, square?: number): Record<string, number> | undefined {
  const out: Record<string, number> = {}
  for (const id of Object.keys(mine ?? {})) {
    const n = feetIn(mine![id])
    if (n !== undefined && id !== pinId && alive(id)) out[id] = n
  }
  const n = feetIn(feet) ?? 0
  if (alive(pinId) && n !== (darkvisionOf(page, square) ?? 0)) out[pinId] = n
  return Object.keys(out).length ? out : undefined
}

// ---------- walls, looked up quickly ----------

/**
 * Walls sorted into a grid of buckets, so a line looks only at the walls near it (each wall is in every
 * bucket it passes through). Sight reaches the whole map, so unlike a light's reach (lightShape, which
 * keeps only the nearest walls) it has to know every wall: this keeps that quick on a cave with
 * thousands. Made once for a list of walls (indexOf keeps it with the list).
 */
export interface WallIndex {
  walls: Segment[]
  x0: number
  y0: number
  size: number
  cols: number
  rows: number
  /** Bucket b's walls are items[start[b]] up to items[start[b + 1]], by their place in `walls`. */
  start: Int32Array
  items: Int32Array
  /** Which look last tested each wall, so a wall in two buckets is tested once a look. */
  tested: Int32Array
  look: number
}

/**
 * The buckets a segment from (ax, ay) to (bx, by) passes through, in order, inside the grid only (none
 * beyond it holds a wall): `visit(bucket, out)` with how far along the segment (0 to 1) it leaves that
 * bucket, until visit says to stop (true, which is then returned). Where it passes exactly through a
 * corner of four buckets, the two either side are visited too.
 */
function walk(ix: Pick<WallIndex, 'x0' | 'y0' | 'size' | 'cols' | 'rows'>, ax: number, ay: number, bx: number, by: number, visit: (bucket: number, out: number) => boolean): boolean {
  const { x0, y0, size, cols, rows } = ix
  const dx = bx - ax
  const dy = by - ay
  let t0 = 0
  let t1 = 1
  // (cut to the grid's box: Liang–Barsky)
  const edges: [number, number][] = [
    [-dx, ax - x0],
    [dx, x0 + cols * size - ax],
    [-dy, ay - y0],
    [dy, y0 + rows * size - ay],
  ]
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0) return false
    } else {
      const r = q / p
      if (p < 0) t0 = Math.max(t0, r)
      else t1 = Math.min(t1, r)
    }
  }
  if (t0 > t1) return false
  const clamp = (n: number, most: number) => Math.max(0, Math.min(most - 1, n))
  let c = clamp(Math.floor((ax + dx * t0 - x0) / size), cols)
  let r = clamp(Math.floor((ay + dy * t0 - y0) / size), rows)
  const sc = dx > 0 ? 1 : dx < 0 ? -1 : 0
  const sr = dy > 0 ? 1 : dy < 0 ? -1 : 0
  let nextX = dx > 0 ? (x0 + (c + 1) * size - ax) / dx : dx < 0 ? (x0 + c * size - ax) / dx : Infinity
  let nextY = dy > 0 ? (y0 + (r + 1) * size - ay) / dy : dy < 0 ? (y0 + r * size - ay) / dy : Infinity
  const stepX = dx ? size / Math.abs(dx) : Infinity
  const stepY = dy ? size / Math.abs(dy) : Infinity
  for (let guard = 0; guard < 4 * (cols + rows) + 8; guard++) {
    const out = Math.min(nextX, nextY, t1)
    if (visit(r * cols + c, out)) return true
    if (out >= t1) return false
    if (Math.abs(nextX - nextY) <= 1e-12) {
      // through a corner: the buckets either side of it too
      if (c + sc >= 0 && c + sc < cols && visit(r * cols + c + sc, out)) return true
      if (r + sr >= 0 && r + sr < rows && visit((r + sr) * cols + c, out)) return true
      c += sc
      r += sr
      nextX += stepX
      nextY += stepY
    } else if (nextX < nextY) {
      c += sc
      nextX += stepX
    } else {
      r += sr
      nextY += stepY
    }
    if (c < 0 || c >= cols || r < 0 || r >= rows) return false
  }
  return false
}

/**
 * Sorts walls into buckets (see WallIndex): about two buckets to a wall, at most 400 a side. `bounds`
 * ([x0, y0, x1, y1], picture pixels): only lines inside it are ever asked about (the map), so the
 * grid covers that alone and a wall's part outside it is left out; else the grid covers every wall.
 */
export function indexWalls(walls: Segment[], bounds?: [number, number, number, number]): WallIndex {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  if (bounds) [x0, y0, x1, y1] = bounds
  else
    for (const [ax, ay, bx, by] of walls) {
      x0 = Math.min(x0, ax, bx)
      y0 = Math.min(y0, ay, by)
      x1 = Math.max(x1, ax, bx)
      y1 = Math.max(y1, ay, by)
    }
  if (!(x1 >= x0 && y1 >= y0)) [x0, y0, x1, y1] = [0, 0, 1, 1]
  // (a little room all round, so nothing lies on the grid's own edge)
  x0 -= 1
  y0 -= 1
  x1 += 1
  y1 += 1
  const side = Math.max(1, Math.min(400, Math.ceil(Math.sqrt(walls.length * 2))))
  const size = Math.max(x1 - x0, y1 - y0) / side
  const cols = Math.max(1, Math.ceil((x1 - x0) / size))
  const rows = Math.max(1, Math.ceil((y1 - y0) / size))
  const grid = { x0, y0, size, cols, rows }
  const count = new Int32Array(cols * rows + 1)
  const each = (fn: (w: number, b: number) => void) =>
    walls.forEach(([ax, ay, bx, by], w) => {
      let last = -1
      walk(grid, ax, ay, bx, by, (b) => {
        if (b !== last) fn(w, b)
        last = b
        return false
      })
    })
  each((_, b) => count[b + 1]++)
  for (let b = 0; b < cols * rows; b++) count[b + 1] += count[b]
  const fill = count.slice()
  const items = new Int32Array(count[cols * rows])
  each((w, b) => (items[fill[b]++] = w))
  return { walls, ...grid, start: count, items, tested: new Int32Array(walls.length), look: 0 }
}

const indexes = new WeakMap<Segment[], { key: string; ix: WallIndex }>()
/** The walls' index (indexWalls), made once for a list of walls (and the bounds asked about). */
export function indexOf(walls: Segment[], bounds?: [number, number, number, number]): WallIndex {
  const key = bounds ? bounds.join(',') : ''
  const had = indexes.get(walls)
  if (had && had.key === key) return had.ix
  const ix = indexWalls(walls, bounds)
  indexes.set(walls, { key, ix })
  return ix
}

/** A new look at the index: every wall untested. */
function newLook(ix: WallIndex) {
  if (ix.look > 2e9) {
    ix.tested.fill(0)
    ix.look = 0
  }
  return ++ix.look
}

/** How far along the ray from (ox, oy) in direction (dx, dy) it meets the wall, or Infinity (as a light's rays do). */
function hit(ox: number, oy: number, dx: number, dy: number, [ax, ay, bx, by]: Segment) {
  const sx = bx - ax
  const sy = by - ay
  const den = dx * sy - dy * sx
  if (Math.abs(den) < 1e-12) return Infinity
  const t = ((ax - ox) * sy - (ay - oy) * sx) / den
  const u = ((ax - ox) * dy - (ay - oy) * dx) / den
  return t >= 0 && u >= -1e-9 && u <= 1 + 1e-9 ? t : Infinity
}

/** How far a ray from (ox, oy) in the unit direction (dx, dy) goes before a wall stops it, at most r. */
function rayTo(ix: WallIndex, ox: number, oy: number, dx: number, dy: number, r: number) {
  const look = newLook(ix)
  let best = r
  walk(ix, ox, oy, ox + dx * r, oy + dy * r, (b, out) => {
    for (let k = ix.start[b]; k < ix.start[b + 1]; k++) {
      const w = ix.items[k]
      if (ix.tested[w] === look) continue
      ix.tested[w] = look
      const t = hit(ox, oy, dx, dy, ix.walls[w])
      if (t < best) best = t
    }
    // the nearest wall found is within the buckets passed so far: nothing further on can be nearer
    return best <= out * r
  })
  return best
}

/**
 * Whether a straight line from (ax, ay) to (bx, by) meets a wall: crosses it, touches it, or runs along
 * it (so a line through the corner where two walls meet is stopped). The exact test: every wall the line
 * passes near is looked at, however many walls the map has.
 */
export function blocked(ix: WallIndex, ax: number, ay: number, bx: number, by: number): boolean {
  const look = newLook(ix)
  const rx = bx - ax
  const ry = by - ay
  const rLen = Math.hypot(rx, ry)
  if (rLen < 1e-9) return false
  const E = 1e-9
  return walk(ix, ax, ay, bx, by, (b) => {
    for (let k = ix.start[b]; k < ix.start[b + 1]; k++) {
      const w = ix.items[k]
      if (ix.tested[w] === look) continue
      ix.tested[w] = look
      const [cx, cy, ex, ey] = ix.walls[w]
      const sx = ex - cx
      const sy = ey - cy
      const qx = cx - ax
      const qy = cy - ay
      const den = rx * sy - ry * sx
      const sLen = Math.hypot(sx, sy)
      if (Math.abs(den) <= 1e-12 * rLen * Math.max(sLen, 1e-9)) {
        // along the same line as the wall, overlapping it: stopped
        if (Math.abs(qx * ry - qy * rx) > 1e-9 * rLen * Math.max(1, Math.hypot(qx, qy))) continue
        const rr = rLen * rLen
        const t0 = (qx * rx + qy * ry) / rr
        const t1 = t0 + (sx * rx + sy * ry) / rr
        if (Math.max(t0, t1) >= -E && Math.min(t0, t1) <= 1 + E) return true
        continue
      }
      const t = (qx * sy - qy * sx) / den
      const u = (qx * ry - qy * rx) / den
      if (t >= -E && t <= 1 + E && u >= -E && u <= 1 + E) return true
    }
    return false
  })
}

// ---------- what an eye sees ----------

/** How far apart a point and a wall are. */
function apart([ax, ay, bx, by]: Segment, x: number, y: number) {
  const dx = bx - ax
  const dy = by - ay
  const len = dx * dx + dy * dy
  const t = len ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len)) : 0
  return Math.hypot(ax + t * dx - x, ay + t * dy - y)
}

/**
 * Where an eye looks from: its own spot, or a hair off it when a wall runs through it (light from a
 * point on a wall reaches nowhere: every ray meets the wall at once). A token's middle stands on the
 * lines walls are drawn on only when it is Large or Gargantuan.
 */
export function lookFrom(x: number, y: number, walls: Segment[]): XY {
  const clear = (px: number, py: number) => walls.every((w) => apart(w, px, py) > 1e-3)
  if (clear(x, y)) return [x, y]
  for (const [dx, dy] of [
    [0.05, 0.05],
    [-0.05, 0.05],
    [0.05, -0.05],
    [-0.05, -0.05],
  ])
    if (clear(x + dx, y + dy)) return [x + dx, y + dy]
  return [x, y]
}

const TAU = Math.PI * 2

/** What one eye sees, as its outline sorted round it (each point where a ray stopped), for a quick test. */
export interface View {
  x: number
  y: number
  far2: number
  a: Float64Array
  px: Float64Array
  py: Float64Array
}

/**
 * What an eye at (x, y) sees out to r, walls stopping it: rays all round, and either side of every wall
 * end within reach (all of them, however many: unlike a light's, see WallIndex), so the edges of its
 * shadows are sharp. Nothing when it sees nothing. The outline is the quick first test; a point is
 * only counted seen once the exact test (blocked) agrees.
 */
export function viewFrom(x: number, y: number, r: number, walls: Segment[] | WallIndex): View | undefined {
  const ix = Array.isArray(walls) ? indexOf(walls) : walls
  const [ex, ey] = lookFrom(x, y, ix.walls)
  const angles: number[] = []
  const ROUND = 180
  for (let i = 0; i < ROUND; i++) angles.push((i / ROUND) * TAU)
  const ends = new Set<string>()
  for (const [ax, ay, bx, by] of ix.walls)
    for (const [px, py] of [
      [ax, ay],
      [bx, by],
    ]) {
      if (Math.hypot(px - ex, py - ey) > r) continue
      const key = `${px},${py}`
      if (ends.has(key)) continue
      ends.add(key)
      const a = Math.atan2(py - ey, px - ex)
      angles.push(a - 1e-4, a, a + 1e-4)
    }
  const list: [number, number, number][] = []
  let far2 = 0
  for (const a of angles) {
    const dx = Math.cos(a)
    const dy = Math.sin(a)
    const t = rayTo(ix, ex, ey, dx, dy, r)
    const px = ex + dx * t
    const py = ey + dy * t
    const d2 = t * t
    if (d2 < 1e-12) continue
    let b = Math.atan2(py - ey, px - ex)
    if (b < 0) b += TAU
    list.push([b, px, py])
    far2 = Math.max(far2, d2)
  }
  if (list.length < 3) return undefined
  list.sort((p, q) => p[0] - q[0])
  return { x: ex, y: ey, far2, a: Float64Array.from(list, (p) => p[0]), px: Float64Array.from(list, (p) => p[1]), py: Float64Array.from(list, (p) => p[2]) }
}

/** Whether an eye's view holds a picture point: inside the outline between the two rays either side of it. */
function seesFrom(v: View, x: number, y: number) {
  const dx = x - v.x
  const dy = y - v.y
  const d2 = dx * dx + dy * dy
  if (d2 > v.far2 + 1e-9) return false
  if (d2 < 1e-12) return true
  let a = Math.atan2(dy, dx)
  if (a < 0) a += TAU
  const n = v.a.length
  let lo = 0
  let hi = n - 1
  let i = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (v.a[mid] <= a) {
      i = mid
      lo = mid + 1
    } else hi = mid - 1
  }
  if (i < 0) i = n - 1
  const j = (i + 1) % n
  const ax = v.px[i]
  const ay = v.py[i]
  const ex = v.px[j] - ax
  const ey = v.py[j] - ay
  const side = ex * (y - ay) - ey * (x - ax)
  const own = ex * (v.y - ay) - ey * (v.x - ax)
  // (two rays along the very same line: as far as the further of them)
  if (Math.abs(own) < 1e-9) return d2 <= Math.max((ax - v.x) ** 2 + (ay - v.y) ** 2, (v.px[j] - v.x) ** 2 + (v.py[j] - v.y) ** 2)
  return side === 0 || side > 0 === own > 0
}

/** How far a view has to reach to see the whole map from anywhere on it. */
export const wholeMap = (map: Pick<WorldMap, 'width' | 'height'>) => Math.hypot(map.width, map.height) * 1.01 + 1

// ---------- how far they see, on a map with no walls ----------

/**
 * Whether a map has no walls at all: the light's walls as wallsOf gives them (src/mapWalls.ts: the
 * drawing's walls, solid pieces and doors, a .dd2vtt map's walls and doors, and the fog's own walls,
 * with the doors as they stand now: an open one is no wall) are none. The one test for "They see".
 */
export const noWalls = (walls: readonly unknown[]) => walls.length === 0

/** The most "They see" may be, in the map's measure. */
export const SEES_MOST = 10_000

/** "They see" (MapFog.sees) as it may be used: a number above 0 and at most SEES_MOST, to a hundredth; else none (the whole map). */
export function seesOf(fog: Pick<MapFog, 'sees'> | undefined): number | undefined {
  const v = fog?.sees
  if (typeof v !== 'number' || !Number.isFinite(v)) return undefined
  const n = Math.round(Math.min(SEES_MOST, v) * 100) / 100
  return n > 0 ? n : undefined
}

/**
 * The measure "They see" is given in on a map, and how many picture pixels one of it is: feet on a map
 * with squares (`grid.feet` a square, else 5); miles on a map with hexes (`hexes.miles` from one hex's
 * middle to the next one's, else 6, as the ruler counts them); else the map's scale as the ruler takes it
 * (scaleOf in src/travel.ts: the GM's scale, else a scale bar drawn on the map). None on a map with no
 * measure at all (no box: seen as far as the map goes).
 */
export function sightMeasure(map: Pick<WorldMap, 'grid' | 'drawing' | 'hexes' | 'scale'>): { unit: string; px: number } | undefined {
  const g = gridOf(map as WorldMap)
  if (g) return { unit: 'ft', px: g.size / (g.feet && g.feet > 0 ? g.feet : 5) }
  const h = readHexes(map.hexes)
  if (h) return { unit: 'miles', px: (Math.sqrt(3) * h.size) / (h.miles ?? 6) }
  const s = scaleOf(map)
  return s && s.pixels > 0 && s.distance > 0 && s.unit ? { unit: s.unit, px: s.pixels / s.distance } : undefined
}

/**
 * How far each eye sees, in picture pixels, a straight line from where it stands: "They see" times the
 * map's measure, only on a map with no walls (noWalls: `walls`, as wallsOf gives them) that has a measure
 * and a number set. Else undefined: as far as the map goes (with walls, the walls stop it).
 */
export function seesFar(map: Pick<WorldMap, 'fog' | 'grid' | 'drawing' | 'hexes' | 'scale'>, walls: readonly unknown[]): number | undefined {
  const n = seesOf(map.fog)
  if (n === undefined || !noWalls(walls)) return undefined
  const m = sightMeasure(map)
  return m ? n * m.px : undefined
}

/**
 * What the party sees, as a test of a picture point: where an eye stands (its own ground, always), or
 * in some eye's view (reaching `reach`) with nothing between: a straight line from the eye to the point
 * that meets no wall (blocked, against every wall). On a dark map (`litForPlayers`: whether a point is
 * lit in the players' picture, litAt) only where that is lit, or within that eye's "Sees in the dark".
 * `views` (optional) gives an eye's view when it is kept from before (the sight on the GM's device
 * keeps each eye's, src/sightNow.ts); else each is worked out here. `far` ("They see" on a map with no
 * walls, seesFar): an eye sees nothing further from it than that, a straight line (its own ground aside).
 */
export function sightOf(eyes: Eye[], walls: Segment[] | WallIndex, reach: number, litForPlayers?: (x: number, y: number) => boolean, views?: (e: Eye, ix: WallIndex) => View | undefined, far?: number) {
  const ix = Array.isArray(walls) ? indexOf(walls) : walls
  const looks = eyes.flatMap((e) => {
    const v = views ? views(e, ix) : viewFrom(e.x, e.y, reach, ix)
    return v ? [{ e, v }] : []
  })
  const grounds = eyes.flatMap((e) => e.own ?? []).filter((p) => p.length >= 3)
  const clear = (v: View, x: number, y: number) => !blocked(ix, v.x, v.y, x, y)
  const far2 = far !== undefined && far >= 0 ? far * far : Infinity
  return (x: number, y: number) => {
    if (grounds.some((p) => inside(p, x, y))) return true
    // in view but only seen if it is lit (a dark map, outside that eye's sight in the dark)
    let lit: View[] | undefined
    for (const { e, v } of looks) {
      if ((x - e.x) ** 2 + (y - e.y) ** 2 > far2) continue
      if (!seesFrom(v, x, y)) continue
      if (!litForPlayers || (e.dark > 0 && Math.hypot(x - e.x, y - e.y) <= e.dark)) {
        if (clear(v, x, y)) return true
      } else (lit ??= []).push(v)
    }
    return !!lit && litForPlayers!(x, y) && lit.some((v) => clear(v, x, y))
  }
}

/**
 * What the party sees in the dark, as outlines in picture pixels (each eye's view out to its "Sees in
 * the dark"): the players' picture shows the map dim there (paintDark's `dim`).
 */
export function darkPatches(eyes: Eye[], walls: Segment[] | WallIndex): XY[][] {
  const ix = Array.isArray(walls) ? indexOf(walls) : walls
  return eyes.flatMap((e) => {
    const v = e.dark > 0 ? viewFrom(e.x, e.y, e.dark, ix) : undefined
    return v ? [Array.from(v.a, (_, i) => [v.px[i], v.py[i]] as XY)] : []
  })
}

// ---------- the cells ----------

/**
 * How a map is cut into cells: rows and columns of squares (half a square on a map with squares, a
 * sixtieth of its longer side on a map with neither) from (ox, oy), or the map's hexes, each its own
 * six-sided outline. In picture pixels.
 */
export type Lattice =
  | { kind: 'grid'; ox: number; oy: number; step: number; c0: number; c1: number; r0: number; r1: number; height: number; half: boolean }
  | { kind: 'hex'; hexes: MapHexes; cells: Map<string, XY>; height: number }

export function latticeOf(map: Pick<WorldMap, 'width' | 'height' | 'grid' | 'drawing' | 'hexes'>): Lattice {
  const { width: w, height: h } = map
  const grid = (ox: number, oy: number, step: number, half: boolean): Lattice => {
    const c0 = Math.floor((0 - ox) / step)
    const r0 = Math.floor((0 - oy) / step)
    return { kind: 'grid', ox, oy, step, c0, r0, c1: Math.max(c0, Math.ceil((w - ox) / step) - 1), r1: Math.max(r0, Math.ceil((h - oy) / step) - 1), height: h, half }
  }
  const g = gridOf(map as WorldMap)
  if (g) {
    let L = grid(g.x, g.y, g.size / 2, true)
    for (let step = g.size; count(L) > MOST_CELLS && step < Math.max(w, h); step *= 2) L = grid(g.x, g.y, step, false)
    return L
  }
  const hexes = readHexes(map.hexes)
  const list = hexes ? hexesOn(hexes, w, h) : []
  if (hexes && list.length) return { kind: 'hex', hexes, height: h, cells: new Map(list.map(({ hex }) => [`${hex.col},${hex.row}`, hexMiddle(hexes, hex)])) }
  return grid(0, 0, Math.max(w, h, 1) / 60, false)
}

const count = (L: Lattice) => (L.kind === 'hex' ? L.cells.size : (L.c1 - L.c0 + 1) * (L.r1 - L.r0 + 1))

const keyOf = (c: number, r: number) => `${c},${r}`
const partsOf = (k: string) => k.split(',').map(Number) as XY

/** A cell's middle, in picture pixels. */
function middleOf(L: Lattice, c: number, r: number): XY {
  if (L.kind === 'hex') return hexMiddle(L.hexes, { col: c, row: r })
  return [L.ox + (c + 0.5) * L.step, L.oy + (r + 0.5) * L.step]
}

/** A cell's middle, in picture pixels, by its key ("column,row"). */
export const cellMiddle = (L: Lattice, key: string): XY => {
  const [c, r] = partsOf(key)
  return middleOf(L, c, r)
}

/**
 * Of the cells `among`, those the fog's other shapes leave uncovered (everything but Party's view's own
 * "seen:" cells: the GM's uncovering by hand, the Room tool, a region opened, a hex uncovered, Uncover
 * all), by each cell's middle, the last shape that holds it deciding, as pointRevealed does.
 */
export function handOpenIn(shapes: FogShape[], L: Lattice, among: ReadonlySet<string>): Set<string> {
  const state = new Map<string, boolean>()
  if (!among.size) return new Set()
  // (each cell's middle once; a big shape looks only at the cells asked about, a small one only at the cells under it)
  const middles = new Map<string, XY>()
  const middle = (k: string) => {
    let m = middles.get(k)
    if (!m) middles.set(k, (m = cellMiddle(L, k)))
    return m
  }
  for (const s of shapes) {
    if (s.points.length < 3 || isSeen(s.id)) continue
    const { box } = pictureOf(s, L.height)
    const near = L.kind === 'grid' ? Math.max(0, (box[2] - box[0]) / L.step + 2) * Math.max(0, (box[3] - box[1]) / L.step + 2) : Infinity
    const keys = near < among.size ? cellsNear(L, box).filter((k) => among.has(k)) : [...among]
    for (const k of keys) {
      const [x, y] = middle(k)
      if (x < box[0] - 1e-6 || x > box[2] + 1e-6 || y < box[1] - 1e-6 || y > box[3] + 1e-6) continue
      if (inShape(s.points, L.height - y, x)) state.set(k, s.mode === 'reveal')
    }
  }
  return new Set([...state].flatMap(([k, open]) => (open ? [k] : [])))
}

/** Every cell of the map, with its middle. */
export function cellsOf(L: Lattice): { key: string; x: number; y: number }[] {
  if (L.kind === 'hex') return [...L.cells].map(([key, [x, y]]) => ({ key, x, y }))
  const out: { key: string; x: number; y: number }[] = []
  for (let r = L.r0; r <= L.r1; r++)
    for (let c = L.c0; c <= L.c1; c++) {
      const [x, y] = middleOf(L, c, r)
      out.push({ key: keyOf(c, r), x, y })
    }
  return out
}

/** A hex's bounding box, in picture pixels: [x0, y0, x1, y1]. */
function hexBox(L: Extract<Lattice, { kind: 'hex' }>, c: number, r: number): [number, number, number, number] {
  const [x, y] = hexMiddle(L.hexes, { col: c, row: r })
  const s = L.hexes.size
  const [hw, hh] = L.hexes.pointy ? [(Math.sqrt(3) / 2) * s, s] : [s, (Math.sqrt(3) / 2) * s]
  return [x - hw, y - hh, x + hw, y + hh]
}

/** A cell's box, in picture pixels: [x0, y0, x1, y1] (a hex's is round its outline). */
function boxOf(L: Lattice, c: number, r: number): [number, number, number, number] {
  if (L.kind === 'hex') return hexBox(L, c, r)
  return [L.ox + c * L.step, L.oy + r * L.step, L.ox + (c + 1) * L.step, L.oy + (r + 1) * L.step]
}

/** A cell's own outline, in picture pixels: a square's four corners, a hex's six. */
function outlineOf(L: Lattice, c: number, r: number): XY[] {
  if (L.kind === 'hex') return hexCorners(L.hexes, { col: c, row: r })
  const [x0, y0, x1, y1] = boxOf(L, c, r)
  return [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ]
}

/** The cells whose middles may be in a box (picture pixels), as keys. */
function cellsNear(L: Lattice, [x0, y0, x1, y1]: [number, number, number, number]): string[] {
  const out: string[] = []
  if (L.kind === 'hex') {
    for (const [key, [x, y]] of L.cells) if (x >= x0 - 1e-6 && x <= x1 + 1e-6 && y >= y0 - 1e-6 && y <= y1 + 1e-6) out.push(key)
    return out
  }
  const ca = Math.max(L.c0, Math.ceil((x0 - L.ox) / L.step - 0.5) - 1)
  const cb = Math.min(L.c1, Math.floor((x1 - L.ox) / L.step - 0.5) + 1)
  const ra = Math.max(L.r0, Math.ceil((y0 - L.oy) / L.step - 0.5) - 1)
  const rb = Math.min(L.r1, Math.floor((y1 - L.oy) / L.step - 0.5) + 1)
  for (let r = ra; r <= rb; r++) for (let c = ca; c <= cb; c++) out.push(keyOf(c, r))
  return out
}

/** A fog shape's outline in picture pixels, and the box round it. */
function pictureOf(s: FogShape, height: number) {
  const pts = s.points.map(([y, x]) => [x, height - y] as XY)
  const xs = pts.map((p) => p[0])
  const ys = pts.map((p) => p[1])
  return { pts, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] as [number, number, number, number] }
}

/** Whether a map point [y, x] is inside a fog shape: the very test pointRevealed (src/fog.ts) makes, so the two always agree. */
function inShape(pts: [number, number][], y: number, x: number) {
  let inside = false
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [yi, xi] = pts[i]
    const [yj, xj] = pts[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

/** Whether a map point is uncovered by these fog shapes (the last shape that holds it decides), as pointRevealed. */
export function uncoveredAt(shapes: FogShape[], [y, x]: XY) {
  let revealed = false
  for (const s of shapes) if (s.points.length >= 3 && inShape(s.points, y, x)) revealed = s.mode === 'reveal'
  return revealed
}

/** Whether two segments cross or touch. */
function segmentsMeet(a: XY, b: XY, c: XY, d: XY) {
  const o = (p: XY, q: XY, r: XY) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])
  const d1 = o(c, d, a)
  const d2 = o(c, d, b)
  const d3 = o(a, b, c)
  const d4 = o(a, b, d)
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))
}

/**
 * Whether a cell (its outline, convex, picture pixels) and a shape's outline (picture pixels) overlap at
 * all, more than touching along an edge.
 */
function cellMeets(cell: XY[], pts: XY[]) {
  // (a hair smaller, so a cell that only shares an edge with the shape doesn't count)
  const mx = cell.reduce((n, p) => n + p[0], 0) / cell.length
  const my = cell.reduce((n, p) => n + p[1], 0) / cell.length
  const k = 1 - 1e-4
  const corners = cell.map(([x, y]) => [mx + (x - mx) * k, my + (y - my) * k] as XY)
  const turnedCell = corners.map(([x, y]) => [y, x] as [number, number])
  if (pts.some(([x, y]) => inShape(turnedCell, y, x))) return true
  // (the shape's outline is picture points [x, y]: turned round for the crossing test, which takes [y, x])
  const turned = pts.map(([x, y]) => [y, x] as [number, number])
  if ([...corners, [mx, my] as XY].some(([x, y]) => inShape(turned, y, x))) return true
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]
    const q = pts[(i + 1) % pts.length]
    for (let j = 0; j < corners.length; j++) if (segmentsMeet(p, q, corners[j], corners[(j + 1) % corners.length])) return true
  }
  return false
}

/**
 * The cells the fog says were seen: walking its shapes in order, a "seen:" shape adds the cells whose
 * middles are inside it and a `hide` shape forgets every seen cell it touches at all.
 */
export function seenCells(shapes: FogShape[], L: Lattice): Set<string> {
  const seen = new Set<string>()
  for (const s of shapes) {
    if (s.points.length < 3) continue
    const seenShape = s.mode === 'reveal' && isSeen(s.id)
    if (!seenShape && s.mode !== 'hide') continue
    const { pts, box } = pictureOf(s, L.height)
    if (seenShape) {
      for (const key of cellsNear(L, box)) {
        if (L.kind === 'hex' && !L.cells.has(key)) continue
        const [c, r] = partsOf(key)
        const [x, y] = middleOf(L, c, r)
        if (inShape(s.points, L.height - y, x)) seen.add(key)
      }
    } else if (seen.size) {
      for (const key of seen) {
        const [c, r] = partsOf(key)
        const b = boxOf(L, c, r)
        if (b[2] < box[0] || b[0] > box[2] || b[3] < box[1] || b[1] > box[3]) continue
        if (cellMeets(outlineOf(L, c, r), pts)) seen.delete(key)
      }
    }
  }
  return seen
}

/** A number kept short. */
const short = (v: number) => Math.round(v * 1000) / 1000

/** An outline (picture pixels) as a "seen:" fog shape, its id made of the box round it (so the same id is always the same shape). */
function shapeOf(pts: XY[], height: number, mark = ''): FogShape {
  const xs = pts.map((p) => p[0])
  const ys = pts.map((p) => p[1])
  return {
    id: `${SEEN}${mark}${short(Math.min(...xs))},${short(Math.min(...ys))},${short(Math.max(...xs))},${short(Math.max(...ys))}`,
    mode: 'reveal',
    points: pts.map(([x, y]) => [short(height - y), short(x)] as XY),
  }
}

/**
 * A run of whole hexes side by side (pointy: along a row, flat: down a column), from `a` to `b` on
 * `line`, as one outline in picture pixels: along the top (or right) of each and back along the bottom
 * (or left), so it covers those hexes and not a corner of any other.
 */
function hexRun(L: Extract<Lattice, { kind: 'hex' }>, line: number, a: number, b: number): XY[] {
  const at = (i: number) => hexCorners(L.hexes, L.hexes.pointy ? { col: i, row: line } : { col: line, row: i })
  const pts: XY[] = []
  // pointy corners: 0 lower right, 1 bottom, 2 lower left, 3 upper left, 4 top, 5 upper right;
  // flat: 0 right, 1 lower right, 2 lower left, 3 left, 4 upper left, 5 upper right
  const [first, out1, out2, turn, back1, back2] = L.hexes.pointy ? [3, 4, 5, 0, 1, 2] : [4, 5, 0, 1, 2, 3]
  pts.push(at(a)[first])
  for (let i = a; i <= b; i++) {
    const c = at(i)
    pts.push(c[out1], c[out2])
  }
  pts.push(at(b)[turn])
  for (let i = b; i >= a; i--) {
    const c = at(i)
    pts.push(c[back1], c[back2])
  }
  return pts
}

/** A rectangle (picture pixels) as a "seen:" fog shape, its id made of where it is (so the same id is always the same rectangle). */
function rectOf(x0: number, y0: number, x1: number, y1: number, height: number): FogShape {
  const [a, b, c, d] = [short(x0), short(y0), short(x1), short(y1)]
  const top = short(height - b)
  const bottom = short(height - d)
  return {
    id: `${SEEN}${a},${b},${c},${d}`,
    mode: 'reveal',
    points: [
      [top, a],
      [top, c],
      [bottom, c],
      [bottom, a],
    ],
  }
}

/** Rows and columns of cells as rectangles: runs along each row, a run joined to the one above when it spans the same columns. */
function gridRects(cells: Iterable<string>, ox: number, oy: number, step: number, height: number): FogShape[] {
  const rows = new Map<number, number[]>()
  for (const k of cells) {
    const [c, r] = partsOf(k)
    const row = rows.get(r)
    if (row) row.push(c)
    else rows.set(r, [c])
  }
  type Rect = { c0: number; c1: number; r0: number; r1: number }
  const done: Rect[] = []
  let open = new Map<string, Rect>()
  for (const r of [...rows.keys()].sort((a, b) => a - b)) {
    const cols = rows.get(r)!.sort((a, b) => a - b)
    const next = new Map<string, Rect>()
    for (let i = 0; i < cols.length; ) {
      let j = i
      while (j + 1 < cols.length && cols[j + 1] === cols[j] + 1) j++
      const span = `${cols[i]},${cols[j]}`
      const above = open.get(span)
      if (above && above.r1 === r - 1) {
        above.r1 = r
        next.set(span, above)
        open.delete(span)
      } else next.set(span, { c0: cols[i], c1: cols[j], r0: r, r1: r })
      i = j + 1
    }
    done.push(...open.values())
    open = next
  }
  done.push(...open.values())
  return done.map((q) => rectOf(ox + q.c0 * step, oy + q.r0 * step, ox + (q.c1 + 1) * step, oy + (q.r1 + 1) * step, height))
}

/**
 * Seen cells as "seen:" fog shapes, as few as reasonably can be: on a map with squares, rectangles of
 * half squares, or of whole ones when that would be more than MOST_RECTS rectangles (a whole square
 * when all four of its quarters are seen, or its own middle is: `middleSeen`, the exact test, so a
 * square whose middle is behind a wall is never uncovered for a corner of it); hexes as runs of whole
 * hexes side by side along a row (pointy) or down a column (flat), each run one outline.
 */
export function seenShapes(cells: Set<string>, L: Lattice, middleSeen?: (x: number, y: number) => boolean): FogShape[] {
  if (L.kind === 'hex') {
    const runs = new Map<number, number[]>()
    for (const k of cells) {
      const [c, r] = partsOf(k)
      const [line, at] = L.hexes.pointy ? [r, c] : [c, r]
      const list = runs.get(line)
      if (list) list.push(at)
      else runs.set(line, [at])
    }
    const out: FogShape[] = []
    for (const line of [...runs.keys()].sort((a, b) => a - b)) {
      const list = runs.get(line)!.sort((a, b) => a - b)
      for (let i = 0; i < list.length; ) {
        let j = i
        while (j + 1 < list.length && list[j + 1] === list[j] + 1) j++
        out.push(shapeOf(hexRun(L, line, list[i], list[j]), L.height, 'h'))
        i = j + 1
      }
    }
    return out
  }
  const rects = gridRects(cells, L.ox, L.oy, L.step, L.height)
  if (!L.half || rects.length <= MOST_RECTS) return rects
  const quarters = new Map<string, number>()
  for (const k of cells) {
    const [c, r] = partsOf(k)
    const w = keyOf(Math.floor(c / 2), Math.floor(r / 2))
    quarters.set(w, (quarters.get(w) ?? 0) + 1)
  }
  const whole = new Set<string>()
  for (const [w, n] of quarters) {
    const [c, r] = partsOf(w)
    if (n >= 4 || middleSeen?.(L.ox + (2 * c + 1) * L.step, L.oy + (2 * r + 1) * L.step)) whole.add(w)
  }
  return gridRects(whole, L.ox, L.oy, L.step * 2, L.height)
}

/**
 * The fog's shapes once the party has seen what `sees` says (a test of a picture point): the seen
 * cells so far and the new ones, written again as one group at the end, every other shape as it was.
 * Undefined when nothing new is seen (nothing to write).
 */
export function nextSeen(shapes: FogShape[], L: Lattice, sees: (x: number, y: number) => boolean): FogShape[] | undefined {
  const seen = seenCells(shapes, L)
  let more = false
  for (const { key, x, y } of cellsOf(L)) {
    if (seen.has(key) || !sees(x, y)) continue
    seen.add(key)
    more = true
  }
  if (!more) return undefined
  const next = [...shapes.filter((s) => !isSeen(s.id)), ...seenShapes(seen, L, sees)]
  // (whole squares: a new quarter whose square's middle isn't seen may add nothing; then nothing to write)
  if (next.length === shapes.length && next.every((s, i) => s.id === shapes[i].id)) return undefined
  return next
}

// ---------- foes ----------

type FoePin = Pick<Pin, 'id' | 'token' | 'kind' | 'position' | 'visibility'>

/**
 * Whether a tab works out a map (src/partySightHost.tsx): the map shown live now only on the device that
 * keeps it live (`keptHere`: it showed it or last changed its fog by hand); a map shown nowhere, in a tab
 * that has it open and is in front. So two GM devices never both write a shown map's fog, and a laptop
 * left open on a map waits while the tablet at the table shows it.
 */
export const worksOutHere = (o: { shown: boolean; keptHere: boolean; openHere: boolean; inFront: boolean }) => (o.shown ? o.keptHere : o.openHere && o.inFront)

/** A token the rule hides and shows: one standing on the map on no side of the party's (not a player character, not an ally). */
export const isFoe = (p: FoePin): p is FoePin & { position: XY } => !!p.token && p.token.side !== 'pc' && p.token.side !== 'ally' && p.kind === 'point' && !!p.position

/**
 * The picture points a token is seen by: its middle, or for a Large, Huge or Gargantuan token on a map
 * with squares the middle of each square it covers.
 */
export function tokenSpots(map: Pick<WorldMap, 'height' | 'grid' | 'drawing'>, pin: { position: XY; token?: Pin['token'] }): XY[] {
  const x = pin.position[1]
  const y = map.height - pin.position[0]
  const g = gridOf(map as WorldMap)
  const size = pin.token?.size
  const n = size && Object.hasOwn(TOKEN_SIZES, size) ? TOKEN_SIZES[size].squares : 1
  if (!g || n <= 1) return [[x, y]]
  const out: XY[] = []
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) out.push([x + (i - (n - 1) / 2) * g.size, y + (j - (n - 1) / 2) * g.size])
  return out
}

/** The foes listed as out of sight that are still out of sight by that rule (hidden foe tokens), in order. */
export function listedFoes(pins: FoePin[], unseen: unknown): string[] {
  if (!Array.isArray(unseen)) return []
  const foes = new Map(pins.filter(isFoe).map((p) => [p.id, p]))
  return [...new Set(unseen.filter((id): id is string => typeof id === 'string' && foes.get(id)?.visibility === 'gm'))]
}

/**
 * Whether a foe is seen by the eyes' clear line alone (S1): on a dark map in Party's view, a foe that
 * carries a light ("Carries" on its card: MapLight.carried), that the GM has not hidden himself (shown,
 * or out of sight by the rule: hidden and listed) and that stands on uncovered map, is lit by its own
 * light, so whether it is seen is decided by a clear line from an eye to it (its views, and "They see"
 * where that applies), never by what else is lit. That needs no light, so it is decided first; its light
 * then counts for players exactly while it is seen (carriesForSight in src/sightNow.ts), and the rest
 * (cells, the other foes) is worked out with it. A foe in covered map is left to the fog and carries
 * nothing there (carriesForPlayers); any other foe goes by the party's sight as a whole.
 */
export function seenByLine(fog: MapFog | undefined, p: FoePin & Pick<Pin, 'secretForYou'>): boolean {
  const secret = !!p.secretForYou
  if (!fog?.on || fog.uncover !== 'party' || fog.light?.level !== 'dark' || !isFoe(p)) return false
  if (!carriedOf(fog.light).has(p.id)) return false
  const shown = p.visibility === 'players' && !secret
  const listed = p.visibility === 'gm' && Array.isArray(fog.unseen) && fog.unseen.includes(p.id)
  return (shown || listed) && uncoveredAt(fog.shapes, p.position)
}

/**
 * Whether a foe is seen where it stands, by the one rule every path uses (the look, sightWrite, the live
 * pins, the turn order's tokens, the master screen's Reveal what's here): one seenByLine says carries its
 * own light by the eyes' clear line (`clear`), any other by the party's sight (`seen`). `fog`: the map's
 * fog the foe is decided on.
 */
export const foeSeenBy =
  (s: { seen: (spots: XY[]) => boolean; clear: (spots: XY[]) => boolean; spots: (p: { position: XY; token?: Pin['token'] }) => XY[] }, fog: MapFog | undefined) =>
  (p: FoePin & Pick<Pin, 'secretForYou'> & { position: XY }) =>
    (seenByLine(fog, p) ? s.clear : s.seen)(s.spots(p))

/**
 * What Party's view does to the foes on a map, once the fog holds what the party has seen: a listed foe
 * a character sees again is shown (`show`, and off the list), a shown foe no one sees in uncovered map is
 * hidden (`hide`, and onto the list). A foe the GM hid (hidden and not listed) is left alone, and so is
 * one in covered map (the fog keeps it back already). Undefined when nothing changes, the list included.
 * `seen`: whether a foe is seen where it stands (foeSeenBy: a foe carrying its own light by the eyes'
 * clear line alone, which the sight's lights were worked out with, so hiding or showing one never
 * changes what the sight said: no loop, and no foe held back for another).
 *
 * `lent` (a token the GM lent to a player: one of the party's eyes, eyesOf): never put out of sight by
 * the rule (an eye always sees its own ground), and one the rule had put out of sight before it was lent
 * is shown again and taken off the list.
 */
export function foesNow<P extends FoePin>(
  pins: P[],
  fog: Pick<MapFog, 'on' | 'shapes' | 'unseen'>,
  seen: (p: P & { position: XY }) => boolean,
  lent?: (id: string) => boolean,
): { show: string[]; hide: string[]; unseen: string[] | undefined } | undefined {
  const listed = new Set(listedFoes(pins, fog.unseen))
  const show: string[] = []
  const hide: string[] = []
  for (const p of pins) {
    if (!isFoeOf(p)) continue
    if (lent?.(p.id)) {
      if (p.visibility === 'gm' && listed.delete(p.id)) show.push(p.id)
      continue
    }
    if (p.visibility === 'gm') {
      if (listed.has(p.id) && seen(p)) {
        show.push(p.id)
        listed.delete(p.id)
      }
    } else if (p.visibility === 'players' && (!fog.on || uncoveredAt(fog.shapes, p.position)) && !seen(p)) {
      hide.push(p.id)
      listed.add(p.id)
    }
  }
  const unseen = listed.size ? [...listed] : undefined
  const same = JSON.stringify(unseen ?? []) === JSON.stringify(Array.isArray(fog.unseen) ? fog.unseen : [])
  return show.length || hide.length || !same ? { show, hide, unseen } : undefined
}

/** isFoe, keeping the rest of what the pin is. */
const isFoeOf = <P extends FoePin>(p: P): p is P & { position: XY } => isFoe(p)

/** The foes to show again when the map leaves Party's view (back to By hand, or its fog taken off): every listed one still hidden. */
export const foesBack = (pins: FoePin[], fog: Pick<MapFog, 'unseen'> | undefined) => listedFoes(pins, fog?.unseen)

// ---------- switching it on and off ----------

/**
 * Whether a map uncovers itself where the characters see: Party's view, the choice made and its fog
 * on. "Each their own" (src/ownView.ts) is Party's view and more: the same `uncover: 'party'` with
 * `each` beside it, so an app of the version before reads it as Party's view (never as By hand, which
 * would show every foe out of sight again).
 */
export const partyView = (map: Pick<WorldMap, 'fog'> | undefined) => !!map?.fog?.on && map.fog.uncover === 'party'

/** Whether a map is in "Each their own" (src/ownView.ts): Party's view with `each`. The one place that says so: `each` anywhere else counts for nothing. */
export const ownView = (map: Pick<WorldMap, 'fog'> | undefined) => partyView(map) && map!.fog!.each === true

/** How a map is uncovered: by hand, Party's view, or Each their own. */
export type Uncovering = 'hand' | 'party' | 'own'
export const uncoveringOf = (map: Pick<WorldMap, 'fog'> | undefined): Uncovering => (ownView(map) ? 'own' : partyView(map) ? 'party' : 'hand')

/**
 * Whether a map not in Each their own still holds some of it (`each`, or what each character has seen:
 * left by an app of the version before, which keeps the rest of the fog as it is when it switches to By
 * hand, or the fog off). It counts for nothing (ownView) and is tidied away (withoutOwn).
 */
export const ownLeftOver = (map: Pick<WorldMap, 'fog'> | undefined) => !!map?.fog && !ownView(map) && (map.fog.each !== undefined || map.fog.own !== undefined)

/** The fog without anything of Each their own. */
export function withoutOwn(fog: MapFog): MapFog {
  const { each: _e, own: _o, ...rest } = fog
  return rest
}

/**
 * The tokens on a map that can be eyes, shown or hidden (an eye now or not: eyesOf): player characters'
 * tokens and tokens the GM has lent to a player (`loans`). What each has seen of its own in Each their own
 * is kept while it is one of these (src/ownView.ts lookOwn); a loan taken back, and its entry goes.
 */
export const eyeTokens = <P extends Pick<Pin, 'id' | 'token' | 'kind' | 'position'>>(pins: P[], loans?: TokenLoans) => pins.filter((p) => canBeEye(p, loans))

/** The id of the fog shape that uncovers the whole map when the fog is on only for the lighting (src/mapLightBar.tsx). */
const LIGHT_ALL = 'light:all'

/** Whether a map's fog is in use: switched on, and not only to carry the dark (the whole map uncovered for the light, untouched since). */
export const fogInUse = (fog: MapFog | undefined) => !!fog?.on && !(fog.light?.fogForLight && fog.shapes.at(-1)?.id === LIGHT_ALL)

/**
 * The fog as Party's view (or Each their own, `to`) starts on it: in use, kept as it is; else switched
 * on with everything covered (what the party sees is uncovered straight after, in the same write).
 * Nobody's own seen ground yet: at the moment it is switched on, everything uncovered is everyone's
 * (anything of Each their own left on the map before goes).
 */
export function partyFog(fog: MapFog | undefined, to: 'party' | 'own' = 'party'): MapFog {
  const was = withoutOwn(fog ?? { on: false, shapes: [] })
  const mode = { uncover: 'party' as const, ...(to === 'own' ? { each: true as const } : {}) }
  if (fogInUse(fog)) return { ...was, ...mode }
  const out: MapFog = { ...was, on: true, shapes: [], ...mode }
  if (out.light?.fogForLight) {
    const { fogForLight: _, ...light } = out.light
    out.light = light
  }
  return out
}

/** The fog back to By hand: what is uncovered stays, nothing is listed as out of sight (those foes are shown again), and nothing of Each their own is kept. */
export function byHandFog(fog: MapFog): MapFog {
  const { uncover: _u, unseen: _s, ...rest } = withoutOwn(fog)
  return rest
}
