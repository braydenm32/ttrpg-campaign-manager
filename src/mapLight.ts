/**
 * Light on maps (item 35): how dark a map is (daylight, dim or dark), the lights the GM puts on it,
 * the light the party carries, and the torches, braziers and campfires drawn on it in the map builder.
 * Walls, closed doors and solid pieces stop light. It all lives in the map's fog (MapFog.light),
 * which player_view never sends: players only ever get the picture made on the GM's device, with the
 * dark painted on (src/fog.ts), so what's in the dark can't be found by opening the file.
 *
 * Map points are [y, x] with y counting up from the bottom, like pins and fog shapes; the sums
 * below work in picture pixels (x right, y down), as the map builder does.
 */
import type { LightSource, MapFog, MapLight, Pin, WorldMap } from './db'
import { tokenForPlayers } from './fogReveal'
import { carriedLooksOf, lookOf, type LightLook } from './lightColour'

export type { LightSource, MapLight }
type XY = [number, number]
/** A wall, in picture pixels: from (x, y) to (x, y), y counting down. */
export type Segment = [number, number, number, number]

/** Lights to put down, as the rules have them: bright light so far, then dim light as far again. */
export const LIGHT_KINDS = {
  candle: { label: 'Candle', bright: 5, dim: 5 },
  torch: { label: 'Torch', bright: 20, dim: 20 },
  lantern: { label: 'Lantern', bright: 30, dim: 30 },
  fire: { label: 'Campfire', bright: 20, dim: 20 },
  spell: { label: 'Light (the spell)', bright: 20, dim: 20 },
  daylight: { label: 'Daylight (the spell)', bright: 60, dim: 60 },
} as const
export type LightKind = keyof typeof LIGHT_KINDS
export const isLightKind = (k: unknown): k is LightKind => typeof k === 'string' && k in LIGHT_KINDS

/** How dark the map is outside the lights, as how much of the picture is hidden (0 = none). */
export const DARKNESS = { dim: 0.5, dark: 1 } as const
/** The dark's own colour. */
const DARK_RGB = [4, 5, 10] as const
const DARK = DARK_RGB.join(', ')
/** How much a dim ring hides, in the dark. */
const DIM_RING = 0.5

/** Picture pixels to one foot: by the map's scale in feet, else its squares (5 ft), else a fortieth of the map is 5 ft. */
export function pixelsPerFoot(map: Pick<WorldMap, 'width' | 'height' | 'grid' | 'scale' | 'drawing'>) {
  if (map.grid && map.grid.size > 0) return map.grid.size / (map.grid.feet || 5)
  if (map.scale && map.scale.unit === 'ft' && map.scale.pixels > 0 && map.scale.distance > 0) return map.scale.pixels / map.scale.distance
  const d = map.drawing
  if (d?.scene === 'battle' && d.gridSize > 0) return d.gridSize / 5
  return Math.max(map.width, map.height) / 40 / 5
}

/** A light of a kind, in picture pixels, at a map point. */
export function lightOf(kind: LightKind, at: XY, map: Parameters<typeof pixelsPerFoot>[0], id: string): LightSource {
  const k = LIGHT_KINDS[kind]
  const ft = pixelsPerFoot(map)
  return { id, kind, at, bright: Math.round(k.bright * ft), dim: Math.round(k.dim * ft) }
}

/** Whether the map has its lighting on (dim or dark), and so a picture with the dark painted on. */
export const lit = (fog: MapFog | undefined): fog is MapFog & { light: MapLight } => !!fog?.on && !!fog.light && (fog.light.level === 'dim' || fog.light.level === 'dark')

/** A number that's only safe to draw with: finite and not absurd. */
const num = (v: unknown, most = 1e6) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(most, v)) : 0)
const point = (v: unknown): XY | undefined => (Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === 'number' && Number.isFinite(n)) ? [v[0], v[1]] : undefined)

/** The lights the GM put down, cleaned (the fog can come from another device or a backup). */
export function lightsOf(light: MapLight | undefined): LightSource[] {
  if (!light || !Array.isArray(light.lights)) return []
  return light.lights.flatMap((l) => {
    const at = l && point(l.at)
    return at ? [{ ...l, id: typeof l.id === 'string' ? l.id : '', at, bright: num(l.bright), dim: num(l.dim) }] : []
  }).map((l, i, all) => (l.id && all.findIndex((x) => x.id === l.id) === i ? l : { ...l, id: `light-${i}` }))
}

