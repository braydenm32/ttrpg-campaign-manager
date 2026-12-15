/**
 * Where everything on a coat of arms goes, for the shield it is on: the field's parts, each
 * ordinary's shape and every charge's spot and size. All sums, no drawing (`draw.ts` draws the plan).
 *
 * A charge is sized by the room it has: the part of the shield left to its group is a polygon, and
 * the charges of a group share the largest size that keeps every one of them clear of its edges.
 */
import { artOf, canCross, slimOf } from './charges'
import { add, bbox, clearance, clipToward, dist, inside, meet, mul, roundAbout, shrunk, spanAt, type Poly, type Pt } from './geometry'
import { EDGES, isOrdinary, type Arms, type Edge, type EdgeKind, type Field, type Line, type Main, type Paint, type Small } from './model'
import { SHIELD, type Shield } from './shields'

export interface Spot {
  x: number
  y: number
  size: number
  /** Degrees, clockwise. */
  turn?: number
}

export type Item =
  | { kind: 'shape'; polys: Poly[]; paint: Paint }
  | { kind: 'bordure'; width: number; paint: Paint }
  | { kind: 'charges'; what: string; posture?: string; sinister?: boolean; paint: Paint; spots: Spot[] }

export interface Plan {
  shield: Shield
  /** The field: one of its two tinctures all over (0 the first, 1 the second), the other in `parts`. */
  field: { whole: 0 | 1; parts: Poly[] }
  /** Drawn in this order. */
  items: Item[]
}

const SQ = Math.SQRT1_2
const FAR = 160

/** A line between two points in one of the lines of partition, as points from the first to the last. */
export function edge(a: Pt, b: Pt, line: Line | undefined, flip = false): Pt[] {
  if (!line || line === 'plain') return [a, b]
  const len = dist(a, b)
  const u: Pt = [(b[0] - a[0]) / len, (b[1] - a[1]) / len]
  const n: Pt = flip ? [u[1], -u[0]] : [-u[1], u[0]]
  const p = (s: number, off: number): Pt => [a[0] + u[0] * (s + len / 2) + n[0] * off, a[1] + u[1] * (s + len / 2) + n[1] * off]
  const out: Pt[] = [a]
  const half = len / 2
  if (line === 'wavy') {
    const wave = 13
    for (let s = -half; s <= half; s += wave / 10) out.push(p(s, 2.4 * Math.sin((2 * Math.PI * s) / wave)))
  } else if (line === 'engrailed') {
    const wave = 9.5
    for (let s = -half; s <= half; s += wave / 8) out.push(p(s, 3.4 * Math.abs(Math.sin((Math.PI * s) / wave)) - 1.7))
  } else {
    const step = line === 'embattled' ? 6.5 : 4.5
    const deep = line === 'embattled' ? 2.6 : 2.4
    const first = Math.ceil(-half / step)
    for (let k = first; k * step <= half; k++) {
      const up = ((k % 2) + 2) % 2 === 0 ? deep : -deep
      if (line === 'embattled') {
        out.push(p(k * step, -up), p(k * step, up))
      } else out.push(p(k * step, up))
    }
  }
  out.push(b)
  return out
}

const below = (poly: Poly, y: number) => clipToward(poly, [0, y], [1, y], [0, y + 1])
const above = (poly: Poly, y: number) => clipToward(poly, [0, y], [1, y], [0, y - 1])
const leftOf = (poly: Poly, x: number) => clipToward(poly, [x, 0], [x, 1], [x - 1, 0])
const rightOf = (poly: Poly, x: number) => clipToward(poly, [x, 0], [x, 1], [x + 1, 0])

/** A long band through `c` along `u` (a unit direction), from `lo` to `hi` across it, its long edges in a line of partition. */
function band(c: Pt, u: Pt, lo: number, hi: number, line?: Line): Poly {
  const n: Pt = [-u[1], u[0]]
  const at = (along: number, across: number): Pt => [c[0] + u[0] * along + n[0] * across, c[1] + u[1] * along + n[1] * across]
  return [...edge(at(-FAR, lo), at(FAR, lo), line, true), ...edge(at(FAR, hi), at(-FAR, hi), line, true)]
}

