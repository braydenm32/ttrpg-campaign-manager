/**
 * Meridew's cover: a straw skep on its stone in the foreground, bees going out over Lake Mellen
 * toward the abbey on its crag, the hills behind and the sun low over them. An engraving on
 * parchment; the amber wash on the skep, the sun and its path on the water is the only colour.
 * The lower left is kept quiet for text.
 */
import { INK, Rng, disc, hatch, parchment, pen, penCircle, penLine, shape, stipple, type Ctx, type Pt } from '../art/ink'

const W = 1600
const H = 900
const HORIZON = 430
const SHORE = 610
const SUN: [number, number, number] = [1020, 250, 74]
const AMBER = 'rgba(206, 142, 32, 0.5)'
const SKEP: [number, number] = [1210, 772]

/** A ridge line across the picture: rounded hills, the same every time. */
function ridge(rng: Rng, base: number, rise: number, step: number): Pt[] {
  const line: Pt[] = []
  let phase = rng.range(0, 6)
  for (let x = -40; x <= W + 40; x += step) {
    phase += rng.range(0.25, 0.6)
    line.push([x, base - rise * (0.55 + 0.45 * Math.sin(phase)) - rng.range(0, rise * 0.2)])
  }
  return line
}

function sky(ctx: Ctx, rng: Rng) {
  const [sx, sy, sr] = SUN
  ctx.save()
  ctx.beginPath()
  ctx.rect(0, 0, W, HORIZON)
  ctx.arc(sx, sy, sr + 22, 0, Math.PI * 2, true)
  ctx.clip('evenodd')
  ctx.fillStyle = INK
  let y = 26
  let i = 0
  while (y < HORIZON - 60) {
    const t = y / HORIZON
    ctx.globalAlpha = Math.max(0.06, 0.42 - t * 0.5)
    const x0 = rng.range(-40, 260)
    const line: Pt[] = []
    for (let x = x0; x <= W + 40; x += 90) line.push([x, y + Math.sin(x / 300 + i) * 3 + rng.wob(0.8)])
    pen(ctx, line, 1.1, rng, { smooth: 3, w0: 0.3, w1: 0.3, noise: 0.4 })
    y += 9 + t * t * 40
    i++
  }
  ctx.globalAlpha = 1
  ctx.restore()
  // the sun, the Mother's hive: a washed disc with a few rings round it
  ctx.fillStyle = AMBER
  disc(ctx, sx, sy, sr, rng)
  ctx.fillStyle = INK
  ctx.globalAlpha = 0.75
  penCircle(ctx, sx, sy, sr, 1.6, rng, { wobble: 1.2 })
  for (let k = 1; k <= 3; k++) {
    ctx.globalAlpha = 0.22 - k * 0.05
    penCircle(ctx, sx, sy, sr + 14 + k * 20, 1, rng, { wobble: 1.6 })
  }
  ctx.globalAlpha = 1
}

function hills(ctx: Ctx, rng: Rng) {
  const ranges: [number, number, number, number][] = [
    [HORIZON - 26, 120, 60, 0.35],
    [HORIZON, 70, 46, 0.6],
  ]
  for (const [base, rise, step, alpha] of ranges) {
    const top = ridge(rng, base, rise, step)
    const region = () => {
      ctx.moveTo(-40, HORIZON + 6)
      for (const [x, y] of top) ctx.lineTo(x, y)
      ctx.lineTo(W + 40, HORIZON + 6)
      ctx.closePath()
    }
    // paper first, so a nearer range hides the one behind
    ctx.fillStyle = '#efe3c8'
    ctx.beginPath()
    region()
    ctx.fill()
    ctx.fillStyle = INK
    ctx.globalAlpha = alpha
    pen(ctx, top, 1.8, rng, { smooth: 4, noise: 0.3 })
    ctx.globalAlpha = alpha * 0.55
    hatch(ctx, region, rng, { angle: Math.PI * 0.32, gap: 9, w: 0.9, box: [0, base - rise - 20, W, rise + 40], fade: 'end' })
    ctx.globalAlpha = 1
  }
  // the abbey on its crag, far across the water
  const [ax, ay] = [330, HORIZON - 6]
  ctx.fillStyle = INK
  ctx.globalAlpha = 0.85
  shape(ctx, [[ax - 70, ay + 8], [ax - 40, ay - 34], [ax - 6, ay - 52], [ax + 30, ay - 44], [ax + 62, ay - 12], [ax + 80, ay + 8]], rng, 0.8)
  ctx.fillRect(ax - 22, ay - 78, 34, 30)
  ctx.fillRect(ax + 14, ay - 96, 12, 48)
  ctx.beginPath()
  ctx.moveTo(ax + 11, ay - 96)
  ctx.lineTo(ax + 20, ay - 114)
  ctx.lineTo(ax + 29, ay - 96)
  ctx.fill()
  ctx.globalAlpha = 1
}

