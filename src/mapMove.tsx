import { ArrowsOutCardinal } from '@phosphor-icons/react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useMap } from 'react-leaflet'
import { dragWords, followDrag, viaOf, type TokenGround, type TokenSize } from './mapTokens.ts'
import { Help } from './help'
import { Ico } from './icons'
import { keepFocus } from './keepFocus'
import { forDevice, onPhone } from './onPhone'
import { glide } from './jump'
import { MOVES } from './mapPinKeys'
import './mapMove.css'

/**
 * Moving a pin or a token without dragging it (A11Y-3, question 25): Move on its card, then a press where it
 * goes; or the arrow keys, a square (or a hex) at a time, then Enter. Until it is put down it is only carried
 * on this screen: nothing is written, and Escape leaves it where it was. Putting it down hands `put` the spot
 * and the way it went, exactly as letting go of a drag does, so the GM's own write, Party's view, the walls,
 * the turn's feet and the referee over a player's move are the drag's own (docs/notes/tokens.md).
 */

type Point = [number, number]

/** What may be moved: a token steps from square to square, a pin goes where it is put. */
export interface Movable {
  id: string
  name: string
  at: Point
  token?: { size?: TokenSize; speed?: number; before?: number; whose: 'your' | 'its' }
}

export interface Carried extends Movable {
  from: Point
  /** The spots it went through, from where it stood (as a drag's: followDrag). */
  path: Point[]
}

export interface Carrying {
  carried?: Carried
  begin: (thing: Movable) => void
  /** One press of an arrow key: `by` is a step up and to the right in screen terms, `px` how many map units a pin goes. */
  step: (thing: Movable | undefined, by: Point, px: number) => void
  /** Put down at a spot (pressed), or where the arrow keys brought it. */
  drop: (at?: Point) => void
  cancel: () => void
}

/** `put`: what a drag of this very thing would call when it is let go. */
export function useCarry({ ground, size, put }: { ground?: TokenGround; size: Point; put: (thing: Carried, at: Point, via: Point[]) => void }): Carrying {
  const [carried, setCarried] = useState<Carried>()
  // What it was begun from, so the focus goes back there.
  const from = useRef<HTMLElement | null>(null)
  const latest = useRef({ carried, ground, size, put })
  useLayoutEffect(() => {
    latest.current = { carried, ground, size, put }
  })
  const set = useCallback((c: Carried | undefined) => {
    latest.current.carried = c
    setCarried(c)
  }, [])
  const start = useCallback((t: Movable): Carried => {
    from.current = document.activeElement as HTMLElement | null
    const g = latest.current.ground
    return { ...t, from: t.at, path: t.token && g ? followDrag(g.spots(t.token.size), [], t.at, g.size) : [t.at] }
  }, [])
  const goTo = useCallback((c: Carried, to: Point): Carried => {
    const { ground: g, size: [h, w] } = latest.current
    const inside: Point = [Math.min(h, Math.max(0, to[0])), Math.min(w, Math.max(0, to[1]))]
    if (!c.token || !g) return { ...c, at: inside }
    return { ...c, at: g.snap(inside, c.token.size), path: followDrag(g.spots(c.token.size), c.path, inside, g.size) }
  }, [])
  const over = useCallback(() => {
    set(undefined)
    const back = from.current
    keepFocus(() => (back?.isConnected ? back : document.querySelector<HTMLElement>('.move-it')))
  }, [set])
  const begin = useCallback((t: Movable) => set(start(t)), [set, start])
  const step = useCallback(
    (thing: Movable | undefined, [up, right]: Point, px: number) => {
      const c = latest.current.carried ?? (thing && start(thing))
      if (!c) return
      const g = latest.current.ground
      const spots = c.token && g?.spots(c.token.size)
      const by = spots?.kind === 'squares' ? spots.size : spots?.kind === 'hexes' ? Math.sqrt(3) * spots.hexes.size : px
      let next = goTo(c, [c.at[0] + up * by, c.at[1] + right * by])
      // (between two hexes a step can land back on the same one: half as far again reaches the next)
      if (spots?.kind === 'hexes' && next.at[0] === c.at[0] && next.at[1] === c.at[1]) next = goTo(c, [c.at[0] + up * by * 1.5, c.at[1] + right * by * 1.5])
      set(next)
    },
    [goTo, set, start],
  )
  const drop = useCallback(
    (at?: Point) => {
      const c = latest.current.carried
      if (!c) return
      const end = at ? goTo(c, at) : c
      over()
      const still = Math.abs(end.at[0] - c.from[0]) < 1e-6 && Math.abs(end.at[1] - c.from[1]) < 1e-6
      if (!still) latest.current.put(end, end.at, viaOf(end.path))
    },
    [goTo, over],
  )
  return { carried, begin, step, drop, cancel: over }
}

const ARROWS: Record<string, Point> = { ArrowUp: [1, 0], ArrowDown: [-1, 0], ArrowRight: [0, 1], ArrowLeft: [0, -1] }
const typing = (el: Element | null) => !!el?.closest?.('input:not([type="checkbox"], [type="radio"]), textarea, select, [contenteditable]:not([contenteditable="false"])')

