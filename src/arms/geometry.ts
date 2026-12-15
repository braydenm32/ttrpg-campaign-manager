/** Plain geometry for the shield: polygons as lists of points, all sums and no drawing. */

export type Pt = [number, number]
export type Poly = Pt[]

export const add = (a: Pt, b: Pt): Pt => [a[0] + b[0], a[1] + b[1]]
export const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]]
export const mul = (a: Pt, k: number): Pt => [a[0] * k, a[1] * k]
export const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1])
const cross = (a: Pt, b: Pt) => a[0] * b[1] - a[1] * b[0]

/** A curve as points, without its first point. */
export function bezier(p0: Pt, p1: Pt, p2: Pt, p3: Pt, steps = 14): Pt[] {
  const out: Pt[] = []
  for (let i = 1; i <= steps; i++) {
    const t = i / steps
    const u = 1 - t
    out.push([u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0], u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1]])
  }
  return out
}

/** Part of a circle as points, angles in degrees clockwise from the right (y grows downwards). */
export function arc(c: Pt, rx: number, ry: number, from: number, to: number, steps = 18): Pt[] {
  const out: Pt[] = []
  for (let i = 0; i <= steps; i++) {
    const a = ((from + ((to - from) * i) / steps) * Math.PI) / 180
    out.push([c[0] + rx * Math.cos(a), c[1] + ry * Math.sin(a)])
  }
  return out
}

const r2 = (n: number) => Math.round(n * 100) / 100
export const pathOf = (poly: Poly) => (poly.length ? `M${poly.map((p) => `${r2(p[0])},${r2(p[1])}`).join('L')}Z` : '')

export function bbox(poly: Poly): { x0: number; y0: number; x1: number; y1: number } {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const [x, y] of poly) {
    x0 = Math.min(x0, x)
    y0 = Math.min(y0, y)
    x1 = Math.max(x1, x)
    y1 = Math.max(y1, y)
  }
  return { x0, y0, x1, y1 }
}

/** The part of a polygon to the left of the line from a to b (as one walks it, y downwards: the side `cross > 0` is kept). */
export function clipHalf(poly: Poly, a: Pt, b: Pt): Poly {
  const d = sub(b, a)
  const side = (p: Pt) => cross(d, sub(p, a))
  const out: Poly = []
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]
    const q = poly[(i + 1) % poly.length]
    const sp = side(p)
    const sq = side(q)
    if (sp >= 0) out.push(p)
    if ((sp > 0 && sq < 0) || (sp < 0 && sq > 0)) {
      const t = sp / (sp - sq)
      out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t])
    }
  }
  return out
}

/** The polygon's left and right edge at a height, or nothing when it isn't there. */
export function spanAt(poly: Poly, y: number): [number, number] | undefined {
  let lo = Infinity
  let hi = -Infinity
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]
    const q = poly[(i + 1) % poly.length]
    if (p[1] === q[1]) {
      if (p[1] === y) {
        lo = Math.min(lo, p[0], q[0])
        hi = Math.max(hi, p[0], q[0])
      }
      continue
    }
    if ((p[1] <= y && q[1] >= y) || (q[1] <= y && p[1] >= y)) {
      const x = p[0] + ((y - p[1]) / (q[1] - p[1])) * (q[0] - p[0])
      lo = Math.min(lo, x)
      hi = Math.max(hi, x)
    }
  }
  return hi > lo ? [lo, hi] : undefined
}

export function inside(p: Pt, poly: Poly): boolean {
  let hit = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]
    const b = poly[j]
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) hit = !hit
  }
  return hit
}

function toSegment(p: Pt, a: Pt, b: Pt): number {
  const d = sub(b, a)
  const len = d[0] * d[0] + d[1] * d[1]
  const t = len ? Math.max(0, Math.min(1, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / len)) : 0
  return dist(p, [a[0] + d[0] * t, a[1] + d[1] * t])
}

/** How far a point inside a polygon is from its nearest edge (0 outside). */
export function clearance(p: Pt, poly: Poly): number {
  if (poly.length < 3 || !inside(p, poly)) return 0
  let best = Infinity
  for (let i = 0; i < poly.length; i++) best = Math.min(best, toSegment(p, poly[i], poly[(i + 1) % poly.length]))
  return best
}

/** Where two lines meet (each a point and a direction). */
export function meet(p: Pt, d: Pt, q: Pt, e: Pt): Pt {
  const k = cross(d, e)
  if (!k) return p
  const t = cross(sub(q, p), e) / k
  return [p[0] + d[0] * t, p[1] + d[1] * t]
}

/** A polygon shrunk towards a point: a fair stand-in for one set in by a border. */
export const shrunk = (poly: Poly, c: Pt, k: number): Poly => poly.map((p) => [c[0] + (p[0] - c[0]) * k, c[1] + (p[1] - c[1]) * k])

/** The points at equal steps round a polygon, the first one `offset` along from its first point. */
export function roundAbout(poly: Poly, n: number, offset = 0): Pt[] {
  const lens = poly.map((p, i) => dist(p, poly[(i + 1) % poly.length]))
  const total = lens.reduce((a, b) => a + b, 0)
  const out: Pt[] = []
  for (let k = 0; k < n; k++) {
    let want = ((((k / n) * total + offset) % total) + total) % total
    for (let i = 0; i < poly.length; i++) {
      if (want <= lens[i] || i === poly.length - 1) {
        const t = lens[i] ? Math.min(1, want / lens[i]) : 0
        const q = poly[(i + 1) % poly.length]
        out.push([poly[i][0] + (q[0] - poly[i][0]) * t, poly[i][1] + (q[1] - poly[i][1]) * t])
        break
      }
      want -= lens[i]
    }
  }
  return out
}

/** The part of a polygon on the same side of the line through a and b as `ref`. */
export function clipToward(poly: Poly, a: Pt, b: Pt, ref: Pt): Poly {
  const d = sub(b, a)
  const r = sub(ref, a)
  return d[0] * r[1] - d[1] * r[0] >= 0 ? clipHalf(poly, a, b) : clipHalf(poly, b, a)
}
