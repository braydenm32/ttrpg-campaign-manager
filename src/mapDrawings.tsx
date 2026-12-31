import L from 'leaflet'
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Marker, Pane, Polyline, useMap, useMapEvents } from 'react-leaflet'
import { sendRuler, sendStroke, tidyMarks, useMarks, wipeStrokes, type MarkStore } from './cloud/table'
import { newId } from './db'
import {
  insidePicture,
  lookOf,
  marksOn,
  personOf,
  QUIET_FOR,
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
  type MarkToken,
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
 * map into a line or a ruler (the phone's Draw and Ruler, the GM's Draw), with no pan, no token moved and
 * no pin opened; two fingers still pinch and move the map.
 *
 * Only StoreDrawings (the layer) and the few buttons that count lines (useLineCounts) hear the drawings
 * store (useMarks in src/cloud/table.ts), so a line being drawn never redraws a whole map screen. The
 * line being drawn on this device is drawn by the catcher itself as the finger moves (Leaflet alone, no
 * React), and goes to the store only as often as it is sent (eight times a second); the layer leaves
 * that one line to the catcher until it is finished.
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
const lineStyle = (colour: string, opacity = 1) => ({ color: colourOf(colour), weight: WIDTH, opacity, lineCap: 'round' as const, lineJoin: 'round' as const })

/** The lines being drawn on this device right now, by id: the catcher draws each itself until it is finished. */
const drawingHere = new Set<string>()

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
 * that GM's ruler itself). It looks again only while something is still changing (a pointer's line
 * fading, a ruler up, a line whose sender may go quiet), and `tidy` lets go of what has gone.
 */
export function DrawingsLayer({ lines, rulers, size, look, words, skipRulerOf, tidy }: { lines: readonly Stroke[]; rulers: readonly Ruler[]; size: Point; skipRulerOf?: MarkBy; tidy?: () => void } & MarksLook) {
  const map = useMap()
  const [zoom, setZoom] = useState(() => map.getZoom())
  useMapEvents({ zoomend: () => setZoom(map.getZoom()) })
  // A pointer's line fades over its last second (looked at ten times a second while one is still
  // showing), and a ruler or a line whose sender went quiet goes (looked at every second while one is up).
  const [now, setNow] = useState(() => Date.now())
  const latest = useRef({ lines, rulers, tidy })
  useEffect(() => {
    latest.current = { lines, rulers, tidy }
  })
  const fading = lines.some((s) => s.pen === 'pointer' && s.done && strokeOpacity(s, now) > 0)
  const waiting = rulersUp(rulers, now).length > 0 || lines.some((s) => !s.done && now - s.time < QUIET_FOR)
  useEffect(() => {
    if (!fading && !waiting) return
    const t = setInterval(() => {
      const at = Date.now()
      setNow(at)
      // (what has gone is let go of in the store too, so nothing keeps this timer going)
      const l = latest.current
      if (l.tidy && (stillUp([...l.lines], at).length < l.lines.length || rulersUp(l.rulers, at).length < l.rulers.length)) l.tidy()
    }, fading ? 100 : 1000)
    return () => clearInterval(t)
  }, [fading, waiting])
  const per = 1 / Math.pow(2, zoom)
  const up = stillUp([...lines], now).filter((s) => !drawingHere.has(s.id))
  const skip = skipRulerOf && personOf(skipRulerOf)
  const shownRulers = rulersUp(rulers, now).filter((r) => personOf(r) !== skip)
  return (
    <>
      <Pane name="table-drawings" style={{ zIndex: 450, pointerEvents: 'none' }}>
        {up.map((s) => {
          const opacity = strokeOpacity(s, now)
          if (opacity <= 0) return null
          const pts = insidePicture(s.points, size)
          const style = lineStyle(look(s).colour, opacity)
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
          return <Polyline key={`r:${personOf(r)}`} positions={pts} interactive={false} pathOptions={{ color: colourOf(look(r).colour), weight: 3, dashArray: '10 8', lineCap: 'round' }} className="table-ruler" />
        })}
      </Pane>
      {/* (over the tokens' names too, which have a pane of their own at 640) */}
      <Pane name="ruler-chips" style={{ zIndex: 645, pointerEvents: 'none' }}>
      {shownRulers.map((r) => {
        const pts = insidePicture(r.points, size)
        const { colour, name } = look(r)
        const chip = rulerChip(name, words(pts))
        if (!chip) return null
        const end = map.latLngToContainerPoint(pts[pts.length - 1])
        const width = map.getSize().x
        const left = end.x > width / 2 && end.x > width - 280
        const icon = L.divIcon({ className: 'ruler-chip-at', html: `<span class="ruler-chip${left ? ' left' : ''}" style="--c:${colourOf(colour)}">${esc(chip)}</span>`, iconSize: [0, 0] })
        return <Marker key={`c:${personOf(r)}`} position={pts[pts.length - 1]} icon={icon} interactive={false} keyboard={false} zIndexOffset={2000} pane="ruler-chips" />
      })}
      </Pane>
    </>
  )
}

