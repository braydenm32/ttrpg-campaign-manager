/**
 * Party's view (Round 4): the map uncovers itself where the player characters' tokens can see. The sums
 * alone, with nothing to load, so they can be checked without a page; the device side (when it is
 * worked out, the writes, Undo) is src/partySight.ts.
 *
 *  - Whose eyes: `eyesOf`, the one list (player characters' tokens players can see).
 *  - What an eye sees: from the token's middle in a straight line until a wall (`lightShape` with the
 *    light's walls, reaching the whole map); on a dark map only what is lit for players, plus what is
 *    within the token's "Sees in the dark" (`sightOf`).
 *  - What stays uncovered: the map in cells (`latticeOf`), a cell seen when its middle is seen, kept as
 *    ordinary `reveal` fog shapes whose ids begin "seen:" (`seenShapes`), merged into rectangles and
 *    always written as one group at the END of the fog's list (`nextSeen`). Reading them back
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
import type { Entity, FogShape, MapFog, MapHexes, Pin, WorldMap } from './db'
import { hexMiddle, hexesOn, readHexes } from './hexGrid'
import { lightShape, type Segment } from './mapLight'
import { gridOf } from './mapSquares'
import { TOKEN_SIZES } from './tokenSizes'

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
 * The tokens whose eyes uncover the map: player characters' tokens players can see (shown, not kept for
 * one player only). Not whether it stands in uncovered map: a token put down in the dark sees round it
 * like any other. The one place that says so (tokens lent to a player may join them one day).
 */
export function eyesOf<P extends EyePin>(pins: P[]): (P & { position: XY })[] {
  return pins.filter((p): p is P & { position: XY } => !!p.token && p.token.side === 'pc' && p.kind === 'point' && !!p.position && p.visibility === 'players' && !p.secretForYou)
}

/** An eye, in picture pixels: where it stands and how far it sees in the dark (0: not at all). */
export interface Eye {
  id: string
  x: number
  y: number
  dark: number
}

/** A token's eye, in picture pixels (`darkPx`: its "Sees in the dark" in picture pixels). */
export const eyeAt = (pin: { id: string; position: XY }, height: number, darkPx = 0): Eye => ({ id: pin.id, x: pin.position[1], y: height - pin.position[0], dark: darkPx > 0 ? darkPx : 0 })

// ---------- sees in the dark ----------

/** A number of feet that may be used: whole, from 0 to 1000. */
const feetIn = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(1000, Math.round(v))) : undefined)

/** How far a page says its character sees in the dark: the first number in its "Darkvision" detail (any case), in feet; else none. */
export function darkvisionOf(page: Pick<Entity, 'fields'> | undefined): number | undefined {
  for (const f of page?.fields ?? []) {
    if (f.key.trim().toLowerCase() !== 'darkvision') continue
    const n = f.value.match(/\d+(?:\.\d+)?/)
    return n ? feetIn(Number(n[0])) : undefined
  }
  return undefined
}

/** How far a token sees in the dark, in feet: the GM's own number (gmScreen.tokenDark) if there is one, else its page's Darkvision, else 0. */
export function darkFeetOf(mine: Record<string, number> | undefined, pinId: string, page: Pick<Entity, 'fields'> | undefined): number {
  const own = mine && typeof mine === 'object' && Object.hasOwn(mine, pinId) ? feetIn(mine[pinId]) : undefined
  return own ?? darkvisionOf(page) ?? 0
}

/**
 * The GM's "Sees in the dark" numbers with one token's set to `feet` (none: 0): kept only where it
 * differs from what its page says, and an entry for a pin that is gone (`alive`) is dropped on the way.
 * None left: undefined (nothing kept).
 */
