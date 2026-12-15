/** Water: the fish, the dolphin, the scallop shell and the knotted serpent. The app's own drawings (see types.ts for how art is kept). */
import type { Charge } from './types'

type Spot = [number, number]
const r1 = (n: number) => Math.round(n * 10) / 10
const spot = ([x, y]: Spot) => `${r1(x)},${r1(y)}`

/**
 * The other half of a shape that is the same on both sides: a path of M, L, C and Q taken backwards and seen
 * in a mirror about the middle line (x = 50). It leaves out its first point, so it carries on from where the
 * half ended.
 */
function back(half: string): string {
  const parts = [...half.matchAll(/([MLCQ])([^MLCQ]*)/g)].map((m) => ({ cmd: m[1], n: m[2].split(/[ ,]+/).filter(Boolean).map(Number) }))
  let d = ''
  for (let i = parts.length - 1; i > 0; i--) {
    const { cmd, n } = parts[i]
    const pts: Spot[] = []
    for (let k = n.length - 4; k >= 0; k -= 2) pts.push([n[k], n[k + 1]])
    const from = parts[i - 1].n
    pts.push([from[from.length - 2], from[from.length - 1]])
    d += cmd + pts.map(([x, y]) => `${r1(100 - x)},${y}`).join(' ')
  }
  return d
}
/** A whole shape from its right half, drawn from the top of the middle line round to its foot. */
const whole = (half: string) => `${half}${back(half)}Z`
/** Pen lines (M, L, C and Q only) for the right side, and the same on the left. */
const both = (lines: string) => lines + lines.replace(/(-?[\d.]+),(-?[\d.]+)/g, (_, x, y) => `${r1(100 - Number(x))},${y}`)

/** The scallop shell: ears and hinge at the top, a fan of lobes below, and a groove to each dip between lobes. */
function escallop(): { d: string; lines: string } {
  const rim = (r: number, deg: number): Spot => [50 + r * Math.sin((deg * Math.PI) / 180), 50.5 + r * Math.cos((deg * Math.PI) / 180)]
  const dip = 40
  const crest = 52
  let half = `M50,4L57,5.5L72.5,5.5L70.5,12.5L62,16Q75,29 ${spot(rim(dip, 100))}`
  for (let a = 100; a > 10; a -= 22.5) half += `Q${spot(rim(crest, a - 11.25))} ${spot(rim(dip, a - 22.5))}`
  const last = rim(dip, 10)
  half += `Q${spot([(last[0] + 50) / 2, (last[1] + 50.5 + crest) / 2])} ${spot([50, (last[1] + 50.5 + crest) / 2])}`
  let right = ''
  for (let a = 77.5; a > 0; a -= 22.5) {
    const [x, y] = rim(dip - 1.5, a)
    const far = Math.hypot(x - 50, y - 15)
    right += `M${spot([50 + ((x - 50) * 9) / far, 15 + ((y - 15) * 9) / far])}L${spot([x, y])}`
  }
  return { d: whole(half), lines: both(`${right}M50,10.5Q58,11 62,16`) }
}

/** A smooth line through the points, each point's bend worked out from its neighbours. */
function through(pts: Spot[], start = 'M'): string {
  let d = start + spot(pts[0])
  for (let i = 0; i < pts.length - 1; i++) {
    const before = pts[Math.max(i - 1, 0)]
    const p = pts[i]
    const q = pts[i + 1]
    const after = pts[Math.min(i + 2, pts.length - 1)]
    d += `C${spot([p[0] + (q[0] - before[0]) / 6, p[1] + (q[1] - before[1]) / 6])} ${spot([q[0] - (after[0] - p[0]) / 6, q[1] - (after[1] - p[1]) / 6])} ${spot(q)}`
  }
  return d
}
/** The two edges of a band about a middle line through the points, each [x, y, how wide]. */
function edges(spine: [number, number, number][]): [Spot[], Spot[]] {
  const edge = (side: number) =>
    spine.map(([x, y, wide], i): Spot => {
      const a = spine[Math.max(i - 1, 0)]
      const b = spine[Math.min(i + 1, spine.length - 1)]
      const by = (side * wide) / 2 / Math.hypot(b[0] - a[0], b[1] - a[1])
      return [x - (b[1] - a[1]) * by, y + (b[0] - a[0]) * by]
    })
  return [edge(1), edge(-1)]
}

/** A band about a middle line through the points, each [x, y, how wide], as one closed shape; `cap` is drawn from the far side of its first end round to the near side, in place of a straight end. */
function band(spine: [number, number, number][], cap = ''): string {
  const [left, right] = edges(spine)
  return `${through(right)}${through([...left].reverse(), 'L')}${cap}Z`
}

/**
 * The knotted serpent, in three lengths so that the one going over hides the two it crosses: head and neck
 * down to the crossing, the two loops with the length that goes over between them, and the tail.
 */