/** A cross of four arms through `c`, each `h` to either side of its middle line; `turned` makes it a saltire. */
function crossShape(c: Pt, h: number, turned: boolean): Poly {
  const out: Poly = []
  for (let k = 0; k < 4; k++) {
    const a = ((turned ? 45 : 0) + k * 90) * (Math.PI / 180)
    const u: Pt = [Math.sin(a), -Math.cos(a)]
    const n: Pt = [-u[1], u[0]]
    // The inner corner before this arm, then the arm's two far corners.
    out.push(add(c, add(mul(u, h), mul(n, -h))), add(c, add(mul(u, FAR), mul(n, -h))), add(c, add(mul(u, FAR), mul(n, h))))
  }
  return out
}

/** The field's parts for its second tincture, or its first when `whole` says the first is laid all over. */
function fieldParts(f: Field, sh: Shield): Plan['field'] {
  const c = sh.c
  const L = -FAR
  const R = FAR + 100
  const T = -FAR
  const B = FAR + sh.h
  if (f.kind === 'per') {
    switch (f.division) {
      case 'pale':
        return { whole: 1, parts: [[[L, T], ...edge([50, T], [50, B], f.line), [L, B]]] }
      case 'fess':
        return { whole: 1, parts: [[[L, T], [R, T], ...edge([R, c[1]], [L, c[1]], f.line)]] }
      case 'bend':
        return { whole: 1, parts: [[[c[0] + FAR, c[1] - FAR], ...edge([c[0] + FAR, c[1] + FAR], [c[0] - FAR, c[1] - FAR], f.line)]] }
      case 'bend-sinister':
        return { whole: 1, parts: [[[c[0] - FAR, c[1] - FAR], ...edge([c[0] + FAR, c[1] - FAR], [c[0] - FAR, c[1] + FAR], f.line)]] }
      case 'chevron': {
        const top: Pt = [50, c[1] - 12]
        return { whole: 0, parts: [[...edge([50 - FAR, top[1] + FAR], top, f.line), ...edge(top, [50 + FAR, top[1] + FAR], f.line).slice(1)]] }
      }
      case 'saltire':
        return { whole: 1, parts: [[c, [c[0] - FAR, c[1] - FAR], [c[0] + FAR, c[1] - FAR]], [c, [c[0] + FAR, c[1] + FAR], [c[0] - FAR, c[1] + FAR]]] }
      default:
        return { whole: 1, parts: [[[L, T], [c[0], T], c, [L, c[1]]], [c, [R, c[1]], [R, B], [c[0], B]]] }
    }
  }
  if (f.kind === 'varied') {
    const parts: Poly[] = []
    switch (f.pattern) {
      case 'paly':
        for (let k = 0; k < 6; k += 2) parts.push([[(k * 100) / 6, T], [((k + 1) * 100) / 6, T], [((k + 1) * 100) / 6, B], [(k * 100) / 6, B]])
        break
      case 'barry': {
        const step = sh.h / 6
        for (let k = 0; k < 6; k += 2) parts.push([[L, k * step], [R, k * step], [R, (k + 1) * step], [L, (k + 1) * step]])
        break
      }
      case 'bendy':
      case 'bendy-sinister': {
        const u: Pt = f.pattern === 'bendy' ? [SQ, SQ] : [SQ, -SQ]
        // Stripes counted from the top corner the bend starts at.
        const sign = f.pattern === 'bendy' ? -1 : 1
        for (let k = -5; k < 6; k += 2) parts.push(band(c, u, sign * k * 20, sign * (k + 1) * 20))
        break
      }
      case 'chequy': {
        const s = 100 / 6
        for (let row = 0; row * s < sh.h; row++) for (let col = row % 2; col < 6; col += 2) parts.push([[col * s, row * s], [(col + 1) * s, row * s], [(col + 1) * s, (row + 1) * s], [col * s, (row + 1) * s]])
        break
      }
      case 'lozengy': {
        const w = 100 / 5
        const h = w * 1.35
        for (let row = 0; (row - 1) * h < sh.h; row++) for (let col = 0; col <= 5; col++) parts.push([[col * w, row * h - h / 2], [col * w + w / 2, row * h], [col * w, row * h + h / 2], [col * w - w / 2, row * h]])
        break
      }
      default:
        // Gyronny of eight: the wedge at the top on the left first.
        for (let k = 0; k < 8; k += 2) {
          const a = (Math.PI / 4) * (k - 1)
          const b = (Math.PI / 4) * k
          parts.push([c, [c[0] + FAR * 1.5 * Math.sin(a), c[1] - FAR * 1.5 * Math.cos(a)], [c[0] + FAR * 1.5 * Math.sin(b), c[1] - FAR * 1.5 * Math.cos(b)]])
        }
    }
    return { whole: 1, parts }
  }
  return { whole: 0, parts: [] }
}

