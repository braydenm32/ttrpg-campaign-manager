/** More weapons and armour, and a banner. Every drawing here is the app's own. */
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

/**
 * A plated finger of a gauntlet: from the middle of its root at x,y, leaning `lean` degrees to the right, `long` long
 * and `wide` wide, in so many plates. Its outline (each plate is narrower at its far end and the next one starts
 * wide again, so the joints show as steps) and the pen lines across the joints.
 */
function finger(x: number, y: number, lean: number, long: number, wide: number, plates: number): { d: string; joints: string } {
  const a = (lean * Math.PI) / 180
  const at = (v: number, u: number) => `${r1(x + v * Math.cos(a) + u * Math.sin(a))},${r1(y + v * Math.sin(a) - u * Math.cos(a))}`
  const tip = long - wide * 0.4
  const cut = (i: number) => (tip * i) / plates
  const out = (i: number) => wide / 2 - 0.35 * i
  const inn = (i: number) => out(i) - 1.2
  let d = `M${at(-out(0), -4)}`
  for (let i = 0; i < plates; i++) d += `L${at(-out(i), cut(i))}L${at(-inn(i), cut(i + 1))}`
  d += `Q${at(-inn(plates - 1), long)} ${at(0, long)}Q${at(inn(plates - 1), long)} ${at(inn(plates - 1), tip)}`
  for (let i = plates - 1; i >= 0; i--) d += `L${at(out(i), cut(i))}${i ? `L${at(inn(i - 1), cut(i))}` : ''}`
  d += `L${at(out(0), -4)}Z`
  let joints = ''
  for (let i = 1; i <= plates; i++) joints += `M${at(-inn(i - 1), cut(i))}Q${at(0, cut(i) + 1.5)} ${at(inn(i - 1), cut(i))}`
  return { d, joints }
}
/** A point on a ring round the mace's head: so far out, so many degrees round from the top. */
const round = (r: number, deg: number): Step => [r1(50 + r * Math.sin((deg * Math.PI) / 180)), r1(25 - r * Math.cos((deg * Math.PI) / 180))]

const MACE = sym(50, 4, [
  [3.5, 0, 1, 52, 10.4], [52.4, 13.3],
  ...[30, 90, 150].flatMap((a) => [[12, 0, 1, ...round(12, a - 13)], round(18, a), round(12, a + 13)]),
  [12, 0, 1, 53.4, 36.5],
  [55.4, 37.4], [55.4, 41], [53.3, 41], [53.3, 71.5], [55.6, 71.5], [55.6, 75], [53.8, 75], [53.6, 86.6],
  [5.4, 0, 1, 50, 96],
])

const PHEON = sym(50, 4, [
  [56, 4], [56, 8], [54.5, 8], [54.5, 52.6],
  [59.6, 52.6], [61.1, 42.1], [66.8, 43.8], [68.3, 33.3], [74, 35], [75.5, 24.5], [81.2, 26.2],
  [92, 13], [75, 58, 50, 96],
])

const CROSSBOW =
  // the stirrup
  sym(50, 4, [[56, 4, 60, 7.5, 60, 12.5], [60, 19], [56.5, 19], [56.5, 12.5], [56.5, 9.5, 54, 7.5, 50, 7.5]]) +
  // the bow
  sym(50, 16, [[72, 16, 90, 26, 95.5, 44], [96, 48.5], [91.5, 49.5], [86, 35, 70, 26.5, 50, 26.5]]) +
  // the string
  'M7,44H93V47H7Z' +
  // the stock
  sym(50, 14, [[54.5, 14], [54.5, 50], [56.5, 51.5], [56.5, 56.5], [54.6, 58], [55.8, 90], [55.8, 94, 53.5, 96, 50, 96]]) +
  // the trigger
  'M54,62L65,82C66,84.5 62.5,86.5 61.3,84L54,71Z'

const FINGERS = [finger(39.5, 46, -6, 38, 9.4, 3), finger(51.3, 45, -1, 41, 9.4, 3), finger(63.1, 46, 4, 38, 9.4, 3), finger(74.5, 49, 10, 30, 8.6, 3), finger(37, 62, -42, 30, 10.5, 2)]
const GAUNTLET =
  FINGERS.map((f) => f.d).join('') +
  // the back of the hand
  'M36,67C32.5,59 32.5,50 34.5,43.5L79.5,46.5C82,54 79,61 75,67Z' +
  // the wrist and the cuff
  'M40,64L72,64C72,76 80,86 89,91Q56,99 23,91C32,86 40,76 40,64Z'
const GAUNTLET_LINES =
  FINGERS.map((f) => f.joints).join('') +
  'M35,51C48,47 66,48 79.5,53M34.5,58C48,54 66,55 78.5,60M41,68.5C51,70.5 61,70.5 71,68.5M36,82C49,86.5 63,86.5 76,82'

const TRIDENT = sym(50, 4, [
  [55, 17], [52, 14.5], [52, 31], [52, 36.5, 57.5, 36.5], [63, 36.5, 63, 31], [63, 21.5], [60, 24], [65, 10], [70, 24], [67, 21.5],
  [67, 38], [67, 43, 62, 43], [55, 43.5], [55, 48], [53, 48], [53, 90], [55, 90], [55, 93], [50, 96.5],
])

