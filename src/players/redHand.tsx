import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { HandPalm } from '@phosphor-icons/react'
import type { World } from '../db'
import { Help } from '../help'
import { Ico } from '../icons'
import { XCardButton } from '../pages/Safety'
import { toast } from '../undo'
import { usePhoneLayout } from './journalTabs'
import { useLiveNow } from './liveNow'
import './redHand.css'

/**
 * The red hand: on a phone, while the player's game is being played, the X-card is a small red hand in
 * the top bar of every screen (PLAYERS-5; the owner's pick, with a way to hide it). A tap opens a small
 * box with the X-card itself, so a slip in the top bar never stops a game, and “Hide this hand”. Hiding
 * is kept on this device alone (localStorage `atlas.redHand.<world>`) and told to nobody; the Common
 * Room brings it back (`BringBackHand`). The tap is the same `sendXCard` as ever: no name goes with it.
 */

const key = (worldId: string) => `atlas.redHand.${worldId}`
const listeners = new Set<() => void>()
/** What was picked here this visit, for a browser that keeps nothing. */
const picked = new Map<string, boolean>()
const isHidden = (worldId: string) => {
  if (picked.has(worldId)) return picked.get(worldId)!
  try {
    return localStorage.getItem(key(worldId)) === 'hidden'
  } catch {
    return false
  }
}
function setHidden(worldId: string, hidden: boolean) {
  picked.set(worldId, hidden)
  try {
    if (hidden) localStorage.setItem(key(worldId), 'hidden')
    else localStorage.removeItem(key(worldId))
  } catch {
    // Storage blocked: for this visit only.
  }
  for (const l of listeners) l()
}
const listen = (l: () => void) => (listeners.add(l), () => void listeners.delete(l))
const useHidden = (worldId: string) => useSyncExternalStore(listen, () => isHidden(worldId), () => false)

export function RedHand({ world }: { world: World }) {
  const cloudId = world.shared?.memberOf
  const phone = usePhoneLayout()
  const live = !!useLiveNow(world)
  const hidden = useHidden(world.id)
  const [open, setOpen] = useState(false)
  const wrap = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!open) return
    const away = (e: Event) => !wrap.current?.contains(e.target as Node) && setOpen(false)
    // (before anything else hears it: over a full-screen map Escape would close the map too)
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      setOpen(false)
      wrap.current?.querySelector<HTMLElement>('.red-hand')?.focus()
    }
    document.addEventListener('pointerdown', away)
    document.addEventListener('keydown', esc, true)
    return () => {
      document.removeEventListener('pointerdown', away)
      document.removeEventListener('keydown', esc, true)
    }
  }, [open])
  if (!cloudId || !world.safety?.xcard || !phone || !live || hidden) return null
  return (
    <span className="red-hand-wrap" ref={wrap}>
      <button type="button" className="red-hand" aria-label="X-card: something isn’t OK" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Ico as={HandPalm} weight="fill" />
      </button>
      {open && (
        <div className="red-hand-box card" role="group" aria-label="X-card">
          <p>Something not OK? Your GM is told at once, without your name.</p>
          <XCardButton cloudId={cloudId} />
          <button
            type="button"
            className="ghost small"
            onClick={() => {
              setOpen(false)
              setHidden(world.id, true)
              toast('The red hand is hidden on this phone. The X-card is still on Now in the Common Room, where you can bring the hand back.', () => setHidden(world.id, false))
            }}
          >
            Hide this hand
          </button>
        </div>
      )}
    </span>
  )
}

/** In the Common Room, by the X-card, once the hand was hidden: the way to have it back. */
export function BringBackHand({ world }: { world: World }) {
  const phone = usePhoneLayout()
  const hidden = useHidden(world.id)
  if (!phone || !hidden) return null
  return (
    <p className="bring-back-hand">
      <button type="button" className="link" onClick={() => (setHidden(world.id, false), toast('The red hand is back: at the top of every screen while a game is being played.'))}>
        <Ico as={HandPalm} /> Show the red hand again during games
      </button>{' '}
      <Help topic="redHand" />
    </p>
  )
}
