import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Play } from '@phosphor-icons/react'
import { db, type World } from '../db'
import { Help } from '../help'
import { Ico } from '../icons'
import { exampleOf } from '../example/load'
import { myRole } from '../cloud/players'
import { startWalk, walkAllowed, writeWalk, useWalk } from './walk'

/**
 * The light half of Your first game (src/firstGame/FirstGame.tsx): whether the walk is showing on this
 * device, and Getting started's offer of it. These load with the Desk; the walk and its one page
 * (FirstGame.tsx, the big half) load only when the walk is showing, and Getting started's lead while it
 * waits (lead.tsx) only then.
 */

/** Who is asking: a co-GM's device isn't offered the walk (the owner set the world up; decided conservatively). */
function useCoGm(world: World | null | undefined) {
  const cloud = !!world?.cloud?.enabled
  const id = world?.id
  const [role, setRole] = useState<{ id: string; coGm: boolean }>()
  useEffect(() => {
    if (!cloud || !id) return
    let gone = false
    myRole(id).then(
      (r) => !gone && setRole({ id, coGm: r === 'gm' || r === 'player' }),
      () => !gone && setRole({ id, coGm: false }),
    )
    return () => void (gone = true)
  }, [cloud, id])
  if (!world) return undefined
  if (!cloud) return false
  return role?.id === world.id ? role.coGm : undefined
}

/**
 * The walk for this world as the Desk should treat it: `walk` (null when there is none on this
 * device), `allowed` (may it be shown or offered here; undefined while that is still being read, or
 * when there is no walk and `offer` is off) and `showing`, the shape to draw in place of the Desk
 * (full screen or the one page), if any. Nothing is asked of the world while there is no walk on this
 * device and none is to be offered, so an ordinary Desk pays nothing for it.
 */
export function useFirstGame(world: World | null | undefined, offer = false) {
  const walk = useWalk(world?.id)
  const need = !!world && (!!walk || offer)
  const sessions = useLiveQuery(async () => (need && world ? (await db.sessions.where({ worldId: world.id }).toArray()).map((s) => ({ id: s.id, startedAt: s.startedAt })) : undefined), [need, world?.id])
  const coGm = useCoGm(need ? world : null)
  // The walk's session started (from here or anywhere else): the walk is over.
  const started = !!walk?.sessionId && !!sessions?.find((s) => s.id === walk.sessionId)?.startedAt
  useEffect(() => {
    if (world && started && walk && walk.state !== 'done') writeWalk(world.id, { state: 'done' })
  }, [world, started, walk])
  if (!world || !need || sessions === undefined || coGm === undefined) return { walk, allowed: undefined, showing: undefined, loading: need && !!walk && (walk.state === 'on' || walk.state === 'page') }
  const allowed = walkAllowed({ example: !!exampleOf(world) || !!world.sample || !!world.example, joined: !!world.shared, coGm, hideGame: !!world.hideGame, sessions, walk })
  const showing = allowed && walk && !started && (walk.state === 'on' || walk.state === 'page') ? walk : undefined
  return { walk, allowed, showing, loading: false }
}

// ---------- in Getting started, while it waits ----------

/** In Getting started's lead, in a game world with no session yet: the walk offered beside the step's own button. */
export function FirstGameOffer({ world, campaignId }: { world: World; campaignId?: string }) {
  return (
    <p className="fg-offer small">
      <span className="muted">Or set up your first game in six short steps, ending on the day you play.</span>{' '}
      <button type="button" className="small" onClick={() => startWalk(world.id, 'on', campaignId)}>
        <Ico as={Play} /> Set it up step by step
      </button>{' '}
      <Help topic="firstGame" />
    </p>
  )
}
