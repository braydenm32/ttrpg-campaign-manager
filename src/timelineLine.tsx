import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type RefObject } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { VisibilityBadge } from './components'
import { useWords } from './building'
import { blankEntity, db, type CalDate, type Entity, type Pin, type Session, type World } from './db'
import { toDays } from './calendar'
import { canSeeMap } from './counts'
import { pinRevealed } from './fog'
import { Help } from './help'
import { useViewMode } from './viewMode'
import { linkWordsOnly, nameIndex } from './links'
import { pagePath, worldPath } from './paths'
import { openNewPage } from './pendingPages'
import { atParam, hasTime, playersPin } from './mapTime'
import { bandAt, buildLine, dateForNew, dayOn, dayWords, deepest, eventDays, orderForNew, redate, ticks, tOf, uOf, whenOf, yearsIn, type Band, type Era, type Grip, type LineEvent, type Redated } from './timelineScale'
import { textWidth } from './textWidth'
import { toast } from './undo'
import { formatDate } from './calendar'
import { onTouch } from './onPhone'
import './timelineLine.css'

/**
 * The timeline as a line you can zoom: ages as bands side by side, events as dots, and events that
 * lasted a while as bars. Scroll or pinch to zoom from ages down to days, drag to move, double-click
 * an empty spot to add an event dated there. The sums are in src/timelineScale.ts.
 *
 * It draws whatever the list shows, so the player view gets only the events players can see, and
 * only the sessions it is handed (the ones the viewer may see), as marks along the foot.
 *
 * With “Move dates” on (the owner, with a mouse), dragging an event along the line changes its date,
 * and dragging an end of a bar changes when it started or ended (`redate`); each drag has an Undo.
 * A finger needs no switch: holding an event for a moment picks it up, and it is dragged from there. A
 * finger that moves first scrolls the page, moves the line or pinches it, as ever.
 */

interface View {
  /** How far in: 1 fits the whole line in the box. */
  z: number
  /** The left edge of the box, as a fraction of the line. */
  o: number
}

type Label = 'in' | 'right' | 'left' | 'none'
interface Placed {
  x: LineEvent
  lane: number
  /** Where the dot sits, or where the bar starts, in pixels along the whole line. */
  a: number
  /** Where the bar ends. */
  b?: number
  left: number
  right: number
  label: Label
  /** The most room its name has: more than LABEL_MAX where nothing stands beside it. */
  name: number
  color?: number
}
interface Cluster {
  key: string
  at: number
  items: LineEvent[]
}

const FIT: View = { z: 1, o: 0 }
/** Where the Line was left in each world, for this visit: opening an event and coming back finds it there (HISTORY-27), with the event it had picked. */
const leftAt = new Map<string, { view: View; picked: string[]; focus?: string }>()
const AXIS = 30
const MORE = 30
/** The strip the session marks sit in, when there are any. */
const PLAYED = 24
const LABEL_MAX = 190
const TO_SCALE = 'atlas.timeline.toScale'
/** How long a finger rests on an event before it is picked up, how far it may stray meanwhile, and how near a bar's end takes that end alone. */
const HOLD_MS = 420
const HOLD_STRAY = 8
const END_REACH = 24

const coarse = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
const calm = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

/** How wide an event's name is drawn, so names don't run into each other. */
const nameWidth = (name: string) => Math.min(LABEL_MAX, Math.ceil(textWidth(name, '500 13px')) + 6)

/** How wide the word Today is, with a little room. */
const TODAY = 44

/** A part's name: in capitals on one line where it fits, else in plain letters on as many lines as it takes (three at most), a word too long for the part cut short with “…”; not written at all in a sliver. */
const BAND_NAME = 15
const smallWidth = (word: string) => textWidth(word, '500 12px') - word.length * 0.24
function bandName(name: string, room: number): { lines: number; small: boolean; none?: boolean } {
  // Capitals in the display face, spaced out a little (.tl-band-name).
  if (textWidth(name.toUpperCase(), '600 12px', 'display') + name.length * 0.75 <= room - 9) return { lines: 1, small: false }
  if (room < 26) return { lines: 1, small: true, none: true }
  let lines = 1
  let at = 0
  for (const word of name.split(/\s+/)) {
    const w = Math.min(room, smallWidth(word))
    if (at && at + 3.5 + w > room) {
      lines++
      at = w
    } else at += (at ? 3.5 : 0) + w
  }
  return { lines: Math.min(3, lines), small: true }
}

/** How wide a session mark is drawn (“#8”, “#1–7”). */
const playedWidth = (items: Session[]) => textWidth(items.length > 1 ? `#${items[0].number}–${items[items.length - 1].number}` : `#${items[0].number}`, '600 12px') + 14

/** Lanes from the middle outwards, so a few events sit in the middle of the box rather than along its top. */
const laneOrder = (n: number) => {
  const mid = Math.floor((n - 1) / 2)
  const out = [mid]
  for (let d = 1; out.length < n; d++) {
    if (mid + d < n) out.push(mid + d)
    if (mid - d >= 0) out.push(mid - d)
  }
  return out
}

