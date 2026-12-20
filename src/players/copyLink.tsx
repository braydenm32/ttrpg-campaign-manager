import { LinkSimple } from '@phosphor-icons/react'
import type { Entity, World } from '../db'
import { Help } from '../help'
import { Ico } from '../icons'
import { shareablePageLink } from '../paths'
import { toast } from '../undo'
import { askFirst } from '../review'

/**
 * "Copy link for players", in a page's More menu: a link to the page that opens it on the GM's
 * device and on every joined player's, for a group chat or a message. The GM gets it only for a
 * page players can already read (everyone, or the players it's revealed to), so a link never
 * carries the name of a page that's still a secret; a player gets it for any page they have.
 */
export function CopyPlayerLink({ entity, world, isGM }: { entity: Entity; world: World | null | undefined; isGM: boolean }) {
  if (!world || entity.template) return null
  // The world's id on the server: the GM's own world (once it syncs, so players can join), or the world a player joined.
  const cloudId = isGM ? (!world.shared && world.cloud?.enabled ? world.id : undefined) : world.shared?.memberOf
  if (!cloudId) return null
  if (isGM && entity.visibility !== 'players' && !entity.revealedTo?.length) return null
  const copy = async () => {
    const link = shareablePageLink(cloudId, entity.id)
    try {
      await navigator.clipboard.writeText(link)
      toast(isGM && entity.visibility !== 'players' ? `Link to “${entity.name}” copied. It opens for the players you revealed it to.` : `Link to “${entity.name}” copied. It opens for everyone who has joined the world.`)
    } catch {
      // No clipboard (an older phone, or the page isn't allowed it): show the link to copy by hand.
      void askFirst({ title: 'Copy this link', note: 'This device didn’t let the app copy it. Select the link below and copy it yourself.', input: { label: 'The link', value: link }, confirm: 'Done', cancel: false })
    }
  }
  return (
    <span className="row copy-player-link">
      <button type="button" className="ghost" onClick={() => void copy()}>
        <Ico as={LinkSimple} /> {isGM ? 'Copy link for players' : 'Copy link'}
      </button>
      <Help topic="copyPlayerLink" />
    </span>
  )
}
