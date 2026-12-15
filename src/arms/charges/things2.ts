/** More things, an eye and a bone. Every drawing here is the app's own. */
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
/** A disc, and one drawn the other way round, which cuts a hole. */
const disc = (x: number, y: number, r: number) => `M${x},${r1(y - r)}A${r},${r} 0 0,1 ${x},${r1(y + r)}A${r},${r} 0 0,1 ${x},${r1(y - r)}Z`
const hole = (x: number, y: number, r: number) => `M${x},${r1(y - r)}A${r},${r} 0 0,0 ${x},${r1(y + r)}A${r},${r} 0 0,0 ${x},${r1(y - r)}Z`

/** A horseshoe, its ends down, with four square nail holes a side. */
function horseshoe(): string {
  /** A square hole on the shoe's middle line, so many degrees round from the top. */
  const nail = (deg: number) => {
    const t = (deg * Math.PI) / 180
    const [x, y] = [50 + 36.5 * Math.sin(t), 50 - 36.5 * Math.cos(t)]
    const at = (u: number, v: number) => `${r1(x + u * Math.cos(t) - v * Math.sin(t))},${r1(y + u * Math.sin(t) + v * Math.cos(t))}`
    return `M${at(-3, -3)}L${at(-3, 3)}L${at(3, 3)}L${at(3, -3)}Z`
  }
  let d = sym('M50,4C77,4 96,24 96,50C96,66 91,78 83,87L87,89.5L85.5,96L63,96L62.5,89C70,79 77,66 77,50C77,35 66,23 50,23')
  for (const a of [22, 48, 74, 100]) d += nail(a) + nail(-a)
  return d
}
const HORSESHOE_LINES = both('M62.5,89L83,87')

const GEM_RING = sym('M50,4L62,4L76,15L73.5,18L77,20L66,33L68,33L68,37.5L64,41L50,42') + disc(50, 65, 31) + hole(50, 65, 23)
const GEM_RING_LINES = 'M24,15L76,15M50,15L50,33M32,33L68,33' + both('M57,4L63,15L54.5,33')

const QUILL =
  'M64.5,4C67.5,10 68.8,18 67.8,25L62,28.5L67.2,30.5C66,38 63.5,45 60,50L55,51.5L58.5,54.5C56,59 52,63.5 47,66L44.5,83Q44,89.5 40,91L36.5,96L40.5,62C37.5,57 35.5,50 35.5,44L40.5,42L36,38.5C36.8,33 39,27.5 42,22.5L46.5,22.5L44.5,18.5C50,11.5 57,6.5 64.5,4Z'
const QUILL_LINES = 'M63.5,6.5C55,20 47.5,43 43.8,65M37.8,94L39.6,86M52,36L61,29.5M47.5,49L55.5,44M50.5,35L43,30M46,48.5L40,45'

const SCROLL = sym('M50,4L84,4A8.5,8.5 0 0,1 84,21L82,21C83.5,40 80.5,60 82,79L84,79A8.5,8.5 0 0,1 84,96L50,96')
const SCROLL_LINES = 'M18,21L82,21M18,79L82,79M27,33L73,33M27,42L73,42M27,51L73,51M27,60L73,60M27,69L58,69' + both('M84,8A4.5,4.5 0 1,1 84,17A2.5,2.5 0 0,1 84,12M84,83A4.5,4.5 0 1,1 84,92A2.5,2.5 0 0,1 84,87')

const CAULDRON =
  sym('M50,35L81,35L84,39L77,44C85,52 85,78 72,87L80,96L73,96L66,90C62,91 58,91.5 55,91.5L55,96L50,96') +
  sym('M50,4C70,4 81,18 81,37L76.5,37C76.5,21 67,8.5 50,8.5') +
  disc(88, 56, 7) + hole(88, 56, 3.2) + disc(12, 56, 7) + hole(12, 56, 3.2)
const CAULDRON_LINES = 'M19,39.5Q50,44 81,39.5M24,45Q50,49 76,45M20,66Q50,72 80,66'

const TORCH = sym('M50,4C55,10 59.5,17 58,26C61.5,21 65,15 66.5,8C70,17 70,29 65,38L68,38L64.5,50L60,50L60,55L57.5,55L54,96L50,96')
const TORCH_LINES = 'M33,41.5L67,41.5M35.5,50L64.5,50M40,55L60,55M50,17C53.5,23 55,30 50,35.5C45,30 46.5,23 50,17M50,60L50,91'

