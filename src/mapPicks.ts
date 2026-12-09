/**
 * Picking several things at once in the map builder, and saved groups of pieces: the sums.
 * A group is the GM's own (World.gmScreen.pieceGroups): its pieces are kept about the group's
 * middle, and put back on a map with new ids, so one group can be dropped any number of times.
 */
import { db, newId, type World } from './db'
import { cleanDrawing, type Drawing, type Point, type Scene, type Shape } from './mapDrawing'

/** A saved group of pieces, lines and labels, placed about [0, 0]. */
export interface PieceGroup {
  id: string
  name: string
  /** The kind of map it was made on; it is offered on maps of the same kind (sizes differ too much otherwise). */
  scene: Scene
  shapes: Shape[]
}

/** The most things one group holds, and the most groups a world keeps, so the world's record stays small. */
export const GROUP_MOST = 120
export const GROUPS_MOST = 40

const moved = (s: Shape, dx: number, dy: number): Shape => {
  const shift = ([x, y]: Point): Point => [x + dx, y + dy]
  if (s.kind === 'area' || s.kind === 'line') return { ...s, points: s.points.map(shift) }
  if (s.kind === 'label' && s.curve) return { ...s, at: shift(s.at), curve: s.curve.map(shift) }
  return { ...s, at: shift(s.at) }
}

/** The drawing with the things in `ids` (pieces, lines, labels, rooms, brush strokes) moved by dx, dy. */
export function shiftThings(d: Drawing, ids: Set<string>, dx: number, dy: number): Drawing {
  const stroke = <T extends { id: string; points: Point[] }>(list: T[] | undefined) =>
    list?.some((x) => ids.has(x.id)) ? list.map((x) => (ids.has(x.id) ? { ...x, points: x.points.map(([px, py]): Point => [px + dx, py + dy]) } : x)) : list
  const [rooms, ground, land] = [stroke(d.rooms), stroke(d.ground), stroke(d.land)]
  return {
    ...d,
    shapes: d.shapes.map((s) => (ids.has(s.id) ? moved(s, dx, dy) : s)),
    ...(rooms ? { rooms } : {}),
    ...(ground ? { ground } : {}),
    ...(land ? { land } : {}),
  }
}

/** Whether a thing with this id (a piece, line, label, room or brush stroke) is on the drawing. */
export const isOn = (d: Drawing, id: string) =>
  d.shapes.some((s) => s.id === id) || !!d.rooms?.some((r) => r.id === id) || !!d.ground?.some((x) => x.id === id) || !!d.land?.some((x) => x.id === id)

/** The points a shape is placed by: where it stands, or the run of its line. */
const spots = (s: Shape): Point[] => (s.kind === 'area' || s.kind === 'line' ? s.points : s.kind === 'label' && s.curve?.length ? s.curve : [s.at])

/** The box round where a set of shapes stand ([x0, y0, x1, y1]), or nothing for none. */
export function boundsOf(shapes: Shape[]): [number, number, number, number] | undefined {
  const all = shapes.flatMap(spots)
  if (!all.length) return undefined
  const xs = all.map((p) => p[0])
  const ys = all.map((p) => p[1])
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
}

/** The middle of where a set of shapes stand. */
export function middleOf(shapes: Shape[]): Point {
  const b = boundsOf(shapes)
  return b ? [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2] : [0, 0]
}

/** Copies of the shapes with ids of their own, moved by dx, dy. */
export const copiesOf = (shapes: Shape[], dx: number, dy: number): Shape[] => shapes.map((s) => ({ ...moved(s, dx, dy), id: newId() }))

/** The shapes as a group to keep: about their own middle, in the order they lie on the map. */
export function asGroup(name: string, scene: Scene, shapes: Shape[]): PieceGroup {
  const kept = shapes.slice(0, GROUP_MOST)
  const [mx, my] = middleOf(kept)
  const round = (s: Shape): Shape => {
    const r = ([x, y]: Point): Point => [Math.round(x * 10) / 10, Math.round(y * 10) / 10]
    if (s.kind === 'area' || s.kind === 'line') return { ...s, points: s.points.map(r) }
    if (s.kind === 'label' && s.curve) return { ...s, at: r(s.at), curve: s.curve.map(r) }
    return { ...s, at: r(s.at) }
  }
  return { id: newId(), name: name.trim().slice(0, 60) || 'Group', scene, shapes: kept.map((s, i) => ({ ...round(moved(s, -mx, -my)), id: `g${i}` })) }
}

/**
 * A group's pieces to put on a map with its middle at `at`, each with a new id. A group can come
 * from someone else's backup, so its shapes are made safe the way a drawing's are.
 */
export function groupOnto(group: PieceGroup, at: Point): Shape[] {
  const safe = cleanDrawing({ shapes: Array.isArray(group.shapes) ? group.shapes.slice(0, GROUP_MOST) : [] })?.shapes ?? []
  return copiesOf(safe.filter((s) => s.kind === 'asset' || s.kind === 'label' || s.kind === 'line' || s.kind === 'area' || s.kind === 'stamp'), at[0], at[1])
}

/** A world's saved groups that are usable, newest first as kept. */
export const groupsOf = (world: Pick<World, 'gmScreen'> | undefined): PieceGroup[] =>
  (Array.isArray(world?.gmScreen?.pieceGroups) ? world.gmScreen.pieceGroups : []).filter((g) => !!g && typeof g.id === 'string' && typeof g.name === 'string' && Array.isArray(g.shapes))

/** Changes the world's saved groups (the GM's own, never sent to players). A full list is the caller's to refuse: one past the most is not kept. */
export async function saveGroups(worldId: string, change: (list: PieceGroup[]) => PieceGroup[]) {
  const w = await db.worlds.get(worldId)
  if (!w) return
  const next = change(groupsOf(w)).slice(0, GROUPS_MOST)
  await db.worlds.update(worldId, { gmScreen: { pages: [], rolls: [], ...(w.gmScreen ?? {}), pieceGroups: next }, updatedAt: Date.now() })
}

/**
 * The picked pieces, lines and labels turned together by `deg` (clockwise) about their middle. A
 * piece that can be turned turns with them; one that can't (a mountain seen from the side) keeps
 * upright and only moves round.
 */
export function turnThings(d: Drawing, ids: Set<string>, deg: number, canTurn: (asset: string) => boolean): Drawing {
  const these = d.shapes.filter((s) => ids.has(s.id))
  if (!these.length) return d
  const [cx, cy] = middleOf(these)
  const a = (deg * Math.PI) / 180
  const [c, s] = [Math.cos(a), Math.sin(a)]
  const round = ([x, y]: Point): Point => [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c]
  return {
    ...d,
    shapes: d.shapes.map((x) => {
      if (!ids.has(x.id)) return x
      if (x.kind === 'area' || x.kind === 'line') return { ...x, points: x.points.map(round) }
      if (x.kind === 'label') return { ...x, at: round(x.at), ...(x.curve ? { curve: x.curve.map(round) } : {}) }
      if (x.kind === 'asset' && canTurn(x.asset)) return { ...x, at: round(x.at), turn: ((((x.turn ?? 0) + deg) % 360) + 360) % 360 }
      return { ...x, at: round(x.at) }
    }),
  }
}
