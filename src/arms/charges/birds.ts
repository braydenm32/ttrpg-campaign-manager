/** Birds: the eagle, the raven, the owl, the swan and the martlet. The app's own drawings (see types.ts for how art is kept). */
import type { Charge } from './types'

/** A point of an outline. A third number of 1 makes it a sharp corner (a beak's tip, a claw); 2 means the outline only bends toward it. */
type Pt = [number, number, number?]
/** A point, or a number between two corners: how far the line between them bows (to the left of the way it is going). */
type Step = Pt | number

const r1 = (n: number) => Math.round(n * 10) / 10
/** Across, a half is always rounded toward the middle line, so that a shape and its twin on the other side come out exactly alike. */
const across = (x: number) => r1(50 + Math.sign(x - 50) * r1(Math.abs(x - 50) - 1e-7))
const xy = (p: Pt | number[]) => `${across(p[0])},${r1(p[1])}`

/** The steps as points alone: each bow becomes a point to bend toward. */
function points(steps: Step[]): Pt[] {
  return steps.map((s, i) => {
    if (typeof s !== 'number') return s
    const a = steps[i - 1] as Pt
    const b = steps[(i + 1) % steps.length] as Pt
    const len = Math.hypot(b[0] - a[0], b[1] - a[1])
    return [(a[0] + b[0]) / 2 + ((b[1] - a[1]) / len) * s, (a[1] + b[1]) / 2 - ((b[0] - a[0]) / len) * s, 2]
  })
}

/** The line from point i to the next point on the outline: smooth through ordinary points, straight between corners. */
function span(pts: Pt[], i: number, closed: boolean): string {
  const n = pts.length
  const get = (k: number) => (closed ? pts[(k + n) % n] : pts[Math.min(Math.max(k, 0), n - 1)])
  const [a, b, c, d] = [get(i - 1), get(i), get(i + 1), get(i + 2)]
  if (b[2] === 2) return ''
  if (c[2] === 2) return `Q${xy(c)} ${xy(d)}`
  if (b[2] && c[2]) return `L${xy(c)}`
  const c1 = b[2] ? b : [b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6]
  const c2 = c[2] ? c : [c[0] - (d[0] - b[0]) / 6, c[1] - (d[1] - b[1]) / 6]
  return `C${xy(c1)} ${xy(c2)} ${xy(c)}`
}

/** A closed outline through the steps. */
function outline(steps: Step[]): string {
  const pts = points(steps)
  return `M${xy(pts[0])}${pts.map((_, i) => span(pts, i, true)).join('')}Z`
}

/** A pen line: an open line through the steps. */
function pen(steps: Step[]): string {
  const pts = points(steps)
  return `M${xy(pts[0])}${pts.slice(0, -1).map((_, i) => span(pts, i, false)).join('')}`
}

/** The same steps on the other side of the middle line, going the other way. */
const flip = (steps: Step[]): Pt[] => points(steps).map(([x, y, c]): Pt => [100 - x, y, c]).reverse()
const penPair = (steps: Step[]) => pen(steps) + pen(flip(steps))
/** An outline that is the same on both sides: its left half from the top to the foot, then the cap that joins the two halves over the top (if it has one). */
const whole = (half: Step[], cap: Step[] = []) => outline([...points(half), ...flip(half).filter((p) => p[0] !== 50), ...points(cap)])

const ring = (x: number, y: number, r: number) => `M${xy([x - r, y])}A${r},${r} 0 1,1 ${xy([x + r, y])}A${r},${r} 0 1,1 ${xy([x - r, y])}`

