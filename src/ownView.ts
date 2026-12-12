/**
 * "Each their own" (shared maps, round 4, part 2): on a map that uncovers itself where the characters
 * see (Party's view, src/mapSight.ts), each player's own screen shows only the ground their own
 * character has seen, and a foe only while their character sees it. The TV, the table screen, the GM's
 * preview and the GM's own map stay the party's view. The sums alone, with nothing to load or draw, so
 * they can be checked without a page: the GM's side (when it is worked out and written) is
 * src/partySight.ts, the live link src/cloud/liveMap.ts and src/liveMap.tsx, the phone's cover
 * src/liveMapView.tsx.
 *
 * Built soft (the owner's question 34, answer a): every device is still sent only what the party as a
 * whole has seen, exactly as Party's view does (the fog's shapes, the players' picture, the pins), and
 * phones are also told who saw what; each phone covers, on its own screen, what its own character has
 * not seen. A player who tampered with their app could see what the rest of the party saw, never more.
 *
 *  - What each has seen (`lookOwn`, worked out on the GM's device in the same write as the party's seen
 *    cells): per eye (eyesOf), the cells it has seen since the switch that are not everyone's. Everyone's:
 *    whatever was uncovered when "Each their own" was switched on, and whatever the GM uncovers by hand
 *    (handOpenIn), before or after. A hand cover (and Cover all) forgets the cells it meets for everyone,
 *    as it forgets the seen cells. So the only cells a phone ever covers are ones another character saw
 *    since the switch and its own did not. Kept compact in MapFog.own: rows of runs in the map's cells
 *    (latticeOf), with the fingerprint of those cells (`latticeKey`: other cells count for nothing).
 *  - To the phones (`ownMessage`, `ownParts`, `readOwnPart`, `gatherOwn`): the cells' shape, each eye's
 *    cells (only eyes players get, only cells the party has uncovered), and for each foe players get,
 *    which of those eyes see it now. Never a user id, a hidden token, a foe out of sight or covered ground.
 *  - On a player's phone (`eyesOfPlayer`, `coverOf`, `forPhone`): their own eyes are the player
 *    characters' tokens of characters they play themselves (never one only lent to them); with none on
 *    the map nothing is covered (question 35, answer a); otherwise every cell some other eye saw and none
 *    of theirs did is covered, and nothing standing on it is drawn but the other characters' tokens and
 *    allies (question 36, answer a) and the table's own marks.
 */
import type { FogShape, MapFog, MapHexes, OwnSeen, Pin } from './db'
import { hexAt, hexCorners } from './hexGrid'
import { cellsOf, handOpenIn, isSeen, seenCells, seenShapes, type Lattice } from './mapSight'
import { inParts, PART_MOST } from './tableMarks'

type XY = [number, number]

/** One eye of the party and what it sees (a picture point, x right and y down), as the sight kept on the GM's device gives it (src/sightNow.ts). */
export interface EyeSight {
  id: string
  sees: (x: number, y: number) => boolean
}

/** Cells as they are kept and travel: runs along rows, [row, first column, last column, ...], by row and then column. */
export type Runs = number[]

/**
 * A map's cells as a phone needs them to draw and look up (latticeOf, src/mapSight.ts): squares from
 * (ox, oy) `step` wide, or the map's hexes; the columns and rows from c0 to c1 and r0 to r1; the map's
 * height (map points count up from its bottom). Never anything the players' map doesn't show already.
 */
export type OwnLattice =
  | { k: 'g'; ox: number; oy: number; step: number; c0: number; c1: number; r0: number; r1: number; h: number }
  | { k: 'h'; size: number; x: number; y: number; pointy: boolean; c0: number; c1: number; r0: number; r1: number; h: number }

/** The most cells a lattice may have on a phone (latticeOf keeps a map to 160,000). */
export const MOST_LATTICE = 200_000
/** The most eyes a message carries, the most foes, and the most run numbers in all. */
export const MOST_EYES = 60
export const MOST_FOES = 400
export const MOST_NUMBERS = 600_000
/** The most parts one message comes in. */
export const MOST_PARTS = 64
/** An id of a sensible length (pin ids, a message's id). */
const ID_MAX = 80
/** The most run numbers one item of a message holds (a big eye's cells go in several). */
const CHUNK = 12_000
const BIG = 1e7