/**
 * Every light on the map, in picture pixels: the GM's, the party's (on the party marker), the drawn
 * pieces that give light (`pieces`, from the map builder's torches and braziers) and the lights tokens
 * carry (`carried`, carriedLights: only tokens players get).
 */
export function allLights(map: Pick<WorldMap, 'height'>, light: MapLight, party: XY | undefined, pieces: { at: XY; range: number }[] = [], carried: Lit[] = []) {
  const out: Lit[] = []
  for (const l of lightsOf(light)) out.push({ x: l.at[1], y: map.height - l.at[0], bright: l.bright, dim: l.dim, ...lookOf(l) })
  const p = light.party
  if (party && p && isLightKind(p.kind)) out.push({ x: party[1], y: map.height - party[0], bright: num(p.bright), dim: num(p.dim), ...lookOf(p) })
  for (const s of pieces) out.push({ x: s.at[0], y: s.at[1], bright: s.range / 2, dim: s.range / 2 })
  for (const c of carried) out.push({ x: c.x, y: c.y, bright: c.bright, dim: c.dim, ...lookOf(c) })
  return out.filter((l) => l.bright + l.dim > 0)
}

/** A light in picture pixels: where it is, how far its bright light and then its dim light reach, and its look when it isn't plain and steady (src/lightColour.ts). */
export type Lit = { x: number; y: number; bright: number; dim: number } & LightLook

// ---------- lights tokens carry ----------

/** The most tokens one map may have carrying a light (a fog from another device or a backup may say more: the rest carry nothing). */
const MOST_CARRIED = 400

/**
 * What each token carries ("Carries" on its card: MapLight.carried, pin id → a kind of light), read
 * with care (the fog can come from another device or a backup): ids of a sensible length, and only the
 * kinds the Light bar offers (LIGHT_KINDS); anything else carries nothing.
 */
export function carriedOf(light: Pick<MapLight, 'carried'> | undefined): Map<string, LightKind> {
  const out = new Map<string, LightKind>()
  const c = light?.carried
  if (!c || typeof c !== 'object' || Array.isArray(c)) return out
  for (const id of Object.keys(c)) {
    if (out.size >= MOST_CARRIED) break
    const k = c[id]
    if (id.length > 0 && id.length <= 80 && isLightKind(k)) out.set(id, k)
  }
  return out
}

/**
 * What tokens carry with one token's set to `kind` (none: it carries nothing): an entry for a pin that is
 * gone from the map (`alive` says which are still on it) is dropped on the way. None left: undefined
 * (nothing kept).
 */
export function withCarried(light: Pick<MapLight, 'carried'> | undefined, pinId: string, kind: LightKind | undefined, alive: (pinId: string) => boolean): Record<string, LightKind> | undefined {
  const out: Record<string, LightKind> = {}
  for (const [id, k] of carriedOf(light)) if (id !== pinId && alive(id)) out[id] = k
  if (kind && isLightKind(kind) && pinId && alive(pinId)) out[pinId] = kind
  return Object.keys(out).length ? out : undefined
}

/** The light with what each token carries (and how that light looks) kept under new pin ids (`id`: old id → new, a backup coming back), read with care; none: no `carried`. */
export function carriedTo(light: MapLight, id: (old: string) => string): MapLight {
  const { carried: _c, carriedLook: _l, ...rest } = light
  const kinds = carriedOf(light)
  const looks = carriedLooksOf(light)
  return {
    ...rest,
    ...(kinds.size ? { carried: Object.fromEntries([...kinds].map(([k, v]) => [id(k), v])) } : {}),
    ...(looks.size ? { carriedLook: Object.fromEntries([...looks].map(([k, v]) => [id(k), v])) } : {}),
  }
}

/**
 * Whether a token's light reaches players: a point token players get now (tokenForPlayers, the very test
 * the live pins make: shown, not kept for one player only, and not under the fog: `fog`, the map's). A
 * hidden token carries none, nor does a foe Party's view has put out of sight (it is hidden), nor a token
 * standing in covered map (players don't get it, and a lit circle round its spot would show where it
 * stands), so a light never gives away something hidden.
 */
