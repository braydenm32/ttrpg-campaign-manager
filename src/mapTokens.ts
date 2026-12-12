import { db, newId, type Campaign, type Combatant, type Entity, type MapFog, type Pin, type PinToken, type Session, type WorldMap } from './db'
import { reachesPlayer, withheldCampaigns } from './campaignRule'
import { pinRevealed } from './fog'
import { gridOf, squareMiddle, tokenSize } from './mapSquares'
import { nowDay, pinAt, playersPin } from './mapTime'

/**
 * Tokens on a map (round 1 of "tokens on shared maps"): someone standing on the map, drawn as a
 * round token with their portrait (or initials) in a coloured ring. A token is an ordinary point pin
 * with `token` (Pin.token), exactly as the party marker is one with `party`, so everything a pin
 * does holds for it: it syncs as its own small row, players get it only when it is marked for them
 * (Hidden from players is GM only), on a map they can see and not under the fog (public.player_view
 * on the server, pinsForPlayers for Show players and the TV), and Undo and Recently deleted know it.
 *
 * Everything on the pin reaches players, so:
 *  - its `label` is the name PLAYERS see: a player character's name, a page they can see by its
 *    name, a page they can't (or any name, while the Lectern hides names) as "Enemy 2" or "Ally 1",
 *    as the turn order does (tableStateFor). The GM's own screen shows the real name (realName);
 *  - its `entityId` is the page it stands for (the server drops it for a player who can't see the page);
 *  - its `color` is its ring.
 * Tokens are table play, not the map's own things: never in the key or its numbers, a printed or
 * exported map, the one web page, the layers, "What is here?", a trip or the time bar.
 *
 * A token stands for a combatant of the fight when it was put down from the fight (`token.fighter`),
 * or by its page when that page is only one combatant's (a player character, a named villain). Where
 * combatants stood before tokens (Combatant.spot) is read once and turned into tokens (convertSpots).
 *
 * Nothing here draws: src/mapTokens.tsx has the layer that draws tokens everywhere a map is drawn,
 * and src/mapTokensPanel.tsx the GM's Tokens panel.
 */

export type TokenSide = PinToken['side']
export const TOKEN_SIDES: readonly TokenSide[] = ['pc', 'ally', 'foe']

/** Whether a pin is a token (it is left out of everything that isn't table play). */
export const isToken = (p: Pick<Pin, 'token'>) => !!p.token

/** The tokens among a map's pins: point pins with a spot. */
export const tokensOf = <P extends Pick<Pin, 'token' | 'kind' | 'position'>>(pins: P[]) => pins.filter((p) => !!p.token && p.kind === 'point' && !!p.position)

/** Rings for player characters, easy to tell apart on any map: each character takes the first one free on its map. */
export const PC_COLOURS = ['#4fc3f7', '#ffb74d', '#ba68c8', '#81c784', '#f06292', '#4db6ac', '#fff176', '#f5f5f5']
/** Allies: a pale grey ring. */
export const ALLY_COLOUR = '#cfd8dc'
/** Foes: a soft red ring. */
export const FOE_COLOUR = '#e57373'

const HEX = /^#[0-9a-f]{6}$/i

/** A side as it may be used: only the three, anything else (from a backup or over the wire) is a foe. */
export const sideOf = (x: unknown): TokenSide => (x === 'pc' || x === 'ally' ? x : 'foe')

/** A token's ring colour: its own, when it's a plain #rrggbb colour, else its side's. */
export const ringOf = (side: unknown, colour: unknown) => (typeof colour === 'string' && HEX.test(colour) ? colour.toLowerCase() : sideOf(side) === 'pc' ? PC_COLOURS[0] : sideOf(side) === 'ally' ? ALLY_COLOUR : FOE_COLOUR)