const parts = (k: string) => k.split(',').map(Number) as XY
const word = (x: unknown, max = ID_MAX) => (typeof x === 'string' && x.length > 0 && x.length <= max ? x : '')
const finite = (x: unknown, most = BIG): x is number => typeof x === 'number' && Number.isFinite(x) && Math.abs(x) <= most
const whole = (x: unknown, most = BIG): x is number => typeof x === 'number' && Number.isInteger(x) && Math.abs(x) <= most

// ---------- the cells ----------

/** The lattice's shape as phones get it (and the fingerprint the GM's device keeps with the cells). */
export function latticeOut(L: Lattice): OwnLattice {
  if (L.kind === 'grid') return { k: 'g', ox: L.ox, oy: L.oy, step: L.step, c0: L.c0, c1: L.c1, r0: L.r0, r1: L.r1, h: L.height }
  let [c0, c1, r0, r1] = [Infinity, -Infinity, Infinity, -Infinity]
  for (const k of L.cells.keys()) {
    const [c, r] = parts(k)
    c0 = Math.min(c0, c)
    c1 = Math.max(c1, c)
    r0 = Math.min(r0, r)
    r1 = Math.max(r1, r)
  }
  if (!L.cells.size) [c0, c1, r0, r1] = [0, 0, 0, 0]
  return { k: 'h', size: L.hexes.size, x: L.hexes.x, y: L.hexes.y, pointy: !!L.hexes.pointy, c0, c1, r0, r1, h: L.height }
}

/** The fingerprint of a map's cells: cells kept for other cells (the squares moved, the map resized) count for nothing. */
export const latticeKey = (L: Lattice) => JSON.stringify(latticeOut(L))

/** How many cells a lattice has, from c0 to c1 by r0 to r1. */
const span = (lat: Pick<OwnLattice, 'c0' | 'c1' | 'r0' | 'r1'>) => (lat.c1 - lat.c0 + 1) * (lat.r1 - lat.r0 + 1)

/** Cells as runs along their rows. */
export function toRuns(cells: Iterable<string>): Runs {
  const rows = new Map<number, number[]>()
  for (const k of cells) {
    const [c, r] = parts(k)
    if (!Number.isInteger(c) || !Number.isInteger(r)) continue
    const row = rows.get(r)
    if (row) row.push(c)
    else rows.set(r, [c])
  }
  const out: Runs = []
  for (const r of [...rows.keys()].sort((a, b) => a - b)) {
    const cols = [...new Set(rows.get(r))].sort((a, b) => a - b)
    for (let i = 0; i < cols.length; ) {
      let j = i
      while (j + 1 < cols.length && cols[j + 1] === cols[j] + 1) j++
      out.push(r, cols[i], cols[j])
      i = j + 1
    }
  }
  return out
}

/** How much more may be read: run numbers, and the cells those runs hold. */
export interface Budget {
  numbers: number
  cells: number
}
/** What one message (or the fog's own record) may hold at most: MOST_NUMBERS run numbers, and so many cells in all, every eye together. */
export const fullBudget = (): Budget => ({ numbers: MOST_NUMBERS, cells: 8 * MOST_LATTICE })

/**
 * Runs as they were kept or arrived, read with care: whole numbers in threes, each run inside the
 * lattice (a run past its edge is cut to it, one wholly outside goes), while `budget` lasts (what is
 * read is taken off it). Anything else is left out.
 */
function runsIn(v: unknown, lat: Pick<OwnLattice, 'c0' | 'c1' | 'r0' | 'r1'>, budget: Budget): Runs {
  if (!Array.isArray(v)) return []
  const out: Runs = []
  for (let i = 0; i + 2 < v.length && budget.numbers >= 3; i += 3) {
    const [r, a, b] = [v[i], v[i + 1], v[i + 2]]
    if (!whole(r) || !whole(a) || !whole(b) || b < a || r < lat.r0 || r > lat.r1 || b < lat.c0 || a > lat.c1) continue
    const [from, to] = [Math.max(a, lat.c0), Math.min(b, lat.c1)]
    if (to - from + 1 > budget.cells) break
    out.push(r, from, to)
    budget.numbers -= 3
    budget.cells -= to - from + 1
  }
  return out
}

/** The cells of runs (already read with care), as keys. */
export function fromRuns(runs: readonly number[]): Set<string> {
  const out = new Set<string>()
  for (let i = 0; i + 2 < runs.length; i += 3) for (let c = runs[i + 1]; c <= runs[i + 2]; c++) out.add(`${c},${runs[i]}`)
  return out
}

