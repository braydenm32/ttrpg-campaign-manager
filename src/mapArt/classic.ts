/**
 * Classic-style drawn maps: the hand-inked fantasy map look. The drawing is rendered to a canvas
 * from land brush strokes (turned into a ragged, ripple-lined coast), lines, library pieces and
 * curved labels, then saved as the map's picture, so pins, fog and the player view work as usual.
 */
import { Atlas, type InkStyle, type Point, type Rng, type Tint } from './atlas'
import { allAtOnce, hashId, loopArea, makeNoise, roughen, scaleOf, smoothLine, traceLoops } from './geometry'
import { drawTiles, groundsReady } from '../packs/tiles'
import { drawGround, groundSteps, freeGroundSheet, groundColour, type GroundMap } from './ground'
import { buildRooms, doorGaps, drawRock, walledWith, type RoomMap } from './rooms'
import { underlayPicture } from './underlay'
import { drawUnit, forPlayers, fromAbove, gmOnly, hexColour, LAYERS, layerOf, mapColours, pathFor, type Drawing, type GroundId, type LayerId, type LabelFont, type Look, type Shape, type StampKind, type Terrain } from '../mapDrawing'

export const LOOKS: Record<Look, { label: string; mode: 'ink' | 'colour'; paper?: string; ink?: string }> = {
  parchment: { label: 'Ink on parchment', mode: 'ink', paper: '#ead9b0', ink: '#3a2814' },
  white: { label: 'Ink on white', mode: 'ink', paper: '#f6f2e8', ink: '#15110d' },
  colour: { label: 'Coloured', mode: 'colour' },
}

export const FONTS: Record<LabelFont, { label: string; family: string }> = {
  title: { label: 'Title', family: '"Uncial Antiqua", "IM Fell English", Georgia, serif' },
  region: { label: 'Region (spaced capitals)', family: '"IM Fell English SC", "IM Fell English", Georgia, serif' },
  place: { label: 'Place name (italic)', family: '"IM Fell English", Georgia, serif' },
}

/** The old simple-style symbols, drawn with the nearest library piece on a classic map. */
const STAMP_ASSET: Record<StampKind, string> = {
  city: 'city', town: 'town', village: 'village', castle: 'castle', tower: 'tower', ruins: 'ruins', temple: 'temple', inn: 'town',
  cave: 'city-dot', dungeon: 'city-dot', camp: 'village', ship: 'ship', tree: 'tree', peak: 'mountain', door: 'city-dot', chest: 'city-dot',
  stairs: 'city-dot', skull: 'city-dot', star: 'city-dot', compass: 'compass-rose',
}

/** Darkens a #rrggbb colour by t (0 to 1). */
const shade = (c: string, t: number) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(c.slice(i, i + 2), 16) * (1 - t)).toString(16).padStart(2, '0')).join('')

/**
 * The colours a map's coloured look is painted with: its climate's, with the GM's own over them.
 * A forest colour of the GM's own brings its own darker shade for the far side of the trees.
 */
export function tintOf(d: Pick<Drawing, 'biome' | 'colours'>): Tint {
  const base = Atlas.BIOMES[d.biome ?? 'temperate'] ?? Atlas.BIOMES.temperate
  const own = mapColours(d)
  if (!Object.keys(own).length) return base
  return { ...base, ...own, ...(own.forest ? { forestDark: shade(own.forest, 0.3) } : {}) }
}
/** A word for the map's own colours, so a picture kept from before is redrawn when they change. */
const coloursKey = (d: Pick<Drawing, 'colours'>) => Object.entries(mapColours(d)).map(([k, v]) => `${k}${v}`).join('')

export function styleFor(d: Drawing, W: number, H: number): InkStyle {
  const look = LOOKS[d.look ?? 'parchment']
  const st = Atlas.style(look.mode, d.biome ?? 'temperate', d.shadows !== false)
  st.tint = tintOf(d)
  if (look.paper) st.paper = look.paper
  if (look.ink) st.ink = look.ink
  st.line = Math.min(2.4, Math.max(1, scaleOf(W, H)))
  return st
}

/** Fonts must be loaded before canvas text uses them, or the first render falls back to Georgia. */
let fontsReady: Promise<unknown> | undefined
export function loadMapFonts() {
  fontsReady ??= Promise.race([
    Promise.all(['20px "IM Fell English"', 'italic 20px "IM Fell English"', '20px "IM Fell English SC"', '20px "Uncial Antiqua"'].map((f) => document.fonts.load(f))),
    new Promise((res) => setTimeout(res, 3000)),
  ]).catch(() => {})
  return fontsReady
}

/* ---------------- land: brush strokes → mask → ragged coastline ---------------- */

interface LandShape {
  loops: Point[][]
  path: Path2D
  isLand: (x: number, y: number) => boolean
}

function paintMask(d: Drawing, W: number, H: number, ms: number) {
  const mw = Math.max(2, Math.ceil(W * ms))
  const mh = Math.max(2, Math.ceil(H * ms))
  const c = document.createElement('canvas')
  c.width = mw
  c.height = mh
  const m = c.getContext('2d', { willReadFrequently: true })!
  m.scale(ms, ms)
  m.lineCap = 'round'
  m.lineJoin = 'round'
  m.fillStyle = m.strokeStyle = '#000'
  if (d.background !== 'sea') m.fillRect(-10, -10, W + 20, H + 20)
  const hidden = d.hidden?.includes('land')
  if (!hidden) {
    for (const s of d.shapes) {
      if (s.kind !== 'area') continue
      m.globalCompositeOperation = s.terrain === 'water' ? 'destination-out' : 'source-over'
      m.beginPath()
      s.points.forEach(([x, y], i) => (i ? m.lineTo(x, y) : m.moveTo(x, y)))
      m.closePath()
      m.fill()
    }
    for (const st of d.land ?? []) {
      m.globalCompositeOperation = st.mode === 'water' ? 'destination-out' : 'source-over'
      m.lineWidth = st.size
      m.beginPath()
      if (st.fill) {
        // a shape: all of it, right up to its outline and no further
        st.points.forEach(([x, y], i) => (i ? m.lineTo(x, y) : m.moveTo(x, y)))
        m.closePath()
        m.fill()
      } else if (st.points.length === 1) {
        m.arc(st.points[0][0], st.points[0][1], st.size / 2, 0, Math.PI * 2)
        m.fill()
      } else {
        st.points.forEach(([x, y], i) => (i ? m.lineTo(x, y) : m.moveTo(x, y)))
        m.stroke()
      }
    }
  }
  const data = m.getImageData(0, 0, mw, mh).data
  return { mw, mh, data }
}

function landShape(d: Drawing, W: number, H: number): LandShape {
  const ms = Math.min(1, 1000 / Math.max(W, H))
  const { mw, mh, data } = paintMask(d, W, H, ms)
  const k = scaleOf(W, H)
  const noise = makeNoise(d.seed ?? 1)
  const minArea = (6 * k) ** 2
  // padded well past the coast's wiggle, so land running off the map edge closes out of sight
  const loops = traceLoops(data, mw, mh, ms, Math.ceil(24 * k * ms) + 2)
    .filter((l) => loopArea(l) > minArea)
    .map((l) => roughen(l, k, noise))
    .filter((l) => l.length > 5)
  const path = new Path2D()
  for (const l of loops) {
    l.forEach(([x, y], i) => (i ? path.lineTo(x, y) : path.moveTo(x, y)))
    path.closePath()
  }
  const isLand = (x: number, y: number) => {
    const mx = Math.floor(x * ms)
    const my = Math.floor(y * ms)
    if (mx < 0 || my < 0 || mx >= mw || my >= mh) return d.background !== 'sea'
    return data[(my * mw + mx) * 4 + 3] > 127
  }
  return { loops, path, isLand }
}

/* ---------------- lines ---------------- */

type Area = Extract<Shape, { kind: 'area' }>

/** The tint each simple-style region gets on a coloured classic map. */
const AREA_WASH: Partial<Record<Terrain, keyof Tint>> = {
  grass: 'grass', forest: 'forest', mountains: 'rock', hills: 'grass', swamp: 'grass', desert: 'sand', snow: 'snow', floor: 'rock', wood: 'roof',
}

/**
 * Areas from a map first drawn in the simple style. Plain land and water become coastline; rooms
 * keep an inked outline and regions like forest or desert get a wash (colour) or a dotted edge
 * (ink), so nothing vanishes when the style is switched.
 */
const marked = (s: Area) => !s.smooth || !!AREA_WASH[s.terrain]

function areaPath(s: Area, k: number) {
  const pts = smoothLine([...s.points, s.points[0]], s.smooth, 6 * k)
  const path = new Path2D()
  pts.forEach(([x, y], i) => (i ? path.lineTo(x, y) : path.moveTo(x, y)))
  path.closePath()
  return { pts, path }
}

function drawArea(ctx: CanvasRenderingContext2D, s: Area, st: InkStyle, k: number) {
  const { pts, path } = areaPath(s, k)
  const wash = AREA_WASH[s.terrain]
  ctx.save()
  if (wash && st.mode === 'colour') {
    ctx.globalCompositeOperation = 'multiply'
    ctx.globalAlpha = 0.45
    ctx.fillStyle = st.tint[wash]
    ctx.fill(path)
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'source-over'
  }
  if (!s.smooth) Atlas.inkStroke(ctx, pts, Atlas.rng(hashId(s.id)), { w: 1.6 * st.line, wob: 0.4, taper: 0, color: st.ink })
  else {
    ctx.setLineDash([2 * k, 4 * k])
    ctx.strokeStyle = st.ink
    ctx.globalAlpha = 0.7
    ctx.lineWidth = st.line
    ctx.stroke(path)
  }
  ctx.restore()
}

const mixHex = (a: string, b: string, t: number) => {
  const p = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16))
  const [x, y] = [p(a), p(b)]
  return `#${x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('')}`
}

/** The line moved sideways by d (positive is to the right of the direction it was drawn in). */
function offsetLine(pts: Point[], d: number): Point[] {
  return pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)]
    const b = pts[Math.min(pts.length - 1, i + 1)]
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    return [p[0] - ((b[1] - a[1]) / l) * d, p[1] + ((b[0] - a[0]) / l) * d]
  })
}

/** Evenly spaced points along a line, each with the direction of the line there. */
function along(pts: Point[], step: number): { x: number; y: number; ang: number }[] {
  const out: { x: number; y: number; ang: number }[] = []
  let carry = 0
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1]
    const [x1, y1] = pts[i]
    const d = Math.hypot(x1 - x0, y1 - y0)
    const ang = Math.atan2(y1 - y0, x1 - x0)
    let t = carry
    for (; t < d; t += step) out.push({ x: x0 + ((x1 - x0) * t) / d, y: y0 + ((y1 - y0) * t) / d, ang })
    carry = t - d
  }
  return out
}

const stroke = (ctx: CanvasRenderingContext2D, pts: Point[]) => {
  ctx.beginPath()
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
  ctx.stroke()
}

