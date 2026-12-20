/**
 * Cutting the openings (doors, arches, bars) out of a battle map's walls, for light, sight, tokens and
 * the .dd2vtt file (src/mapArt/vtt.ts). Pure sums, in map pixels.
 */
import type { Point } from './atlas'

const lerp = (a: Point, b: Point, t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]

/** A door's opening as a box: its middle, the way across it (u) and through it (n), and how far each way. */
export interface Hole {
  c: Point
  u: Point
  n: Point
  hw: number
  hd: number
}

/** The part of the segment a→b that lies inside a hole, as [t0, t1], or undefined. */
function inside(h: Hole, a: Point, b: Point): [number, number] | undefined {
  let lo = 0
  let hi = 1
  for (const [axis, half] of [
    [h.u, h.hw],
    [h.n, h.hd],
  ] as const) {
    const p = (a[0] - h.c[0]) * axis[0] + (a[1] - h.c[1]) * axis[1]
    const q = (b[0] - a[0]) * axis[0] + (b[1] - a[1]) * axis[1]
    if (Math.abs(q) < 1e-9) {
      if (Math.abs(p) > half) return undefined
      continue
    }
    let t0 = (-half - p) / q
    let t1 = (half - p) / q
    if (t0 > t1) [t0, t1] = [t1, t0]
    lo = Math.max(lo, t0)
    hi = Math.min(hi, t1)
    if (lo >= hi) return undefined
  }
  return [lo, hi]
}

/** How far across a hole a point lies: below 0 on one side of its middle, above 0 on the other. */
const across = (h: Hole, p: Point) => (p[0] - h.c[0]) * h.u[0] + (p[1] - h.c[1]) * h.u[1]

/**
 * The parts of each segment of a wall that a hole takes away, segment by segment. A stretch of wall
 * inside the hole is taken away only when it runs across the opening, from one side of its middle to
 * the other (or when the wall itself ends inside it). A stretch that comes in and goes out again on
 * the same side, as where the opening sits on a corner of the wall, is left whole: it is the side of
 * the opening, not wall across it, and cutting it would leave a slit beside the opening that light
 * and sight could pass through.
 */
function cutsOf(pts: Point[], closed: boolean, h: Hole): [number, number][][] {
  const n = closed ? pts.length : pts.length - 1
  const at = (i: number) => pts[i % pts.length]
  const per: ([number, number] | undefined)[] = []
  for (let i = 0; i < n; i++) per.push(inside(h, at(i), at(i + 1)))
  // stretches of segments in a row that stay inside the hole: [first, last] segment
  const runs: [number, number][] = []
  for (let i = 0; i < n; i++) {
    const c = per[i]
    if (!c) continue
    const last = runs.at(-1)
    if (last && last[1] === i - 1 && per[i - 1]![1] >= 1 - 1e-9 && c[0] <= 1e-9) last[1] = i
    else runs.push([i, i])
  }
  // a loop's stretch can carry on round its start
  if (closed && runs.length > 1 && runs[0][0] === 0 && per[0]![0] <= 1e-9 && runs.at(-1)![1] === n - 1 && per[n - 1]![1] >= 1 - 1e-9) {
    const tail = runs.pop()!
    runs[0] = [tail[0], runs[0][1] + n]
  }
  const out: [number, number][][] = pts.map(() => [])
  for (const [first, last] of runs) {
    const i0 = first % n
    const i1 = last % n
    const t0 = per[i0]![0]
    const t1 = per[i1]![1]
    const openEnd = !closed && ((i0 === 0 && t0 <= 1e-9) || (i1 === n - 1 && t1 >= 1 - 1e-9))
    const whole = closed && runs.length === 1 && last - first === n - 1 && t0 <= 1e-9 && t1 >= 1 - 1e-9
    if (!openEnd && !whole) {
      const from = across(h, lerp(at(i0), at(i0 + 1), t0))
      const to = across(h, lerp(at(i1), at(i1 + 1), t1))
      if (from * to > 0) continue
    }
    for (let k = first; k <= last; k++) out[k % n].push(per[k % n]!)
  }
  return out
}

/** A wall with the holes cut out of it, as the runs of wall left over. */
export function cut(pts: Point[], closed: boolean, holes: Hole[], used: Set<Hole>): Point[][] {
  const n = closed ? pts.length : pts.length - 1
  const out: Point[][] = []
  let cur: Point[] = []
  const flush = () => {
    if (cur.length > 1) out.push(cur)
    cur = []
  }
  const byHole = holes.map((h) => {
    const c = cutsOf(pts, closed, h)
    if (c.some((x) => x.length)) used.add(h)
    return c
  })
  for (let i = 0; i < n; i++) {
    const a = pts[i]
    const b = pts[(i + 1) % pts.length]
    const cuts: [number, number][] = byHole.flatMap((c) => c[i])
    cuts.sort((x, y) => x[0] - y[0])
    if (!cur.length) cur.push(a)
    let t = 0
    for (const [t0, t1] of cuts) {
      if (t1 <= t) continue
      if (t0 > t) cur.push(lerp(a, b, t0))
      flush()
      t = Math.max(t, t1)
      if (t < 1) cur.push(lerp(a, b, t))
    }
    if (t < 1) cur.push(b)
  }
  flush()
  // a loop that wasn't cut where it starts carries on into its first run
  if (closed && out.length > 1 && out[0][0] === pts[0] && out[out.length - 1].at(-1) === pts[0]) out[0] = [...out.pop()!, ...out[0].slice(1)]
  return out
}