function lake(ctx: Ctx, rng: Rng) {
  ctx.fillStyle = INK
  // still water: short level strokes, closer together far off
  let y = HORIZON + 10
  while (y < SHORE) {
    const t = (y - HORIZON) / (SHORE - HORIZON)
    const count = Math.round(16 - t * 8)
    for (let k = 0; k < count; k++) {
      const x0 = rng.range(-20, W)
      const len = rng.range(50, 190) * (0.5 + t)
      // leave the sun's path clear
      if (Math.abs(x0 + len / 2 - SUN[0]) < 46 + t * 70) continue
      ctx.globalAlpha = 0.22 + t * 0.3
      penLine(ctx, [x0, y + rng.wob(1.4)], [x0 + len, y + rng.wob(1.4)], 1 + t * 0.7, rng)
    }
    y += 7 + t * 12
  }
  // the sun's path on the water
  ctx.fillStyle = AMBER
  y = HORIZON + 12
  while (y < SHORE - 6) {
    const t = (y - HORIZON) / (SHORE - HORIZON)
    const half = 22 + t * 80
    penLine(ctx, [SUN[0] - half * rng.range(0.5, 1), y], [SUN[0] + half * rng.range(0.5, 1), y], 3 + t * 5, rng)
    y += 10 + t * 10
  }
  ctx.globalAlpha = 1
}

function foreground(ctx: Ctx, rng: Rng) {
  // the near bank: a soft line of ground, clover and grass thickening to the right
  const bank: Pt[] = []
  for (let x = -40; x <= W + 40; x += 80) bank.push([x, SHORE + 26 - (x / W) * 60 + Math.sin(x / 170) * 12 + rng.wob(4)])
  const ground = () => {
    ctx.moveTo(-40, H + 20)
    for (const [x, y] of bank) ctx.lineTo(x, y)
    ctx.lineTo(W + 40, H + 20)
    ctx.closePath()
  }
  ctx.fillStyle = '#efe3c8'
  ctx.beginPath()
  ground()
  ctx.fill()
  ctx.fillStyle = INK
  ctx.globalAlpha = 0.8
  pen(ctx, bank, 2, rng, { smooth: 4, noise: 0.4 })
  ctx.globalAlpha = 0.5
  stipple(ctx, ground, rng, [0, SHORE - 40, W, H - SHORE + 60], 0.9, 1, (x) => 0.15 + 0.85 * Math.min(1, Math.max(0, (x - 520) / 700)))
  ctx.globalAlpha = 0.7
  for (let k = 0; k < 420; k++) {
    const x = rng.range(560, W + 10)
    const y = rng.range(SHORE + 10, H - 6)
    if (y < SHORE + 40 - (x / W) * 60) continue
    const h = rng.range(8, 22) * (0.5 + (y - SHORE) / (H - SHORE))
    const lean = rng.wob(6)
    pen(ctx, [[x, y], [x + lean * 0.4, y - h * 0.6], [x + lean, y - h]], 1.2, rng, { smooth: 2, w0: 1, w1: 0.1 })
    // a clover head now and then
    if (rng.chance(0.14)) disc(ctx, x + lean, y - h - 2, rng.range(2, 3.4), rng)
  }
  ctx.globalAlpha = 1
}

