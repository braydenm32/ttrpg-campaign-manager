import { useEffect, useState } from 'react'
import type { World } from './db'

/**
 * Whether anybody can see what the GM shows (SESSION-28). In a world kept only on this device there are no
 * players' phones, so it is the table screen or nothing: a new GM read “is on the players' screens” and
 * turned round to an empty wall. A table screen holds a lock for as long as it is open (the browser lets go
 * of it by itself when the tab or window closes, however it closes), and whoever wants to know asks which
 * locks are held. A browser without locks is given the benefit of the doubt. Nothing leaves the device.
 */
const lockOf = (worldId: string) => `atlas.tableScreen.${worldId}`

/** On a table screen, while it is open. */
export function useScreenOpen(worldId: string | undefined) {
  useEffect(() => {
    if (!worldId || typeof navigator.locks?.request !== 'function') return
    let close = () => {}
    const open = new Promise<void>((done) => (close = done))
    const stop = new AbortController()
    navigator.locks.request(lockOf(worldId), { mode: 'shared', signal: stop.signal }, () => open).catch(() => undefined)
    return () => {
      stop.abort()
      close()
    }
  }, [worldId])
}

/** Whether players' phones, or a table screen open on this device, can show it now. */
export async function somebodySees(world: Pick<World, 'id' | 'cloud'> | undefined) {
  if (!world || world.cloud?.enabled || typeof navigator.locks?.query !== 'function') return true
  try {
    return !!(await navigator.locks.query()).held?.some((l) => l.name === lockOf(world.id))
  } catch {
    return true
  }
}

/** The same for words that stay on the screen: looked at again every few seconds, since a tab closing tells nobody. `on` is whether anything is up at all. */
export function useSomebodySees(world: Pick<World, 'id' | 'cloud'>, on: boolean) {
  const [seen, setSeen] = useState(true)
  const { id } = world
  const synced = !!world.cloud?.enabled
  useEffect(() => {
    if (!on || synced) return
    let live = true
    const look = () => void somebodySees({ id }).then((v) => live && setSeen(v))
    look()
    const t = setInterval(look, 3000)
    return () => {
      live = false
      clearInterval(t)
    }
  }, [id, synced, on])
  return synced || !on || seen
}

/** The end of the note after something is put up, when nobody has a screen to see it on. */
export const READY_TO_SHOW = 'ready to show. Open the table screen to see it.'