const SCYTHE =
  // the shaft
  'M62.2,96Q72.2,55 70.7,7L76.3,5.5Q77.8,55 67.8,96Z' +
  // the blade
  'M6,40C24,9 54,1 77,4.5L77,19L70.5,24C50,16 25,21 6,40Z' +
  // the handles
  'M73,46H82.5C87,46 87,53 82.5,53H73ZM70,69H79.5C84,69 84,76 79.5,76H70Z'

const DAGGER = sym(50, 4, [
  [55, 14, 61, 30, 60, 42], [57.5, 51.5], [62, 51.5], [3, 0, 1, 62, 57.5], [53.6, 57.5],
  [55.6, 68, 53.2, 79.5], [53.2, 80.7], [8, 0, 1, 50, 96],
])

const BANNER =
  // the staff and its point
  'M12,4C14,8 17,10 17,13.5L14.5,17.5V96H9.5V17.5L7,13.5C7,10 10,8 12,4Z' +
  // the cloth
  'M14,19C30,13 44,25 62,19C74,15 86,17 96,21L76,39L96,57C86,53 74,51 62,55C44,61 30,49 14,55Z'

const HELM =
  // the skull, the pointed visor with its eye-slit, and the neck guard
  'M26,37C26,22 38,13 52,13C66,13 76,22 78,38C79,48 78,58 76,64C78,72 85,80 91,88L90,92.5C70,88 46,88 22,94L18.5,90C22,85 25,79 26,72L28,69L6,54L24,44.5L50,44.5L50,39L27,39Z' +
  // the plume: three feathers streaming back
  'M50,17C47,5 62,2 76,5C88,8 96,17 95,29C91,22 85,17 77,15.5C69,14 61,15 56,19Z' +
  'M56,18C66,16 80,20 87,31C91,37 92,44 90,50C88,43 83,36 76,31C70,27 64,25 58,24Z' +
  'M60,24C68,26 78,32 83,42C86,48 86,55 84,60C82,54 79,47 74,42Z'

export const WEAPONS2: Charge[] = [
  {
    id: 'mace', word: 'mace', plural: 'maces', plain: 'Mace', group: 'arms', also: 'club', long: true, slim: 44,
    art: { d: MACE, lines: 'M50,14L53.2,25L50,36L46.8,25ZM44.6,39H55.4M46.3,79H53.7M46.3,83H53.7' },
  },
  {
    id: 'pheon', word: 'pheon', plural: 'pheons', plain: 'Arrowhead (pheon)', group: 'arms', family: 'arrow', also: 'broad arrow',
    art: { d: PHEON, lines: 'M50,58V90' + pair(54.5, 8, [[45.5, 8]]) },
  },
  {
    id: 'crossbow', word: 'crossbow', plural: 'crossbows', plain: 'Crossbow', group: 'arms', also: 'arbalest',
    art: { d: CROSSBOW, lines: 'M50,28V49M43.5,54H56.5M45.5,17V26M54.5,17V26' },
  },
  {
    id: 'gauntlet', word: 'gauntlet', plural: 'gauntlets', plain: 'Gauntlet', group: 'arms', family: 'hand', also: 'glove armour fist',
    art: { d: GAUNTLET, lines: GAUNTLET_LINES },
  },
  {
    id: 'trident', word: 'trident', plural: 'tridents', plain: 'Trident', group: 'arms', also: 'fork sea', long: true, slim: 44,
    art: { d: TRIDENT, lines: 'M45,45.8H55M47,90H53' },
  },
  {
    id: 'scythe', word: 'scythe', plural: 'scythes', plain: 'Scythe', group: 'arms', also: 'reaper harvest death', long: true, faces: true,
    art: { d: SCYTHE, lines: 'M70,10C50,6 28,14 13,31M70.6,24L77,20M76.6,46V53M73.3,69V76' },
  },
  {
    id: 'dagger', word: 'dagger', plural: 'daggers', plain: 'Dagger', group: 'arms', family: 'blade', also: 'knife', long: true, slim: 44,
    art: { d: DAGGER, lines: 'M50,12V50M46.5,63H53.5M46,68H54M46.5,73H53.5' },
  },
  {
    id: 'banner', word: 'banner', plural: 'banners', plain: 'Banner', group: 'things', also: 'flag pennon standard', faces: true,
    art: { d: BANNER, lines: 'M36,19C33,31 39,43 36,54M60,20C57,32 63,44 60,55M9.5,17.5H14.5' },
  },
  {
    id: 'helm', word: 'helm', plural: 'helms', plain: 'Helmet', group: 'arms', also: 'helmet knight', faces: true,
    art: {
      d: HELM,
      lines: 'M58,41C51,54 42,64 28,69M27,76C44,72 62,70 77,66M22.5,84C44,79.5 66,78.5 86,81M54,15C62,8 76,8 86,15M60,21C68,21 78,26 84,34' + ring(58, 41, 3) + ring(19, 54, 1.6) + ring(26, 57, 1.6) + ring(33, 60, 1.6) + ring(23, 62, 1.6) + ring(31, 65.5, 1.6),
    },
  },
]
