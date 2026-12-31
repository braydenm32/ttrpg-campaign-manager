/**
 * Bending a line that is already drawn in the map builder (MAPSBUILD-33): with one line picked, a dot on
 * its bends to drag and a small dot between each two to add one. Nothing needs a drag: a dot clicked,
 * tapped or reached with Tab is the bend in hand, and the arrow keys, or the arrows in the strip over the
 * map, move it. The sums are in src/bendSums.ts.
 */
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Trash } from '@phosphor-icons/react'
import { canDrop, closeRing, dropBend, halfway, moveBend, openRing, shownBends } from './bendSums'
import { DrawBar } from './drawBar'
import { Ico } from './icons'
import { LINE_STYLES, pathFor, type Drawing, type Point, type Shape } from './mapDrawing'
import { onTouch } from './onPhone'

export type DrawnLine = Extract<Shape, { kind: 'line' }>

const ARROWS: Record<string, Point> = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }
/** One press of an arrow, in screen pixels (five times that with Shift), as for a pin on a map. */
const STEP = 10

/**
 * Everything about the line in hand. `change` keeps the new points: `key` when it is one of a run (an
 * arrow pressed again and again), which is then one step of Undo.
 */
export function useBending({ line, upp, toMap, change }: {
  /** The one line picked, if a line is what's picked. */
  line?: DrawnLine
  /** Map units to a screen pixel. */
  upp: number
  toMap: (e: { clientX: number; clientY: number }) => Point
  change: (id: string, points: Point[], key?: string) => void
}) {
  const [held, setHeld] = useState<{ line: string; i: number }>()
  const [drag, setDrag] = useState<{ i: number; to: Point }>()
  const start = useRef<{ i: number; id: number; at: Point; moved: boolean }>(undefined)
  const dots = useRef(new Map<number, SVGGElement>())
  const focusNext = useRef<number>(undefined)
  const touch = onTouch()
  const { pts, ring } = openRing(line?.points ?? [])
  const i = held && held.line === line?.id && held.i < pts.length ? held.i : undefined
  const shown = line ? shownBends(pts, ring, (touch ? 42 : 28) * upp, i) : []
  // the dot to go to once the line is drawn with it (one just added, or the neighbour of one taken out)
  useLayoutEffect(() => {
    if (focusNext.current === undefined) return
    dots.current.get(focusNext.current)?.focus({ preventScroll: true })
    focusNext.current = undefined
  })
  const hold = (k: number | undefined) => setHeld(k === undefined || !line ? undefined : { line: line.id, i: k })
  const move = (k: number, by: Point, far: boolean) => {
    if (!line) return
    const step = (far ? 5 : 1) * STEP * upp
    change(line.id, closeRing(moveBend(pts, ring, shown, k, [pts[k][0] + by[0] * step, pts[k][1] + by[1] * step]), ring), `bend:${line.id}:${k}`)
  }
  const drop = (k: number) => {
    if (!line || !canDrop(shown, ring)) return
    const next = dropBend(pts, ring, shown, k)
    // the bend before it is the one in hand now
    const at = shown.indexOf(k)
    const before = pts[shown[at > 0 ? at - 1 : at + 1]]
    const to = Math.max(0, next.indexOf(before))
    change(line.id, closeRing(next, ring))
    hold(to)
    focusNext.current = to
  }
  const add = (from: number, to: number) => {
    if (!line) return
    const { at, after } = halfway(pts, from, to, line.smooth ? { ring } : undefined)
    change(line.id, closeRing([...pts.slice(0, after + 1), at, ...pts.slice(after + 1)], ring))
    hold(after + 1)
    focusNext.current = after + 1
  }
  const press = (e: PointerEvent<SVGGElement>, k: number) => {
    if (e.button) return
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    start.current = { i: k, id: e.pointerId, at: [e.clientX, e.clientY], moved: false }
    hold(k)
  }
  const go = (e: PointerEvent<SVGGElement>) => {
    const s = start.current
    if (!s || s.id !== e.pointerId) return
    e.stopPropagation()
    if (!s.moved && Math.hypot(e.clientX - s.at[0], e.clientY - s.at[1]) < 4) return
    s.moved = true
    setDrag({ i: s.i, to: toMap(e) })
  }
  const letGo = (e: PointerEvent<SVGGElement>, keep: boolean) => {
    const s = start.current
    if (!s || s.id !== e.pointerId) return
    e.stopPropagation()
    start.current = undefined
    setDrag(undefined)
    if (line && keep && s.moved) change(line.id, closeRing(moveBend(pts, ring, shown, s.i, toMap(e)), ring))
  }
  /** Esc while a dot is dragged: it goes back where it was. */
  const dropDrag = () => {
    start.current = undefined
    setDrag(undefined)
  }
  return { line, pts, ring, shown, i, touch, drag, start, dots, hold, move, drop, add, press, go, letGo, dropDrag, upp }
}
type Bending = ReturnType<typeof useBending>

