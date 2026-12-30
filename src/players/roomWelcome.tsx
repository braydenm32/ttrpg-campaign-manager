import { useEffect, useSyncExternalStore } from 'react'
import { HandWaving, X } from '@phosphor-icons/react'
import { Ico } from '../icons'
import { onPhone } from '../onPhone'

/**
 * A first word for someone new to a world (the owner's 18d, PLAYERS-7): what the place is and what
 * each tab holds, once per world on this device (localStorage `atlas.welcome.<world>`), with a link
 * that brings it back (`WelcomeAgain`). A player gets the Common Room's tabs; a reader (a public link,
 * or the owner previewing a world with no game) gets words for reading a world.
 */

const key = (worldId: string) => `atlas.welcome.${worldId}`
const AGAIN = 'atlas-welcome-again'

const seen = (worldId: string) => {
  try {
    return localStorage.getItem(key(worldId)) === '1'
  } catch {
    return false
  }
}
/** Closed or opened here this visit, for a browser that keeps nothing. */
const thisVisit = new Map<string, boolean>()
const listeners = new Set<() => void>()
const listen = (l: () => void) => (listeners.add(l), () => void listeners.delete(l))
const isOpen = (worldId: string) => thisVisit.get(worldId) ?? !seen(worldId)

/** Whether a world's welcome is up on this device (Now is laid out for someone new while it is). */
export const useWelcomeOpen = (worldId: string) => useSyncExternalStore(listen, () => isOpen(worldId), () => false)

function setOpen(worldId: string, open: boolean) {
  thisVisit.set(worldId, open)
  try {
    if (open) localStorage.removeItem(key(worldId))
    else localStorage.setItem(key(worldId), '1')
  } catch {
    // A private window, or storage blocked: until the page is left.
  }
  for (const l of listeners) l()
}

/** Shows the welcome again (the link at the foot of Now, or of a public link's front page). */
export function showWelcomeAgain(worldId: string) {
  setOpen(worldId, true)
  window.dispatchEvent(new CustomEvent(AGAIN, { detail: worldId }))
}

export function RoomWelcome({ worldId, worldName, reader }: { worldId: string; worldName: string; reader?: boolean }) {
  const open = useWelcomeOpen(worldId)
  useEffect(() => {
    const again = (e: Event) => (e as CustomEvent).detail === worldId && window.scrollTo(0, 0)
    window.addEventListener(AGAIN, again)
    return () => window.removeEventListener(AGAIN, again)
  }, [worldId])
  if (!open) return null
  const close = () => setOpen(worldId, false)
  const phone = onPhone()
  return (
    <section className="card room-welcome" aria-labelledby="room-welcome-title">
      <button type="button" className="ghost small room-welcome-close" aria-label="Close the welcome" title="Close the welcome" onClick={close}>
        <Ico as={X} />
      </button>
      <h2 id="room-welcome-title">
        <Ico as={HandWaving} /> Welcome to {worldName || 'this world'}
      </h2>
      {reader ? (
        <>
          <p>This is a world to read. Everything here is what its maker has made public, and it stays up to date as they add more.</p>
          <ul className="room-welcome-tabs">
            <li>
              <b>Places, People and Legends</b> are its pages, one kind each.
            </li>
            <li>
              <b>Maps</b> and the <b>Timeline</b> show where and when.
            </li>
            <li>Search finds any page by name. {phone ? 'The tabs are along the top; slide them for more.' : 'The tabs are down the side.'}</li>
          </ul>
        </>
      ) : (
        <>
          <p>This is your side of the game: what your GM has shown you, kept up to date as they add to it.</p>
          <ul className="room-welcome-tabs">
            <li>
              <b>Now</b>: when you play next, what happened last time, and the game itself while your GM runs it.
            </li>
            <li>
              <b>Me</b>: your character, their numbers and your own notes.
            </li>
            <li>
              <b>Party</b>: who you play with and what the party carries.
            </li>
            <li>
              <b>Journal</b>: leads, notes, handouts and questions for your GM.
            </li>
            <li>
              <b>{phone ? 'World' : 'The World'}</b>: the places, people, maps and history your GM has revealed.
            </li>
          </ul>
        </>
      )}
      <button type="button" className="small" onClick={close}>
        Got it
      </button>
    </section>
  )
}

/** The way back to the welcome. */
export function WelcomeAgain({ worldId, label = 'What’s here?' }: { worldId: string; label?: string }) {
  return (
    <button type="button" className="link" onClick={() => showWelcomeAgain(worldId)}>
      <Ico as={HandWaving} /> {label}
    </button>
  )
}
