import { useEffect, useState } from 'react'
import { supabase } from './client'

/**
 * Whether an invite link works, and the world's name, before anyone signs in (`invite_check`,
 * 20261231205000_invite_check.sql). 'dead' for a link that is wrong, turned off, replaced, used up or run
 * out (the server gives them all the same answer); undefined while it isn't known: still asking,
 * offline, or a server without the function, and the join screen then reads as it always did.
 */
export async function inviteCheck(token: string): Promise<{ world: string } | 'dead' | undefined> {
  try {
    const { data, error } = await supabase.rpc('invite_check', { token })
    if (error || !data || typeof data !== 'object') return undefined
    const { works, world } = data as { works?: unknown; world?: unknown }
    if (works === false) return 'dead'
    return typeof world === 'string' ? { world: world.trim().slice(0, 120) } : undefined
  } catch {
    return undefined
  }
}

/** The answer for the link on the screen, asked once for each link, and only of someone signed out: signed in, invite_preview says more. */
export function useInviteCheck(token: string, signedOut: boolean) {
  const [answer, setAnswer] = useState<{ token: string; is: Awaited<ReturnType<typeof inviteCheck>> }>()
  useEffect(() => {
    if (!signedOut) return
    let live = true
    void inviteCheck(token).then((is) => live && setAnswer({ token, is }))
    return () => {
      live = false
    }
  }, [token, signedOut])
  return signedOut && answer?.token === token ? answer.is : undefined
}
