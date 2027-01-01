import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import { useLocation, useNavigationType, useSearchParams } from 'react-router-dom'
import { Help, type HelpTopic } from './help'

/**
 * Keeping your place on long screens: a row of buttons that jumps to each part (sticky under the
 * top bar, mostly for phones), and the scroll position kept per step in the browser's history, so
 * Back from a page you opened lands where you were, not at the top.
 */

export interface JumpTarget {
  /** The element's id on the page (and the `at=` word in the address). */
  id: string
  label: string
  /** Opens a folded panel before jumping to it. */
  open?: () => void
}

/** How a scroll written in code moves: a glide, or at once where the device asks for less motion (POLISH-15). */
export const glide = (): ScrollBehavior => (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth')

/** Scrolls to a part of the screen, leaving room for the top bar and the jump row. */
export function jumpTo(id: string) {
  const el = document.getElementById(id)
  if (!el) return false
  el.scrollIntoView({ block: 'start' })
  return true
}

/**
 * The jump row. The part you jumped to goes in the address (`?at=fight`, replacing this step, not
 * adding one), so a reload or Back lands on it again. `current` lights the part on screen now.
 */
export function JumpRow({ targets, label, className = '', help }: { targets: JumpTarget[]; label: string; className?: string; help?: HelpTopic }) {
  const [params, setParams] = useSearchParams()
  // Kept as the step had it (the page editor's `fromPage`, so Save still steps back to the page).
  const { state } = useLocation()
  const at = params.get('at')
  const row = useRef<HTMLElement>(null)
  useCutEdges(row)
  return (
    <nav className={`jump-row ${className}`} aria-label={label} ref={row}>
      {targets.map((t) => (
        <button
          key={t.id}
          type="button"
          className={at === t.id ? 'on' : ''}
          aria-current={at === t.id ? 'true' : undefined}
          onClick={() => {
            t.open?.()
            const next = new URLSearchParams(params)
            next.set('at', t.id)
            setParams(next, { replace: true, state })
            // After the panel opens (if it was folded).
            requestAnimationFrame(() => jumpTo(t.id))
          }}
        >
          {t.label}
        </button>
      ))}
      {help && <Help topic={help} keep />}
    </nav>
  )
}

/**
 * A row that scrolls sideways fades at an edge where there is more to scroll to (`data-cut`: left,
 * right or both), as the sidebar's list does, and the fade goes once it is scrolled to the end (POLISH-10).
 */
export function useCutEdges(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const box = ref.current
    if (!box) return
    const cut = () => {
      const left = box.scrollLeft > 2
      // (a row's own “?” stays in sight at its end, so there is more only where a part runs in under it)
      const help = box.querySelector(':scope > .help')
      const part = help?.previousElementSibling
      const right = help && part ? part.getBoundingClientRect().right - help.getBoundingClientRect().left > 8 : box.scrollWidth - box.clientWidth - box.scrollLeft > 2
      const v = [left && 'left', right && 'right'].filter(Boolean).join(' ')
      if (v) box.setAttribute('data-cut', v)
      else box.removeAttribute('data-cut')
    }
    cut()
    box.addEventListener('scroll', cut, { passive: true })
    const watcher = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(cut) : undefined
    watcher?.observe(box)
    const changes = typeof MutationObserver !== 'undefined' ? new MutationObserver(cut) : undefined
    changes?.observe(box, { childList: true, subtree: true, characterData: true })
    return () => {
      box.removeEventListener('scroll', cut)
      watcher?.disconnect()
      changes?.disconnect()
    }
  }, [ref])
}

const scrollKey = (key: string) => `scroll.${key}`

/** What a person does that makes the scroll theirs from then on. */
const TAKES_OVER = ['pointerdown', 'wheel', 'touchmove', 'keydown'] as const

/**
 * Remembers how far down this step of history was scrolled, and puts it back when you come back to
 * it (Back, or a reload). `ready` says the screen has drawn its content, so there's somewhere to
 * scroll to. Without a remembered place, an `at=` in the address (or the screen's own `part`) jumps to that part instead.
 *
 * Arriving by a link is a new step, with no place of its own to remember: the window is still as
 * far down as the screen just left (a tile low on the Toolbox), and that gets written down as this
 * step's place while the new screen is drawn. So on arriving, the part named in the address comes
 * first; a remembered place only counts on coming back.
 *
 * The place is looked up as the step begins, before anything scrolls on it, and once the person presses,
 * types or scrolls the window is theirs: a page whose details arrive a moment after its first words
 * mustn't pull back someone who has already gone down it and opened a form there.
 */
export function useKeepScroll(ready: boolean, part?: string) {
  const { key: step, pathname } = useLocation()
  // Every tab's first step is called “default”, so an address typed over another one would open as far
  // down as the last screen was (PAGES-33): that step's place is kept with its address.
  const key = step === 'default' ? `default.${pathname}` : step
  const how = useNavigationType()
  const back = how === 'POP'
  const [params] = useSearchParams()
  // `part`: the screen's own part to arrive at (Wrap up's checklist for ?end=1), as an `at=` would.
  const at = params.get('at') ?? part ?? null
  const done = useRef<string | undefined>(undefined)
  const start = useRef({ saved: 0, theirs: false })
  useLayoutEffect(() => {
    const here = { saved: 0, theirs: false }
    start.current = here
    try {
      here.saved = Number(sessionStorage.getItem(scrollKey(key))) || 0
    } catch {
      // Storage blocked: start at the top.
    }
    const take = () => void (here.theirs = true)
    for (const kind of TAKES_OVER) window.addEventListener(kind, take, { capture: true, passive: true })
    return () => {
      for (const kind of TAKES_OVER) window.removeEventListener(kind, take, { capture: true })
    }
  }, [key])
  useEffect(() => {
    if (!ready || done.current === key) return
    done.current = key
    const visit = start.current
    let saved = visit.saved
    // Twice: once now, and once more after pictures and folded panels have settled.
    // Arriving by a link never takes the last screen's scroll: the part named, else the top. Only a
    // new step is an arrival: a filter or a find box swapping the address (replace) stays where it is.
    const arrived = how === 'PUSH'
    if (at && !back) saved = 0
    if (arrived) saved = 0
    const go = () => (visit.theirs ? undefined : saved > 0 ? window.scrollTo(0, saved) : at ? jumpTo(at) : arrived ? window.scrollTo(0, 0) : undefined)
    requestAnimationFrame(go)
    const later = setTimeout(go, 250)
    return () => clearTimeout(later)
  }, [ready, key, at, back])
  useEffect(() => {
    let frame = 0
    const save = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        // Only for this step: while moving to another, the old screen's last scroll doesn't count.
        if (window.history.state?.key !== step && step !== 'default') return
        try {
          sessionStorage.setItem(scrollKey(key), String(Math.round(window.scrollY)))
        } catch {
          // Not remembered this time.
        }
      })
    }
    window.addEventListener('scroll', save, { passive: true })
    return () => {
      window.removeEventListener('scroll', save)
      cancelAnimationFrame(frame)
    }
  }, [key, step])
}
