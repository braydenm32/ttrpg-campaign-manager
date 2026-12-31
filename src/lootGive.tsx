import { useState } from 'react'
import type { Entity, World } from './db'
import { useReview } from './reveal'
import { giveNewItem } from './giveItem'
import { partyOf } from './sessions'
import { partyLoot, quantityLabel } from './counts'
import { tidyPurse } from './purse'
import { onePress } from './onePress'
import { firstName } from './firstName'

/**
 * Giving the party something they found (CAMPAIGN-5, JOURNEYS-12): one small form, used by the
 * Lectern's Party loot panel and on the Party loot page under the stash (GM only in both). It makes a
 * new item page held by the party or by one character. Players see it in their Party loot straight
 * away, unless "Keep it secret" is ticked for that one (then it's GM only until revealed). A name
 * that has a GM-only page's name in it, or any page's nickname (GM only too), asks first, as any
 * reveal does. An item for a character whose own page is GM only is kept secret too, so the item
 * never names them to players. Nothing random; Undo takes it back (and sync holds a new page back
 * while the Undo note is up, so it never reaches a player first).
 */
export function LootGive({ world, entities, campaignId }: { world: World; entities: Entity[]; /** The campaign a new item follows (a session's, or the GM's Campaign box), when the world has more than one. */ campaignId?: string }) {
  const [item, setItem] = useState('')
  // "Keep it secret" counts for the one item being given: it's unticked again afterwards.
  const [secret, setSecret] = useState(false)
  // Who gets it: the party's stash ('party') or one character's page id. Stays as picked for the next one.
  const [to, setTo] = useState('party')
  const { ask, dialog } = useReview()
  const characters = partyOf(entities, campaignId)
  const holder = characters.find((c) => c.id === to)
  // A character players can't see yet: an item players could see would name them.
  const hiddenHolder = !!holder && holder.visibility !== 'players'
  const giveItem = async () => {
    const name = item.trim()
    if (!name) return
    if (!(await giveNewItem({ worldId: world.id, name, holder, campaignId, secret, ask }))) return
    setItem('')
    setSecret(false)
  }
  return (
    <div className="loot-give">
      <form
        className="row wrap"
        onSubmit={(e) => {
          e.preventDefault()
          // One press, one item (CODE-1): Enter and a click together, or a double click, gave two.
          // The item's own name is part of the press, so another item given straight after is never taken for the first.
          void onePress(`loot:${world.id}:${to}:${item.trim().toLowerCase()}`, giveItem)
        }}
      >
        <input value={item} onChange={(e) => setItem(e.target.value)} placeholder="An item, e.g. Silver locket" aria-label="Item the party found" />
        {characters.length > 0 && (
          <label className="row small loot-to">
            To:
            <select value={holder ? to : 'party'} onChange={(e) => setTo(e.target.value)} aria-label="Who gets it">
              <option value="party">The party</option>
              {characters.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.visibility !== 'players' ? ' (GM only: the item stays secret)' : ''}
                </option>
              ))}
            </select>
          </label>
        )}
        <button disabled={!item.trim()}>{holder ? `Give to ${firstName(holder.name)}` : 'Give to the party'}</button>
      </form>
      <label className="row small loot-secret">
        <input type="checkbox" checked={secret || hiddenHolder} disabled={hiddenHolder} onChange={(e) => setSecret(e.target.checked)} />
        <span>
          Keep it secret{' '}
          <span className="muted">
            {hiddenHolder ? `(${holder!.name}’s page is GM only, so the item is too)` : '(otherwise players see the item in Party loot at once)'}
          </span>
        </span>
      </label>
      {dialog}
    </div>
  )
}

/** One short line of what the party has, for the Lectern's panel: the purse and the last three items given (JOURNEYS-12). */
export function LootGlance({ world, entities }: { world: World; entities: Entity[] }) {
  const loot = partyLoot(entities, world)
  const coin = tidyPurse(world.partyCoin).filter((c) => c.amount)
  const latest = [...loot.items].sort((a, b) => b.createdAt - a.createdAt).slice(0, 3)
  if (!coin.length && !latest.length) return <p className="muted small loot-glance">Nothing in the purse or the stash yet.</p>
  return (
    <p className="small loot-glance">
      {coin.length > 0 && (
        <span>
          <span className="muted">Purse:</span> {coin.map((c) => `${c.amount} ${c.name}`).join(', ')}
        </span>
      )}
      {coin.length > 0 && latest.length > 0 && <span className="muted"> · </span>}
      {latest.length > 0 && (
        <span>
          <span className="muted">Latest:</span> {latest.map((i) => `${i.name}${quantityLabel(i) ? ` ${quantityLabel(i)}` : ''}`).join(', ')}
          {loot.items.length > latest.length && <span className="muted"> and {loot.items.length - latest.length} more</span>}
        </span>
      )}
    </p>
  )
}
