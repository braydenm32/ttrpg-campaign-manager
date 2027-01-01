import { useLiveQuery } from 'dexie-react-hooks'
import { db, isStoryPage, type EntityType } from './db'
import { byName, fold } from './text'

/**
 * What the text boxes and the formatted editor share when suggesting things to the GM: pages to
 * link to as "@" or "[[" is typed, and player characters' short names for a ":::for" passage.
 */

export const GM_PLACEHOLDER = 'Only you can read this. Players never see it.'
/** What the passage button says it does, and the note when it is pressed with nothing picked in a line already written (HISTORY-26). */
export const secretHint = (building: boolean) => `Pick the words first: what you have picked is hidden from every ${building ? 'reader' : 'player'}. With nothing picked, an empty ${building ? 'private' : 'GM-only'} passage starts here.`
export const secretMissed = (building: boolean) => `An empty ${building ? 'private' : 'GM-only'} passage is there to write in. The line you were on is not hidden: to hide words you have written, pick them first, then press ${building ? 'Private passage' : 'GM-only passage'}.`

/** A page a [[link]] can point at. */
export interface LinkPage {
  id: string
  name: string
  type: EntityType
  aliases: string[]
  gm: boolean
}

/** The world's pages, by name, for link suggestions (and its player characters, for ":::for"). */
export function useLinkPages(worldId: string): LinkPage[] {
  return (
    useLiveQuery(
      async () =>
        (await db.entities.where({ worldId }).filter((e) => !e.template && !isStoryPage(e)).toArray().then(byName)).map((e) => ({ id: e.id, name: e.name, type: e.type, aliases: e.aliases ?? [], gm: e.visibility === 'gm' })),
      [worldId],
    ) ?? []
  )
}

/** The pages a typed "@Bro" or "[[Bro" could mean, best first, each with the name to link it by. */
export function findLinkPages(pages: LinkPage[], typed: string) {
  // Accents don't matter: "elodie" finds Élodie.
  const query = fold(typed)
  return pages
    .map((p) => {
      const names = [p.name, ...p.aliases].map(fold)
      const score = names.some((n) => n.startsWith(query)) ? 0 : names.some((n) => n.split(/[\s'’-]+/).some((w) => w.startsWith(query))) ? 1 : names.some((n) => n.includes(query)) ? 2 : -1
      return { p, score }
    })
    .filter((h) => h.score >= 0)
    .sort((a, b) => a.score - b.score || a.p.name.length - b.p.name.length)
    .slice(0, 8)
    .map(({ p }) => {
      // Found by a nickname of a GM-only page: link by that nickname, so the real name stays out of the text.
      const alias = fold(p.name).includes(query) ? undefined : p.aliases.find((a) => fold(a).includes(query))
      return { ...p, alias, link: p.gm && alias ? alias : p.name }
    })
}

/** Short names for player characters in a ":::for" line: first names ("Wren") unless two share one. */
export function shortNames(pcs: { name: string }[]): string[] {
  const firsts = pcs.map((p) => p.name.trim().split(/\s+/)[0])
  return pcs.map((p, i) => (firsts.filter((f) => f.toLowerCase() === firsts[i].toLowerCase()).length > 1 ? p.name.trim() : firsts[i]))
}
