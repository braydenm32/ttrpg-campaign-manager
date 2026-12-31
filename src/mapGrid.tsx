import { useMemo } from 'react'
import { SVGOverlay } from 'react-leaflet'
import { db, type MapGrid, type WorldMap } from './db'
import { Help } from './help'
import { toast } from './undo'
import { forDevice } from './onPhone'

/**
 * Squares on an uploaded battle map (Mithos's "grid alignment"): how wide a square is and where the
 * lines start, set in Map settings › Squares or brought in with a .dd2vtt file. The ruler counts
 * squares (5 ft each), spell shapes snap to them, and the lines can be drawn over the picture for
 * everyone. Maps drawn in the app's builder have squares of their own and don't use this.
 */

/** Square sizes battle-map makers use, tried first when guessing (a picture they made divides evenly). */
const COMMON = [70, 100, 140, 128, 256, 200, 72, 64, 50, 150, 300, 120, 96, 60]

/** A first guess at a picture's squares: a common size that divides it evenly, else 25 across. No lines: most pictures have their own, and players would see these too (MAPSBUILD-28). */
export function guessGrid(width: number, height: number): MapGrid {
  const s = COMMON.find((s) => width % s === 0 && height % s === 0 && width / s >= 6 && width / s <= 80)
  return { size: s ?? Math.round((width / 25) * 100) / 100, x: 0, y: 0, lines: false }
}

/** Where a point on the map (Leaflet's [y up from the bottom, x]) is in the picture: [x, y down from the top]. */
export const toPicture = ([lat, lng]: [number, number], height: number): [number, number] => [lng, height - lat]

/** The square a point is in, as its middle, in map points (kept in mapSquares.ts, which has no map engine). */
export { squareMiddle } from './mapSquares'

/** The nearest corner where lines cross, in map points. */
export function squareCorner(grid: MapGrid, height: number, at: [number, number]): [number, number] {
  const [x, y] = toPicture(at, height)
  const cx = grid.x + Math.round((x - grid.x) / grid.size) * grid.size
  const cy = grid.y + Math.round((y - grid.y) / grid.size) * grid.size
  return [height - cy, cx]
}

/** The squares as one SVG path in picture pixels (none when they'd be too small to see). */
export function gridPath(grid: MapGrid, width: number, height: number) {
  const { size } = grid
  if (!(size > 2) || width / size > 400 || height / size > 400) return ''
  const parts: string[] = []
  const first = (o: number) => ((o % size) + size) % size
  for (let x = first(grid.x); x <= width; x += size) parts.push(`M${x.toFixed(1)} 0V${height}`)
  for (let y = first(grid.y); y <= height; y += size) parts.push(`M0 ${y.toFixed(1)}H${width}`)
  return parts.join('')
}

/** The lines, drawn over the picture (under the fog, so a player's covered parts stay plain black). */
export function GridLines({ grid, width, height, faint }: { grid: MapGrid; width: number; height: number; /** Only while the GM lines them up (Map settings open): not part of the map. */ faint?: boolean }) {
  const d = useMemo(() => gridPath(grid, width, height), [grid, width, height])
  if (!d) return null
  return (
    <SVGOverlay
      bounds={[
        [0, 0],
        [height, width],
      ]}
      attributes={{ viewBox: `0 0 ${width} ${height}`, preserveAspectRatio: 'none', class: faint ? 'grid-lines lining-up' : 'grid-lines', 'aria-hidden': 'true' }}
      interactive={false}
    >
      <path d={d} />
    </SVGOverlay>
  )
}

/** Map settings › Squares: on or off, how many across, mark one on the map, nudge them into line, show the lines. */
export function SquaresSetting({ map, onMark }: { map: WorldMap; onMark: () => void }) {
  const g = map.grid
  const set = (grid: MapGrid | undefined) => db.maps.update(map.id, { grid })
  // From what is saved, so the arrows pressed quickly each count.
  const change = (patch: Partial<MapGrid> | ((now: MapGrid) => Partial<MapGrid>)) =>
    db.maps
      .where('id')
      .equals(map.id)
      .modify((m) => {
        if (m.grid) m.grid = { ...m.grid, ...(typeof patch === 'function' ? patch(m.grid) : patch) }
      })
  const across = g ? Math.round((map.width / g.size) * 100) / 100 : 0
  const wrap = (n: number, size: number) => ((n % size) + size) % size
  return (
    <div className="label squares-setting">
      <label className="inline-check">
        <input
          type="checkbox"
          checked={!!g}
          onChange={async (e) => {
            if (e.target.checked) return set(guessGrid(map.width, map.height))
            const was = g
            await set(undefined)
            toast('Squares taken off this map.', () => set(was))
          }}
        />{' '}
        Squares (a battle map) <Help topic="mapSquares" />
      </label>
      {!g ? (
        <small className="muted">Tick it for a battle map: the ruler counts 5 ft squares, and spell shapes and combatants snap to them.</small>
      ) : (
        <>
          <span className="row wrap">
            <span className="small" title="Count the squares drawn along the top edge of the picture">
              Squares across (count them along the top)
            </span>
            <input
              key={g.size}
              className="hp-input"
              type="number"
              min={1}
              step="any"
              defaultValue={across}
              aria-label="Squares across"
              onBlur={(e) => {
                const n = Number(e.target.value)
                if (n >= 1 && n <= 400 && Math.abs(n - across) > 0.005) void change({ size: map.width / n })
              }}
              onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
            />
            <button type="button" className="small" onClick={onMark} title={forDevice('Click two opposite corners of one square on the map')}>
              Mark one square
            </button>
          </span>
          <span className="row wrap squares-nudge" role="group" aria-label="Line the squares up">
            <span className="small">Line them up</span>
            <button type="button" className="small" onClick={() => change((now) => ({ size: Math.max(3, now.size - 0.5) }))} title="Squares a little smaller" aria-label="Smaller squares">
              −
            </button>
            <button type="button" className="small" onClick={() => change((now) => ({ size: now.size + 0.5 }))} title="Squares a little bigger" aria-label="Bigger squares">
              +
            </button>
            <button type="button" className="small" onClick={() => change((now) => ({ x: wrap(now.x - 1, now.size) }))} aria-label="Move the lines left">
              ←
            </button>
            <button type="button" className="small" onClick={() => change((now) => ({ x: wrap(now.x + 1, now.size) }))} aria-label="Move the lines right">
              →
            </button>
            <button type="button" className="small" onClick={() => change((now) => ({ y: wrap(now.y - 1, now.size) }))} aria-label="Move the lines up">
              ↑
            </button>
            <button type="button" className="small" onClick={() => change((now) => ({ y: wrap(now.y + 1, now.size) }))} aria-label="Move the lines down">
              ↓
            </button>
          </span>
          <label className="inline-check small">
            <input type="checkbox" checked={g.lines} onChange={(e) => change({ lines: e.target.checked })} /> Show the lines (players see them too)
          </label>
          {!g.lines && <small className="muted">You see them faintly while Map settings is open, to line them up. Nobody else does.</small>}
          <span className="row wrap">
            <span className="small">Each square is</span>
            <input
              key={`ft${g.feet ?? 5}`}
              className="hp-input"
              type="number"
              min={1}
              step="any"
              defaultValue={g.feet ?? 5}
              aria-label="Feet a square"
              onBlur={(e) => {
                const n = Number(e.target.value)
                if (n > 0 && n !== (g.feet ?? 5)) void change({ feet: n === 5 ? undefined : n })
              }}
            />
            <span className="small">ft</span>
          </span>
        </>
      )}
    </div>
  )
}
