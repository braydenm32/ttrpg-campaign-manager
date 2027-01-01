import { useState } from 'react'
import { blockPlayer, listBlocked, removePlayer, unblockPlayer, type Blocked, type Member } from '../cloud/players'
import { Help } from '../help'
import { onePress } from '../onePress'
import { ReportButton } from '../report'
import { sure } from '../review'
import type { World } from '../db'

/** What a player's own things in the world come to when they go: the same however they are removed. */
const GOES =
  'They lose access straight away. Deleted for good: their private notes, their notes on their character, their questions and your answers, their downtime, their date answers and their stars and wishes. Their character is freed.'

/** What a removal has to say once it is done. */
export function removedNote(name: string, how: Awaited<ReturnType<typeof blockPlayer>>) {
  if (how === 'blocked') return `${name} is out, and that account can’t join this world again.`
  if (how === 'blocked-new-link') return `${name} is out, that account can’t join this world again, and the old invite link no longer works. Send the new link above to anyone still to join, and not to ${name}.`
  if (how === 'blocked-old-link') return `${name} is out, and that account can’t join this world again. The invite link couldn’t be changed just now, so the old one still works for others: press “New link” above.`
  if (how === 'new-link') return `${name} is out, and the invite link they had no longer works. Send the new link above to anyone still to join, and not to ${name}.`
  return `${name} is out. Invites are off, so there is no link they could come back with.`
}

/**
 * Beside each player in World settings: Remove, “Remove and block”, and a report to whoever runs the
 * app (LAUNCH-4). “Remove and block” makes a new invite link too, when there is one, and the question and
 * its button say so. `canBlock` is false while the server has no list of blocked accounts: the button then
 * makes the new link instead of the block, and the question says that is what it does.
 */
export function RemovePlayer({ world, member, canBlock, hasLink, busy, run, onRemoved }: { world: World; member: Member; canBlock: boolean; hasLink: boolean; busy: boolean; run: (fn: () => Promise<unknown>) => Promise<unknown>; onRemoved: (note: string) => void }) {
  const remove = async () =>
    (await sure({
      title: `Remove ${member.name} from this world?`,
      note: `${GOES} Inviting them again doesn’t bring any of that back. With the invite link they could join again: “Remove and block” stops that.`,
      confirm: `Remove ${member.name}`,
      danger: true,
    })) && run(() => removePlayer(world.id, member.userId))
  const block = async () =>
    (await sure({
      title: `Remove and block ${member.name}?`,
      note: canBlock
        ? `${GOES} Their account can’t join this world again. They aren’t told they are blocked: links just don’t work for them. You can unblock them later. ${
            hasLink
              ? 'This also makes a new invite link: the one you sent stops working for everyone, so send the new one to anyone still to join. Players who already joined stay in.'
              : 'Invites are off, so there is no old link to worry about.'
          }`
        : !hasLink
          ? `${GOES} Blocking an account isn’t switched on yet, but invites are off, so there is no link they could come back with. When you make a new one, keep it from them.`
          : `${GOES} Blocking an account isn’t switched on yet, so this makes a new invite link instead: the one they have stops working, and they can’t come back unless someone gives them the new one. Send the new link to anyone still to join.`,
      confirm: hasLink ? 'Remove and block, and make a new link' : 'Remove and block',
      danger: true,
    })) &&
    onePress(`block ${member.userId}`, () => run(async () => onRemoved(removedNote(member.name, await blockPlayer(world.id, member.userId)))))
  return (
    <>
      <button className="ghost small" disabled={busy} onClick={remove}>
        Remove
      </button>
      <button className="ghost small" disabled={busy} onClick={block}>
        Remove and block
      </button>
      <ReportButton className="ghost small" about={{ kind: 'player', world, person: member }}>
        Report
      </ReportButton>
    </>
  )
}

/** Who can't join, with Unblock. Nothing at all until someone has been blocked. */
export function BlockedList({ world, blocked, busy, run }: { world: World; blocked: Blocked[]; busy: boolean; run: (fn: () => Promise<unknown>) => Promise<unknown> }) {
  const [note, setNote] = useState('')
  if (!blocked.length && !note) return null
  return (
    <>
      <h4 id="settings-blocked">
        Blocked <Help topic="blockPlayer" />
      </h4>
      {note && (
        <p className="small" role="status">
          {note}
        </p>
      )}
      <ul className="player-list">
        {blocked.map((b) => (
          <li key={b.userId}>
            <strong className="member-name">{b.name}</strong>
            <div className="row member-actions">
              <button
                className="ghost small"
                disabled={busy}
                onClick={() =>
                  onePress(`unblock ${b.userId}`, () =>
                    run(async () => {
                      await unblockPlayer(world.id, b.userId)
                      setNote(`${b.name} can join again with an invite link. Nothing that was deleted comes back.`)
                    }),
                  )
                }
              >
                Unblock
              </button>
            </div>
          </li>
        ))}
      </ul>
    </>
  )
}

/** Who is blocked: undefined means the server can't block yet. A list that can't be fetched just now counts as none, and the button still tries. */
export const blockedNow = (worldId: string) => listBlocked(worldId).catch((): Blocked[] => [])