export const carriesForPlayers = (p: Pick<Pin, 'token' | 'kind' | 'position' | 'visibility' | 'secretForYou'>, fog: MapFog | undefined): p is typeof p & { position: XY } =>
  !!p.token && p.kind === 'point' && !!p.position && tokenForPlayers(p, fog)

/**
 * The lights tokens carry that reach players, in picture pixels: one at each carrier's spot (where it
 * stands: its position, which is where tokenSpot put it, and the very point its eye looks from) with its
 * kind's reach on this map (lightOf), in the order of the pins' ids, so two reads of one map agree. Which
 * carriers count: those players get now, by the map's fog (carriesForPlayers); `counts` instead, for the
 * party's sight, which decides the foes that carry a light first (src/sightNow.ts).
 */
export function carriedLights(
  map: Parameters<typeof pixelsPerFoot>[0] & Pick<WorldMap, 'fog'>,
  light: Pick<MapLight, 'carried' | 'carriedLook'> | undefined,
  pins: Pick<Pin, 'id' | 'token' | 'kind' | 'position' | 'visibility' | 'secretForYou'>[],
  counts?: (p: Pick<Pin, 'id' | 'token' | 'kind' | 'position' | 'visibility' | 'secretForYou'>) => boolean,
): (Lit & { id: string })[] {
  const kinds = carriedOf(light)
  if (!kinds.size) return []
  const looks = carriedLooksOf(light)
  return pins
    .filter((p) => kinds.has(p.id) && !!p.token && p.kind === 'point' && !!p.position && (counts ? counts(p) : carriesForPlayers(p, map.fog)))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((p) => {
      const l = lightOf(kinds.get(p.id)!, p.position!, map, p.id)
      return { id: p.id, x: p.position![1], y: map.height - p.position![0], bright: l.bright, dim: l.dim, ...looks.get(p.id) }
    })
}

/** Polylines (open, or closed when `closed`) as wall segments. */
export function segmentsOf(lines: XY[][], closed = false): Segment[] {
  const out: Segment[] = []
  for (const l of lines) {
    for (let i = 1; i < l.length; i++) out.push([l[i - 1][0], l[i - 1][1], l[i][0], l[i][1]])
    if (closed && l.length > 2) out.push([l[l.length - 1][0], l[l.length - 1][1], l[0][0], l[0][1]])
  }
  return out
}

/** The walls of a map brought in from a .dd2vtt file (kept in the fog in map points), in picture pixels. */
export const fogWallSegments = (map: Pick<WorldMap, 'height' | 'fog'>): Segment[] =>
  segmentsOf((map.fog?.walls ?? []).map((w) => w.map(([y, x]) => [x, map.height - y] as XY)))

/** How far along the ray from (ox, oy) in direction (dx, dy) it meets the segment, or Infinity. */
function hit(ox: number, oy: number, dx: number, dy: number, [ax, ay, bx, by]: Segment) {
  const sx = bx - ax
  const sy = by - ay
  const den = dx * sy - dy * sx
  if (Math.abs(den) < 1e-12) return Infinity
  const t = ((ax - ox) * sy - (ay - oy) * sx) / den
  const u = ((ax - ox) * dy - (ay - oy) * dx) / den
  return t >= 0 && u >= -1e-9 && u <= 1 + 1e-9 ? t : Infinity
}

/** Whether a segment comes within r of (x, y). */
function near([ax, ay, bx, by]: Segment, x: number, y: number, r: number) {
  const dx = bx - ax
  const dy = by - ay
  const len = dx * dx + dy * dy
  const t = len ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len)) : 0
  return Math.hypot(ax + t * dx - x, ay + t * dy - y) <= r
}

/** How many walls near a light are looked at, and how many of their ends get rays of their own. */
const MOST_WALLS = 1500
const MOST_CORNERS = 400

/** An angle as 0..2π (lightShape's round). */
const oneRound = (a: number) => {
  const t = a % (Math.PI * 2)
  return t < 0 ? t + Math.PI * 2 : t
}