/** What each eye has seen as the fog keeps it (MapFog.own), read with care: nothing when it was kept for other cells. */
export function ownOf(own: unknown, L: Lattice): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>()
  if (!own || typeof own !== 'object' || Array.isArray(own)) return out
  const o = own as { lattice?: unknown; eyes?: unknown }
  const lat = latticeOut(L)
  if (o.lattice !== JSON.stringify(lat) || !o.eyes || typeof o.eyes !== 'object' || Array.isArray(o.eyes)) return out
  const budget = fullBudget()
  for (const [id, runs] of Object.entries(o.eyes as Record<string, unknown>).slice(0, MOST_EYES)) {
    if (!word(id)) continue
    const cells = fromRuns(runsIn(runs, lat, budget))
    if (cells.size) out.set(id, cells)
  }
  return out
}

/** What each eye has seen, as the fog keeps it: eyes in order, none with nothing; nothing at all is undefined. */
export function ownOut(own: ReadonlyMap<string, ReadonlySet<string>>, L: Lattice): OwnSeen | undefined {
  const eyes: Record<string, number[]> = {}
  for (const id of [...own.keys()].sort()) {
    const cells = own.get(id)!
    if (cells.size) eyes[id] = toRuns(cells)
  }
  return Object.keys(eyes).length ? { lattice: latticeKey(L), eyes } : undefined
}

// ---------- what each has seen, on the GM's device ----------

/**
 * The fog once the party has looked, in "Each their own": the seen cells (as nextSeen, src/mapSight.ts)
 * and what each eye has seen of its own, from one look at each cell by each eye (never the sight
 * worked out twice: `each` holds each eye's own test, from the views kept on the GM's device).
 *
 * With `cells` (what the party sees may have changed): a cell no one had seen that eyes see now is new
 * for the party (a seen cell) and each of those eyes' own; a cell some character saw since the switch
 * that an eye sees now becomes that eye's too. Always: an eye that is gone (or no longer an eye) is
 * forgotten, and so is every cell the party's seen cells no longer hold (a hand cover, Cover all) or
 * the GM's own shapes uncover (everyone's). `shapes`: the fog's new list when its seen cells changed.
 * `changed`: whether what each has seen is not what the fog keeps (then `own` is written, undefined
 * meaning none).
 */
export function lookOwn(fog: Pick<MapFog, 'shapes' | 'own'>, L: Lattice, each: readonly EyeSight[], cells: boolean): { shapes: FogShape[] | undefined; own: OwnSeen | undefined; changed: boolean } {
  const had = ownOf(fog.own, L)
  const own = new Map(each.map((e) => [e.id, new Set(had.get(e.id) ?? [])] as const))
  const seen0 = seenCells(fog.shapes, L)
  let shapes: FogShape[] | undefined
  if (cells && each.length) {
    // (what some character has seen since the switch and not everyone: whose else may see it now)
    const theirs = new Set<string>()
    for (const s of own.values()) for (const k of s) theirs.add(k)
    const seen = new Set(seen0)
    let more = false
    for (const { key, x, y } of cellsOf(L)) {
      if (seen0.has(key)) {
        if (!theirs.has(key)) continue
        for (const e of each) {
          const mine = own.get(e.id)!
          if (!mine.has(key) && e.sees(x, y)) mine.add(key)
        }
        continue
      }
      let any = false
      for (const e of each)
        if (e.sees(x, y)) {
          own.get(e.id)!.add(key)
          any = true
        }
      if (any) {
        seen.add(key)
        more = true
      }
    }
    if (more) {
      const party = (x: number, y: number) => each.some((e) => e.sees(x, y))
      const next = [...fog.shapes.filter((s) => !isSeen(s.id)), ...seenShapes(seen, L, party)]
      // (whole squares: a new quarter whose square's middle isn't seen may add nothing)
      if (!(next.length === fog.shapes.length && next.every((s, i) => s.id === fog.shapes[i].id))) shapes = next
    }
    // Whole squares (past MOST_RECTS rectangles): a square is uncovered whole when its own middle is
    // seen, quarters no eye saw the middle of included; those are the eyes' that see the square's middle.
    if (shapes && L.kind === 'grid' && L.half) {
      const owned = new Set<string>()
      for (const s of own.values()) for (const k of s) owned.add(k)
      for (const k of seenCells(shapes, L)) {
        if (seen0.has(k) || owned.has(k)) continue
        const [c, r] = parts(k)
        const [x, y] = [L.ox + (2 * Math.floor(c / 2) + 1) * L.step, L.oy + (2 * Math.floor(r / 2) + 1) * L.step]
        for (const e of each) if (e.sees(x, y)) own.get(e.id)!.add(k)
      }
    }
  }
  // Only what the party's seen cells hold, and nothing the GM's own shapes uncover (everyone's).
  const kept = shapes ? seenCells(shapes, L) : seen0
  const all = new Set<string>()
  for (const s of own.values()) for (const k of s) all.add(k)
  const hand = handOpenIn(shapes ?? fog.shapes, L, all)
  for (const s of own.values()) for (const k of s) if (!kept.has(k) || hand.has(k)) s.delete(k)
  const out = ownOut(own, L)
  return { shapes, own: out, changed: JSON.stringify(out ?? null) !== JSON.stringify(fog.own ?? null) }
}

