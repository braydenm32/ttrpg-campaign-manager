import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { HandWaving, X } from '@phosphor-icons/react'
import { Ico } from '../icons'
import { onPhone } from '../onPhone'
import { worldPath } from '../paths'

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

/** Shows the welcome again (the link at the foot of Now, or of a public link's front page). */
export function showWelcomeAgain(worldId: string) {
  try {
    localStorage.removeItem(key(worldId))
  } catch {
    // Storage blocked: it shows until the page is left anyway.
  }
  window.dispatchEvent(new CustomEvent(AGAIN, { detail: worldId }))
}

export function RoomWelcome({ worldId, worldName, reader, noCharacter }: { worldId: string; worldName: string; reader?: boolean; noCharacter?: boolean }) {
  const [hidden, setHidden] = useState(() => seen(worldId))
  useEffect(() => {
    const again = (e: Event) => {
      if ((e as CustomEvent).detail !== worldId) return
      setHidden(false)
      window.scrollTo(0, 0)
    }
    window.addEventListener(AGAIN, again)
    return () => window.removeEventListener(AGAIN, again)
  }, [worldId])
  if (hidden) return null
  const close = () => {
    try {
      localStorage.setItem(key(worldId), '1')
    } catch {
      // A private window: hidden until the next visit.
    }
    setHidden(true)
  }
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
          {noCharacter && (
            <p>
              First, <Link to={`${worldPath(worldId)}?tab=me`}>choose your character</Link>.
            </p>
          )}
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