/** The walls' own fingerprint, made once per list of walls (wallsOf gives the same list while they are the same). */
const wallPrints = new WeakMap<Segment[], string>()
function wallsPrint(walls: Segment[]) {
  const had = wallPrints.get(walls)
  if (had) return had
  let a = walls.length | 0
  let b = 7
  for (const w of walls)
    for (const n of w) {
      const v = Math.round(n * 1000) | 0
      a = (Math.imul(a, 31) + v) | 0
      b = (Math.imul(b, 131) + (v ^ (v >>> 13))) | 0
    }
  const print = `${walls.length}.${a.toString(36)}.${b.toString(36)}`
  wallPrints.set(walls, print)
  return print
}

/** Light shapes already worked out, by the light (spot and reach) and the walls' fingerprint: the last SHAPES_KEPT asked for. */
const shapesKept = new Map<string, XY[]>()
const SHAPES_KEPT = 64
/** The same, by the fingerprint of only the walls within the light's reach. */
const shapesAround = new Map<string, XY[]>()

/**
 * What a light at (x, y) reaches out to r, stopped by the walls: a polygon in picture pixels. Rays go
 * out all round, and either side of each wall end nearby, so the edge of a shadow is sharp. Kept for
 * the same light and walls (every reader: the sight, the players' picture, the GM's see-through dark,
 * the doors players get), so a step works out only the lights that moved; the shape given is shared,
 * so it is never changed.
 */
export function lightShape(x: number, y: number, r: number, walls: Segment[]): XY[] {
  const key = `${wallsPrint(walls)}|${x}|${y}|${r}`
  const had = shapesKept.get(key)
  if (had) {
    // (the one asked for longest ago goes first)
    shapesKept.delete(key)
    shapesKept.set(key, had)
    return had
  }
  // One door opened changes the walls as a whole, but only the lights within reach of it: a light whose own
  // walls are the same, one by one and in the same order, reaches exactly as far as it did.
  const around = walls.filter((s) => near(s, x, y, r))
  const its = `${wallsPrint(around)}|${x}|${y}|${r}`
  const shape = shapesAround.get(its) ?? shapeOf(x, y, around, r)
  shapesAround.delete(its)
  shapesAround.set(its, shape)
  if (shapesAround.size > SHAPES_KEPT) shapesAround.delete(shapesAround.keys().next().value!)
  shapesKept.set(key, shape)
  if (shapesKept.size > SHAPES_KEPT) shapesKept.delete(shapesKept.keys().next().value!)
  return shape
}

/** (`around`: the walls within r of the light.) */
function shapeOf(x: number, y: number, around: Segment[], r: number): XY[] {
  // the walls that matter, nearest first, and no more than can be worked through quickly (a huge map's far walls are shadowed by near ones)
  const close = around
    .map((s) => ({ s, d: Math.min(Math.hypot(s[0] - x, s[1] - y), Math.hypot(s[2] - x, s[3] - y)) }))
    .sort((a, b) => a.d - b.d)
    .slice(0, MOST_WALLS)
    .map((w) => w.s)
  const angles: number[] = []
  const ROUND = 180
  for (let i = 0; i < ROUND; i++) angles.push((i / ROUND) * Math.PI * 2)
  for (const [ax, ay, bx, by] of close.slice(0, MOST_CORNERS))
    for (const [px, py] of [
      [ax, ay],
      [bx, by],
    ]) {
      if (Math.hypot(px - x, py - y) > r) continue
      // (atan2 is −π..π: every angle, the two either side of a corner too, is brought into the round's
      // 0..2π, so the outline goes round once in order; else it went round the upper half twice and let
      // light through a wall above the light)
      const a = Math.atan2(py - y, px - x)
      angles.push(oneRound(a - 1e-4), oneRound(a), oneRound(a + 1e-4))
    }
  angles.sort((a, b) => a - b)
  return angles.map((a) => {
    const dx = Math.cos(a)
    const dy = Math.sin(a)
    let t = r
    for (const s of close) t = Math.min(t, hit(x, y, dx, dy, s))
    return [x + dx * t, y + dy * t] as XY
  })
}

/**
 * Whether picture point (x, y) is inside a polygon of picture points, by the rule the canvas fills a
 * shape with (nonzero, as paintDark's clip: a light's shape can go round some of its angles twice).
 */
export function inside(pts: XY[], x: number, y: number) {
  let winding = 0
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [x1, y1] = pts[j]
    const [x2, y2] = pts[i]
    const side = (x2 - x1) * (y - y1) - (x - x1) * (y2 - y1)
    if (y1 <= y) {
      if (y2 > y && side > 0) winding++
    } else if (y2 <= y && side < 0) winding--
  }
  return winding !== 0
}

