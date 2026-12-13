import Dexie from 'dexie'
import { useEffect, useState } from 'react'

/** What the live pins are made from: a write to any of these in any window of this device works them out again (useWritesTo). */
export const LIVE_PIN_TABLES = ['pins', 'maps', 'sessions', 'worlds', 'entities'] as const

/**
 * A number that goes up a moment after any window of this device writes to one of these tables (as
 * Dexie tells every window), for a live query to depend on. Dexie's own watch of a query can miss a
 * write made in another window (one query's cached reads shared with another's), and the window keeping
 * a map live, or the master screen, must never wait for an unrelated change to send or draw a move made
 * in the other.
 */
export function useWritesTo(tables: readonly string[], on = true) {
  const [n, setN] = useState(0)
  const key = tables.join(',')
  useEffect(() => {
    if (!on) return
    const watched = key.split(',')
    let soon: ReturnType<typeof setTimeout> | undefined
    const heard = (parts: Record<string, unknown>) => {
      if (soon || !Object.keys(parts ?? {}).some((k) => watched.includes(k.split('/')[3]))) return
      soon = setTimeout(() => {
        soon = undefined
        setN((x) => x + 1)
      }, 50)
    }
    Dexie.on('storagemutated', heard)
    return () => {
      Dexie.on('storagemutated').unsubscribe(heard)
      clearTimeout(soon)
    }
  }, [key, on])
  return n
}