/** Battle-map lines, seen from above. `u` is the size of a 5 ft square over 70 px. */
function drawBattleLine(ctx: CanvasRenderingContext2D, s: Extract<Shape, { kind: 'line' }>, pts: Point[], st: InkStyle, r: Rng, u: number) {
  const colour = st.mode === 'colour'
  const shadow = st.shadows ? (colour ? 'rgba(40,30,15,.25)' : 'rgba(35,26,16,.16)') : undefined
  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  switch (s.style) {
    case 'fence': {
      const wood = colour ? '#7a5634' : st.ink
      if (shadow) {
        ctx.strokeStyle = shadow
        ctx.lineWidth = 6 * u
        stroke(ctx, pts.map(([x, y]) => [x + 4 * u, y + 4 * u] as Point))
      }
      if (colour) {
        ctx.strokeStyle = wood
        ctx.lineWidth = 5 * u
        stroke(ctx, pts)
      }
      for (const off of [-2.6, 2.6]) Atlas.inkStroke(ctx, offsetLine(pts, off * u), r, { w: 1.3 * st.line, wob: 0.35, taper: 0.1, color: st.ink })
      for (const p of along(pts, 60 * u)) {
        ctx.save()
        ctx.translate(p.x, p.y)
        ctx.rotate(p.ang + Atlas.R(r, -0.15, 0.15))
        ctx.fillStyle = colour ? '#8a643e' : st.paper
        ctx.strokeStyle = st.ink
        ctx.lineWidth = 0.9 * st.line
        const h = 4.5 * u
        ctx.fillRect(-h, -h, 2 * h, 2 * h)
        ctx.strokeRect(-h, -h, 2 * h, 2 * h)
        ctx.beginPath()
        ctx.moveTo(-h * 0.4, -h * 0.4)
        ctx.lineTo(h * 0.4, h * 0.4)
        ctx.stroke()
        ctx.restore()
      }
      break
    }
    case 'hedge': {
      const hw = 20 * u
      const leaf = colour ? st.tint.forest : st.paper
      const dark = colour ? st.tint.forestDark : st.ink
      if (shadow) {
        ctx.strokeStyle = shadow
        ctx.lineWidth = 2 * hw
        stroke(ctx, pts.map(([x, y]) => [x + 7 * u, y + 7 * u] as Point))
      }
      // a bumpy outline: overlapping leaf clumps along both edges, inked, then the insides painted over
      const clumps: { x: number; y: number; rad: number }[] = []
      for (const side of [-1, 1])
        for (const p of along(offsetLine(pts, side * hw * 0.5), 10 * u)) clumps.push({ x: p.x + Atlas.R(r, -2, 2) * u, y: p.y + Atlas.R(r, -2, 2) * u, rad: Atlas.R(r, 8, 12) * u })
      ctx.strokeStyle = st.ink
      ctx.lineWidth = 2 * hw * 0.62 + 2 * st.line
      stroke(ctx, pts)
      ctx.fillStyle = st.ink
      for (const c of clumps) {
        ctx.beginPath()
        ctx.arc(c.x, c.y, c.rad + 1.1 * st.line, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.strokeStyle = leaf
      ctx.lineWidth = 2 * hw * 0.62
      stroke(ctx, pts)
      ctx.fillStyle = leaf
      for (const c of clumps) {
        ctx.beginPath()
        ctx.arc(c.x, c.y, c.rad, 0, Math.PI * 2)
        ctx.fill()
      }
      // leafy marks inside, heavier on the shaded (lower right) side
      ctx.strokeStyle = dark
      ctx.lineWidth = 0.8 * st.line
      ctx.globalAlpha = colour ? 0.7 : 0.75
      ctx.beginPath()
      for (const c of clumps) {
        const a = Atlas.R(r, 0, Math.PI * 2)
        ctx.moveTo(c.x + Math.cos(a) * c.rad * 0.5, c.y + Math.sin(a) * c.rad * 0.5)
        ctx.arc(c.x, c.y, c.rad * 0.5, a, a + Atlas.R(r, 1, 2))
        if (r() < 0.5) {
          ctx.moveTo(c.x + c.rad * 0.2, c.y + c.rad * 0.65)
          ctx.arc(c.x + c.rad * 0.1, c.y + c.rad * 0.1, c.rad * 0.6, 0.4, 1.6)
        }
      }
      ctx.stroke()
      break
    }
    case 'cliff': {
      // the drop is to the right of the direction the line was drawn: hachures running down the face
      if (colour) {
        ctx.strokeStyle = 'rgba(90,80,64,.35)'
        ctx.lineWidth = 36 * u
        stroke(ctx, offsetLine(pts, 18 * u))
        ctx.strokeStyle = 'rgba(70,60,48,.3)'
        ctx.lineWidth = 12 * u
        stroke(ctx, offsetLine(pts, 7 * u))
      }
      const samples = along(pts, 4 * u)
      samples.forEach((p, i) => {
        const len = (14 + 18 * Math.abs(Math.sin(i * 0.23) * Math.cos(i * 0.07)) + Atlas.R(r, 0, 6)) * u
        const a = p.ang + Math.PI / 2 + Atlas.R(r, -0.12, 0.12)
        Atlas.inkStroke(
          ctx,
          [
            [p.x, p.y],
            [p.x + Math.cos(a) * len, p.y + Math.sin(a) * len],
          ],
          r,
          { w: (i % 3 ? 0.9 : 1.4) * st.line, wob: 0.3, taper: 0.9, color: st.ink },
        )
      })
      Atlas.inkStroke(ctx, pts, r, { w: 3 * st.line, wob: 0.6, taper: 0.1, color: st.ink })
      break
    }
    case 'wall': {
      // a dry-stone wall: two courses of rough stones between inked edges
      const hw = 13 * u
      if (shadow) {
        ctx.strokeStyle = shadow
        ctx.lineWidth = 2 * hw
        stroke(ctx, pts.map(([x, y]) => [x + 6 * u, y + 6 * u] as Point))
      }
      const stoneCol = colour ? groundColour('stone', st.tint) : st.paper
      ctx.strokeStyle = st.ink
      ctx.lineWidth = 2 * hw + 2.4 * st.line
      stroke(ctx, pts)
      ctx.strokeStyle = stoneCol
      ctx.lineWidth = 2 * hw
      stroke(ctx, pts)
      ctx.lineWidth = 0.9 * st.line
      for (const course of [-0.5, 0.5]) {
        let carry = 0
        for (const p of along(offsetLine(pts, course * hw), 2 * u)) {
          carry -= 2 * u
          if (carry > 0) continue
          const len = Atlas.R(r, 14, 24) * u
          carry = len
          const nx = -Math.sin(p.ang)
          const ny = Math.cos(p.ang)
          const tx = Math.cos(p.ang)
          const ty = Math.sin(p.ang)
          const hh = hw * 0.46
          const q: Point[] = [
            [p.x + nx * hh * Atlas.R(r, 0.8, 1) + tx * 1.5 * u, p.y + ny * hh * Atlas.R(r, 0.8, 1) + ty * 1.5 * u],
            [p.x + nx * hh * Atlas.R(r, 0.8, 1) + tx * (len - 1.5 * u), p.y + ny * hh * Atlas.R(r, 0.8, 1) + ty * (len - 1.5 * u)],
            [p.x - nx * hh * Atlas.R(r, 0.8, 1) + tx * (len - 1.5 * u), p.y - ny * hh * Atlas.R(r, 0.8, 1) + ty * (len - 1.5 * u)],
            [p.x - nx * hh * Atlas.R(r, 0.8, 1) + tx * 1.5 * u, p.y - ny * hh * Atlas.R(r, 0.8, 1) + ty * 1.5 * u],
          ]
          Atlas.poly(ctx, q)
          ctx.fillStyle = colour ? mixHex(stoneCol, r() < 0.5 ? '#6f6656' : '#f4ecdc', Atlas.R(r, 0, 0.3)) : st.paper
          ctx.fill()
          ctx.strokeStyle = st.ink
          ctx.globalAlpha = 0.85
          ctx.stroke()
          ctx.globalAlpha = 1
        }
      }
      break
    }
    case 'dwall':
      // an inner wall drawn like the walls round rooms
      ctx.strokeStyle = st.ink
      ctx.lineWidth = Math.max(3, 8.4 * u)
      stroke(ctx, Atlas.wobble(pts, r, 0.3 * u, 9 * u))
      break
    default:
      Atlas.inkStroke(ctx, pts, r, { w: 1.8 * st.line, wob: 0.5, taper: 0.6, color: st.ink })
  }
  ctx.restore()
}

/**
 * The walls round a battle map's rooms. Underground they're a heavy pen line, with the room's floor a
 * little shadowed along them (colour); above ground they're stone walls. Doors leave gaps in them.
 */
function drawRoomWalls(ctx: CanvasRenderingContext2D, rm: RoomMap, d: Drawing, W: number, H: number, st: InkStyle, rock: boolean) {
  const g = d.gridSize || 70
  const u = g / 70
  const r = Atlas.rng((d.seed ?? 1) * 17 + 5)
  const loop = (l: Point[]): Point[] => [...l, l[0]]
  ctx.save()
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  if (rock && st.mode === 'colour' && st.shadows) {
    ctx.save()
    ctx.clip(rm.path, 'evenodd')
    ctx.translate(0.05 * g, 0.07 * g)
    ctx.strokeStyle = 'rgb(40,30,15)'
    for (const [w, a] of [[0.55, 0.06], [0.36, 0.07], [0.2, 0.09]]) {
      ctx.globalAlpha = a
      ctx.lineWidth = w * g
      for (const l of rm.walls) stroke(ctx, loop(l))
      for (const l of rm.inner) stroke(ctx, l)
    }
    ctx.restore()
  }
  const gaps = doorGaps(d, W, H, rock ? 0.2 * g : 30 * u)
  if (gaps) ctx.clip(gaps, 'evenodd')
  if (rock) {
    ctx.strokeStyle = st.ink
    ctx.lineWidth = Math.max(3, 8.4 * u)
    for (const l of rm.walls) stroke(ctx, Atlas.wobble(loop(l), r, 0.3 * u, 9 * u))
    for (const l of rm.inner) stroke(ctx, Atlas.wobble(l, r, 0.3 * u, 9 * u))
  } else {
    const wall = { id: 'room', kind: 'line', style: 'wall', points: [], smooth: false } as const
    for (const l of rm.walls) drawBattleLine(ctx, { ...wall, points: [] }, loop(l), st, r, u)
    for (const l of rm.inner) drawBattleLine(ctx, { ...wall, points: [] }, l, st, r, u)
  }
  ctx.restore()
}

type Line = Extract<Shape, { kind: 'line' }>

/** A street is 20 ft wide unless it says otherwise, a river on a town map 50 ft; a town wall is 10 ft thick and its towers 30 ft across. */
export const streetWidth = (s: Line, d: Drawing) => s.width ?? 4 * (d.gridSize || 70)
export const riverWidth = (s: Line, d: Drawing) => s.width ?? 10 * (d.gridSize || 70)
export const townWallHalf = (d: Drawing) => (d.gridSize || 70)
const towerSize = (d: Drawing) => 6 * (d.gridSize || 70)

/**
 * Streets: a band of beaten earth or cobbles between inked edges. All the edges go down before any
 * of the surfaces, so where streets meet or cross they open into one another.
 */
function drawStreets(ctx: CanvasRenderingContext2D, lines: Line[], d: Drawing, st: InkStyle, k: number) {
  if (!lines.length) return
  const colour = st.mode === 'colour'
  const ways = lines.map((s) => {
    const r = Atlas.rng(hashId(s.id))
    const w = streetWidth(s, d)
    return { r, w, pts: Atlas.wobble(smoothLine(s.points, s.smooth, 6 * k), r, Math.min(1.2, w * 0.03), Math.max(6, w * 0.6)) }
  })
  const surface = colour ? mixHex(groundColour('dirt', st.tint), groundColour('paving', st.tint), 0.45) : st.paper
  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.strokeStyle = st.ink
  for (const w of ways) {
    ctx.lineWidth = w.w + 2.4 * st.line
    stroke(ctx, w.pts)
  }
  ctx.strokeStyle = surface
  for (const w of ways) {
    ctx.lineWidth = w.w
    stroke(ctx, w.pts)
  }
  // worn into the middle in colour; a light stipple of cobbles in both looks
  if (colour) {
    ctx.strokeStyle = mixHex(surface, '#f4ead2', 0.25)
    ctx.globalAlpha = 0.5
    for (const w of ways) {
      ctx.lineWidth = w.w * 0.45
      stroke(ctx, w.pts)
    }
    ctx.globalAlpha = 1
  }
  ctx.fillStyle = colour ? mixHex(surface, '#3a2c1c', 0.45) : st.ink
  for (const w of ways) {
    ctx.globalAlpha = colour ? 0.35 : 0.4
    const dot = Math.max(0.5, 0.45 * st.line)
    for (const p of along(w.pts, Math.max(2, 9 / Math.max(1, w.w / 12)))) {
      const off = (w.r() - 0.5) * w.w * 0.8
      ctx.beginPath()
      ctx.arc(p.x - Math.sin(p.ang) * off, p.y + Math.cos(p.ang) * off, dot * (0.6 + w.r() * 0.6), 0, Math.PI * 2)
      ctx.fill()
    }
  }
  ctx.restore()
}

/**
 * Rivers on a town map: a band of water at its true width between inked banks, with a darker
 * channel down the middle in colour and broken ripple lines in both looks. Streets drawn over one
 * read as bridges.
 */
function drawTownRivers(ctx: CanvasRenderingContext2D, lines: Line[], d: Drawing, st: InkStyle, k: number, land?: Path2D) {
  if (!lines.length) return
  const colour = st.mode === 'colour'
  const water = colour ? groundColour('water', st.tint) : st.paper
  const ways = lines.map((s) => {
    const r = Atlas.rng(hashId(s.id))
    const w = riverWidth(s, d)
    return { r, w, pts: Atlas.wobble(smoothLine(s.points, s.smooth, 6 * k), r, Math.min(2, w * 0.03), Math.max(10, w * 0.8)) }
  })
  ctx.save()
  // a river ends where it meets the sea
  if (land) ctx.clip(land, 'evenodd')
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.strokeStyle = st.ink
  for (const w of ways) {
    ctx.lineWidth = w.w + 2.6 * st.line
    stroke(ctx, w.pts)
  }
  ctx.strokeStyle = water
  for (const w of ways) {
    ctx.lineWidth = w.w
    stroke(ctx, w.pts)
  }
  if (colour) {
    ctx.strokeStyle = mixHex(water, '#1f3f55', 0.35)
    ctx.globalAlpha = 0.35
    for (const w of ways) {
      ctx.lineWidth = w.w * 0.45
      stroke(ctx, w.pts)
    }
    ctx.globalAlpha = 1
  }
  // ripples: broken strokes along the flow, closer together in ink where there's no colour to say water
  ctx.strokeStyle = colour ? mixHex(water, '#1f3f55', 0.6) : st.ink
  ctx.lineWidth = 0.7 * st.line
  for (const w of ways) {
    ctx.globalAlpha = colour ? 0.45 : 0.6
    for (const f of colour ? [-0.3, 0.3] : [-0.34, -0.12, 0.1, 0.32]) {
      ctx.setLineDash([w.w * (colour ? 0.5 : 0.3), w.w * (0.3 + w.r() * 0.3)])
      ctx.lineDashOffset = w.r() * w.w
      stroke(ctx, offsetLine(w.pts, f * w.w))
    }
  }
  ctx.restore()
}

/** Which side of a wall is outside the town: the side away from the ground it closes round. +1 is to the right of the way it was drawn. */
function outsideOf(pts: Point[]): 1 | -1 {
  let area = 0
  for (let i = 0; i < pts.length; i++) {
    const [a, b] = [pts[i], pts[(i + 1) % pts.length]]
    area += a[0] * b[1] - b[0] * a[1]
  }
  // drawn clockwise on screen (y down), the inside is to the right
  return area > 0 ? -1 : 1
}

/** Something standing up on a bird's-eye town map, drawn back to front: `at` is how far down the map it stands. */
export type Standing = { at: number; draw: () => void }
/** How far down the map a piece stands, for drawing back to front. Towers and gatehouses come just after the wall they sit on. */
const depthOf = (p: Piece) => p.at[1] + (p.asset === 'ct-wall-tower' || p.asset === 'ct-gatehouse' ? p.size * 0.3 : 0)
/** How tall a town wall stands on a bird's-eye map, in map pixels. */
export const townWallHeight = (d: Drawing) => 3.2 * townWallHalf(d)

/**
 * Town walls standing up: the ground shadow now, then each short length of wall (its face towards you, the wall walk on top
 * and the merlons along the outer edge) queued to be drawn in depth order with the houses, so a wall hides what's behind it
 * and is hidden by what's in front.
 */
function birdTownWalls(ctx: CanvasRenderingContext2D, walls: { pts: Point[]; closed: boolean; out: 1 | -1 }[], d: Drawing, st: InkStyle, stone: string, gates: Extract<Shape, { kind: 'asset' }>[], standing: Standing[], towers: { at: Point; r: number }[]) {
  const colour = st.mode === 'colour'
  const hw = townWallHalf(d)
  const Hw = townWallHeight(d)
  const step = 2.5 * hw
  const inGate = (x: number, y: number) =>
    gates.some((g) => {
      const a = ((g.turn ?? 0) * Math.PI) / 180
      const [dx, dy] = [x - g.at[0], y - g.at[1]]
      const lx = dx * Math.cos(a) + dy * Math.sin(a)
      const ly = -dx * Math.sin(a) + dy * Math.cos(a)
      return Math.abs(lx) < g.size * 0.44 && Math.abs(ly) < g.size * 0.3
    })
  const lift = ([x, y]: Point, z: number): Point => [x, y - z]
  const quad = (q: Point[]) => {
    ctx.beginPath()
    q.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
    ctx.closePath()
  }
  const shadeCol = colour ? mixHex(stone, '#3a3128', 0.35) : st.paper
  const merlon = hw * 0.75
  for (const w of walls) {
    const pts = w.closed ? [...w.pts, w.pts[0]] : w.pts
    // a soft shadow on the ground, thrown to the right like the houses'
    if (st.shadows) {
      ctx.save()
      ctx.lineCap = 'butt'
      ctx.strokeStyle = colour ? 'rgba(40,30,15,.22)' : 'rgba(35,26,16,.14)'
      ctx.lineWidth = 2 * hw
      ctx.beginPath()
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(x + Hw * 0.45, y + Hw * 0.14) : ctx.moveTo(x + Hw * 0.45, y + Hw * 0.14)))
      ctx.stroke()
      ctx.restore()
    }
    for (let i = 1; i < pts.length; i++) {
      const [a, b] = [pts[i - 1], pts[i]]
      const len = Math.hypot(b[0] - a[0], b[1] - a[1])
      if (len < 0.5) continue
      const n = Math.max(1, Math.ceil(len / step))
      const [ux, uy] = [(b[0] - a[0]) / len, (b[1] - a[1]) / len]
      // to the right of the way the wall runs
      const [nx, ny] = [-uy, ux]
      for (let j = 0; j < n; j++) {
        const p0: Point = [a[0] + ((b[0] - a[0]) * j) / n, a[1] + ((b[1] - a[1]) * j) / n]
        const p1: Point = [a[0] + ((b[0] - a[0]) * (j + 1)) / n, a[1] + ((b[1] - a[1]) * (j + 1)) / n]
        const mid: Point = [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2]
        if (inGate(mid[0], mid[1])) continue
        // a hair longer than the step, so lengths meet without a seam
        const e = 0.6
        const q0: Point = [p0[0] - ux * e, p0[1] - uy * e]
        const q1: Point = [p1[0] + ux * e, p1[1] + uy * e]
        const R0: Point = [q0[0] + nx * hw, q0[1] + ny * hw]
        const R1: Point = [q1[0] + nx * hw, q1[1] + ny * hw]
        const L0: Point = [q0[0] - nx * hw, q0[1] - ny * hw]
        const L1: Point = [q1[0] - nx * hw, q1[1] - ny * hw]
        standing.push({
          at: mid[1],
          draw: () => {
            // a length inside a wall tower is hidden by it (the towers are only all known once the walls are laid out)
            if (towers.some((t) => Math.hypot(t.at[0] - mid[0], t.at[1] - mid[1]) < t.r)) return
            ctx.save()
            ctx.lineJoin = 'round'
            // the face that turns towards you (the one whose outward side points down the map)
            const [f0, f1, fn] = ny > 0 ? [R0, R1, [nx, ny]] : [L0, L1, [-nx, -ny]]
            const away = fn[0] * SIDE_LIGHT[0] + fn[1] * SIDE_LIGHT[1]
            quad([f0, f1, lift(f1, Hw), lift(f0, Hw)])
            ctx.fillStyle = away > 0.35 ? shadeCol : stone
            ctx.fill()
            if (!colour || away > 0.35) {
              // coursing, and vertical hatching on the shaded face
              ctx.save()
              ctx.clip()
              ctx.strokeStyle = st.ink
              ctx.lineWidth = 0.5 * st.line
              ctx.globalAlpha = away > 0.35 ? 0.55 : 0.3
              ctx.beginPath()
              const g = away > 0.35 ? 2.2 : 4
              for (let t = 0; t <= len / n + 1; t += g) {
                const x = f0[0] + ux * t
                const y = f0[1] + uy * t
                ctx.moveTo(x, y)
                ctx.lineTo(x, y - Hw)
              }
              ctx.stroke()
              ctx.restore()
            }
            ctx.strokeStyle = st.ink
            ctx.lineWidth = 1.1 * st.line
            ctx.beginPath()
            ctx.moveTo(...f0)
            ctx.lineTo(...f1)
            ctx.stroke()
            // the wall walk on top, the parapet on the outer edge
            const top = [lift(R0, Hw), lift(R1, Hw), lift(L1, Hw), lift(L0, Hw)]
            quad(top)
            ctx.fillStyle = colour ? mixHex(stone, '#ffffff', 0.12) : st.paper
            ctx.fill()
            ctx.lineWidth = 0.9 * st.line
            ctx.beginPath()
            ctx.moveTo(...top[0])
            ctx.lineTo(...top[1])
            ctx.moveTo(...top[3])
            ctx.lineTo(...top[2])
            ctx.stroke()
            const [o0, o1] = w.out > 0 ? [R0, R1] : [L0, L1]
            const segLen = Math.hypot(o1[0] - o0[0], o1[1] - o0[1])
            ctx.fillStyle = colour ? mixHex(stone, '#3a3128', 0.12) : st.paper
            for (let t = merlon * 0.3; t + merlon * 0.55 <= segLen; t += merlon * 1.35) {
              const m0: Point = [o0[0] + ux * t, o0[1] + uy * t]
              const m1: Point = [o0[0] + ux * (t + merlon * 0.75), o0[1] + uy * (t + merlon * 0.75)]
              const block = [lift(m0, Hw), lift(m1, Hw), lift(m1, Hw + merlon), lift(m0, Hw + merlon)]
              quad(block)
              ctx.fill()
              ctx.stroke()
            }
            // the side edges of the face
            ctx.lineWidth = 0.9 * st.line
            ctx.beginPath()
            ctx.moveTo(...f0)
            ctx.lineTo(...lift(f0, Hw))
            ctx.moveTo(...f1)
            ctx.lineTo(...lift(f1, Hw))
            ctx.globalAlpha = 0.5
            ctx.stroke()
            ctx.restore()
          },
        })
      }
    }
  }
}