function serpent(): { d: string; lines: string } {
  const head = 'C21.5,20 17.5,21.5 14.5,20.5C11.5,20 9,19 7,17.5C6,16.5 6,15 7,14C10,10.5 15,7 20,6.5C24,6.3 27,7.5 28.4,9.4'
  const neck: [number, number, number][] = [[26, 13.5, 9.5], [32, 17, 9.5], [38, 22.5, 10], [43.4, 30.2, 10], [52.3, 42.8, 10]]
  const loops: [number, number, number][] = [
    [57.6, 50.3, 10], [63.5, 58.8, 10], [73.2, 65, 10], [84.4, 62.5, 10], [90.6, 52.8, 10], [88.1, 41.6, 10], [78.4, 35.5, 10], [67.2, 38, 10], [56.6, 45.4, 10], [50, 50, 10],
    [43.4, 54.6, 10], [32.8, 62, 10], [21.6, 64.5, 10], [11.9, 58.4, 10], [9.4, 47.2, 10], [15.6, 37.5, 10], [26.8, 35, 10], [36.5, 41.2, 10], [42.4, 49.7, 10],
  ]
  const tail: [number, number, number][] = [[47.7, 57.2, 10], [56.6, 69.8, 9], [64, 80, 7.5], [71, 87.5, 6], [79, 91.5, 4.5], [88, 91, 2.8], [95.5, 87, 0.5]]
  const tongue = 'M7.2,17L2.5,19.2L5.5,15.8L2.5,12.6L7.2,14.8Z'
  return { d: band(neck, head) + band(loops) + band(tail) + tongue, lines: 'M19.4,11.2A1.5,1.5 0 1,1 19.3,11.2M7,16L16,16.5' }
}

export const WATER: Charge[] = [
  {
    id: 'fish', word: 'fish', plural: 'fish', plain: 'Fish', group: 'water', family: 'fish', also: 'salmon pike', faces: true,
    postures: [
      {
        id: 'naiant', word: 'naiant', plain: 'Swimming',
        art: {
          d: 'M4,50C8,40 20,32 33,31.5L40,16L45,25L50,14L55,24.5L60,17L63.5,27L68,22.5L70,37C73,39 76,41.5 79,44C84,40 90,32 96,25C93,36 90,44 89,50C90,56 93,64 96,75C90,68 84,60 79,56C76,58.5 72,61 68,63C70,68 71.5,73 71,79C65,77 59,72 56,67.5C51,69 45,69.5 38,69.3C42,74 44,79 43,85C36,83 29,76 26,67.5C17,65.5 9,61 5,55L10.5,52.5Z',
          lines: 'M25,36C31,43 31,58 25,66M16.8,44.5A1.9,1.9 0 1,1 16.7,44.4M10.5,52.5L16,53.5M37,39Q41,43 37,47Q41,51 37,55Q41,59 37,63M48,37Q52,41.5 48,46Q52,50.5 48,55Q52,59.5 48,64M59,38Q63,42 59,46Q63,50 59,54Q63,58 59,62M82,50L92,34M82,50L92,66M33,31.5Q52,29 70,37M40,19L42,30.5M50,17L52,30.5M60,20L61.5,32.5',
        },
      },
    ],
  },
  {
    id: 'dolphin', word: 'dolphin', plural: 'dolphins', plain: 'Dolphin', group: 'water', family: 'fish', faces: true,
    postures: [
      {
        id: 'naiant', word: 'naiant', plain: 'Swimming',
        art: {
          d: 'M4,64C9,61 13,59 15,55C10,48 12,38 20,31L21,18.5L29,22.5L33.5,11L40,17L47.5,7L51.5,15L61,7.5L62.5,16.5L74,12.5L72,21.5L84.5,21.5L79.5,29.5L91,33.5L84.5,40L93,47L86,51C86.5,60 84.5,68 82,73C88,73.5 95,80 96,88C90.5,84 85.5,83 80.5,85.5C75.5,84.5 68.5,88 63,95C63.5,86 68,77 75,74.5C74.5,63 70,50 61,44C53,39 44.5,40.5 42,46.5C46,49 50,54 52,61.5C48,59 44,57.5 39.5,57.5C38,62 35.5,66.5 32,70C27,75 20,77 13,76L5,72.5L18,67Z',
          lines: 'M20,31C27,22 38,16 51.5,15C66,15 80,27 84.5,40C86,45 86,48 86,51M24,45.5A2,2 0 1,1 23.9,45.4M18,67L26,65M30,36C36,44 35,58 29,67M80,77L90,82.5M77.5,78L69,87.5M44,27Q48,30.5 46,36M56,25Q60,29.5 58,35.5M68,30Q71,35 68,40.5M77,41Q79,47 76,52.5',
        },
      },
    ],
  },
  {
    id: 'escallop', word: 'escallop', plural: 'escallops', plain: 'Scallop shell', group: 'water', also: 'shell pilgrim',
    art: escallop(),
  },
  {
    id: 'serpent', word: 'serpent', plural: 'serpents', plain: 'Serpent', group: 'water', also: 'snake', faces: true,
    postures: [
      { id: 'nowed', word: 'nowed', plain: 'Knotted', art: serpent() },
    ],
  },
]
