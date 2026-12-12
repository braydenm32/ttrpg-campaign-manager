import L from 'leaflet'
import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { Marker, Pane, Polyline, useMap, useMapEvents } from 'react-leaflet'
import { putStroke, sendRuler, sendStroke, wipeStrokes } from './cloud/table'
import { newId } from './db'
import {
  insidePicture,
  RULER_AGAIN,
  rulerChip,
  rulersUp,
  SEND_EVERY,
  setRulerShared,
  stillUp,
  strokeOpacity,
  thin,
  type DrawWay,
  type MarkBy,
  type Pen,
  type Point,
  type Ruler,
  type Stroke,
} from './tableMarks'

/**
 * Drawing on the map being shown and the ruler everyone sees, on screen (the sums and the rules are in
 * src/tableMarks.ts, how they travel in src/cloud/table.ts). Every map screen that shows the map draws
 * them the same way with DrawingsLayer: the GM's map, a player's full-screen map, the TV, the table
 * screen and the GM's preview. They lie over the picture and the fog, under the pins and tokens, and
 * never catch a touch, so a token can always be dragged through them. DrawCatcher turns a drag on the
 * map into a line or a ruler (the phone's Draw and Ruler, the GM's Draw), with no pan and no token
 * moved; two fingers still pinch and move the map.
 */

const HEX = /^#[0-9a-f]{6}$/i
const colourOf = (c: string) => (HEX.test(c) ? c : '#d9ad55')
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

/** How each mark looks and what a ruler says, as this device works them out (lookOf, rulerWords). */
export interface MarksLook {
  look: (m: MarkBy) => { colour: string; name: string }
  words: (points: readonly Point[]) => string | undefined
}

/** A line's width on screen, in pixels, and the arrow head's length. */
const WIDTH = 4
const HEAD = 16

/** The two sides of an arrow's head, in map points, `len` long at the end of the line. */
function headOf(points: readonly Point[], len: number): Point[] | undefined {
  if (points.length < 2) return undefined
  const [y1, x1] = points[points.length - 1]
  // (the way it points: from the point before the end, or the start for a straight arrow)
  const [y0, x0] = points[points.length - 2]
  const a = Math.atan2(y1 - y0, x1 - x0)
  if (!Number.isFinite(a) || (y1 === y0 && x1 === x0)) return undefined
  const side = (t: number): Point => [y1 - len * Math.sin(a + t), x1 - len * Math.cos(a + t)]
  return [side(0.45), [y1, x1], side(-0.45)]
}

/**
 * The lines and rulers on one map, drawn: each in the colour this device works out for whoever made it,
 * a pointer's line fading once finished, a ruler dashed with a chip by its end ("Bram · 30 ft"; none
 * on a map that can't be measured). `skipRulerOf` leaves out one person's ruler (the GM's own map draws
 * the GM's ruler itself).
 */
export function DrawingsLayer({ lines, rulers, size, look, words, skipRulerOf }: { lines: readonly Stroke[]; rulers: readonly Ruler[]; size: Point; skipRulerOf?: MarkBy } & MarksLook) {
  const map = useMap()
  const [zoom, setZoom] = useState(() => map.getZoom())
  useMapEvents({ zoomend: () => setZoom(map.getZoom()) })
  // A pointer's line fades over its last second (the screen is redrawn often while one does), and a
  // ruler or a line whose sender went quiet goes (looked at every second).
  const [now, setNow] = useState(() => Date.now())
  const fading = lines.some((s) => s.pen === 'pointer' && s.done)
  const waiting = rulers.length > 0 || lines.some((s) => !s.done)
  useEffect(() => {
    if (!fading && !waiting) return
    const t = setInterval(() => setNow(Date.now()), fading ? 100 : 1000)
    return () => clearInterval(t)
  }, [fading, waiting])
  const per = 1 / Math.pow(2, zoom)
  const up = stillUp([...lines], now)
  const shownRulers = rulersUp(rulers, now).filter((r) => !skipRulerOf || (skipRulerOf.gm ? !r.gm : r.uid !== skipRulerOf.uid))
  return (
    <>
      <Pane name="table-drawings" style={{ zIndex: 450, pointerEvents: 'none' }}>
        {up.map((s) => {
          const opacity = strokeOpacity(s, now)
          if (opacity <= 0) return null
          const pts = insidePicture(s.points, size)
          const colour = colourOf(look(s).colour)
          const style = { color: colour, weight: WIDTH, opacity, lineCap: 'round' as const, lineJoin: 'round' as const }
          const head = s.way === 'arrow' ? headOf(pts, HEAD * per) : undefined
          return (
            <Fragment key={s.id}>
              <Polyline positions={pts} interactive={false} pathOptions={style} className={`table-line ${s.pen}`} />
              {head && <Polyline positions={head} interactive={false} pathOptions={style} className="table-line head" />}
            </Fragment>
          )
        })}
        {shownRulers.map((r) => {
          const pts = insidePicture(r.points, size)
          return <Polyline key={`r:${r.gm ? 'gm' : r.uid}`} positions={pts} interactive={false} pathOptions={{ color: colourOf(look(r).colour), weight: 3, dashArray: '10 8', lineCap: 'round' }} className="table-ruler" />
        })}
      </Pane>
      {shownRulers.map((r) => {
        const pts = insidePicture(r.points, size)
        const { colour, name } = look(r)
        const chip = rulerChip(name, words(pts))
        if (!chip) return null
        const icon = L.divIcon({ className: 'ruler-chip-at', html: `<span class="ruler-chip" style="--c:${colourOf(colour)}">${esc(chip)}</span>`, iconSize: [0, 0] })
        return <Marker key={`c:${r.gm ? 'gm' : r.uid}`} position={pts[pts.length - 1]} icon={icon} interactive={false} keyboard={false} zIndexOffset={2000} />
      })}
    </>
  )
}

