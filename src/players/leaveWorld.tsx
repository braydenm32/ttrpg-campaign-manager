import { useNavigate } from 'react-router-dom'
import { leaveWorld } from '../cloud/players'
import type { World } from '../db'
import { HelpTipsToggle } from '../help'
import { sure } from '../review'

/**
 * Leaving a world, at the foot of Me beside “Your name at this table” (the owner's 18e, PLAYERS-11):
 * kept well away from the X-card, which on a laptop sits in the sidebar's foot where this was.
 */
export function LeaveWorld({ world }: { world: World }) {
  const navigate = useNavigate()
  const memberOf = world.shared?.memberOf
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
          await leaveWorld(memberOf)
          // The front page says it is done (it has no notes along the bottom).
          navigate('/', { state: { left: world.name } })
        }}
      >
        Leave this world
      </button>
    </p>
    </>
  )
}