// ---------- to the phones ----------

/** A pin as it goes to players (LivePin, src/cloud/livePins.ts), as far as the message needs it. */
export interface SentPin {
  id: string
  kind: string
  position?: XY
  points?: XY[]
  party?: boolean
  entityId?: string
  token?: { side?: unknown; size?: unknown; movers?: unknown }
}

/** A player character's token players get (an eye, as the GM's device counts eyes: eyesOf). */
const isEyePin = (p: SentPin) => p.kind === 'point' && !!p.position && p.token?.side === 'pc'
/** A foe's token players get. */
const isFoePin = (p: SentPin) => p.kind === 'point' && !!p.position && !!p.token && p.token.side !== 'pc' && p.token.side !== 'ally'

/** What a phone is told about the map shown, in "Each their own": the cells' shape, each eye's cells, and the eyes that see each foe now. */
export interface OwnOut {
  lat: OwnLattice
  eyes: [string, Runs][]
  foes: [string, string[]][]
}

/**
 * What players' phones are told (built on the GM's device as it sends, from the map as it is now):
 * `sent` is exactly the pins players get on the live link (pinsForPlayers), so every id in it is the id
 * of a pin they already have: its player characters' tokens (eyes) with the cells each has seen, only
 * those the party has uncovered (the seen cells; never covered ground); and its foes, each with those
 * eyes that see it now (`seeNow`: the sight kept on the GM's device). Nothing else of the fog, the
 * pins or the players. Undefined for a map not in "Each their own".
 */
export function ownMessage(
  fog: Pick<MapFog, 'on' | 'shapes' | 'own' | 'uncover'> | undefined,
  L: Lattice,
  sent: readonly SentPin[],
  seeNow?: { each?: readonly EyeSight[]; spots: (p: { position: XY; token?: Pin['token'] }) => XY[] },
): OwnOut | undefined {
  if (!fog?.on || fog.uncover !== 'own') return undefined
  const party = seenCells(fog.shapes, L)
  const own = ownOf(fog.own, L)
  const eyesOut = sent.filter(isEyePin).slice(0, MOST_EYES)
  const ids = new Set(eyesOut.map((p) => p.id))
  const eyes = eyesOut.map((p): [string, Runs] => [p.id, toRuns([...(own.get(p.id) ?? [])].filter((k) => party.has(k)))])
  const each = (seeNow?.each ?? []).filter((e) => ids.has(e.id))
  const foes = sent
    .filter(isFoePin)
    .slice(0, MOST_FOES)
    .map((p): [string, string[]] => {
      // (only the token's size is read: tokenSpots)
      const spots = seeNow ? seeNow.spots({ position: p.position!, token: p.token as Pin['token'] }) : []
      return [p.id, each.filter((e) => spots.some(([x, y]) => e.sees(x, y))).map((e) => e.id)]
    })
  return { lat: latticeOut(L), eyes, foes }
}

/** One part of the message as it goes (and arrives): which message, which part of how many, for which picture and showing. */
export interface OwnPart {
  id: string
  part: number
  of: number
  asset: string
  show: string
  /** The map left "Each their own" (or the showing stopped): no cover. */
  off?: true
  lat?: OwnLattice
  eyes: [string, Runs][]
  foes: [string, string[]][]
}

/**
 * The message in parts of about `most` characters of JSON each (inParts, as the drawings' catch-up
 * goes): each part names the message, its place and the count, the picture and the showing, and the
 * cells' shape; an eye's cells too many for one part go in pieces. `off` when there is nothing.
 */
