import { useCallback, useEffect, useState } from 'react'
import { useAuthSession } from '../cloud/auth'
import { listPlayers } from '../cloud/players'
import type { World } from '../db'

const NO_ONE: ReadonlySet<string> = new Set()

export interface Owner {
  userId: string
  name: string
  notes: string
  mine: boolean
  /** Asked for, but the GM hasn't approved it yet. */
  pending: boolean
}

/**
 * Who plays which character. In a world you joined as a player this comes with the world;
 * in your own synced world it's fetched from the cloud.
 */
export function useCharacterOwners(world: World | undefined | null) {
  const { user } = useAuthSession()
  const [fetched, setFetched] = useState<{ owners: Map<string, Owner>; members: Set<string> }>()
  const memberOf = world?.shared?.memberOf
  const gmCloud = !world?.shared && world?.cloud?.enabled && user ? world.id : undefined

  const reload = useCallback(async () => {
    if (!gmCloud) return
    try {
      const { members, claims } = await listPlayers(gmCloud)
      const names = new Map(members.map((m) => [m.userId, m.name]))
      setFetched({
        owners: new Map(claims.map((c) => [c.entityId, { userId: c.userId, name: names.get(c.userId) ?? 'A player', notes: c.notes, mine: false, pending: !c.approved }])),
        members: new Set(members.map((m) => m.userId)),
      })
    } catch {
      // Offline: no ownership info for now.
    }
  }, [gmCloud])
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    reload()
  }, [reload])

  if (memberOf) {
    const s = world!.shared!
    const names = new Map((s.members ?? []).map((m) => [m.userId, m.name || 'A player']))
    const owners = new Map(
      (s.claims ?? []).map((c) => [c.entityId, { userId: c.userId, name: names.get(c.userId) ?? 'A player', notes: c.notes, mine: c.userId === s.me, pending: c.approved === false }]),
    )
    return { owners, members: new Set((s.members ?? []).map((m) => m.userId)), memberOf, reload: async () => {} }
  }
  // (members: who has joined, by user id, for the GM; empty until the cloud has answered)
  return { owners: fetched?.owners ?? new Map<string, Owner>(), members: fetched?.members ?? NO_ONE, memberOf: undefined, reload }
}

