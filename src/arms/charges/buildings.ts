/** Buildings and ships: the tower, the castle, the bridge and the ship. The app's own drawings (see types.ts for how art is kept). */
import type { Charge } from './types'

const r1 = (n: number) => Math.round(n * 10) / 10
/** A step of an outline: two numbers a line to, four a quadratic, six a cubic, five an arc [radius, large, sweep, x, y]. */
type Step = number[]
const stepText = (s: Step, x: (n: number) => number, flip: boolean) =>
  s.length === 2 ? `L${x(s[0])},${s[1]}`
  : s.length === 4 ? `Q${x(s[0])},${s[1]} ${x(s[2])},${s[3]}`
  : s.length === 6 ? `C${x(s[0])},${s[1]} ${x(s[2])},${s[3]} ${x(s[4])},${s[5]}`
  : `A${s[0]},${s[0]} 0 ${s[1]},${flip ? 1 - s[2] : s[2]} ${x(s[3])},${s[4]}`
/** A pen line, and the same line on the other side of the middle. */
function pair(x0: number, y0: number, steps: Step[]): string {
  const one = (flip: boolean) => {
    const x = (n: number) => (flip ? r1(100 - n) : n)
    return `M${x(x0)},${y0}${steps.map((s) => stepText(s, x, flip)).join('')}`
  }
  return one(false) + one(true)
}
/** A closed outline from its right-hand side, top to bottom: the left side is the same side turned over, so the two match exactly. */
function sym(x0: number, y0: number, steps: Step[]): string {
  const m = (n: number) => r1(100 - n)
  const same = (n: number) => n
  const ends: [number, number][] = [[x0, y0]]
  let d = `M${x0},${y0}`
  for (const s of steps) {
    d += stepText(s, same, false)
    ends.push([s[s.length - 2], s[s.length - 1]])
  }
  const [ex, ey] = ends[ends.length - 1]
  if (ex !== 50) d += `L${m(ex)},${ey}`
  for (let i = steps.length - 1; i >= 0; i--) {
    const s = steps[i]
    const [px, py] = ends[i]
    d += s.length === 2 ? `L${m(px)},${py}`
      : s.length === 4 ? `Q${m(s[0])},${s[1]} ${m(px)},${py}`
      : s.length === 6 ? `C${m(s[2])},${s[3]} ${m(s[0])},${s[1]} ${m(px)},${py}`
      : `A${s[0]},${s[0]} 0 ${s[1]},${s[2]} ${m(px)},${py}`
  }
  return `${d}Z`
}

const TOWER = sym(50, 4, [
  [55.5, 4], [55.5, 13], [63, 13], [63, 4], [74, 4], [74, 23], [68.5, 28], [74, 88], [79, 88], [79, 96],
])

const CASTLE = sym(50, 38, [
  [53, 38], [53, 45], [59, 45], [59, 38], [65, 38], [65, 45], [68.8, 45], [69, 34], [66, 30],
  [66, 10], [73.5, 10], [73.5, 17], [77.2, 17], [77.2, 10], [84.8, 10], [84.8, 17], [88.5, 17], [88.5, 10], [96, 10], [96, 30],
  [93, 34], [94, 84], [96, 84], [96, 90], [58, 90], [58, 72], [8, 0, 0, 50, 64],
])

/** The top of the bridge's wall at x: a gentle hump. */
const hump = (x: number) => r1(32 + 7 * ((x - 50) / 46) ** 2)
/** A bridge of three arches: the battlements along its hump, then the piers and the arches between them, which are gaps. */
function bridge(): string {
  let d = 'M4,76'
  for (let x = 4; x < 96; x += 14) {
    const top = r1(hump(x + 4) - 6)
    d += `L${x},${top}L${x + 8},${top}`
    if (x + 8 < 96) d += `L${x + 8},${hump(x + 8)}L${x + 14},${hump(x + 14)}`
  }
  return `${d}L96,76L86.5,76L86.5,72L88,72L88,57A9.5,9.5 0 0,0 69,57L69,72L70.5,72L70.5,76L59.5,76L59.5,72L61,72L61,57A11,11 0 0,0 39,57L39,72L40.5,72L40.5,76L29.5,76L29.5,72L31,72L31,57A9.5,9.5 0 0,0 12,57L12,72L13.5,72L13.5,76Z`
}

const LYMPHAD =
  'M4.6,27A4.3,4.3 0 1,1 11.2,25.5C13,47 26,60 50,61C74,60 86.5,51 90,37A3.6,3.6 0 1,1 96,38.5C90.5,58 76,72 50,73C24,72 9,57 4.6,27Z' +
  'M84,56L86.8,55L91.5,70L96,82L91,86.5L88.5,73Z' +
  'M47.5,3.5H52.5V61H47.5Z' +
  'M22,17H78V21H22Z' +
  'M24,21L76,21C79,30 79,42 75,53C60,48 40,48 25,53C21,42 21,30 24,21Z' +
  'M47.5,4.5L47.5,12.5C41,10.5 34,15.5 22,13.5L28,10L22,5.5C35,8.5 41,2.5 47.5,4.5Z' +
  [26, 36, 46, 56, 66].map((x) => `M${x},63L${x + 2.8},63L${x + 9.2},86L${x + 12},93L${x + 7.2},94.5L${x + 6.2},87Z`).join('')

export const BUILDINGS: Charge[] = [
  {
    id: 'tower', word: 'tower', plural: 'towers', plain: 'Tower', group: 'buildings', family: 'fort',
    art: {
      d: TOWER,
      lines: 'M26,23H74M41,88V72A9,9 0 0,1 59,72V88M46,51V43A4,4 0 0,1 54,43V51ZM21,88H79' + pair(56, 35, [[64, 35]]) + pair(60, 60, [[69, 60]]) + pair(63, 76, [[71, 76]]),
    },
  },
  {
    id: 'castle', word: 'castle', plural: 'castles', plain: 'Castle', group: 'buildings', family: 'fort', also: 'fortress keep',
    art: {
      d: CASTLE,
      lines: 'M39,90V72A11,11 0 0,1 61,72V90M33,50H67' + pair(81, 42, [[81, 54]]) + pair(66.5, 30, [[95.5, 30]]) + pair(70, 66, [[79, 66]]) + pair(84, 74, [[93, 74]]) + pair(66.5, 84, [[95.5, 84]]),
    },
  },
  {
    id: 'bridge', word: 'bridge', plural: 'bridges', plain: 'Bridge', group: 'buildings',
    art: {
      d: bridge(),
      lines: 'M4.5,43.5Q50,29.5 95.5,43.5M36.5,57A13.5,13.5 0 0,1 63.5,57' + pair(66.5, 57, [[12, 0, 1, 90.5, 57]]) + pair(61.5, 65, [[68.5, 65]]),
    },
  },
  {
    id: 'lymphad', word: 'lymphad', plural: 'lymphads', plain: 'Ship', group: 'buildings', also: 'boat galley longship', faces: true,
    art: {
      d: LYMPHAD,
      lines: 'M10,40C15,56 30,66 50,67C70,66 84,58 90.5,47M31,21.5V50.5M40,21.5V49M60,21.5V49M69,21.5V50.5',
    },
  },
]