export function ownParts(out: OwnOut | undefined, head: { id: string; asset: string; show: string }, most = PART_MOST): OwnPart[] {
  if (!out) return [{ ...head, part: 0, of: 1, off: true, eyes: [], foes: [] }]
  type Item = ['e', string, Runs] | ['f', string, string[]]
  const items: Item[] = []
  for (const [id, runs] of out.eyes) {
    if (!runs.length) items.push(['e', id, []])
    for (let i = 0; i < runs.length; i += CHUNK) items.push(['e', id, runs.slice(i, i + CHUNK)])
  }
  for (const [id, by] of out.foes) items.push(['f', id, by])
  const chunks = inParts(items, Math.max(1000, most - 400)).slice(0, MOST_PARTS)
  return chunks.map((chunk, part) => ({
    ...head,
    part,
    of: chunks.length,
    lat: out.lat,
    eyes: chunk.flatMap((x) => (x[0] === 'e' ? [[x[1], x[2]] as [string, Runs]] : [])),
    foes: chunk.flatMap((x) => (x[0] === 'f' ? [[x[1], x[2]] as [string, string[]]] : [])),
  }))
}

/** How soon after a change what each has seen goes out, and the least time between two sends (so a few times a second at most). */
export const OWN_SOON = 250
export const OWN_EVERY = 400

/**
 * Sends what each has seen as it changes (the GM's app keeping the map live): only the latest, OWN_SOON
 * after a change and at least OWN_EVERY after the last send, each time in parts (ownParts) under a new
 * id. `set` gives the latest (`key`: its text, to tell a change), `again` sends it once more (a player's
 * app asked for the map; `off` too: "off" also when nothing else was said here). "Off" otherwise goes
 * only after something else was said, and once more at `stop` (the showing ended or moved on).
 */
export function ownSender(send: (part: OwnPart) => Promise<unknown>, newId: () => string, soon = OWN_SOON, every = OWN_EVERY) {
  let want: { out: OwnOut | undefined; key: string; head: { asset: string; show: string } } | undefined
  let sent: string | undefined
  let at = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  let force = false
  let stopped = false
  const keyOf = (w: NonNullable<typeof want>) => `${w.head.asset}|${w.head.show}|${w.key}`
  const go = async (w: NonNullable<typeof want>) => {
    sent = keyOf(w)
    at = Date.now()
    for (const part of ownParts(w.out, { id: newId(), ...w.head })) await send(part)
  }
  const run = () => {
    timer = undefined
    const w = want
    const again = force
    force = false
    if (stopped || !w || (!again && keyOf(w) === sent)) return
    // ("off" first only when asked: an app that never heard anything has nothing to take off)
    if (!w.out && sent === undefined && !again) return
    void go(w)
  }
  const plan = () => {
    if (timer || stopped) return
    timer = setTimeout(run, Math.max(soon, at + every - Date.now()))
  }
  return {
    set(out: OwnOut | undefined, key: string, head: { asset: string; show: string }) {
      want = { out, key: out ? key : 'off', head }
      if (keyOf(want) !== sent) plan()
    },
    again(off: boolean) {
      if (!want || (!want.out && !off && sent === undefined)) return
      force = true
      plan()
    },
    stop() {
      clearTimeout(timer)
      stopped = true
      const w = want
      if (w && sent !== undefined && !sent.endsWith('|off')) void Promise.resolve(send(ownParts(undefined, { id: newId(), ...w.head })[0]))
    },
  }
}

/** The cells' shape as it arrived: one of the two kinds, finite numbers of a sensible size, not too many cells. */
export function readLattice(v: unknown): OwnLattice | undefined {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined
  const o = v as Record<string, unknown>
  const { c0, c1, r0, r1, h } = o
  if (!whole(c0, 1e6) || !whole(c1, 1e6) || !whole(r0, 1e6) || !whole(r1, 1e6) || c1 < c0 || r1 < r0 || !finite(h) || h <= 0) return undefined
  if (span({ c0, c1, r0, r1 }) > MOST_LATTICE) return undefined
  if (o.k === 'g') {
    const { ox, oy, step } = o
    if (!finite(ox, 1e6) || !finite(oy, 1e6) || !finite(step, 1e6) || step <= 0) return undefined
    return { k: 'g', ox, oy, step, c0, c1, r0, r1, h }
  }
  if (o.k === 'h') {
    const { size, x, y } = o
    if (!finite(size, 1e5) || size < 3 || !finite(x, 1e6) || !finite(y, 1e6)) return undefined
    return { k: 'h', size, x, y, pointy: o.pointy === true, c0, c1, r0, r1, h }
  }
  return undefined
}

