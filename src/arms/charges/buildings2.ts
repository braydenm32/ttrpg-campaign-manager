/** More buildings, and four things a hall keeps. Every drawing here is the app's own. */
import type { Charge } from './types'

const r1 = (n: number) => Math.round(n * 10) / 10

/** One step of an outline, its numbers as written: M, L, C, Q or A, ending where the step ends. */
interface Step { c: string; a: number[] }
/** Reads an outline written with one letter for each step (M L C Q A Z, no shorthand) as its parts. */
function read(d: string): Step[][] {
  const parts: Step[][] = []
  for (const m of d.match(/[MLCQAZ][^MLCQAZ]*/g) ?? []) {
    const a = (m.slice(1).match(/-?[\d.]+/g) ?? []).map(Number)
    if (m[0] === 'M') parts.push([{ c: 'M', a }])
    else if (m[0] !== 'Z') parts[parts.length - 1].push({ c: m[0], a })
  }
  return parts
}
const endOf = (s: Step): number[] => s.a.slice(-2)
const pairs = (a: number[]) => a.map((n, i) => r1(n) + (i === a.length - 1 ? '' : i % 2 ? ' ' : ',')).join('')
const write = (steps: Step[]) => steps.map((s) => s.c + (s.c === 'A' ? `${s.a[0]},${s.a[1]} ${s.a[2]} ${s.a[3]},${s.a[4]} ${pairs(s.a.slice(5))}` : pairs(s.a))).join('')
/** The same steps on the other side of the middle (x = 50). */
const across = (steps: Step[]): Step[] =>
  steps.map((s) => (s.c === 'A' ? { c: 'A', a: [s.a[0], s.a[1], s.a[2], s.a[3], 1 - s.a[4], 100 - s.a[5], s.a[6]] } : { c: s.c, a: s.a.map((n, i) => (i % 2 ? n : 100 - n)) }))
/** The same steps walked from the far end back to the start. */
function backwards(steps: Step[]): Step[] {
  const out: Step[] = [{ c: 'M', a: endOf(steps[steps.length - 1]) }]
  for (let i = steps.length - 1; i > 0; i--) {
    const s = steps[i]
    const to = endOf(steps[i - 1])
    if (s.c === 'C') out.push({ c: 'C', a: [s.a[2], s.a[3], s.a[0], s.a[1], ...to] })
    else if (s.c === 'Q') out.push({ c: 'Q', a: [s.a[0], s.a[1], ...to] })
    else if (s.c === 'A') out.push({ c: 'A', a: [s.a[0], s.a[1], s.a[2], s.a[3], 1 - s.a[4], ...to] })
    else out.push({ c: 'L', a: to })
  }
  return out
}
/** A closed outline from its right-hand side, top to bottom: the left side is the same side turned over, so the two match exactly. */
function sym(half: string): string {
  const steps = read(half)[0]
  const left = write(backwards(across(steps))).replace(/^M[^A-Z]*/, (m) => (endOf(steps[steps.length - 1])[0] === 50 ? '' : `L${m.slice(1)}`))
  return `${write(steps)}${left}Z`
}
/** Closed parts on the other side of the middle, still drawn the same way round. */
const twin = (d: string) => read(d).map((p) => `${write(backwards(across(p)))}Z`).join('')
/** Closed parts, and the same parts on the other side of the middle. */
const each = (d: string) => d + twin(d)
/** Pen lines, and the same lines on the other side of the middle. */
const both = (d: string) => d + read(d).map((p) => write(across(p))).join('')
/** Closed parts moved sideways. */
const moved = (d: string, dx: number) =>
  read(d).map((p) => `${write(p.map((s) => (s.c === 'A' ? { c: 'A', a: [...s.a.slice(0, 5), s.a[5] + dx, s.a[6]] } : { c: s.c, a: s.a.map((n, i) => (i % 2 ? n : n + dx)) })))}Z`).join('')