/** A square charge's side for the room round its middle. */
const sideFor = (room: number) => room * 2 * 0.9

/**
 * Charges in rows (so many in each) in a part of the shield, all of one size: the heights of the
 * rows are tried over the part and the set-out that gives the largest charges wins.
 */
function rows(region: Poly, counts: number[], cap = 62): Spot[] {
  if (region.length < 3 || !counts.length) return []
  const bb = bbox(region)
  const h = bb.y1 - bb.y0
  const many = counts.length > 1
  // Every set-out tried, with its size and how far its middle is from where the eye looks for it (a little above the middle).
  const found: { size: number; off: number; spots: Spot[] }[] = []
  const heart = bb.y0 + h * 0.44
  const tries = 20
  for (let i = 0; i <= tries; i++) {
    for (let j = many ? 1 : 0; j <= (many ? tries : 0); j++) {
      const y0 = bb.y0 + h * (0.03 + (0.94 * i) / tries)
      const step = many ? ((h * 0.95) / (counts.length - 1)) * (j / tries) : 0
      if (y0 + step * (counts.length - 1) > bb.y1) continue
      let size = Infinity
      const spots: Spot[] = []
      for (let r = 0; r < counts.length && size > 0; r++) {
        const y = y0 + r * step
        const span = spanAt(region, y)
        if (!span) {
          size = 0
          break
        }
        const cell = (span[1] - span[0]) / counts[r]
        for (let k = 0; k < counts[r]; k++) {
          const x = span[0] + cell * (k + 0.5)
          size = Math.min(size, sideFor(clearance([x, y], region)), cell * 0.94, many ? step * 0.96 : Infinity)
          spots.push({ x, y, size: 0 })
        }
      }
      if (size > 0 && Number.isFinite(size)) found.push({ size, off: Math.abs(y0 + (step * (counts.length - 1)) / 2 - heart), spots })
    }
  }
  if (!found.length) return []
  // The largest wins, but one nearly as large that sits nearer the heart of the shield is better than one crowded up at the top.
  const most = Math.min(cap, Math.max(...found.map((f) => f.size)))
  // (Where there is hardly room at all, the largest is the only thing that matters.)
  const pick = found.filter((f) => Math.min(cap, f.size) >= most * (most < 8 ? 1 : 0.9)).reduce((a, b) => (b.off < a.off - 0.01 || (Math.abs(b.off - a.off) <= 0.01 && b.size > a.size) ? b : a))
  const size = Math.min(pick.size, cap)
  return pick.spots.map((s) => ({ ...s, size }))
}

/** A slim charge's spot, grown while its narrow box (`wide` of every 100 of its length across) still stands clear inside the part: upright, or lying across. */
function taller(spot: Spot, region: Poly, upright: boolean, wide: number): Spot {
  const fits = (size: number) => {
    const [w, h] = upright ? [(size * wide) / 200, size / 2] : [size / 2, (size * wide) / 200]
    for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) if (clearance([spot.x + dx * w, spot.y + dy * h], region) < 2.5) return false
    return true
  }
  let size = spot.size
  while (size < spot.size * 1.45 && fits(size + 1)) size += 1
  return { ...spot, size }
}

/** The best of several ways of setting charges out in rows. */
function bestRows(region: Poly, ways: number[][], cap?: number): Spot[] {
  return ways.map((w) => rows(region, w, cap)).reduce((a, b) => ((b[0]?.size ?? 0) > (a[0]?.size ?? 0) ? b : a), [] as Spot[])
}