function skep(ctx: Ctx, rng: Rng) {
  const [cx, base] = SKEP
  const half = 168
  const height = 330
  const coils = 13
  const widthAt = (t: number) => half * Math.pow(Math.max(0, 1 - Math.pow(t, 2.3)), 0.55)
  // the stone it stands on
  ctx.fillStyle = '#efe3c8'
  const slab: Pt[] = [[cx - half - 60, base + 6], [cx - half - 30, base - 14], [cx + half + 36, base - 18], [cx + half + 70, base + 8], [cx + half + 40, base + 44], [cx - half - 40, base + 46]]
  shape(ctx, slab, rng, 0.6)
  ctx.fillStyle = INK
  pen(ctx, [...slab, slab[0]], 2.2, rng, { smooth: 3, noise: 0.4 })
  ctx.globalAlpha = 0.5
  hatch(ctx, () => {
    ctx.moveTo(slab[0][0], slab[0][1])
    for (const [x, y] of slab) ctx.lineTo(x, y)
    ctx.closePath()
  }, rng, { angle: 0.1, gap: 7, w: 0.9, box: [cx - half - 70, base, half * 2 + 150, 50], fade: 'start' })
  ctx.globalAlpha = 1
  // the dome: paper, then the amber wash, then its coils of bound straw
  const outline: Pt[] = []
  for (let k = 0; k <= 24; k++) {
    const t = k / 24
    outline.push([cx - widthAt(t), base - 14 - t * height])
  }
  for (let k = 24; k >= 0; k--) {
    const t = k / 24
    outline.push([cx + widthAt(t), base - 14 - t * height])
  }
  const dome = () => {
    ctx.moveTo(outline[0][0], outline[0][1])
    for (const [x, y] of outline) ctx.lineTo(x, y)
    ctx.closePath()
  }
  ctx.fillStyle = '#efe3c8'
  ctx.beginPath()
  dome()
  ctx.fill()
  ctx.fillStyle = AMBER
  ctx.beginPath()
  dome()
  ctx.fill()
  ctx.fillStyle = INK
  for (let k = 0; k <= coils; k++) {
    const t = k / coils
    const y = base - 14 - t * height
    const w = widthAt(t)
    if (w < 6) continue
    const sag = 13 * (1 - t * 0.5)
    const coil: Pt[] = []
    for (let j = 0; j <= 10; j++) {
      const u = j / 10
      coil.push([cx - w + u * 2 * w, y + Math.sin(u * Math.PI) * sag])
    }
    pen(ctx, coil, 2.2, rng, { smooth: 3, noise: 0.35 })
    // the bramble binding: short slanted ticks along each coil
    ctx.globalAlpha = 0.6
    for (let j = 1; j < 10; j++) {
      if (rng.chance(0.25)) continue
      const u = (j + rng.wob(0.25)) / 10
      const x = cx - w + u * 2 * w
      const yy = y + Math.sin(u * Math.PI) * sag
      penLine(ctx, [x - 3, yy + 3], [x + 4, yy + height / coils - 4], 1.1, rng)
    }
    ctx.globalAlpha = 1
  }
  // shade down the side away from the sun
  ctx.globalAlpha = 0.5
  hatch(ctx, () => {
    ctx.moveTo(cx + half * 0.2, base - 14 - height)
    for (let k = 24; k >= 0; k--) ctx.lineTo(cx + widthAt(k / 24), base - 14 - (k / 24) * height)
    ctx.lineTo(cx + half * 0.5, base - 14)
    ctx.closePath()
  }, rng, { angle: Math.PI * 0.3, gap: 6, w: 1, box: [cx, base - height - 20, half + 10, height + 20], fade: 'start' })
  ctx.globalAlpha = 1
  pen(ctx, [...outline, outline[0]], 2.6, rng, { smooth: 2, noise: 0.3 })
  // the door
  ctx.beginPath()
  ctx.moveTo(cx - 62, base - 16)
  ctx.quadraticCurveTo(cx - 60, base - 58, cx - 36, base - 58)
  ctx.quadraticCurveTo(cx - 12, base - 58, cx - 10, base - 16)
  ctx.closePath()
  ctx.fill()
}

function bee(ctx: Ctx, rng: Rng, x: number, y: number, s: number, heading: number) {
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(heading)
  ctx.fillStyle = INK
  ctx.beginPath()
  ctx.ellipse(0, 0, 5.4 * s, 3.2 * s, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.beginPath()
  ctx.arc(6 * s, 0, 2.4 * s, 0, Math.PI * 2)
  ctx.fill()
  ctx.globalAlpha = 0.45
  for (const side of [-1, 1]) {
    ctx.beginPath()
    ctx.ellipse(-1 * s, side * 5 * s, 5 * s, 2.4 * s, side * (0.5 + rng.wob(0.2)), 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
}

function bees(ctx: Ctx, rng: Rng) {
  // out of the door and away over the water, toward the far shore
  const [cx, base] = SKEP
  const from: Pt = [cx - 40, base - 40]
  for (let k = 0; k < 34; k++) {
    const t = Math.pow(rng.next(), 0.8)
    const x = from[0] - t * 760 + rng.wob(50 + t * 60)
    const y = from[1] - Math.sin(t * Math.PI * 0.55) * 330 + rng.wob(34 + t * 40)
    bee(ctx, rng, x, y, 1.5 - t * 0.95, Math.PI + rng.wob(0.7))
  }
  for (let k = 0; k < 7; k++) bee(ctx, rng, cx + rng.wob(150), base - 60 - rng.range(0, 330), rng.range(1, 1.5), rng.range(0, 6.28))
}

export function drawMeridewCover(ctx: Ctx, w: number, h: number): void {
  const rng = new Rng(4120512)
  ctx.save()
  ctx.scale(w / W, h / H)
  parchment(ctx, W, H, rng, { age: 0.3, vignette: 0.24 })
  sky(ctx, rng)
  hills(ctx, rng)
  lake(ctx, rng)
  foreground(ctx, rng)
  skep(ctx, rng)
  bees(ctx, rng)
  // a thin rule inside the edge, as a plate mark
  ctx.fillStyle = INK
  ctx.globalAlpha = 0.5
  penLine(ctx, [18, 18], [W - 18, 18], 1.4, rng)
  penLine(ctx, [W - 18, 18], [W - 18, H - 18], 1.4, rng)
  penLine(ctx, [W - 18, H - 18], [18, H - 18], 1.4, rng)
  penLine(ctx, [18, H - 18], [18, 18], 1.4, rng)
  ctx.globalAlpha = 1
  ctx.restore()
}