/** An oval, and one drawn the other way round, which cuts a hole. */
const oval = (x: number, y: number, rx: number, ry = rx) => `M${x},${r1(y - ry)}A${rx},${ry} 0 0,1 ${x},${r1(y + ry)}A${rx},${ry} 0 0,1 ${x},${r1(y - ry)}Z`
const ovalCut = (x: number, y: number, rx: number, ry = rx) => `M${x},${r1(y - ry)}A${rx},${ry} 0 0,0 ${x},${r1(y + ry)}A${rx},${ry} 0 0,0 ${x},${r1(y - ry)}Z`
/** An upright box, and one drawn the other way round, which cuts a hole. */
const box = (x0: number, y0: number, x1: number, y1: number) => `M${x0},${y0}L${x1},${y0}L${x1},${y1}L${x0},${y1}Z`
const boxCut = (x0: number, y0: number, x1: number, y1: number) => `M${x0},${y0}L${x0},${y1}L${x1},${y1}L${x1},${y0}Z`

/** A portcullis: the rail, five bars with spear points and four cross bars as one outline, the squares between them cut out, and a chain at each end of the rail. */
function portcullis(): string {
  let d = sym('M50,5L96,5L96,12L82.5,12L82.5,81L84.5,81L80,96L75.5,81L77.5,81L77.5,72L67.5,72L67.5,81L69.5,81L65,96L60.5,81L62.5,81L62.5,72L52.5,72L52.5,81L54.5,81L50,96')
  for (const y of [12, 27, 42, 57]) for (const x of [22.5, 37.5, 52.5, 67.5]) d += boxCut(x, y, x + 10, y + 10)
  let chain = ''
  for (const y of [16.5, 32.5, 48.5, 64.5]) chain += oval(8.5, y, 4, 5.5) + ovalCut(8.5, y, 1.7, 3.2) + box(6.8, y + 5, 10.2, y + 11)
  chain += oval(8.5, 79.5, 6) + ovalCut(8.5, 79.5, 2.8)
  return d + each(chain)
}
const PORTCULLIS_LINES = [20, 35, 50, 65, 80].map((x) => `M${x},83.5L${x},91`).join('')

/** The windmill: the hub's height, half a stock's width, where a sail's frame begins and ends along its stock, half its width, and the cap's radius. */
const [HUB_Y, STOCK, SAIL_FROM, SAIL_TO, SAIL_HALF, CAP] = [45, 2, 14, 51, 6.5, 11]
const HALF_TURN = Math.SQRT1_2
/** A point of the sail that points up to the right (or down to the right): so far out along it, so far to the side the clock comes from. */
const sailAt = (up: boolean, out: number, side: number): string =>
  up ? `${r1(50 + HALF_TURN * (out - side))},${r1(HUB_Y - HALF_TURN * (out + side))}` : `${r1(50 + HALF_TURN * (out + side))},${r1(HUB_Y + HALF_TURN * (out - side))}`
/** The tower's side: how far from the middle at a height. */
const towerAt = (y: number) => 6.5 + ((y - HUB_Y) * 9) / 43
/** How far along the lower sail's under edge the tower's side comes out from behind it. */
const TOWER_OUT = (() => {
  const h = HALF_TURN * SAIL_HALF
  const slope = 9 / 43
  return (6.5 + h * (1 + slope)) / (1 - slope) / HALF_TURN
})()
/** The whole mill as one outline, so the sails lie over the tower with no line of it showing through: the cap, a sail, the cap again, the lower sail, the tower and its mound. */
function windmill(): string {
  const capOut = Math.sqrt(CAP * CAP - STOCK * STOCK)
  const sail = (up: boolean) =>
    `L${sailAt(up, SAIL_FROM, STOCK)}L${sailAt(up, SAIL_FROM, SAIL_HALF)}L${sailAt(up, SAIL_TO, SAIL_HALF)}L${sailAt(up, SAIL_TO, -SAIL_HALF)}`
  return sym(
    `M50,${HUB_Y - CAP - 5}L51.5,${r1(HUB_Y - Math.sqrt(CAP * CAP - 2.25))}A${CAP},${CAP} 0 0,1 ${sailAt(true, capOut, STOCK)}` +
    sail(true) + `L${sailAt(true, SAIL_FROM, -SAIL_HALF)}L${sailAt(true, SAIL_FROM, -STOCK)}L${sailAt(true, capOut, -STOCK)}` +
    `A${CAP},${CAP} 0 0,1 ${sailAt(false, capOut, STOCK)}` + sail(false) +
    `L${sailAt(false, TOWER_OUT, -SAIL_HALF)}L${r1(50 + towerAt(88))},88C74,89 84,92 90,96L50,96`,
  )
}
function windmillLines(): string {
  let d = `M${sailAt(false, TOWER_OUT, -SAIL_HALF)}L${sailAt(false, SAIL_FROM, -SAIL_HALF)}L${sailAt(false, SAIL_FROM, STOCK)}`
  for (const up of [true, false]) {
    d += `M${sailAt(up, 3.5, 0)}L${sailAt(up, SAIL_TO, 0)}`
    for (const out of [23.2, 32.5, 41.8]) d += `M${sailAt(up, out, -SAIL_HALF)}L${sailAt(up, out, SAIL_HALF)}`
  }
  return `M50,${HUB_Y - 3.5}A3.5,3.5 0 0,1 50,${HUB_Y + 3.5}A3.5,3.5 0 0,1 50,${HUB_Y - 3.5}M45.5,88.5L45.5,80A4.5,4.5 0 0,1 54.5,80L54.5,88.5M48,72L48,68A2,2 0 0,1 52,68L52,72Z` + both(d)
}
const WINDMILL = windmill()
const WINDMILL_LINES = windmillLines()

