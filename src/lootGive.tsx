import { useState } from 'react'
import { blankEntity, db, type Entity, type World } from './db'
import { secretNamesInPlain } from './links'
import { useReview } from './reveal'
import { partyOf } from './sessions'
import { partyLoot, quantityLabel } from './counts'
import { tidyPurse } from './purse'
import { toast } from './undo'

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
  const toWords = holder ? holder.name : 'the party'
  const giveItem = async () => {
    const name = item.trim()
    if (!name) return
    let keep = secret || hiddenHolder
    if (!keep) {
      // The new page is only its name, so the name is all there is to check before players read it.
      const pages = await db.entities.where({ worldId: world.id }).toArray()
      const named = secretNamesInPlain(name, pages)
      if (named.length) {
        const answer = await ask({
          title: `Give “${name}” to ${toWords}?`,
          note: 'Players see what the party is given straight away, in their Party loot.',
          see: [holder ? `a new item, “${name}”, carried by ${holder.name}` : `a new item, “${name}”, in the party stash`],
          // A GM-only page's name, or a nickname (nicknames are GM only on every page).
          warn: `Its name has ${named.length === 1 ? 'a GM-only name' : 'GM-only names'} in it, so players would read ${named.length === 1 ? 'it' : 'them'}: ${named.join(', ')}.`,
          confirm: 'Keep it secret',
          others: [{ label: 'Give it, players can see it', value: 'show' }],
        })
        if (!answer) return
        keep = answer === 'ok'
      }
    }
    const e: Entity = { ...blankEntity(world.id, 'item', name), heldBy: holder ? holder.id : 'party', visibility: keep ? 'gm' : 'players', ...(campaignId ? { campaignId } : {}) }
    await db.entities.add(e)
    setItem('')
    setSecret(false)
    toast(
      keep
        ? `“${name}” given to ${toWords}, kept secret (GM only until you reveal it).`
        : `“${name}” given to ${toWords}. Players can see it in Party loot now.`,
      () => db.entities.delete(e.id),
    )
  }
  return (
    <div className="loot-give">
      <form
        className="row wrap"
        onSubmit={(e) => {
          e.preventDefault()
          void giveItem()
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
        <button disabled={!item.trim()}>{holder ? `Give to ${holder.name.split(' ')[0]}` : 'Give to the party'}</button>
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