/** Charges at even steps along a line through a part of the shield. */
function along(region: Poly, p: Pt, u: Pt, n: number, cap = 62, turn?: number): Spot[] {
  let lo = NaN
  let hi = NaN
  for (let t = -FAR; t <= FAR; t += 0.5) {
    if (inside([p[0] + u[0] * t, p[1] + u[1] * t], region)) {
      if (Number.isNaN(lo)) lo = t
      hi = t
    } else if (!Number.isNaN(lo) && t > 0) break
    else if (t <= 0) lo = NaN
  }
  if (Number.isNaN(lo) || hi <= lo) return []
  let best: Spot[] = []
  let bestSize = 0
  const len = hi - lo
  for (let i = 0; i <= 8; i++) {
    for (let j = 0; j <= 8; j++) {
      const from = lo + (len * 0.3 * i) / 8
      const to = hi - (len * 0.3 * j) / 8
      const cell = (to - from) / n
      let size = cell * 0.94
      const spots: Spot[] = []
      for (let k = 0; k < n; k++) {
        const t = from + cell * (k + 0.5)
        const q: Pt = [p[0] + u[0] * t, p[1] + u[1] * t]
        size = Math.min(size, sideFor(clearance(q, region)))
        spots.push({ x: q[0], y: q[1], size: 0, ...(turn ? { turn } : {}) })
      }
      if (size > bestSize + 0.01) {
        bestSize = size
        best = spots
      }
    }
  }
  const size = Math.min(bestSize, cap)
  return best.map((s) => ({ ...s, size }))
}

/** The roomiest spot in a part of the shield that passes a test and keeps clear of discs already there. */
function roomiest(region: Poly, ok: (p: Pt) => boolean, avoid: { p: Pt; r: number }[] = [], twin = false): Spot | undefined {
  if (region.length < 3) return undefined
  const bb = bbox(region)
  let best: Spot | undefined
  for (let i = 1; i < 32; i++) {
    for (let j = 1; j < 32; j++) {
      const p: Pt = [bb.x0 + ((bb.x1 - bb.x0) * i) / 32, bb.y0 + ((bb.y1 - bb.y0) * j) / 32]
      if (!ok(p)) continue
      const room = Math.min(clearance(p, region), twin ? 50 - p[0] : Infinity, ...avoid.map((a) => dist(p, a.p) - a.r))
      if (room > 0 && (!best || sideFor(room) > best.size)) best = { x: p[0], y: p[1], size: sideFor(room) }
    }
  }
  return best
}

/** Every spot at the size of the smallest. */
function oneSize(spots: Spot[], cap = 62): Spot[] {
  const size = Math.min(cap, ...spots.map((s) => s.size))
  return spots.map((s) => ({ ...s, size }))
}

const mirror = (s: Spot): Spot => ({ ...s, x: 100 - s.x })

function countsFor(main: Main): number[] {
  const n = main.n
  switch (main.arrangement) {
    case 'pale':
      return Array.from({ length: n }, () => 1)
    case 'fess':
      return [n]
    case 'two-one':
      return [2, 1]
    case 'one-two':
      return [1, 2]
    case 'two-two':
      return [2, 2]
    case 'saltire':
      return [2, 1, 2]
    case 'cross':
      return n === 4 ? [1, 2, 1] : [1, 3, 1]
    case 'three-two-one':
      return [3, 2, 1]
    default:
      return n === 1 ? [1] : n === 2 ? [2] : n === 3 ? [2, 1] : n === 4 ? [2, 2] : n === 5 ? [2, 1, 2] : [3, 2, 1]
  }
}

const smalls = (on: Small, spots: Spot[]): Item => ({ kind: 'charges', what: on.what, posture: on.posture, sinister: on.sinister, paint: on.t, spots })

