import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { leaveWorld } from '../cloud/players'
import type { World } from '../db'
import { errorText } from '../errorWords'
import { HelpTipsToggle } from '../help'
import { ReportButton } from '../report'
import { sure } from '../review'

/**
 * Leaving a world, at the foot of Me beside “Your name at this table” (the owner's 18e, PLAYERS-11):
 * kept well away from the X-card, which on a laptop sits in the sidebar's foot where this was.
 */
export function LeaveWorld({ world }: { world: World }) {
  const navigate = useNavigate()
  const memberOf = world.shared?.memberOf
  const [error, setError] = useState('')
  if (!memberOf) return null
  return (
    <>
      {/* A phone's player has no More tab now (18h): the help tips switch is here. */}
      <div className="phone-only more-tips">
        <HelpTipsToggle />
      </div>
    <p className="room-leave small">
      <button
        className="link small leave-world"
        onClick={async () => {
          if (
            !(await sure({
              title: 'Leave this world?',
              note: 'It will be removed from this device. Deleted for good: your private notes, your notes on your character, your questions and your GM’s answers, your downtime, your date answers and your stars and wishes. Your character is freed for someone else. A new invite lets you back in, but doesn’t bring any of that back.',
              confirm: 'Leave the world',
              danger: true,
            }))
          )
            return
          setError('')
          try {
            await leaveWorld(memberOf)
          } catch (err) {
            // Still a member, so the world stays here (PLAYERS-4).
            setError(errorText('Couldn’t leave just now, so you’re still in this world. Try again in a moment.', err, 'Couldn’t leave: no connection, so you’re still in this world. Try again when you’re online.'))
            return
          }
          // The front page says it is done (it has no notes along the bottom).
          navigate('/', { state: { left: world.name } })
        }}
      >
        Leave this world
      </button>
      <ReportButton className="link small leave-world" about={{ kind: 'world', world }}>
        Report this world
      </ReportButton>
      <ReportButton className="link small leave-world" about={{ kind: 'problem' }}>
        Report a problem
      </ReportButton>
      {error && (
        <span className="error leave-error" role="alert">
          {error}
        </span>
      )}
    </p>
    </>
  )
}