/** A barrel on its side: bulging staves, four hoops standing a little proud, and the bung on top. */
function tun(): string {
  const top = (x: number) => 53 - 29 + 9 * ((x - 50) / 45) ** 2
  const pts: number[][] = [[55.5, top(55.5)]]
  for (const x of [59, 63, 67, 71]) pts.push([x, top(x)])
  for (const x of [71, 74, 77]) pts.push([x, top(x) - 2])
  for (const x of [77, 81, 85, 88]) pts.push([x, top(x)])
  for (const x of [88, 91.5, 95]) pts.push([x, top(x) - 2])
  const down = [...pts].reverse().map(([x, y]) => [x, 106 - y])
  return sym('M50,17C53.5,17 55.5,18 55.5,20' + [...pts, ...down].map(([x, y]) => `L${r1(x)},${r1(y)}`).join('') + 'L50,82')
}
const TUN_LINES = both('M71,26L71,80M77,27.5L77,78.5M88,30.5L88,75.5') + 'M29,43.5Q50,40 71,43.5M29,53L71,53M29,62.5Q50,66 71,62.5M29,33.5Q50,28 71,33.5M29,72.5Q50,78 71,72.5'

/** A chain: three links seen face on, joined by two seen edge on. */
function chain(): string {
  const link = (y: number) => `M50,${y - 16}A14.5,13 0 0,1 64.5,${y - 3}L64.5,${y + 3}A14.5,13 0 0,1 35.5,${y + 3}L35.5,${y - 3}A14.5,13 0 0,1 50,${y - 16}ZM50,${y - 9.5}A7.5,6.5 0 0,0 42.5,${y - 3}L42.5,${y + 3}A7.5,6.5 0 0,0 57.5,${y + 3}L57.5,${y - 3}A7.5,6.5 0 0,0 50,${y - 9.5}Z`
  const bar = (y: number) => `M50,${y - 10}A3.5,3.5 0 0,1 53.5,${y - 6.5}L53.5,${y + 6.5}A3.5,3.5 0 0,1 46.5,${y + 6.5}L46.5,${y - 6.5}A3.5,3.5 0 0,1 50,${y - 10}Z`
  return link(20) + link(50) + link(80) + bar(35) + bar(65)
}

/** The white of the eye to the right of the iris; cut out on both sides, it leaves the lids and the iris standing. */
const EYE_WHITE = 'M63.5,41.6C73.4,44.7 81.6,51 87.5,58C81,64.8 72,70.8 61,73.3A20,20 0 0,0 63.5,41.6Z'
const EYE =
  sym('M50,17L53.2,34.3Q57,34.6 62,35.7L71,20.5L69.5,38.5Q73,40 76,42L88.5,32.5L82.2,46.2Q89,51.5 95,58C84,72 68,80 50,80') +
  cut(EYE_WHITE) + cut(twin(EYE_WHITE)) + hole(41, 48.5, 4)
const EYE_LINES = 'M50,49A7.5,7.5 0 0,1 50,64A7.5,7.5 0 0,1 50,49'

const BONE = sym('M50,17.3Q52.8,17.3 52,14.7A8,8 0 1,1 62.2,19.5Q56.5,22.5 56.5,32L56.5,68Q56.5,77.5 62.2,80.5A8,8 0 1,1 52,85.3Q52.8,82.7 50,82.7')
const BONE_LINES = 'M50,36L50,64'

export const THINGS2: Charge[] = [
  {
    id: 'horseshoe', word: 'horseshoe', plural: 'horseshoes', plain: 'Horseshoe', group: 'things', also: 'luck smith farrier',
    art: { d: horseshoe(), lines: HORSESHOE_LINES },
  },
  {
    id: 'gem-ring', word: 'gem ring', plural: 'gem rings', plain: 'Jewelled ring', group: 'things', also: 'jewel gem',
    art: { d: GEM_RING, lines: GEM_RING_LINES },
  },
  {
    id: 'quill', word: 'quill', plural: 'quills', plain: 'Quill pen', group: 'things', family: 'feather', also: 'scribe writer', long: true, slim: true,
    art: { d: QUILL, lines: QUILL_LINES },
  },
  {
    id: 'scroll', word: 'scroll', plural: 'scrolls', plain: 'Scroll', group: 'things', also: 'parchment map letter',
    art: { d: SCROLL, lines: SCROLL_LINES },
  },
  {
    id: 'cauldron', word: 'cauldron', plural: 'cauldrons', plain: 'Cauldron', group: 'things', also: 'pot kettle cook witch',
    art: { d: CAULDRON, lines: CAULDRON_LINES },
  },
  {
    id: 'torch', word: 'torch', plural: 'torches', plain: 'Torch', group: 'things', also: 'fire brand', long: true, slim: true,
    art: { d: TORCH, lines: TORCH_LINES },
  },
  {
    id: 'tun', word: 'tun', plural: 'tuns', plain: 'Barrel', group: 'things', also: 'cask keg ale wine brewer',
    art: { d: tun(), lines: TUN_LINES },
  },
  {
    id: 'chain', word: 'chain', plural: 'chains', plain: 'Chain', group: 'things', also: 'link shackle', long: true, slim: true,
    art: { d: chain() },
  },
  {
    id: 'eye', word: 'eye', plural: 'eyes', plain: 'Eye', group: 'people', also: 'see watch',
    art: { d: EYE, lines: EYE_LINES },
  },
  {
    id: 'bone', word: 'bone', plural: 'bones', plain: 'Bone', group: 'people', also: 'skeleton death', long: true, slim: true,
    art: { d: BONE, lines: BONE_LINES },
  },
]