/**
 * Whether a picture point is lit for players: inside what one of the lights reaches, walls stopping it,
 * the very shape paintDark clears for it (its bright light and its dim ring). Each light's shape is
 * worked out once, and only for a light that reaches that far.
 */
export function litAt(lights: { x: number; y: number; bright: number; dim: number }[], walls: Segment[]) {
  const shapes = new Map<number, XY[]>()
  return (x: number, y: number) =>
    lights.some((l, i) => {
      const r = l.bright + l.dim
      if (!(r > 0) || Math.hypot(x - l.x, y - l.y) > r) return false
      let shape = shapes.get(i)
      if (!shape) shapes.set(i, (shape = lightShape(l.x, l.y, r, walls)))
      return shape.length >= 3 && inside(shape, x, y)
    })
}

/**
 * Paints the dark onto a canvas the size of the picture (scaled): `level`'s darkness everywhere,
 * cleared where each light reaches (bright light clear, its dim ring half dark in the dark).
 * `strength` scales the darkness (the GM sees it lighter, to work under it). `dim`: on a dark map,
 * outlines (picture pixels) where the map is shown as the dim level shows it, lights and all (what the
 * party sees in the dark in Party's view, src/mapSight.ts).
 */
export function paintDark(
  ctx: CanvasRenderingContext2D,
  level: 'dim' | 'dark',
  lights: { x: number; y: number; bright: number; dim: number; waver?: Waver }[],
  walls: Segment[],
  scale: number,
  strength = 1,
  dim: XY[][] = [],
) {
  paintLevel(ctx, level, lights, walls, scale, strength)
  const patches = dim.filter((p) => p.length >= 3)
  if (level !== 'dark' || !patches.length) return
  const { width: w, height: h } = ctx.canvas
  const off = document.createElement('canvas')
  off.width = w
  off.height = h
  paintLevel(off.getContext('2d')!, 'dim', lights, walls, scale, strength)
  ctx.save()
  ctx.beginPath()
  for (const p of patches) {
    p.forEach(([x, y], i) => (i ? ctx.lineTo(x * scale, y * scale) : ctx.moveTo(x * scale, y * scale)))
    ctx.closePath()
  }
  ctx.clip()
  ctx.clearRect(0, 0, w, h)
  ctx.drawImage(off, 0, 0)
  ctx.restore()
  off.width = off.height = 0
}

function paintLevel(
  ctx: CanvasRenderingContext2D,
  level: 'dim' | 'dark',
  lights: { x: number; y: number; bright: number; dim: number; waver?: Waver }[],
  walls: Segment[],
  scale: number,
  strength: number,
) {
  const { width: w, height: h } = ctx.canvas
  const dark = DARKNESS[level] * strength
  ctx.save()
  ctx.fillStyle = `rgba(${DARK}, ${dark})`
  ctx.fillRect(0, 0, w, h)
  ctx.globalCompositeOperation = 'destination-out'
  // in the dark a dim ring keeps a little of the dark; in dim light it's as dim as everywhere else
  const ring = level === 'dark' ? Math.max(0, 1 - (DIM_RING * strength) / dark) : 0
  for (const l of lights) {
    const r = l.bright + l.dim
    const shape = lightShape(l.x, l.y, r, walls)
    if (shape.length < 3) continue
    ctx.save()
    ctx.beginPath()
    shape.forEach(([x, y], i) => (i ? ctx.lineTo(x * scale, y * scale) : ctx.moveTo(x * scale, y * scale)))
    ctx.closePath()
    ctx.clip()
    const { dx, dy, k } = l.waver ?? { dx: 0, dy: 0, k: 1 }
    const g = ctx.createRadialGradient((l.x + dx) * scale, (l.y + dy) * scale, 0, (l.x + dx) * scale, (l.y + dy) * scale, r * k * scale)
    const b = r ? l.bright / r : 1
    g.addColorStop(0, 'rgba(0,0,0,1)')
    g.addColorStop(Math.max(0, b - 0.04), 'rgba(0,0,0,1)')
    g.addColorStop(Math.min(1, b + 0.04), `rgba(0,0,0,${ring})`)
    g.addColorStop(0.96, `rgba(0,0,0,${ring})`)
    g.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.arc(l.x * scale, l.y * scale, r * scale, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
  }
  ctx.restore()
}

/** Lays out a shape on a canvas (picture pixels, scaled), to fill or to clip by. */
function trace(ctx: CanvasRenderingContext2D, pts: XY[], scale: number) {
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x * scale, y * scale) : ctx.moveTo(x * scale, y * scale)))
  ctx.closePath()
}

