/** People: the open hand and the skull. The app's own drawings (see types.ts for how art is kept). */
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
/** Closed parts drawn the other way round, which cuts them out as holes. */
const cut = (d: string) => read(d).map((p) => `${write(backwards(p))}Z`).join('')
/** Closed parts on the other side of the middle, still drawn the same way round. */
const twin = (d: string) => read(d).map((p) => `${write(backwards(across(p)))}Z`).join('')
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

const HAND = 'M28,96L28,86C22,80 16,71 16,60L16,30C16,25.5 18.5,22 21.7,22C25,22 27.5,25.5 27.5,30L27.5,16C27.5,11.5 30,8.5 33.2,8.5C36.5,8.5 39,11.5 39,16L39,11C39,6.5 41.5,4 44.7,4C48,4 50.5,6.5 50.5,11L50.5,17C50.5,12.5 53,9.5 56.2,9.5C59.5,9.5 62,12.5 62,17L62,50C63.5,53 66.5,52 69,48L78,35C80,32 85,31.5 87,35C89,39 86.5,44 83,50C78,58 73,66 71,74C69,82 66,86 64,89L64,96Z'
const HAND_LINES = 'M27.5,30L27.5,52M39,16L39,50M50.5,17L50.5,50M22,64C32,56 46,58 58,52M50,58C47,70 50,80 56,90'

const SOCKET = through('55,46 61,38 74,37 82,45 78,56 65,59.5 56,54', true)
const SKULL =
  sym('M50,4C74,4 91,20 91,42C91,50 89,55 86,59C88,62 88,66 85,69C80,74 74,74 72,80L71,91C71,95.5 64.3,95.5 64.3,91C64.3,96 57.2,96 57.2,91.5C57.2,96.5 50,96.5 50,92') +
  cut(SOCKET) + cut(twin(SOCKET)) + cut(sym('M50,59C53,63 57,68 57,71C57,74.5 53,75 50,71.5'))
const SKULL_LINES = 'M30.5,84L69.5,84M50,92L50,84' + both('M64.3,91L64.3,84M57.2,91.5L57.2,84')

export const PEOPLE: Charge[] = [
  {
    id: 'hand', word: 'hand', plural: 'hands', plain: 'Hand', group: 'people', family: 'hand', also: 'palm',
    art: { d: HAND, lines: HAND_LINES },
  },
  {
    id: 'skull', word: 'skull', plural: 'skulls', plain: 'Skull', group: 'people', also: 'death',
    art: { d: SKULL, lines: SKULL_LINES },
  },
]