/**
 * Town walls: a thick band of stone with a crenellated parapet on the outside and a walk along the
 * top, with towers at the corners and along long runs. Gatehouses leave a gap and stand in it.
 */
function drawTownWalls(ctx: CanvasRenderingContext2D, lines: Line[], d: Drawing, W: number, H: number, st: InkStyle, k: number, standing?: Standing[]) {
  if (!lines.length) return
  const colour = st.mode === 'colour'
  const hw = townWallHalf(d)
  const stone = colour ? mixHex(groundColour('stone', st.tint), '#efe7d6', 0.35) : st.paper
  const gaps = doorGaps(d, W, H, 3 * hw, 'gates')
  const gates = d.shapes.filter((s): s is Extract<Shape, { kind: 'asset' }> => s.kind === 'asset' && s.asset === 'ct-gatehouse')
  ctx.save()
  ctx.lineCap = 'butt'
  ctx.lineJoin = 'miter'
  if (gaps) ctx.clip(gaps, 'evenodd')
  const walls = lines.map((s) => {
    let pts = smoothLine(s.points, s.smooth, 6 * k)
    // a wall that comes back to where it started goes all the way round, with no join showing
    const closed = pts.length > 3 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < hw * 2
    if (closed) pts = pts.slice(0, -1)
    return { s, pts, closed, out: outsideOf(pts), r: Atlas.rng(hashId(s.id)) }
  })
  const draw = (pts: Point[], closed: boolean) => {
    ctx.beginPath()
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
    if (closed) ctx.closePath()
    ctx.stroke()
  }
  const offset = (pts: Point[], by: number, closed: boolean) => (closed ? offsetLine([pts[pts.length - 1], ...pts, pts[0]], by).slice(1, -1) : offsetLine(pts, by))
  // wall towers the walls give way to in bird's-eye: the ones put down by hand now, the ones along the walls as they're placed
  const towers = d.shapes.flatMap((s) => (s.kind === 'asset' && s.asset === 'ct-wall-tower' ? [{ at: s.at, r: s.size * 0.42 }] : []))
  if (standing) {
    ctx.restore()
    birdTownWalls(ctx, walls, d, st, stone, gates, standing, towers)
  }
  if (standing) {
    // the shadows went down with the walls; only the towers are left
  } else if (st.shadows)
    for (const w of walls) {
      ctx.strokeStyle = colour ? 'rgba(40,30,15,.25)' : 'rgba(35,26,16,.16)'
      ctx.lineWidth = 2 * hw
      draw(w.pts.map(([x, y]) => [x + 0.6 * hw, y + 0.8 * hw] as Point), w.closed)
    }
  for (const w of standing ? [] : walls) {
    ctx.strokeStyle = st.ink
    ctx.lineWidth = 2 * hw + 2.4 * st.line
    draw(w.pts, w.closed)
  }
  for (const w of standing ? [] : walls) {
    ctx.strokeStyle = stone
    ctx.lineWidth = 2 * hw
    draw(w.pts, w.closed)
    // the parapet: merlons along the outer edge, and the inner edge of the wall walk
    ctx.strokeStyle = colour ? mixHex(stone, '#3a3128', 0.55) : st.ink
    ctx.lineWidth = hw * 0.55
    ctx.setLineDash([hw * 0.7, hw * 0.55])
    draw(offset(w.pts, w.out * hw * 0.62, w.closed), w.closed)
    ctx.setLineDash([])
    ctx.strokeStyle = st.ink
    ctx.lineWidth = 0.8 * st.line
    ctx.globalAlpha = 0.7
    draw(offset(w.pts, -w.out * hw * 0.25, w.closed), w.closed)
    ctx.globalAlpha = 1
    // the shaded face: a few hatch strokes along the side away from the light
    if (!colour) {
      ctx.lineWidth = 0.6 * st.line
      ctx.globalAlpha = 0.55
      for (const p of along(w.closed ? [...w.pts, w.pts[0]] : w.pts, Math.max(2.2, 1.6 * st.line))) {
        const facing = -Math.sin(p.ang) * 0.62 + Math.cos(p.ang) * 0.78
        if (Math.abs(facing) < 0.2) continue
        const nx = -Math.sin(p.ang) * Math.sign(facing)
        const ny = Math.cos(p.ang) * Math.sign(facing)
        ctx.beginPath()
        ctx.moveTo(p.x + nx * hw * 0.55, p.y + ny * hw * 0.55)
        ctx.lineTo(p.x + nx * hw * 0.95, p.y + ny * hw * 0.95)
        ctx.stroke()
      }
      ctx.globalAlpha = 1
    }
  }
  if (!standing) ctx.restore()
  // towers at the corners and every 160 ft or so, turned to the wall, kept clear of the gatehouses
  const size = towerSize(d)
  const spacing = 32 * (d.gridSize || 70)
  for (const w of walls) {
    const variant = w.s.towers ?? 0
    if (variant < 0) continue
    const { closed } = w
    const pts = closed ? [...w.pts, w.pts[0]] : w.pts
    const spots: { at: Point; ang: number }[] = []
    for (let i = 0; i < pts.length; i++) {
      const prev = pts[i - 1] ?? (closed ? pts[pts.length - 2] : undefined)
      const next = pts[i + 1] ?? (closed ? pts[1] : undefined)
      if (closed && i === pts.length - 1) continue
      if (!prev || !next) {
        // the ends of a wall that doesn't close
        const [a, b] = prev ? [prev, pts[i]] : [pts[i], next!]
        spots.push({ at: pts[i], ang: Math.atan2(b[1] - a[1], b[0] - a[0]) })
        continue
      }
      const a0 = Math.atan2(pts[i][1] - prev[1], pts[i][0] - prev[0])
      const a1 = Math.atan2(next[1] - pts[i][1], next[0] - pts[i][0])
      let bend = Math.abs(a1 - a0)
      if (bend > Math.PI) bend = 2 * Math.PI - bend
      if (bend > 0.4) spots.push({ at: pts[i], ang: Math.atan2(Math.sin(a0) + Math.sin(a1), Math.cos(a0) + Math.cos(a1)) })
    }
    // along long straight runs
    for (let i = 1; i < pts.length; i++) {
      const [a, b] = [pts[i - 1], pts[i]]
      const len = Math.hypot(b[0] - a[0], b[1] - a[1])
      const n = Math.floor(len / spacing)
      for (let j = 1; j <= n; j++) {
        const t = j / (n + 1)
        spots.push({ at: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], ang: Math.atan2(b[1] - a[1], b[0] - a[0]) })
      }
    }
    const placed: Point[] = []
    for (const spot of spots) {
      if (gates.some((g) => Math.hypot(g.at[0] - spot.at[0], g.at[1] - spot.at[1]) < (g.size + size) * 0.55)) continue
      if (placed.some((q) => Math.hypot(q[0] - spot.at[0], q[1] - spot.at[1]) < size * 1.2)) continue
      placed.push(spot.at)
      // the tower's outward side (-y) faces out of the town
      const turn = ((spot.ang + (w.out > 0 ? Math.PI : 0)) * 180) / Math.PI
      const tower: Piece = { id: `${w.s.id}-t${placed.length}`, asset: 'ct-wall-tower', at: spot.at, size, seed: hashId(w.s.id) + placed.length, variant, flip: false, turn: ((turn % 360) + 360) % 360 }
      if (Atlas.assets['ct-wall-tower'] && standing) {
        towers.push({ at: tower.at, r: size * 0.42 })
        standing.push({ at: depthOf(tower), draw: () => drawPiece(ctx, tower, st) })
      }
      else if (Atlas.assets['ct-wall-tower']) drawPiece(ctx, tower, st)
      else {
        ctx.beginPath()
        ctx.arc(spot.at[0], spot.at[1], size * 0.4, 0, Math.PI * 2)
        ctx.fillStyle = stone
        ctx.fill()
        ctx.strokeStyle = st.ink
        ctx.lineWidth = 1.6 * st.line
        ctx.stroke()
      }
    }
  }
}