/** The ring a new token gets: a player character the first colour no other character on the map has, an ally grey, a foe red. */
export function colourFor(side: TokenSide, onMap: Pick<Pin, 'token' | 'color'>[]): string {
  if (side === 'foe') return FOE_COLOUR
  if (side === 'ally') return ALLY_COLOUR
  const pcs = onMap.filter((p) => p.token?.side === 'pc')
  const used = new Set(pcs.map((p) => p.color.toLowerCase()))
  return PC_COLOURS.find((c) => !used.has(c)) ?? PC_COLOURS[pcs.length % PC_COLOURS.length]
}

/** "Enemy 2" → "E2", "Wren" → "Wr", "Black Pudding" → "BP". */
export function initials(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean)
  if (!words.length) return '?'
  const last = words[words.length - 1]
  if (words.length > 1 && /^\d+$/.test(last)) return `${words[0][0]}${last}`.toUpperCase()
  if (words.length > 1) return `${words[0][0]}${words[1][0]}`.toUpperCase()
  return words[0].slice(0, 2).replace(/^./, (c) => c.toUpperCase())
}

/**
 * A token's own part as the GM's app writes it: its side and its combatant, nothing else. A pin from
 * an early test build may still carry who could move it (`movers`, players' user ids): it is dropped
 * the next time the GM's app writes the token, and never read (see moversOf).
 */
export function cleanToken(t: PinToken | undefined): PinToken | undefined {
  if (!t) return t
  return { side: sideOf(t.side), ...(typeof t.fighter === 'string' && t.fighter ? { fighter: t.fighter } : {}) }
}

/** A pin's changes as the GM's app writes them: an old token part is cleaned on the way (see cleanToken). */
export const tokenPatch = (p: Pick<Pin, 'token'>, patch: Partial<Pin>): Partial<Pin> => (p.token && 'movers' in p.token ? { ...patch, token: cleanToken(p.token) } : patch)

/**
 * Who may move a token, worked out on the GM's device from who plays whom (an approved claim): the
 * players of a player character's token, by their user ids. Never read from the pin and never kept on
 * it, because everything on a pin also reaches a stranger with the public link; it goes out only on the
 * live link, whose rooms are the world's members' (src/cloud/liveMap.ts pinsForPlayers).
 * `players` is page id → the user ids of its approved players.
 */
export function moversOf(t: Pick<Pin, 'token' | 'entityId'>, players: ReadonlyMap<string, readonly string[]> | undefined): string[] {
  if (sideOf(t.token?.side) !== 'pc' || !t.token || !t.entityId) return []
  return [...(players?.get(t.entityId) ?? [])]
}

/** Who plays whom, from the claims the GM's app knows (only approved ones): page id → user ids. */
export function playersOf(claims: Iterable<{ entityId: string; userId: string; approved?: boolean; pending?: boolean }>): Map<string, string[]> {
  const out = new Map<string, string[]>()
  for (const c of claims) {
    if (c.approved === false || c.pending || !c.userId || !c.entityId) continue
    const had = out.get(c.entityId) ?? []
    if (!had.includes(c.userId)) out.set(c.entityId, [...had, c.userId])
  }
  return out
}

/** Where a token put down at `at` stands: in the middle of that square, on a map with squares. */
export function tokenSpot(map: Pick<WorldMap, 'width' | 'height' | 'grid' | 'drawing'>, at: [number, number]): [number, number] {
  const g = gridOf(map as WorldMap)
  return g ? squareMiddle(g, map.height, at) : at
}

/** "Enemy 3": the first number no token on the map is called by already. */
export function numbered(word: 'Enemy' | 'Ally', onMap: Pick<Pin, 'label'>[]): string {
  const taken = new Set(onMap.flatMap((p) => (p.label.startsWith(`${word} `) && /^\d+$/.test(p.label.slice(word.length + 1)) ? [Number(p.label.slice(word.length + 1))] : [])))
  let n = 1
  while (taken.has(n)) n++
  return `${word} ${n}`
}

/** A world's campaigns as the campaign rule needs them (src/campaignRule.ts). */
export type TokenCampaigns = Pick<Campaign, 'id' | 'visibility'>[]

