import { useSyncExternalStore } from 'react'

/**
 * "Usable with a touchscreen" beside the one "Table screen" button (13c, 13.1a, 13.2a, December 2026):
 * the GM's own choice for this device, never in a world. Unticked, the button opens the table screen
 * for a TV (/screen/<world>); ticked, the same button opens it with touch on, which is the master
 * screen as it was built (/master/<world>, a window of its own: src/masterScreen.tsx). Nobody at the
 * table can change it: it is only offered in the GM's own app, never on either screen.
 */

const KEY = 'atlas.tableTouch'
const listeners = new Set<() => void>()
/** What was set while this tab is open, for when storage is blocked. */
let here: boolean | undefined

/** Whether "Usable with a touchscreen" is ticked on this device. */
export function tableTouch() {
  if (here !== undefined) return here
  try {
    return localStorage.getItem(KEY) === '1'
  } catch {
    return false
  }
}

export function setTableTouch(on: boolean) {
  try {
    if (on) localStorage.setItem(KEY, '1')
    else localStorage.removeItem(KEY)
    // Kept: every tab of this device follows (its storage event tells the others).
    here = undefined
  } catch {
    // Private window or storage blocked: it lasts until the page closes.
    here = on
  }
  listeners.forEach((l) => l())
}

/** The tick as this device has it, following a change made here or in another tab. */
export function useTableTouch() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      const heard = (e: StorageEvent) => {
        if (e.key === KEY || e.key === null) l()
      }
      window.addEventListener('storage', heard)
      return () => {
        listeners.delete(l)
        window.removeEventListener('storage', heard)
      }
    },
    tableTouch,
    () => false,
  )
}