function drawLine(ctx: CanvasRenderingContext2D, s: Extract<Shape, { kind: 'line' }>, st: InkStyle, k: number, battleUnit?: number) {
  const r = Atlas.rng(hashId(s.id))
  const pts = smoothLine(s.points, s.smooth, 6 * k)
  const T = Atlas.terrain
  if (battleUnit && ['fence', 'hedge', 'cliff', 'wall', 'dwall', 'ink'].includes(s.style)) return drawBattleLine(ctx, s, pts, st, r, battleUnit)
  switch (s.style) {
    case 'river':
      T.river(ctx, pts, r, st, { w0: 0.5, w1: 3 })
      break
    case 'road':
      T.road(ctx, pts, r, st, { gap: 5.5 * st.line, size: 1.05 })
      break
    case 'path': {
      ctx.save()
      ctx.setLineDash([4 * k, 5 * k])
      ctx.strokeStyle = st.ink
      ctx.lineWidth = 1.1 * st.line
      ctx.globalAlpha = 0.85
      ctx.beginPath()
      Atlas.wobble(pts, r, 0.5, 8).forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
      ctx.stroke()
      ctx.restore()
      break
    }
    case 'border':
      T.border(ctx, pts, r, st)
      break
    case 'wall':
      Atlas.inkStroke(ctx, pts, r, { w: 5 * k, wob: 0.4, taper: 0.1, color: st.ink })
      break
    case 'ink':
      Atlas.inkStroke(ctx, pts, r, { w: 1.8 * st.line, wob: 0.5, taper: 0.6, color: st.ink })
      break
    default:
      // fences, hedges and cliffs are drawn small on world maps
      drawBattleLine(ctx, s, pts, st, r, 0.5 * st.line)
  }
}

/* ---------------- pieces and labels ---------------- */

/** On battle maps the old symbols that have a top-down piece use it. */
const STAMP_BATTLE: Partial<Record<StampKind, string>> = { tree: 'bm-tree', camp: 'bm-tent', chest: 'bm-chest', ship: 'bm-rowboat', inn: 'bm-house', temple: 'bm-chapel', tower: 'bm-tower', ruins: 'bm-ruin' }

export interface Piece {
  id: string
  asset: string
  at: Point
  size: number
  seed: number
  variant: number
  flip: boolean
  /** Degrees clockwise. Only pieces seen from above (or map furniture) turn; side-on ones stay upright. */
  turn?: number
  /** A piece from the GM's own map pack that takes on the map's look and climate. */
  tint?: boolean
  /** A pack piece's condition (damaged, burned…), when it comes in several. */
  state?: string
}

export const pieceOf = (s: Shape, battle = false): Piece | undefined =>
  s.kind === 'asset'
    ? { id: s.id, asset: s.asset, at: s.at, size: s.size, seed: s.seed, variant: s.variant, flip: !!s.flip, turn: s.turn, ...(s.tint ? { tint: true } : {}), ...(s.state ? { state: s.state } : {}) }
    : s.kind === 'stamp'
      ? {
          id: s.id,
          asset: (battle && STAMP_BATTLE[s.stamp] && Atlas.assets[STAMP_BATTLE[s.stamp]!] ? STAMP_BATTLE[s.stamp] : undefined) ?? STAMP_ASSET[s.stamp],
          at: s.at,
          size: s.size,
          seed: hashId(s.id),
          variant: hashId(s.id) % 8,
          flip: false,
        }
      : undefined

/** Rough area a piece covers, [x, y, w, h], for clicking and selecting. */
export function pieceBox(p: Piece): [number, number, number, number] {
  const def = Atlas.assets[p.asset]
  const s = p.size
  // pieces from the GM's own packs are as tall as their picture
  const aspect = def?.aspect?.(p.variant)
  if (def?.view === 'side') {
    const w = aspect ? s / aspect : def.category === 'settlements' || def.category === 'landmarks' ? s * 1.6 : s
    return [p.at[0] - w / 2, p.at[1] - s, w, s * 1.05]
  }
  const h = aspect ? s * aspect : p.asset === 'cartouche' ? s / 2 : p.asset === 'scale-bar' ? s / 3 : s
  return [p.at[0] - s / 2, p.at[1] - h / 2, s, h]
}

/** Whether a piece can be turned: side-on pieces (mountains, towns) always stand upright. */
export const canTurn = (asset: string) => !!Atlas.assets[asset] && Atlas.assets[asset].view !== 'side'

/** How far a piece is turned, in radians, or 0 when it isn't (or can't be). */
const turnOf = (p: Piece) => (p.turn && canTurn(p.asset) ? ((((p.turn % 360) + 360) % 360) * Math.PI) / 180 : 0)

/** The outline of the area a piece covers, as map points, turned with it. Used for clicking it as a pin. */
export function pieceOutline(p: Piece): Point[] {
  const [x, y, w, h] = pieceBox(p)
  const a = turnOf(p)
  const cx = x + w / 2
  const cy = y + h / 2
  // a little inside the box, so neighbouring linked pieces don't overlap much
  const k = Atlas.assets[p.asset]?.view === 'side' ? 1 : 0.85
  return [
    [-w / 2, -h / 2],
    [w / 2, -h / 2],
    [w / 2, h / 2],
    [-w / 2, h / 2],
  ].map(([dx, dy]) => [cx + (dx * Math.cos(a) - dy * Math.sin(a)) * k, cy + (dx * Math.sin(a) + dy * Math.cos(a)) * k] as Point)
}

export function drawPiece(ctx: CanvasRenderingContext2D, p: Piece, st: InkStyle) {
  const def = Atlas.assets[p.asset]
  if (!def) return
  if (!p.tint && !p.state) return drawPieceAsIs(ctx, p, st, def)
  Atlas.packTint = p.tint || undefined
  Atlas.packState = p.state
  try {
    drawPieceAsIs(ctx, p, st, def)
  } finally {
    Atlas.packTint = undefined
    Atlas.packState = undefined
  }
}

function drawPieceAsIs(ctx: CanvasRenderingContext2D, p: Piece, st: InkStyle, def: (typeof Atlas.assets)[string]) {
  const variant = ((p.variant % 8) + 8) % 8
  if (Atlas.bird && def.category?.startsWith('bm-trees')) return drawStandingTree(ctx, p, st, variant)
  const a = turnOf(p)
  if (a) return drawTurned(ctx, p, st, a, variant)
  ctx.save()
  if (p.flip) {
    ctx.translate(p.at[0], 0)
    ctx.scale(-1, 1)
    ctx.translate(-p.at[0], 0)
  }
  if (Atlas.bird) birdFrame(0, !!p.flip)
  try {
    def.draw(ctx, p.at[0], p.at[1], p.size, Atlas.rng(p.seed), st, variant)
  } catch (e) {
    console.warn('Map piece failed to draw', p.asset, e)
  }
  ctx.restore()
}

