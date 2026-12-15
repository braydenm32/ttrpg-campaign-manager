/** The charges that are plain geometry, worked out by sums: discs, diamonds, stars, the sun and moon. */
import type { Charge } from './types'

const r1 = (n: number) => Math.round(n * 10) / 10
const at = (r: number, deg: number): [number, number] => [r1(50 + r * Math.sin((deg * Math.PI) / 180)), r1(50 - r * Math.cos((deg * Math.PI) / 180))]
const poly = (pts: [number, number][]) => `M${pts.map((p) => p.join(',')).join('L')}Z`
/** A star: points at the top first, clockwise. */
const star = (points: number, outer: number, inner: number) => poly(Array.from({ length: points * 2 }, (_, i) => at(i % 2 ? inner : outer, (i * 180) / points)))
const disc = (r: number) => `M50,${50 - r}A${r},${r} 0 1,1 49.99,${50 - r}Z`
/** A disc drawn the other way round, which cuts a hole. */
const hole = (r: number) => `M50,${50 - r}A${r},${r} 0 1,0 50.01,${50 - r}Z`

/** Six wavy rays. */
function estoile(): string {
  let d = ''
  for (let k = 0; k < 6; k++) {
    const a = k * 60
    const [x0, y0] = at(13, a - 30)
    const [x1, y1] = at(13, a + 30)
    const [tx, ty] = at(47, a)
    const [c1x, c1y] = at(26, a - 26)
    const [c2x, c2y] = at(34, a + 12)
    const [c3x, c3y] = at(34, a + 24)
    const [c4x, c4y] = at(24, a + 2)
    d += `${k ? 'L' : 'M'}${x0},${y0}C${c1x},${c1y} ${c2x},${c2y} ${tx},${ty}C${c3x},${c3y} ${c4x},${c4y} ${x1},${y1}`
  }
  return `${d}Z`
}

/** A cross with arms that widen to their ends. */
function formy(): string {
  const arm: [number, number][] = [[-7, -9], [-24, -45], [24, -45], [7, -9]]
  const pts: [number, number][] = []
  for (let k = 0; k < 4; k++) {
    const cos = [1, 0, -1, 0][k]
    const sin = [0, 1, 0, -1][k]
    for (const [x, y] of arm) pts.push([r1(50 + x * cos - y * sin), r1(50 + x * sin + y * cos)])
  }
  return poly(pts)
}

export const SHAPES: Charge[] = [
  { id: 'roundel', word: 'roundel', plural: 'roundels', plain: 'Disc', group: 'shapes', family: 'round', art: { d: disc(44) }, also: 'circle ball coin bezant plate' },
  { id: 'annulet', word: 'annulet', plural: 'annulets', plain: 'Ring', group: 'shapes', family: 'round', art: { d: disc(44) + hole(30) }, also: 'circle hoop' },
  { id: 'lozenge', word: 'lozenge', plural: 'lozenges', plain: 'Diamond', group: 'shapes', family: 'lozenge', art: { d: 'M50,3L85,50L50,97L15,50Z' } },
  { id: 'mascle', word: 'mascle', plural: 'mascles', plain: 'Hollow diamond', group: 'shapes', family: 'lozenge', art: { d: 'M50,3L85,50L50,97L15,50ZM50,25L31.5,50L50,75L68.5,50Z' } },
  { id: 'billet', word: 'billet', plural: 'billets', plain: 'Upright block', group: 'shapes', art: { d: 'M31,7H69V93H31Z' }, also: 'brick rectangle' },
  { id: 'delf', word: 'delf', plural: 'delfs', plain: 'Square', group: 'shapes', art: { d: 'M13,13H87V87H13Z' } },
  { id: 'cross-couped', word: 'cross couped', plural: 'crosses couped', plain: 'Short cross', group: 'shapes', family: 'cross', art: { d: 'M37,5H63V37H95V63H63V95H37V63H5V37H37Z' }, also: 'plus' },
  { id: 'cross-formy', word: 'cross formy', plural: 'crosses formy', plain: 'Flared cross', group: 'shapes', family: 'cross', art: { d: formy() }, also: 'pattee templar' },
  { id: 'goutte', word: 'goutte', plural: 'gouttes', plain: 'Drop', group: 'shapes', art: { d: 'M50,3C54,30 77,47 77,68A27,27 0 1,1 23,68C23,47 46,30 50,3Z' }, also: 'tear blood rain' },
  { id: 'heart', word: 'heart', plural: 'hearts', plain: 'Heart', group: 'shapes', art: { d: 'M50,94C20,68 5,50 5,31A22.6,22.6 0 0,1 50,26A22.6,22.6 0 0,1 95,31C95,50 80,68 50,94Z' } },
  { id: 'escutcheon', word: 'escutcheon', plural: 'escutcheons', plain: 'Small shield', group: 'shapes', art: { d: 'M13,7H87V44C87,72 68,88 50,96C32,88 13,72 13,44Z' } },
  { id: 'mullet', word: 'mullet', plural: 'mullets', plain: 'Star', group: 'sky', family: 'star', art: { d: star(5, 47, 18.5) }, also: 'five points' },
  { id: 'mullet-six', word: 'mullet of six points', plural: 'mullets of six points', plain: 'Six-pointed star', group: 'sky', family: 'star', art: { d: star(6, 47, 25) } },
  { id: 'estoile', word: 'estoile', plural: 'estoiles', plain: 'Wavy star', group: 'sky', family: 'star', art: { d: estoile() } },
  { id: 'sun', word: 'sun', plural: 'suns', plain: 'Sun', group: 'sky', family: 'star', art: { d: star(16, 47, 29) + disc(25), lines: disc(25) } },
  { id: 'crescent', word: 'crescent', plural: 'crescents', plain: 'Crescent moon', group: 'sky', art: { d: 'M8.7,35A44,44 0 1,0 91.3,35A41.6,41.6 0 0,1 8.7,35Z' } },
]