/** What a drag on the map does while a tool is on: draws a line or a ruler, or (a tap) puts a ping down. */
export interface CatchDrag {
  start: (at: Point) => void
  move: (at: Point) => void
  end: () => void
  /** A second finger came down (a pinch): what was begun is let go. */
  cancel: () => void
}

/**
 * Turns a drag on the map into a line or a ruler: the map doesn't pan meanwhile and no token moves
 * (a touch on one starts the line), while two fingers still pinch and move the map. Only one finger
 * (or the mouse's main button) draws; a second one cancels what it began. Off: the map is as it was.
 */
export function DrawCatcher({ on, drag }: { on: boolean; drag: CatchDrag }) {
  const map = useMap()
  const now = useRef(drag)
  useEffect(() => {
    now.current = drag
  })
  useEffect(() => {
    if (!on) return
    const box = map.getContainer()
    const dragging = map.dragging.enabled()
    map.dragging.disable()
    box.classList.add('drawing-on')
    const down = new Set<number>()
    let mine: number | undefined
    const at = (e: PointerEvent): Point => {
      const ll = map.mouseEventToLatLng(e)
      return [ll.lat, ll.lng]
    }
    const onDown = (e: PointerEvent) => {
      // (the zoom buttons and anything else on the map's edge stay buttons)
      if ((e.target as Element | null)?.closest?.('.leaflet-control')) return
      if (e.pointerType === 'mouse' && e.button !== 0) return
      down.add(e.pointerId)
      if (down.size > 1) {
        if (mine !== undefined) now.current.cancel()
        mine = undefined
        return
      }
      mine = e.pointerId
      e.preventDefault()
      e.stopPropagation()
      try {
        box.setPointerCapture(e.pointerId)
      } catch {
        // (a pointer that is already gone)
      }
      now.current.start(at(e))
    }
    const onMove = (e: PointerEvent) => {
      if (e.pointerId !== mine) return
      e.preventDefault()
      now.current.move(at(e))
    }
    const onUp = (e: PointerEvent) => {
      down.delete(e.pointerId)
      if (e.pointerId !== mine) return
      mine = undefined
      if (e.type === 'pointercancel') now.current.cancel()
      else now.current.end()
    }
    box.addEventListener('pointerdown', onDown, true)
    box.addEventListener('pointermove', onMove)
    box.addEventListener('pointerup', onUp)
    box.addEventListener('pointercancel', onUp)
    return () => {
      box.removeEventListener('pointerdown', onDown, true)
      box.removeEventListener('pointermove', onMove)
      box.removeEventListener('pointerup', onUp)
      box.removeEventListener('pointercancel', onUp)
      box.classList.remove('drawing-on')
      if (mine !== undefined) now.current.cancel()
      if (dragging) map.dragging.enable()
    }
  }, [on, map])
  return null
}

/** Where a line or a ruler is drawn: the store it is kept in (marksKey), who draws, the GM's map id, the picture's size. */
export interface DrawPlace {
  key: string | undefined
  by: MarkBy
  mapId: string | undefined
  size: Point
}

/** How often a line being drawn is shown here (between the messages that send it, so it follows the finger smoothly). */
const SHOW_EVERY = 30

/**
 * A line being drawn: kept here as it grows, sent at most eight times a second as the whole line so far
 * (a long freehand line thinned evenly to 200 points; a straight line or an arrow its two ends), and once
 * more when it is finished. `done` hears each finished line's id (for Undo).
 */
