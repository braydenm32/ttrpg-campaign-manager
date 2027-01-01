import type { Pin } from './db'
import { nameSpots } from './printNameSpots'
import { haloOf, isRealm, realmNameSpot, safeColour } from './mapLineKinds'

/**
 * The names a printed map writes over its picture (the owner's 17a): each realm's name as the map
 * and Export write it, and, with Names picked, each pin's and linked place's name by it, as the map
 * shows them with Names on. Only the pins handed in are named (the players' copy hands in only what
 * players get, under the names they have), and a name the picture writes itself is never written
 * again (`skip`). Nothing is kept.
 */
export function PrintedNames({
  pins,
  nameOf,
  skip,
  realmSkip,
  others,
  pinNames,
  width,
  height,
}: {
  pins: Pin[]
  nameOf: (p: Pin) => string
  /** A pin's or piece's name the picture already writes. */
  skip: (name: string) => boolean
  /** A realm's name the picture already writes. */
  realmSkip: (name: string) => boolean
  /** What a realm's name keeps clear of, besides the pins (the picture's own names: `paintedSpots`). */
  others: { at: [number, number]; name: string; box?: { x0: number; x1: number; y0: number; y1: number } }[]
  /** Names by the pins and places too, not only the realms'. */
  pinNames: boolean
  width: number
  height: number
}) {
  // the map's names are about 13 px on a screen showing the whole map about 900 px across
  const unit = Math.max(width, height) / 900
  const named = pins.filter((p) => !p.party && !p.token && p.kind !== 'line' && !!nameOf(p).trim())
  const spots = [...named.flatMap((p) => (p.position ? [{ at: p.position, name: nameOf(p) }] : [])), ...others]
  const y = (up: number) => Math.round((height - up) * 10) / 10
  const middle = (pts: [number, number][]): [number, number] => [pts.reduce((n, q) => n + q[0], 0) / pts.length, pts.reduce((n, q) => n + q[1], 0) / pts.length]
  const realms = named.flatMap((p) => {
    const name = nameOf(p).trim()
    if (!isRealm(p) || !p.points || realmSkip(name)) return []
    const at = realmNameSpot(p.points, name, spots, unit, p.straight)
    return at ? [{ p, name, at }] : []
  })
  // a name several linked pieces share (nine wards linked to one page) is left to the key, as the map leaves it to the zoom
  const shared = new Map<string, number>()
  for (const p of named) if (p.pieceId) shared.set(nameOf(p).trim(), (shared.get(nameOf(p).trim()) ?? 0) + 1)
  const places = pinNames
    ? named.flatMap((p) => {
        const name = nameOf(p).trim()
        if (isRealm(p) || skip(name) || (p.pieceId && (shared.get(name) ?? 0) > 1)) return []
        if (p.position) return [{ p, name, at: p.position, point: true }]
        // (a region's name keeps off the pins and theirs, as a realm's does; a linked piece's stays by its piece: MAPSBUILD-14)
        const clear = p.points && !p.pieceId ? realmNameSpot(p.points, name, spots, unit, p.straight) : undefined
        const onPaper = clear && clear[0] > 0 && clear[0] < height && clear[1] > 0 && clear[1] < width
        return p.points?.length ? [{ p, name, at: onPaper ? clear : middle(p.points), point: false }] : []
      })
    : []
  if (!realms.length && !places.length) return null
  const size = 13 * unit
  // (no name on top of another: src/printNameSpots.ts)
  const written = realms.map(({ name, at }) => {
    const half = (name.length * 17 * unit * 0.95) / 2
    return { x0: at[1] - half, x1: at[1] + half, y0: y(at[0]) - 10 * unit, y1: y(at[0]) + 10 * unit }
  })
  const spotOf = nameSpots(places.map(({ p, name, at, point }) => ({ id: p.id, name, x: at[1], y: y(at[0]), point })), size, { width, height }, written, others.flatMap((o) => (o.box ? [{ x0: o.box.x0, x1: o.box.x1, y0: y(o.box.y1), y1: y(o.box.y0) }] : [])))
  return (
    <svg className="print-map-names" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden>
      {realms.map(({ p, name, at }) => {
        const c = safeColour(p.color, '#e0b354')
        return (
          <text key={p.id} x={at[1]} y={y(at[0])} textAnchor="middle" dominantBaseline="middle" fill={c} stroke={haloOf(c)} strokeWidth={size / 7} strokeOpacity={0.7} paintOrder="stroke" style={{ font: `600 ${17 * unit}px var(--font-display)`, letterSpacing: `${0.28 * 17 * unit}px` }}>
            {name.toUpperCase()}
          </text>
        )
      })}
      {places.map(({ p, at, point }) => {
        const to = spotOf.get(p.id)!
        return (
          <g key={p.id}>
            {to.far && <line x1={at[1]} y1={y(at[0])} x2={to.x} y2={to.y} stroke="#2b2420" strokeWidth={unit} />}
            {point && <circle cx={at[1]} cy={y(at[0])} r={3.5 * unit} fill="#2b2420" stroke="#fbf7ee" strokeWidth={1.2 * unit} />}
          </g>
        )
      })}
      {places.map(({ p, name }) => {
        const to = spotOf.get(p.id)!
        return (
          <text key={p.id} x={to.x} y={to.y} textAnchor="middle" dominantBaseline="middle" fill="#2b2420" stroke="#fbf7ee" strokeWidth={size / 4} paintOrder="stroke" style={{ font: `600 ${size}px var(--font-book)` }}>
            {name}
          </text>
        )
      })}
    </svg>
  )
}