/**
 * How strongly a light's colour lies on the ground: where it is bright, and in its dim ring. (A tenth gentler since
 * 1 January 2027: at 0.62 and 0.5 the smallest name on the example map read 4.66 to 1 under Forge red on one machine
 * and 4.44 on another, whose letters are drawn a little thinner; the rule is 4.5 on any, so leave room.)
 */
const TINT = { bright: 0.52, ring: 0.42 } as const
/** How much of the tint also deepens the ground (the second time it is laid: see paintTint). */
export const TINT_DEEPENS = 0.2

/** Fills what a light reaches (walls stopping it) with a ring of paint: `stops` lays its colours, from the light (0) to as far as it reaches (1). */
function fillLight(ctx: CanvasRenderingContext2D, l: Lit, walls: Segment[], scale: number, stops: (g: CanvasGradient, bright: number) => void) {
  const r = l.bright + l.dim
  const shape = r > 0 ? lightShape(l.x, l.y, r, walls) : []
  if (shape.length < 3) return
  ctx.save()
  ctx.beginPath()
  trace(ctx, shape, scale)
  ctx.clip()
  const g = ctx.createRadialGradient(l.x * scale, l.y * scale, 0, l.x * scale, l.y * scale, r * scale)
  stops(g, l.bright / r)
  ctx.fillStyle = g
  ctx.beginPath()
  ctx.arc(l.x * scale, l.y * scale, r * scale, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

/**
 * The tint coloured lights give a picture, on an empty canvas the picture's size (scaled): each one's
 * colour where its light reaches. It is laid over the picture twice, before the dark: with the "color"
 * blend, which takes the hue from here and keeps the picture's own brightness, then faintly
 * (TINT_DEEPENS) with "multiply", which only darkens, so a colour shows on white ground too. So a tint
 * never makes ground readable that the light alone would not, and takes little of what it shows
 * (tests/light-colour.spec.ts measures the writing on a map). Gives back whether it drew anything: with no
 * coloured light there is nothing to lay, and the picture is the very one it was. `colour`: a colour's id
 * or #rrggbb as the canvas takes it (#rrggbb), asked once for each.
 */
export function paintTint(ctx: CanvasRenderingContext2D, lights: Lit[], walls: Segment[], scale: number, colour: (c: string) => string): boolean {
  const asked = new Map<string, string>()
  let drew = false
  for (const l of lights) {
    if (!l.colour) continue
    let c = asked.get(l.colour)
    if (c === undefined) asked.set(l.colour, (c = colour(l.colour)))
    const rgb = c.match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i)?.slice(1).map((n) => parseInt(n, 16)).join(', ')
    if (!rgb) continue
    drew = true
    fillLight(ctx, l, walls, scale, (g, b) => {
      g.addColorStop(0, `rgba(${rgb}, ${TINT.bright})`)
      g.addColorStop(Math.max(0, b - 0.04), `rgba(${rgb}, ${TINT.bright})`)
      g.addColorStop(Math.min(1, b + 0.04), `rgba(${rgb}, ${TINT.ring})`)
      g.addColorStop(0.94, `rgba(${rgb}, ${TINT.ring})`)
      g.addColorStop(1, `rgba(${rgb}, 0)`)
    })
  }
  return drew
}

/**
 * Grey where someone sees only in the dark (`dim`, on a dark map in Party's view), and nothing where any
 * light reaches: laid over the picture with the "color" blend, it takes the colours out there and keeps
 * the brightness, as the rules have it (seen in the dark, no colour can be told). Gives back whether it
 * drew anything.
 */
export function paintGrey(ctx: CanvasRenderingContext2D, level: 'dim' | 'dark', lights: Lit[], walls: Segment[], scale: number, dim: XY[][]): boolean {
  const patches = level === 'dark' ? dim.filter((p) => p.length >= 3) : []
  if (!patches.length) return false
  ctx.save()
  ctx.fillStyle = 'rgb(128, 128, 128)'
  ctx.beginPath()
  for (const p of patches) trace(ctx, p, scale)
  ctx.fill()
  ctx.globalCompositeOperation = 'destination-out'
  for (const l of lights)
    fillLight(ctx, l, walls, scale, (g) => {
      g.addColorStop(0, 'rgba(0,0,0,1)')
      g.addColorStop(0.9, 'rgba(0,0,0,1)')
      g.addColorStop(1, 'rgba(0,0,0,0)')
    })
  ctx.restore()
  return true
}

/** How many pictures of the wavering edge there are (each leans its own way and fades at its own pace: src/flames.css). */
export const FLAME_EDGES = 3

/**
 * The lights at one moment of a flicker (`lean`, 0 to FLAME_EDGES - 1), to paint the dark with: each one
 * that flickers with its rings drawn in by a seventh and leaning a little to one side, inside the very same
 * shape (its reach and the walls are never worked out again); the others as they are. Only for the
 * wavering edge (flameEdges in src/fog.ts), never for what is seen.
 */
export const wavering = (lights: Lit[], lean: number): (Lit & { waver?: Waver })[] =>
  lights.map((l, i) => {
    if (!l.flicker) return l
    // (each light leans another way from its neighbour's, so a row of torches doesn't sway as one)
    const a = ((lean + (i % 5) / 5) / FLAME_EDGES) * Math.PI * 2
    const off = (l.bright + l.dim) * 0.07
    return { ...l, waver: { dx: Math.cos(a) * off, dy: Math.sin(a) * off, k: 0.86 } }
  })

/** How a light's rings are drawn at one moment of its flicker: moved by dx, dy (picture pixels), their radius times k. */
interface Waver {
  dx: number
  dy: number
  k: number
}

/**
 * Turns the dark painted at one moment of a flicker (`moment`, a picture's bytes) into what to lay over the
 * steady dark (`steady`, the same size) to come to it: nothing where they are the same (no light flickers
 * there, or another light lights it), and never lighter than the steady dark, so it can show nothing the
 * painted picture doesn't. Each is only a FLAME_EDGES-th of the way (as they multiply), so all of them
 * together come to that moment and never darker than the dark round the light. `strength`: how strongly the dark itself is laid (the GM's is see-through).
 */
export function flameOver(steady: Uint8ClampedArray, moment: Uint8ClampedArray, strength: number) {
  for (let i = 3; i < moment.length; i += 4) {
    const was = 1 - (steady[i] / 255) * strength
    const now = 1 - (moment[i] / 255) * strength
    moment[i] = was > 0.004 && now < was ? Math.round((1 - (now / was) ** (1 / FLAME_EDGES)) * 255) : 0
    // (the dark's own colour, where the canvas kept none: a clear spot has none of its own)
    if (moment[i]) [moment[i - 3], moment[i - 2], moment[i - 1]] = DARK_RGB
  }
}

/**
 * What the lit picture depends on besides the fog shapes, as a short text (kept in fogKey): with the
 * lights tokens carry (`carried`, carriedLights: where each carrier stands and how far its light
 * reaches), so the picture is made again when a carrier moves, is hidden or shown, or changes its light.
 */
export function lightKey(light: MapLight | undefined, party: XY | undefined, walls: string, carried: Lit[] = []) {
  if (!light || (light.level !== 'dim' && light.level !== 'dark')) return ''
  // (nothing carried: the text the version before made, so a map with no carried light keeps its key)
  const tokens: unknown[] = carried.length ? [carried.map((c) => [c.x, c.y, c.bright, c.dim])] : []
  // (every light's colour, only when one has a colour: a map with none keeps its key too. Never the flicker, which is no part of the picture)
  const colours = [...lightsOf(light), light.party, ...carried].map((l) => lookOf(l).colour ?? 0)
  if (colours.some((c) => c)) tokens.push([colours])
  const s = JSON.stringify([light.level, lightsOf(light).map((l) => [l.at, l.bright, l.dim]), light.party ? [light.party.bright, light.party.dim, party] : 0, walls, ...tokens])
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0
  return `L${h}`
}
