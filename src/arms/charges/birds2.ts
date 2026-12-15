/** More birds, a feather and a wing. Every drawing here is the app's own. */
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

/** An open line's steps, to carry on an outline already begun. */
const trail = (steps: Step[]) => pen(steps).replace(/^M[^CLQ]*/, '')
/** The same steps moved across and down. */
const moved = (steps: Step[], dx: number, dy: number): Step[] => steps.map((s) => (typeof s === 'number' ? s : [s[0] + dx, s[1] + dy, s[2]]))
/** A leaf from its stalk to its tip, so wide. */
const leaf = (x0: number, y0: number, x1: number, y1: number, wide: number) => outline([[x0, y0, 1], wide, [x1, y1, 1], wide])

/** A disc, drawn the way the outlines here go round (so it joins them), or the other way to cut a hole. */
const ring = (x: number, y: number, r: number, hole = false) => {
  const turn = hole ? 0 : 1
  return `M${xy([x - r, y])}A${r},${r} 0 1,${turn} ${xy([x + r, y])}A${r},${r} 0 1,${turn} ${xy([x - r, y])}Z`
}

function cock() {
  const d = outline([
    // the open beak's upper half and the brow
    [4.5, 20.5, 1], [9, 17.5], [14, 15.5, 1],
    // the comb
    [12.5, 6.5, 1], [17.5, 10, 1], [20, 3, 1], [24, 8.5, 1], [28, 3.5, 1], [30.5, 9.5, 1], [35.5, 7.5, 1], [33, 15.5, 1],
    // the neck and the back
    [35, 22], [37, 30], [41, 38], [47, 43], [54, 45], [60, 42, 1],
    // the tail's three sickle feathers
    [62, 30], [67, 18], [75, 9], [84, 6], [92, 11], [96, 22], [97, 36, 1],
    -5, [85, 25, 1], 7, [93.5, 58, 1], -5, [78.5, 43, 1], 7, [85.5, 75, 1], -5, [68, 58, 1],
    [64, 63], [60, 68],
    // the far leg, its spur and its toes
    [57.5, 69, 1], [60, 79.5, 1], [67.5, 82, 1], [61.2, 84, 1], [62.5, 89, 1], 1, [69.5, 95, 1], [60, 92.5, 1], -1, [47, 96, 1], [54, 91.5, 1], -1, [47.5, 88.5, 1], [57.5, 88, 1], [53, 71, 1],
    [50, 73], [46, 73.5],
    // the near leg
    [43, 73, 1], [37.6, 82, 1], [43.5, 85, 1], [36.2, 84.8, 1], [33, 89.5, 1], 1, [39.5, 95.5, 1], [30.5, 93, 1], -1, [16, 96, 1], [24, 91.5, 1], -1, [16.5, 88, 1], [28.5, 87.5, 1], [38.5, 71, 1],
    // the breast
    [34, 70], [26, 66], [19, 58], [16, 48], [17.5, 38], [21, 31], [21.5, 28, 1],
    // the wattle and the beak's lower half
    [20, 34], [16.5, 37.5], [12.5, 34.5], [12.5, 28], [14, 25.5, 1], [6.5, 27, 1], [14.5, 22, 1],
  ])
  const lines =
    ring(21.5, 18.5, 1.4) +
    pen([[14, 15.5], [23, 12.5], [33, 15.5]]) +
    pen([[33, 42], [36, 56], [48, 62], [60, 56]]) +
    pen([[26, 30], [27, 42], [33, 50]]) +
    pen([[64, 44], [70, 24], [82, 13], [92, 20], [96, 33]]) +
    pen([[66, 50], [76, 34], [86, 36], [92, 54]])
  return { d, lines }
}

