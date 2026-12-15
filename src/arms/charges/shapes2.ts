/** More shapes, and the sky and the land. Every drawing here is the app's own. */
import type { Charge } from './types'

type Pt = [number, number]
const r1 = (n: number) => Math.round(n * 10) / 10
/** A point given from the middle of the box, written so that both sides of the middle round alike. */
const xy = ([x, y]: Pt) => `${r1(50 + Math.sign(x) * r1(Math.abs(x)))},${r1(50 + Math.sign(y) * r1(Math.abs(y)))}`
/** Out from the middle: 0 degrees is up, then clockwise. */
const polar = (r: number, deg: number): Pt => [r * Math.sin((deg * Math.PI) / 180), -r * Math.cos((deg * Math.PI) / 180)]
const poly = (pts: Pt[]) => `M${pts.map(xy).join('L')}Z`
const strokes = (pairs: [Pt, Pt][]) => pairs.map(([a, b]) => `M${xy(a)}L${xy(b)}`).join('')
/** A quarter turn clockwise, `k` times. */
const turn = ([x, y]: Pt, k: number): Pt => (k % 4 === 0 ? [x, y] : turn([-y, x], k - 1))
/** The same points four times round the middle. */
const quarters = (pts: Pt[]): Pt[] => [0, 1, 2, 3].flatMap((k) => pts.map((p) => turn(p, k)))
const across = ([x, y]: Pt): Pt => [-x, y]
/** A disc at the middle drawn the other way round, which cuts a hole. */
const hole = (r: number) => `M50,${50 - r}A${r},${r} 0 0,0 50,${50 + r}A${r},${r} 0 0,0 50,${50 - r}Z`

/** One step of an outline: a straight line to a point, or a curve by two handles to a point. */
type Step = Pt[]
const steps = (list: Step[]) => list.map((s) => (s.length === 3 ? 'C' : 'L') + s.map(xy).join(' ')).join('')
/** The same steps walked from their far end back to `start`. */
function backwards(start: Pt, list: Step[]): Step[] {
  const out: Step[] = []
  for (let i = list.length - 1; i >= 0; i--) {
    const to = i ? list[i - 1][list[i - 1].length - 1] : start
    out.push(list[i].length === 3 ? [list[i][1], list[i][0], to] : [to])
  }
  return out
}
/** A smooth curve through points given from the middle of the box: the steps after the first point. */
function through(pts: Pt[]): string {
  const p = (i: number) => pts[Math.max(0, Math.min(pts.length - 1, i))]
  const list: Step[] = []
  for (let i = 0; i < pts.length - 1; i++) {
    const [a, b, c, e] = [p(i - 1), p(i), p(i + 1), p(i + 2)]
    list.push([[b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6], [c[0] + (b[0] - e[0]) / 6, c[1] + (b[1] - e[1]) / 6], c])
  }
  return steps(list)
}
/** Points written in the box's own numbers, as points from its middle. */
const fromBox = (pts: Pt[]): Pt[] => pts.map(([x, y]) => [x - 50, y - 50])

/** A cross whose every arm is a small cross. */
function crosslet(): string {
  const [t, from, to, wide, end] = [5, 26.5, 36.5, 16, 46]
  return poly(quarters([[-t, -t], [-t, -from], [-wide, -from], [-wide, -to], [-t, -to], [-t, -end], [t, -end], [t, -to], [wide, -to], [wide, -from], [t, -from]]))
}

/** A cross whose every arm ends in two hooks curling out and back. */
function moline(): string {
  const h = 5.5
  const start: Pt = [-h, -h]
  const half: Step[] = [
    [[-h, -25]],
    [[-h, -31.5], [-12.5, -33.5], [-13.5, -28]],
    [[-13.8, -26], [-15.5, -24], [-17.5, -23]],
    [[-21.5, -25.5], [-24, -30], [-23.5, -36]],
    [[-23, -42.5], [-16, -46], [-11, -46]],
    [[-6.5, -46], [-2.5, -41], [0, -35]],
  ]
  const arm = [...half, ...backwards(start, half).map((s) => s.map(across))]
  return `M${xy(start)}${[0, 1, 2, 3].map((k) => steps(arm.map((s) => s.map((p) => turn(p, k))))).join('')}Z`
}

