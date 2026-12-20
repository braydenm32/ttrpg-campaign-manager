import { playersDetails } from '../details'
import type { Entity, World } from '../db'
import { isHouse } from '../families'
import { readArms, type Arms } from './model'

/**
 * Whose arms a page shows. Its own, when it has them. A person with none shows the arms of their
 * family or faction (the owner's answer, as Dress is taken from a page a person is tied to): the
 * first of
 *
 *  1. a link detail that points at a family or a faction with arms ("House", "Serves", "Order"),
 *     unless the detail's name says they are no part of it ("Enemy", "Formerly of");
 *  2. a relationship of belonging with one, written on either page ("member of", "serves",
 *     "sworn to", "heir of"; from the other side "has member", "led by", "employs");
 *  3. the page they are filed inside, when that is a family or a faction with arms.
 *
 * Nothing is kept for it: it is worked out from the pages the reader has, on whatever device shows
 * the page, so a family the reader can't see lends nothing, and with `forPlayers` (the GM's view as
 * a player; a player's own copy never has them) neither does a detail or a relationship kept from
 * players. Families, factions and places never take another page's arms.
 */
export interface Borne {
  arms: Arms
  /** The page the arms belong to, when they aren't the page's own. */
  from?: Entity
}

/** Words that say a person stands apart from the page named: they don't wear its arms. */
export const APART =
  /\b(?:enem(?:y|ies)|rivals?|foes?|nemes[ie]s|hunted|hunting|wanted|hates?|hated|fears?|feared|kill(?:ed|er|s)?|slain|slew|murder\w*|victims?|targets?|oppos\w*|against|betray\w*|former(?:ly)?|once|left|exiled?|banished|outcast|disowned|cast out|sp(?:y|ies) on|owes?|owed|debt|prisoner|captive|fled|deserter|ex)\b/i
/** A relationship, read from the person's side, that makes them one of a family or a faction. */
export const BELONGS =
  /\b(?:members? of|serves|serving|in the service of|sworn to|works for|leads|heads|head of|leader of|belongs to|heir (?:of|to)|vassal of|scion of|born (?:in)?to|of the (?:house|family|clan|line|blood)|(?:son|daughter|child|kin) of|(?:knight|soldier|officer|captain|agent|retainer|ruler|lord|lady|king|queen|chief|master|founder) of|rules|founded)\b/i
/** The same, written on the family's or faction's page. */
export const HOLDS = /\b(?:has members?|counts among|led by|headed by|ruled by|employs|served by|founded by)\b/i

const isPerson = (e: Pick<Entity, 'type' | 'template'>) => (e.type === 'npc' || e.type === 'pc') && !e.template

/**
 * A reader for a whole set of pages (the pages the reader has): give it a page, get the arms it
 * shows and whose they are. Made once for a list, so each page costs only its own details.
 */
export function armsBearers(pages: Entity[], world: Pick<World, 'customTypes'> | null | undefined, forPlayers: boolean): (page: Entity) => Borne | undefined {
  // Every family and faction with arms, and the people each one names as its own.
  const houses = new Map<string, Borne>()
  const named = new Map<string, Borne>()
  const has = new Set(pages.map((e) => e.id))
  for (const e of pages) {
    const arms = !e.template && isHouse(e, world) ? readArms(e.arms) : undefined
    if (arms) houses.set(e.id, { arms, from: e })
  }
  for (const house of houses.values())
    for (const r of house.from!.relations ?? []) if ((r.known || !forPlayers) && HOLDS.test(r.kind) && !APART.test(r.kind) && !named.has(r.to)) named.set(r.to, house)

  return (page) => {
    const own = readArms(page.arms)
    if (own) return { arms: own }
    if (!isPerson(page)) return undefined
    const seen = forPlayers ? playersDetails(page.fields ?? [], (id) => has.has(id)) : (page.fields ?? [])
    for (const f of seen) {
      const house = f.to && f.to !== page.id ? houses.get(f.to) : undefined
      if (house && !APART.test(f.key)) return house
    }
    for (const r of page.relations ?? []) {
      const house = r.to !== page.id ? houses.get(r.to) : undefined
      if (house && (r.known || !forPlayers) && BELONGS.test(r.kind) && !APART.test(r.kind)) return house
    }
    return named.get(page.id) ?? (page.parentId ? houses.get(page.parentId) : undefined)
  }
}
