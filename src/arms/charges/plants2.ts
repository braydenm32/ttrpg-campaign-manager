/** More plants: the thistle, the acorn, the ear of wheat, grapes, the apple, the pine, the holly leaf and the trefoil. Every drawing here is the app's own. */
import type { Charge } from './types'

type Spot = [number, number]
const r1 = (n: number) => Math.round(n * 10) / 10
const PAIR = /(-?[\d.]+),(-?[\d.]+)/g
const RAD = Math.PI / 180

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
/** A path of M, L, C and Q seen in a mirror about the middle line. */
const flip = (lines: string) => lines.replace(PAIR, (_, x, y) => `${r1(100 - Number(x))},${y}`)
/** Pen lines for the right side, and the same on the left. */
const both = (lines: string) => lines + flip(lines)
/** A part drawn about 0,0 pointing up, turned clockwise by so many degrees and set down about a point. */
function turned(part: string, deg: number, ox = 50, oy = 50): string {
  const cos = Math.cos(deg * RAD)
  const sin = Math.sin(deg * RAD)
  return part.replace(PAIR, (_, x, y) => `${r1(ox + Number(x) * cos - Number(y) * sin)},${r1(oy + Number(x) * sin + Number(y) * cos)}`)
}
/** The point so far from a middle, so many degrees clockwise from straight up. */
const at = (deg: number, r: number, cx: number, cy: number) => `${r1(cx + r * Math.sin(deg * RAD))},${r1(cy - r * Math.cos(deg * RAD))}`
/** A criss-cross of slanting pen lines, each cut to the part of it that is inside. `offs` says how far up or down of the middle each line passes. */
function hatch(inside: (x: number, y: number) => boolean, cx: number, cy: number, offs: number[]): string {
  let d = ''
  for (const slope of [1, -1])
    for (const off of offs) {
      const xs: number[] = []
      for (let x = 2; x <= 98; x += 0.5) if (inside(x, cy + off + slope * (x - cx))) xs.push(x)
      if (xs.length > 4) d += `M${xs[0]},${r1(cy + off + slope * (xs[0] - cx))}L${xs[xs.length - 1]},${r1(cy + off + slope * (xs[xs.length - 1] - cx))}`
    }
  return d
}

/** The thistle: the spiky cup hatched in pen, the tuft of the flower fanned out above it, and a prickly leaf to each side of the stalk. */
function thistle(): { d: string; lines: string } {
  let half = 'M50,4'
  for (let k = 1; k <= 4; k++) half += `L${at(12.5 * k - 6.25, 22, 50, 32)}L${at(12.5 * k, 28, 50, 32)}`
  half += 'Q62,25 57.5,31'
  /** The cup's spikes turn upward: each tip is lifted a little above where it would sit on a ring. */
  for (let a = 50; a <= 138; a += 22) half += `L${at(a, 22.5, 50, 43)}L${at(a + 12, 16.5, 50, 46.5)}`
  half += 'L53.5,62.5L53.5,80'
  /** A point of the right leaf: how far along its middle line (0 at the stalk, 1 at the tip) and how far above it. */
  const leaf = (t: number, off: number) => `${r1(53 + 41 * t - 0.564 * off)},${r1(88 - 28 * t - 0.826 * off)}`
  const edge: Spot[] = [[0.2, 9], [0.24, 4], [0.42, 12], [0.46, 4.5], [0.62, 11], [0.66, 4], [0.8, 8], [0.83, 3]]
  half += edge.map(([t, off]) => `L${leaf(t, off)}`).join('') + `L${leaf(1, 0)}` + edge.reverse().map(([t, off]) => `L${leaf(t, -off)}`).join('')
  half += `L${leaf(0.04, -5)}L53.5,92L53.5,97L50,97`
  const cup = hatch((x, y) => (x - 50) ** 2 + (y - 46.5) ** 2 < 15 ** 2, 50, 46.5, [-12, -4, 4, 12])
  return { d: whole(half), lines: `${cup}${both(`M${at(20, 7, 50, 32)}L${at(25, 23, 50, 32)}M${leaf(0.06, 0)}L${leaf(0.9, 0)}`)}M50,28L50,9` }
}