/**
 * Whether the cells' shape fits the picture this phone draws (`size`: its height and width in map
 * units): the same height, and the cells' box no more than a cell past any edge (as latticeOf makes
 * it); else nothing it says is drawn.
 */
export function latticeFits(lat: OwnLattice, [h, w]: [number, number]): boolean {
  if (!(Math.abs(lat.h - h) < 1)) return false
  if (lat.k === 'g') {
    const [x0, x1] = [lat.ox + lat.c0 * lat.step, lat.ox + (lat.c1 + 1) * lat.step]
    const [y0, y1] = [lat.oy + lat.r0 * lat.step, lat.oy + (lat.r1 + 1) * lat.step]
    const e = lat.step + 1e-6
    return lat.step <= Math.max(w, h) && x0 >= -e && y0 >= -e && x1 <= w + e && y1 <= h + e
  }
  return lat.size <= Math.max(w, h) && Math.abs(lat.x) <= w + 2 * lat.size && Math.abs(lat.y) <= h + 2 * lat.size
}

/**
 * A part as it arrived (from the GM's room only, and still not taken on trust): ids and words of a
 * sensible length, its place among a sensible number of parts, the cells' shape (readLattice), at most
 * MOST_EYES eyes with runs inside it (at most MOST_NUMBERS numbers in all), at most MOST_FOES foes each
 * with at most MOST_EYES eye ids. Anything else is left out; nothing it says is trusted to be short.
 */
export function readOwnPart(p: unknown): OwnPart | undefined {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return undefined
  const o = p as Record<string, unknown>
  const id = word(o.id)
  const asset = word(o.asset)
  const show = word(o.show)
  const { part, of } = o
  if (!id || !asset || !show || !whole(part) || !whole(of) || of < 1 || of > MOST_PARTS || part < 0 || part >= of) return undefined
  if (o.off === true) return { id, part: 0, of: 1, asset, show, off: true, eyes: [], foes: [] }
  const lat = readLattice(o.lat)
  if (!lat) return undefined
  const budget = fullBudget()
  const eyes = (Array.isArray(o.eyes) ? o.eyes.slice(0, MOST_EYES) : []).flatMap((x): [string, Runs][] => {
    if (!Array.isArray(x) || x.length !== 2 || !word(x[0])) return []
    return [[x[0] as string, runsIn(x[1], lat, budget)]]
  })
  const foes = (Array.isArray(o.foes) ? o.foes.slice(0, MOST_FOES) : []).flatMap((x): [string, string[]][] => {
    if (!Array.isArray(x) || x.length !== 2 || !word(x[0]) || !Array.isArray(x[1])) return []
    return [[x[0] as string, [...new Set((x[1] as unknown[]).slice(0, MOST_EYES).map((e) => word(e)).filter(Boolean))]]]
  })
  return { id, part, of, asset, show, lat, eyes, foes }
}

/** A whole message as a phone keeps it: for which picture and showing, the cells' shape, each eye's runs, and the eyes that see each foe now. */
export interface OwnHeard {
  asset: string
  show: string
  lat: OwnLattice
  eyes: Map<string, Runs>
  foes: Map<string, string[]>
}

/**
 * The parts of one message put together, once every one of them is in (else undefined): 'off' for a
 * map that left "Each their own". Parts that disagree (another picture, showing or shape of cells) or
 * are more than it says make nothing; at most MOST_EYES eyes, MOST_FOES foes and MOST_NUMBERS run
 * numbers in all, whatever the parts say.
 */
export function gatherOwn(list: readonly OwnPart[]): OwnHeard | 'off' | undefined {
  const first = list[0]
  if (!first) return undefined
  if (first.off) return list.length === 1 ? 'off' : undefined
  const byPart = new Map(list.map((x) => [x.part, x]))
  if (list.length !== first.of || byPart.size !== first.of) return undefined
  const lat = JSON.stringify(first.lat)
  if (list.some((x) => x.id !== first.id || x.of !== first.of || x.asset !== first.asset || x.show !== first.show || x.off || JSON.stringify(x.lat) !== lat)) return undefined
  const eyes = new Map<string, Runs>()
  const foes = new Map<string, string[]>()
  const budget = fullBudget()
  for (let i = 0; i < first.of; i++) {
    const x = byPart.get(i)!
    for (const [id, runs] of x.eyes) {
      const had = eyes.get(id)
      if (!had && eyes.size >= MOST_EYES) continue
      const take = runsIn(runs, first.lat!, budget)
      eyes.set(id, had ? had.concat(take) : take)
    }
    for (const [id, by] of x.foes) if (foes.size < MOST_FOES && !foes.has(id)) foes.set(id, by)
  }
  return { asset: first.asset, show: first.show, lat: first.lat!, eyes, foes }
}

