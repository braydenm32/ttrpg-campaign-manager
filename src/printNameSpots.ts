/**
 * Where the names on a printed map stand, so none is written over another (Cinderford's Ford Street was a
 * heap). On a screen the names that don't fit wait until the map is zoomed in (src/mapNames.tsx); paper
 * can't be zoomed, so every name is written: over its pin where there is room, else under it or beside it,
 * else a line or more away with a thin line back to its pin (`far`). In the picture's own units, y down.
 */
export interface NameToPlace {
  id: string
  name: string
  /** The pin, or the middle of a piece or region (`point` false: its name stands on the spot itself). */
  x: number
  y: number
  point: boolean
}
export interface NameSpot {
  x: number
  y: number
  far: boolean
}
interface Box {
  x0: number
  x1: number
  y0: number
  y1: number
}

const over = (a: Box, b: Box) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0))

/** `size`: the letters' height; `taken`: what is written already (realms' names); `painted`: the picture's own names, kept clear of where there is room; the spots are the middles of the names. */
export function nameSpots(names: NameToPlace[], size: number, paper: { width: number; height: number }, taken: Box[] = [], painted: Box[] = []): Map<string, NameSpot> {
  const spots = new Map<string, NameSpot>()
  const h = size * 1.15
  const gap = size * 0.55
  const dots = names.filter((n) => n.point).map((n) => ({ id: n.id, box: { x0: n.x - gap / 2, x1: n.x + gap / 2, y0: n.y - gap / 2, y1: n.y + gap / 2 } }))
  const placed = [...taken]
  for (const n of names) {
    // (a little wide on purpose: a name has a pale edge, and two that touch read as one)
    const w = n.name.length * size * 0.52 + size * 0.6
    const up = gap + h / 2
    const side = gap + w / 2
    const tries: [number, number, boolean][] = n.point ? [[0, -up, false], [0, up, false], [side, 0, false], [-side, 0, false]] : [[0, 0, false]]
    for (let row = n.point ? 0 : 1; row <= 7; row++)
      for (const dy of n.point ? [-up - row * h, up + row * h] : [-row * h, row * h])
        for (const dx of [0, w * 0.3, -w * 0.3, w * 0.55, -w * 0.55]) if (row || dx) tries.push([dx, dy, n.point && (row > 0 || Math.abs(dx) > w / 2)])
    let best: { box: Box; spot: NameSpot; cost: number } | undefined
    for (const [i, [dx, dy, far]] of tries.entries()) {
      const x = n.x + dx
      const y = n.y + dy
      const box = { x0: x - w / 2, x1: x + w / 2, y0: y - h / 2, y1: y + h / 2 }
      const off = box.x0 < 0 || box.y0 < 0 || box.x1 > paper.width || box.y1 > paper.height
      const onNames = placed.reduce((sum, b) => sum + over(box, b), 0)
      const onDots = dots.reduce((sum, d) => sum + (d.id === n.id ? 0 : over(box, d.box)), 0)
      // Near is better than far, but never worth an overlap, and still less a name cut by the paper's edge.
      const cost = (off ? 5000 : 0) + (onNames ? 1000 + onNames / (h * h) : 0) + (onDots ? 6 : 0) + (painted.some((b) => over(box, b) > 0) ? 4 : 0) + i / 4
      if (!best || cost < best.cost) best = { box, spot: { x, y, far }, cost }
    }
    placed.push(best!.box)
    spots.set(n.id, best!.spot)
  }
  return spots
}
