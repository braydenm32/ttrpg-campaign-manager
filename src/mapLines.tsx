import { MarkLine } from './markLine'
import { Lock } from '@phosphor-icons/react'
import { Ico } from './icons'
import L from 'leaflet'
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Marker, Polygon, Polyline, Tooltip, useMap } from 'react-leaflet'
import type { Pin, WorldMap } from './db'
import { haloOf, isRealm, lineDash, lineLook, linePath, lineWeight, realmPath, realmWeight, safeColour, smooth } from './mapLineKinds'
import { daysText, distanceText, pathPixels, scaleOf, toDistance, travelDays } from './mapMeasure'
import { forDevice } from './onPhone'

/**
 * Lines and realms on a map: a road, a river, a trail, a border, a sea route or a wall drawn over
 * the picture, and a region drawn as a realm (a dashed outline with its name across it). Each is a
 * pin like any other (src/db.ts Pin, kind 'line' or 'region'), so it links to a page, has a note,
 * starts GM only and follows every rule a pin does: players get it only once it is revealed, on a
 * fogged map only once part of it is uncovered, and its page only if they can see that page.
 */

/** How GM-only lines and realms are told apart on the GM's map: drawn fainter (a dashed outline can't say it, a road is dashed already). */
const FAINT = 0.5

/** A line on the map: a soft edge, the line itself, and a wide unseen line over it that takes the clicks. */
export function PinLine({
  pin,
  selected,
  faint,
  interactive = true,
  handlers,
  children,
}: {
  pin: Pick<Pin, 'points' | 'line' | 'color' | 'width'>
  selected?: boolean
  /** GM only: drawn fainter. */
  faint?: boolean
  interactive?: boolean
  handlers?: L.LeafletEventHandlerFnMap
  /** Its name (a tooltip). */
  children?: ReactNode
}) {
  const { points, line } = pin
  const look = lineLook(line)
  const weight = lineWeight(pin)
  const path = useMemo(() => linePath({ points, line }), [points, line])
  const colour = safeColour(pin.color, look.colour)
  const seen = faint ? FAINT : 1
  if (path.length < 2) return null
  return (
    <>
      <Polyline positions={path} interactive={false} pathOptions={{ color: selected ? 'var(--pick)' : haloOf(colour), weight: weight + (selected ? 9 : 3), opacity: (selected ? 0.6 : 0.45) * seen, lineCap: 'round', lineJoin: 'round' }} />
      <Polyline positions={path} interactive={false} pathOptions={{ color: colour, weight, opacity: seen, dashArray: lineDash(pin), lineCap: 'round', lineJoin: 'round' }} />
      {interactive && (
        <Polyline positions={path} className="line-pin" pathOptions={{ color: colour, weight: Math.max(20, weight + 12), opacity: 0 }} eventHandlers={handlers}>
          {children}
        </Polyline>
      )}
    </>
  )
}

/** A realm: a region with a dashed outline, flowing or straight, and a light wash of its colour. */
export function PinRealm({
  pin,
  selected,
  faint,
  interactive = true,
  handlers,
  children,
}: {
  pin: Pick<Pin, 'points' | 'color' | 'width' | 'straight'>
  selected?: boolean
  faint?: boolean
  interactive?: boolean
  handlers?: L.LeafletEventHandlerFnMap
  children?: ReactNode
}) {
  const { points, straight } = pin
  const path = useMemo(() => realmPath({ points, straight }), [points, straight])
  const colour = safeColour(pin.color, '#e0b354')
  if (path.length < 3) return null
  return (
    <Polygon
      positions={path}
      interactive={interactive}
      // (a class is only read when the path is made, so it's a prop of its own: pathOptions are applied afterwards)
      className="realm-pin"
      pathOptions={{ color: colour, weight: realmWeight(pin) + (selected ? 1 : 0), opacity: faint ? FAINT + 0.15 : 1, dashArray: lineDash(pin, '9 6'), fillColor: colour, fillOpacity: (selected ? 0.3 : 0.14) * (faint ? 0.6 : 1), lineJoin: 'round' }}
      // under every line and plain region, whenever it's drawn
      eventHandlers={{
        ...handlers,
        add: (e) => {
          ;(e.target as L.Path).bringToBack()
          handlers?.add?.(e)
        },
      }}
    >
      {children}
    </Polygon>
  )
}

/** The name of a realm, written across it in its own colour. */
export function RealmName({ pin, label, secret }: { pin: Pick<Pin, 'color'>; label: string; /** GM only: a lock before it. */ secret?: boolean }) {
  const colour = safeColour(pin.color, '#e0b354')
  return (
    <span className="realm-name-text" style={{ color: colour, ['--halo' as string]: haloOf(colour) }}>
      {secret && <Ico as={Lock} />} {label}
    </span>
  )
}

