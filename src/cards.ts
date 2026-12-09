import { db, newId, type Showing, type ShownCard, type World } from './db'
import { schedule } from './cloud/sync'
import { linkWordsOnly } from './links'
import { stripSecrets } from './Markdown'

/**
 * Face-down cards and omens on players' screens (the Lectern's Show players › Cards).
 *
 * The GM lays one to seven cards face down: a fortune reading, a draw from a deck, an omen. Each goes
 * up as part of a handout of kind 'text' with no text and a list of cards (Showing.cards), so it
 * reaches phones and the TV like any shown text, and stays in players' Handouts. A card face down
 * is only its id: what is on its face waits in gmScreen.cardFaces, which players are never sent,
 * and moves onto the card when the GM turns it over. Nothing new reaches the server's filter
 * (public.player_view passes a text showing and a text handout on whole), so no SQL.
 */

export const MAX_CARDS = 7

export interface CardFace {
  title?: string
  text: string
}

/** What players may read on a face: no GM-only or just-for-you passages, links as plain words. */
export const playerFace = (f: CardFace): CardFace => ({
  title: f.title?.trim() ? linkWordsOnly(f.title.trim()) : undefined,
  text: linkWordsOnly(stripSecrets(f.text)).trim(),
})

/** The heading a reading goes up under when the GM gives none. */
export const deckTitle = (deck: Showing['deck'], count: number) => (deck === 'omen' ? (count > 1 ? 'Omens' : 'An omen') : count > 1 ? `${count} cards` : 'A card')

/** How many of a reading's cards are face up. */
export const cardsUp = (s: Pick<Showing, 'cards'>) => s.cards?.filter((c) => c.up).length ?? 0

/** The cards of one reading, as the handout that carries them (laid face down). */
export function cardsShowing(faces: CardFace[], deck: Showing['deck'], title: string): { what: Omit<Showing, 'id' | 'at'>; faces: Record<string, CardFace> } {
  const cards: ShownCard[] = faces.map(() => ({ id: newId() }))
  return {
    what: { kind: 'text', title: title.trim() || deckTitle(deck, faces.length), text: '', cards, deck },
    faces: Object.fromEntries(cards.map((c, i) => [c.id, playerFace(faces[i])])),
  }
}

/** Every card id still on screen, waiting behind the curtain or in Handouts. */
function cardIdsIn(w: World) {
  const all = [w.showing, w.showingFor, ...(w.handouts ?? []), w.gmScreen?.held?.showing, ...(w.gmScreen?.held?.handouts ?? [])]
  return new Set(all.flatMap((s) => s?.cards?.map((c) => c.id) ?? []))
}

/**
 * Keeps the faces of a new reading in the GM's own settings, before it goes up, and lets go of
 * faces of cards no longer anywhere (a reading taken back before it was turned over).
 */
export async function keepFaces(worldId: string, faces: Record<string, CardFace>) {
  await db.worlds
    .where('id')
    .equals(worldId)
    .modify((w) => {
      const kept = cardIdsIn(w)
      const old = Object.fromEntries(Object.entries(w.gmScreen?.cardFaces ?? {}).filter(([id]) => kept.has(id)))
      w.gmScreen = { pages: [], rolls: [], ...w.gmScreen, cardFaces: { ...old, ...faces } }
    })
}

/** A card turned over, or back face down, wherever it is (on screen, in Handouts, behind the curtain). */
function turnIn(s: Showing, cardId: string, up: boolean, face: CardFace | undefined): Showing {
  if (!s.cards?.some((c) => c.id === cardId)) return s
  return {
    ...s,
    cards: s.cards.map((c) => (c.id !== cardId ? c : up ? { id: c.id, up: true, ...(face?.title ? { title: face.title } : {}), text: face?.text ?? '' } : { id: c.id })),
  }
}

/**
 * Turns a card face up (its face goes to players now) or back face down (its face goes back into
 * the GM's own settings). Returns false when the face is gone (another device turned it already).
 */
export async function turnCard(worldId: string, cardId: string, up: boolean) {
  let done = false
  await db.worlds
    .where('id')
    .equals(worldId)
    .modify((w) => {
      const faces = { ...w.gmScreen?.cardFaces }
      const shown = [w.showing, w.showingFor, ...(w.handouts ?? [])].find((s) => s?.cards?.some((c) => c.id === cardId))
      const card = shown?.cards?.find((c) => c.id === cardId) ?? w.gmScreen?.held?.showing?.cards?.find((c) => c.id === cardId)
      let face: CardFace | undefined
      if (up) {
        face = faces[cardId]
        if (!face) return
        delete faces[cardId]
      } else {
        if (!card?.up) return
        faces[cardId] = { ...(card.title ? { title: card.title } : {}), text: card.text ?? '' }
      }
      const turn = (s: Showing | null | undefined) => (s ? turnIn(s, cardId, up, face) : s)
      w.showing = turn(w.showing)
      w.showingFor = turn(w.showingFor)
      w.handouts = (w.handouts ?? []).map((h) => turn(h)!)
      const held = w.gmScreen?.held
      w.gmScreen = {
        pages: [],
        rolls: [],
        ...w.gmScreen,
        cardFaces: faces,
        ...(held ? { held: { ...held, showing: turn(held.showing), showingFor: turn(held.showingFor), handouts: held.handouts.map((h) => turn(h)!) } } : {}),
      }
      done = true
    })
  // The table is waiting.
  if (done) schedule(200)
  return done
}