function eagle() {
  const d = whole(
    [
      // the wing: its leading edge, then six feathers
      [44.5, 26, 1], [38, 24], [31, 18.5], [23.5, 11], [13, 4, 1],
      -2, [24.5, 19.5, 1], -2, [5, 14, 1], -2, [22.5, 25.5, 1], -2, [4, 30, 1], -2, [22.5, 32.5, 1], -2, [6.5, 46, 1], -2, [24.5, 39.5, 1],
      -2, [13, 60, 1], -2, [29.5, 45.5, 1], -2, [25, 67, 1], -2, [37, 50.5, 1],
      // the flank, the leg and its talons
      [39.5, 56, 1], [33.5, 61.5], [28.5, 69], [25.5, 76, 1],
      -1.5, [12, 79, 1], 1.2, [20.5, 82, 1], -1, [15.5, 92, 1], 1.2, [25, 86, 1], -1, [26.5, 96, 1], 1.2, [30, 85.5, 1], 1.2, [36, 88, 1], -1.5, [31.5, 79, 1],
      [35, 74.5], [40, 69.5], [44.5, 64.5, 1],
      // the tail
      [45.5, 71], [44, 79], [39, 90.5, 1], -1, [45.5, 85, 1], -1, [50, 96, 1],
    ],
    // the head, turned to the viewer's left
    [
      [55.5, 20.5], [57.5, 13], [55.5, 7.5], [49, 4.5], [42.5, 6.5], [36, 9], [31.2, 13.5], [32.5, 22, 1], 0.8, [36, 18, 1],
      [38.5, 20.5], [41.5, 21], [43.8, 23.5],
    ],
  )
  const lines =
    ring(45, 10.5, 1.3) +
    pen([[36, 18], [39, 16.2], [42, 15.8]]) +
    penPair([[29, 16], [26, 22], [25.5, 32], [28, 40.5], [34, 47.5]]) +
    penPair([[44, 28], [39.5, 35], [39.5, 45], [42, 55], [44.5, 62]]) +
    pen([[44, 37], [47, 40], [50, 37], [53, 40], [56, 37]]) +
    pen([[45, 46], [47.5, 49], [50, 46], [52.5, 49], [55, 46]]) +
    penPair([[46, 84], [48, 70]])
  return { d, lines }
}

function raven() {
  const d = outline([
    // the beak and the head
    [4, 29, 1], [9, 23.5], [15, 20], [20, 18], [24, 14], [31, 10], [38, 11.5], [43, 17],
    // the back, the wing's tip and the tail
    [52, 22], [64, 29.5], [76, 41], [91.5, 57, 1], -1.5, [83, 59.5, 1], [96, 70, 1], 1.5, [89, 79, 1], [70, 64.5, 1],
    // the hind leg
    [64.5, 67], [61.5, 72], [60, 77, 1], [60, 82, 1], 1, [67, 89, 1], [59, 87, 1], -1, [47.5, 90.5, 1], [53, 87, 1], -1, [47, 84.5, 1], [55.8, 82, 1], [55.8, 77, 1], [53.5, 70],
    // the near leg
    [47.5, 67], [41.5, 72], [39.6, 77, 1], [39.6, 82, 1], 1, [44.5, 88.5, 1], [38.5, 87, 1], -1, [25, 90.5, 1], [31, 87, 1], -1, [24.5, 84.5, 1], [35.4, 82, 1], [35.4, 77, 1], [34, 71],
    // the breast and the shaggy throat
    [30, 64], [24.5, 56], [21.5, 47], [19.5, 43.5, 1], [21.5, 40, 1], [18, 39, 1], [21, 35.5, 1], [17.5, 34.5, 1], [19, 30.5, 1],
  ])
  const lines =
    ring(26, 18, 1.4) +
    pen([[6, 28], [13, 26], [20, 25]]) +
    pen([[34, 28], [37, 43], [50, 55], [66, 59], [83, 59.5]]) +
    pen([[47, 35], [60, 44], [74, 52], [86, 56.5]]) +
    pen([[42, 43], [54, 51], [68, 55.5]]) +
    pen([[78, 62], [92, 74]]) +
    pen([[74, 64], [87, 76]])
  return { d, lines }
}

function owl() {
  const d = whole([
    // between the ear tufts, a tuft, the head
    [50, 13.5], [43, 11.5], [35.5, 8], [28, 4, 1], [24.5, 13], [22, 23], [23.5, 33], [27.5, 40, 1],
    // the folded wing down to its tip
    [20.5, 48], [17.5, 59], [18.5, 70], [22.5, 81, 1], 1.5, [29.5, 75.5, 1],
    // the foot's three claws, then the tail
    [30, 82], [26.5, 91.5, 1], -1, [31.5, 87, 1], [33.5, 94, 1], [36.5, 87, 1], -1, [40.5, 91.5, 1], [40.5, 83, 1], [44.5, 83, 1],
    [45, 92], [50, 96],
  ])
  const lines =
    ring(38.5, 25, 7.5) + ring(61.5, 25, 7.5) + ring(38.5, 25, 2.6) + ring(61.5, 25, 2.6) +
    penPair([[47.5, 20.5], [40, 14], [31.5, 9]]) +
    pen([[47, 29, 1], [50, 37.5, 1], [53, 29, 1]]) +
    penPair([[30.5, 41], [34.5, 54], [34, 66], [30, 75]]) +
    pen([[43, 48], [46.5, 51], [50, 48], [53.5, 51], [57, 48]]) +
    pen([[41, 58], [45.5, 61], [50, 58], [54.5, 61], [59, 58]]) +
    pen([[43, 68], [46.5, 71], [50, 68], [53.5, 71], [57, 68]])
  return { d, lines }
}

