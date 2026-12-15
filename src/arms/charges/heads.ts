/** Beasts’ heads, and the small creatures. Every drawing here is the app's own. */
import type { Art, Charge } from './types'

/**
 * How these are drawn: each part is a list of points written 'x,y x,y …' in the 100 box. The outline runs
 * smoothly through a plain point and turns a sharp corner at one written with '!'. Every part is turned to
 * run the same way round, so parts that overlap always join (see types.ts), and a part's twin on the other
 * side of the middle line (x = 50) is the same points seen in a mirror, so the two sides match exactly.
 */
type Pt = [x: number, y: number, sharp: boolean]
const r1 = (n: number) => Math.round(n * 10) / 10
/** A point as written in a path: a point and its twin across the middle always round alike. */
const at = (x: number, y: number) => `${r1(50 + Math.sign(x - 50) * r1(Math.abs(x - 50) - 1e-7))},${r1(y - 1e-7)}`
const pts = (s: string): Pt[] =>
  s.trim().split(/\s+/).map((t) => {
    const [x, y] = t.replace('!', '').split(',').map(Number)
    return [x, y, t.endsWith('!')]
  })
const mirror = (p: Pt[]): Pt[] => p.map(([x, y, sharp]) => [100 - x, y, sharp])
const move = (p: Pt[], dx: number, dy: number): Pt[] => p.map(([x, y, sharp]) => [x + dx, y + dy, sharp])

/** The curve from point i to the next: straight between two corners, else bending as its neighbours lead it. */
function step(p: Pt[], i: number, loop: boolean): string {
  const n = p.length
  const get = (k: number) => (loop ? p[(k + n) % n] : p[Math.max(0, Math.min(n - 1, k))])
  const [a, b, c, e] = [get(i - 1), get(i), get(i + 1), get(i + 2)]
  if (b[2] && c[2]) return `L${at(c[0], c[1])}`
  const t = b[2] ? [0, 0] : [(c[0] - a[0]) / 6, (c[1] - a[1]) / 6]
  const u = c[2] ? [0, 0] : [(e[0] - b[0]) / 6, (e[1] - b[1]) / 6]
  return `C${at(b[0] + t[0], b[1] + t[1])} ${at(c[0] - u[0], c[1] - u[1])} ${at(c[0], c[1])}`
}
/** A closed part through its points, always drawn the same way round. */
function closed(p: Pt[]): string {
  let area = 0
  p.forEach(([x, y], i) => {
    const [u, v] = p[(i + 1) % p.length]
    area += x * v - u * y
  })
  const q = area < 0 ? [...p].reverse() : p
  let d = `M${at(q[0][0], q[0][1])}`
  for (let i = 0; i < q.length; i++) if (i < q.length - 1 || !(q[i][2] && q[0][2])) d += step(q, i, true)
  return `${d}Z`
}
const shape = (s: string) => closed(pts(s))
/** A part and its twin on the other side. */
const pair = (p: Pt[]) => closed(p) + closed(mirror(p))
/** A part that is the same on both sides, from its right half written from the top of the middle line to its foot. */
function whole(s: string): string {
  const half = pts(s)
  return closed([...half, ...mirror(half).reverse().filter(([x]) => x !== 50)])
}
/** A leg, a feeler or a tail: a band along a middle line of points, `w` wide at its root and `end` wide at its tip. */
function limb(s: string, w: number, end = w, soft = false): Pt[] {
  const c = s.trim().split(/\s+/).map((t) => t.split(',').map(Number))
  const n = c.length
  const unit = (x: number, y: number) => [x / Math.hypot(x, y), y / Math.hypot(x, y)]
  const near: Pt[] = []
  const far: Pt[] = []
  c.forEach(([x, y], i) => {
    const a = c[Math.max(i - 1, 0)]
    const b = c[Math.min(i + 1, n - 1)]
    const u = i ? unit(x - a[0], y - a[1]) : unit(b[0] - x, b[1] - y)
    const v = i < n - 1 ? unit(b[0] - x, b[1] - y) : u
    const m = unit(-(u[1] + v[1]), u[0] + v[0])
    const k = (w + ((end - w) * i) / (n - 1)) / 2 / Math.max(0.5, m[0] * -u[1] + m[1] * u[0])
    const sharp = !soft || i === 0 || i === n - 1
    near.push([x + m[0] * k, y + m[1] * k, sharp])
    far.push([x - m[0] * k, y - m[1] * k, sharp])
  })
  return [...near, ...far.reverse()]
}
/** A round or oval part, leaning `tilt` degrees. */
function blob(cx: number, cy: number, rx: number, ry: number, tilt = 0): Pt[] {
  const [cos, sin] = [Math.cos((tilt * Math.PI) / 180), Math.sin((tilt * Math.PI) / 180)]
  return Array.from({ length: 8 }, (_, i): Pt => {
    const [x, y] = [rx * Math.cos((i * Math.PI) / 4), ry * Math.sin((i * Math.PI) / 4)]
    return [cx + x * cos - y * sin, cy + x * sin + y * cos, false]
  })
}
/** A disc, drawn the same way round as every other part. */
const disc = (x: number, y: number, r: number) => `M${at(x, y - r)}A${r},${r} 0 1,1 ${at(x, y + r)}A${r},${r} 0 1,1 ${at(x, y - r)}Z`
/** A pen line through its points. */
function pen(p: Pt[]): string {
  let d = `M${at(p[0][0], p[0][1])}`
  for (let i = 0; i < p.length - 1; i++) d += step(p, i, false)
  return d
}
const line = (s: string) => pen(pts(s))
/** A pen line and its twin on the other side. */
const lines = (s: string) => pen(pts(s)) + pen(mirror(pts(s)))
/** A small ring: an eye. */
const ring = (x: number, y: number, r: number) => `M${at(x - r, y)}A${r},${r} 0 1,1 ${at(x + r, y)}A${r},${r} 0 1,1 ${at(x - r, y)}`