/**
 * The keys, inside the map: while something is carried the arrows move it from anywhere on the screen but a
 * box being typed in; before that, only while the focus is on the map or on the very thing picked (`picked`),
 * so the arrows still move the map, a list and the page as before. Hears them before Leaflet does.
 */
export function CarryKeys({ carry, picked }: { carry: Carrying; picked: (focus: Element) => Movable | undefined }) {
  const map = useMap()
  const latest = useRef({ carry, picked })
  useLayoutEffect(() => {
    latest.current = { carry, picked }
  })
  const at = carry.carried?.at
  // Carried out of the window, the map follows it.
  useEffect(() => {
    if (at) map.panInside(at, { padding: [70, 70], animate: glide() === 'smooth' })
  }, [map, at])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return
      const el = e.target as Element | null
      if (!el || typing(el)) return
      // (a box open over the map has its own keys; a player's full-screen map is itself a box, with the map inside)
      const box = el.closest?.('[role="dialog"]')
      if (box && !box.contains(map.getContainer())) return
      const { carry: c, picked: find } = latest.current
      const stop = () => {
        e.preventDefault()
        e.stopImmediatePropagation()
      }
      const by = ARROWS[e.key]
      if (by) {
        const thing = c.carried ? undefined : map.getContainer().contains(el) ? find(el) : undefined
        if (!c.carried && !thing) return
        stop()
        // (a pin steps 10 px of the screen, five times that with Shift: finer the closer you look)
        return c.step(thing, by, (e.shiftKey ? 50 : 10) / 2 ** map.getZoom())
      }
      if (!c.carried) return
      if (e.key === 'Escape') {
        stop()
        c.cancel()
      } else if ((e.key === 'Enter' || e.key === ' ') && !el.closest('.carry-bar button')) {
        stop()
        if (!e.repeat) c.drop()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [map])
  return null
}

/** What the arrow keys move with this in focus: the picked thing when the focus is on the map itself, or the pin or token under the focus (its element carries its id: MOVES). */
export const focusOn = (focus: Element, picked: Movable | undefined, of: (id: string) => Movable | undefined) => {
  if (focus.classList.contains('leaflet-container')) return picked
  const id = focus.getAttribute(MOVES)
  return id ? of(id) : undefined
}

/** Move, on the card of what is picked. */
export function MoveButton({ onClick, disabled }: { onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" className="move-it" onClick={onClick} disabled={disabled} title={forDevice('Move it without dragging: press this, then click where it goes')}>
      <Ico as={ArrowsOutCardinal} /> Move
    </button>
  )
}

/** The strip over the map while something is carried: what it is, how far it has gone, and the two ways out. */
export function CarryBar({ carry, ground }: { carry: Carrying; ground?: TokenGround }) {
  const c = carry.carried
  const bar = useRef<HTMLDivElement>(null)
  const id = c?.id
  // The focus comes to the strip, so a keyboard is on the map's side of the screen and a screen reader reads what to do.
  useEffect(() => {
    if (id) bar.current?.focus({ preventScroll: true })
  }, [id])
  if (!c) return null
  const moved = c.at[0] !== c.from[0] || c.at[1] !== c.from[1]
  const far = c.token && ground ? dragWords(ground.way, c.path, c.at, c.token.speed, c.token.whose, c.token.before) : undefined
  return (
    <div ref={bar} className="carry-bar" role="group" aria-label={`Moving ${c.name}`} tabIndex={-1}>
      <span className="carry-words">
        <span>
          Moving <b>{c.name}</b> <Help topic="moveIt" />
        </span>
        <small>{onPhone() ? 'Tap where it goes.' : forDevice('Click where it goes, or use the arrow keys and Enter.')}</small>
      </span>
      <span className={`carry-far${far?.over ? ' over' : ''}`} role="status">
        {far?.text ?? ''}
      </span>
      <span className="row">
        <button type="button" onClick={carry.cancel}>
          Cancel
        </button>
        {moved && (
          <button type="button" className="primary" onClick={() => carry.drop()}>
            Put it here
          </button>
        )}
      </span>
    </div>
  )
}


/** A token a player may move, from the keyboard: its name, a stop for Tab, and Enter as a touch on it. (The GM's map has usePinKeys for this, which also leads into the card.) */
export const tokenKeys = (id: string, name: string, press: () => void) => ({
  add: (e: { target: { getElement?: () => HTMLElement | undefined } }) => {
    const el = e.target.getElement?.()
    if (!el) return
    el.setAttribute('role', 'button')
    el.setAttribute('tabindex', '0')
    el.setAttribute('aria-label', name)
    el.setAttribute(MOVES, id)
  },
  keydown: (e: unknown) => {
    const k = (e as { originalEvent: KeyboardEvent }).originalEvent
    if (k.key !== 'Enter' && k.key !== ' ') return
    k.preventDefault()
    k.stopPropagation()
    if (!k.repeat) press()
  },
})
