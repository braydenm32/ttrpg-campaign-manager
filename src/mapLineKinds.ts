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

/** A line's path as it's drawn: flowing, unless its kind is drawn straight (a wall). */
export const linePath = (pin: Pick<Pin, 'points' | 'line'>) => (lineLook(pin.line).straight ? (pin.points ?? []) : smooth(pin.points ?? []))

/** Whether a region is drawn as a realm. */
export const isRealm = (pin: Pick<Pin, 'kind' | 'line'>) => pin.kind === 'region' && pin.line === 'border'
