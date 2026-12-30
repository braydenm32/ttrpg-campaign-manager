import { forwardRef, useImperativeHandle, useLayoutEffect, useRef, type PointerEvent as ReactPointerEvent, type RefObject, type TextareaHTMLAttributes } from 'react'
import { forDevice } from './onPhone'

/**
 * Text boxes you can drag taller. Every box has a grip along its bottom edge: drag it to make the
 * box as tall as you like, double-click it to fit the text. The height is remembered for that box
 * on this device (never in the world, so it doesn't sync and players never get it).
 */
const KEY = 'box.height.'
const LEAST = 44

const keyOf = (name: string) => KEY + name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 48)

function saved(name: string): number | null {
  try {
    const n = Number(localStorage.getItem(keyOf(name)))
    return Number.isFinite(n) && n >= LEAST ? n : null
  } catch {
    return null
  }
}
function keep(name: string, height: number | null) {
  try {
    if (height === null) localStorage.removeItem(keyOf(name))
    else localStorage.setItem(keyOf(name), String(Math.round(height)))
  } catch {
    // Storage blocked: the height lasts until the page is left.
  }
}

/** The most a box may be dragged to: a little less than the window, so the grip stays in reach. */
const most = () => Math.max(LEAST * 3, window.innerHeight - 96)

/**
 * The grip itself. `target` is the box it stretches. A text box keeps the height it's given and
 * scrolls inside; with `fit="auto"` (the formatted editor) fitting the text hands the height back
 * to the text, so the box grows as you write again.
 */
export function Grip({ target, name, fit = 'text' }: { target: RefObject<HTMLElement | null>; name: string; fit?: 'text' | 'auto' }) {
  const drag = useRef<{ y: number; h: number } | null>(null)

  const apply = (h: number | null) => {
    const el = target.current
    if (!el) return
    el.style.height = h === null ? '' : `${h}px`
    if (fit === 'auto') el.style.overflowY = h === null ? '' : 'auto'
    // On a phone text boxes grow with their text (field-sizing); a height you chose wins over that.
    el.style.maxHeight = h === null ? '' : 'none'
  }

  useLayoutEffect(() => {
    apply(saved(name))
    // Only when the box itself changes: a re-render must not undo a drag in progress.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name])

  const down = (e: ReactPointerEvent<HTMLSpanElement>) => {
    const el = target.current
    if (!el) return
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { y: e.clientY, h: el.getBoundingClientRect().height }
  }
  const move = (e: ReactPointerEvent<HTMLSpanElement>) => {
    if (!drag.current) return
    apply(Math.min(most(), Math.max(LEAST, drag.current.h + e.clientY - drag.current.y)))
  }
  const up = () => {
    if (!drag.current) return
    drag.current = null
    const el = target.current
    if (el) keep(name, el.getBoundingClientRect().height)
  }
  const fitText = () => {
    const el = target.current
    if (!el) return
    if (fit === 'auto') {
      apply(null)
      keep(name, null)
      return
    }
    el.style.height = 'auto'
    const h = Math.min(most(), Math.max(LEAST, el.scrollHeight + 2))
    apply(h)
    keep(name, h)
  }

  return (
    <span
      className="grip"
      aria-hidden="true"
      title={forDevice('Drag to make this box taller or shorter. Double-click to fit the text.')}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onDoubleClick={fitText}
      // Inside a <label> a click would otherwise jump into the box.
      onClick={(e) => e.preventDefault()}
    >
      <span className="grip-bar" />
    </span>
  )
}

/** A plain text box with the grip. `box` names it for remembering its height; without one its label or hint is used. */
export const TextArea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement> & { box?: string }>(function TextArea({ box, ...rest }, ref) {
  const el = useRef<HTMLTextAreaElement>(null)
  useImperativeHandle(ref, () => el.current as HTMLTextAreaElement)
  const name = box ?? rest['aria-label'] ?? rest.placeholder ?? 'text'
  return (
    <span className="stretch">
      <textarea ref={el} {...rest} />
      <Grip target={el} name={name} />
    </span>
  )
})