export function TimelineLine({
  world,
  eras,
  entities,
  canAdd,
  addRef,
  place,
  sessions,
  focus,
}: {
  world: World
  eras: Era[]
  /** Every page the viewer can see, for the names of places and of the pages an event links to. */
  entities: Entity[]
  canAdd: boolean
  /** Given what the page’s “+ New event” does on the Line. */
  addRef?: RefObject<(() => void) | undefined>
  /** The place the timeline is filtered to: a new event goes there. */
  place?: string
  /** The sessions the viewer may see; the ones with a date in the world are marked along the foot of the line. */
  sessions?: Session[]
  /** An event to open on (“Show on timeline” on its page). */
  focus?: string
}) {
  const { isGM } = useViewMode()
  const words = useWords()
  const c = world.calendar
  const navigate = useNavigate()
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const spot = `${world.id}:${isGM ? 'own' : 'read'}:${place ?? ''}`
  const [left] = useState(() => {
    const was = leftAt.get(spot)
    // (“Show on timeline” for another event opens on that one)
    return was && (!focus || was.focus === focus) ? was : undefined
  })
  const [view, setView] = useState<View>(left?.view ?? FIT)
  const [picked, setPicked] = useState<string[]>(left?.picked ?? [])
  useEffect(() => {
    leftAt.set(spot, { view, picked, focus })
  }, [spot, view, picked, focus])
  const touch = useMemo(() => coarse(), [])
  const lanes = touch ? 6 : 10
  const laneH = touch ? 44 : 30
  // Each part as wide as the time it covers, or (the usual way) as wide as it is busy. Kept on the device.
  const [toScale, setToScale] = useState(() => {
    try {
      return localStorage.getItem(TO_SCALE) === '1'
    } catch {
      return false
    }
  })
  // "Move dates": dragging an event changes its date. Off to start with, so a stray drag never does.
  const [movingOn, setMoving] = useState(false)
  // (only ever for the owner with a mouse: switching to the player view keeps this screen, and must not keep the switch)
  const moving = movingOn && canAdd && !touch
  const [lift, setLift] = useState<{ id: string; patch?: Redated; finger?: boolean }>()
  const [played, setPlayed] = useState<string[]>([])

  // The sessions with a date in the world: the campaign's part of the line runs on to the last of them.
  const sessionDays = useMemo(() => (c ? (sessions ?? []).flatMap((s) => (s.worldDate ? [{ s, t: toDays(c, s.worldDate) }] : [])) : []), [sessions, c])
  const line = useMemo(() => buildLine(eras, c, toScale, sessionDays.map((x) => x.t)), [eras, c, toScale, sessionDays])
  // The ones that have a day on the line (a flashback to a year no part covers has none).
  const dated = useMemo(
    () =>
      sessionDays.flatMap(({ s, t }) => {
        const at = dayOn(line.bands, t)
        return at ? [{ s, u: at.u }] : []
      }),
    [sessionDays, line],
  )
  // The parts' names stand over the events, on one line or as many as the narrowest needs at this width.
  const W = Math.max(1, width)
  const nameOf = (b: Band) => (b.era === 'campaign' ? 'The campaign' : b.title)
  // The last part's name may run on into the empty end of the line.
  const nameRoom = (b: Band, x0: number, x1: number) => (b === line.bands[line.bands.length - 1] ? W : Math.min(x1, W)) - Math.max(x0, 0) - 6
  const nameLines = line.bands.length > 1 && width ? Math.max(...line.bands.map((b) => bandName(nameOf(b), nameRoom(b, b.u0 * W, b.u1 * W)).lines)) : 1
  const HEAD = 30 + BAND_NAME * (nameLines - 1)
  const height = HEAD + lanes * laneH + MORE + (dated.length ? PLAYED : 0) + AXIS
  useEffect(() => {
    const el = box.current
    if (!el) return
    const measure = () => setWidth(el.clientWidth)
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const { z, o } = view
  const px = useCallback((u: number) => u * z * W, [z, W])
  const viewL = o * z * W

  // The view always shows a part of the line: never past its ends, never further out than all of it.
  const clamp = useCallback((v: View): View => {
    const zz = Math.max(1, v.z)
    return { z: zz, o: Math.min(Math.max(0, v.o), 1 - 1 / zz) }
  }, [])

  // Zooming keeps the spot under the pointer where it is.
  const zoomAt = useCallback(
    (factor: number, sx: number) => {
      setView((v) => {
        const u = v.o + sx / (v.z * W)
        const most = Math.max(v.z, deepest(bandAt(line, Math.min(Math.max(u, 0), 0.999999)), W))
        const zz = Math.min(Math.max(1, v.z * factor), most)
        return clamp({ z: zz, o: u - sx / (zz * W) })
      })
    },
    [W, line, clamp],
  )

  // Buttons glide to where they're going; the wheel and fingers move the view directly.
  const gliding = useRef(0)
  const now = useRef(view)
  useEffect(() => {
    now.current = view
  }, [view])
  const glide = useCallback(
    (to: View) => {
      cancelAnimationFrame(gliding.current)
      const goal = clamp(to)
      if (calm()) return setView(goal)
      const from = now.current
      const l0 = from.o
      const r0 = from.o + 1 / from.z
      const l1 = goal.o
      const r1 = goal.o + 1 / goal.z
      const start = performance.now()
      const step = (at: number) => {
        const k = Math.min(1, (at - start) / 220)
        const e = 1 - (1 - k) ** 3
        const l = l0 + (l1 - l0) * e
        const r = r0 + (r1 - r0) * e
        setView(k === 1 ? goal : clamp({ z: 1 / Math.max(r - l, 1e-12), o: l }))
        if (k < 1) gliding.current = requestAnimationFrame(step)
      }
      gliding.current = requestAnimationFrame(step)
    },
    [clamp],
  )
  useEffect(() => () => cancelAnimationFrame(gliding.current), [])
  const zoomBy = (factor: number) => {
    const u = o + 0.5 / z
    const most = Math.max(z, deepest(bandAt(line, Math.min(u, 0.999999)), W))
    const zz = Math.min(Math.max(1, z * factor), most)
    glide({ z: zz, o: u - 0.5 / zz })
  }

  // The wheel zooms (sideways scrolling moves along the line). React's own wheel handler can't stop the page scrolling.
  useEffect(() => {
    const el = box.current
    if (!el) return
    const onWheel = (ev: WheelEvent) => {
      // With all of it showing there's nothing to zoom out to: the page scrolls on past the line.
      if (now.current.z <= 1 && ev.deltaY > 0 && Math.abs(ev.deltaX) <= Math.abs(ev.deltaY)) return
      ev.preventDefault()
      cancelAnimationFrame(gliding.current)
      const sx = ev.clientX - el.getBoundingClientRect().left
      if (Math.abs(ev.deltaX) > Math.abs(ev.deltaY)) setView((v) => clamp({ z: v.z, o: v.o + ev.deltaX / (v.z * W) }))
      else zoomAt(Math.exp(-ev.deltaY * (ev.ctrlKey ? 0.01 : ev.deltaMode === 1 ? 0.05 : 0.0016)), sx)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [W, zoomAt, clamp])

  // Dragging moves the line; two fingers pinch it. A drag isn't a click on whatever it started on.
  const fingers = useRef(new Map<number, number>())
  const drag = useRef<{ x: number; moved: boolean; gap?: number }>({ x: 0, moved: false })
  // An event being dragged to another date (Move dates): which, by what part, and how far the pointer was from its day.
  const carry = useRef<{ pointer: number; x: LineEvent; band: Band; grip: Grip; from: number; offset: number; moved: boolean; patch?: Redated; finger?: boolean }>(undefined)
  // A finger resting on an event: picked up when the time is out, unless the finger moves or another joins it first.
  const hold = useRef<{ timer: number; pointer: number; x: number; y: number }>(undefined)
  const dropHold = () => {
    if (hold.current) clearTimeout(hold.current.timer)
    hold.current = undefined
  }
  useEffect(() => () => dropHold(), [])
  // Once an event is held, the page must not scroll under it (React's own touch handler can't stop that).
  useEffect(() => {
    const el = box.current
    if (!el) return
    const still = (ev: TouchEvent) => {
      if (carry.current?.finger && ev.cancelable) ev.preventDefault()
    }
    el.addEventListener('touchmove', still, { passive: false })
    return () => el.removeEventListener('touchmove', still)
  }, [])
  const dayUnder = (b: Band, clientX: number) => {
    const left = box.current?.getBoundingClientRect().left ?? 0
    const u = Math.min(Math.max(o + (clientX - left) / (z * W), b.u0), b.u1)
    return tOf(b, u)
  }
  const down = (ev: ReactPointerEvent<HTMLDivElement>) => {
    if (ev.pointerType === 'mouse' && ev.button !== 0) return
    cancelAnimationFrame(gliding.current)
    // (a second finger, or the side of a hand, takes nothing from the finger that is carrying an event)
    if (carry.current?.finger && carry.current.pointer !== ev.pointerId && ev.pointerType === 'touch' && !ev.isPrimary) return
    // a carry whose pointer was let go somewhere it couldn't be heard is over
    if (carry.current) setLift(undefined)
    carry.current = undefined
    dropHold()
    const over = canAdd ? (ev.target as HTMLElement).closest<HTMLElement>('[data-ev]') : null
    if (over && ev.pointerType !== 'mouse' && !(moving && ev.pointerType === 'pen') && !fingers.current.size) {
      const { pointerId: pointer, clientX, clientY } = ev
      const timer = window.setTimeout(() => pickUp(over, pointer, clientX), HOLD_MS)
      hold.current = { timer, pointer, x: clientX, y: clientY }
    }
    const on = moving && ev.pointerType !== 'touch' ? over : null
    const x = on ? line.events.find((e) => e.e.id === on.dataset.ev) : undefined
    // (in a part with no dates there are no days to drag to: the drag moves the view, and the event's own tip says why)
    if (x && scale(line.bands[x.band])) {
      const band = line.bands[x.band]
      drag.current.moved = false
      const part = (ev.target as HTMLElement).closest<HTMLElement>('[data-grip]')?.dataset.grip
      const grip: Grip = x.t2 !== undefined && (part === 'start' || part === 'end') ? part : 'all'
      carry.current = { pointer: ev.pointerId, x, band, grip, from: ev.clientX, offset: dayUnder(band, ev.clientX) - (grip === 'end' ? x.t2! : x.t!), moved: false }
      return
    }
    fingers.current.set(ev.pointerId, ev.clientX)
    const xs = [...fingers.current.values()]
    drag.current = { x: xs.reduce((n, x) => n + x, 0) / xs.length, moved: fingers.current.size > 1, gap: xs.length > 1 ? Math.abs(xs[0] - xs[1]) : undefined }
  }
  /** A finger has rested on an event long enough: it is in hand, whole or by the end of a bar it rests on, until it is let go. */
  const pickUp = (on: HTMLElement, pointer: number, clientX: number) => {
    dropHold()
    const x = line.events.find((e) => e.e.id === on.dataset.ev)
    const band = x && line.bands[x.band]
    // (in a part with no dates there are no days to drag to: letting go opens its card, which has “Change its dates”)
    if (!x || !band || !scale(band) || !fingers.current.has(pointer)) return
    const bar = x.t2 !== undefined ? on.getBoundingClientRect() : undefined
    const long = !!bar && bar.width >= END_REACH * 3
    const left = box.current?.getBoundingClientRect().left ?? 0
    // (an end that has gone off the side of the box can't be taken by where the box cuts it)
    const grip: Grip = long && clientX - bar.left <= END_REACH && bar.left >= left ? 'start' : long && bar.right - clientX <= END_REACH && bar.right <= left + W ? 'end' : 'all'
    fingers.current.delete(pointer)
    carry.current = { pointer, x, band, grip, from: clientX, offset: dayUnder(band, clientX) - (grip === 'end' ? x.t2! : x.t!), moved: false, finger: true }
    try {
      box.current?.setPointerCapture(pointer)
    } catch {
      /* it's gone */
    }
    navigator.vibrate?.(12)
    setLift({ id: x.e.id, finger: true })
  }
  const move = (ev: ReactPointerEvent<HTMLDivElement>) => {
    const h = hold.current
    if (h && h.pointer === ev.pointerId && Math.hypot(ev.clientX - h.x, ev.clientY - h.y) > HOLD_STRAY) dropHold()
    const k = carry.current
    if (k && k.pointer === ev.pointerId) {
      // the button came up where it couldn't be heard (outside the box, before the drag was held): nothing is carried any more
      if (ev.buttons === 0) {
        carry.current = undefined
        setLift(undefined)
        return
      }
      if (!k.moved && Math.abs(ev.clientX - k.from) < 4) return
      if (!k.moved) {
        k.moved = true
        try {
          box.current?.setPointerCapture(ev.pointerId)
        } catch {
          /* it's gone */
        }
      }
      k.patch = redate(k.x, k.band, c, dayUnder(k.band, ev.clientX) - k.offset, scale(k.band), k.grip)
      setLift({ id: k.x.e.id, patch: k.patch, finger: k.finger })
      return
    }
    if (!fingers.current.has(ev.pointerId)) return
    fingers.current.set(ev.pointerId, ev.clientX)
    const xs = [...fingers.current.values()]
    const mid = xs.reduce((n, x) => n + x, 0) / xs.length
    const d = drag.current
    if (!d.moved && Math.abs(mid - d.x) < 5) return
    if (!d.moved) {
      d.moved = true
      // So the drag carries on when the pointer leaves the box (a pointer that's already gone can't be held: no matter).
      try {
        box.current?.setPointerCapture(ev.pointerId)
      } catch {
        /* it's gone */
      }
    }
    const dx = mid - d.x
    d.x = mid
    const left = box.current?.getBoundingClientRect().left ?? 0
    if (xs.length > 1 && d.gap) {
      const gap = Math.max(8, Math.abs(xs[0] - xs[1]))
      zoomAt(gap / d.gap, mid - left)
      d.gap = gap
    }
    setView((v) => clamp({ z: v.z, o: v.o - dx / (v.z * W) }))
  }
  const up = (ev: ReactPointerEvent<HTMLDivElement>) => {
    if (hold.current?.pointer === ev.pointerId) dropHold()
    const k = carry.current
    if (k && k.pointer === ev.pointerId) {
      carry.current = undefined
      setLift(undefined)
      if (!k.moved) {
        // Held and let go where it was: its card opens, as after a tap (some browsers send no click after a long press, so none is waited for).
        if (k.finger && ev.type !== 'pointercancel') {
          drag.current.moved = true
          setPlayed([])
          setPicked([k.x.e.id])
        }
        return
      }
      // the drag isn't a click on the event it carried
      drag.current.moved = true
      if (ev.type !== 'pointercancel' && k.patch) void redateTo(k.x.e, k.patch)
      return
    }
    fingers.current.delete(ev.pointerId)
    const xs = [...fingers.current.values()]
    if (xs.length) drag.current = { x: xs[0], moved: true }
  }

  /** Writes an event's new dates, with a way back. */
  const redateTo = async (e: Entity, patch: Redated) => {
    if (!canAdd) return
    const before: Redated = { eventWhen: e.eventWhen, eventEnd: e.eventEnd, eventDate: e.eventDate, eventOrder: e.eventOrder }
    const same = (a: Redated, b: Redated) => JSON.stringify([a.eventWhen ?? null, a.eventEnd ?? null, a.eventDate ?? null]) === JSON.stringify([b.eventWhen ?? null, b.eventEnd ?? null, b.eventDate ?? null])
    if (same(before, patch)) return
    // The drag was worked out from the event as it was drawn: if it has changed since (an Undo still landing, another device), leave it be.
    let written = false
    await db.entities
      .where('id')
      .equals(e.id)
      .modify((now) => {
        if (!same(before, now)) return
        Object.assign(now, patch, { updatedAt: Date.now() })
        written = true
      })
    if (!written) return
    toast(`“${e.name}” is now ${whenOf(world, { ...e, ...patch }) || 'undated'}.`, () => db.entities.update(e.id, { ...before, updatedAt: Date.now() }))
  }

  const keys = (ev: ReactKeyboardEvent<HTMLDivElement>) => {
    if (ev.altKey || ev.ctrlKey || ev.metaKey) return
    // Esc lets go of an event being dragged, and it stays where it was
    if (ev.key === 'Escape' && carry.current) {
      carry.current = undefined
      setLift(undefined)
      drag.current.moved = true
      ev.preventDefault()
      return
    }
    const by = (dir: number) => glide({ z, o: o + (dir * 0.25) / z })
    if (ev.key === 'ArrowLeft') by(-1)
    else if (ev.key === 'ArrowRight') by(1)
    else if (ev.key === '+' || ev.key === '=') zoomBy(1.8)
    else if (ev.key === '-' || ev.key === '_') zoomBy(1 / 1.8)
    else if (ev.key === '0' || ev.key === 'Home') glide(FIT)
    else return
    ev.preventDefault()
  }

  // Every event gets a lane where it runs into nothing. When there's no room for its name it's a bare
  // dot (the name shows when you point at it), and when there's no room at all it joins a "+3".
  const { placed, clusters } = useMemo(() => {
    const order = laneOrder(lanes)
    // The word Today stands in the top row, so no name goes under it there (on a touch screen the rows are tall enough for both).
    const now = line.today && !touch ? px(line.today.u) : undefined
    const taken = (lane: number, left: number, right: number) => lane === 0 && now !== undefined && left < now + TODAY && right > now - 4
    const ends: number[] = Array.from({ length: lanes }, () => -Infinity)
    const fit = (left: number, right: number, gap: number) => {
      const lane = order.find((l) => ends[l] + gap <= left && !taken(l, left, right))
      if (lane !== undefined) ends[lane] = right
      return lane
    }
    const far = px(1)
    const placed: Placed[] = []
    const spill = new Map<number, LineEvent[]>()
    let bars = 0
    for (const x of [...line.events].sort((p, q) => p.u - q.u)) {
      const a = px(x.u)
      const b = x.u2 !== undefined ? Math.max(px(x.u2), a + 10) : undefined
      const w = nameWidth(x.e.name)
      const color = b !== undefined ? bars++ % 6 : undefined
      let left = b !== undefined ? a : a - 8
      let right = b !== undefined && b - a >= w + 14 ? b : (b ?? a) + 12 + w
      let label: Label = b !== undefined && b - a >= w + 14 ? 'in' : 'right'
      // At the far end of the line the name goes on the left, where there's room for it.
      if (label === 'right' && right > far && a - 12 - w >= 0) {
        left = a - 12 - w
        right = (b ?? a) + 8
        label = 'left'
      }
      let lane = fit(left, right, 10)
      if (lane === undefined) {
        left = b !== undefined ? a : a - 8
        right = (b ?? a) + 8
        label = 'none'
        lane = fit(left, right, 3)
      }
      if (lane === undefined) {
        const k = Math.floor(a / 40)
        spill.set(k, [...(spill.get(k) ?? []), x])
        continue
      }
      placed.push({ x, lane, a, b, left, right, label, color, name: LABEL_MAX })
    }
    // A long name is cut at LABEL_MAX so it doesn't push everything else about; where nothing follows it in its row, it is written whole (HISTORY-29).
    const after = new Map<number, Placed>()
    for (const p of [...placed].reverse()) {
      const next = after.get(p.lane)
      after.set(p.lane, p)
      if (p.label !== 'right') continue
      const from = (p.b ?? p.a) + 12
      const whole = Math.ceil(textWidth(p.x.e.name, '500 13px')) + 6
      const stop = Math.min(next ? next.left - 10 : Infinity, p.lane === 0 && now !== undefined && now > from ? now - 4 : Infinity, far)
      p.name = Math.max(LABEL_MAX, Math.min(whole, stop - from))
      p.right = Math.max(p.right, from + Math.min(whole, p.name))
    }
    // Counts that would sit on top of each other become one.
    const clusters: Cluster[] = []
    for (const [k, items] of [...spill].sort((p, q) => p[0] - q[0])) {
      const at = items.reduce((n, x) => n + px(x.u), 0) / items.length
      const last = clusters[clusters.length - 1]
      if (last && at - last.at < 46) {
        last.at = (last.at * last.items.length + at * items.length) / (last.items.length + items.length)
        last.items.push(...items)
      } else clusters.push({ key: `more-${k}`, at, items: [...items] })
    }
    return { placed, clusters }
  }, [line, lanes, px, touch])

  const scale = (b: Band) => (b.t0 === undefined || b.t1 === undefined ? 0 : ((b.u1 - b.u0) * z * W) / (b.t1 - b.t0))
  const uAt = (sx: number) => Math.min(Math.max(o + sx / (z * W), 0), 0.999999)

  const add = (sx: number, day?: CalDate) => {
    const u = uAt(sx)
    const b = bandAt(line, u)
    const e = blankEntity(world.id, 'event', 'New event')
    e.eventEra = b.era
    if (b.age) e.eventAge = b.age.id
    Object.assign(e, day ? { eventWhen: { ...day } } : dateForNew(b, c, u, scale(b)))
    e.eventOrder = c && e.eventWhen ? toDays(c, e.eventWhen) : orderForNew(b, u)
    if (place) e.parentId = place
    openNewPage(navigate, e)
  }

  // The ruler: each band's own marks, with any that would run into the one before left out.
  const marks = (() => {
    const all = line.bands.flatMap((b) => {
      const s = scale(b)
      if (!s) return []
      const from = px(b.u0) - viewL
      // The first mark showing in each band says the whole date; the rest only what changes.
      return ticks(b, c, s, tOf(b, Math.max(b.u0, o)), tOf(b, Math.min(b.u1, o + 1 / z))).map((t, i) => ({ ...t, lead: i === 0, sx: px(uOf(b, t.t)) - viewL, key: `${b.key}:${t.t}`, from }))
    })
    const taken: [number, number][] = []
    const room = (t: (typeof all)[number]) => {
      const text = t.lead ? t.full : t.label
      const span: [number, number] = [t.sx, t.sx + text.length * 6.6 + 10]
      if (taken.some(([a, b]) => span[0] < b && span[1] > a)) return undefined
      taken.push(span)
      return text
    }
    const leads = new Map(all.filter((t) => t.lead).map((t) => [t.key, room(t)]))
    return all.sort((p, q) => p.sx - q.sx).map((t) => ({ ...t, text: t.lead ? leads.get(t.key) : room(t) }))
  })()

  const edge = (sx: number) => {
    const b = bandAt(line, uAt(sx))
    if (!b) return ''
    // Past the last band the line is empty: the last day on it is the band's own.
    // A part with no dates is named as its band is (FIRSTRUN-15: “The campaign”, not “During the campaign”).
    return scale(b) ? dayWords(c, tOf(b, Math.min(uAt(sx), b.u1)), scale(b)) : b.era === 'campaign' ? 'The campaign' : b.title
  }
  const showing = width ? [edge(0), edge(W - 1)] : []

  const byId = useMemo(() => new Map(entities.map((e) => [e.id, e])), [entities])
  const chosen = picked.flatMap((id) => line.events.filter((x) => x.e.id === id))
  // What was picked (an event, or a mark's sessions) shows under the line: bring it into view when it's off the bottom of the screen.
  const card = useRef<HTMLDivElement>(null)
  const pickedKey = [...picked, ...played].join(',')
  useEffect(() => {
    if (pickedKey) card.current?.scrollIntoView({ block: 'nearest', behavior: calm() ? 'auto' : 'smooth' })
  }, [pickedKey])
  // One at a time: picking events puts the sessions away, and the other way round.
  const pickPlayed = (ids: string[]) => {
    setPicked([])
    setPlayed((now) => (now.length === ids.length && now.every((id, i) => id === ids[i]) ? [] : ids))
  }
  const pick = (ids: string[]) => (setPlayed([]), setPicked((now) => (now.length === ids.length && now.every((id, i) => id === ids[i]) ? [] : ids)))
  const openCluster = (k: Cluster) => {
    const us = k.items.map((x) => x.u)
    const lo = Math.min(...us)
    const hi = Math.max(...k.items.map((x) => x.u2 ?? x.u))
    const room = (hi - lo) * 0.6
    const zz = Math.min(1 / Math.max(hi - lo + room * 2, 1e-12), Math.max(z, deepest(bandAt(line, lo), W)))
    // Zooming in gives them room. Things that happened at the same moment can't be pulled apart that way: they're listed underneath instead.
    setPlayed([])
    if (zz > z * 1.05) {
      setPicked([])
      glide({ z: zz, o: (lo + hi) / 2 - 0.5 / zz })
    } else setPicked(k.items.map((x) => x.e.id))
  }

  const top = (lane: number) => HEAD + lane * laneH
  const none = line.events.length === 0

  // Zoomed into a stretch with nothing in it, each edge says how many events are that way, and goes to the nearest (HISTORY-27).
  const [viewFrom, viewTo] = [o, o + 1 / z]
  const lost = width > 0 && z > 1 && line.events.length > 0 && !line.events.some((x) => x.u <= viewTo && (x.u2 ?? x.u) >= viewFrom)
  const before = lost ? line.events.filter((x) => (x.u2 ?? x.u) < viewFrom) : []
  const beyond = lost ? line.events.filter((x) => x.u > viewTo) : []
  const goTo = (u: number) => glide({ z, o: u - 0.5 / z })
  const count = (n: number) => `${n} ${n === 1 ? 'event' : 'events'}`

  // “Show on timeline” from an event's page: its part of the line fills the box, with the event picked in the middle.
  const shown = useRef<string>(left?.focus)
  useEffect(() => {
    if (!focus || !width || shown.current === focus) return
    const x = line.events.find((e) => e.e.id === focus)
    if (!x) return
    shown.current = focus
    const b = line.bands[x.band]
    const zz = Math.min(Math.max(1, 0.8 / Math.max(b.u1 - b.u0, 1e-9)), Math.max(1, deepest(b, W)))
    const mid = ((x.u2 ?? x.u) + x.u) / 2
    setPicked([focus])
    setView(clamp({ z: zz, o: mid - 0.5 / zz }))
  }, [focus, width, line, W, clamp])

  // Sessions that would sit on top of each other share one mark.
  const marksPlayed = (() => {
    const out: { key: string; at: number; items: Session[] }[] = []
    for (const d of [...dated].sort((p, q) => p.u - q.u)) {
      const at = px(d.u)
      out.push({ key: d.s.id, at, items: [d.s] })
      // One that would touch the mark before it joins it, and the wider mark may then reach the one before that.
      for (let n = out.length; n > 1; n = out.length) {
        const [a, b] = [out[n - 2], out[n - 1]]
        if (b.at - a.at >= (playedWidth(a.items) + playedWidth(b.items)) / 2 + 3) break
        out.splice(n - 2, 2, { key: a.key, at: (a.at * a.items.length + b.at * b.items.length) / (a.items.length + b.items.length), items: [...a.items, ...b.items] })
      }
    }
    return out
  })()
  const playedNow = played.flatMap((id) => (sessions ?? []).filter((s) => s.id === id))

  // The event being dragged, where it would land.
  const lifted = (() => {
    // (a finger's shows as soon as the event is in hand, on the date it has)
    if (!lift || (!lift.patch && !lift.finger)) return undefined
    const p = placed.find((q) => q.x.e.id === lift.id)
    if (!p) return undefined
    const b = line.bands[p.x.band]
    const next = { ...p.x.e, ...lift.patch }
    const days = eventDays(next, c)
    const t = days.t ?? (lift.patch ? undefined : p.x.t)
    if (t === undefined || !scale(b)) return undefined
    const a = px(uOf(b, t)) - viewL
    const end = days.t2 !== undefined ? Math.max(px(uOf(b, days.t2)) - viewL, a + 10) : undefined
    return { p, a, end, words: whenOf(world, next) || 'No date yet', finger: lift.finger }
  })()

  // On today's date in the world when today is on screen; else in the middle of what is: looking at another century, that is where it belongs (HISTORY-29).
  useEffect(() => {
    if (!addRef) return
    addRef.current = () => (line.today && c?.today && line.today.u >= o && line.today.u <= o + 1 / z ? add((line.today.u - o) * z * W, c.today) : add(W / 2))
    return () => {
      addRef.current = undefined
    }
  })

  return (
    <div className="tl">
      <div className="tl-tools row wrap">
        <span className="tl-showing muted small" aria-live="off">
          {showing.length === 2 && (showing[0] === showing[1] ? showing[0] : `${showing[0]} to ${showing[1]}`)}
        </span>
        <span className="tl-switches row help-keep">
          {canAdd && !touch && (
            <>
              <button className={moving ? 'on' : ''} aria-pressed={moving} onClick={() => setMoving(!movingOn)} title="On: drag an event along the line to change its date, or the end of a bar to change when it started or ended">
                Move dates
              </button>
              <Help topic="timelineMove" />
            </>
          )}
          <button
            className={toScale ? 'on' : ''}
            aria-pressed={toScale}
            onClick={() => {
              try {
                localStorage.setItem(TO_SCALE, toScale ? '0' : '1')
              } catch {
                /* private browsing: it lasts until the page closes */
              }
              setToScale(!toScale)
              setView(FIT)
            }}
            title="On: each part of the timeline is as wide as the time it covers. Off: as wide as it is busy."
          >
            True to scale
          </button>
          <Help topic="timelineToScale" />
        </span>
        <span className="tl-zoom row">
          <button onClick={() => zoomBy(1 / 1.8)} disabled={z <= 1} aria-label="Zoom out" title="Zoom out">
            −
          </button>
          <button onClick={() => glide(FIT)} disabled={z <= 1} title="Show the whole timeline">
            Fit
          </button>
          <button onClick={() => zoomBy(1.8)} aria-label="Zoom in" title="Zoom in">
            +
          </button>
        </span>
      </div>
      <div
        ref={box}
        className={`tl-box ${moving ? 'moving' : ''} ${lift ? 'carrying' : ''}`}
        style={{ height }}
        tabIndex={0}
        role="group"
        aria-label="Timeline. Arrow keys move along it, plus and minus zoom, 0 shows all of it."
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        // (a finger held on an event picks it up: no menu of the browser's over it)
        onContextMenu={(ev) => {
          if (hold.current || carry.current?.finger) ev.preventDefault()
        }}
        onClickCapture={(ev) => {
          if (!drag.current.moved) return
          ev.stopPropagation()
          ev.preventDefault()
          drag.current.moved = false
        }}
        onDoubleClick={(ev) => {
          if (!canAdd || (ev.target as HTMLElement).closest('button, a')) return
          add(ev.clientX - ev.currentTarget.getBoundingClientRect().left)
        }}
        onKeyDown={keys}
      >
        {width > 0 &&
          line.bands.map((b, i) => {
            const x0 = px(b.u0) - viewL
            const x1 = px(b.u1) - viewL
            if (x1 < 0 || x0 > W) return null
            const from = Math.max(x0, -1)
            const room = nameRoom(b, x0, x1)
            const name = bandName(nameOf(b), room)
            return (
              <div key={b.key} className={`tl-band ${i % 2 ? 'odd' : ''} ${b.era === 'campaign' ? 'campaign' : ''}`} style={{ left: from, width: Math.min(x1, W + 1) - from }}>
                {line.bands.length > 1 && !name.none && (
                  <span className={`tl-band-name ${name.small ? 'small' : ''}`} style={{ WebkitLineClamp: nameLines, width: room - (name.small ? 0 : 9) }} title={[b.title, b.age?.span, b.age?.summary].filter(Boolean).join(' · ')}>
                    {name.small ? nameOf(b).split(/(\s+)/).map((word, i) => (smallWidth(word) > room ? <span key={i} className="tl-long-word">{word}</span> : word)) : nameOf(b)}
                  </span>
                )}
                {/* Too thin for its name to be read: a screen reader still hears which age it is. */}
                {line.bands.length > 1 && name.none && <span className="sr-only">{nameOf(b)}</span>}
                {!scale(b) && b.items.length > 0 && !name.none && <span className="tl-band-note muted">in order, no dates</span>}
              </div>
            )
          })}
        {width > 0 && line.today && px(line.today.u) - viewL >= 0 && px(line.today.u) - viewL <= W && (
          <div className="tl-today" style={{ left: px(line.today.u) - viewL, top: HEAD - 4 }}>
            <span>Today</span>
          </div>
        )}
        {width > 0 &&
          placed.map((p) => {
            if (p.right < viewL - 20 || p.left > viewL + W + 20) return null
            const on = picked.includes(p.x.e.id)
            const cls = `${on ? 'on' : ''} ${p.x.e.visibility === 'gm' ? 'gm' : ''} ${p.x.guess ? 'guess' : ''} label-${p.label} ${line.bands[p.x.band].era === 'campaign' ? 'over-campaign' : p.x.band % 2 ? 'over-odd' : ''} ${lift?.id === p.x.e.id ? 'lifting' : ''}`
            const secret = isGM && p.x.e.visibility === 'gm' ? ` (${words.hidden})` : ''
            const title = `${p.x.e.name}${secret}${p.x.guess ? ' (no date yet: placed by its order)' : ''}${!moving ? '' : scale(line.bands[p.x.band]) ? '. Drag to change its date.' : '. This part of the timeline has no dates yet, so there are no days to drag to: give one of its events a date on its page first.'}`
            if (p.b === undefined) {
              return (
                <button key={p.x.e.id} data-ev={p.x.e.id} className={`tl-ev ${cls}`} style={{ left: p.a - viewL, top: top(p.lane), height: laneH }} onClick={() => pick([p.x.e.id])} aria-pressed={on} title={title}>
                  <span className="tl-dot" />
                  <span className="tl-name" style={{ maxWidth: p.name }}>
                    {p.x.e.name}
                    {secret && <span className="sr-only">{secret}</span>}
                  </span>
                </button>
              )
            }
            // A long bar is drawn only as far as the box, and a name inside it stays in sight while any of it does.
            // (One whose end has gone off the left edge is drawn where it is, so a name beside it slides out with it.)
            const from = Math.max(p.a - viewL, Math.min(-12, p.b - viewL - 10))
            const to = Math.min(p.b - viewL, W + 12)
            return (
              <button
                key={p.x.e.id}
                data-ev={p.x.e.id}
                className={`tl-ev tl-span c${p.color} ${cls}`}
                style={{ left: from, top: top(p.lane), height: laneH, width: Math.max(10, to - from) }}
                onClick={() => pick([p.x.e.id])}
                aria-pressed={on}
                title={title}
              >
                <span className="tl-bar" />
                {/* With Move dates on, each end of a bar that's long enough can be dragged on its own. */}
                {moving && to - from >= 34 && p.a - viewL >= -12 && <span className="tl-grip start" data-grip="start" title="Drag to change when it started" />}
                {moving && to - from >= 34 && p.b - viewL <= W + 12 && <span className="tl-grip end" data-grip="end" title="Drag to change when it ended" />}
                <span className="tl-name" style={p.label === 'in' ? { paddingLeft: 8 + Math.max(0, -from) } : { maxWidth: p.name }}>
                  {p.x.e.name}
                  {secret && <span className="sr-only">{secret}</span>}
                </span>
              </button>
            )
          })}
        {width > 0 &&
          clusters.map((k) =>
            k.at < viewL - 30 || k.at > viewL + W + 30 ? null : (
              <button
                key={k.key}
                className={`tl-more ${k.items.every((x) => picked.includes(x.e.id)) ? 'on' : ''}`}
                aria-pressed={k.items.every((x) => picked.includes(x.e.id))}
                style={{ left: k.at - viewL, top: HEAD + lanes * laneH }}
                onClick={() => openCluster(k)}
                title={`${k.items.length} more here: ${k.items.map((x) => x.e.name).join(', ')}`}
              >
                +{k.items.length}
              </button>
            ),
          )}
        {lifted && (
          <div className={`tl-ghost ${lifted.end !== undefined ? 'span' : ''}`} style={{ left: lifted.a, top: top(lifted.p.lane), height: laneH, width: lifted.end !== undefined ? lifted.end - lifted.a : undefined }} aria-hidden="true">
            {lifted.end !== undefined ? <span className="tl-bar" /> : <span className="tl-dot" />}
            {!lifted.finger && <span className="tl-ghost-when">{lifted.words}</span>}
          </div>
        )}
        {/* Under a finger the date stands at the top of the box, where the finger isn't, and always whole. */}
        {lifted?.finger && (
          <div className="tl-hand-when" style={{ minHeight: HEAD - 4 }} aria-hidden="true">
            <span>{lifted.words}</span>
          </div>
        )}
        {width > 0 &&
          marksPlayed.map((m) => {
            const sx = m.at - viewL
            if (sx < -30 || sx > W + 30) return null
            const [first, last] = [m.items[0], m.items[m.items.length - 1]]
            const style = { left: sx, top: HEAD + lanes * laneH + MORE }
            return m.items.length === 1 ? (
              <Link key={m.key} className="tl-played" style={style} to={`${worldPath(world.id)}/s/${first.id}`} title={`Session ${first.number}${first.title ? `: ${first.title}` : ''}, played on ${formatDate(c!, first.worldDate!, false)}`} draggable={false}>
                #{first.number}
              </Link>
            ) : (
              <button
                key={m.key}
                className={`tl-played ${m.items.every((s) => played.includes(s.id)) ? 'on' : ''}`}
                aria-pressed={m.items.every((s) => played.includes(s.id))}
                style={style}
                onClick={() => pickPlayed(m.items.map((s) => s.id))}
                title={`${m.items.length} sessions here: ${m.items.map((s) => `#${s.number}`).join(', ')}`}
              >
                #{first.number}–{last.number}
              </button>
            )
          })}
        <div className="tl-axis" style={{ height: AXIS }}>
          {marks.map((t) =>
            t.sx < -2 || t.sx > W + 2 ? null : (
              <span key={t.key} className={`tl-tick ${t.major ? 'major' : ''}`} style={{ left: t.sx }}>
                {t.text}
              </span>
            ),
          )}
        </div>
        {before.length > 0 && (
          <button className="tl-that-way left" style={{ top: top((lanes - 1) / 2), height: laneH }} onClick={() => goTo(Math.max(...before.map((x) => x.u2 ?? x.u)))} title="Go to the nearest event earlier">
            ← {count(before.length)}
          </button>
        )}
        {beyond.length > 0 && (
          <button className="tl-that-way right" style={{ top: top((lanes - 1) / 2), height: laneH }} onClick={() => goTo(Math.min(...beyond.map((x) => x.u)))} title="Go to the nearest event later">
            {count(beyond.length)} →
          </button>
        )}
        {none && <p className="tl-empty muted">{canAdd ? `Nothing on the line yet. ${onTouch() ? 'Press “+ New event”' : 'Double-click it, or press “+ New event”,'} to add the first event.` : 'No events yet.'}</p>}
      </div>
      <p className="muted small tl-hint">
        {touch ? 'Pinch to zoom from ages down to days, and drag to move.' : 'Scroll to zoom from ages down to days, and drag to move.'}
        {canAdd && !touch && ' Double-click an empty spot to add an event dated there.'}
        {canAdd && touch && (
          <>
            {' '}
            Hold an event for a moment, then drag it, to change its date. <Help topic="timelineHold" />
          </>
        )}{' '}
        An event with an end date is drawn as a bar.{dated.length > 0 && ' The numbers along the foot are sessions, on the day they were played in the world.'}
        {moving && ' Move dates is on: drag an event to change its date.'} <Help topic="timelineLine" />
      </p>
      {playedNow.length > 1 && (
        <div ref={card} className="card tl-card">
          <div className="row spread">
            <h3>{playedNow.length} sessions here</h3>
            <button className="ghost" onClick={() => setPlayed([])} aria-label="Close">
              ×
            </button>
          </div>
          <ul className="tl-list">
            {playedNow.map((s) => (
              <li key={s.id}>
                <Link to={`${worldPath(world.id)}/s/${s.id}`}>
                  Session {s.number}
                  {s.title ? `: ${s.title}` : ''}
                </Link>
                {c && s.worldDate && <span className="muted small"> · {formatDate(c, s.worldDate, false)}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {chosen.length === 1 && (
        <div ref={card} className="tl-card-wrap">
          <EventCard world={world} x={chosen[0]} byId={byId} entities={entities} canEdit={canAdd} onClose={() => setPicked([])} />
        </div>
      )}
      {chosen.length > 1 && (
        <div ref={card} className="card tl-card">
          <div className="row spread">
            <h3>{chosen.length} events here</h3>
            <button className="ghost" onClick={() => setPicked([])} aria-label="Close">
              ×
            </button>
          </div>
          <ul className="tl-list">
            {chosen.map((x) => (
              <li key={x.e.id}>
                <button className="link" onClick={() => setPicked([x.e.id])}>
                  {x.e.name}
                </button>{' '}
                <VisibilityBadge value={x.e.visibility} />
                <span className="muted small"> · {whenOf(world, x.e) || 'no date yet'}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

/** The event picked on the line: when, where, who's in it, and the ways on from here. */
function EventCard({ world, x, byId, entities, canEdit, onClose }: { world: World; x: LineEvent; byId: Map<string, Entity>; entities: Entity[]; canEdit: boolean; onClose: () => void }) {
  const e = x.e
  const where = e.parentId ? byId.get(e.parentId) : undefined
  // Only the world's owner sees who an event involves: a link can hide a name behind other words, which players must not get.
  const { isGM, canSee } = useViewMode()
  const involves = useMemo(() => {
    if (!isGM) return []
    const names = nameIndex(entities)
    const found = new Map<string, Entity>()
    for (const m of `${e.summary}\n${e.body}`.matchAll(/\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g)) {
      const page = names.get(m[1].trim().toLowerCase())
      if (page && page.id !== e.id && page.id !== where?.id) found.set(page.id, page)
    }
    for (const r of e.relations ?? []) {
      const page = byId.get(r.to)
      if (page && page.id !== e.id && page.id !== where?.id) found.set(page.id, page)
    }
    return [...found.values()].slice(0, 6)
  }, [isGM, entities, byId, e, where])
  // The event's own pin, or failing that the pin of the place it happened in; never one players can't see.
  const onMap = useLiveQuery(async () => {
    for (const id of [e.id, e.parentId]) {
      if (!id) continue
      // As the viewer has them: for a player, nothing that isn't on its map yet and no date they don't get (playersPin).
      // (a token stands where someone is now, not where the event was: src/mapTokens.ts)
      const theirs = (list: Pin[]) => list.filter((p) => canSee(p.visibility) && !p.token).flatMap((p) => (isGM ? p : (playersPin(p, world.calendar) ?? [])))
      const pins = theirs(await db.pins.where({ entityId: id }).toArray())
      const maps = await db.maps.bulkGet(pins.map((p) => p.mapId))
      const i = pins.findIndex((p, n) => maps[n] && canSeeMap(maps[n]!, isGM) && (isGM || pinRevealed(maps[n]!.fog, p)))
      if (i < 0) continue
      // A map that changes with time opens on the event's own date: the borders as they stood then.
      const timed = theirs(await db.pins.where({ mapId: maps[i]!.id }).toArray()).some(hasTime)
      const year = yearsIn(e.eventDate, world.calendar).from
      const at = !timed ? undefined : world.calendar && e.eventWhen ? e.eventWhen : year !== undefined ? { year } : undefined
      return `${worldPath(world.id)}/maps/${maps[i]!.id}?pin=${pins[i].id}${at ? `&at=${atParam(at)}` : ''}`
    }
    return undefined
  }, [e.id, e.parentId, e.eventWhen, e.eventDate, isGM, world.id, world.calendar])
  const when = whenOf(world, e)
  return (
    <div className="card tl-card">
      <div className="row spread">
        <h3>
          <Link to={pagePath(world.id, e.id)}>{e.name}</Link> <VisibilityBadge value={e.visibility} />
        </h3>
        <button className="ghost" onClick={onClose} aria-label="Close">
          ×
        </button>
      </div>
      <p className="tl-when">
        {when ? <span className="chip">{when}</span> : <span className="muted small">No date yet: it’s placed by its order in the list.</span>}
        {x.t2 !== undefined && <span className="muted small"> A span of time, drawn as a bar.</span>}
      </p>
      {e.summary && <p className="muted">{linkWordsOnly(e.summary)}</p>}
      {(where || involves.length > 0) && (
        <p className="small">
          {where && (
            <>
              <span className="muted">Where: </span>
              <Link to={pagePath(world.id, where.id)}>{where.name}</Link>
            </>
          )}
          {where && involves.length > 0 && <span className="muted"> · </span>}
          {involves.length > 0 && (
            <>
              <span className="muted">Involves </span>
              {involves.map((p, i) => (
                <span key={p.id}>
                  {i > 0 && ', '}
                  <Link to={pagePath(world.id, p.id)}>{p.name}</Link>
                </span>
              ))}
            </>
          )}
        </p>
      )}
      <div className="row wrap">
        <Link className="button" to={pagePath(world.id, e.id)}>
          Open page
        </Link>
        {canEdit && (
          <Link className="button" to={`${pagePath(world.id, e.id)}?edit=1`}>
            Change its dates
          </Link>
        )}
        {onMap && (
          <Link className="button" to={onMap}>
            Show on map
          </Link>
        )}
      </div>
    </div>
  )
}