/** A ray of the lighthouse's light, to the right: a wedge that widens as it goes. */
function ray(deg: number): string {
  const [c, s] = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)]
  const far = (46 - 4.5 * Math.abs(s)) / c
  const at = (out: number, side: number) => `${r1(50 + out * c - side * s)},${r1(23 + out * s + side * c)}`
  return `M${at(13, -1.2)}L${at(far, -4.5)}L${at(far, 4.5)}L${at(13, 1.2)}Z`
}
const LIGHTHOUSE = sym('M50,4C52,4 53.2,5.3 53.2,7C53.2,8 52.8,8.8 52.2,9.4C57,10.5 60,13 60.5,17L57,17L57,29L67,29L67,36L62,36L59,41L66,86L71,83L77,88L83,86L90,96L50,96') + each(ray(-17) + ray(0) + ray(17))
const LIGHTHOUSE_LINES = 'M46.5,17.5L46.5,29M53.5,17.5L53.5,29M33.5,32.5L66.5,32.5M39.5,52L60.5,52M38.7,57L61.3,57M37,68L63,68M36.2,73L63.8,73M45.5,90L45.5,82A4.5,4.5 0 0,1 54.5,82L54.5,90'

const WELL =
  sym('M50,4L95,19L95,23L79,23L79,32L84,32L84,37.5L79,37.5L79,63L87,63L87,69L84,69L84,92L87,92L87,96L50,96') +
  'M27,23L27,32L40,32L40,30.5L60,30.5L60,32L73,32L73,23Z' +
  'M27,37.5L27,63L73,63L73,37.5L60,37.5L60,39L51.5,39L51.5,45.5L58.5,45.5L56,58.5L44,58.5L41.5,45.5L48.5,45.5L48.5,39L40,39L40,37.5Z' +
  'M84,32L89,32L89,48L96,48L96,53L84,53Z'
const WELL_LINES =
  'M16,76.5L84,76.5M16,84.5L84,84.5M33,69L33,76.5M50,69L50,76.5M67,69L67,76.5M24.5,76.5L24.5,84.5M41.5,76.5L41.5,84.5M58.5,76.5L58.5,84.5M75.5,76.5L75.5,84.5M33,84.5L33,92M50,84.5L50,92M67,84.5L67,92' +
  'M44,31L44,38.5M56,31L56,38.5M42.3,50L57.7,50M10,21L90,21'

/** A turned post of the hourglass, drawn on the middle line and then moved out to one side. */
const POST = sym('M50,11L53.5,11L53.5,15L52,17Q55,31 52,46L54,48L54,52L52,54Q55,69 52,83L53.5,85L53.5,89L50,89')
const HOURGLASS =
  box(10, 4, 90, 11) + box(10, 89, 90, 96) +
  sym('M50,11L67,11C72.5,16 72.5,26 66,34C61,41 53,45 52.5,50C53,55 61,59 66,66C72.5,74 72.5,84 67,89L50,89') +
  moved(POST, -34) + moved(POST, 34)
const HOURGLASS_LINES = 'M30.5,24Q50,31 69.5,24M50,51L50,70M35,85.5Q50,62 65,85.5M10.5,7.5L89.5,7.5M10.5,92.5L89.5,92.5'