/**
 * Whether every player (and a stranger with the public link) may be told about a page: revealed to
 * players, and not one the campaign rule holds back from anyone (src/campaignRule.ts, `withheld_campaigns`
 * on the server). The most it holds back is from a player with no character, so a page that reaches
 * them reaches everyone: a page of no campaign, or of one that is gone, is the shared world's; one of a
 * campaign is safe only when the world has fewer than two campaigns players can see and that campaign
 * isn't hidden. A player character always goes (as the rule says). Without the campaigns (not read),
 * a page of a campaign counts as one players can't see.
 */
function seen(page: Entity | undefined, campaigns: TokenCampaigns | undefined) {
  if (!page || page.visibility !== 'players' || page.template) return false
  if (page.type === 'pc' || !page.campaignId) return true
  return !!campaigns && reachesPlayer(page, withheldCampaigns(campaigns, []))
}

/**
 * The name players see on a token, kept on the pin (so it also reaches a stranger with the public
 * link), by the turn order's rule (tableStateFor in src/cloud/table.ts): a player character whose page
 * everyone can see, by the page's name; a page they can't see (on any side), or one the campaign rule
 * keeps from some player, as "Enemy N" or "Ally N", never by its name; any other name as it is, unless
 * the Lectern hides names (then a foe or ally is numbered too). A character a player has claimed whose
 * page is still GM only is "Ally N" here too: its name goes only on the members' live link
 * (pinsForPlayers), never on the pin. `name` is the combatant's name, or the name typed for a quick
 * token. A combatant whose page (`entityId`) can't be found here (not read yet, a template, gone)
 * counts as one players can't see: never named. `campaigns` are the world's (see seen).
 */
export function playersName(f: { side: TokenSide; name: string; page?: Entity; entityId?: string; hideNames?: boolean; campaigns?: TokenCampaigns }, onMap: Pick<Pin, 'label'>[]): string {
  if (f.side === 'pc' && f.page && seen(f.page, f.campaigns)) return f.page.name.trim().slice(0, 80) || 'A hero'
  const secret = (!!f.page && !seen(f.page, f.campaigns)) || (!f.page && !!f.entityId)
  const unnamed = secret || (!!f.hideNames && f.side !== 'pc')
  if (unnamed) return numbered(f.side === 'foe' ? 'Enemy' : 'Ally', onMap)
  return (f.name.trim() || f.page?.name.trim() || 'Token').slice(0, 80)
}

/**
 * The name written under a token on a map: a player character goes by their first name there ("Borrin"
 * for "Borrin Halt"), so a party standing together stays readable; everyone else by the whole name, and
 * so does a name whose last word is a number ("Ally 2", never just "Ally") or that is one word.
 */
export function nameOnMap(t: { name: string; side: TokenSide }) {
  const name = t.name.trim().slice(0, 60)
  const words = name.split(/\s+/)
  const first = words[0]
  if (words.length < 2 || /^\d+$/.test(words[words.length - 1])) return name
  return t.side === 'pc' && first.length >= 3 ? first : name
}

/** The combatant a token stands for in this fight: by its own combatant, else by its page when that page is one combatant's only. */
export function fighterOf(t: Pick<Pin, 'entityId' | 'token'>, fighters: Combatant[]): Combatant | undefined {
  const own = t.token?.fighter ? fighters.find((c) => c.id === t.token!.fighter) : undefined
  if (own || !t.entityId) return own
  const same = fighters.filter((c) => c.entityId === t.entityId)
  return same.length === 1 ? same[0] : undefined
}

/** The token that stands for a combatant on a map, if it has one there. */
export function tokenFor<P extends Pick<Pin, 'entityId' | 'token'>>(c: Combatant, tokens: P[], fighters: Combatant[]): P | undefined {
  return tokens.find((t) => t.token?.fighter === c.id) ?? tokens.find((t) => fighterOf(t, fighters)?.id === c.id)
}

