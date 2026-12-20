import { useSyncExternalStore } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import type { JumpTarget } from '../jump'

/**
 * The Journal on a phone (the owner's 18a, PLAYERS-6): its parts are tabs, one on screen at a time, so
 * Ask your GM is one tap away instead of a jump and a scroll down a page 3,300 px long. The part is
 * `?at=` in the address, as the laptop's jump row writes it, so a link to a part (“Downtime” on Now,
 * Group notes) and Back land on it. A laptop keeps the one page with its jump row.
 */

const PHONE = '(max-width: 800px)'
const listen = (change: () => void) => {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {}
  const q = window.matchMedia(PHONE)
  q.addEventListener('change', change)
  return () => q.removeEventListener('change', change)
}
const now = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(PHONE).matches

/** True in the app's phone layout, following a turn of the phone. */
export const usePhoneLayout = () => useSyncExternalStore(listen, now, () => false)

/** Places inside a part that a link can name: they open their part. */
const INSIDE: Record<string, string> = { questions: 'ask', suggest: 'ask', downtime: 'ask' }

/** The part showing on a phone: the one the address names (or holds), else the first. */
export function journalPart(at: string | null, parts: JumpTarget[]) {
  const id = at ? (INSIDE[at] ?? at) : ''
  return parts.some((p) => p.id === id) ? id : parts[0]?.id
}

/** The phone's tabs: every part in view at once (they wrap rather than scroll sideways). */
export function JournalTabs({ parts, current }: { parts: JumpTarget[]; current?: string }) {
  const [params, setParams] = useSearchParams()
  const { state } = useLocation()
  return (
    <nav className="journal-tabs" aria-label="Parts of the Journal">
      {parts.map((p) => (
        <button
          key={p.id}
          type="button"
          className={p.id === current ? 'on' : ''}
          aria-current={p.id === current ? 'true' : undefined}
          onClick={() => {
            const next = new URLSearchParams(params)
            next.set('at', p.id)
            setParams(next, { replace: true, state })
            window.scrollTo(0, 0)
          }}
        >
          {p.label}
        </button>
      ))}
    </nav>
  )
}