function dove() {
  const d =
    outline([
      // the beak and the round head
      [8, 64, 1], [12.5, 60.5, 1], [14, 56.5], [19, 53], [25, 53.5], [29.5, 57.5], [32, 59.5, 1],
      // the far wing, its feathers' ends along the back edge
      [28.5, 47], [25.5, 34], [25, 20], [27.5, 9.5], [31, 5], [34, 8.5], [34, 15.5, 1],
      [37.5, 17.5], [38.5, 22], [37, 26.5, 1], [41, 28.5], [42, 33], [40.5, 37.5, 1], [44, 39.5], [45.5, 44], [47.5, 51, 1],
      // the near wing
      [51.5, 39], [57.5, 26], [65.5, 14], [73.5, 6.5], [78, 5], [80.5, 8.5], [80, 13.5, 1],
      [84.5, 15], [86, 19.5], [83.5, 24.5, 1], [88, 26.5], [89, 31.5], [86, 36, 1], [90, 38.5], [90, 44], [86, 48.5, 1],
      [86.5, 51.5], [82, 56], [77, 60], [73, 63.5, 1],
      // the fanned tail
      [84, 61], [93, 59.5], [96.5, 62], [95.3, 66.5, 1], [97.6, 70.5], [95.3, 74.5, 1], [97, 78.5], [93.5, 82.5, 1], [93.5, 86], [89, 89], [73, 83, 1],
      // the belly and the breast
      [64, 87], [52, 89.5], [40, 88.5], [29, 84], [20.5, 77.5], [15, 71], [13, 66.5, 1],
    ]) +
    // the sprig in its beak: a stem and three leaves
    outline([[10, 70.5, 1], [7.5, 62.5], [5.8, 52.5, 1], [7.6, 52, 1], [9.5, 62], [12, 69.5, 1]]) +
    leaf(6.8, 54, 4.3, 40, 5) + leaf(7.4, 54, 12, 39.5, 5) + leaf(8.2, 57.5, 17.5, 45, 5)
  const lines =
    ring(20, 59.5, 1.3) +
    pen([[34, 15.5], [33.5, 25], [35.5, 35]]) +
    pen([[37, 26.5], [37.5, 35], [40.5, 44]]) +
    pen([[80, 13.5], [69, 30], [62, 48]]) +
    pen([[83.5, 24.5], [74, 39], [68, 54]]) +
    pen([[86, 36], [79, 47], [74, 57]]) +
    pen([[47.5, 51], [47, 61], [53, 69], [64, 68.5], [73, 63.5]]) +
    pen([[95.3, 66.5], [82, 68]]) +
    pen([[95.3, 74.5], [81, 73.5]]) +
    pen([[93.5, 82.5], [80, 79]])
  return { d, lines }
}

function falcon() {
  const at = (steps: Step[]) => moved(steps, -3, 0)
  const d =
    outline(at([
      // the hooked beak and the small flat head
      [21, 22.5, 1], [19.5, 16], [22, 11.5], [26.5, 9], [30, 6.5], [36, 4.8], [41.5, 6], [45, 10], [46.3, 15.5],
      // the broad shoulder, the back and the near wing's tip
      [48.5, 19.5], [54, 22.5], [60.5, 27.5], [65.5, 36], [69, 48], [72.5, 61], [78, 74], [88, 86, 1],
      1, [78, 81, 1],
      // the tail and the far wing's tip
      [83.5, 94, 1], [76, 96.5, 1], [72, 85, 1], [66.5, 91.5, 1], [63, 79, 1],
      // the far leg
      [59, 73.5], [55, 77.5, 1], [55, 85, 1], 2, [61, 94, 1], [55, 90.5, 1], -1.5, [46, 96.5, 1], [50.5, 91.5, 1], -1.5, [43, 89.5, 1], [50, 86, 1], [50, 78, 1],
      [47, 75], [41, 75],
      // the near leg
      [37, 78, 1], [37, 85, 1], 2, [43, 94.5, 1], [37.5, 90.5, 1], -1.5, [24, 96.5, 1], [29.5, 91.5, 1], -1.5, [20.5, 89.5, 1], [32, 86, 1], [32, 78, 1],
      // the breast and the throat
      [30, 73], [26, 66], [22.5, 57], [20.5, 47], [21.5, 38], [25.5, 30.5], [29.5, 25.5], [29, 22], [25.5, 18.5, 1], 2,
    ])) +
    // the bell
    ring(24.8, 81.5, 4.5)
  const lines =
    ring(28.5, 11.5, 1.5) +
    pen(at([[20.5, 16.5], [25, 15.5], [28, 17]])) +
    pen(at([[33, 14.5], [33, 18], [34.5, 21.5]])) +
    pen(at([[41, 24], [40, 40], [49, 59], [64, 74], [78, 81]])) +
    pen(at([[54, 32], [59, 52], [70, 71]])) +
    pen(at([[27, 40], [30, 43], [33, 40]])) +
    pen(at([[27, 50], [30, 53], [33, 50]])) +
    pen(at([[29, 60], [32, 63], [35, 60]])) +
    pen(at([[74, 83], [79, 94.5]])) +
    pen([[20.5, 81.5], [29, 81.5]])
  return { d, lines }
}