/** What the GM's own screen calls a token: its page's name, else its combatant's, else what players see. */
export function realName(t: Pick<Pin, 'entityId' | 'token' | 'label'>, pages: Map<string, Entity>, fighters: Combatant[] = []): string {
  return (t.entityId && pages.get(t.entityId)?.name) || fighterOf(t, fighters)?.name || t.label || 'Token'
}

// ---------- putting tokens down ----------

/** What the GM's screen knows when it puts a token down. */
export interface TokenPlace {
  map: Pick<WorldMap, 'id' | 'worldId' | 'width' | 'height' | 'grid' | 'drawing'>
  /** The tokens on the map now. */
  onMap: Pin[]
  /** The fight in the session in hand (its combatants), if any. */
  fighters: Combatant[]
  /**
   * The world's campaigns, for the campaign rule (see seen). placeToken, placePartyTokens and
   * convertSpots read them again from the database, so a list on screen that hasn't loaded can't name anyone.
   */
  campaigns?: TokenCampaigns
  /** The Lectern's "hide names" (Show players › what players see). */
  hideNames: boolean
  /** New tokens that aren't player characters start Hidden from players (a setting of the device). */
  startHidden: boolean
  /**
   * The fight has started, so players saw its combatants on the map already: only for convertSpots,
   * so a combatant players saw stays in view as a token (one put down from now on follows startHidden).
   */
  started?: boolean
}

/** Who a token is for: a combatant of the fight, a page, or a name typed in. */
export interface TokenWho {
  side: TokenSide
  name: string
  page?: Entity
  /** A combatant's page by id, even when the page itself isn't to hand (then it is never named). */
  entityId?: string
  fighter?: string
}

/** A token's pin, new: what players see named, its ring, shown or hidden. */
export function newToken(cx: TokenPlace, at: [number, number], who: TokenWho, onMap: Pin[] = cx.onMap): Pin {
  // Who may move it is never kept on it (see moversOf).
  const token: PinToken = { side: who.side, ...(who.fighter ? { fighter: who.fighter } : {}) }
  return {
    id: newId(),
    worldId: cx.map.worldId,
    mapId: cx.map.id,
    label: playersName({ ...who, hideNames: cx.hideNames, campaigns: cx.campaigns }, onMap),
    kind: 'point',
    position: tokenSpot(cx.map, at),
    color: colourFor(who.side, onMap),
    // A player character is out in the open; anyone else as the device says (GM only until revealed, unless the GM turned that off).
    visibility: who.side === 'pc' || (cx.started && who.fighter) || !cx.startHidden ? 'players' : 'gm',
    note: '',
    ...(who.page ? { entityId: who.page.id } : {}),
    token,
  }
}

/**
 * The token already on the map for this: a combatant's own (or a token of its page no one else in the
 * fight stands for), or a page's (one token to a page on a map). A name typed in always makes a new one.
 */
export function tokenAlready(cx: Pick<TokenPlace, 'onMap' | 'fighters'>, who: Pick<TokenWho, 'fighter' | 'page'>): Pin | undefined {
  if (who.fighter) {
    const c = cx.fighters.find((x) => x.id === who.fighter)
    const own = c ? tokenFor(c, cx.onMap, cx.fighters) : undefined
    if (own || !who.page) return own
    // a token of the same page that stands for no one else in the fight moves here and stands for this one
    return cx.onMap.find((t) => t.entityId === who.page!.id && !fighterOf(t, cx.fighters))
  }
  return who.page ? cx.onMap.find((t) => t.entityId === who.page!.id) : undefined
}

/** The world's campaigns as they are stored now, for the name players see (see seen). */
const campaignsNow = async (cx: TokenPlace): Promise<TokenPlace> => ({ ...cx, campaigns: await db.campaigns.where({ worldId: cx.map.worldId }).toArray() })

