import type { LineKind, Pin } from './db'

/**
 * The kinds of line a map can have and how each is drawn, and the sums behind them. Nothing here
 * draws: src/mapLines.tsx does that (so the example world's loader can use this without the map).
 */

export interface LineLook {
  kind: LineKind
  label: string
  /** The name a new one starts with ("New road"). */
  noun: string
  /** The colour it starts in. */
  colour: string
  weight: number
  dash?: string
  /** Drawn corner to corner, not as a flowing curve. */
  straight?: boolean
  /** The layer a new one goes on. */
  layer: string
}

export const INK = '#3a2f28'

export const LINE_KINDS: LineLook[] = [
  { kind: 'road', label: 'Road', noun: 'road', colour: INK, weight: 3, dash: '10 7', layer: 'Roads' },
  { kind: 'trail', label: 'Trail', noun: 'trail', colour: INK, weight: 2.5, dash: '1 7', layer: 'Roads' },
  { kind: 'river', label: 'River', noun: 'river', colour: '#4a90c2', weight: 4, layer: 'Rivers' },
  { kind: 'border', label: 'Border', noun: 'border', colour: '#d9534f', weight: 2.5, dash: '14 6 2 6', layer: 'Borders' },
  { kind: 'route', label: 'Sea route', noun: 'sea route', colour: '#e0b354', weight: 2.5, dash: '2 9', layer: 'Sea routes' },
  { kind: 'wall', label: 'Wall', noun: 'wall', colour: INK, weight: 5, straight: true, layer: 'Walls' },
]

export const lineLook = (kind?: string): LineLook => LINE_KINDS.find((k) => k.kind === kind) ?? LINE_KINDS[0]

/** The layer a new realm goes on. */
export const REALM_LAYER = 'Realms'

/** Colours offered for pins, regions and lines. */
export const PIN_COLOURS = ['#e0b354', '#d9534f', '#5bc0de', '#5cb85c', '#a678de', '#f0f0f0', INK]
/** What each of them is called, in the same order. */
export const PIN_COLOUR_NAMES = ['Gold', 'Red', 'Blue', 'Green', 'Purple', 'White', 'Dark brown']

const COLOUR = /^#[0-9a-f]{3,8}$/i
/** Only a plain colour code is used: a synced or imported pin could hold anything. */
export const safeColour = (c: string | undefined, fallback: string) => (c && COLOUR.test(c) ? c : fallback)

/** A soft edge in the opposite tone, so a line reads on a pale parchment map and on a dark picture alike. */
export function haloOf(colour: string) {
  const hex = colour.length === 4 ? colour.replace(/^#(.)(.)(.)$/, '#$1$1$2$2$3$3') : colour
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) || 0)
  return (r * 299 + g * 587 + b * 114) / 1000 > 140 ? '#1b1508' : '#fbf7ee'
}

/**
 * A flowing curve through the points clicked (a Catmull-Rom spline), so a river made of six clicks
 * doesn't look like six straight sticks. `closed` joins the end to the start (a realm's outline).
 */
export function smooth(points: [number, number][], closed = false, steps = 8): [number, number][] {
  const n = points.length
  if (n < 3) return points
  const at = (i: number) => (closed ? points[((i % n) + n) % n] : points[Math.max(0, Math.min(n - 1, i))])
  const out: [number, number][] = []
  const spans = closed ? n : n - 1
  for (let i = 0; i < spans; i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)]
    for (let s = 0; s < steps; s++) {
      const t = s / steps
      const t2 = t * t
      const t3 = t2 * t
      const along = (k: 0 | 1) => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t2 + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t3)
      out.push([along(0), along(1)])
    }
  }
  if (!closed) out.push(points[n - 1])
  return out
}

/** The widths offered for a line or a realm's outline: how many times its kind's own weight. */
export const LINE_WIDTHS: { times: number; label: string }[] = [
  { times: 0.6, label: 'Thin' },
  { times: 1, label: 'Normal' },
  { times: 1.7, label: 'Thick' },
  { times: 2.6, label: 'Bold' },
]

/** A line's own width (`Pin.width`), kept to what can be drawn: a synced or imported pin could hold anything. */
export const widthOf = (pin: Pick<Pin, 'width'>) => (typeof pin.width === 'number' && pin.width > 0 ? Math.min(4, Math.max(0.4, pin.width)) : 1)

/** How heavy a line is drawn, in screen pixels: its kind's weight times its own width. */
export const lineWeight = (pin: Pick<Pin, 'line' | 'width'>) => Math.round(lineLook(pin.line).weight * widthOf(pin) * 10) / 10

/** A line's dashes, opened out as it gets wider so that a thick trail's dots don't run together. */
export function lineDash(pin: Pick<Pin, 'line' | 'width'>, dash = lineLook(pin.line).dash) {
  const k = Math.max(1, widthOf(pin))
  return dash && k > 1 ? dash.split(' ').map((n) => Math.round(Number(n) * k * 10) / 10).join(' ') : dash
}

/** How heavy a realm's outline is drawn. */
export const realmWeight = (pin: Pick<Pin, 'width'>) => Math.round(2.5 * widthOf(pin) * 10) / 10

