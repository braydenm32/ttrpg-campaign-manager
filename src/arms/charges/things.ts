/** Things: the key, the crown, the anvil, the anchor, the horn, the harp, the bell, the book, the cup and the wheel. The app's own drawings (see types.ts for how art is kept). */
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
/** Pen lines, and the same lines on the other side of the middle. */
const both = (d: string) => d + read(d).map((p) => write(across(p))).join('')
/** A smooth curve through points written 'x,y x,y …': the steps after the first point, or a closed loop. */
function through(points: string, closed = false): string {
  const pts = points.split(' ').map((p) => p.split(',').map(Number))
  const n = pts.length
  const p = (i: number) => (closed ? pts[(i + n) % n] : pts[Math.max(0, Math.min(n - 1, i))])
  let d = closed ? `M${pts[0].join(',')}` : ''
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const [a, b, c, e] = [p(i - 1), p(i), p(i + 1), p(i + 2)]
    d += `C${r1(b[0] + (c[0] - a[0]) / 6)},${r1(b[1] + (c[1] - a[1]) / 6)} ${r1(c[0] - (e[0] - b[0]) / 6)},${r1(c[1] - (e[1] - b[1]) / 6)} ${c[0]},${c[1]}`
  }
  return closed ? `${d}Z` : d
}
/** A disc, and one drawn the other way round, which cuts a hole. */
const disc = (x: number, y: number, r: number) => `M${x},${r1(y - r)}A${r},${r} 0 0,1 ${x},${r1(y + r)}A${r},${r} 0 0,1 ${x},${r1(y - r)}Z`
const hole = (x: number, y: number, r: number) => `M${x},${r1(y - r)}A${r},${r} 0 0,0 ${x},${r1(y + r)}A${r},${r} 0 0,0 ${x},${r1(y - r)}Z`

const KEY = 'M54,4C56.5,4 58.5,6 58.5,9L58.5,46L61.5,46L61.5,51L58.5,51L58.5,58.5A19,19 0 1,1 49.5,58.5L49.5,51L46.5,51L46.5,46L49.5,46L49.5,38L43,38L43,30L38,30L38,38L23,38L23,27L33,27L33,21L23,21L23,9L49.5,9C49.5,6 51.5,4 54,4Z' + hole(54, 77, 10)
const KEY_LINES = 'M54,62.5A14.5,14.5 0 0,1 54,91.5A14.5,14.5 0 0,1 54,62.5M46.5,48.5L61.5,48.5'

const CROWN = sym('M50,12C53,17 59,21 59,27C59,32 55,35 54,40C54,49 57,56 61,60L67,40.2A6,6 0 1,1 73,40.2L80,60C81.5,55 82,50 81.7,44.9C78.5,38 82,28 93.3,20.3C97,27 97,40 88.3,47.1C89.5,53 91,58 91,64L92,64L92,68.5L90,68.5L90,81L92,81L92,86L50,86')
const CROWN_LINES = 'M10,68.5L90,68.5M10,81L90,81M50,70.5L54,74.8L50,79L46,74.8ZM50,22L50,38' + both('M67,74.8A3,3 0 1,1 73,74.8A3,3 0 1,1 67,74.8M86,71.5L83,74.8L86,78L88.5,74.8Z')

const ANVIL = 'M4,28C14,24.5 24,23 33,23L33,20L96,20L96,35L80,37C73,38.5 67,46 66,56C66,64 73,70 90,72L90,84L62,84C59,77 45,77 42,84L14,84L14,72C31,70 38,64 38,56C38,48 34,43 27,40C19,37 10,33 4,28Z'
const ANVIL_LINES = 'M33,25.5L96,25.5M33,23C31.5,29 30,35 27,40M14,75L90,75'

const ANCHOR = sym('M50,3.5A9,9 0 0,1 55,20L55,24L74,24L74,22L78.5,22L78.5,33L74,33L74,31L55,31L55,79C64,83 76,79 80,66L72,63L89,49L96,69L88,69C85,84 68,95 52,93.5L50,96.5') + hole(50, 12.5, 4.5)
const ANCHOR_LINES = both('M88,54L85.5,67M74,24L74,31')

const HORN =
  'M2.5,44L12,43.5L11.5,47.5L10.1,52' + through('10.1,52 15.6,66 28.8,77.1 45,80 59.8,74.5 68.8,62.8 69.6,53.3') +
  'L67.5,51C72,44 92,46 97,55.5L95.2,57.9' + through('95.2,57.9 87,73.3 68.3,89.3 45,94 23.3,86.7 8.6,70 4.2,52.6') + 'L3,48Z' +
  'M12.6,69C15,47 32,26 47,13L53,13C64,30 71.5,50 68.8,72L65.2,71C67.5,52 61,34 50,19C36,30 20,49 16.6,70.5Z' + disc(50, 10, 6.5) + hole(50, 10, 2.8)
const HORN_LINES = 'M16.3,67.6L9.9,71.8M22.7,73.7L16.4,80.8M66,67.9L80.5,81M60.6,73.9L69.7,88.5M67.5,51C72,57 92,60 97,55.5M3,48L11.5,47.5'