/** Puts a token down at a spot, or moves the one already there for them. Returns how to undo it, and whether one moved. */
export async function placeToken(place: TokenPlace, at: [number, number], who: TokenWho): Promise<{ id: string; moved: boolean; undo: () => Promise<unknown> }> {
  const cx = await campaignsNow(place)
  const had = tokenAlready(cx, who)
  if (had) {
    const was = { position: had.position, token: had.token }
    const token = cleanToken(who.fighter && had.token?.fighter !== who.fighter ? { ...had.token!, fighter: who.fighter } : had.token)
    await db.pins.update(had.id, { position: tokenSpot(cx.map, at), token })
    return { id: had.id, moved: true, undo: () => db.pins.update(had.id, was) }
  }
  const pin = newToken(cx, at, who)
  await db.pins.add(pin)
  return { id: pin.id, moved: false, undo: () => db.pins.delete(pin.id) }
}

/** The squares round a spot, nearest first: the one it's in, then the eight about it, then the ring after. */
function around(cx: TokenPlace, at: [number, number], n: number): [number, number][] {
  const g = gridOf(cx.map as WorldMap)
  const step = g ? g.size : tokenSize(cx.map)
  const middle = tokenSpot(cx.map, at)
  const taken = (p: [number, number]) => cx.onMap.some((t) => t.position && Math.abs(t.position[0] - p[0]) < step / 2 && Math.abs(t.position[1] - p[1]) < step / 2)
  const inside = (p: [number, number]) => p[0] >= 0 && p[1] >= 0 && p[0] <= cx.map.height && p[1] <= cx.map.width
  const out: [number, number][] = []
  for (let r = 0; r < 12 && out.length < n; r++) {
    for (let dy = -r; dy <= r && out.length < n; dy++)
      for (let dx = -r; dx <= r && out.length < n; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue
        const p: [number, number] = [middle[0] - dy * step, middle[1] + dx * step]
        if (inside(p) && !taken(p) && !out.some((q) => q[0] === p[0] && q[1] === p[1])) out.push(p)
      }
  }
  return out
}

/** "Put the whole party down": every character not on the map yet, on the squares round a spot. One Undo takes them all off. */
export async function placePartyTokens(place: TokenPlace, at: [number, number], party: Entity[]): Promise<{ count: number; undo: () => Promise<unknown> }> {
  const cx = await campaignsNow(place)
  const todo = party.filter((pc) => !tokenAlready(cx, { page: pc }))
  const spots = around(cx, at, todo.length)
  const made: Pin[] = []
  todo.forEach((pc, i) => {
    const spot = spots[i]
    if (spot) made.push(newToken(cx, spot, { side: 'pc', name: pc.name, page: pc }, [...cx.onMap, ...made]))
  })
  if (made.length) await db.pins.bulkAdd(made)
  return { count: made.length, undo: () => db.pins.bulkDelete(made.map((p) => p.id)) }
}

/**
 * Once, when the GM opens a map: a combatant of the session in hand still standing on it the old way
 * (Combatant.spot, before tokens) gets a token there instead, and the old spot is cleared. One a
 * token already stands for just loses the old spot. Returns how many tokens it made.
 *
 * What to make is decided inside the transaction, from the session and the map's tokens as they are
 * stored then, so two tabs or devices opening the map at once never make two tokens for one combatant
 * (the second finds the spots cleared, or the tokens there).
 */
