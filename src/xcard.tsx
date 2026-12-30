import { useState } from 'react'
import { HandPalm } from '@phosphor-icons/react'
import { supabase } from './cloud/client'
import { sendOnce } from './cloud/live'
import { Help } from './help'
import { Ico } from './icons'

// The X-card's button and what it sends. Apart from the Table rules page (src/pages/Safety.tsx), whose
// styles would otherwise move in the built app (tests/style-order.spec.ts): the red hand is on the live
// map too, which screens loaded on demand share.

export const channelName = (cloudWorldId: string) => `safety:${cloudWorldId}`

/**
 * A player taps the X-card. The tap is kept on the server (without a name) so the GM sees it even if
 * their app was closed, and the GM's open screen hears about it at once.
 */
async function sendXCard(cloudId: string) {
  const { error } = await supabase.rpc('tap_xcard', { wid: cloudId })
  if (error) throw new Error('Couldn’t reach your GM. Tell them in person, or check your connection.')
  await sendOnce(channelName(cloudId), 'xcard', {}, 8000)
}

export function XCardButton({ cloudId, small }: { cloudId: string; small?: boolean }) {
  const [state, setState] = useState<'' | 'sending' | 'sent' | string>('')
  return (
    <div className={small ? 'xcard small' : 'xcard'}>
      <button
        className="xcard-button"
        disabled={state === 'sending' || state === 'sent'}
        title="Tell your GM, without your name, that something isn’t OK"
        onClick={async () => {
          setState('sending')
          try {
            await sendXCard(cloudId)
            setState('sent')
            setTimeout(() => setState(''), 15_000)
          } catch (e) {
            setState((e as Error).message)
          }
        }}
      >
        <Ico as={HandPalm} /> <span className="side-label">X-card</span>
      </button>
      {!small && <Help topic="xcard" />}
      {state === 'sent' && <span className="small">Sent to your GM. They’ll see it as soon as they look at the app. Thank you.</span>}
      {state && state !== 'sending' && state !== 'sent' && <span className="error small" role="alert">{state}</span>}
    </div>
  )
}