/** A harp: the frame, with the gaps between its strings cut out. */
function harp(): string {
  const neck = (x: number) => r1(21.5 - 3.5 * Math.sin(((x - 18) * Math.PI) / 30))
  const box = (x: number) => r1(86 - (x - 29) * 1.467)
  /** The neck's lower edge from x1 back to x0, in short steps. */
  const under = (x1: number, x0: number) => {
    let d = ''
    for (let x = Math.ceil(x1 / 3) * 3 - 3; x > x0; x -= 3) d += `L${x},${neck(x)}`
    return `${d}L${x0},${neck(x0)}Z`
  }
  let d = 'M11,6C24,0 38,12 52,13C66,14 75,11 82,7L92.6,14L36.7,96L19,96C8,78 4,54 6,30C7,20 8,11 11,6Z'
  d += `M18,${neck(18)}C13.5,44 14,68 25.3,85L25.3,${neck(25.3)}${under(25.3, 18)}`
  for (const x of [27.7, 35.7, 43.7, 51.7]) d += `M${x},${neck(x)}L${x},${box(x)}L${r1(x + 5.6)},${box(x + 5.6)}L${r1(x + 5.6)},${neck(x + 5.6)}${under(x + 5.6, x)}`
  return `${d}M59.7,${neck(59.7)}L59.7,${box(59.7)}L71.5,23.7${under(71.5, 59.7)}`
}
const HARP_LINES = 'M36.5,86L79,23.5'

const BELL = sym('M50,3A8,8 0 0,1 55,17.2L55,19C63,19 67,24 68,32C69.5,48 72,62 79,71C83,76 88,79 93,81L93,86L54,86A6,6 0 0,1 50,96.5') + hole(50, 11, 3.6)
const BELL_LINES = 'M33,31Q50,34.5 67,31M20.5,73Q50,78 79.5,73M14,79.5Q50,84.5 86,79.5'

const BOOK = sym('M50,25C60,15 80,15 96,21L96,81C80,75 60,75 53,84L53,88L50,88')
const BOOK_LINES = 'M50,25L50,84' + both('M50,29C60,20.5 78,20.5 92,25.5L92,76.5C78,71.5 60,71.5 50,80M57,34C64,29.5 76,29 86,32M57,43C64,38.5 76,38 86,41M57,52C64,47.5 76,47 86,50M57,61C64,56.5 76,56 86,59')

const CUP = sym('M50,6L83,6L83,10C82,30 73,44 57,48L54.5,53C63,53.5 63,65.5 54.5,66L54.5,72C56,81 68,86 80,89L80,95L50,95')
const CUP_LINES = 'M18,10.5Q50,15.5 82,10.5M24,30Q50,37 76,30M41.5,59.5L58.5,59.5M21,89.5L79,89.5'

/** A cart wheel: a disc with the eight gaps between its spokes cut out. */
function wheel(): string {
  const [rim, hub, half] = [37, 12, 3.3]
  const at = (r: number, deg: number) => `${r1(50 + r * Math.sin((deg * Math.PI) / 180))},${r1(50 - r * Math.cos((deg * Math.PI) / 180))}`
  const off = (r: number) => (Math.asin(half / r) * 180) / Math.PI
  let d = disc(50, 50, 46)
  for (let a = 0; a < 360; a += 45) d += `M${at(hub, a + off(hub))}A${hub},${hub} 0 0,1 ${at(hub, a + 45 - off(hub))}L${at(rim, a + 45 - off(rim))}A${rim},${rim} 0 0,0 ${at(rim, a + off(rim))}Z`
  return d
}
const WHEEL_LINES = 'M50,45A5,5 0 0,1 50,55A5,5 0 0,1 50,45'

export const THINGS: Charge[] = [
  {
    id: 'key', word: 'key', plural: 'keys', plain: 'Key', group: 'things', long: true, slim: true,
    art: { d: KEY, lines: KEY_LINES },
  },
  {
    id: 'crown', word: 'crown', plural: 'crowns', plain: 'Crown', group: 'things', also: 'coronet king',
    art: { d: CROWN, lines: CROWN_LINES },
  },
  {
    id: 'anvil', word: 'anvil', plural: 'anvils', plain: 'Anvil', group: 'things', also: 'smith forge',
    art: { d: ANVIL, lines: ANVIL_LINES },
  },
  {
    id: 'anchor', word: 'anchor', plural: 'anchors', plain: 'Anchor', group: 'things', also: 'ship sea',
    art: { d: ANCHOR, lines: ANCHOR_LINES },
  },
  {
    id: 'horn', word: 'hunting horn', plural: 'hunting horns', plain: 'Horn', group: 'things', also: 'bugle', faces: true,
    art: { d: HORN, lines: HORN_LINES },
  },
  {
    id: 'harp', word: 'harp', plural: 'harps', plain: 'Harp', group: 'things', also: 'music bard',
    art: { d: harp(), lines: HARP_LINES },
  },
  {
    id: 'bell', word: 'bell', plural: 'bells', plain: 'Bell', group: 'things',
    art: { d: BELL, lines: BELL_LINES },
  },
  {
    id: 'book', word: 'open book', plural: 'open books', plain: 'Book', group: 'things', also: 'tome scholar',
    art: { d: BOOK, lines: BOOK_LINES },
  },
  {
    id: 'cup', word: 'cup', plural: 'cups', plain: 'Cup', group: 'things', also: 'chalice goblet grail',
    art: { d: CUP, lines: CUP_LINES },
  },
  {
    id: 'wheel', word: 'wheel', plural: 'wheels', plain: 'Wheel', group: 'things', also: 'cart wagon',
    art: { d: wheel(), lines: WHEEL_LINES },
  },
]