// ---------- on a player's phone ----------

/** A page's GM id, from its id on this device (as gmIdOf in src/cloud/table.ts). */
const gmId = (id: string) => id.replace(/@m[0-9a-f]{8}$/, '')

/** Who a phone is for: its player's user id, and the pages (by the GM's id) of the characters they play themselves (approved claims). */
export interface PhoneOf {
  uid?: string
  plays: ReadonlySet<string>
}

/** The characters a player plays themselves, by the GM's page id: their approved claims (as the roster's `plays`, src/cloud/table.ts). */
export function playsOf(shared: { claims?: { entityId: string; userId: string; approved?: boolean }[] } | undefined, uid: string | undefined): Set<string> {
  return new Set(uid ? (shared?.claims ?? []).filter((c) => c.userId === uid && c.approved !== false).map((c) => gmId(c.entityId)) : [])
}

/**
 * A player's own eyes on the map, by the GM's pin id: the player characters' tokens of characters they
 * play themselves, by their page (as lookOf in src/tableMarks.ts names a player's colour), never a
 * token only lent to them. The one place that says so (tokens lent to them would be one more test here).
 */
export function eyesOfPlayer(pins: readonly SentPin[], who: PhoneOf): string[] {
  return pins.filter((p) => isEyePin(p) && !!p.entityId && who.plays.has(gmId(p.entityId))).map((p) => gmId(p.id))
}

/** Where a map point [y up from the bottom, x] is among the cells: its index, or -1 off them. */
export function cellIndex(lat: OwnLattice, [y, x]: XY): number {
  const py = lat.h - y
  let c: number
  let r: number
  if (lat.k === 'g') {
    c = Math.floor((x - lat.ox) / lat.step)
    r = Math.floor((py - lat.oy) / lat.step)
  } else {
    const hex = hexAt(hexesOf(lat), [x, py])
    c = hex.col
    r = hex.row
  }
  if (!(c >= lat.c0 && c <= lat.c1 && r >= lat.r0 && r <= lat.r1)) return -1
  return (r - lat.r0) * (lat.c1 - lat.c0 + 1) + (c - lat.c0)
}

/** A hex lattice's hexes, as the hex sums take them. */
export const hexesOf = (lat: Extract<OwnLattice, { k: 'h' }>): MapHexes => ({ size: lat.size, x: lat.x, y: lat.y, pointy: lat.pointy, lines: false, numbers: false })

/**
 * The cells this phone covers, one byte a cell from (c0, r0) along each row (1: covered): every cell
 * some other eye saw that none of `mine` did. Undefined when nothing is covered, and always when the
 * player has no eye of their own on the map (`mine` empty: they see what the party has seen).
 */
export function coverOf(heard: Pick<OwnHeard, 'lat' | 'eyes'>, mine: ReadonlySet<string>): Uint8Array | undefined {
  if (!mine.size) return undefined
  const { lat } = heard
  const cols = lat.c1 - lat.c0 + 1
  const mask = new Uint8Array(span(lat))
  let any = false
  // (2: one of mine saw it, which no one else's can undo; 1: only others saw it)
  for (const [id, runs] of heard.eyes) {
    const v = mine.has(id) ? 2 : 1
    for (let i = 0; i + 2 < runs.length; i += 3) {
      const row = (runs[i] - lat.r0) * cols - lat.c0
      for (let c = runs[i + 1]; c <= runs[i + 2]; c++) if (v === 2 || mask[row + c] === 0) mask[row + c] = v
    }
  }
  for (let i = 0; i < mask.length; i++) {
    mask[i] = mask[i] === 1 ? 1 : 0
    any ||= mask[i] === 1
  }
  return any ? mask : undefined
}

/** The cover a phone draws: the cells' shape and which are covered. */
export interface Cover {
  lat: OwnLattice
  mask: Uint8Array
}

