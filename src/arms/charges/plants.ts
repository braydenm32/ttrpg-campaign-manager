/** Plants: the rose, the fleur-de-lys, the oak and its leaf, the wheat sheaf and the trefoil. The app's own drawings (see types.ts for how art is kept). */
import type { Charge } from './types'

type Spot = [number, number]
const r1 = (n: number) => Math.round(n * 10) / 10
const PAIR = /(-?[\d.]+),(-?[\d.]+)/g

/**
 * The other half of a shape that is the same on both sides: a path of M, L, C, Q and A taken backwards and
 * seen in a mirror about the middle line (x = 50). It leaves out its first point, so it carries on from where
 * the half ended.
 */
function back(half: string): string {
  const parts = [...half.matchAll(/([MLCQA])([^MLCQA]*)/g)].map((m) => ({ cmd: m[1], n: m[2].split(/[ ,]+/).filter(Boolean).map(Number) }))
  let d = ''
  for (let i = parts.length - 1; i > 0; i--) {
    const { cmd, n } = parts[i]
    const from = parts[i - 1].n
    const pts: Spot[] = []
    if (cmd !== 'A') for (let k = n.length - 4; k >= 0; k -= 2) pts.push([n[k], n[k + 1]])
    pts.push([from[from.length - 2], from[from.length - 1]])
    d += (cmd === 'A' ? `A${n[0]},${n[1]} ${-n[2]} ${n[3]},${n[4]} ` : cmd) + pts.map(([x, y]) => `${r1(100 - x)},${y}`).join(' ')
  }
  return d
}
/** A whole shape from its right half, drawn from the top of the middle line round to its foot. */
const whole = (half: string) => `${half}${back(half)}Z`
/** Pen lines (M, L, C and Q only) seen in a mirror about the middle line. */
const flip = (lines: string) => lines.replace(PAIR, (_, x, y) => `${r1(100 - Number(x))},${y}`)
/** Pen lines for the right side, and the same on the left. */
const both = (lines: string) => lines + flip(lines)
/** A part drawn about 0,0 pointing up, turned clockwise by so many degrees and set down about a point. */
function turned(part: string, deg: number, ox = 50, oy = 50): string {
  const cos = Math.cos((deg * Math.PI) / 180)
  const sin = Math.sin((deg * Math.PI) / 180)
  return part.replace(PAIR, (_, x, y) => `${r1(ox + Number(x) * cos - Number(y) * sin)},${r1(oy + Number(x) * sin + Number(y) * cos)}`)
}

/** The rose from above: five petals with a dip in each, the points of the sepals between them, and the seeded middle in pen. */
function rose(): { d: string; lines: string } {
  const left = 'Q-21.7,-29.9 -14.5,-26.5C-18.5,-32.5 -22,-40.5 -13.5,-43.5C-9,-45.5 -4,-44.5 0,-43'
  const right = 'C4,-44.5 9,-45.5 13.5,-43.5C22,-40.5 18.5,-32.5 14.5,-26.5'
  const sepal = 'Q21.7,-29.9 27,-37.2'
  const half = `M50,7${turned(right + sepal, 0)}${turned(left + right + sepal, 72)}${turned(left + right, 144)}Q${turned('21.7,-29.9', 144)} 50,96`
  const between = 'M0,-9L0,-27'
  const curl = 'M-8,-37.5Q0,-33 8,-37.5'
  const seed = (x: number, y: number) => `M${r1(x - 0.9)},${y}A0.9,0.9 0 0,1 ${r1(x + 0.9)},${y}A0.9,0.9 0 0,1 ${r1(x - 0.9)},${y}`
  const pen = both(turned(between, 36) + turned(between, 108) + turned(curl, 72) + turned(curl, 144)) + turned(between, 180) + turned(curl, 0)
  return { d: whole(half), lines: `${pen}M50,41A9,9 0 0,1 50,59A9,9 0 0,1 50,41${seed(50, 45.4)}${seed(54.4, 48.6)}${seed(45.6, 48.6)}${seed(52.7, 53.7)}${seed(47.3, 53.7)}` }
}

