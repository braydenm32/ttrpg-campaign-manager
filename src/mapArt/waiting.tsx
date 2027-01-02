/**
 * What has just been drawn on a big map, shown lightly until the map itself is drawn with it: a stroke of
 * the brush used to vanish as the finger was lifted and come back a few seconds later.
 */
import { memo, type ReactNode } from 'react'
import { groundColour } from './ground'
import { riverWidth, streetWidth, tintOf } from './classic'
import { pathFor, type Drawing, type Point, type RoomStroke, type Shape } from '../mapDrawing'

type Line = Extract<Shape, { kind: 'line' }>
export interface NewMarks {
  land: NonNullable<Drawing['land']>
  ground: NonNullable<Drawing['ground']>
  rooms: RoomStroke[]
  lines: Line[]
}

/** The strokes, rooms and lines in `now` that `drawn` hasn't got; undefined when there are none. */
export function newMarks(drawn: Drawing, now: Drawing): NewMarks | undefined {
  if (drawn === now) return undefined
  const fresh = <T,>(was: T[] = [], is: T[] = []) => {
    if (was === is) return []
    const had = new Set(was)
    return is.filter((s) => !had.has(s))
  }
  const marks: NewMarks = {
    land: fresh(drawn.land, now.land),
    ground: fresh(drawn.ground, now.ground),
    rooms: fresh(drawn.rooms, now.rooms),
    lines: fresh(drawn.shapes, now.shapes).filter((s): s is Line => s.kind === 'line'),
  }
  const n = marks.land.length + marks.ground.length + marks.rooms.length + marks.lines.length
  // (a great many at once is another map: a version put back, or one from another device)
  return n && n < 40 ? marks : undefined
}

const path = (pts: Point[], shut?: boolean) => (pts.length > 1 ? `M${pts.map(([x, y]) => `${x} ${y}`).join(' L')}${shut ? ' Z' : ''}` : `M${pts[0][0]} ${pts[0][1]} l0.01 0`)

export const Waiting = memo(function Waiting({ marks, drawing, upp, room }: { marks: NewMarks; drawing: Drawing; upp: number; room: (r: RoomStroke) => ReactNode }) {
  const round = { fill: 'none', strokeLinecap: 'round', strokeLinejoin: 'round' } as const
  const landColour = (mode: string) => (mode === 'water' ? 'rgba(80,140,190,.45)' : 'color-mix(in srgb, var(--gm-mark) 45%, transparent)')
  return (
    <g className="waiting" pointerEvents="none">
      {marks.land.map((s) => s.points.length > 0 && <path key={s.id} d={path(s.points, s.fill)} {...round} {...(s.fill ? { fill: landColour(s.mode) } : { stroke: landColour(s.mode), strokeWidth: s.size })} />)}
      {marks.ground.map((s) => s.points.length > 0 && <path key={s.id} d={path(s.points)} {...round} stroke={groundColour(s.ground, tintOf(drawing))} strokeOpacity={0.6} strokeWidth={s.size} />)}
      {marks.rooms.map((r) => r.points.length > 0 && <g key={r.id}>{room(r)}</g>)}
      {marks.lines.map((s) => {
        const wide = s.style === 'street' ? streetWidth(s, drawing) : s.style === 'river' && drawing.scene === 'city' ? riverWidth(s, drawing) : 0
        return <path key={s.id} d={pathFor(s.points, false, s.smooth)} {...round} stroke={s.style === 'river' ? '#6fa3c4' : 'var(--gm-mark)'} {...(wide ? { strokeOpacity: 0.45, strokeWidth: wide } : { strokeWidth: 2 * upp })} />
      })}
    </g>
  )
})
