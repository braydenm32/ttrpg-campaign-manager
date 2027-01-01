/**
 * The sums behind bending a drawn line (src/bendLine.tsx): which of its points get a dot, and what the
 * line becomes when one is moved, added or taken out. A line drawn by hand has a point every few pixels,
 * so only points far enough apart on screen get a dot, and the ones between two dots go along with them.
 * Nothing here draws.
 */
import type { Point } from './mapDrawing'

/** A line's own points, and whether it is a ring: a town wall that closes ends on its first point, which is one corner and not two. */
export function openRing(points: Point[]): { pts: Point[]; ring: boolean } {
  const [a, z] = [points[0], points[points.length - 1]]
  const ring = points.length > 3 && a[0] === z[0] && a[1] === z[1]
  return { pts: ring ? points.slice(0, -1) : points, ring }
}
/** The same points as the drawing keeps them. */
export const closeRing = (pts: Point[], ring: boolean): Point[] => (ring ? [...pts, pts[0]] : pts)

const far = (a: Point, b: Point) => Math.hypot(b[0] - a[0], b[1] - a[1])

/** The points that get a dot, by their place in the line: the two ends, and those at least `gap` from the last dot. `keep` (the one being worked on) always has one. */
export function shownBends(pts: Point[], ring: boolean, gap: number, keep?: number): number[] {
  const out: number[] = []
  const last = pts.length - 1
  pts.forEach((p, i) => {
    if (i === keep || (i === last && !ring)) {
      // (a dot that would sit under this one gives way, unless it is the first)
      while (out.length > 1 && far(pts[out[out.length - 1]], p) < gap && out[out.length - 1] !== keep) out.pop()
      out.push(i)
    } else if (!out.length || (far(pts[out[out.length - 1]], p) >= gap && !(ring && far(pts[0], p) < gap))) out.push(i)
  })
  return out
}

/** The dots on either side of the one at `at` in `shown`, round the corner on a ring. */
function sides(shown: number[], at: number, ring: boolean) {
  const n = shown.length
  return { before: at > 0 ? shown[at - 1] : ring && n > 1 ? shown[n - 1] : undefined, after: at < n - 1 ? shown[at + 1] : ring && n > 1 ? shown[0] : undefined }
}
/** The points strictly between two dots, going forwards. */
function between(n: number, from: number, to: number): number[] {
  const out: number[] = []
  for (let i = (from + 1) % n; i !== to && out.length < n; i = (i + 1) % n) out.push(i)
  return out
}

/** Moves the bend at point `i` to a spot; the points between it and the dots beside it follow, less the further they are. */
export function moveBend(pts: Point[], ring: boolean, shown: number[], i: number, to: Point): Point[] {
  const [dx, dy] = [to[0] - pts[i][0], to[1] - pts[i][1]]
  const out = pts.map((p) => [p[0], p[1]] as Point)
  out[i] = [to[0], to[1]]
  const { before, after } = sides(shown, shown.indexOf(i), ring)
  const follow = (way: number[], end: number) => {
    // `way` runs from the still dot to the moved one
    let gone = 0
    const along = way.map((k, n) => (gone += far(pts[n ? way[n - 1] : end], pts[k])))
    const whole = gone + (way.length ? far(pts[way[way.length - 1]], pts[i]) : 0)
    way.forEach((k, n) => {
      const share = whole ? along[n] / whole : 0
      out[k] = [pts[k][0] + dx * share, pts[k][1] + dy * share]
    })
  }
  if (before !== undefined) follow(between(pts.length, before, i), before)
  if (after !== undefined) follow(between(pts.length, i, after).reverse(), after)
  return out
}

/** Whether a bend can be taken out: a line keeps two, a ring three. */
export const canDrop = (shown: number[], ring: boolean) => shown.length > (ring ? 3 : 2)

/** Takes a bend out, with the points between it and the dots beside it, so the line runs from one neighbour to the other. */
export function dropBend(pts: Point[], ring: boolean, shown: number[], i: number): Point[] {
  const { before, after } = sides(shown, shown.indexOf(i), ring)
  const gone = new Set([i, ...(before !== undefined ? between(pts.length, before, i) : []), ...(after !== undefined ? between(pts.length, i, after) : [])])
  return pts.filter((_, k) => !gone.has(k))
}

/**
 * Halfway along the line between two dots: where a new bend would go, and the point it would go after.
 * On a flowing line that is on the curve itself, so adding a bend doesn't change how the line runs.
 */
export function halfway(pts: Point[], from: number, to: number, flowing?: { ring: boolean }): { at: Point; after: number } {
  if (flowing && pts.length > 2 && to === (from + 1) % pts.length) {
    const n = pts.length
    const p = (i: number) => (flowing.ring ? pts[(i + n) % n] : pts[Math.max(0, Math.min(n - 1, i))])
    const [a, b, c, d] = [p(from - 1), p(from), p(from + 1), p(from + 2)]
    const mid = (k: 0 | 1) => (9 * (b[k] + c[k]) - a[k] - d[k]) / 16
    return { at: [mid(0), mid(1)], after: from }
  }
  const way = [from, ...between(pts.length, from, to), to]
  const lens = way.slice(1).map((k, n) => far(pts[way[n]], pts[k]))
  let left = lens.reduce((a, b) => a + b, 0) / 2
  for (let n = 0; n < lens.length; n++) {
    if (left <= lens[n]) {
      const [a, b] = [pts[way[n]], pts[way[n + 1]]]
      const t = lens[n] ? left / lens[n] : 0
      return { at: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], after: way[n] }
    }
    left -= lens[n]
  }
  return { at: pts[from], after: from }
}