/** The acorn: its stalk, the scaly cup hatched in pen, and the nut with its little point at the foot. */
function acorn(): { d: string; lines: string } {
  const half = 'M50,4L54,4C53.5,8 53.5,11 54.5,14.5C71,15 84,27 84,39C84,43 83,46 80,46L77,46C78.5,60 76,73 67,82C61,87.5 53.5,88.5 51.8,92L50,97'
  const scales = hatch((x, y) => ((x - 50) / 31) ** 2 + ((y - 45) / 28) ** 2 < 1 && y < 43.5, 50, 45, [-38, -28, -18, -8, 2, 12])
  return { d: whole(half), lines: `${scales}M21,46L79,46M67,54Q70,66 62,77` }
}

/** The ear of wheat: pairs of grains up the stem, each with its whisker, and one grain at the top. */
function wheatEar(): { d: string; lines: string } {
  let half = 'M50,4L51.3,9.5C56,14.5 56.5,23 52,27.5'
  let lines = 'M50,24L50,12'
  for (const y of [35, 50, 65, 80]) {
    /** A grain leaning out from the stem at this height: its inner edge up to the whisker's tip, and its outer edge back. */
    const lean = (part: string) => turned(part, 35, 52, y)
    half += `L52,${r1(y - 6.8)}C${lean('-5.2,-8.5 -4.5,-12 -1.3,-15.5')}L${lean('0,-29')}L${lean('1.3,-15.5')}C${lean('5.5,-11 5.5,-3.5')} 52,${r1(y + 0.6)}`
    lines += both(lean('M0,-4.5L0,-13.5'))
  }
  return { d: whole(`${half}L52,96L50,96`), lines }
}

/** The bunch of grapes: every grape a ring in pen, the outline the bumps of the outer ones, with the stalk and a vine leaf above. */
function grapes(): { d: string; lines: string } {
  const r = 9
  const step = 17
  const drop = r1(step * Math.sin(60 * RAD))
  /** The grape in such a row (0 the top one, of four) and such a place along it. */
  const grape = (row: number, i: number): Spot => [50 + (i - (3 - row) / 2) * step, 43 + row * drop]
  const all: Spot[] = []
  for (let row = 0; row < 4; row++) for (let i = 0; i < 4 - row; i++) all.push(grape(row, i))
  /** The outer grapes, clockwise from the first to the right of the stalk. */
  const rim = [grape(0, 2), grape(0, 3), grape(1, 2), grape(2, 1), grape(3, 0), grape(2, 0), grape(1, 0), grape(0, 0), grape(0, 1)]
  /** Where two neighbouring outer grapes cross, on the outside (to the left of the way round). */
  const cross = ([ax, ay]: Spot, [bx, by]: Spot): Spot => {
    const len = Math.hypot(bx - ax, by - ay)
    const out = Math.sqrt(r * r - (len / 2) ** 2)
    return [(ax + bx) / 2 + ((by - ay) / len) * out, (ay + by) / 2 - ((bx - ax) / len) * out]
  }
  const up = r1(43 - Math.sqrt(r * r - (step / 2 - 2.2) ** 2))
  let from: Spot = [52.2, up]
  let d = `M${from[0]},${from[1]}`
  rim.forEach((c, k) => {
    const to: Spot = k === rim.length - 1 ? [47.8, up] : cross(c, rim[k + 1])
    const turn = (Math.atan2(to[1] - c[1], to[0] - c[0]) - Math.atan2(from[1] - c[1], from[0] - c[0]) + 4 * Math.PI) % (2 * Math.PI)
    d += `A${r},${r} 0 ${turn > Math.PI ? 1 : 0},1 ${r1(to[0])},${r1(to[1])}`
    from = to
  })
  d += 'L47.8,14C44,13.5 40,12 36.5,9L39.5,5C43,7.5 47,8.5 52.2,8.5L52.2,19L59.5,18Q56,13 57,9.5Q61.5,10 63.5,13Q64,7 69,4Q73.5,7 74,13Q82,8.5 91.5,9.5Q86,16 78,21Q82.5,24 84,30Q76,30 71,25.5Q69.5,30 64.5,32Q63.5,27 60,23.5L52.2,24.5Z'
  const ring = ([x, y]: Spot) => `M${r1(x - r)},${r1(y)}A${r},${r} 0 1,1 ${r1(x + r)},${r1(y)}A${r},${r} 0 1,1 ${r1(x - r)},${r1(y)}`
  return { d, lines: all.map(ring).join('') + 'M60.5,21L88,10.5M63,20L68.5,7.5M63,20L81,27.5' }
}