/** A line's path as it's drawn: flowing, unless its kind is drawn straight (a wall). */
export const linePath = (pin: Pick<Pin, 'points' | 'line'>) => (lineLook(pin.line).straight ? (pin.points ?? []) : smooth(pin.points ?? []))

/** A realm's outline as it's drawn: a flowing curve, or straight from corner to corner when it's asked to be (`Pin.straight`). */
export const realmPath = (pin: Pick<Pin, 'points' | 'straight'>, steps?: number) => (pin.straight === true ? (pin.points ?? []) : smooth(pin.points ?? [], true, steps))

/** Whether a region is drawn as a realm. */
export const isRealm = (pin: Pick<Pin, 'kind' | 'line'>) => pin.kind === 'region' && pin.line === 'border'

/**
 * A bend put down close to a pin goes onto the pin, so a road ends in the town and not beside it.
 * `spots` are the pins' places, `near` how close counts (in map units: the caller knows the zoom).
 */
export function snapTo(at: [number, number], spots: [number, number][], near: number): [number, number] {
  let best: { s: [number, number]; d: number } | undefined
  for (const s of spots) {
    const d = Math.hypot(s[0] - at[0], s[1] - at[1])
    if (d <= near && (!best || d < best.d)) best = { s, d }
  }
  return best ? [best.s[0], best.s[1]] : at
}

/** Whether a spot is inside an outline (both as [y, x]). */
export function inside(at: [number, number], outline: [number, number][]) {
  let inIt = false
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const [yi, xi] = outline[i]
    const [yj, xj] = outline[j]
    if (yi > at[0] !== yj > at[0] && at[1] < ((xj - xi) * (at[0] - yi)) / (yj - yi) + xi) inIt = !inIt
  }
  return inIt
}

/** The middle of an outline, weighted by its area (where Leaflet puts a shape's name). */
function middleOf(outline: [number, number][]): [number, number] {
  let [a, cy, cx] = [0, 0, 0]
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const f = outline[j][1] * outline[i][0] - outline[i][1] * outline[j][0]
    a += f
    cy += (outline[j][0] + outline[i][0]) * f
    cx += (outline[j][1] + outline[i][1]) * f
  }
  if (Math.abs(a) < 1e-9) return [outline.reduce((n, q) => n + q[0], 0) / outline.length, outline.reduce((n, q) => n + q[1], 0) / outline.length]
  return [cy / (3 * a), cx / (3 * a)]
}

/**
 * Where a realm's name is written: the middle of the realm, unless a pin and its name stand there,
 * when it moves to the clear spot inside the realm nearest the middle. `others` are the pins on the
 * map ([y up, x] and the name each shows); `unit` is how many map units a screen pixel covers when
 * the whole map is in view (names are written at a fixed size on screen, so that is when they crowd).
 * `straight` when its outline is (`Pin.straight`).
 */
export function realmNameSpot(points: [number, number][], label: string, others: { at: [number, number]; name: string; box?: { x0: number; x1: number; y0: number; y1: number } }[], unit: number, straight?: boolean): [number, number] | undefined {
  const outline = realmPath({ points, straight }, 4)
  if (outline.length < 3) return undefined
  const mid = middleOf(outline)
  if (!others.length || !(unit > 0)) return mid
  // the name is spaced capitals about 17 px a letter; a pin is its marker and the name above it
  const halfW = Math.max(4, label.length) * 8.5 * unit
  const halfH = 13 * unit
  // (a name the picture writes itself comes with its own box: `paintedSpots` in src/paintedNames.ts)
  const boxes = others.map((o) => {
    if (o.box) return o.box
    const w = Math.max(18, o.name.length * 3.8) * unit
    return { x0: o.at[1] - w, x1: o.at[1] + w, y0: o.at[0] - 6 * unit, y1: o.at[0] + 62 * unit }
  })
  const cost = (y: number, x: number) => {
    let n = 0
    for (const b of boxes) if (x + halfW > b.x0 && x - halfW < b.x1 && y + halfH > b.y0 && y - halfH < b.y1) n++
    // a name that hangs over the border is better than one on a town, and worse than one wholly inside
    return n + (inside([y, x - halfW * 0.8], outline) && inside([y, x + halfW * 0.8], outline) ? 0 : 0.5)
  }
  let best = { at: mid, cost: inside(mid, outline) ? cost(mid[0], mid[1]) : Infinity, d: 0 }
  if (best.cost === 0) return mid
  const ys = outline.map((q) => q[0])
  const xs = outline.map((q) => q[1])
  const [y0, y1, x0, x1] = [Math.min(...ys), Math.max(...ys), Math.min(...xs), Math.max(...xs)]
  const N = 14
  for (let i = 1; i < N; i++)
    for (let j = 1; j < N; j++) {
      const at: [number, number] = [y0 + ((y1 - y0) * i) / N, x0 + ((x1 - x0) * j) / N]
      if (!inside(at, outline)) continue
      const c = cost(at[0], at[1])
      const d = Math.hypot(at[0] - mid[0], at[1] - mid[1])
      if (c < best.cost || (c === best.cost && d < best.d)) best = { at, cost: c, d }
    }
  return best.at
}