/** How far round a shield's outline the middle of its top is. */
function topMiddle(outline: Poly): number {
  let best = 0
  let bestY = Infinity
  let walked = 0
  for (let i = 0; i < outline.length; i++) {
    const p = outline[i]
    const q = outline[(i + 1) % outline.length]
    const len = dist(p, q)
    if ((p[0] - 50) * (q[0] - 50) <= 0 && p[0] !== q[0]) {
      const t = (50 - p[0]) / (q[0] - p[0])
      const y = p[1] + (q[1] - p[1]) * t
      if (y < bestY) {
        bestY = y
        best = walked + len * t
      }
    } else if (p[0] === 50 && p[1] < bestY) {
      bestY = p[1]
      best = walked
    }
    walked += len
  }
  return best
}

/** The plan for a coat of arms: what to draw and where. */
export function planArms(arms: Arms): Plan {
  const sh = SHIELD[arms.shield] ?? SHIELD.heater
  const H = sh.h
  const edges = new Map<EdgeKind, Edge>((arms.edge ?? []).map((e) => [e.what, e]))
  const chief = edges.get('chief')
  const base = edges.get('base')
  const bordure = edges.get('bordure')
  const chiefH = chief ? Math.round(H * 0.26) : 0
  const baseH = base ? Math.round(H * 0.2) : 0
  const bw = bordure ? (bordure.on ? 12 : 9) : 0
  const c: Pt = [50, sh.c[1] + chiefH * 0.5 - baseH * 0.3]
  // The room left for what is on the field.
  let area: Poly = bordure ? shrunk(sh.outline, sh.c, 1 - (2 * bw) / 100) : sh.outline
  if (chief) area = below(area, chiefH)
  if (base) area = above(area, H - baseH)
  const items: Item[] = []
  // A split field's lines meet where the things on it are centred, so a chief or a base moves both together.
  const field = fieldParts(arms.field, { ...sh, c })

  if (arms.field.semy) {
    const spots: Spot[] = []
    for (let row = 0; row * 16 - 4 < H + 8; row++) for (let x = row % 2 ? 2 : 12; x < 108; x += 20) spots.push({ x, y: row * 16 - 2, size: 11 })
    items.push({ kind: 'charges', what: arms.field.semy.what, paint: arms.field.semy.t, spots })
  }

  const main = arms.main
  const around = arms.around
  if (main && isOrdinary(main.what)) {
    // A band gives up some of its width when a chief, a base or a bordure has taken room from the field.
    const tight = [1, 0.9, 0.8, 0.72][(chief ? 1 : 0) + (base ? 1 : 0) + (bordure ? 1 : 0)]
    const w = (main.n > 1 ? (main.n === 2 ? 12 : 9) : main.on ? 30 : 25) * tight
    const offs = main.n === 1 ? [0] : main.n === 2 ? [-12, 12] : [-18, 0, 18]
    const h = w / 2
    const polys: Poly[] = []
    let on: Spot[] = []
    let round: Spot[] = []
    const want = around?.n ?? 0
    const cap = Math.max(8, w * 0.74)
    switch (main.what) {
      case 'pale': {
        for (const o of offs) polys.push(band([50 + o, c[1]], [0, 1], -h, h, main.line))
        if (main.on) on = rows(rightOf(leftOf(area, 50 + h), 50 - h), Array.from({ length: main.on.n }, () => 1), cap)
        if (want) {
          const side = rows(leftOf(area, 50 - h), Array.from({ length: want / 2 }, () => 1))
          round = [...side, ...side.map(mirror)]
        }
        break
      }
      case 'fess': {
        for (const o of offs) polys.push(band([50, c[1] + o], [1, 0], -h, h, main.line))
        if (main.on) on = bestRows(below(above(area, c[1] + h), c[1] - h), main.on.n === 5 ? [[5], [3, 2]] : [[main.on.n]], cap)
        if (want) {
          const up = above(area, c[1] - h)
          const down = below(area, c[1] + h)
          const top = want === 1 ? [1] : want === 6 ? [3] : want >= 3 ? [2] : [1]
          const low = want - top[0]
          round = oneSize([...rows(up, top), ...(low ? bestRows(down, low === 3 ? [[3], [2, 1]] : [[low]]) : [])])
        }
        break
      }
      case 'bend':
      case 'bend-sinister': {
        const u: Pt = main.what === 'bend' ? [SQ, SQ] : [SQ, -SQ]
        const n: Pt = [-u[1], u[0]]
        for (const o of offs) polys.push(band(add(c, mul(n, o)), u, -h, h, main.line))
        const inBand = clipToward(clipToward(area, add(c, mul(n, h)), add(add(c, mul(n, h)), u), c), add(c, mul(n, -h)), add(add(c, mul(n, -h)), u), c)
        if (main.on) on = along(inBand, c, u, main.on.n, cap, main.what === 'bend' ? -45 : 45)
        if (want) {
          const sides = [1, -1].map((s) => clipToward(area, add(c, mul(n, s * h)), add(add(c, mul(n, s * h)), u), add(c, mul(n, s * FAR))))
          const ways = want === 2 ? [[1]] : [[2, 1], [1, 2], [1, 1, 1], [3]]
          round = oneSize(sides.flatMap((s) => bestRows(s, ways)))
        }
        break
      }
      case 'chevron': {
        const v = w * Math.SQRT2
        const mids = main.n === 1 ? [c[1] - 4] : main.n === 2 ? [c[1] - 16, c[1] + 14] : [c[1] - 26, c[1], c[1] + 26]
        for (const mid of mids) {
          const outer: Pt = [50, mid - v / 2]
          const inner: Pt = [50, mid + v / 2]
          polys.push([
            ...edge([50 - FAR, outer[1] + FAR], outer, main.line),
            ...edge(outer, [50 + FAR, outer[1] + FAR], main.line).slice(1),
            ...edge([50 + FAR, inner[1] + FAR], inner, main.line),
            ...edge(inner, [50 - FAR, inner[1] + FAR], main.line).slice(1),
          ])
        }
        const mid = mids[0]
        if (main.on) {
          // The charges step down both arms as far as the room allows: the reach that gives the largest wins.
          const count = main.on.n
          const most = count === 1 ? 0 : count === 3 ? 30 : 38
          let far = 0
          while (far < most && inside([50 + (far + 1) * SQ, mid + (far + 1) * SQ], area)) far++
          for (let k = 10; k >= (count === 1 ? 10 : 4); k--) {
            const reach = (far * k) / 10
            const steps = count === 1 ? [0] : count === 3 ? [-reach, 0, reach] : [-reach, -reach / 2, 0, reach / 2, reach]
            const gap = count === 1 ? Infinity : (count === 3 ? reach : reach / 2) * 0.94
            const spots = steps.map((t): Spot => ({ x: 50 + t * SQ, y: mid + Math.abs(t) * SQ, size: 0 }))
            const size = Math.min(cap, count === 5 ? 17 : cap, gap, ...spots.map((s) => sideFor(clearance([s.x, s.y], area))))
            if (size > (on[0]?.size ?? 0) + 0.01) on = spots.map((s) => ({ ...s, size }))
          }
        }
        if (want) {
          const outer: Pt = [50, mid - v / 2]
          const inner: Pt = [50, mid + v / 2]
          const under = clipToward(clipToward(area, inner, [inner[0] - 1, inner[1] + 1], [50, H]), inner, [inner[0] + 1, inner[1] + 1], [50, H])
          const foot = rows(under, [1])
          if (want === 1) round = foot
          else {
            const corner = rows(leftOf(clipToward(area, outer, [outer[0] - 1, outer[1] + 1], [0, -FAR]), 50), [1])
            round = oneSize([...corner, ...corner.map(mirror), ...foot])
          }
        }
        break
      }
      case 'cross':
      case 'saltire': {
        const turned = main.what === 'saltire'
        polys.push(crossShape(c, h, turned))
        if (main.on) {
          const sized = (pts: Pt[], most = cap) => oneSize(pts.map((p) => ({ x: p[0], y: p[1], size: Math.min(most, sideFor(clearance(p, area))) })))
          if (main.on.n !== 5) on = sized([c])
          else {
            // Out along the arms as far as leaves the most room for each: every reach is tried.
            const k = turned ? SQ : 1
            for (let reach = 34; reach >= 12; reach -= 2) {
              const r = reach * k
              const pts: Pt[] = turned ? [[c[0] - r, c[1] - r], [c[0] + r, c[1] - r], [c[0] - r, c[1] + r], [c[0] + r, c[1] + r]] : [[c[0], c[1] - r], [c[0], c[1] + r], [c[0] - r, c[1]], [c[0] + r, c[1]]]
              const spots = sized([c, ...pts], Math.min(cap, reach * 0.9))
              if ((spots[0]?.size ?? 0) > (on[0]?.size ?? 0) + 0.01) on = spots
            }
          }
        }
        if (want) {
          if (turned) {
            const k = h * Math.SQRT2
            const wedge = (tip: Pt, to: Pt) => clipToward(clipToward(area, tip, [tip[0] + 1, tip[1] + 1], to), tip, [tip[0] + 1, tip[1] - 1], to)
            const top = rows(wedge([c[0], c[1] - k], [50, -FAR]), [1])
            const foot = rows(wedge([c[0], c[1] + k], [50, FAR + H]), [1])
            const side = rows(wedge([c[0] - k, c[1]], [-FAR, c[1]]), [1])
            round = oneSize([...top, ...side, ...side.map(mirror), ...foot])
          } else {
            const high = rows(above(leftOf(area, c[0] - h), c[1] - h), [1])
            const low = rows(below(leftOf(area, c[0] - h), c[1] + h), [1])
            round = oneSize([...high, ...high.map(mirror), ...low, ...low.map(mirror)])
          }
        }
        break
      }
      case 'pile': {
        const bb = bbox(area)
        const tip: Pt = [50, bb.y1 - (bb.y1 - bb.y0) * 0.1]
        const l: Pt = [22, bb.y0 - 1]
        const r: Pt = [78, bb.y0 - 1]
        polys.push([l, r, tip])
        if (main.on) on = rows(clipToward(clipToward(area, l, tip, r), r, tip, l), main.on.n === 3 ? [1, 1, 1] : [1], 26)
        if (want) {
          const side = rows(clipToward(area, l, tip, [-FAR, H]), [1])
          round = [...side, ...side.map(mirror)]
        }
        break
      }
      default: {
        // The pall: a Y.
        const p: Pt = [50, c[1] - 4]
        const hh = 9
        const ul: Pt = [-SQ, -SQ]
        const ur: Pt = [SQ, -SQ]
        const topNotch: Pt = [50, p[1] - hh * Math.SQRT2]
        const rightJoin = meet(add(p, [hh * SQ, hh * SQ]), ur, [50 + hh, 0], [0, 1])
        const leftJoin: Pt = [100 - rightJoin[0], rightJoin[1]]
        polys.push([
          topNotch,
          add(add(p, mul(ur, FAR)), [-hh * SQ, -hh * SQ]),
          add(add(p, mul(ur, FAR)), [hh * SQ, hh * SQ]),
          rightJoin,
          [50 + hh, p[1] + FAR],
          [50 - hh, p[1] + FAR],
          leftJoin,
          add(add(p, mul(ul, FAR)), [-hh * SQ, hh * SQ]),
          add(add(p, mul(ul, FAR)), [hh * SQ, -hh * SQ]),
        ])
        if (main.on) on = [{ x: p[0], y: p[1] + 1, size: Math.min(15, sideFor(clearance(p, area))) }]
        if (want) {
          const top = rows(clipToward(clipToward(area, topNotch, add(topNotch, ur), [50, -FAR]), topNotch, add(topNotch, ul), [50, -FAR]), [1])
          const side = rows(leftOf(clipToward(area, leftJoin, add(leftJoin, ul), [-FAR, H]), 50 - hh), [1])
          round = oneSize([...top, ...side, ...side.map(mirror)])
        }
      }
    }
    items.push({ kind: 'shape', polys, paint: main.t })
    if (main.on && on.length) items.push(smalls(main.on, on))
    if (around && round.length) items.push({ kind: 'charges', what: around.what, posture: around.posture, sinister: around.sinister, paint: around.t, spots: round })
  } else if (main) {
    const bb = bbox(area)
    const crossed = main.arrangement === 'crossed' && main.n === 2 && canCross(main.what)
    // Crossed things lie as the crossing has them, whatever way they were lying before.
    const turn = crossed ? 0 : artOf(main.what, main.posture).turn
    let room = area
    let row: Spot[] = []
    if (around?.chief) {
      const cut = bb.y0 + (bb.y1 - bb.y0) * 0.27
      row = rows(above(area, cut), [around.n], 24)
      room = below(area, cut)
    }
    let spots: Spot[]
    if (crossed) {
      const [one] = rows(room, [1])
      spots = one ? [{ ...one, turn: -45 }, { ...one, turn: 45 }] : []
    } else if (main.arrangement === 'bend' && main.n > 1) {
      const mid = rows(room, [1])[0]
      spots = mid ? along(room, [mid.x, mid.y], [SQ, SQ], main.n) : []
    } else spots = rows(room, countsFor(main))
    // One slim thing alone (a sword, a mace) is about half as wide as its box at most, so it can stand taller than a lion could.
    // (Not under a canton, which takes no room of its own and would be drawn over the top of it.)
    if (spots.length === 1 && !crossed && !around && !edges.has('canton') && slimOf(main.what) && (turn === 0 || turn === -90)) spots = [taller(spots[0], room, turn === 0, slimOf(main.what))]
    if (turn) spots = spots.map((s) => ({ ...s, turn: (s.turn ?? 0) + turn }))
    let ring: Spot[] = []
    if (around && !around.chief && spots.length === 1) {
      // One charge with others round it: it gives up some room, and they take the roomiest corners.
      const mid = { ...spots[0], size: spots[0].size * 0.64 }
      spots = [mid]
      const avoid = [{ p: [mid.x, mid.y] as Pt, r: mid.size * 0.52 }]
      const high = roomiest(room, (p) => p[0] < 50 && p[1] < mid.y, avoid, true)
      const low = around.n === 4 ? roomiest(room, (p) => p[0] < 50 && p[1] > mid.y, avoid, true) : roomiest(room, (p) => Math.abs(p[0] - 50) < 2 && p[1] > mid.y, avoid)
      if (high && low) ring = oneSize(around.n === 4 ? [high, mirror(high), low, mirror(low)] : [high, mirror(high), low], 26)
    }
    items.push({ kind: 'charges', what: main.what, posture: main.posture, sinister: main.sinister, paint: main.t, spots })
    const others = around?.chief ? row : ring
    if (around && others.length) items.push({ kind: 'charges', what: around.what, posture: around.posture, sinister: around.sinister, paint: around.t, spots: others })
  }

  for (const kind of EDGES) {
    const e = edges.get(kind)
    if (!e) continue
    if (kind === 'base') {
      const y = H - baseH
      items.push({ kind: 'shape', polys: [[...edge([-FAR, y], [FAR + 100, y], e.line), [FAR + 100, H + FAR], [-FAR, H + FAR]]], paint: e.t })
      if (e.on) items.push(smalls(e.on, rows(below(sh.outline, y), [1], baseH * 0.7)))
    } else if (kind === 'bordure') {
      items.push({ kind: 'bordure', width: bw, paint: e.t })
      if (e.on) {
        const ring = shrunk(sh.outline, sh.c, 1 - bw / 100)
        items.push(smalls(e.on, roundAbout(ring, 8, topMiddle(ring)).map((p) => ({ x: p[0], y: p[1], size: bw * 0.72 }))))
      }
    } else if (kind === 'chief') {
      items.push({ kind: 'shape', polys: [[[-FAR, -FAR], [FAR + 100, -FAR], ...edge([FAR + 100, chiefH], [-FAR, chiefH], e.line)]], paint: e.t })
      if (e.on) items.push(smalls(e.on, rows(above(sh.outline, chiefH), [e.on.n], chiefH * 0.72)))
    } else {
      const side = 36
      items.push({ kind: 'shape', polys: [[[-FAR, -FAR], [side, -FAR], [side, side + 2], [-FAR, side + 2]]], paint: e.t })
      if (e.on) items.push(smalls(e.on, rows(above(leftOf(sh.outline, side), side + 2), [1], 24)))
    }
  }
  return { shield: sh, field, items }
}
