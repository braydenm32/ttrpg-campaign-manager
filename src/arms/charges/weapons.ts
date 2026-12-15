/** Weapons and armour: the sword, the axe, the arrow, the bow, the spear, the hammer and the helm. The app's own drawings (see types.ts for how art is kept). */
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
/** A small ring, for a rivet or a breathing hole. */
const ring = (x: number, y: number, r: number) => `M${r1(x - r)},${y}A${r},${r} 0 1,0 ${r1(x + r)},${y}A${r},${r} 0 1,0 ${r1(x - r)},${y}`

const SWORD = sym(50, 4, [
  [54.8, 15], [55.3, 66],
  [72, 65], [76.5, 65, 78.5, 67.6, 78.5, 70.3], [78.5, 73, 76.5, 75.6, 72, 75.6], [53.7, 74.6],
  [53.3, 84.6], [6.3, 0, 1, 50, 96.3],
])

const AXE =
  'M55,9L58,3.5L61,9V88C63.5,89 63.5,95 61,96H55C52.5,95 52.5,89 55,88Z' +
  'M55,34C44,35.5 31,43 25,54C13,40 15,16 27,3.5C35,9.5 45,12 55,11Z' +
  'M61,14C68,14 73,17 80,22.5C73,28 68,31 61,31Z'

const ARROW = sym(50, 10.5, [
  [52.5, 7.5], [52.5, 13],
  [66, 4], [66, 11], [59, 15.7], [66, 13.8], [66, 21], [59, 25.7], [66, 23.8], [66, 30],
  [52.5, 40.5], [52.5, 77], [67.5, 65], [50, 96],
])

const BOW =
  'M77.5,3.5C52,5.5 23.5,22 21.8,43.5L20,43.5L20,56.5L21.8,56.5C23.5,78 52,94.5 77.5,96.5L77.5,90.5L72,90.5C53,86.5 32.5,72 31,56.5L32.6,56.5L32.6,43.5L31,43.5C32.5,28 53,13.5 72,9.5L77.5,9.5Z' +
  'M73.2,9.5V90.5H76.2V9.5Z'

const SPEAR = sym(50, 4, [
  [53, 11, 62, 20, 62, 29], [62, 35, 57, 41, 54, 46],
  [57, 46], [57, 50.5], [52.8, 50.5], [52.7, 89.5], [54.8, 89.5], [54.8, 92.5], [50, 96.5],
])

const HAMMER = sym(50, 4, [
  [54, 4], [54, 8], [70, 9.5], [72, 6], [86, 6], [86, 36], [72, 36], [70, 32.5], [55.5, 32.5], [55.5, 37], [54, 37],
  [53.6, 84], [56, 86], [56, 93], [56, 95, 54, 96, 50, 96],
])

const HELM = 'M27,11C40,4 68,4 81,12.5L89.5,40C90.5,55 89,70 91,84.5C74,83 52,86.5 33,96.5L15.5,81L12,47.5L21,46.2L21,42.8L18.5,42.5Z'

export const WEAPONS: Charge[] = [
  {
    id: 'sword', word: 'sword', plural: 'swords', plain: 'Sword', group: 'arms', family: 'blade', also: 'blade', long: true,
    art: { d: SWORD, lines: 'M50,19V61M46.6,78.5H53.4M46.7,82H53.3' + pair(55.3, 66.2, [[55.3, 74.6]]) },
  },
  {
    id: 'axe', word: 'axe', plural: 'axes', plain: 'Axe', group: 'arms', also: 'battleaxe', long: true, faces: true,
    art: { d: AXE, lines: 'M30,9.5C21.5,20 20.5,38 28,47.5M55,40H61M55,44H61M55,84H61' },
  },
  {
    id: 'arrow', word: 'arrow', plural: 'arrows', plain: 'Arrow', group: 'arms', long: true,
    art: { d: ARROW, lines: 'M50,81V92' + pair(53.5, 20, [[63, 13.5]]) + pair(53.5, 29, [[63, 22.5]]) + pair(53.5, 36, [[63, 29]]) },
  },
  {
    id: 'bow', word: 'bow', plural: 'bows', plain: 'Bow', group: 'arms', also: 'longbow archer',
    art: { d: BOW, lines: 'M21.8,43.5H31M20.5,46.8H32.1M20.5,50H32.1M20.5,53.2H32.1M21.8,56.5H31' },
  },
  {
    id: 'spear', word: 'spear', plural: 'spears', plain: 'Spear', group: 'arms', also: 'lance pike', long: true,
    art: { d: SPEAR, lines: 'M50,10V45M43.5,48.2H56.5M47.6,89.5H52.4' },
  },
  {
    id: 'hammer', word: 'hammer', plural: 'hammers', plain: 'Hammer', group: 'arms', also: 'maul smith', long: true,
    art: { d: HAMMER, lines: pair(72, 6.5, [[72, 35.5]]) + pair(54, 9, [[54, 32]]) + 'M46.3,68H53.7M46.3,73H53.7M46.3,78H53.7' },
  },
  {
    id: 'helm', word: 'helm', plural: 'helms', plain: 'Helmet', group: 'arms', also: 'helmet knight', faces: true,
    art: {
      d: HELM,
      lines:
        'M39,7.5C31,30 29.5,62 33.5,95M21,42.8L28.5,44V47.2L21,46.2M35.5,44.5L66,41.5V44.8L35.3,47.8Z' +
        'M26,15.5C40,22 68,22.5 82.5,17M17,77L33.5,91C52,82 74,78.5 90,79.5M72,21C73.5,40 73.5,62 72.5,81' +
        ring(41, 57, 1.8) + ring(49, 56, 1.8) + ring(57, 55, 1.8) + ring(42, 66, 1.8) + ring(50, 65, 1.8) + ring(58, 64, 1.8) + ring(23, 58, 1.6) + ring(24, 67, 1.6),
    },
  },
]