const NO_ICON = L.divIcon({ className: '', html: '', iconSize: [0, 0] })

/**
 * A realm's name written at a spot of its own (see `realmNameSpot`: the middle, unless a town and
 * its name are there), not wherever the shape's middle happens to fall.
 */
export function RealmNameAt({ pin, label, at, secret }: { pin: Pick<Pin, 'color'>; label: string; at: [number, number]; secret?: boolean }) {
  return (
    <Marker position={at} icon={NO_ICON} interactive={false} keyboard={false}>
      <Tooltip permanent direction="center" className="realm-name" interactive={false}>
        <RealmName pin={pin} label={label} secret={secret} />
      </Tooltip>
    </Marker>
  )
}

/** How many map units a screen pixel covers with the whole map in view on this screen (for `realmNameSpot`). */
export function fitUnit(width: number, height: number) {
  const [w, h] = typeof window === 'undefined' ? [1000, 700] : [Math.min(1200, window.innerWidth), window.innerHeight * 0.7]
  return Math.max(width / Math.max(280, w), height / Math.max(240, h))
}

const JOIN = 'atlas.joinToPins'
/** Whether a bend put down by a pin goes onto it (on this device; it does until told not to). */
export function joinsToPins() {
  try {
    return localStorage.getItem(JOIN) !== 'off'
  } catch {
    return true
  }
}
export function setJoinsToPins(on: boolean) {
  try {
    if (on) localStorage.removeItem(JOIN)
    else localStorage.setItem(JOIN, 'off')
  } catch {
    /* private mode: it keeps joining */
  }
}

/** "140 miles, about 6 days on foot", when the map knows how far things are. */
export function lineLength(map: WorldMap, pin: Pick<Pin, 'points' | 'line'>) {
  const scale = scaleOf(map)
  const path = linePath(pin)
  if (!scale || path.length < 2) return ''
  const d = toDistance(pathPixels(path), scale)
  const days = travelDays(d, scale.unit, 'foot')
  return `${distanceText(d, scale.unit)}${days === undefined ? '' : `, about ${daysText(days)} on foot`}`
}

/**
 * Where a line runs from and to: the names of the pins at its two ends, when there's one close by
 * each. Only pins handed in are looked at, so pass the ones the reader can see.
 */
export function lineEnds(map: WorldMap, line: Pick<Pin, 'id' | 'points'>, pins: Pin[], nameOf: (p: Pin) => string | undefined) {
  const pts = line.points ?? []
  if (pts.length < 2) return ''
  const near = Math.max(map.width, map.height) * 0.035
  const at = (end: [number, number]) => {
    let best: { name: string; d: number } | undefined
    for (const p of pins) {
      // a pin, or a town drawn on the map that is itself the pin (its middle)
      const spot = p.position ?? (p.pieceId && p.points?.length ? ([p.points.reduce((n, q) => n + q[0], 0) / p.points.length, p.points.reduce((n, q) => n + q[1], 0) / p.points.length] as [number, number]) : undefined)
      if (p.id === line.id || !spot) continue
      const d = Math.hypot(spot[0] - end[0], spot[1] - end[1])
      const name = nameOf(p)
      if (name && d <= near && (!best || d < best.d)) best = { name, d }
    }
    return best?.name
  }
  const [from, to] = [at(pts[0]), at(pts[pts.length - 1])]
  return from && to && from !== to ? `${from} to ${to}` : ''
}

// the dot sits in a box big enough for a fingertip
const ARROWS: Record<string, [number, number]> = { ArrowUp: [1, 0], ArrowDown: [-1, 0], ArrowRight: [0, 1], ArrowLeft: [0, -1] }
const dot = (cls: string) => L.divIcon({ className: '', html: `<div class="${cls}"><i></i></div>`, iconSize: [28, 28], iconAnchor: [14, 14] })
const BEND = dot('shape-bend')
const ADD = dot('shape-bend add')

/**
 * Reshaping a line or a region: a dot on every bend to drag, a small dot between each two to add a
 * bend, and a click on a bend takes it out (a line keeps two, a region three). The arrow keys move the
 * bend in focus, 10 px of the screen at a time or 50 with Shift, as they do a pin (`exact`: a bend nudged
 * off a pin isn't put back on it).
 */
