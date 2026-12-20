import { useEffect } from 'react'

/**
 * The Lectern on a phone (the owner's answer 10b; the styles are in src/index.css with the phone
 * Lectern's other rules): the turn bar and the row of jump buttons are one bar stuck at the top
 * (`.lectern-stick` in src/pages/Lectern.tsx),
 * then the layouts and the scene (in the Fight layout Initiative first), then the session's strip
 * and the rest; the quick note is a bar fixed at the foot, just above the phone's tabs. On a
 * laptop the bar's box is nothing (`display: contents`), so the page is as it was.
 */

/** A gap at the foot of the screen at least this tall (px) is an on-screen keyboard, not a toolbar. */
const KEYBOARD_AT_LEAST = 120

/**
 * The on-screen keyboard's height as `--keyboard-h` on the page while it is up, so the quick note's
 * bar fixed at the foot rides just above it rather than under it (a browser that shrinks the page
 * for the keyboard needs nothing, and sets nothing). Nothing while the page is zoomed in.
 */
export function useKeyboardLift() {
  useEffect(() => {
    const vv = window.visualViewport
    if (!vv) return
    const root = document.documentElement
    const set = () => {
      const gap = Math.round(window.innerHeight - vv.height - vv.offsetTop)
      if (gap >= KEYBOARD_AT_LEAST && vv.scale < 1.05) root.style.setProperty('--keyboard-h', `${gap}px`)
      else root.style.removeProperty('--keyboard-h')
    }
    set()
    vv.addEventListener('resize', set)
    vv.addEventListener('scroll', set)
    return () => {
      vv.removeEventListener('resize', set)
      vv.removeEventListener('scroll', set)
      root.style.removeProperty('--keyboard-h')
    }
  }, [])
}