/** Bird's-eye town maps: the light walls are shaded by, from the left and a little behind, in map terms. */
const SIDE_LIGHT: [number, number] = [0.95, 0.3]
/** Tell a town piece which way is up the screen and where the wall light comes from, in its own (turned, mirrored) frame. */
function birdFrame(a: number, flip: boolean) {
  const [c, s] = [Math.cos(a), Math.sin(a)]
  const [lx, ly] = [SIDE_LIGHT[0] * c + SIDE_LIGHT[1] * s, -SIDE_LIGHT[0] * s + SIDE_LIGHT[1] * c]
  Atlas.up = [flip ? s : -s, -c]
  Atlas.sideLight = [flip ? -lx : lx, ly]
}

/** A tree on a bird's-eye town map: its shadow on the ground, a trunk, and the crown seen from above, held up on the trunk. */
function drawStandingTree(ctx: CanvasRenderingContext2D, p: Piece, st: InkStyle, variant: number) {
  const def = Atlas.assets[p.asset]
  const h = p.size * 0.42 * (Atlas.bird ?? 1)
  const [x, y] = p.at
  if (st.shadows) {
    ctx.save()
    ctx.fillStyle = st.mode === 'colour' ? 'rgba(40,30,15,.22)' : 'rgba(35,26,16,.14)'
    ctx.beginPath()
    ctx.ellipse(x + h * 0.55, y + h * 0.12, p.size * 0.42, p.size * 0.24, 0.25, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
  }
  ctx.save()
  ctx.strokeStyle = st.ink
  ctx.lineCap = 'round'
  ctx.lineWidth = Math.max(1.2, p.size * 0.07)
  ctx.beginPath()
  ctx.moveTo(x, y)
  ctx.lineTo(x, y - h)
  ctx.stroke()
  ctx.translate(x, y - h)
  const a = turnOf(p)
  if (a) ctx.rotate(a)
  if (p.flip) ctx.scale(-1, 1)
  try {
    def.draw(ctx, 0, 0, p.size, Atlas.rng(p.seed), { ...st, shadows: false }, variant)
  } catch (e) {
    console.warn('Map piece failed to draw', p.asset, e)
  }
  ctx.restore()
}

let hatchTile: { key: string; tile: HTMLCanvasElement } | undefined
/** The way shade and cast shadows fall on the map: down and to the right. */
const LIGHT: [number, number] = [0.62, 0.78]

/**
 * A turned piece. Its own cast shadow would turn with it and fall the wrong way, so the piece is
 * drawn without one on a little canvas of its own, and a shadow of its outline is laid down-right
 * under it, where the light says it belongs. Town pieces know how to shade themselves for any
 * light, so they are drawn straight onto the map, turned, with the light turned back the other way.
 */
function drawTurned(ctx: CanvasRenderingContext2D, p: Piece, st: InkStyle, a: number, variant: number) {
  const def = Atlas.assets[p.asset]
  if (def.category?.startsWith('ct-')) {
    const [c, s] = [Math.cos(a), Math.sin(a)]
    const [lx, ly] = [LIGHT[0] * c + LIGHT[1] * s, -LIGHT[0] * s + LIGHT[1] * c]
    ctx.save()
    ctx.translate(p.at[0], p.at[1])
    ctx.rotate(a)
    if (p.flip) ctx.scale(-1, 1)
    Atlas.light = [p.flip ? -lx : lx, ly]
    if (Atlas.bird) birdFrame(a, !!p.flip)
    try {
      def.draw(ctx, 0, 0, p.size, Atlas.rng(p.seed), st, variant)
    } catch (e) {
      console.warn('Map piece failed to draw', p.asset, e)
    } finally {
      Atlas.light = undefined
      ctx.restore()
    }
    return
  }
  const m = ctx.getTransform()
  const k = Math.hypot(m.a, m.b)
  const px = Math.max(2, Math.ceil(p.size * 1.8 * k))
  const off = document.createElement('canvas')
  off.width = off.height = px
  const o = off.getContext('2d')!
  o.setTransform(k, 0, 0, k, px / 2, px / 2)
  o.rotate(a)
  if (p.flip) o.scale(-1, 1)
  o.lineJoin = 'round'
  o.lineCap = 'round'
  try {
    def.draw(o, 0, 0, p.size, Atlas.rng(p.seed), { ...st, shadows: false }, variant)
  } catch (e) {
    console.warn('Map piece failed to draw', p.asset, e)
    return
  }
  const cx = m.a * p.at[0] + m.c * p.at[1] + m.e
  const cy = m.b * p.at[0] + m.d * p.at[1] + m.f
  const [x0, y0] = [cx - px / 2, cy - px / 2]
  const [dx, dy] = [p.size * 0.06 * k, p.size * 0.08 * k]
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  if (st.shadows && st.mode === 'colour') {
    // a wash: the canvas's own shadow of the piece's outline
    ctx.shadowColor = 'rgba(40,30,15,.25)'
    ctx.shadowOffsetX = dx
    ctx.shadowOffsetY = dy
  } else if (st.shadows) {
    // ink: close diagonal hatching instead of a wash
    const step = Math.max(3, Math.round(3.2 * st.line * k))
    const lw = Math.max(0.6, 0.55 * st.line * k)
    const key = `${step}|${lw}|${st.ink}`
    if (hatchTile?.key !== key) {
      const tile = document.createElement('canvas')
      tile.width = tile.height = step
      const t = tile.getContext('2d')!
      t.strokeStyle = st.ink
      t.globalAlpha = 0.5
      t.lineWidth = lw
      t.beginPath()
      t.moveTo(-1, step + 1)
      t.lineTo(step + 1, -1)
      t.stroke()
      hatchTile = { key, tile }
    }
    const sh = document.createElement('canvas')
    sh.width = sh.height = px
    const c = sh.getContext('2d')!
    c.drawImage(off, 0, 0)
    c.globalCompositeOperation = 'source-in'
    c.fillStyle = c.createPattern(hatchTile.tile, 'repeat')!
    c.fillRect(0, 0, px, px)
    ctx.drawImage(sh, x0 + dx, y0 + dy)
  }
  ctx.drawImage(off, x0, y0)
  ctx.restore()
}

function labelFont(s: Extract<Shape, { kind: 'label' }>) {
  const f = s.font ?? 'place'
  const style = f === 'place' && s.italic !== false ? 'italic ' : ''
  return `${style}${Math.round(s.size)}px ${FONTS[f].family}`
}

const labelText = (s: Extract<Shape, { kind: 'label' }>) => (s.font === 'region' ? s.text.toUpperCase() : s.text)
const letterGap = (s: Extract<Shape, { kind: 'label' }>) => s.size * (s.font === 'region' ? 0.45 : s.font === 'title' ? 0.04 : 0.05)
const isCurved = (s: Extract<Shape, { kind: 'label' }>): s is Extract<Shape, { kind: 'label' }> & { curve: Point[] } => !!s.curve && s.curve.length >= 2

/**
 * A curved label as it is written: its line, how long its letters run along it, and its size, made smaller
 * when the letters would run off the map's edges (they carry on straight past the ends of a short curve;
 * MAPSBUILD-31). `room` is the map's size; without it nothing is made smaller.
 */
function onItsCurve(ctx: CanvasRenderingContext2D, s: Extract<Shape, { kind: 'label' }> & { curve: Point[] }, room: [number, number] | undefined, step: number) {
  const line = smoothLine(s.curve, true, step)
  const long = (x: typeof s) => {
    ctx.font = labelFont(x)
    return [...labelText(x)].reduce((n, ch) => n + ctx.measureText(ch).width + letterGap(x), -letterGap(x))
  }
  const natural = long(s)
  if (!room || line.length < 2) return { label: s, line, long: natural }
  // from an end of the curve, on the way it is going, how far to the map's edge
  const beyond = (end: Point, before: Point) => {
    const d = Math.hypot(end[0] - before[0], end[1] - before[1]) || 1
    const pad = s.size / 2
    return Math.max(0, Math.min(...[0, 1].map((i) => {
      const go = (end[i] - before[i]) / d
      return Math.abs(go) < 1e-6 ? Infinity : go > 0 ? (room[i] - pad - end[i]) / go : (end[i] - pad) / -go
    })))
  }
  const fits = Atlas.terrain.along(line, 1).total + 2 * Math.min(beyond(line[0], line[1]), beyond(line[line.length - 1], line[line.length - 2]))
  if (natural <= fits) return { label: s, line, long: natural }
  const label = { ...s, size: Math.max(8, Math.floor((s.size * fits) / natural)) }
  return { label, line, long: long(label) }
}

function drawLabel(ctx: CanvasRenderingContext2D, was: Extract<Shape, { kind: 'label' }>, st: InkStyle, halo: string, k: number, room: [number, number]) {
  const curved = isCurved(was) ? onItsCurve(ctx, was, room, 4 * k) : undefined
  const s = curved?.label ?? was
  const spacing = letterGap(s)
  const opts = { font: labelFont(s), color: hexColour(s.ink) ?? st.ink, halo, spacing, haloWidth: Math.max(4, s.size * 0.22) * Math.min(1.5, k) }
  const text = labelText(s)
  ctx.save()
  if (curved) Atlas.terrain.curvedText(ctx, text, curved.line, opts)
  else if (spacing > 1) Atlas.terrain.curvedText(ctx, text, [[s.at[0] - 10, s.at[1]], [s.at[0] + 10, s.at[1]]], opts)
  else Atlas.terrain.text(ctx, text, s.at[0], s.at[1], opts)
  ctx.restore()
}

/** Rough label area for clicking, [x, y, w, h]. A curved one's is where its letters run. */
export function labelBox(ctx: CanvasRenderingContext2D, s: Extract<Shape, { kind: 'label' }>, room?: [number, number]): [number, number, number, number] {
  if (isCurved(s)) {
    const { label, line, long } = onItsCurve(ctx, s, room, 12)
    const total = Atlas.terrain.along(line, 1).total || 1
    const pts = Array.from({ length: 17 }, (_, i) => Atlas.terrain.along(line, 0.5 + ((i / 16 - 0.5) * long) / total))
    const [xs, ys] = [pts.map((p) => p.x), pts.map((p) => p.y)]
    const pad = label.size * 0.6
    return [Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) - Math.min(...xs) + 2 * pad, Math.max(...ys) - Math.min(...ys) + 2 * pad]
  }
  ctx.font = labelFont(s)
  const region = s.font === 'region'
  const w = ctx.measureText(region ? s.text.toUpperCase() : s.text).width + (region ? s.text.length * s.size * 0.45 : 0)
  return [s.at[0] - w / 2, s.at[1] - s.size * 0.6, w, s.size * 1.2]
}

/* ---------------- the whole map ---------------- */

function drawGrid(ctx: CanvasRenderingContext2D, d: Drawing, W: number, H: number, st: InkStyle) {
  if (d.grid === 'none') return
  const g = d.gridSize
  ctx.save()
  ctx.strokeStyle = st.ink
  ctx.globalAlpha = 0.22
  ctx.lineWidth = 1 * st.line
  ctx.beginPath()
  if (d.grid === 'square') {
    for (let x = g; x < W; x += g) {
      ctx.moveTo(x, 0)
      ctx.lineTo(x, H)
    }
    for (let y = g; y < H; y += g) {
      ctx.moveTo(0, y)
      ctx.lineTo(W, y)
    }
  } else {
    const r = g / 2
    const hw = r * 1.5
    const hh = r * Math.sqrt(3)
    for (let col = 0; col * hw < W + r; col++)
      for (let row = 0; row * hh < H + hh; row++) {
        const cx = col * hw
        const cy = row * hh + (col % 2 ? hh / 2 : 0)
        for (let i = 0; i <= 6; i++) {
          const a = (Math.PI / 3) * i
          const x = cx + r * Math.cos(a)
          const y = cy + r * Math.sin(a)
          if (i) ctx.lineTo(x, y)
          else ctx.moveTo(x, y)
        }
      }
  }
  ctx.stroke()
  ctx.restore()
}