/** Which drawings a map screen draws, from which store (StoreDrawings). */
export interface DrawnOn {
  /** The store's key: marksKey on the GM's map and a player's, windowsKey on the table screen. */
  source: string
  /** The GM's map id. */
  mapId: string
  /** "Players can draw" off: players' lines and rulers are left off (a player's own ruler stays on their own screen: `me`). */
  noDraw?: boolean
  me?: string
  /** The tokens on the map, for a player's colour and name (lookOf). */
  tokens: readonly MarkToken[]
  /** What a ruler says (rulerWords for this map). */
  words: (points: readonly Point[]) => string | undefined
  skipRulerOf?: MarkBy
}

/**
 * The drawings layer as every map screen has it: it alone hears the drawings store (useMarks), so a
 * line being drawn redraws only this, never the map screen around it.
 */
export function StoreDrawings({ source, mapId, noDraw, me, tokens, words, skipRulerOf, size }: DrawnOn & { size: Point }) {
  const { drawings, rulers, people } = useMarks(source, (m: MarkStore) => m)
  const look = useCallback((m: MarkBy) => lookOf(m, tokens, people), [tokens, people])
  const tidy = useCallback(() => tidyMarks(source), [source])
  const lines = useMemo(() => marksOn(drawings, mapId, noDraw), [drawings, mapId, noDraw])
  // (with drawing off, a player still sees their own ruler: nobody else does)
  const shown = useMemo(() => (noDraw && me ? rulers.filter((r) => r.mapId === mapId && ((r.gm && !r.table) || (!r.table && r.uid === me))) : marksOn(rulers, mapId, noDraw)), [rulers, mapId, noDraw, me])
  return <DrawingsLayer lines={lines} rulers={shown} size={size} look={look} words={words} skipRulerOf={skipRulerOf} tidy={tidy} />
}

/**
 * How many lines there are on a map, for the buttons that need it (Undo, Wipe mine, Wipe drawings):
 * each a plain value, so these buttons are drawn again only when one changes, not with every line.
 */
export function useLineCounts(source: string | undefined, mapId: string | undefined, by: MarkBy) {
  const who = personOf(by)
  const mineOn = (x: Stroke) => x.mapId === mapId && personOf(x) === who
  const lastMarker = useMarks(source, (m) => (mapId ? m.drawings.findLast((x) => mineOn(x) && x.pen === 'marker')?.id : undefined))
  const mine = useMarks(source, (m) => !!mapId && m.drawings.some(mineOn))
  const any = useMarks(source, (m) => !!mapId && m.drawings.some((x) => x.mapId === mapId))
  return { lastMarker, mine, any }
}

/** What a drag on the map does while a tool is on: draws a line or a ruler, or (a tap) puts a ping down. */
export interface CatchDrag {
  start: (at: Point) => void
  move: (at: Point) => void
  end: () => void
  /** A second finger came down (a pinch): what was begun is let go. */
  cancel: () => void
  /** A line being drawn: as it is now (its id, its points kept inside the picture, its way), for the catcher to draw itself. */
  preview?: () => { id: string; points: Point[]; way: DrawWay; pen: Pen } | undefined
}

/**
 * Turns a drag on the map into a line or a ruler: the map doesn't pan meanwhile, no token moves and no
 * pin opens (a touch on one starts the line; clicks and double clicks are caught too, so a short line
 * over a pin doesn't open it and a double tap doesn't zoom), while two fingers still pinch and move the
 * map. Only one finger (or the mouse's main button) draws; a second one cancels what it began. A line
 * being drawn is drawn here (in `colour`) as the finger moves. Off: the map is as it was.
 */