/** The dots, drawn in the builder's svg over the map. */
export function BendDots({ b }: { b: Bending }) {
  const { line, pts, ring, shown, touch, upp, drag } = b
  if (!line) return null
  const r = touch ? 22 : 13
  const now = drag ? moveBend(pts, ring, shown, drag.i, drag.to) : pts
  const spans = ring ? shown.length : shown.length - 1
  // room between two dots for a small one that doesn't lie on either
  const room = (touch ? 84 : 44) * upp
  const key = (e: KeyboardEvent<SVGGElement>, k: number) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return
    const by = ARROWS[e.key]
    if (by) b.move(k, by, e.shiftKey)
    else if (e.key === 'Delete' || e.key === 'Backspace') b.drop(k)
    else if (e.key === 'Escape' && drag) b.dropDrag()
    else if (e.key === 'Escape' && b.i !== undefined) {
      b.hold(undefined)
      e.currentTarget.blur()
    } else if (e.key === 'Enter' || e.key === ' ') b.hold(k)
    else return
    // (never on to the builder's own keys: Delete there takes the whole line away)
    e.preventDefault()
    e.stopPropagation()
    e.nativeEvent.stopImmediatePropagation()
  }
  return (
    <g className="bend-dots">
      {drag && <path d={pathFor(closeRing(now, ring), false, line.smooth)} fill="none" stroke="var(--pick)" strokeWidth={3 * upp} strokeDasharray={`${7 * upp} ${4 * upp}`} pointerEvents="none" />}
      {Array.from({ length: Math.max(0, spans) }, (_, n) => {
        const [from, to] = [shown[n], shown[(n + 1) % shown.length]]
        const { at } = halfway(now, from, to, line.smooth ? { ring } : undefined)
        if (drag || Math.min(Math.hypot(at[0] - now[from][0], at[1] - now[from][1]), Math.hypot(at[0] - now[to][0], at[1] - now[to][1])) * 2 < room) return null
        return (
          <g
            key={`add-${from}`}
            className="bend-dot add"
            role="button"
            tabIndex={0}
            aria-label={`Add a bend after bend ${n + 1}`}
            transform={`translate(${at[0]} ${at[1]}) scale(${upp})`}
            onPointerDown={(e) => e.stopPropagation()}
            onPointerUp={(e) => e.stopPropagation()}
            onClick={() => b.add(from, to)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' && e.key !== ' ') return
              e.preventDefault()
              e.stopPropagation()
              b.add(from, to)
            }}
          >
            <title>Add a bend here</title>
            <circle r={touch ? 20 : 11} fill="transparent" />
            <circle className="bend-halo" r={10} strokeWidth={5} />
            <circle className="bend-ring" r={10} strokeWidth={2.5} />
            <circle className="bend-face" r={4.5} strokeWidth={1.5} />
          </g>
        )
      })}
      {shown.map((k, n) => (
        <g
          key={`bend-${k}`}
          ref={(el) => {
            if (el) b.dots.current.set(k, el)
            else b.dots.current.delete(k)
          }}
          className={`bend-dot${b.i === k ? ' picked' : ''}`}
          role="button"
          tabIndex={0}
          aria-pressed={b.i === k}
          aria-label={`Bend ${n + 1} of ${shown.length}`}
          aria-description="The arrow keys move it; Delete takes it out"
          transform={`translate(${now[k][0]} ${now[k][1]}) scale(${upp})`}
          onPointerDown={(e) => b.press(e, k)}
          onPointerMove={b.go}
          onPointerUp={(e) => b.letGo(e, true)}
          onPointerCancel={(e) => b.letGo(e, false)}
          onFocus={() => b.hold(k)}
          onKeyDown={(e) => key(e, k)}
        >
          <title>{touch ? 'Drag this bend, or tap it and use the arrows' : 'Drag this bend, or use the arrow keys'}</title>
          <circle r={r} fill="transparent" />
          <circle className="bend-halo" r={12} strokeWidth={5} />
          <circle className="bend-ring" r={12} strokeWidth={2.5} />
          <circle className="bend-face" r={7} strokeWidth={2.5} />
        </g>
      ))}
    </g>
  )
}