export function Reshape({ pin, onChange }: { pin: Pin; onChange: (points: [number, number][], exact?: boolean) => void }) {
  const pts = pin.points ?? []
  const map = useMap()
  // (the points as last changed here: two quick presses of an arrow both count)
  const now = useRef(pts)
  useLayoutEffect(() => {
    now.current = pts
  }, [pts])
  const closed = pin.kind === 'region'
  const flowing = closed ? isRealm(pin) && !pin.straight : !lineLook(pin.line).straight
  const least = closed ? 3 : 2
  const [drag, setDrag] = useState<{ i: number; at: [number, number] }>()
  const spans = closed ? pts.length : pts.length - 1
  const path = flowing ? smooth(pts, closed) : pts
  const between = (i: number): [number, number] => {
    if (flowing && pts.length >= 3) return path[i * 8 + 4] ?? pts[i]
    const b = pts[(i + 1) % pts.length]
    return [(pts[i][0] + b[0]) / 2, (pts[i][1] + b[1]) / 2]
  }
  // while a bend is dragged: where the outline will run, from its neighbours
  const preview = drag ? [pts[closed ? (drag.i - 1 + pts.length) % pts.length : drag.i - 1], drag.at, pts[closed ? (drag.i + 1) % pts.length : drag.i + 1]].filter((p): p is [number, number] => !!p) : []
  return (
    <>
      {preview.length > 1 && <MarkLine positions={preview} weight={2} dash="4 4" />}
      {Array.from({ length: spans }, (_, i) => (
        <Marker
          key={`add-${i}`}
          position={between(i)}
          icon={ADD}
          title="Add a bend here"
          alt="Add a bend here"
          eventHandlers={{ click: () => onChange([...pts.slice(0, i + 1), between(i), ...pts.slice(i + 1)]) }}
        />
      ))}
      {pts.map((p, i) => (
        <Marker
          key={`bend-${i}`}
          position={p}
          icon={BEND}
          draggable
          zIndexOffset={500}
          title={pts.length > least ? forDevice('Drag to move this bend; click to take it out') : 'Drag to move this bend'}
          alt={`Bend ${i + 1}`}
          eventHandlers={{
            // (`alt` only names a picture; the dot is a button, so its number is said this way)
            add: (e) => (e.target as L.Marker).getElement()?.setAttribute('aria-label', `Bend ${i + 1}`),
            drag: (e) => {
              const ll = (e.target as L.Marker).getLatLng()
              setDrag({ i, at: [ll.lat, ll.lng] })
            },
            dragend: (e) => {
              const ll = (e.target as L.Marker).getLatLng()
              setDrag(undefined)
              onChange(pts.map((q, n) => (n === i ? [ll.lat, ll.lng] : q)))
            },
            keydown: (e) => {
              const k = (e as L.LeafletKeyboardEvent).originalEvent
              const by = ARROWS[k.key]
              if (!by || k.ctrlKey || k.metaKey || k.altKey || !now.current[i]) return
              k.preventDefault()
              k.stopPropagation()
              const step = (k.shiftKey ? 50 : 10) / 2 ** map.getZoom()
              now.current = now.current.map((q, n) => (n === i ? [q[0] + by[0] * step, q[1] + by[1] * step] : q))
              onChange(now.current, true)
            },
            click: () => {
              if (pts.length > least) onChange(pts.filter((_, n) => n !== i))
            },
          }}
        />
      ))}
    </>
  )
}

/**
 * Lines and realms as an SVG picture over a printed map (the picture is `width` by `height`; pins
 * are stored [y up, x]). Pass only the pins the copy may show.
 */
export function PrintedLines({ pins, width, height }: { pins: Pin[]; width: number; height: number }) {
  const drawn = pins.filter((p) => (p.kind === 'line' || isRealm(p)) && (p.points?.length ?? 0) >= 2)
  if (!drawn.length) return null
  // a line's weight is in screen pixels on the map; on paper it's a share of the picture's width
  const unit = Math.max(width, height) / 900
  const d = (pts: [number, number][], closed: boolean) => `${pts.map(([y, x], i) => `${i ? 'L' : 'M'}${Math.round(x * 10) / 10} ${Math.round((height - y) * 10) / 10}`).join(' ')}${closed ? ' Z' : ''}`
  const dashes = (dash: string | undefined) => dash?.split(' ').map((n) => Number(n) * unit).join(' ')
  return (
    <svg className="print-map-lines" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden>
      {drawn.map((p) => {
        if (p.kind === 'region') {
          const c = safeColour(p.color, '#e0b354')
          return <path key={p.id} d={d(realmPath(p), true)} fill={c} fillOpacity={0.12} stroke={c} strokeWidth={realmWeight(p) * unit} strokeDasharray={dashes(lineDash(p, '9 6'))} strokeLinejoin="round" />
        }
        const look = lineLook(p.line)
        const c = safeColour(p.color, look.colour)
        const path = d(linePath(p), false)
        return (
          <g key={p.id} fill="none" strokeLinecap="round" strokeLinejoin="round">
            <path d={path} stroke={haloOf(c)} strokeOpacity={0.45} strokeWidth={(lineWeight(p) + 3) * unit} />
            <path d={path} stroke={c} strokeWidth={lineWeight(p) * unit} strokeDasharray={dashes(lineDash(p))} />
          </g>
        )
      })}
    </svg>
  )
}