export function DrawCatcher({ on, drag, colour }: { on: boolean; drag: CatchDrag; colour?: string }) {
  const map = useMap()
  const now = useRef({ drag, colour })
  useEffect(() => {
    now.current = { drag, colour }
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
    // The line being drawn, drawn here as the finger moves (Leaflet alone: nothing else is redrawn).
    let drawn: L.Polyline[] = []
    let drawnId: string | undefined
    const showLine = () => {
      const p = now.current.drag.preview?.()
      if (!p || p.points.length < 2) return
      if (drawnId !== p.id) {
        clearLine(false)
        drawnId = p.id
        drawingHere.add(p.id)
      }
      const per = 1 / Math.pow(2, map.getZoom())
      const head = p.way === 'arrow' ? headOf(p.points, HEAD * per) : undefined
      const parts = head ? [p.points, head] : [p.points]
      const pane = map.getPane('table-drawings') ? 'table-drawings' : undefined
      while (drawn.length > parts.length) drawn.pop()!.remove()
      parts.forEach((pts, i) => {
        if (drawn[i]) drawn[i].setLatLngs(pts)
        else drawn[i] = L.polyline(pts, { ...lineStyle(now.current.colour ?? ''), interactive: false, ...(pane ? { pane } : {}), className: `table-line-preview ${p.pen}` }).addTo(map)
      })
    }
    /** Lets go of the line drawn here: at once (let go of), or `later`, once the finished line is drawn from the store under it. */
    const clearLine = (later: boolean) => {
      if (drawnId) drawingHere.delete(drawnId)
      drawnId = undefined
      const was = drawn
      drawn = []
      if (later) setTimeout(() => was.forEach((l) => l.remove()), 60)
      else was.forEach((l) => l.remove())
    }
    const onDown = (e: PointerEvent) => {
      // (the zoom buttons and anything else on the map's edge stay buttons)
      if ((e.target as Element | null)?.closest?.('.leaflet-control')) return
      if (e.pointerType === 'mouse' && e.button !== 0) return
      // (a first finger: any other one still counted went up where this didn't hear it)
      if (e.isPrimary) down.clear()
      down.add(e.pointerId)
      if (down.size > 1) {
        if (mine !== undefined) {
          now.current.drag.cancel()
          clearLine(false)
        }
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
      now.current.drag.start(at(e))
    }
    const onMove = (e: PointerEvent) => {
      if (e.pointerId !== mine) return
      e.preventDefault()
      now.current.drag.move(at(e))
      showLine()
    }
    // (heard on the whole window: a finger that lifts outside the map must still be let go of)
    const onUp = (e: PointerEvent) => {
      down.delete(e.pointerId)
      if (e.pointerId !== mine) return
      mine = undefined
      if (e.type === 'pointercancel') {
        now.current.drag.cancel()
        clearLine(false)
      } else {
        now.current.drag.end()
        clearLine(true)
      }
    }
    // A click or double click on the map while drawing is part of the drawing: it opens no pin and zooms nothing.
    const onClick = (e: MouseEvent) => {
      if ((e.target as Element | null)?.closest?.('.leaflet-control')) return
      e.stopImmediatePropagation()
      if (e.type === 'dblclick') e.preventDefault()
    }
    box.addEventListener('pointerdown', onDown, true)
    box.addEventListener('pointermove', onMove)
    box.addEventListener('click', onClick, true)
    box.addEventListener('dblclick', onClick, true)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
    return () => {
      box.removeEventListener('pointerdown', onDown, true)
      box.removeEventListener('pointermove', onMove)
      box.removeEventListener('click', onClick, true)
      box.removeEventListener('dblclick', onClick, true)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      box.classList.remove('drawing-on')
      if (mine !== undefined) now.current.drag.cancel()
      clearLine(false)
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

/**
 * A line being drawn: drawn here by the catcher as it grows (preview), sent (and kept in the store) at
 * most eight times a second as the whole line so far (a long freehand line thinned evenly to 200 points;
 * a straight line or an arrow its two ends), and once more when it is finished. `done` hears each
 * finished line's id (for Undo).
 */
export function useStrokeDrag(place: DrawPlace, pen: Pen, way: DrawWay, done?: (id: string) => void): CatchDrag {
  const cur = useRef<{ id: string; raw: Point[]; sent: number; any: boolean; timer?: ReturnType<typeof setTimeout> }>(undefined)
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
        cur.current = { id: newId(), raw: [at], sent: 0, any: false }
      },
      move: (at) => {
        const c = cur.current
        const p = keep.current.place
        if (!c || !p.key || !p.mapId) return
        const last = c.raw[c.raw.length - 1]
        if (last && last[0] === at[0] && last[1] === at[1]) return
        c.raw.push(at)
        if (Date.now() - c.sent >= SEND_EVERY) send(false)
        // (the last of a pause is sent too)
        else c.timer ??= setTimeout(() => send(false), SEND_EVERY)
      },
      preview: () => {
        const c = cur.current
        const { place: p, pen: n, way: w } = keep.current
        if (!c || !p.key || !p.mapId || c.raw.length < 2) return undefined
        return { id: c.id, points: insidePicture(w === 'free' ? c.raw : [c.raw[0], c.raw[c.raw.length - 1]], p.size), way: w, pen: n }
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
