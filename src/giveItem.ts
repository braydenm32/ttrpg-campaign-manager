import { blankEntity, db, type Entity } from './db'
import { secretNamesInPlain } from './links'
import { noteInPlay } from './inPlay'
import type { Review } from './review'
import { toast } from './undo'

/**
 * Gives the party or one character a new item page (LootGive's sum, and search's “>give …”): kept GM
 * only when asked (`secret`) or when the character's own page is GM only, so it never names them;
 * a name with a GM-only name in it asks first, as any reveal does. Says whether it was given, with
 * the usual note and an Undo that takes the page away.
 */
export async function giveNewItem({ worldId, name, holder, campaignId, secret = false, ask }: { worldId: string; name: string; holder?: Entity; campaignId?: string; secret?: boolean; ask: (r: Review) => Promise<string | null> }) {
  const toWords = holder ? holder.name : 'the party'
  let keep = secret || (!!holder && holder.visibility !== 'players')
  if (!keep) {
    // The new page is only its name, so the name is all there is to check before players read it.
    const pages = await db.entities.where({ worldId }).toArray()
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
      if (!answer) return false
      keep = answer === 'ok'
    }
  }
  const e: Entity = { ...blankEntity(worldId, 'item', name), heldBy: holder ? holder.id : 'party', visibility: keep ? 'gm' : 'players', ...(campaignId ? { campaignId } : {}) }
  await db.entities.add(e)
  const unline = await noteInPlay(worldId, `“${name}” given to ${toWords}.`)
  toast(
    keep ? `“${name}” given to ${toWords}, kept secret (GM only until you reveal it).` : `“${name}” given to ${toWords}. Players can see it in Party loot now.`,
    async () => {
      await db.entities.delete(e.id)
      await unline()
    },
  )
  return true
}