function agePaper(ctx: CanvasRenderingContext2D, W: number, H: number, look: Look, r: Rng, k: number) {
  ctx.save()
  ctx.globalCompositeOperation = 'multiply'
  const n = Math.round((look === 'white' ? 10 : 50) * Math.max(1, k * k * 0.6))
  for (let i = 0; i < n; i++) {
    const x = Atlas.R(r, 0, W)
    const y = Atlas.R(r, 0, H)
    const rad = Atlas.R(r, 40, 220) * k
    const a = Atlas.R(r, 0.03, look === 'white' ? 0.05 : 0.12)
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad)
    g.addColorStop(0, `rgba(160,120,70,${a})`)
    g.addColorStop(1, 'rgba(160,120,70,0)')
    ctx.fillStyle = g
    ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2)
  }
  if (look !== 'white') {
    const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.4, W / 2, H / 2, Math.max(W, H) * 0.75)
    g.addColorStop(0, 'rgba(120,80,30,0)')
    g.addColorStop(1, 'rgba(120,80,30,.32)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, W, H)
  }
  ctx.restore()
}

function drawFrame(ctx: CanvasRenderingContext2D, W: number, H: number, st: InkStyle, k: number) {
  const o = 14 * k
  const i = 21 * k
  ctx.save()
  ctx.strokeStyle = st.ink
  ctx.lineWidth = 2.6 * k
  ctx.strokeRect(o, o, W - 2 * o, H - 2 * o)
  ctx.lineWidth = 0.9 * k
  ctx.strokeRect(i, i, W - 2 * i, H - 2 * i)
  ctx.fillStyle = st.ink
  ctx.globalAlpha = 0.8
  const step = 18 * k
  const band = i - o
  for (let x = i; x < W - i - step / 2; x += step * 2) {
    ctx.fillRect(x, o, step, band)
    ctx.fillRect(x, H - i, step, band)
  }
  for (let y = i; y < H - i - step / 2; y += step * 2) {
    ctx.fillRect(o, y, band, step)
    ctx.fillRect(W - i, y, band, step)
  }
  ctx.restore()
}

/**
 * Keeps the last two of something slow to make, by key. A map with secrets is drawn twice in a row,
 * once for the GM and once for the players (without the secret rooms), and each keeps its own.
 */
function keep2<T extends { key: string }>(slots: T[], key: string, make: () => T): T {
  const i = slots.findIndex((x) => x.key === key)
  if (i === 0) return slots[0]
  const hit = i > 0 ? slots.splice(i, 1)[0] : make()
  slots.unshift(hit)
  slots.length = Math.min(slots.length, 2)
  return hit
}

/** The same for what is made a little at a time. */
function* keepSoon<T extends { key: string }>(slots: T[], key: string, make: () => Generator<void, T>): Generator<void, T> {
  if (!slots.some((x) => x.key === key)) {
    const made = yield* make()
    // (made by someone else while this one was: theirs will do)
    return keep2(slots, key, () => made)
  }
  return keep2(slots, key, () => slots[0])
}

/** A box of the map in whole pixels, [x0, y0, x1, y1), its far edges left out. */
export type Part = [number, number, number, number]

const baseCache: { key: string; canvas: HTMLCanvasElement }[] = []
const roomCache: RoomMap[] = []
const rockCache: { key: string; canvas: HTMLCanvasElement }[] = []

/** A battle map's rooms only change when they're drawn, or the grid or seed change. Underground maps always have them (all rock to start with). */
function roomsFor(d: Drawing, W: number, H: number): RoomMap | undefined {
  if (!d.rooms?.length && d.outside !== 'rock') return undefined
  // a room's id, whether it digs or fills, and where it starts (so a room moved or changed is drawn again)
  const key = `${W}x${H}|${d.gridSize}|${d.seed}|${(d.rooms ?? []).map((r) => `${r.id}${r.mode[0]}${r.points[0]}${walledWith(r)}`).join(',')}`
  return keep2(roomCache, key, () => buildRooms(d, W, H, key))
}

/** The walls round a battle map's rooms as drawn (none when the rooms are hidden), for exporting to virtual tabletops. */
export const roomWalls = (d: Drawing, W: number, H: number): Point[][] =>
  d.scene === 'battle' && !d.hidden?.includes('paths') ? (roomsFor(d, W, H)?.walls ?? []) : []

/** The open runs of wall a secret room (or one the players found) keeps against its neighbours, drawn and exported like the rest. */
export const roomInnerWalls = (d: Drawing, W: number, H: number): Point[][] =>
  d.scene === 'battle' && !d.hidden?.includes('paths') ? (roomsFor(d, W, H)?.inner ?? []) : []

/** Whether a map point is inside the rooms, or undefined when the map has none. */
export const roomTest = (d: Drawing, W: number, H: number): ((x: number, y: number) => boolean) | undefined => {
  const rm = d.scene === 'battle' && d.rooms?.length ? roomsFor(d, W, H) : undefined
  if (!rm) return undefined
  return (x, y) => rm.floor[Math.min(rm.mh - 1, Math.max(0, Math.floor(y * rm.ms))) * rm.mw + Math.min(rm.mw - 1, Math.max(0, Math.floor(x * rm.ms)))] >= 0.5
}
/** Whether a map point is on floor only the secret rooms make (rock or plain ground on the players' copy), or undefined when there are none. */
export const secretFloorTest = (d: Drawing, W: number, H: number): ((x: number, y: number) => boolean) | undefined => {
  const all = d.rooms?.some(gmOnly) ? roomTest(d, W, H) : undefined
  if (!all) return undefined
  const open = roomTest({ ...d, rooms: d.rooms!.filter((r) => !gmOnly(r)) }, W, H)
  return (x, y) => all(x, y) && !open?.(x, y)
}
/**
 * The drawing as players get it (forPlayers), also without the pieces, labels and lines standing in
 * secret rooms, which would float on the rock players see there. Once the players find a room
 * ("Players found it"), what's in it shows again.
 */
export function playersCopy(d: Drawing, W: number, H: number): Drawing {
  const base = forPlayers(d)
  const hidden = secretFloorTest(d, W, H)
  if (!hidden) return base
  const inside = (s: Shape) => {
    if ('at' in s) return hidden(s.at[0], s.at[1])
    if (s.kind !== 'line' || !s.points.length) return false
    const xs = s.points.map((p) => p[0])
    const ys = s.points.map((p) => p[1])
    return hidden((Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2)
  }
  return { ...base, shapes: base.shapes.filter((s) => !inside(s)) }
}
/** Where pieces can stand: underground, only inside the rooms; above ground, anywhere. */
export const floorTest = (d: Drawing, W: number, H: number): ((x: number, y: number) => boolean) => {
  if (d.outside !== 'rock') return () => true
  return roomTest(d, W, H) ?? (() => false)
}
let landCache: (LandShape & { key: string }) | undefined

/** The land only changes when the brush strokes, old area shapes, start or seed change. */
function landFor(d: Drawing, W: number, H: number): LandShape & { key: string } {
  const areas = d.shapes.filter((s) => s.kind === 'area').map((s) => `${s.id}:${s.kind === 'area' ? s.terrain + s.points.length + s.points[0] : ''}`)
  const strokes = (d.land ?? []).map((s) => `${s.id}${s.mode[0]}${s.fill ? 'f' : ''}${s.points[0]}`)
  const key = `${W}x${H}|${d.background}|${d.seed}|${d.hidden?.includes('land') ? 'h' : ''}|${areas.join(',')}|${strokes.join(',')}`
  if (landCache?.key !== key) landCache = { ...landShape(d, W, H), key }
  return landCache
}

const groundCache: GroundMap[] = []

/** A battle map's ground only changes when its strokes, old area shapes, starting ground or seed change. */
const groundFor = (d: Drawing, W: number, H: number): GroundMap => allAtOnce(groundSoon(d, W, H))
function* groundSoon(d: Drawing, W: number, H: number): Generator<void, GroundMap> {
  const areas = d.shapes.filter((s) => s.kind === 'area').map((s) => `${s.id}:${s.kind === 'area' ? s.terrain + s.points.length + s.points[0] : ''}`)
  const strokes = (d.ground ?? []).map((s) => `${s.id}${s.ground}${s.inside ? 'i' : ''}${s.points[0]}`)
  // floors painted inside the rooms change when the rooms do
  const rooms = d.ground?.some((s) => s.inside) ? roomsFor(d, W, H) : undefined
  const key = `${W}x${H}|${d.groundBase}|${d.gridSize}|${d.seed}|${d.hidden?.includes('land') ? 'h' : ''}|${areas.join(',')}|${strokes.join(',')}|${rooms?.key ?? ''}`
  return yield* keepSoon(groundCache, key, () => groundSteps(d, W, H, key, rooms?.path))
}

/** Whether a point is on land, so the scatter brush can keep trees ashore and ships at sea. */
export const landTest = (d: Drawing, W: number, H: number): ((x: number, y: number) => boolean) => {
  // on an uploaded picture there's no telling land from sea: everything can go anywhere
  if (d.underlay) return () => true
  if (fromAbove(d)) {
    const gm = groundFor(d, W, H)
    // a town's coast is painted like a world map's
    const coast = d.scene === 'city' ? landFor(d, W, H) : undefined
    return (x, y) => gm.at(x, y) !== 'water' && (!coast || coast.isLand(x, y))
  }
  return landFor(d, W, H).isLand
}

/** What a battle map's ground is at a point. */
export const groundAt = (d: Drawing, W: number, H: number): ((x: number, y: number) => GroundId) => groundFor(d, W, H).at

function* drawBase(d: Drawing, W: number, H: number, scale: number, st: InkStyle, land: LandShape, landPaper: string, r: Rng): Generator<void, HTMLCanvasElement> {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(W * scale))
  canvas.height = Math.max(1, Math.round(H * scale))
  const ctx = canvas.getContext('2d')!
  ctx.scale(scale, scale)
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  const k = scaleOf(W, H)
  const colour = st.mode === 'colour'
  const T = Atlas.terrain
  // sea, then land with its coast
  ctx.fillStyle = colour ? st.tint.water : st.paper
  ctx.fillRect(0, 0, W, H)
  if (colour) {
    for (let i = 0; i < 40 * k * k; i++) {
      const x = Atlas.R(r, 0, W)
      const y = Atlas.R(r, 0, H)
      const rad = Atlas.R(r, 40, 160) * k
      const g = ctx.createRadialGradient(x, y, 0, x, y, rad)
      g.addColorStop(0, 'rgba(40,80,70,.12)')
      g.addColorStop(1, 'rgba(40,80,70,0)')
      ctx.fillStyle = g
      ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2)
    }
  }
  if (land.loops.length) {
    // T.ripples draws through an offscreen canvas in device pixels, so it follows our scale.
    T.ripples(ctx, land.path, W, H, st, { rings: [6 * k, 12 * k, 19 * k], alpha: colour ? 0.35 : 0.5, lw: 0.9 * st.line })
    yield
    ctx.fillStyle = landPaper
    ctx.fill(land.path, 'evenodd')
    const coastLen = land.loops.reduce((n, l) => n + l.length, 0)
    T.coastStipple(ctx, land.loops, land.isLand, r, st, { n: Math.round(coastLen * 1.6), spread: 22 * k, size: 0.7 * st.line })
    yield
    for (const l of land.loops) Atlas.inkStroke(ctx, [...l, l[0]], r, { w: 2.2 * st.line, wob: 0.3, taper: 0.15, color: st.ink })
  } else if (d.background !== 'sea') {
    ctx.fillStyle = landPaper
    ctx.fillRect(0, 0, W, H)
  }

  return canvas
}

/**
 * A town's ground with its coast: the sea and its ripples as on a world map, and the painted ground
 * wherever there's land, with the coast inked over the top.
 */
function* drawCityBase(gm: GroundMap, coast: LandShape, d: Drawing, W: number, H: number, scale: number, st: InkStyle, r: Rng): Generator<void, HTMLCanvasElement> {
  const ground = yield* drawGround(gm, d, W, H, scale, st, r)
  if (!coast.loops.length && d.background !== 'sea') return ground
  const canvas = document.createElement('canvas')
  canvas.width = ground.width
  canvas.height = ground.height
  const ctx = canvas.getContext('2d')!
  ctx.scale(scale, scale)
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  const k = scaleOf(W, H)
  const colour = st.mode === 'colour'
  const T = Atlas.terrain
  ctx.fillStyle = colour ? st.tint.water : st.paper
  ctx.fillRect(0, 0, W, H)
  if (!coast.loops.length) return canvas
  yield
  T.ripples(ctx, coast.path, W, H, st, { rings: [6 * k, 12 * k, 19 * k], alpha: colour ? 0.35 : 0.5, lw: 0.9 * st.line })
  ctx.save()
  ctx.clip(coast.path, 'evenodd')
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.drawImage(ground, 0, 0)
  ctx.restore()
  const coastLen = coast.loops.reduce((n, l) => n + l.length, 0)
  T.coastStipple(ctx, coast.loops, coast.isLand, r, st, { n: Math.round(coastLen * 1.2), spread: 14 * k, size: 0.7 * st.line })
  for (const l of coast.loops) Atlas.inkStroke(ctx, [...l, l[0]], r, { w: 2.2 * st.line, wob: 0.3, taper: 0.15, color: st.ink })
  return canvas
}

