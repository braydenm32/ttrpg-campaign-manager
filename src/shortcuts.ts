import { useEffect } from 'react'

/**
 * The list of keyboard shortcuts for the whole app (FRAME-34): “?” opens it, and so do search
 * (“keyboard shortcuts”), the Lectern's own list and World settings › This device. What it says is in
 * src/shortcutsSheet.tsx, fetched when it is first asked for; src/shortcutsHost.tsx draws it.
 */
export const SHOW_SHORTCUTS = 'show-shortcuts'
export const showShortcuts = () => void window.dispatchEvent(new Event(SHOW_SHORTCUTS))

/** A screen with a “?” list of its own (the Lectern) keeps the key while it is on. */
let kept = 0
export const questionMarkKept = () => kept > 0
export function useKeepsQuestionMark() {
  useEffect(() => {
    kept++
    return () => void kept--
  }, [])
}