function heron() {
  const d = outline([
    // the dagger beak and the head
    [10, 14.5, 1], [33, 8, 1], [38, 5.5], [43.5, 6.5],
    // the crest's two plumes
    [46.5, 9, 1], 2, [67, 14, 1], -1, [49.5, 13, 1], 1.5, [61, 23, 1], -1, [50.5, 17.5, 1],
    // the back of the neck and the back
    [52, 23], [49.5, 29], [44, 34], [40.5, 39.5], [42, 45], [47, 46.5], [56, 44.5], [67, 45.5], [76, 49.5], [82, 56],
    // the drooping tail plumes
    [86, 63], [88, 77, 1], [82.5, 67, 1], [82, 81, 1], [77, 69, 1], [75, 79, 1], [71, 69, 1],
    // the far leg
    [66, 69, 1], [74.2, 80, 1], [76, 91, 1], [81, 95.5, 1], [75, 94.2, 1], [62.5, 96, 1], [69, 92.8, 1], [64, 89.2, 1], [72, 90.5, 1], [69.8, 80.5, 1], [62, 69.5, 1],
    // the near leg
    [57.5, 69.5, 1], [54.2, 80, 1], [54.5, 91, 1], [59, 95.5, 1], [53.5, 94.2, 1], [39.5, 96, 1], [46.5, 92.8, 1], [41, 89, 1], [50.3, 90.5, 1], [49.8, 80, 1], [53.5, 69, 1],
    // the breast and the front of the neck
    [50, 68], [42, 62], [36.5, 54], [33, 46], [31.5, 39], [34, 32.5], [40, 27.5], [43.5, 22.5], [42, 18.5], [37.5, 16.5], [33.5, 16, 1],
  ])
  const lines =
    ring(38.5, 10.5, 1.2) +
    pen([[13, 14], [33, 12.5]]) +
    pen([[46, 50], [56, 58], [70, 60], [82, 57]]) +
    pen([[54, 50], [66, 53], [78, 53]]) +
    pen([[36, 50], [39, 56]]) +
    pen([[40, 48], [43, 55]])
  return { d, lines }
}