/** Whether a map point is under a phone's cover. */
export const coveredAt = (cover: Cover | undefined, at: XY) => {
  if (!cover) return false
  const i = cellIndex(cover.lat, at)
  return i >= 0 && cover.mask[i] === 1
}

/** A phone's cover (coverOf), from what it heard and the player's own eyes on the map (eyesOfPlayer): none when nothing is covered. */
export function coverFor(heard: Pick<OwnHeard, 'lat' | 'eyes'> | undefined, mine: readonly string[]): Cover | undefined {
  if (!heard || !mine.length) return undefined
  const mask = coverOf(heard, new Set(mine))
  return mask ? { lat: heard.lat, mask } : undefined
}

/**
 * What a player's own phone draws, in "Each their own" (`heard`, as the GM's app last said: none, the
 * party's view): with no eye of their own on the map (`mine` empty), everything (question 35a).
 * Otherwise, under the cover (coverFor) nothing but: every player character's token and every ally,
 * wherever they stand (question 36a), the party marker, and any token this player may move (lent to
 * them); each foe only while one of their own eyes sees it now (one the GM's app hasn't said anything
 * about yet stays off, covered or not); any other pin only when its spot isn't covered (a region or a
 * line while any of its points isn't), and a door's badge only when one side of it isn't.
 */
export function seenOnPhone<P extends SentPin, D extends { at: XY }>(heard: OwnHeard | undefined, pins: P[], doors: D[], mine: readonly string[], cover: Cover | undefined, uid?: string): { pins: P[]; doors: D[] } {
  if (!heard || !mine.length) return { pins, doors }
  const ours = new Set(mine)
  const under = (at: XY) => coveredAt(cover, at)
  const kept = pins.filter((p) => {
    if (p.token && p.kind === 'point') {
      const side = p.token.side
      if (side === 'pc' || side === 'ally') return true
      if (uid && Array.isArray(p.token.movers) && p.token.movers.includes(uid)) return true
      return !!heard.foes.get(gmId(p.id))?.some((e) => ours.has(e))
    }
    if (p.party) return true
    if (p.position) return !under(p.position)
    return !p.points?.length || !p.points.every(under)
  })
  if (!cover) return { pins: kept, doors }
  // (a badge sits on its wall, between two cells: kept while either side of it isn't covered)
  const d = heard.lat.k === 'g' ? heard.lat.step * 0.2 : heard.lat.size * 0.1
  const sides: XY[] = [
    [d, 0],
    [-d, 0],
    [0, d],
    [0, -d],
  ]
  return { pins: kept, doors: doors.filter((x) => !sides.every(([dy, dx]) => under([x.at[0] + dy, x.at[1] + dx]))) }
}

/** All of a phone's sums at once (eyesOfPlayer, coverFor, seenOnPhone), for the tests: what it covers and draws. */
export function forPhone<P extends SentPin, D extends { at: XY }>(heard: OwnHeard | undefined, pins: P[], doors: D[], who: PhoneOf): { pins: P[]; doors: D[]; cover?: Cover; mine: string[] } {
  const mine = heard ? eyesOfPlayer(pins, who) : []
  const cover = coverFor(heard, mine)
  return { ...seenOnPhone(heard, pins, doors, mine, cover, who.uid), cover, mine }
}

/** Where a phone's cover is laid, as map points [[south, west], [north, east]]: round the cells from (c0, r0) to (c1, r1). */
export function coverBounds(lat: OwnLattice, width: number): [XY, XY] {
  if (lat.k === 'g') {
    const [x0, y0] = [lat.ox + lat.c0 * lat.step, lat.oy + lat.r0 * lat.step]
    const [x1, y1] = [lat.ox + (lat.c1 + 1) * lat.step, lat.oy + (lat.r1 + 1) * lat.step]
    return [
      [lat.h - y1, x0],
      [lat.h - y0, x1],
    ]
  }
  return [
    [0, 0],
    [lat.h, width],
  ]
}

/** A covered hex's six corners, in picture pixels (a phone fills them, all in one path). */
export const coveredHexes = (lat: Extract<OwnLattice, { k: 'h' }>, mask: Uint8Array): XY[][] => {
  const cols = lat.c1 - lat.c0 + 1
  const out: XY[][] = []
  for (let i = 0; i < mask.length; i++) if (mask[i] === 1) out.push(hexCorners(hexesOf(lat), { col: lat.c0 + (i % cols), row: lat.r0 + Math.floor(i / cols) }))
  return out
}