function swan() {
  const d = outline([
    // the bill and the head
    [4.5, 23.5, 1], [8, 19.5], [12.5, 15], [18, 11.5], [25, 11], [31, 15.5],
    // the back of the neck, the raised wing and its feathers, the tail
    [34, 24.5], [34.5, 35.5], [33, 44.5], [33, 50.5, 1], [42, 45.5], [54, 41.5], [67, 40], [79, 39.5], [91, 35.5, 1], -1.5, [80.5, 46, 1], 1, [95, 47, 1], -1, [82.5, 53.5, 1], 1, [96, 57.5, 1],
    -1, [83.5, 61.5, 1], 1, [95, 69, 1], [88, 79], [80, 85.5],
    // the water's edge
    [70, 88.5], [60, 86], [50, 88.5], [40, 86], [30, 88.5], [23, 85],
    // the breast and the front of the neck
    [17, 78], [13.5, 68.5], [15.5, 59.5], [21, 51.5], [26, 44.5], [27.5, 36.5], [25.5, 28.5], [21, 23.5], [15.5, 22.5], [10, 25], [6, 26.5, 1],
  ])
  const lines =
    ring(18, 16.5, 1.1) +
    pen([[12, 16], [14.5, 19], [14.5, 22.5]]) +
    pen([[34.5, 52], [40, 63], [55, 69.5], [72, 66.5], [83.5, 61.5]]) +
    pen([[48, 49.5], [64, 50], [80.5, 46]]) +
    pen([[50, 58], [67, 58], [82.5, 53.5]])
  return { d, lines }
}

function martlet() {
  const d = outline([
    // the beak, the head and the back
    [4, 38, 1], [11, 33.5, 1], [13, 28], [19, 24.5], [28, 23.5], [40, 25], [52, 28], [64, 31],
    // the wing's tip and the forked tail
    [87, 35, 1], -3, [67, 43.5, 1], 2, [96, 51, 1], -2.5, [76, 57, 1], 2.5, [93, 72, 1], -2, [67, 61, 1],
    // the two tufts where its feet would be
    [64, 63.5, 1], [64.5, 74, 1], [60.5, 69.5, 1], [58.5, 78.5, 1], [56, 70, 1], [52, 75.5, 1], [52.5, 65.5, 1],
    [46, 65.5, 1], [45.5, 75.5, 1], [42, 70, 1], [39.5, 78.5, 1], [37.5, 69.5, 1], [33, 74.5, 1], [34, 64.5, 1],
    // the breast and the throat
    [27, 62], [17, 54.5], [11.5, 45.5], [11.5, 41, 1],
  ])
  const lines =
    ring(18.5, 32.5, 1.4) +
    pen([[6, 38], [12, 37.5]]) +
    pen([[27, 35], [31, 46], [44, 52], [58, 49.5], [67, 43.5]]) +
    pen([[42, 34], [58, 37.5], [78, 36]]) +
    pen([[39, 42.5], [53, 44.5], [66, 41.5]])
  return { d, lines }
}

export const BIRDS: Charge[] = [
  {
    id: 'eagle', word: 'eagle', plural: 'eagles', plain: 'Eagle', group: 'birds', also: 'hawk falcon',
    postures: [
      { id: 'displayed', word: 'displayed', plain: 'Wings spread', art: eagle() },
    ],
  },
  {
    id: 'raven', word: 'raven', plural: 'ravens', plain: 'Raven', group: 'birds', family: 'bird', also: 'crow', faces: true,
    postures: [
      { id: 'close', word: 'close', plain: 'Standing, wings folded', art: raven() },
    ],
  },
  {
    id: 'owl', word: 'owl', plural: 'owls', plain: 'Owl', group: 'birds',
    art: owl(),
  },
  {
    id: 'swan', word: 'swan', plural: 'swans', plain: 'Swan', group: 'birds', family: 'bird', faces: true,
    postures: [
      { id: 'naiant', word: 'naiant', plain: 'Swimming', art: swan() },
    ],
  },
  {
    id: 'martlet', word: 'martlet', plural: 'martlets', plain: 'Swallow (martlet)', group: 'birds', family: 'bird', also: 'bird swift', faces: true,
    art: martlet(),
  },
]