const WOLF_HEAD: Art = {
  // one outline: nose, brow, the two ears laid back, the ruff down the back of the neck, the torn foot, the throat, the lower jaw and its teeth, the tongue, the upper teeth
  d: shape(
    '8,36 4.5,32.5 4,28.5 6,25 10,24 15,25.5 30,22 36,20 40,16 44,13! 48,7 54,3! 53.5,9 52,13! 59,7 70,3! 68,12 64,21! ' +
      '71,21 76,27! 69,29! 76,31 81,39! 73,40! 80,43 84,51! 75,52! 82,55 86,63! 77,64! 84,67 87,76! 78,76! ' +
      '83,86 86,96! 74,85! 72,92 69,97! 61,86! 58,92 54,96! 49,84! 45,89 42,93! 42,80! ' +
      '40,74 40,70 37,68! 20,71.5 14,71 11,68! 12,64.5 15,64! 17.5,59! 20,63! 27,59! 28.5,55.5! 31,57! 40,50! ' +
      '30,52 20,54.5 13,54 9.5,50 9,43! 10.5,47.5 14,50 20,50 30,47 40,46! ' +
      '31,43! 29,46.5! 27,42! 20,40! 17,45.5! 14,38.5!',
  ),
  lines:
    line('33,27! 37,24.5 41,27! 37,28.5 33,27!') +
    line('57,14! 67,7!') +
    line('50,26! 47,36! 53,40! 47,50! 53,56! 48,64!') +
    line('61,40! 64,51!') +
    line('66,56! 68,67!') +
    line('57,64! 59,75!') +
    line('6.5,28! 9,29!'),
}

const BOAR_HEAD: Art = {
  // one outline: the flat nose, the tusk standing up over the snout, brow, ear, the bristles, the torn neck, the jowl, the lower jaw and the mouth
  d: closed(
    move(
      pts(
        '7,33! 11,35! 22,39.5! 22,34 25,29 33,23! 30,30.5 29.5,36 30.5,38.5! 36,34 44,27 53,21 60,18! 64,9 70,3! 76,10 77,18! ' +
          '81,12! 82,20! 87,15! 87,24! 92,20! 91,29! 96,27! 93,35! ' +
          '96,40 97,48! 88,45! 93,52 95,62! 85,57! 89,66 89,77! 79,70! ' +
          '72,76 62,79 52,79 42,75 30,73 20,73 14,71.5 13,68! 21,64.5! 21,59! 12,57.5! 7,59! 4,52 3.5,40',
      ),
      0,
      9,
    ),
  ),
  lines:
    ring(52, 43, 1.8) +
    line('22,48.5! 20.8,58 21,67.5!') +
    line('30.5,47.5! 30.6,60 31,73.5!') +
    line('31,70 38,69.5 45,65') +
    line('11.5,45 13.5,56 12.3,65.5') +
    line('6.5,52 8,55.5 6.5,59') +
    line('66,26! 68,19 70,15!') +
    line('56,56 62,68 57,80'),
}