/** The trefoil: three heart-shaped leaves meeting in the middle, and the stalk slipped below with its cut end. */
function trefoil(): string {
  /** One leaf pointing up from the middle: from the notch on its left, round its dip at the top, to the notch on its right. */
  const leaf = 'C-6,-7.7 -8.2,-11.5 -11,-13.7C-20.3,-21 -24.2,-33 -18.1,-40.7C-12.5,-47 -3.5,-46 0,-41.5C3.5,-46 12.5,-47 18.1,-40.7C24.2,-33 20.3,-21 11,-13.7C8.2,-11.5 6,-7.7 4.8,-2.75'
  const cy = 50.5
  const top = `M${turned('0,-41.5', 0, 50, cy)}${turned('C3.5,-46 12.5,-47 18.1,-40.7C24.2,-33 20.3,-21 11,-13.7C8.2,-11.5 6,-7.7 4.8,-2.75', 0, 50, cy)}`
  const side = turned(leaf.slice(0, leaf.lastIndexOf('C')), 120, 50, cy) + `C${turned('9.5,-12.5 8,-9.5', 120, 50, cy)} 52.5,60`
  const half = top + side
  return `${half}C53.5,72 52,84 45.5,96.5L37,92.5C43,84 46.5,74 47.5,60${back(half)}Z`
}

export const PLANTS2: Charge[] = [
  {
    id: 'thistle', word: 'thistle', plural: 'thistles', plain: 'Thistle', group: 'plants', also: 'flower',
    art: thistle(),
  },
  {
    id: 'acorn', word: 'acorn', plural: 'acorns', plain: 'Acorn', group: 'plants', also: 'oak nut',
    art: acorn(),
  },
  {
    id: 'wheat-ear', word: 'ear of wheat', plural: 'ears of wheat', plain: 'Ear of wheat', plains: 'ears of wheat', group: 'plants', also: 'barley grain corn', long: true, slim: 44,
    art: wheatEar(),
  },
  {
    id: 'grapes', word: 'bunch of grapes', plural: 'bunches of grapes', plain: 'Grapes', plains: 'bunches of grapes', group: 'plants', also: 'vine wine',
    art: grapes(),
  },
  {
    id: 'apple', word: 'apple', plural: 'apples', plain: 'Apple', group: 'plants', also: 'fruit orchard',
    art: {
      d: whole('M50,38C53,31 62,27 72,27C86,27 94,38 94,51C94,68 82,90 66,95.5C60,97.5 55,96.5 50,93.5') + 'M50,43C48,38 47.5,34 47.5,30C47.5,21 49.5,13 52.5,4.5L57.5,6C56,10 55,14 54.3,18C60,9 74,4 91,6C86,18 72,25 53.8,22.5C53,28 52.6,36 50,43Z',
      lines: 'M57,19.5Q73,16 88,7.5M82,42Q88,54 83,68M50,93.5L50,88.5',
    },
  },
  {
    id: 'pine-tree', word: 'pine tree', plural: 'pine trees', plain: 'Pine tree', group: 'plants', family: 'tree', also: 'fir forest',
    art: {
      d: whole(
        'M50,3Q54.5,16 67.5,27.5L61,25.5L60.5,31.5L55,27.5Q60,38 77,49L69.5,47L69,53.5L61.5,49.5Q66,60 87,72.5L79,71L78,77.5L71,73L69,79L62,74.5L60,80L54.5,76.5' +
          'L54.5,86C56,90 61,92 69,93.5L61,95L57.5,98L54,94.5L50,98',
      ),
      lines: both('M54,19L59.5,24.5M57,38.5L67.5,46M56,44L60,48M63,60L77,70M57,64L69,72M52.5,79L52.5,89') + 'M50,10L50,24M50,33L50,46M50,55L50,72',
    },
  },
  {
    id: 'holly-leaf', word: 'holly leaf', plural: 'holly leaves', plain: 'Holly leaf', group: 'plants', family: 'leaf',
    art: {
      d: whole('M50,3C51,12 57,19 70,15C60,22 59,31 82,33C66,38 65,49 87,53C68,56 66,66 82,72C68,73 62,78 68,89C61,83 55,83 53,89L53,97.5L50,97.5'),
      lines: both('M50,26L63,19.5M50,42L73,35.5M50,60L77,55M50,74.5L72,71M50,82L60.5,84') + 'M50,10L50,93',
    },
  },
  {
    id: 'trefoil', word: 'trefoil', plural: 'trefoils', plain: 'Clover leaf (trefoil)', group: 'plants', family: 'foil', also: 'shamrock',
    art: {
      d: trefoil(),
      lines: 'M50,43L50,22' + both(turned('M0,-7.5L0,-28', 120, 50, 50.5)),
    },
  },
]