function peacock() {
  // the fan: eleven round-ended feathers about the middle of the box, each with an eye
  const count = 11
  const step = 24
  const reach = 37.5
  const lobe = 8.5
  const at = (deg: number, far: number): Pt => [50 + far * Math.sin((deg * Math.PI) / 180), 50 - far * Math.cos((deg * Math.PI) / 180)]
  const half = (step / 2) * (Math.PI / 180)
  const dip = reach * Math.cos(half) + Math.sqrt(lobe * lobe - (reach * Math.sin(half)) ** 2)
  const first = -((count - 1) / 2) * step
  const start = at(first - step / 2, dip)
  let fan = `M${xy(start)}`
  let eyes = ''
  let shafts = ''
  for (let i = 0; i < count; i++) {
    const deg = first + i * step
    fan += `A${lobe},${lobe} 0 0,1 ${xy(at(deg + step / 2, dip))}`
    const [x, y] = at(deg, reach)
    eyes += ring(x, y, 3.3, true)
    if (i) shafts += `M${xy(at(deg - step / 2, dip - 1))}L${xy(at(deg - step / 2, 29))}`
  }
  // under the fan: the foot of the body and the two legs, the left half from the middle out, then its twin
  const under: Step[] = [
    [50, 88.5], [46.5, 88.8, 1], [46.5, 92, 1], [49, 96, 1], [45.8, 93.8, 1], [44.2, 96.5, 1], [42.8, 93.8, 1], [38, 96, 1], [42.5, 91, 1], [42.5, 87.6, 1],
    [38.5, 85], [36, 80.5, 1], 2, [start[0], start[1], 1],
  ]
  fan += trail([...flip(under).slice(0, -1), ...points(under)]) + 'Z'
  // the gap round the neck and the head, which is turned to the left with its crest of three
  const bust: Step[] = [
    [41, 60.5, 1], [44, 57], [46, 51.5], [46, 46.5], [44.3, 43.8], [43.6, 41.6, 1], [37.5, 40.8, 1], [43.6, 37.2, 1], [44.5, 35.5],
    [46, 34.2, 1], [43, 28, 1], [47.6, 33.4, 1], [49.3, 26.5, 1], [50.9, 33.4, 1], [55.5, 28, 1], [52.6, 34.5, 1],
    [54.2, 37], [54.6, 41], [54, 45.5], [54, 51.5], [56, 57], [59, 60.5, 1],
  ]
  const gap = `${pen(bust)}A19,21 0 1,0 41,60.5Z`
  const d = fan + gap + eyes
  const lines =
    ring(47, 38.5, 0.9) + shafts +
    penPair([[41, 60.5], [37, 66], [35.5, 73], [36, 80.5]]) +
    penPair([[43, 65], [41, 73], [44, 81]])
  return { d, lines }
}

function feather() {
  const d = outline([
    // the quill and the vane's left edge with its slit
    [50, 96, 1], [48.4, 93, 1], [48.6, 80, 1], [45, 76], [41, 68.5], [38.2, 61.5], [36.6, 56, 1], [44, 60.5, 1], [35.6, 49.5, 1], [35, 42], [36, 34], [38.5, 29], [41.5, 26], [45, 21.5, 1],
    // the tip, curled over
    [40.5, 25], [35.5, 24.5], [33.2, 19.5], [34, 13.5], [38, 8], [44, 5], [51, 4], [58, 6], [63.5, 11], [66.5, 19], [67, 29], [66.9, 37, 1],
    // the right edge and its slit
    [58.5, 47.5, 1], [66.5, 43.5, 1], [65.5, 53], [62.5, 63], [58, 71.5], [54, 77], [51.4, 80, 1], [51.6, 93, 1],
  ])
  const barb = (y: number, x: number, rise: number) => `M${xy([50 + Math.sign(x - 50) * 0.2, y])}L${xy([x, y - rise])}`
  const lines =
    pen([[50, 94], [50, 62], [49.5, 38], [47.5, 22], [43.5, 13.5], [38.5, 14.5], [37.5, 19.5]]) +
    barb(75, 45.5, 5) + barb(69, 44, 5.5) + barb(52, 38.5, 9) + barb(41, 38.5, 9) + barb(32, 42.5, 4) +
    barb(71, 56, 7) + barb(61, 60.5, 10) + barb(49, 62, 11) + barb(37, 63, 12) + barb(25, 61, 11)
  return { d, lines }
}