/** How far from its middle a piece can draw, for its size: its shadow, and a house or tree standing up. (Every piece in every version was measured: none goes past 1.1, but for these.) */
const REACH = 1.3
const FAR: Record<string, number> = { hill: 2.3, downs: 2.3, volcano: 1.9, 'mountain-small': 1.8, 'mountain-soft': 1.7 }
/** Pieces as tall as the town wall they stand in, and which move its towers along. */
export const IN_A_WALL = ['ct-gatehouse', 'ct-wall-tower']
/** Whether a piece can touch any of these parts of the map. */
const reaches = (parts: Part[] | undefined, [x, y]: Point, r: number) => !parts || parts.some((b) => x + r > b[0] && x - r < b[2] && y + r > b[1] && y - r < b[3])
/** How far round its middle a piece draws, in map pixels (one of the GM's own from a pack can be a tall or a wide picture). */
export const pieceReach = (p: Piece) => {
  if (IN_A_WALL.includes(p.asset)) return Infinity
  const tall = Atlas.assets[p.asset]?.aspect?.(p.variant) || 1
  return p.size * (FAR[p.asset] ?? REACH) * Math.max(tall, 1 / tall) + 8
}

/** Draw a classic map at full size. `scale` < 1 renders a smaller copy (same look) for quick previews. */
export function renderClassic(d: Drawing, W: number, H: number, scale = 1): HTMLCanvasElement {
  return allAtOnce(classicSteps(d, W, H, scale))
}

/**
 * Draws only these parts of the map again on a canvas that holds the rest of it as it should be (what
 * changed: changedParts in ./parts.ts). Everything that touches a part is drawn whole on `beside`, a
 * canvas as big as the map, and only the part is copied over: a shape cut off at the part's own edge
 * would have a rim a shade different from the same shape drawn whole, and this way it is dot for dot
 * what drawing all of the map gives.
 */
export function renderParts(d: Drawing, W: number, H: number, shown: HTMLCanvasElement, parts: Part[], beside: HTMLCanvasElement) {
  if (!parts.length) return
  if (beside.width !== W || beside.height !== H) {
    beside.width = W
    beside.height = H
  }
  allAtOnce(classicSteps(d, W, H, 1, { canvas: beside, parts }))
  const ctx = shown.getContext('2d')!
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  for (const [x0, y0, x1, y1] of parts) {
    ctx.clearRect(x0, y0, x1 - x0, y1 - y0)
    ctx.drawImage(beside, x0, y0, x1 - x0, y1 - y0, x0, y0, x1 - x0, y1 - y0)
  }
  ctx.restore()
}

/** Lets the browser do what is waiting (a finger, a frame), then carries on, sooner than a timer would. */
const breathe = () =>
  new Promise<void>((go) => {
    const ch = new MessageChannel()
    ch.port1.onmessage = () => {
      ch.port1.close()
      go()
    }
    ch.port2.postMessage(0)
  })
/** How long the map is drawn before the browser gets a turn, in ms: short while someone is doing something, longer when nobody is (every turn costs a little, and on a phone short ones took twice as long in all). */
const SLICE = 10
const LONG_SLICE = 45
let lastTouched = -1000
if (typeof window !== 'undefined') for (const what of ['pointerdown', 'pointermove', 'wheel', 'keydown']) window.addEventListener(what, () => (lastTouched = performance.now()), { capture: true, passive: true })
const MOST_WAIT = 5000

/**
 * The same picture as renderClassic, drawn a little at a time so the screen never stands still for it: a
 * big map takes seconds to draw whole (tens of seconds on a phone). `stop` is asked between turns; true
 * lets go of it half way, and nothing is given back. While `busy` (a finger is drawing) it waits, so the
 * stroke has the machine to itself, though never for longer than MOST_WAIT in all.
 */
export async function renderClassicSoon(d: Drawing, W: number, H: number, stop: () => boolean = () => false, busy: () => boolean = () => false): Promise<HTMLCanvasElement | undefined> {
  const steps = classicSteps(d, W, H, 1)
  let waited = 0
  for (;;) {
    const now = performance.now()
    const until = now + (now - lastTouched < 500 ? SLICE : LONG_SLICE)
    do {
      const s = steps.next()
      if (s.done) return s.value
    } while (performance.now() < until)
    await breathe()
    while (busy() && waited < MOST_WAIT && !stop()) {
      const t = performance.now()
      await new Promise((go) => setTimeout(go, 50))
      waited += performance.now() - t
    }
    if (stop()) return undefined
  }
}

/** Something standing up on a bird's-eye town map is drawn with the art library told so, and only while it is drawn (the drawing can pause between any two). */
function asBird(d: Drawing, draw: () => void) {
  Atlas.bird = 1
  Atlas.wallHeight = townWallHeight(d)
  try {
    draw()
  } finally {
    Atlas.bird = Atlas.up = Atlas.sideLight = Atlas.wallHeight = undefined
  }
}

/** The drawing itself, pausing (`yield`) wherever it can be left for a moment. Between two pauses nothing of the art library's own is left set. */
function* classicSteps(d: Drawing, W: number, H: number, scale: number, only?: { canvas: HTMLCanvasElement; parts: Part[] }): Generator<void, HTMLCanvasElement> {
  const canvas = only?.canvas ?? document.createElement('canvas')
  if (!only) {
    canvas.width = Math.max(1, Math.round(W * scale))
    canvas.height = Math.max(1, Math.round(H * scale))
  }
  const ctx = canvas.getContext('2d')!
  const parts = only?.parts
  if (only) {
    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, canvas.width, canvas.height)
  }
  /** Keeps to the parts that are wanted and a good way round them, so what is cut off there has no rim inside them. */
  const near = () => {
    if (!parts) return
    ctx.beginPath()
    for (const [x0, y0, x1, y1] of parts) ctx.rect(x0 - 48, y0 - 48, x1 - x0 + 96, y1 - y0 + 96)
    ctx.clip()
  }
  /** A picture as big as the canvas, or only the parts of it that are wanted. */
  const lay = (from: HTMLCanvasElement) => {
    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    if (parts) {
      ctx.beginPath()
      for (const [x0, y0, x1, y1] of parts) ctx.rect(x0, y0, x1 - x0, y1 - y0)
      ctx.clip()
    }
    ctx.drawImage(from, 0, 0)
    ctx.restore()
  }
  ctx.scale(scale, scale)
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  const st = styleFor(d, W, H)
  const k = scaleOf(W, H)
  const look = d.look ?? 'parchment'
  const colour = st.mode === 'colour'
  const hidden = new Set<LayerId>(d.hidden ?? [])
  const r = Atlas.rng((d.seed ?? 1) * 7919 + 3)
  const landPaper = colour ? st.tint.land : st.paper
  const stLand = { ...st, paper: landPaper }

  const battle = d.scene === 'battle'
  const city = d.scene === 'city'
  // battle maps, dungeons and town plans are seen from above; world maps from the side
  const top = fromAbove(d)
  const u = drawUnit(d)
  // the ground, or sea then land with its coast: the slow part, so it's kept until it or the look changes
  // drawn on an uploaded picture: the picture is the ground, so there's no land, sea or ground of its own
  const under = d.underlay ? underlayPicture(d.underlay.imageId) : undefined
  const land = top || d.underlay ? undefined : landFor(d, W, H)
  let shore: Path2D | undefined
  let base: HTMLCanvasElement | undefined
  if (d.underlay) {
    // a plain sheet while the picture is still on its way (it's drawn again once it's here)
    ctx.fillStyle = '#d8cfb8'
    ctx.fillRect(0, 0, W, H)
    if (under) ctx.drawImage(under, 0, 0, W, H)
  } else if (land) {
    const baseKey = `${land.key}|${look}|${d.biome}${coloursKey(d)}|${scale}|${canvas.width}x${canvas.height}`
    yield
    base = (yield* keepSoon(baseCache, baseKey, function* () {
      return { key: baseKey, canvas: yield* drawBase(d, W, H, scale, st, land, landPaper, r) }
    })).canvas
  } else {
    const gm = yield* groundSoon(d, W, H)
    yield
    const coast = city ? landFor(d, W, H) : undefined
    if (coast?.loops.length) shore = coast.path
    const baseKey = `${gm.key}|${coast?.key ?? ''}|${look}|${d.biome}${coloursKey(d)}|${scale}|${canvas.width}x${canvas.height}|${groundsReady(d)}`
    base = (yield* keepSoon(baseCache, baseKey, function* () {
      return { key: baseKey, canvas: yield* coast ? drawCityBase(gm, coast, d, W, H, scale, st, r) : drawGround(gm, d, W, H, scale, st, r) }
    })).canvas
  }
  yield
  if (base) lay(base)

  const visible = (s: Shape) => !hidden.has(layerOf(s))
  // rooms: underground, the rock round them and the grid on their floors, then their walls
  const rooms = battle && !hidden.has('paths') ? roomsFor(d, W, H) : undefined
  const rock = !!rooms && d.outside === 'rock'
  yield
  if (rooms && rock) {
    const rockKey = `${rooms.key}|${look}|${d.biome}${coloursKey(d)}|${scale}|${canvas.width}x${canvas.height}`
    const rockArt = (yield* keepSoon(rockCache, rockKey, function* () {
      return { key: rockKey, canvas: yield* drawRock(rooms, d, W, H, scale, st) }
    })).canvas
    yield
    lay(rockArt)
    ctx.save()
    ctx.clip(rooms.path, 'evenodd')
    drawGrid(ctx, d, W, H, st)
    ctx.restore()
  }
  if (rooms) drawRoomWalls(ctx, rooms, d, W, H, st, rock)
  yield
  // on maps seen from above old areas became ground, so only rooms keep an outline
  for (const s of d.shapes) if (s.kind === 'area' && visible(s) && (top ? !s.smooth : marked(s))) drawArea(ctx, s, st, k)

  // lines: rivers, then streets, then walls, fences, roads and borders, then town walls over them all
  const lines = d.shapes.filter((s): s is Line => s.kind === 'line' && visible(s))
  const bu = top ? u : undefined
  if (city) drawTownRivers(ctx, lines.filter((s) => s.style === 'river'), d, st, k, shore)
  else for (const s of lines.filter((s) => s.style === 'river')) drawLine(ctx, s, st, k, bu)
  drawStreets(ctx, lines.filter((s) => s.style === 'street'), d, st, k)
  // doors leave a gap in walls drawn as lines too
  const gaps = battle ? { dwall: doorGaps(d, W, H, 0.2 * u * 70), wall: doorGaps(d, W, H, 30 * u) } : undefined
  for (const s of lines.filter((s) => s.style !== 'river' && s.style !== 'street' && s.style !== 'townwall')) {
    const gap = s.style === 'dwall' || s.style === 'wall' ? gaps?.[s.style] : undefined
    yield
    if (!gap) drawLine(ctx, s, st, k, bu)
    else {
      ctx.save()
      ctx.clip(gap, 'evenodd')
      drawLine(ctx, s, st, k, bu)
      ctx.restore()
    }
  }

  // walls and fences built from a pack's tiles, square by square
  if (battle && !hidden.has('paths')) drawTiles(ctx, d, st)

  // a bird's-eye town: walls, buildings and trees stand up, so they're drawn back to front
  const bird = city && !!d.birdsEye
  const standing: Standing[] | undefined = bird ? [] : undefined
  drawTownWalls(ctx, lines.filter((s) => s.style === 'townwall'), d, W, H, st, k, standing)

  // pieces: on world maps lower ones stand in front; seen from above, the one put down last is on top
  // (the GM's marks go on last, over everything)
  const all = d.shapes.filter(visible).map((s) => pieceOf(s, top)).filter((p): p is Piece => !!p)
  const marks = all.filter((p) => p.asset.startsWith('gm-'))
  const pieces = all.filter((p) => !p.asset.startsWith('gm-'))
  if (!top) pieces.sort((a, b) => a.at[1] - b.at[1])
  if (standing) {
    for (const p of pieces) if (reaches(parts, p.at, pieceReach(p))) standing.push({ at: depthOf(p), draw: () => drawPiece(ctx, p, stLand) })
    standing.sort((a, b) => a.at - b.at)
    for (const s of standing) {
      yield
      asBird(d, s.draw)
    }
  } else
    for (const p of pieces)
      if (reaches(parts, p.at, pieceReach(p))) {
        yield
        drawPiece(ctx, p, stLand)
      }
  yield

  // colour washes over the land keep the ink lines
  // (they only run along the coast: a part with no coast near it does without)
  if (colour && land && land.loops.length && (!parts || onCoast(land.loops, parts, 10 * k))) {
    ctx.save()
    ctx.clip(land.path, 'evenodd')
    ctx.globalCompositeOperation = 'multiply'
    ctx.strokeStyle = 'rgba(190,120,90,.35)'
    ctx.lineWidth = 16 * k
    ctx.stroke(land.path)
    ctx.strokeStyle = 'rgba(190,120,90,.25)'
    ctx.lineWidth = 6 * k
    ctx.stroke(land.path)
    ctx.restore()
  }

  if (!rock) drawGrid(ctx, d, W, H, st)

  if (!hidden.has('labels')) for (const s of d.shapes) if (s.kind === 'label' && (!parts || labelTouches(ctx, s, [W, H], parts))) drawLabel(ctx, s, st, top && colour ? '#efe6cc' : landPaper, k, [W, H])

  // battle maps in colour stay clean for the table and virtual tabletops; ink ones get the old paper
  // (an uploaded picture is left as it is)
  ctx.save()
  near()
  if ((!battle || !colour) && !d.underlay) agePaper(ctx, W, H, look, Atlas.rng((d.seed ?? 1) + 99), battle ? u : k)
  ctx.restore()
  // what only the GM sees: secret rooms washed red, other GM-only things ringed in red, then the GM's marks
  drawSecretHints(ctx, d, W, H, st, k, battle && !hidden.has('paths') ? rooms : undefined, visible)
  for (const p of marks) if (reaches(parts, p.at, pieceReach(p))) drawPiece(ctx, p, stLand)
  if (d.frame !== false) drawFrame(ctx, W, H, st, k)
  if (only) ctx.restore()
  return canvas
}