export function withDark(mine: Record<string, number> | undefined, pinId: string, feet: number | undefined, page: Pick<Entity, 'fields'> | undefined, alive: (pinId: string) => boolean): Record<string, number> | undefined {
  const out: Record<string, number> = {}
  for (const id of Object.keys(mine ?? {})) {
    const n = feetIn(mine![id])
    if (n !== undefined && id !== pinId && alive(id)) out[id] = n
  }
  const n = feetIn(feet) ?? 0
  if (alive(pinId) && n !== (darkvisionOf(page) ?? 0)) out[pinId] = n
  return Object.keys(out).length ? out : undefined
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
interface View {
  x: number
  y: number
  far2: number
  a: Float64Array
  px: Float64Array
  py: Float64Array
}

/** What an eye at (x, y) sees out to r, walls stopping it (lightShape's rays), or nothing when it sees nothing. */
function viewFrom(x: number, y: number, r: number, walls: Segment[]): View | undefined {
  const [ex, ey] = lookFrom(x, y, walls)
  const list: [number, number, number][] = []
  let far2 = 0
  for (const [px, py] of lightShape(ex, ey, r, walls)) {
    const dx = px - ex
    const dy = py - ey
    const d2 = dx * dx + dy * dy
    if (d2 < 1e-12) continue
    let a = Math.atan2(dy, dx)
    if (a < 0) a += TAU
    list.push([a, px, py])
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

/**
 * What the party sees, as a test of a picture point: in some eye's view (walls stopping it, reaching
 * `reach`). On a dark map (`litForPlayers`: whether a point is lit in the players' picture, litAt) only
 * where that is lit, or within that eye's "Sees in the dark".
 */
export function sightOf(eyes: Eye[], walls: Segment[], reach: number, litForPlayers?: (x: number, y: number) => boolean) {
  const views = eyes.flatMap((e) => {
    const v = viewFrom(e.x, e.y, reach, walls)
    return v ? [{ e, v }] : []
  })
  return (x: number, y: number) => {
    let seen = false
    for (const { e, v } of views) {
      if (!seesFrom(v, x, y)) continue
      if (!litForPlayers || (e.dark > 0 && Math.hypot(x - e.x, y - e.y) <= e.dark)) return true
      seen = true
    }
    return seen && litForPlayers!(x, y)
  }
}

/**
 * What the party sees in the dark, as outlines in picture pixels (each eye's view out to its "Sees in
 * the dark"): the players' picture shows the map dim there (paintDark's `dim`).
 */
export function darkPatches(eyes: Eye[], walls: Segment[]): XY[][] {
  return eyes.flatMap((e) => {
    const v = e.dark > 0 ? viewFrom(e.x, e.y, e.dark, walls) : undefined
    return v ? [Array.from(v.a, (_, i) => [v.px[i], v.py[i]] as XY)] : []
  })
}

// ---------- the cells ----------

/**
 * How a map is cut into cells: rows and columns of squares (half a square on a map with squares, a
 * sixtieth of its longer side on a map with neither) from (ox, oy), or the map's hexes, each kept as
 * its bounding box. In picture pixels.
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

/** A cell's box, in picture pixels: [x0, y0, x1, y1]. */
function boxOf(L: Lattice, c: number, r: number): [number, number, number, number] {
  if (L.kind === 'hex') return hexBox(L, c, r)
  return [L.ox + c * L.step, L.oy + r * L.step, L.ox + (c + 1) * L.step, L.oy + (r + 1) * L.step]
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

/** Whether a box (picture pixels) and a shape's outline (picture pixels) overlap at all, more than touching along an edge. */
function boxMeets([x0, y0, x1, y1]: [number, number, number, number], pts: XY[]) {
  // (a hair smaller, so a box that only shares an edge with the shape doesn't count)
  const e = Math.max(1e-6, Math.min(x1 - x0, y1 - y0) * 1e-4)
  const [a, b, c, d] = [x0 + e, y0 + e, x1 - e, y1 - e]
  if (pts.some(([x, y]) => x > a && x < c && y > b && y < d)) return true
  const corners: XY[] = [
    [a, b],
    [c, b],
    [c, d],
    [a, d],
  ]
  // (the shape's outline is picture points [x, y]: turned round for the crossing test, which takes [y, x])
  const turned = pts.map(([x, y]) => [y, x] as [number, number])
  if ([...corners, [(a + c) / 2, (b + d) / 2] as XY].some(([x, y]) => inShape(turned, y, x))) return true
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]
    const q = pts[(i + 1) % pts.length]
    for (let k = 0; k < 4; k++) if (segmentsMeet(p, q, corners[k], corners[(k + 1) % 4])) return true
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
        if (boxMeets(b, pts)) seen.delete(key)
      }
    }
  }
  return seen
}

/** A number kept short. */
const short = (v: number) => Math.round(v * 1000) / 1000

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
 * Seen cells as "seen:" fog shapes, as few rectangles as reasonably can be: on a map with squares, half
 * squares, or whole ones (a square seen when any of its quarters is) when that would be more than
 * MOST_RECTS rectangles; hexes as runs of their bounding boxes along a row (pointy) or a column (flat).
 */