/** The wheat sheaf: seven ears of plump grains fanned out above the band, the cut stalks spread a little below it. */
function garb(): { d: string; lines: string } {
  /** A point so far up an ear's own line and so far to its right; the ears spring from 50,59. */
  const at = (deg: number, up: number, across: number) => turned(`${across},${-up}`, deg, 50, 59)
  /** Where the grains meet up an ear's side: how far up (0 the foot of the ear, 1 its tip), how far out, and how far the grain below swells. */
  const dips = [[0, 3, 0], [0.24, 3.3, 5], [0.46, 3.4, 7], [0.66, 3.1, 7.9], [0.84, 2.5, 7.5]]
  const ear = (deg: number, tip: number, rightOnly = false) => {
    const up = (f: number) => 23 + f * (tip - 23)
    const swell = (i: number, side: number) => at(deg, up((dips[i - 1][0] + dips[i][0]) / 2 + 0.03), side * dips[i][2])
    let d = ''
    if (!rightOnly) {
      d += `L${at(deg, up(0), -dips[0][1])}`
      for (let i = 1; i < dips.length; i++) d += `Q${swell(i, -1)} ${at(deg, up(dips[i][0]), -dips[i][1])}`
      d += `L${at(deg, tip, 0)}`
    }
    d += `L${at(deg, up(dips[dips.length - 1][0]), dips[dips.length - 1][1])}`
    for (let i = dips.length - 1; i > 0; i--) d += `Q${swell(i, 1)} ${at(deg, up(dips[i - 1][0]), dips[i - 1][1])}`
    return d
  }
  const half = `M50,3${ear(0, 56, true)}${ear(21, 55)}${ear(42, 54)}${ear(63, 49)}` + 'Q66,51.5 61,55L63.5,55L63.5,63L61,63Q62.5,80 74,94L69,97L65,94.5L60,97L55,94.5L50,97'
  const right = [[21, 55], [42, 54], [63, 49]].map(([deg, tip]) => `M${r1(50 + deg / 7)},55L${at(deg, tip - 5, 0)}`).join('') + 'M56,63L62.5,93'
  return { d: whole(half), lines: `${both(right)}M50,55L50,8M50,63L50,94M36.5,55L63.5,55M36.5,63L63.5,63` }
}

export const PLANTS: Charge[] = [
  {
    id: 'rose', word: 'rose', plural: 'roses', plain: 'Rose', group: 'plants', also: 'flower',
    art: rose(),
  },
  {
    id: 'fleur-de-lys', word: 'fleur-de-lys', plural: 'fleurs-de-lys', plain: 'Lily (fleur-de-lys)', group: 'plants', also: 'lily flower',
    art: {
      d: whole(
        'M50,4C52,12 61.5,21 61.5,31C61.5,41 55,49 54.5,60L58.5,60C58.5,50 62.5,40 70.5,32C76,26.5 85,24.5 91,30.5C95,34.5 95.5,43.5 92,49.5C89.5,54 85,57 80,57.5C84,53 86,48 85,43C84,37 78.5,36 74.5,40.5C70,46 69,52.5 69,60' +
          'L71.5,60L71.5,68L69,68C70,75 74.5,80 83,80C77.5,86 69,90 63,85.5C60,82.5 58.5,75 58.5,68L55,68C56.5,76 55,87 50,96',
      ),
      lines: both('M63.7,57C64,48 67,40 72.5,35.5C78,31 86.5,31 89,38C90.5,43 89.5,48 86,52') + 'M28.5,60L71.5,60M28.5,68L71.5,68M50,14L50,56M50,72L50,88',
    },
  },
  {
    id: 'tree', word: 'oak tree', plural: 'oak trees', plain: 'Oak tree', group: 'plants', also: 'tree',
    art: {
      d: whole(
        'M50,4A13.5,13.5 0 0,1 61.7,10.8A12.5,12.5 0 0,1 81.4,19.5A12.5,12.5 0 0,1 91.4,39A12.5,12.5 0 0,1 79.8,58.4A13,13 0 0,1 57,64.3' +
          'C57,72 57.5,79 61,84C65,88 72,90 81,92.5C74,93.5 69,93 64.5,91.5C64.5,94 64,96 62.5,97.5C61,95 59,93 56,92C55,95 52,97 50,97.5',
      ),
      lines: both('M56,22Q63,14 70,22M64,38Q72,30 80,38M53,70Q54,78 52.5,86M58,86L66,90M65.2,47Q68,43 70.8,47L65.2,47M65.7,47Q65.7,52 68,53.5Q70.3,52 70.3,47') + 'M42,34Q50,26 58,34M47.2,46Q50,42 52.8,46L47.2,46M47.7,46Q47.7,51 50,52.5Q52.3,51 52.3,46',
    },
  },
  {
    id: 'oak-leaf', word: 'oak leaf', plural: 'oak leaves', plain: 'Oak leaf', group: 'plants', also: 'leaf',
    art: {
      d: whole(
        'M50,4C57,4 62,10 60,16C59,19 56,18.5 56,22C56,26 62,22 68,21C73,20 75,27 71,30C67,33 59,31 59,36C59,41 66,37 73,37C79,37 80,45 75,48C70,51 61,48 61,53C61,58 67,55 72,56C77,57 77,64 72,66C67,68 60,65 59,70' +
          'C59,74 62,72 65,73C69,74 68,80 64,81C59,82 54,82 53,87L53.5,96Q52,97.5 50,97.5',
      ),
      lines: both('M50,33L68,24.5M50,51L74,42M50,68L72,60.5M50,82L64,77') + 'M50,10L50,91',
    },
  },
  {
    id: 'garb', word: 'garb', plural: 'garbs', plain: 'Wheat sheaf', group: 'plants', also: 'sheaf corn harvest',
    art: garb(),
  },
  {
    id: 'trefoil', word: 'trefoil', plural: 'trefoils', plain: 'Clover leaf (trefoil)', group: 'plants', also: 'shamrock',
    art: {
      d: whole('M50,5A21,21 0 0,1 67.8,37.2A21,21 0 1,1 53.5,65.3Q52.5,82 51.5,96.5L50,96.5'),
      lines: both('M67.8,37.2L56,45.5M57,52L81,60.5') + 'M50,44L50,16',
    },
  },
]
