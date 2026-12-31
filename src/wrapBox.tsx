import { lazy, Suspense, useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { presentCharacters } from './attendance'
import type { Entity, Session, World } from './db'
import { jumpTo } from './jump'

// The box is Tonight's own (src/tonight/WrapUpBox.tsx), fetched when it is first asked for.
const WrapUpBox = lazy(() => import('./tonight/WrapUpBox').then((m) => ({ default: m.WrapUpBox })))

/** What a “Wrap up” link adds to its address: while the session is being played, the two-minute box comes up over the page. */
export const BOX = 'box=1'

/**
 * The two-minute box over Wrap up (JOURNEYS-8): every “Wrap up” lands here with `box=1`, and while the session is
 * being played the box is what the GM sees first, on the Desk, the campaign's page and the Wrap up tab alike. Its
 * “The whole checklist” is the page under it. The address gives the word up at once, so Back or a reload never brings
 * the box up again, and at any other stage nothing comes up.
 */
export function WrapBoxHere({ session, world, entities, playing }: { session: Session; world: World; entities: Entity[]; playing: boolean }) {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const asked = params.get('box') === '1'
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!asked) return
    if (playing) setOpen(true)
    const left = new URLSearchParams(params)
    left.delete('box')
    navigate({ search: `?${left}` }, { replace: true })
    // Only when an address asks.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked])
  if (!open) return null
  return (
    <Suspense fallback={null}>
      <WrapUpBox
        session={session}
        world={world}
        party={presentCharacters(session, entities)}
        onClose={() => setOpen(false)}
        wholeChecklist={() => {
          setOpen(false)
          requestAnimationFrame(() => jumpTo('finish'))
        }}
      />
    </Suspense>
  )
}