export async function convertSpots(place: TokenPlace, session: Pick<Session, 'id'>): Promise<number> {
  if (!place.fighters.some((c) => c.spot?.mapId === place.map.id && Array.isArray(c.spot.at))) return 0
  return db.transaction('rw', [db.pins, db.sessions, db.entities, db.campaigns], async () => {
    const stored = await db.sessions.get(session.id)
    const fighters = stored?.lectern?.combat?.combatants ?? []
    const old = fighters.filter((c) => c.spot?.mapId === place.map.id && Array.isArray(c.spot.at))
    if (!old.length) return 0
    const onMap = tokensOf(await db.pins.where({ mapId: place.map.id }).toArray())
    const cx: TokenPlace = { ...place, onMap, fighters, campaigns: await db.campaigns.where({ worldId: place.map.worldId }).toArray() }
    // Their pages as they are stored (so a page is never missed because a list on screen hasn't loaded yet).
    const ids = [...new Set(old.flatMap((c) => (c.entityId ? [c.entityId] : [])))]
    const pages = new Map((await db.entities.bulkGet(ids)).flatMap((e) => (e ? [[e.id, e] as const] : [])))
    const made: Pin[] = []
    for (const c of old) {
      const page = c.entityId ? pages.get(c.entityId) : undefined
      if (tokenAlready({ onMap: [...onMap, ...made], fighters }, { fighter: c.id, page })) continue
      made.push(newToken(cx, c.spot!.at, { side: sideOf(c.side), name: c.name, page, entityId: c.entityId, fighter: c.id }, [...onMap, ...made]))
    }
    if (made.length) await db.pins.bulkAdd(made)
    await db.sessions
      .where('id')
      .equals(session.id)
      .modify((s) => {
        for (const c of s.lectern?.combat?.combatants ?? []) if (c.spot?.mapId === place.map.id) delete c.spot
      })
    return made.length
  })
}

// ---------- what players get ----------

/** Whether players get this token as it stands: marked for them, not one player's alone, and not under the fog. */
export const tokenForPlayers = (t: Pick<Pin, 'visibility' | 'secretForYou' | 'position' | 'points'>, fog: MapFog | undefined) =>
  t.visibility === 'players' && !t.secretForYou && pinRevealed(fog?.on ? fog : undefined, t)

/**
 * For the turn order players get (tableStateFor): which tokens stand for each combatant of a
 * session's fight, by the GM's ids, and only tokens players get (on a map they can see, marked for
 * them, outside the fog): so their screens can ring whoever's turn it is, and never learn of a token
 * they don't have.
 */
export async function fightTokens(session: Pick<Session, 'worldId' | 'lectern'> | undefined | null): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>()
  const fighters = session?.lectern?.combat?.combatants ?? []
  if (!session || !fighters.length) return out
  const tokens = tokensOf(await db.pins.where({ worldId: session.worldId }).toArray())
  if (!tokens.length) return out
  const maps = new Map((await db.maps.bulkGet([...new Set(tokens.map((t) => t.mapId))])).flatMap((m) => (m ? [[m.id, m] as const] : [])))
  const calendar = (await db.worlds.get(session.worldId))?.calendar
  const now = nowDay(calendar)
  for (const [mapId, m] of maps) {
    if (m.visibility !== 'players') continue
    // As players have them today (a token is no different from any pin there).
    const here = tokens.flatMap((t) => {
      if (t.mapId !== mapId || !tokenForPlayers(t, m.fog)) return []
      const q = playersPin(t, calendar)
      const at = q && pinAt(q, calendar, now)
      return at && tokenForPlayers(at, m.fog) ? [t] : []
    })
    for (const c of fighters) {
      const t = tokenFor(c, here, fighters)
      if (t) out.set(c.id, [...(out.get(c.id) ?? []), t.id])
    }
  }
  return out
}

/** Tokens before everything else (each keeping its order), so a cap on how many pins go out never cuts a token. */
export function tokensFirst<P>(pins: P[], isToken: (p: P) => boolean): P[] {
  return [...pins.filter(isToken), ...pins.filter((p) => !isToken(p))]
}

// ---------- a setting of the device ----------

const START_HIDDEN = 'atlas.tokensStartHidden'

/** "New tokens start hidden" (on unless the GM turned it off on this device): GM only until revealed, as everything else. */
export function tokensStartHidden() {
  try {
    return localStorage.getItem(START_HIDDEN) !== '0'
  } catch {
    return true
  }
}

export function setTokensStartHidden(on: boolean) {
  try {
    if (on) localStorage.removeItem(START_HIDDEN)
    else localStorage.setItem(START_HIDDEN, '0')
  } catch {
    // private window or blocked storage: it just isn't remembered
  }
}