/** Whether any stretch of these coasts comes this near to any of the parts. */
const onCoast = (loops: Point[][], parts: Part[], pad: number) =>
  loops.some((l) =>
    l.some(([x, y], i) => {
      const [a, b] = l[i ? i - 1 : l.length - 1]
      return parts.some((p) => Math.max(x, a) + pad > p[0] && Math.min(x, a) - pad < p[2] && Math.max(y, b) + pad > p[1] && Math.min(y, b) - pad < p[3])
    }),
  )

/** The box a label is written in with its halo, a good way round it. */
export function labelReach(ctx: CanvasRenderingContext2D, s: Extract<Shape, { kind: 'label' }>, room: [number, number]): Part {
  const [x, y, w, h] = labelBox(ctx, s, room)
  const pad = s.size * 1.2 + 8
  return [Math.floor(x - pad), Math.floor(y - pad), Math.ceil(x + w + pad), Math.ceil(y + h + pad)]
}
const labelTouches = (ctx: CanvasRenderingContext2D, s: Extract<Shape, { kind: 'label' }>, room: [number, number], parts: Part[]) => {
  const [x0, y0, x1, y1] = labelReach(ctx, s, room)
  return parts.some((b) => x1 > b[0] && x0 < b[2] && y1 > b[1] && y0 < b[3])
}

/** The red the GM's own marks and hints are in, like the notes in a published adventure. */
export const GM_RED = '#b0242a'

function drawSecretHints(ctx: CanvasRenderingContext2D, d: Drawing, W: number, H: number, st: InkStyle, k: number, rooms: RoomMap | undefined, visible: (s: Shape) => boolean) {
  const secretRooms = rooms && d.rooms?.some(gmOnly)
  const marked = d.shapes.filter((s) => visible(s) && gmOnly(s) && !(s.kind === 'asset' && s.asset.startsWith('gm-')))
  if (!secretRooms && !marked.length) return
  ctx.save()
  if (rooms && secretRooms) {
    // where the floor differs from the players' (rooms and passages only the GM knows about)
    const open = roomsFor({ ...d, rooms: d.rooms!.filter((r) => !gmOnly(r)) }, W, H)
    const diff = new Path2D(rooms.path)
    if (open) diff.addPath(open.path)
    ctx.fillStyle = GM_RED
    ctx.globalAlpha = 0.16
    ctx.fill(diff, 'evenodd')
    ctx.globalAlpha = 1
  }
  const dash = d.scene === 'battle' ? drawUnit(d) * 10 : k * 7
  ctx.strokeStyle = GM_RED
  ctx.lineWidth = Math.max(1.2, 1.6 * st.line)
  ctx.setLineDash([dash, dash * 0.6])
  for (const s of marked) {
    ctx.beginPath()
    if (s.kind === 'asset') {
      const p = pieceOf(s, fromAbove(d))
      if (!p) continue
      Atlas.poly(ctx, pieceOutline(p))
      ctx.closePath()
    } else if (s.kind === 'label') {
      const [x, y, w, h] = labelBox(ctx, s, [W, H])
      ctx.rect(x - 4 * k, y - 4 * k, w + 8 * k, h + 8 * k)
    } else if (s.kind === 'line') smoothLine(s.points, s.smooth, 6 * k).forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
    ctx.stroke()
  }
  ctx.restore()
}

/**
 * Draw a map once at any size, for exporting, without disturbing what the editor keeps between
 * redraws: a copy at twice the size would push the editor's out, and hold on to a huge canvas.
 */
/**
 * Only these pieces, stamps and labels, drawn as renderClassic draws them, on a canvas the map's size. The
 * builder moves a dragged piece this way over the map drawn once without it, so a drag never draws
 * the whole map again (the whole map is drawn once when the piece is let go).
 */
export function drawPiecesAlone(ctx: CanvasRenderingContext2D, d: Drawing, shapes: Shape[], W: number, H: number) {
  const st = styleFor(d, W, H)
  const stLand = { ...st, paper: st.mode === 'colour' ? st.tint.land : st.paper }
  const top = fromAbove(d)
  const pieces = shapes.map((s) => pieceOf(s, top)).filter((p): p is Piece => !!p)
  if (!top) pieces.sort((a, b) => a.at[1] - b.at[1])
  ctx.save()
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  const draw = () => pieces.forEach((p) => drawPiece(ctx, p, stLand))
  try {
    if (d.scene === 'city' && d.birdsEye) asBird(d, draw)
    else draw()
    // labels go over the pieces, as on the whole map
    for (const s of shapes) if (s.kind === 'label') drawLabel(ctx, s, st, top && st.mode === 'colour' ? '#efe6cc' : stLand.paper, scaleOf(W, H), [W, H])
  } finally {
    ctx.restore()
  }
}

export function renderClassicOnce(d: Drawing, W: number, H: number, scale = 1): HTMLCanvasElement {
  const keep = { base: [...baseCache], rock: [...rockCache] }
  try {
    return renderClassic(d, W, H, scale)
  } finally {
    baseCache.splice(0, baseCache.length, ...keep.base)
    rockCache.splice(0, rockCache.length, ...keep.rock)
    freeGroundSheet()
  }
}

export { classicBlob } from '../pictureBlob'

/** A value written into markup: quotes and brackets in it can't end the attribute or start a tag. */
const esc = (v: unknown) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

/**
 * Invisible click targets for the editor (the picture itself is a bitmap). Locked and hidden
 * layers get none, so they can't be picked, moved or erased. Ids come from the drawing, which can
 * come from someone else's backup or another device, so they're escaped; everything else is a number.
 * One string for each, from the bottom one up (./hits.tsx puts them on the page).
 */
export function classicHits(d: Drawing, room: [number, number]): string[] {
  const off = new Set<LayerId>([...(d.hidden ?? []), ...(d.locked ?? [])])
  let measure: CanvasRenderingContext2D | undefined
  const f = (n: number) => Math.round(n * 10) / 10
  const out: string[] = []
  // areas first, so pieces, lines and labels sit on top of them
  for (const s of d.shapes)
    if (s.kind === 'area' && !off.has('land') && marked(s))
      out.push(`<path data-id="${esc(s.id)}" class="hit-area" d="M${s.points.map(([x, y]) => `${f(x)} ${f(y)}`).join(' L')} Z" fill="transparent"/>`)
  // brush strokes of land and ground are picked along the middle of the stroke, where the brush went
  const run = (pts: Point[]) => (pts.length > 1 ? `M${pts.map(([x, y]) => `${f(x)} ${f(y)}`).join(' L')}` : `M${f(pts[0][0])} ${f(pts[0][1])} l0.01 0`)
  if (!off.has('land'))
    for (const s of [...(d.land ?? []), ...(d.ground ?? [])])
      if (s.points.length)
        out.push(`<path data-id="${esc(s.id)}" data-stroke="1" class="hit-stroke" d="${run(s.points)}${'fill' in s && s.fill ? ' Z' : ''}" fill="none" stroke="transparent" stroke-width="16" stroke-linecap="round" vector-effect="non-scaling-stroke" pointer-events="stroke"/>`)
  // rooms by their outline (inside them you pick what stands there); passages and caves anywhere along them
  if (d.scene === 'battle' && !off.has('paths'))
    for (const r of d.rooms ?? []) {
      if (!r.points.length) continue
      const attrs = `data-id="${esc(r.id)}" data-stroke="1" class="hit-room" fill="none" stroke="transparent" pointer-events="stroke"`
      const [[ax, ay], [bx, by]] = [r.points[0], r.points[r.points.length - 1]]
      if (r.shape === 'rect')
        out.push(`<rect ${attrs} x="${f(Math.min(ax, bx))}" y="${f(Math.min(ay, by))}" width="${f(Math.abs(bx - ax))}" height="${f(Math.abs(by - ay))}" stroke-width="14" vector-effect="non-scaling-stroke"/>`)
      else if (r.shape === 'round')
        out.push(`<ellipse ${attrs} cx="${f((ax + bx) / 2)}" cy="${f((ay + by) / 2)}" rx="${f(Math.abs(bx - ax) / 2)}" ry="${f(Math.abs(by - ay) / 2)}" stroke-width="14" vector-effect="non-scaling-stroke"/>`)
      else
        out.push(`<path ${attrs} d="${run(r.points)}" stroke-width="${f(r.size ?? (d.gridSize || 70))}" stroke-linecap="${r.shape === 'corridor' ? 'square' : 'round'}" stroke-linejoin="${r.shape === 'corridor' ? 'miter' : 'round'}"/>`)
    }
  for (const s of d.shapes) {
    if (s.kind === 'area' || off.has(layerOf(s))) continue
    // A shape is never changed in place, so what was worked out for it holds until it is another one. (Not
    // for a label, measured in a typeface that may still be on its way, or a piece from one of the GM's packs.)
    const holds = s.kind !== 'label' && !(s.kind === 'asset' && s.asset.startsWith('pack:'))
    const hit = (holds && hitOf.get(s)) || one(s)
    if (holds) hitOf.set(s, hit)
    if (hit) out.push(hit)
  }
  return out

  function one(s: Exclude<Shape, { kind: 'area' }>): string {
    if (s.kind === 'line') {
      const w = s.style === 'wall' ? 20 : 16
      return `<path data-id="${esc(s.id)}" class="hit-line" d="${pathFor(s.points, false, s.smooth)}" fill="none" stroke="transparent" stroke-width="${w}" vector-effect="non-scaling-stroke"/>`
    }
    const p = pieceOf(s)
    const box = p ? pieceBox(p) : s.kind === 'label' ? labelBox((measure ??= document.createElement('canvas').getContext('2d')!), s, room) : undefined
    const turn = p && turnOf(p) ? ` transform="rotate(${f(p.turn!)} ${f(box![0] + box![2] / 2)} ${f(box![1] + box![3] / 2)})"` : ''
    return box ? `<rect data-id="${esc(s.id)}" class="hit-box" x="${f(box[0])}" y="${f(box[1])}" width="${f(box[2])}" height="${f(box[3])}" fill="transparent"${turn}/>` : ''
  }
}
const hitOf = new WeakMap<Shape, string>()

export { LAYERS }
