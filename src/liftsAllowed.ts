import { useEffect, useState } from 'react'
import { supabase } from './cloud/client'

/**
 * Whether “Players can lift this” (src/pictureLayersPanel.tsx) is offered at all: only once the server says it
 * refuses a lifted picture that no longer goes with the map's (`lifts_guarded`, in
 * supabase/migrations/20270102100000_lift_guard.sql). Without that, a GM's other device on an older version of
 * the app could make a layer GM only and leave players a picture with it on.
 */

/**
 * The decision, on its own: `guarded` is what the server said. The owner may choose to allow lifting before the
 * guard is live (players' own apps refuse such a picture too, src/liftPins.ts): then this line says `return true`.
 */
export function liftsAllowed(guarded: boolean): boolean {
  return guarded
}

/** When the server last said yes. It is believed for a while, so the tick is there offline too. */
const KEPT = 'atlas.liftsGuarded'
const YES_HOLDS = 7 * 24 * 3600_000
/** A server that said no is asked again after this long, and each time the app opens. */
const ASK_AGAIN = 10 * 60_000
let askedAt = -Infinity

const kept = () => {
  try {
    const at = Number(localStorage.getItem(KEPT))
    return at > 0 && Math.abs(Date.now() - at) < YES_HOLDS
  } catch {
    return false
  }
}

/** Asks the server, at most once in a while, and never says anything about it: signed out, offline or a server without it (404, PGRST202) is a no for now. */
async function ask(): Promise<boolean> {
  if (Date.now() - askedAt < ASK_AGAIN) return kept()
  try {
    const { data: auth } = await supabase.auth.getSession()
    if (!auth.session) return kept()
    askedAt = Date.now()
    const { data, error } = await supabase.rpc('lifts_guarded')
    // (an answer that it isn't there is a no whatever it said before; no answer at all leaves what it said)
    if (data === true) localStorage.setItem(KEPT, String(Date.now()))
    else if (!error || error.code === 'PGRST202' || error.code === '42501') localStorage.removeItem(KEPT)
  } catch {
    // Offline, or storage is blocked.
  }
  return kept()
}

export function useLiftsAllowed(): boolean {
  const [guarded, setGuarded] = useState(kept)
  useEffect(() => {
    let live = true
    void ask().then((yes) => live && setGuarded(yes))
    return () => {
      live = false
    }
  }, [])
  return liftsAllowed(guarded)
}