const MOVES: { icon: typeof ArrowUp; label: string; by: Point }[] = [
  { icon: ArrowLeft, label: 'Move it left', by: ARROWS.ArrowLeft },
  { icon: ArrowUp, label: 'Move it up', by: ARROWS.ArrowUp },
  { icon: ArrowDown, label: 'Move it down', by: ARROWS.ArrowDown },
  { icon: ArrowRight, label: 'Move it right', by: ARROWS.ArrowRight },
]
/** The strip over the map for the bend in hand: which it is, arrows to move it, and taking it out. */
export function BendBar({ b }: { b: Bending }) {
  const { i, shown, ring } = b
  if (i === undefined || !shown.includes(i)) return null
  return (
    <DrawBar label="The bend in hand" words={`Bend ${shown.indexOf(i) + 1} of ${shown.length}`}>
      {MOVES.map((m) => (
        <button key={m.label} type="button" aria-label={m.label} title={m.label} onClick={(e) => b.move(i, m.by, e.shiftKey)}>
          <Ico as={m.icon} />
        </button>
      ))}
      {canDrop(shown, ring) && (
        <button type="button" onClick={() => b.drop(i)}>
          <Ico as={Trash} /> Take it out
        </button>
      )}
      <button type="button" onClick={() => b.hold(undefined)}>
        Done
      </button>
    </DrawBar>
  )
}

/** The lines on the map as a list, under Select: the way to pick one without the mouse, and to find one under other things. */
export function LinesList({ drawing, onPick, help }: { drawing: Drawing; onPick: (id: string) => void; help?: ReactNode }) {
  const off = (l: 'rivers' | 'paths') => !!drawing.hidden?.includes(l) || !!drawing.locked?.includes(l)
  const lines = drawing.shapes.filter((s): s is DrawnLine => s.kind === 'line' && s.points.length > 1 && !off(s.style === 'river' ? 'rivers' : 'paths'))
  if (!lines.length) return null
  const seen = new Map<string, number>()
  return (
    <div className="lines-list">
      <details>
        <summary>Lines to bend ({lines.length})</summary>
        <ul>
          {lines.map((l) => {
            const label = LINE_STYLES[l.style].label
            const n = (seen.get(label) ?? 0) + 1
            seen.set(label, n)
            return (
              <li key={l.id}>
                <button type="button" onClick={() => onPick(l.id)}>
                  {label} {n}
                </button>
              </li>
            )
          })}
        </ul>
      </details>
      {help}
    </div>
  )
}

/** Puts the focus on the first dot of a line picked from the list. */
export function useFirstDot(b: Bending) {
  const wanted = useRef<string>(undefined)
  useEffect(() => {
    if (!wanted.current || b.line?.id !== wanted.current) return
    wanted.current = undefined
    b.dots.current.get(b.shown[0])?.focus({ preventScroll: true })
  })
  return (id: string) => {
    wanted.current = id
  }
}