export function seenShapes(cells: Set<string>, L: Lattice): FogShape[] {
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
        const [first, last] = L.hexes.pointy ? [hexBox(L, list[i], line), hexBox(L, list[j], line)] : [hexBox(L, line, list[i]), hexBox(L, line, list[j])]
        out.push(rectOf(Math.min(first[0], last[0]), Math.min(first[1], last[1]), Math.max(first[2], last[2]), Math.max(first[3], last[3]), L.height))
        i = j + 1
      }
    }
    return out
  }
  const rects = gridRects(cells, L.ox, L.oy, L.step, L.height)
  if (!L.half || rects.length <= MOST_RECTS) return rects
  const whole = new Set<string>()
  for (const k of cells) {
    const [c, r] = partsOf(k)
    whole.add(keyOf(Math.floor(c / 2), Math.floor(r / 2)))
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
  return [...shapes.filter((s) => !isSeen(s.id)), ...seenShapes(seen, L)]
}

// ---------- foes ----------

type FoePin = Pick<Pin, 'id' | 'token' | 'kind' | 'position' | 'visibility'>

const isFoe = (p: FoePin): p is FoePin & { position: XY } => !!p.token && p.token.side !== 'pc' && p.token.side !== 'ally' && p.kind === 'point' && !!p.position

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
 * What Party's view does to the foes on a map, once the fog holds what the party has seen: a listed foe
 * a character sees again is shown (`show`, and off the list), a shown foe no one sees in uncovered map is
 * hidden (`hide`, and onto the list). A foe the GM hid (hidden and not listed) is left alone, and so is
 * one in covered map (the fog keeps it back already). Undefined when nothing changes, the list included.
 */
export function foesNow(
  pins: FoePin[],
  fog: Pick<MapFog, 'on' | 'shapes' | 'unseen'>,
  seen: (spots: XY[]) => boolean,
  spotsOf: (p: FoePin & { position: XY }) => XY[],
): { show: string[]; hide: string[]; unseen: string[] | undefined } | undefined {
  const listed = new Set(listedFoes(pins, fog.unseen))
  const show: string[] = []
  const hide: string[] = []
  for (const p of pins) {
    if (!isFoe(p)) continue
    if (p.visibility === 'gm') {
      if (listed.has(p.id) && seen(spotsOf(p))) {
        show.push(p.id)
        listed.delete(p.id)
      }
    } else if (p.visibility === 'players' && (!fog.on || uncoveredAt(fog.shapes, p.position)) && !seen(spotsOf(p))) {
      hide.push(p.id)
      listed.add(p.id)
    }
  }
  const unseen = listed.size ? [...listed] : undefined
  const same = JSON.stringify(unseen ?? []) === JSON.stringify(Array.isArray(fog.unseen) ? fog.unseen : [])
  return show.length || hide.length || !same ? { show, hide, unseen } : undefined
}

/** The foes to show again when the map leaves Party's view (back to By hand, or its fog taken off): every listed one still hidden. */
export const foesBack = (pins: FoePin[], fog: Pick<MapFog, 'unseen'> | undefined) => listedFoes(pins, fog?.unseen)

// ---------- switching it on and off ----------

/** Whether a map is in Party's view: the choice made and its fog on. */
export const partyView = (map: Pick<WorldMap, 'fog'> | undefined) => !!map?.fog?.on && map.fog.uncover === 'party'

/** The id of the fog shape that uncovers the whole map when the fog is on only for the lighting (src/mapLightBar.tsx). */
const LIGHT_ALL = 'light:all'

/** Whether a map's fog is in use: switched on, and not only to carry the dark (the whole map uncovered for the light, untouched since). */
export const fogInUse = (fog: MapFog | undefined) => !!fog?.on && !(fog.light?.fogForLight && fog.shapes.at(-1)?.id === LIGHT_ALL)

/**
 * The fog as Party's view starts on it: in use, kept as it is; else switched on with everything
 * covered (what the party sees is uncovered straight after, in the same write).
 */
export function partyFog(fog: MapFog | undefined): MapFog {
  if (fogInUse(fog)) return { ...fog!, uncover: 'party' }
  const out: MapFog = { ...(fog ?? { on: false, shapes: [] }), on: true, shapes: [], uncover: 'party' }
  if (out.light?.fogForLight) {
    const { fogForLight: _, ...light } = out.light
    out.light = light
  }
  return out
}

/** The fog back to By hand: what is uncovered stays, and nothing is listed as out of sight (those foes are shown again). */
export function byHandFog(fog: MapFog): MapFog {
  const { uncover: _u, unseen: _s, ...rest } = fog
  return rest
}