function lionFace(): Art {
  const spot = (deg: number, r: number) => `${r1(50 + r * Math.sin((deg * Math.PI) / 180))},${r1(50 - r * Math.cos((deg * Math.PI) / 180))}`
  // the mane's locks down one side: each swells out from the dip before it to its tip, then cuts straight back in
  let half = '50,10 57,10.5 62,13.5! 64,8 70,5 77,7.5 80,13 79,19 77,23! '
  for (const deg of [58, 79, 100, 121, 142, 162]) half += `${spot(deg - 11, 42)} ${spot(deg, 46)}! ${spot(deg + 7, 32)}! `
  half += '55.5,91 50,97!'
  return {
    d: whole(half),
    lines:
      // eyes, the brows running down into the nose, the nose, the mouth, the chin, the ears
      lines('33,44! 38,41.5 43,44.5! 38,46 33,44!') +
      lines('45,57! 45,49 43.5,41 39,35.5 32,35') +
      line('43,57! 57,57! 50,64! 43,57!') +
      lines('50,64! 50,69! 45,74 38,70') +
      line('45,80 50,82 55,80') +
      lines('68,15 73,11 76,16'),
  }
}

const HORSE_HEAD: Art = {
  d: shape(
    // nose, forehead, the ears, the mane in locks, the torn foot, the throat, the jowl and the open mouth
    '7,58 6.5,52.5 9,48.5 14,45 24,36 33,25 38,19 43,14! 44,8 47,3! 49.5,8 50,13! 53,7.5 57,3.5! 58.5,9 58,13! ' +
      '68,12 76,20! 68,20! 77,22 83,33! 74,32! 83,35 87,47! 77,45! 86,50 89,62! 79,59! 88,65 90,78! 81,73! ' +
      '86,86 88,96! 77,85! 75,92 72,97! 63,86! 60,92 56,96! 50,85! 46,90 42,94! 38,82! ' +
      '39,76 42,67 46,57 50,47! 47,53 41,56 33,54 27,56.5 22,60 16,64 12,62! 17,56! 9,58.5!',
  ),
  lines:
    line('30,30! 34,27.5 38,30! 34,32 30,30!') +
    line('9,52.5 11.5,53 12,55.5') +
    line('38,35 45,38 49,44') +
    line('46.5,12! 47,6.5!') +
    line('62,17 70,27 73,40 75,53 77,66 79,78') +
    line('50,60 47,70 47,80'),
}

const BEE: Art = {
  d:
    // one outline down the right side and back up the left: head, thorax, front wing, hind wing, the striped tail
    whole(
      '50,6.5 55,7.5 58,12 57,17.5 54.5,21! 60,22.5 62,26! 70,23 84,23 94,28 97,36 93,43 82,45 71,43 65,41! ' +
        '72,45.5 81,49 87.5,55 88,62 83,66 75,63 69,57.5 66.5,53! 67.5,60 65,70 59,81 53,91 50,97!',
    ) +
    // feelers, then the legs
    pair(limb('53,9 57,3.5', 2.8)) +
    pair(limb('59,23 68,16 74,10', 3.2, 2.2)) +
    pair(limb('66,63 74,70 76,78', 3.2, 2.2)) +
    pair(limb('61.5,76 69,84 69,92', 3.2, 2.2)),
  lines:
    line('38,26 37.5,33 41,39.5 50,42 59,39.5 62.5,33 62,26') +
    line('35,49 50,53 65,49') +
    line('34,59 50,63 66,59') +
    line('36.5,69 50,73 63.5,69') +
    line('42,79 50,82 58,79') +
    lines('66,32 79,30.5 92,35.5') +
    lines('67,47 76,53 84,60'),
}