/** Along the two slanting lines through the middle, where a fret is a square frame and a plus sign. */
const slant = ([u, v]: Pt): Pt => [(u + v) * Math.SQRT1_2, (u - v) * Math.SQRT1_2]
const FRET = { out: 46 * Math.SQRT1_2, in: 46 * Math.SQRT1_2 - 7, half: 3.5, end: 60 }
function fret(): string {
  const { out, in: inner, half, end } = FRET
  const frame = quarters([[-out, -out], [-half, -out], [-half, -end], [half, -end], [half, -out]])
  const gap: Pt[] = [[half, half], [half, inner], [inner, inner], [inner, half]]
  return poly(frame.map(slant)) + [0, 1, 2, 3].map((k) => poly(gap.map((p) => slant(turn(p, k))))).join('')
}
/** Which band is on top where two cross: the edges of the one above, drawn across the one below. */
function fretWeave(): string {
  const { out, in: inner, half } = FRET
  const pairs: [Pt, Pt][] = [[[-half, -half], [half, -half]], [[-half, half], [half, half]]]
  for (const s of [-1, 1]) {
    // The frame over the first bar, the second bar over the frame.
    for (const at of [inner, out]) pairs.push([[s * at, -half], [s * at, half]])
    for (const side of [-half, half]) pairs.push([[side, s * inner], [side, s * out]])
  }
  return strokes(pairs.map(([a, b]) => [slant(a), slant(b)]))
}

/** Round petals about the middle, the first one up: each a disc `r` wide, `far` from the middle. */
function foil(petals: number, far: number, r: number): string {
  const half = 180 / petals
  const rad = (half * Math.PI) / 180
  // Where two petals meet, out along the line between them.
  const notch = far * Math.cos(rad) + Math.sqrt(r * r - (far * Math.sin(rad)) ** 2)
  const big = notch * Math.cos(rad) < far ? 1 : 0
  let d = `M${xy(polar(notch, -half))}`
  for (let k = 0; k < petals; k++) d += `A${r},${r} 0 ${big},1 ${xy(polar(notch, half + k * 2 * half))}`
  return `${d}Z`
}

/** Four long points and four short ones between. */
const COMPASS = { long: 46, short: 31, dip: 16.5, at: 30 }
function compass(): string {
  const { long, short, dip, at } = COMPASS
  const pts: Pt[] = []
  for (let k = 0; k < 4; k++) pts.push(polar(long, k * 90), polar(dip, k * 90 + at), polar(short, k * 90 + 45), polar(dip, k * 90 + 90 - at))
  return poly(pts)
}
const compassLines = () => strokes([0, 45, 90, 135].map((a) => [polar(a % 90 ? COMPASS.short : COMPASS.long, a), polar(a % 90 ? COMPASS.short : COMPASS.long, a + 180)]))

/** A star at the top, and streaming down from it a tail that narrows to three wavy tongues, the middle one the longest. */
const COMET = { up: 28, outer: 18, inner: 9.5 }
const cometStar = (r: number, deg: number): Pt => [polar(r, deg)[0], polar(r, deg)[1] - COMET.up]
/** Where the tail leaves the star: part of the way along the lower edge of its lowest right-hand point. */
function cometRoot(): Pt {
  const [dip, tip] = [cometStar(COMET.inner, 150), cometStar(COMET.outer, 120)]
  return [dip[0] + (tip[0] - dip[0]) * 0.4, dip[1] + (tip[1] - dip[1]) * 0.4]
}
function comet(): string {
  const star: Pt[] = []
  for (let a = 240; a <= 480; a += 30) star.push(cometStar(a % 60 ? COMET.inner : COMET.outer, a))
  const root = cometRoot()
  // The right-hand edges in the box's own numbers: down the outside to the side tongue's point, up to where it parts from the middle tongue, down to the foot.
  const edges: Pt[][] = [
    [[50 + root[0], 50 + root[1]], [62.5, 39], [65, 47], [63.5, 56], [65, 65], [63, 75], [60, 84]],
    [[60, 84], [58.5, 76], [58, 68], [56, 60]],
    [[56, 60], [56.5, 70], [54.5, 80], [52, 89], [50, 96]],
  ].map((e) => fromBox(e as Pt[]))
  const right = edges.map(through).join('')
  const left = [...edges].reverse().map((e) => through([...e].reverse().map(across))).join('')
  return `M${xy(across(root))}L${star.map(xy).join('L')}L${xy(root)}${right}${left}Z`
}
/** The foot of the star, drawn over the tail, and a streak down each tongue. */
function cometLines(): string {
  const foot = [cometRoot(), cometStar(COMET.inner, 150), cometStar(COMET.outer, 180)]
  const streak = fromBox([[56, 41], [59, 49], [60, 58], [61, 67], [60.5, 76]])
  return `M${[...foot, ...foot.slice(0, 2).reverse().map(across)].map(xy).join('L')}M${xy(streak[0])}${through(streak)}M${xy(across(streak[0]))}${through(streak.map(across))}M50,46L50,86`
}