const LANTERN =
  oval(50, 10.5, 6.5) + ovalCut(50, 10.5, 3.2) +
  sym('M50,16L53,16L53,19.5C62,20 72,26 80,33L80,37L76,37L72,82L78,82L78,89L74,89L73,96L66,96L65,89L50,89') +
  'M30.5,37L34,82L46.5,82L46.5,70L53.5,70L53.5,82L66,82L69.5,37Z' +
  sym('M50,40C53.5,47 58,53 58,60.5C58,67 54,71 50,71')
const LANTERN_LINES = 'M22.5,85.5L77.5,85.5M50,52C52,56 54.5,59.5 54.5,63C54.5,66 52.5,68 50,68C47.5,68 45.5,66 45.5,63C45.5,59.5 48,56 50,52' + both('M56,20.5C58.5,24 60,29 60.5,36.5M64,23C67.5,27 69.5,31 70.5,36.5')

/** One pan of the scales with its three cords, hanging from a point under the beam. */
const pan = (x: number) =>
  `M${x - 1.5},19L${x + 1.5},19L${x + 14},66L${x + 14},69C${x + 12},75 ${x + 6},77.5 ${x},77.5C${x - 6},77.5 ${x - 12},75 ${x - 14},69L${x - 14},66Z` +
  `M${x - 1.4},33.5L${r1(x - 11.1)},66L${x - 1.4},66Z` + `M${x + 1.4},33.5L${x + 1.4},66L${r1(x + 11.1)},66Z`
const SCALES = sym('M50,4C53,4 54.5,6 54.5,8C54.5,10 53.5,11.5 52,12L55,13L91,13A3,3 0 0,1 91,19L53,19L53,80L58,84L64,84L64,90L72,90L72,96L50,96') + pan(18) + pan(82)
const SCALES_LINES = 'M47,19L53,19M36,90L64,90M42,84L58,84' + both('M5,69L31,69')

const ROOK = sym('M50,36C55,28 60,17 66,6C76,2 90,6 96,20C97,27 93,33 87,34C90,29 89,23 84,21C78,19 73,26 69,33C66,39 63,45 60,49L63,49L63,54L60,54C61,66 70,76 82,83L88,83L88,96L50,96')
const ROOK_LINES = 'M37,51.5L63,51.5M12,89.5L88,89.5'

export const BUILDINGS2: Charge[] = [
  {
    id: 'portcullis', word: 'portcullis', plural: 'portcullises', plain: 'Castle gate (portcullis)', group: 'buildings', also: 'grate',
    art: { d: portcullis(), lines: PORTCULLIS_LINES },
  },
  {
    id: 'windmill', word: 'windmill', plural: 'windmills', plain: 'Windmill', group: 'buildings', also: 'mill miller',
    art: { d: WINDMILL, lines: WINDMILL_LINES },
  },
  {
    id: 'lighthouse', word: 'lighthouse', plural: 'lighthouses', plain: 'Lighthouse', group: 'buildings', also: 'beacon',
    art: { d: LIGHTHOUSE, lines: LIGHTHOUSE_LINES },
  },
  {
    id: 'well', word: 'well', plural: 'wells', plain: 'Well', group: 'buildings', also: 'water fountain',
    art: { d: WELL, lines: WELL_LINES },
  },
  {
    id: 'hourglass', word: 'hourglass', plural: 'hourglasses', plain: 'Hourglass', group: 'things', also: 'time sand',
    art: { d: HOURGLASS, lines: HOURGLASS_LINES },
  },
  {
    id: 'lantern', word: 'lantern', plural: 'lanterns', plain: 'Lantern', group: 'things', also: 'lamp light',
    art: { d: LANTERN, lines: LANTERN_LINES },
  },
  {
    id: 'scales', word: 'pair of scales', plural: 'pairs of scales', plain: 'Scales', plains: 'pairs of scales', group: 'things', also: 'balance justice merchant',
    art: { d: SCALES, lines: SCALES_LINES },
  },
  {
    id: 'chess-rook', word: 'chess-rook', plural: 'chess-rooks', plain: 'Chess rook', group: 'things', also: 'game castle',
    art: { d: ROOK, lines: ROOK_LINES },
  },
]