const BUTTERFLY: Art = {
  d:
    // one outline: head, the upper wing and its scallops, the notch, the lower wing, the tail of the body
    whole(
      '50,15 54,16.5 55,20 53.5,24.5 54,27! 62,19 76,10 90,6 96,10 97,17 93.5,22! 95,28 91,34! 91.5,39 88,43! 74,45.5 60,50! ' +
        '71,54.5 80,59.5 84.5,66 82,73! 82,79 77,84! 74,90 68,92 64,88! 60,84 56,76 54,70! 53,78 52,83 50,88!',
    ) +
    pair(limb('51.5,17 55,10 60,5.5 65.5,4 69,6 69,9.5 66,10.5', 2.4, 2.4, true)),
  lines:
    lines('54,27! 55,38 54.8,52 54,70!') +
    lines('58,33! 88,13!') +
    lines('59,38! 90,30!') +
    lines('60,43! 84,41!') +
    lines('59,56! 78,66!') +
    lines('57.5,61! 70,83!'),
}

const SPIDER: Art = {
  d:
    closed(blob(50, 65, 17, 20)) +
    closed(blob(50, 36, 10.5, 10)) +
    pair(pts('50.8,28! 55,25.5 56,21 53.5,18.5! 53,23 50.8,25!')) +
    pair(limb('55,30 68,15 67,3.5', 4, 2)) +
    pair(limb('58,33 83,22 96,34', 4, 2)) +
    pair(limb('58,39 84,47 95,64', 4, 2)) +
    pair(limb('55,43 81,62 78,95', 4, 2)),
  lines: line('50,50 50,80') + lines('44,58 50,62') + lines('43,67 50,71'),
}

function scorpion(): Art {
  const tail: [number, number, number][] = [[50, 60, 5.4], [50, 69, 5], [51, 77.5, 4.8], [55, 85, 4.6], [62, 90.5, 4.5], [70.5, 91.5, 4.4], [78.5, 88, 4.3], [84, 81.5, 4.2]]
  return {
    d:
      whole('50,24 56,25 60,29 61.5,36 61,44 59,51 55,57 50,60') +
      // the arms and their pincers
      pair(limb('56,28 71,27 80,21', 5)) +
      pair(pts('89,16 89,9 85,4.5 79,2.5! 83,7.5 82.5,11.5 80,13.5! 77,9 74,3.5! 73,9 73.5,15 76,21! 82,24 87,22')) +
      // legs
      pair(limb('60,36 71,34.5 77,39', 3.2, 1.8)) +
      pair(limb('61,42 72,42.5 78,48', 3.2, 1.8)) +
      pair(limb('60,48 70,51 75,57', 3.2, 1.8)) +
      pair(limb('58,53.5 66,59 69,65', 3.2, 1.8)) +
      // the tail, a string of beads, and the sting
      tail.map(([x, y, r]) => disc(x, y, r)).join('') +
      disc(86.5, 72.5, 5) +
      shape('84,69! 84.5,64 82,60! 87,63 89.5,69!'),
    lines: line('40,33 50,35 60,33') + line('39,40 50,42 61,40') + line('40,47 50,49 60,47') + line('43,54 50,55.5 57,54'),
  }
}

export const HEADS: Charge[] = [
  {
    id: 'wolf-head', word: 'wolf’s head erased', plural: 'wolves’ heads erased', plain: 'Wolf’s head', group: 'beasts', family: 'dog', faces: true,
    art: WOLF_HEAD,
  },
  {
    id: 'boar-head', word: 'boar’s head erased', plural: 'boars’ heads erased', plain: 'Boar’s head', group: 'beasts', family: 'boar', also: 'pig hog', faces: true,
    art: BOAR_HEAD,
  },
  {
    id: 'lion-face', word: 'lion’s face', plural: 'lions’ faces', plain: 'Lion’s face', group: 'beasts', family: 'cat', also: 'leopard head',
    art: lionFace(),
  },
  {
    id: 'horse-head', word: 'horse’s head erased', plural: 'horses’ heads erased', plain: 'Horse’s head', group: 'beasts', family: 'horse', also: 'knight chess', faces: true,
    art: HORSE_HEAD,
  },
  {
    id: 'bee', word: 'bee', plural: 'bees', plain: 'Bee', group: 'small', also: 'hive honey wasp insect bug',
    art: BEE,
  },
  {
    id: 'butterfly', word: 'butterfly', plural: 'butterflies', plain: 'Butterfly', group: 'small', also: 'moth insect bug',
    art: BUTTERFLY,
  },
  {
    id: 'spider', word: 'spider', plural: 'spiders', plain: 'Spider', group: 'small', also: 'web bug',
    art: SPIDER,
  },
  {
    id: 'scorpion', word: 'scorpion', plural: 'scorpions', plain: 'Scorpion', group: 'small', also: 'sting bug',
    art: scorpion(),
  },
]