export function useStrokeDrag(place: DrawPlace, pen: Pen, way: DrawWay, done?: (id: string) => void): CatchDrag {
  const cur = useRef<{ id: string; raw: Point[]; shown: number; sent: number; any: boolean; timer?: ReturnType<typeof setTimeout> }>(undefined)
  const keep = useRef({ place, pen, way, done })
  useEffect(() => {
    keep.current = { place, pen, way, done }
  })
  return useMemo(() => {
    const line = (raw: Point[]) => {
      const { place: p, pen: n, way: w } = keep.current
      const points = insidePicture(w === 'free' ? thin(raw) : [raw[0], raw[raw.length - 1]], p.size)
      return { id: cur.current!.id, mapId: p.mapId!, pen: n, way: w, points }
    }
    const send = (finished: boolean) => {
      const c = cur.current
      const p = keep.current.place
      if (!c || !p.key || !p.mapId || c.raw.length < 2) return
      clearTimeout(c.timer)
      c.timer = undefined
      c.sent = Date.now()
      c.any = true
      void sendStroke(p.key, p.by, { ...line(c.raw), ...(finished ? { done: true } : {}) })
    }
    return {
      start: (at) => {
        cur.current = { id: newId(), raw: [at], shown: 0, sent: 0, any: false }
      },
      move: (at) => {
        const c = cur.current
        const p = keep.current.place
        if (!c || !p.key || !p.mapId) return
        const last = c.raw[c.raw.length - 1]
        if (last && last[0] === at[0] && last[1] === at[1]) return
        c.raw.push(at)
        const t = Date.now()
        if (t - c.sent >= SEND_EVERY) send(false)
        else {
          if (t - c.shown >= SHOW_EVERY && c.raw.length >= 2) {
            c.shown = t
            putStroke(p.key, p.by, line(c.raw))
          }
          // (the last of a pause is sent too)
          c.timer ??= setTimeout(() => send(false), SEND_EVERY)
        }
      },
      end: () => {
        const c = cur.current
        if (!c) return
        send(true)
        cur.current = undefined
        if (c.raw.length >= 2) keep.current.done?.(c.id)
      },
      cancel: () => {
        const c = cur.current
        cur.current = undefined
        if (!c) return
        clearTimeout(c.timer)
        // (taken off here, and everywhere it was already sent: a pinch isn't a line)
        const p = keep.current.place
        if (p.key && c.any) void wipeStrokes(p.key, p.by, { ids: [c.id] })
      },
    }
  }, [])
}

/**
 * A ruler being dragged (the phone's Ruler: a straight line from where the finger went down): kept here
 * and, with `share` ("Everyone sees it"), sent at most eight times a second, said again every few seconds
 * while it is held still, and taken away everywhere when the finger lets go.
 */
export function useRulerDrag(place: DrawPlace, share: boolean): CatchDrag {
  const cur = useRef<{ from: Point; to: Point; sent: number; timer?: ReturnType<typeof setTimeout>; again?: ReturnType<typeof setInterval> }>(undefined)
  const keep = useRef({ place, share })
  useEffect(() => {
    keep.current = { place, share }
  })
  return useMemo(() => {
    const say = () => {
      const c = cur.current
      const { place: p, share: s } = keep.current
      if (!c || !p.key || !p.mapId) return
      clearTimeout(c.timer)
      c.timer = undefined
      c.sent = Date.now()
      void sendRuler(p.key, p.by, { mapId: p.mapId, points: insidePicture([c.from, c.to], p.size) }, s)
    }
    const stop = () => {
      const c = cur.current
      cur.current = undefined
      if (!c) return
      clearTimeout(c.timer)
      clearInterval(c.again)
      const { place: p, share: s } = keep.current
      if (p.key) void sendRuler(p.key, p.by, 'off', s)
    }
    return {
      start: (at) => {
        cur.current = { from: at, to: at, sent: 0 }
        cur.current.again = setInterval(say, RULER_AGAIN)
      },
      move: (at) => {
        const c = cur.current
        if (!c) return
        c.to = at
        if (Date.now() - c.sent >= SEND_EVERY) say()
        else c.timer ??= setTimeout(say, SEND_EVERY)
      },
      end: stop,
      cancel: stop,
    }
  }, [])
}

/** "Everyone sees it", in a ruler's own bar: this device's ruler shared or kept to itself (a setting of the device, on to begin with). */
export function ShareRulerSwitch({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      className="token-switch ruler-share"
      aria-checked={on}
      title="On: everyone looking at this map sees your ruler and how far, while you measure. Off: only you see it."
      onClick={() => {
        setRulerShared(!on)
        onChange(!on)
      }}
    >
      <span className="switch-knob" aria-hidden="true" />
      Everyone sees it
    </button>
  )
}

/** A tap on the map (the phone's Ping): where it landed. The map still moves with a drag. */
export function TapCatcher({ onTap }: { onTap: (at: Point) => void }) {
  useMapEvents({ click: (e) => onTap([e.latlng.lat, e.latlng.lng]) })
  return null
}