/** A flame: sharp at its tips and where two tongues part, smooth between. */
function flame(): string {
  const parts: Pt[][] = [
    [[50, 95], [36, 93], [24, 84], [17, 70], [17, 56], [22, 44], [25, 34], [23, 24], [15, 14]],
    [[15, 14], [27, 22], [33, 34], [35, 46], [36, 56]],
    [[36, 56], [37, 42], [42, 28], [50, 16], [54, 3]],
    [[54, 3], [57, 14], [62, 26], [64, 38], [63, 48], [64, 58]],
    [[64, 58], [68, 48], [74, 40], [80, 32], [85, 20]],
    [[85, 20], [86, 34], [87, 48], [86, 62], [82, 76], [73, 88], [62, 94], [50, 95]],
  ]
  return `M50,95${parts.map((part) => through(fromBox(part))).join('')}Z`
}
/** The smaller flame drawn inside it. */
function flameWithin(): string {
  const parts: Pt[][] = [
    [[50, 89], [38, 86], [31, 76], [32, 66], [39, 58], [42, 48], [44, 38], [48, 26]],
    [[48, 26], [52, 37], [53, 47], [53, 56]],
    [[53, 56], [56, 52], [58, 47]],
    [[58, 47], [60, 57], [63, 67], [63, 77], [59, 86], [50, 89]],
  ]
  return `M50,89${parts.map((part) => through(fromBox(part))).join('')}`
}

export const SHAPES2: Charge[] = [
  {
    id: 'cross-crosslet', word: 'cross crosslet', plural: 'crosses crosslet', plain: 'Cross of crosses', plains: 'crosses of crosses', group: 'shapes', family: 'cross',
    art: { d: crosslet() },
  },
  {
    id: 'cross-moline', word: 'cross moline', plural: 'crosses moline', plain: 'Forked cross', group: 'shapes', family: 'cross', also: 'mill',
    art: { d: moline() },
  },
  {
    id: 'fret', word: 'fret', plural: 'frets', plain: 'Woven knot (fret)', group: 'shapes', also: 'lattice weave',
    art: { d: fret(), lines: fretWeave() },
  },
  {
    id: 'quatrefoil', word: 'quatrefoil', plural: 'quatrefoils', plain: 'Four-leaf flower (quatrefoil)', group: 'plants', family: 'foil', also: 'clover luck',
    art: { d: foil(4, 26, 20) + hole(5.5) },
  },
  {
    id: 'cinquefoil', word: 'cinquefoil', plural: 'cinquefoils', plain: 'Five-leaf flower (cinquefoil)', group: 'plants', family: 'foil', also: 'flower',
    art: { d: foil(5, 29, 18) + hole(5.5) },
  },
  {
    id: 'compass-star', word: 'compass star', plural: 'compass stars', plain: 'Compass star', group: 'sky', family: 'star', also: 'north rose map',
    art: { d: compass(), lines: compassLines() },
  },
  {
    id: 'comet', word: 'comet', plural: 'comets', plain: 'Comet', group: 'sky', long: true, slim: 44, also: 'shooting star',
    art: { d: comet(), lines: cometLines() },
  },
  {
    id: 'lightning', word: 'lightning bolt', plural: 'lightning bolts', plain: 'Lightning bolt', group: 'sky', long: true, slim: 44, also: 'thunderbolt storm',
    art: { d: 'M50,4L71,4L56,31L69,31L51,61L63,61L36,96L45,67L31,67L43,40L29,40Z' },
  },
  {
    id: 'flame', word: 'flame', plural: 'flames', plain: 'Flame', group: 'sky', also: 'fire',
    art: { d: flame(), lines: flameWithin() },
  },
  {
    id: 'mountain', word: 'mountain', plural: 'mountains', plain: 'Mountain', group: 'sky', also: 'hill peak mount',
    art: { d: 'M4,92L24,40L32.2,61.4L50,8L67.8,61.4L76,40L96,92Z', lines: 'M40.7,36L44,30L47,36L50,29L53,36L56,30L59.3,36M17.1,58L20.5,53L24,59L27.5,53L30.9,58M69.1,58L72.5,53L76,59L79.5,53L82.9,58' },
  },
]