function wing() {
  const d = outline([
    // the joint and the leading edge
    [11, 40, 1], [5.5, 28], [5, 16], [10, 8], [19, 4.5], [33, 5.5], [49, 11], [63, 21], [75, 35], [84, 51], [90.5, 67], [94.5, 83], [95.5, 96, 1],
    // the feathers' tips, the longest first
    -4, [80, 69, 1], 3, [86, 95, 1], -4, [68, 63, 1], 3, [74, 91, 1], -4, [56.5, 57, 1], 3, [62.5, 85.5, 1], -4, [45.5, 50.5, 1], 3, [51, 78.5, 1],
    -4, [35, 44, 1], 3, [40.5, 70, 1], -4, [25.5, 38, 1], 3, [31, 60, 1], -3,
  ])
  const rows: Pt[] = [[86, 65], [75, 59.5], [63, 53.5], [51.5, 47.5], [40.5, 41], [30, 34.5], [20.5, 28.5], [11.5, 24]]
  const tops: Pt[] = [[80, 69], [68, 63], [56.5, 57], [45.5, 50.5], [35, 44], [25.5, 38]]
  const lines =
    pen([[13, 13], [30, 14.5], [47, 21.5], [62, 33], [74, 48], [81, 60]]) +
    tops.map((p, i) => pen([p, rows[i + 1]])).join('') +
    rows.slice(1).map((p, i) => pen([[p[0], p[1], 1], 5, [rows[i][0], rows[i][1], 1]])).join('')
  return { d, lines }
}

function martlet() {
  const d = outline([
    // the beak, the round head and the back
    [4, 37, 1], [10.5, 32.5, 1], [12, 27.5], [17.5, 23.3], [24.5, 23], [30, 26.5], [33, 31], [39, 31.5], [49, 32.5], [60, 34.5],
    // the wing's long tip
    [72, 34.5], [86, 32, 1], -3, [66, 44.5, 1],
    // the forked tail
    3, [96.5, 49, 1], -4, [71.5, 55.5, 1], 4, [93, 78, 1], -3, [63.5, 62, 1], [59.5, 66],
    // the two tufts where its feet would be
    [58.5, 67, 1], [59.5, 74, 1], [56.2, 70.5, 1], [55, 76.5, 1], [52.8, 71, 1], [50, 74.5, 1], [50.5, 68.5, 1],
    [46, 69.8], [42, 69.8],
    [41, 69.3, 1], [41.8, 76.5, 1], [38.5, 72.8, 1], [37, 79, 1], [35, 73.2, 1], [32, 77, 1], [32.5, 68, 1],
    // the breast and the throat
    [26, 64.5], [19, 58], [14.5, 50], [13, 43.5], [12.5, 40.5, 1],
  ])
  const lines =
    ring(18.5, 31, 1.4) +
    pen([[30, 40], [36, 50], [50, 54], [61, 50], [66, 44.5]]) +
    pen([[44, 39.5], [60, 40.5], [76, 36.5]]) +
    pen([[42, 47], [56, 47], [66, 43.5]])
  return { d, lines }
}

export const BIRDS2: Charge[] = [
  {
    id: 'cock', word: 'cock', plural: 'cocks', plain: 'Rooster', group: 'birds', also: 'cockerel chicken', faces: true,
    art: cock(),
  },
  {
    id: 'dove', word: 'dove', plural: 'doves', plain: 'Dove', group: 'birds', also: 'pigeon peace', faces: true,
    postures: [
      { id: 'volant', word: 'volant', plain: 'Flying', art: dove() },
    ],
  },
  {
    id: 'falcon', word: 'falcon', plural: 'falcons', plain: 'Falcon', group: 'birds', family: 'bird', also: 'hawk', faces: true,
    postures: [
      { id: 'close', word: 'close', plain: 'Standing, wings folded', art: falcon() },
    ],
  },
  {
    id: 'heron', word: 'heron', plural: 'herons', plain: 'Heron', group: 'birds', also: 'crane stork', faces: true,
    art: heron(),
  },
  {
    id: 'peacock', word: 'peacock in his pride', plural: 'peacocks in their pride', plain: 'Peacock', group: 'birds', also: 'pride',
    art: peacock(),
  },
  {
    id: 'feather', word: 'feather', plural: 'feathers', plain: 'Feather', group: 'birds', family: 'feather', also: 'plume', long: true, slim: true,
    art: feather(),
  },
  {
    id: 'wing', word: 'wing', plural: 'wings', plain: 'Wing', group: 'birds', faces: true,
    art: wing(),
  },
  {
    id: 'martlet', word: 'martlet', plural: 'martlets', plain: 'Swallow (martlet)', group: 'birds', family: 'bird', also: 'bird swift', faces: true,
    art: martlet(),
  },
]
