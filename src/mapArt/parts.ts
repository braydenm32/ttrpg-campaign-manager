/**
 * Which parts of a drawn map a change touches, so only those are drawn again (renderClassic's `parts`).
 * Placing one tree on a map of three thousand pieces drew all three thousand again, which took a second
 * or more on a laptop and stood the screen still meanwhile.
 *
 * Only pieces, labels and single lines have a place of their own. Anything that can change the map far
 * from itself (the ground, the land and its coast, rooms, a town wall and what stands in it, the look,
 * the layers shown) answers `undefined`: the whole map.
 */
import { IN_A_WALL, labelReach, pieceReach, styleFor, streetWidth, riverWidth, pieceOf, type Part } from './classic'
import { Atlas } from './atlas'
import { scaleOf, smoothLine } from './geometry'
import { drawUnit, fromAbove, type Drawing, type Shape } from '../mapDrawing'

/** What of a drawing isn't drawn at all. */
const UNSEEN = new Set(['shapes', 'locked'])
/** More boxes than this, and one box round them all is quicker. */
const MOST_PARTS = 80
/** A line is boxed in runs of this many points, so a road across the map isn't a box the size of it. */
const RUN = 12

let pen: CanvasRenderingContext2D | undefined
const measuring = () => (pen ??= document.createElement('canvas').getContext('2d')!)

/** The boxes one thing on the map draws in, or undefined when it can change the map elsewhere. */
function partsOf(s: Shape, d: Drawing, W: number, H: number): Part[] | undefined {
  const box = (x0: number, y0: number, x1: number, y1: number): Part => [Math.floor(x0), Math.floor(y0), Math.ceil(x1), Math.ceil(y1)]
  if (s.kind === 'area') return undefined
  if (s.kind === 'label') return [labelReach(measuring(), s, [W, H])]
  const u = drawUnit(d)
  if (s.kind === 'line') {
    if (s.style === 'townwall') return undefined
    const k = scaleOf(W, H)
    const wide = s.style === 'street' ? streetWidth(s, d) : s.style === 'river' && d.scene === 'city' ? riverWidth(s, d) : 0
    // (the widest line drawn at its own width is a cliff's face; the pen's wobble and shadows are well inside this)
    const pad = Math.max(50 * u, 20 * k, wide * 0.6 + 12 * styleFor(d, W, H).line)
    const pts = smoothLine(s.points, s.smooth, 6 * k)
    const out: Part[] = []
    for (let i = 0; i < pts.length; i += RUN) {
      const run = pts.slice(i, i + RUN + 1)
      const xs = run.map((p) => p[0])
      const ys = run.map((p) => p[1])
      out.push(box(Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) + pad, Math.max(...ys) + pad))
    }
    return out
  }
  const p = pieceOf(s, fromAbove(d))
  if (!p) return []
  if (IN_A_WALL.includes(p.asset)) return undefined
  // a door cuts its gap out of every wall drawn as a line at once, which moves their rims by a shade
  if (Atlas.assets[p.asset]?.category === 'dg-doors' && d.shapes.some((w) => w.kind === 'line' && (w.style === 'dwall' || w.style === 'wall'))) return undefined
  // (a door leaves a gap in the wall it stands in, a little deeper than itself)
  const r = Math.max(pieceReach(p), Atlas.assets[p.asset]?.category === 'dg-doors' ? p.size + 40 * u : 0)
  return [box(p.at[0] - r, p.at[1] - r, p.at[0] + r, p.at[1] + r)]
}

/**
 * The parts of the map that are drawn differently in `now` than in `was`: none when nothing drawn
 * changed, and undefined when it is quicker or safer to draw the whole of it.
 */
export function changedParts(was: Drawing, now: Drawing, W: number, H: number): Part[] | undefined {
  if (was === now) return []
  for (const key of new Set([...Object.keys(was), ...Object.keys(now)]) as Set<keyof Drawing>) if (!UNSEEN.has(key) && was[key] !== now[key]) return undefined
  if (was.shapes === now.shapes) return []
  const before = new Map(was.shapes.map((s) => [s.id, s]))
  const after = new Map(now.shapes.map((s) => [s.id, s]))
  // (two things under one id, from an odd backup: no telling which is which)
  if (before.size !== was.shapes.length || after.size !== now.shapes.length) return undefined
  const changed: Shape[] = []
  for (const s of was.shapes) if (after.get(s.id) !== s) changed.push(s)
  for (const s of now.shapes) if (before.get(s.id) !== s) changed.push(s)
  // The rest have to be in the order they were, or which lies over which has changed too.
  const same = (list: Shape[]) => list.filter((s) => before.get(s.id) === s && after.get(s.id) === s)
  const [a, b] = [same(was.shapes), same(now.shapes)]
  if (a.some((s, i) => b[i] !== s)) return undefined
  // One that changed and stands somewhere else in the order lies over others by what it was before: both its places are drawn again, which is all it can change.
  const out: Part[] = []
  for (const s of changed) {
    const parts = partsOf(s, now, W, H)
    if (!parts) return undefined
    for (const [x0, y0, x1, y1] of parts) {
      const p: Part = [Math.max(0, x0), Math.max(0, y0), Math.min(W, x1), Math.min(H, y1)]
      if (p[2] > p[0] && p[3] > p[1]) out.push(p)
    }
  }
  if (out.length <= MOST_PARTS) return out
  return [[Math.min(...out.map((p) => p[0])), Math.min(...out.map((p) => p[1])), Math.max(...out.map((p) => p[2])), Math.max(...out.map((p) => p[3]))]]
}

/** The same boxes, each once. */
export const eachOnce = (parts: Part[]) => [...new Map(parts.map((p) => [p.join(), p])).values()]

/** Whether `now` is `was` with more pieces put down after the rest, and nothing else. */
export const onlyNewer = (was: Drawing, now: Drawing) => now.shapes.length > was.shapes.length && was.shapes.every((s, i) => now.shapes[i] === s) && now.shapes.slice(was.shapes.length).every((s) => s.kind === 'asset' || s.kind === 'stamp')

/** How much of the map these parts cover, from 0 to 1 (overlaps counted twice). */
export const shareOf = (parts: Part[], W: number, H: number) => parts.reduce((n, p) => n + (p[2] - p[0]) * (p[3] - p[1]), 0) / (W * H)
