import { useState, useSyncExternalStore } from 'react'
import { ShareNetwork, X } from '@phosphor-icons/react'
import { appLink } from './cloud/client'
import type { World } from './db'
import { getWebhook, postToDiscord } from './discord'
import { ownWords } from './errorWords'
import { Help } from './help'
import { Ico } from './icons'
import { alsoOnNextNote, toast } from './undo'

/**
 * A link for the group: nothing reaches a player's phone unless they come looking, so when the GM puts
 * something out for players (a recap, an answer, a handout) the note that says so has “Copy a link”
 * (`linkInNote`): a short line and the Common Room's link, for the group chat, and then “Post to
 * Discord” when the world has a webhook. It was a card of its own that opened at every showing and
 * stayed until closed (MAPSPLAY-5, the owner's 7.4a). The card is still what the date planner's “Send
 * to your players” opens (`offerGroupPost`), which asks for it: it also has the phone's Share sheet
 * (WhatsApp, Messages…). Only plain words go out: never the recap's text, an answer or a page.
 */

interface Offer {
  id: number
  worldId: string
  /** "The recap of #4 The Drowned Man is up." */
  text: string
  /** Where in the Common Room the link opens (`?at=`), such as `when` for the date planner. */
  at?: string
}

let current: Offer | null = null
let next = 1
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}

/** Whether there is anyone to tell: a world players can reach (synced), or one with a Discord webhook; never a player's own copy. */
const canTell = (world: Pick<World, 'id' | 'cloud' | 'shared'> | null | undefined): world is Pick<World, 'id' | 'cloud' | 'shared'> => !!world && !world.shared && (!!world.cloud?.enabled || !!getWebhook(world.id))

/**
 * Puts “Copy a link” on the note about what just went out to players. Call it just before that note is
 * raised; where none comes, `text` is said in a note of its own (`now`: at once, where the screen has no note).
 */
export function linkInNote(world: Pick<World, 'id' | 'cloud' | 'shared'> | null | undefined, text: string, now?: boolean) {
  if (!canTell(world)) return
  const link = commonRoomLink(world.id)
  const discord = getWebhook(world.id)
    ? {
        label: 'Post to Discord',
        run: async () => {
          try {
            await postToDiscord(world.id, text, link)
            return { said: 'It’s on Discord too.' }
          } catch (e) {
            console.warn('Posting to Discord failed', e)
            return { said: `Discord didn’t take it. ${ownWords(e) ? e.message : 'Check you’re online, then try again.'}` }
          }
        },
      }
    : undefined
  alsoOnNextNote(
    {
      label: 'Copy a link',
      run: async () => {
        try {
          await navigator.clipboard.writeText(`${text} ${link}`)
        } catch {
          return { said: `Couldn’t copy here. The link is ${link}`, next: discord }
        }
        return { said: 'The link is copied: paste it in your group chat.', next: discord }
      },
    },
    text,
  )
  if (now) toast(text)
}

/** Offers the card, for a world players can reach (synced) or with a Discord webhook. */
export function offerGroupPost(world: Pick<World, 'id' | 'cloud' | 'shared'> | null | undefined, text: string, at?: string) {
  if (!canTell(world)) return
  current = { id: next++, worldId: world.id, text, ...(at ? { at } : {}) }
  emit()
}

const close = () => {
  current = null
  emit()
}

/**
 * The Common Room's address on the web, for the group chat: by the world's id, which opens on the
 * GM's device and every joined player's (`resolveWorld` in src/paths.ts) and, on a device that hasn't
 * got the world yet, lets a signed-in player bring their copy down (`WorldNotHere` in
 * src/NothingHere.tsx). The app tidies it into names once it opens.
 */
export const commonRoomLink = (worldId: string, at?: string) => appLink(`/w/${worldId}${at ? `?at=${encodeURIComponent(at)}` : ''}`)

/** The card itself, shown once in the world's frame. */
export function GroupPostOffer() {
  const offer = useSyncExternalStore(subscribe, () => current)
  return offer ? <OfferCard key={offer.id} offer={offer} /> : null
}

function OfferCard({ offer }: { offer: Offer }) {
  const webhook = !!getWebhook(offer.worldId)
  const [discord, setDiscord] = useState(webhook)
  const [said, setSaid] = useState('')
  const link = commonRoomLink(offer.worldId, offer.at)
  const message = `${offer.text} ${link}`
  const canShare = typeof navigator !== 'undefined' && !!navigator.share
  const alsoDiscord = async () => {
    if (!discord) return ''
    try {
      await postToDiscord(offer.worldId, offer.text, link)
      return ' Posted to Discord too.'
    } catch (e) {
      console.warn('Posting to Discord failed', e)
      return ` Discord didn’t take it. ${ownWords(e) ? e.message : 'Check you’re online, then try again.'}`
    }
  }
  const copy = async () => {
    let copied = true
    try {
      await navigator.clipboard.writeText(message)
    } catch {
      copied = false
    }
    const extra = await alsoDiscord()
    setSaid(copied ? `Copied. Paste it in the group chat.${extra}` : `Couldn’t copy here; select the line above instead.${extra}`)
  }
  const share = async () => {
    try {
      await navigator.share({ text: offer.text, url: link })
    } catch {
      // Closed the Share sheet: nothing to say.
      return
    }
    setSaid(`Shared.${await alsoDiscord()}`)
  }
  return (
    <aside className="group-post card" aria-label="Post a link for the group">
      <div className="row spread">
        <strong>
          <Ico as={ShareNetwork} /> Post a link for the group <Help topic="groupPost" />
        </strong>
        <button className="ghost small group-post-close" aria-label="Close" onClick={close}>
          <Ico as={X} />
        </button>
      </div>
      <p className="small group-post-text">
        {offer.text} <span className="muted">{link}</span>
      </p>
      <div className="row wrap">
        {canShare && (
          <button className="primary small" onClick={share}>
            Share…
          </button>
        )}
        <button className={`small ${canShare ? '' : 'primary'}`} onClick={copy}>
          Copy text and link
        </button>
        {webhook && (
          <label className="inline-check small">
            <input type="checkbox" checked={discord} onChange={(e) => setDiscord(e.target.checked)} /> Post to Discord too
          </label>
        )}
        {webhook && !canShare && discord && (
          <button className="small ghost" onClick={async () => setSaid((await alsoDiscord()).trim() || 'Posted.')}>
            Only Discord
          </button>
        )}
      </div>
      {said && (
        <p className="small muted" role="status">
          {said}
        </p>
      )}
    </aside>
  )
}
