import { db, type Campaign, type Entity, type Keepsake, type KeepsakeWords, type Session, type SessionHighlight } from './db'
import { schedule } from './cloud/sync'
import { stripForTable } from './Markdown'
import { plainLinks } from './text'
import { toast } from './undo'

/**
 * The campaign keepsake: when a campaign ends, a book of it for everyone who played (the print page
 * /print/k/<campaign>, src/keepsakePrint.tsx). A title page, the campaign by the numbers, the story
 * so far, every session's recap and highlights, the awards, and the party, each character with the
 * epilogue the GM wrote, then the GM's closing words.
 *
 * It is made on each device from what that reader can see, like any player copy. The only new words
 * are the epilogues and closing words: the GM writes them on the campaign's page (kept in the
 * GM-only gmScreen.keepsakes), and "Give it to players" puts a copy on the campaign
 * (Campaign.keepsake), without GM-only passages and with links as plain names, so it is safe for
 * player_view to send whole.
 */

/** Sessions for the book: revealed ones, in order. */
export const bookSessions = (sessions: Session[]) => sessions.filter((s) => s.visibility === 'players').sort((a, b) => a.number - b.number)

/** What a reader may see of the GM's words: no GM-only or just-for-you passages, links as plain names. */
export const forEveryone = (text: string) => plainLinks(stripForTable(text)).trim()

/** The GM's words as players get them. Empty epilogues are left out. */
export function givenWords(w: KeepsakeWords): KeepsakeWords {
  const epilogues = Object.fromEntries(
    Object.entries(w.epilogues)
      .map(([id, t]) => [id, forEveryone(t)] as const)
      .filter(([, t]) => t),
  )
  const closing = forEveryone(w.closing ?? '')
  return { epilogues, ...(closing ? { closing } : {}) }
}

/** Whether what players have is what the GM has written now. */
export function givenIsCurrent(given: Keepsake | undefined, draft: KeepsakeWords | undefined) {
  if (!given) return false
  const now = givenWords(draft ?? { epilogues: {} })
  return JSON.stringify(now) === JSON.stringify({ epilogues: given.epilogues, ...(given.closing ? { closing: given.closing } : {}) })
}

/** Saves the GM's draft of a campaign's keepsake. */
export async function saveKeepsakeDraft(worldId: string, campaignId: string, fn: (w: KeepsakeWords) => KeepsakeWords) {
  await db.worlds
    .where('id')
    .equals(worldId)
    .modify((w) => {
      const all = { ...w.gmScreen?.keepsakes }
      all[campaignId] = fn(all[campaignId] ?? { epilogues: {} })
      w.gmScreen = { pages: [], rolls: [], ...w.gmScreen, keepsakes: all }
      w.updatedAt = Date.now()
    })
}

/** "Give it to players": the GM's words, as players may read them, go onto the campaign. With Undo. */
export async function giveKeepsake(campaign: Campaign, draft: KeepsakeWords | undefined) {
  const was = campaign.keepsake
  const keepsake: Keepsake = { ...givenWords(draft ?? { epilogues: {} }), at: Date.now() }
  await db.campaigns.update(campaign.id, { keepsake })
  schedule(200)
  toast(was ? 'Players have the keepsake as it is now.' : `Players can open the keepsake of “${campaign.name}” from the campaign’s page.`, async () => {
    await db.campaigns.update(campaign.id, { keepsake: was })
    schedule(200)
  })
}

/** Takes the keepsake back from players (the GM's draft stays). With Undo. */
export async function takeKeepsakeBack(campaign: Campaign) {
  const was = campaign.keepsake
  if (!was) return
  await db.campaigns.update(campaign.id, { keepsake: undefined })
  schedule(200)
  toast('Players can’t open the keepsake any more. Your words are kept.', async () => {
    await db.campaigns.update(campaign.id, { keepsake: was })
    schedule(200)
  })
}

export interface KeepsakeNumbers {
  sessions: number
  firstDay?: string
  lastDay?: string
  people: number
  places: number
  questsDone: string[]
  moments: number
  quotes: number
  awards: number
  /** The face seen in the most sessions (after the party). */
  mostSeen?: { name: string; sessions: number }
  /** Who won the most awards. */
  mostAwarded?: { name: string; awards: number }
  /** Characters of the party who fell. */
  fallen: string[]
}

const named = (h: SessionHighlight) => h.who?.trim().replace(/\s*:.*$/, '') ?? ''

/** The campaign in numbers, from the sessions and pages this reader can see. */
export function keepsakeNumbers(sessions: Session[], entities: Entity[], party: Entity[]): KeepsakeNumbers {
  const byId = new Map(entities.map((e) => [e.id, e]))
  const days = sessions.map((s) => s.date).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort()
  const met = new Map<string, number>()
  for (const s of sessions) for (const id of new Set(s.entityIds)) met.set(id, (met.get(id) ?? 0) + 1)
  const pages = [...met.keys()].map((id) => byId.get(id)).filter((e): e is Entity => !!e && !e.template)
  const people = pages.filter((e) => e.type === 'npc')
  const lights = sessions.flatMap((s) => s.highlights ?? [])
  const wins = new Map<string, number>()
  for (const h of lights) if (h.kind === 'award' && named(h)) wins.set(named(h), (wins.get(named(h)) ?? 0) + 1)
  const topWinner = [...wins].sort((a, b) => b[1] - a[1])[0]
  const topFace = people.map((e) => ({ name: e.name, sessions: met.get(e.id) ?? 0 })).sort((a, b) => b.sessions - a.sessions)[0]
  return {
    sessions: sessions.length,
    firstDay: days[0],
    lastDay: days[days.length - 1],
    people: people.length,
    places: pages.filter((e) => e.type === 'location' || e.type === 'shop').length,
    questsDone: entities.filter((e) => e.type === 'quest' && e.questStatus === 'done' && !e.template).map((e) => e.name),
    moments: lights.filter((h) => h.kind === 'moment').length,
    quotes: lights.filter((h) => h.kind === 'quote').length,
    awards: lights.filter((h) => h.kind === 'award').length,
    mostSeen: topFace && topFace.sessions > 1 ? topFace : undefined,
    mostAwarded: topWinner && topWinner[1] > 1 ? { name: topWinner[0], awards: topWinner[1] } : undefined,
    fallen: party.filter((e) => e.status === 'dead').map((e) => e.name),
  }
}

/** How many of the numbers there is something to say about (a campaign not played yet has none). */
export const howManyNumbers = (n: KeepsakeNumbers) =>
  [n.sessions, n.people, n.places, n.questsDone.length, n.moments, n.quotes, n.awards, n.mostSeen, n.mostAwarded, n.fallen.length].filter(Boolean).length

/** Every award, by who won it, most first. */
export function awardsByWinner(sessions: Session[]) {
  const by = new Map<string, { text: string; session: number }[]>()
  for (const s of sessions)
    for (const h of s.highlights ?? [])
      if (h.kind === 'award' && h.text.trim()) {
        const who = named(h) || 'The table'
        by.set(who, [...(by.get(who) ?? []), { text: h.text.trim(), session: s.number }])
      }
  return [...by].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
}
