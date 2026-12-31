import { useEffect, useSyncExternalStore } from 'react'
import { db, type LecternState, type TokenLoans, type WorldMap } from '../db'
import { pinRevealed } from '../fog'
import { foeSeenBy, isFoe, latticeOf, ownView, partyView } from '../mapSight'
import { isRealm } from '../mapLineKinds'
import { nowDay, pinAt, playersPin } from '../mapTime'
import { lentTo, liveHealth, moversOf, namedForPage, nameNow, sideOf, speedOf, tokensFirst } from '../mapTokens.ts'
import { readDoors, readPin, tokenOut, type LiveDoor, type LivePin } from './livePins'
import { writtenOn } from '../paintedNames'
import { picturesOver, shownPictures } from '../pictureLayerList'
import { sightNow } from '../sightNow'
import { ownAfterJoin, ownAfterPart, ownAfterRules, ownMessage, type OwnHeard, type OwnKept, type OwnOut, type OwnPart } from '../ownView'
import { listenLimit, readMove, readNo, readRules, readStop, type LiveRules, type MoveWhy, type StopWhy, type TokenMove } from '../tokenMoves'
import { JOINED, joinRoom, postOnce } from './live'

/**
 * The live map: while the GM shows a map (World.showing with a mapId), players' screens follow its
 * fog and pins within a second, without the GM pressing Show again.
 *
 * The picture players have is always the players' copy of the map (the fog painted on, GM-only
 * pieces left out), which syncs like any other file: that copy is the truth, and it's what a
 * player who opens the app late gets. Syncing a whole picture takes a while though, so in between
 * the GM's app says what changed in the GM's room ("table:<world>", where only a GM can send):
 *  - "map" (GM → players): a small piece of the players' copy, cut out where the fog just changed
 *    (never the clean map: a covered spot inside the piece is as black in it as in the copy), where
 *    it sits, and the pins players may see on the map right now. Each piece says which version of
 *    the copy it makes and which one it was painted over, so an app that missed one knows.
 *  - "map-ask" (player → GM, in the members' room): "this is the version I have", sent when a
 *    player's app opens the map, comes back from sleep, or finds a piece missing. The GM's app
 *    answers with the whole picture, small, if that version is behind.
 *  - "token-move" (player → GM, in the GM's inbox "gm:<world>", where players post and only a GM
 *    listens): a player's try at moving their own token, with the way it went. The GM's app keeping the
 *    map live judges it (src/tokenMoves.ts) and, if it is allowed, moves the token, which the next "map"
 *    carries; if not, "token-no" (GM → players, in the GM's room) says which try and why, by a fixed
 *    word. One that went only part of the way (a wall, the edge of the fog) gets the pins straight away
 *    and then "token-stop", which try and what stopped it, by one of two fixed words.
 * Each "map" with pins also carries who may move each token (a player character's players and anyone
 * the GM lent it to, by user id, worked out on the GM's device: the rooms are the world's members',
 * unlike the pin itself, which reaches a stranger with the public link too), that token's speed (for the
 * warning on the player's screen), in the fight players are told about a foe's rough health word and a
 * played character's hit points, and the GM's rules for moving tokens. It also carries a badge for each
 * door the GM opened or shut whose state differs from the players' picture, where the map is uncovered
 * (a spot and open or not, never which door: doorsForPlayers).
 *  - "own" (GM → players, in the GM's room), on a map in Each their own (src/ownView.ts): for the
 *    player characters' tokens players get, the cells of uncovered map each has seen of its own and who
 *    plays it (the user ids of its approved players, as its movers already say), the cells of the
 *    characters' tokens they don't get now all together, and for each foe players get, which of those
 *    tokens see it now; in parts, sent when it changes (a few times a second at most) and again when a
 *    player's app asks for the map. Whether the map is in Each their own goes with every list of pins
 *    (the rules' `each`): a phone lets go of what it heard the moment one says it isn't, so nothing is
 *    ever said to take a cover off. Each player's app covers what their own character hasn't seen.
 * Nothing here is saved: pieces sit over the picture on the player's device until the synced copy
 * catches up with them.
 */

/** A pin as players see it on a shown map, and a door's badge (src/cloud/livePins.ts, with how each is read when it arrives). */
export type { LiveDoor, LivePin }

/** A piece of the players' copy: where it sits (fractions of the picture, from its top left) and the piece itself. */
export interface MapPatch {
  /** The version of the players' copy this piece brings a player to, and the one it was painted over. */
  v: number
  prev: number
  box: [number, number, number, number]
  /** A JPEG as a data: address. */
  url: string
  /** The whole picture (after a player asked, or when all of it changed). */
  whole?: boolean
  /** Sent smaller than the copy itself, so it looks soft until the synced copy arrives. */
  soft?: boolean
}

export interface LiveMapState {
  /** The GM's id of the picture these belong to. */
  asset: string
  patches: MapPatch[]
  /** The pins to draw, once the GM's app has said (until then, the ones that came with the world). */
  pins?: LivePin[]
  /** The GM's rules for moving tokens, as they came with the pins (an older GM app sends none). */
  rules?: LiveRules
  /** Badges for the doors the GM opened or shut, as they came with the pins (readDoors; inside the picture is looked at where it is drawn). */
  doors?: LiveDoor[]
  /** Each their own (src/ownView.ts): who has seen what, and who sees each foe now, as the GM's app last said (for which showing: `own.show`). */
  own?: OwnHeard
}

/**
 * The pins players see on a map, as public.player_view sends them: none of a map they can't see,
 * only pins marked for players, never one under the fog, and a linked page's name only when that
 * page is revealed to everyone. On a player's own device the world's copy is already filtered, so
 * this changes nothing there. `players` (page id → user ids, the GM's app only, for the live link)
 * says who plays each character, so a player character's token goes out with who may move it.
 *
 * `claimed` (the characters players have claimed, approved: on the GM's device only, for the live
 * link and the table screen) names a claimed character's token whose page is still GM only, as the
 * turn order does (tableStateFor): its pin says "Ally 1", because the pin reaches a stranger with the
 * public link too, but the table knows who it is. Left out, it is who `players` says plays someone.
 *
 * `more` (the GM's app only, for the live link): `loans`, the tokens the GM lent to players
 * (gmScreen.tokenLoans), who may move them too; and `fight`, the fight players are told about
 * (fightPlayersSee), for a foe's rough health word and a played character's hit points (liveHealth).
 * None of it is ever on a pin. `showNames`: the session in hand names foes and allies, so a token still
 * called "Enemy 1" goes by its page's name once that page is revealed, as in the turn order (nameNow).
 *
 * Tokens come first, so a map with more pins than a message carries (PINS_MAX) never loses one.
 */
export async function pinsForPlayers(
  map: WorldMap | null | undefined,
  players?: ReadonlyMap<string, readonly string[]>,
  claimed?: ReadonlySet<string>,
  more: { loans?: TokenLoans; fight?: Pick<LecternState['combat'], 'combatants'>; showNames?: boolean } = {},
): Promise<LivePin[]> {
  if (!map || map.visibility !== 'players') return []
  const fog = map.fog?.on ? map.fog : undefined
  // A shown map is the map as it is today: each thing where it stands now, and nothing that isn't there now.
  const world = await db.worlds.get(map.worldId)
  const calendar = world?.calendar
  const now = nowDay(calendar)
  const all = await db.pins.where({ mapId: map.id }).toArray()
  const shown = all
    // (a pin shown to one player alone never goes on a screen the whole table sees: not the GM's GM-only
    // one with its list, nor the copy on that player's own device, which the server marks secretForYou)
    // (nor an earlier picture of the map, which travels as a pin: a shown map is today's, src/mapPictures.ts)
    .filter((p) => p.visibility === 'players' && !p.secretForYou && !p.picture && pinRevealed(fog, p))
    .flatMap((p) => {
      // As players have it: nothing still to come, nothing the GM marked Private (so one gone on a Private day is still there for them).
      const theirs = playersPin(p, calendar)
      const q = theirs && pinAt(theirs, calendar, now)
      return q && (q === p || pinRevealed(fog, q)) ? [q] : []
    })
  const linked = await db.entities.bulkGet([...new Set(shown.flatMap((p) => (p.entityId ? [p.entityId] : [])))])
  // Party's view, a second lock behind the write's own (sightWrite, src/partySight.ts): a shown foe in
  // uncovered map that no character sees isn't sent, whoever put it there (another device, by sync).
  // The sight for the map as it is now is waited for (worked out first if it isn't kept), so no pins
  // go out meanwhile; if it can't be worked out, no foe goes.
  const sight = partyView(map) ? await sightNow(map, all).catch(() => null) : undefined
  // (a foe carrying its own light by the eyes' clear line alone, as the write decided it: foeSeenBy)
  const pins = sight === undefined ? shown : shown.filter((p) => !isFoe(p) || (!!sight && foeSeenBy(sight, map.fog)(p)))
  const byId = new Map(linked.flatMap((e) => (e ? [[e.id, e] as const] : [])))
  const pages = new Map(linked.flatMap((e) => (e && e.visibility === 'players' && !e.template ? [[e.id, e.name] as const] : [])))
  // Claimed characters whose pages players can't all see: named on the live link only.
  const known = claimed ?? new Set(players?.keys() ?? [])
  const claimedNames = new Map(linked.flatMap((e) => (e && e.type === 'pc' && !e.template && !pages.has(e.id) && known.has(e.id) && e.name.trim() ? [[e.id, e.name.trim().slice(0, 80)] as const] : [])))
  const isToken = (p: (typeof pins)[number]) => !!p.token && p.kind === 'point' && !!p.position
  // A token's Speed is read only from a page players can see, or from the character one of the
  // token's movers plays (their own sheet): a lent hireling's private page says nothing to the room,
  // and the phone counts 30 ft for it.
  const speedPage = (p: (typeof pins)[number], movers: readonly string[]) => {
    const page = p.entityId ? byId.get(p.entityId) : undefined
    return page && (pages.has(page.id) || (page.type === 'pc' && !!players?.get(page.id)?.some((u) => movers.includes(u)))) ? page : undefined
  }
  const campaigns = more.showNames && pins.some(isToken) ? await db.campaigns.where({ worldId: map.worldId }).toArray() : undefined
  // (worked out from the picture players have: a name they can read on it needs no tag beside it)
  const written = writtenOn(map, false, shownPictures(picturesOver(world, map.id)).length > 0)
  const out = tokensFirst(pins, isToken).map((q) => {
    const p = isToken(q) && more.showNames ? { ...q, label: nameNow(q, q.entityId ? byId.get(q.entityId) : undefined, { campaigns, fighters: more.fight?.combatants }) } : q
    const movers = isToken(p) ? moversOf(p, players, more.loans) : []
    return {
      id: p.id,
      label: (isToken(p) && sideOf(p.token!.side) === 'pc' && p.entityId && claimedNames.get(p.entityId)) || p.label || (p.entityId && pages.get(p.entityId)) || '',
      // A token is all the pin says about it (nothing on it is GM only), and its page only when players have it.
      ...(isToken(p)
        ? {
            token: tokenOut(
              p.token,
              movers,
              (page) => speedOf(page, true),
              speedPage(p, movers),
              liveHealth(p, more.fight?.combatants, !!p.entityId && !!players?.get(p.entityId)?.length),
            ),
            // (never for a token in disguise: one whose "Players see" name isn't its page's, namedForPage)
            ...(p.entityId && pages.has(p.entityId) && (sideOf(p.token!.side) === 'pc' || namedForPage(p.label, pages.get(p.entityId))) ? { entityId: p.entityId } : {}),
          }
        : {}),
      kind: p.kind,
      position: p.position,
      points: p.points,
      color: p.color,
      line: p.line,
      width: p.width,
      straight: p.straight === true || undefined,
      number: map.numbers ? p.number : undefined,
      piece: !!p.pieceId || undefined,
      written: (!isToken(p) && !p.party && p.kind !== 'line' && written(p.label || (p.entityId && pages.get(p.entityId)) || '', isRealm(p))) || undefined,
      party: (p.party && !!p.position) || undefined,
    }
  })
  return out.slice(0, PINS_MAX)
}

const tableRoom = (cloudId: string) => `table:${cloudId}`
const membersRoom = (cloudId: string) => `members:${cloudId}`
const inboxRoom = (cloudId: string) => `gm:${cloudId}`

/** The most a piece may weigh once it's text, so a message stays well inside what a live room carries. */
export const PATCH_MAX_CHARS = 170_000
const PATCHES_KEPT = 60
const PINS_MAX = 400

// ---------- what a player's app has heard ----------

const states = new Map<string, LiveMapState>()
const listeners = new Map<string, Set<() => void>>()
const tell = (cloudId: string) => listeners.get(cloudId)?.forEach((l) => l())

const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : undefined)
const text = (x: unknown, max: number) => (typeof x === 'string' ? x.slice(0, max) : '')

function readPatch(p: Record<string, unknown>): MapPatch | undefined {
  const v = num(p.v)
  const box = Array.isArray(p.box) && p.box.length === 4 ? p.box.map(num) : undefined
  const url = typeof p.img === 'string' && p.img.length <= PATCH_MAX_CHARS * 2 && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(p.img) ? p.img : undefined
  if (v === undefined || !url || !box || box.some((n) => n === undefined || n < 0 || n > 1)) return undefined
  const [x0, y0, x1, y1] = box as number[]
  if (x1 <= x0 || y1 <= y0) return undefined
  return { v, prev: num(p.prev) ?? 0, box: [x0, y0, x1, y1], url, whole: p.whole === true || undefined, soft: p.soft === true || undefined }
}

/** What this app keeps of Each their own for each world it hears (src/ownView.ts OwnKept: the parts of a message, the last whole one, and whether the last list of pins said the map is in it). */
const ownKept = new Map<string, OwnKept>()

/** Puts what is kept of Each their own on the state of the picture it is for (or takes it off), and tells the screens if that changed. */
function keepOwn(cloudId: string, next: OwnKept) {
  ownKept.set(cloudId, next)
  const was = states.get(cloudId)
  const heard = next.heard
  if (!was) {
    if (heard) {
      states.set(cloudId, { asset: heard.asset, patches: [], own: heard })
      tell(cloudId)
    }
    return
  }
  const own = heard?.asset === was.asset ? heard : undefined
  if (was.own === own) return
  const state: LiveMapState = { ...was }
  if (own) state.own = own
  else delete state.own
  states.set(cloudId, state)
  tell(cloudId)
}

/** A part of an "own" message (src/ownView.ts), read with care; once every part of it is in, it is what this app keeps. */
function hearOwn(cloudId: string, p: Record<string, unknown>) {
  const had = ownKept.get(cloudId) ?? { parts: [] }
  const next = ownAfterPart(had, p)
  if (next !== had) keepOwn(cloudId, next)
}

function hear(cloudId: string, p: Record<string, unknown>) {
  const asset = text(p.asset, 80)
  if (!asset) return
  const had = states.get(cloudId)
  const state: LiveMapState = had?.asset === asset ? { ...had } : { asset, patches: [] }
  if (Array.isArray(p.pins)) {
    state.pins = (p.pins as Record<string, unknown>[]).slice(0, PINS_MAX).map(readPin).filter((x): x is LivePin => !!x)
    // The rules come with every list of pins (none from an older GM app), and so do the door badges.
    state.rules = readRules(p.rules)
    state.doors = readDoors(p.doors)
    // ...and whether the map is in Each their own: if not, what was heard of it goes now.
    const kept = ownAfterRules(ownKept.get(cloudId) ?? { parts: [] }, !!state.rules?.each)
    ownKept.set(cloudId, kept)
    if (kept.heard?.asset === asset) state.own = kept.heard
    else delete state.own
  }
  const patch = readPatch(p)
  const last = state.patches.at(-1)?.v ?? 0
  // The same piece twice, or an older one arriving late, adds nothing.
  if (patch && patch.v > last) state.patches = patch.whole ? [patch] : [...state.patches, patch].slice(-PATCHES_KEPT)
  states.set(cloudId, state)
  tell(cloudId)
}

/**
 * The pieces that can be laid over a player's picture, given the version of the picture they have:
 * those newer than it, as long as each follows on from the one before. `gap` says a piece is
 * missing (the rest can't be trusted to add up), so the app should ask for the whole picture.
 */
export function usablePatches(patches: MapPatch[], have: number) {
  const use: MapPatch[] = []
  let at = have
  for (const p of patches) {
    if (p.v <= at) continue
    if (!p.whole && p.prev > at) return { use, at, gap: true }
    use.push(p)
    at = p.v
  }
  return { use, at, gap: false }
}

/**
 * A player's side: listens for the live map of a joined world while something that shows it is on
 * screen. Gives what's been heard for this picture (the GM's id of it), or undefined.
 */
export function useLiveMap(cloudId: string | undefined, asset: string | undefined) {
  useEffect(() => {
    if (!cloudId) return
    const table = joinRoom(tableRoom(cloudId))
    table.on('map', (p) => hear(cloudId, p))
    table.on('own', (p) => hearOwn(cloudId, p))
    // After a dropped connection the pins said before may be out of date: back to the world's own until the GM's app answers.
    // (What each character has seen stays until the next list of pins says: a cover a moment too long, never none too soon.)
    table.on(JOINED, () => {
      const k = ownKept.get(cloudId)
      if (k) ownKept.set(cloudId, ownAfterJoin(k))
      const s = states.get(cloudId)
      if (s?.pins) {
        states.set(cloudId, { ...s, pins: undefined, rules: undefined, doors: undefined })
        tell(cloudId)
      }
    })
    return () => table.leave()
  }, [cloudId])
  const state = useSyncExternalStore(
    (l) => {
      if (!cloudId) return () => {}
      const set = listeners.get(cloudId) ?? new Set()
      listeners.set(cloudId, set)
      set.add(l)
      return () => set.delete(l)
    },
    () => (cloudId ? states.get(cloudId) : undefined),
  )
  return state && state.asset === asset ? state : undefined
}

const asked = new Map<string, { asset: string; have: number; at: number }>()

/** A player's app tells the GM's which version of the picture it has (so it's sent the whole one if that's behind). */
export function askForMap(cloudId: string, asset: string, have: number) {
  // The same map is often on screen twice (the pop-up and the Now tab): one ask does for both.
  const was = asked.get(cloudId)
  if (was && was.asset === asset && was.have === have && Date.now() - was.at < 1000) return Promise.resolve(false)
  asked.set(cloudId, { asset, have, at: Date.now() })
  const room = joinRoom(membersRoom(cloudId))
  return room.send('map-ask', { asset, have }).finally(() => room.leave())
}

/** Calls fn each time a player's app connects to the GM's room (when the app opens, and again after the phone slept). */
export function onTableJoined(cloudId: string, fn: () => void) {
  const table = joinRoom(tableRoom(cloudId))
  table.on(JOINED, fn)
  if (table.connected()) fn()
  return () => table.leave()
}

/**
 * A player's try at moving their own token: to the GM's inbox, where only a GM listens, tried twice.
 * False if it couldn't be sent (then it went nowhere else).
 */
export async function sendTokenMove(cloudId: string, move: TokenMove) {
  return (await postOnce(inboxRoom(cloudId), 'token-move', move)) || postOnce(inboxRoom(cloudId), 'token-move', move)
}

/**
 * Calls `no` when the GM's app turns down a try, and `stop` when a try went only part of the way (heard
 * from the GM's room only, read field by field: fixed words only).
 */
export function onTokenAnswer(cloudId: string, no: (n: string, why: MoveWhy | 'other') => void, stop: (n: string, why: StopWhy) => void) {
  const table = joinRoom(tableRoom(cloudId))
  table.on('token-no', (p) => {
    const it = readNo(p)
    if (it) no(it.n, it.why)
  })
  table.on('token-stop', (p) => {
    const it = readStop(p)
    if (it) stop(it.n, it.why)
  })
  return () => table.leave()
}

/** What a GM's device says in the GM's room about keeping a shown map live (src/liveHost.ts). */
export interface LiveHostWord {
  mapId: string
  /** The device's own made-up id (thisDevice in src/fog.ts): another window of that same device carries on. */
  device: string
  /** When it claimed the map (claimTime: its clock, never before a claim it heard); none from a device that doesn't say. */
  at?: number
  /** It lets the map go (its last window on the world closed): another GM device takes it over. */
  released?: boolean
}

/**
 * Says in the GM's room, where only GMs can send, that this device keeps a shown map live now (a claim,
 * src/liveHost.ts), or lets it go (`released`). Said as soon as the room has joined, however long that
 * takes, and once; `said` is called when it went out. Returns a function that drops it if it hasn't gone yet.
 */
export function sayLiveHost(cloudId: string, w: LiveHostWord, said?: () => void) {
  const table = joinRoom(tableRoom(cloudId))
  const payload = { mapId: w.mapId.slice(0, 80), device: w.device.slice(0, 40), ...(w.at !== undefined ? { at: w.at } : {}), ...(w.released ? { released: true } : {}) }
  let over = false
  let trying = false
  const go = async () => {
    if (over || trying || !table.connected()) return
    trying = true
    const ok = await table.send('live-host', payload)
    trying = false
    if (!ok || over) return
    over = true
    said?.()
    table.leave()
  }
  table.on(JOINED, () => void go())
  void go()
  return () => {
    if (over) return
    over = true
    table.leave()
  }
}

/** Calls fn when a GM's device says it keeps a map live now, or lets it go (sayLiveHost), read with care. */
export function onLiveHost(cloudId: string, fn: (w: LiveHostWord) => void) {
  const table = joinRoom(tableRoom(cloudId))
  table.on('live-host', (p) => {
    const mapId = typeof p.mapId === 'string' && p.mapId.length <= 80 ? p.mapId : ''
    const device = typeof p.device === 'string' && p.device.length <= 40 ? p.device : ''
    const at = typeof p.at === 'number' && Number.isFinite(p.at) && p.at > 0 ? p.at : undefined
    if (mapId && device) fn({ mapId, device, ...(at !== undefined ? { at } : {}), ...(p.released === true ? { released: true } : {}) })
  })
  return () => table.leave()
}

/**
 * For a GM's device that isn't keeping a shown map live (src/liveHost.ts): `map` each time a device
 * keeping a map live is heard (a list of the map, an answer to a try, a cover in Each their own: only
 * such a device sends those), and `tried` each time a player's try arrives in the GM's inbox (nothing in
 * it is read: a device keeping the map live judges it).
 */
export function watchLiveMap(cloudId: string, heard: { map: () => void; tried: () => void }) {
  const table = joinRoom(tableRoom(cloudId))
  const inbox = joinRoom(inboxRoom(cloudId))
  for (const kind of ['map', 'token-no', 'token-stop', 'own']) table.on(kind, () => heard.map())
  inbox.on('token-move', () => heard.tried())
  return () => {
    table.leave()
    inbox.leave()
  }
}

/** Calls fn when the GM's app says the world changed in the cloud (a newer copy of the picture may be there). */
export function onWorldChanged(cloudId: string, fn: () => void) {
  const room = joinRoom(membersRoom(cloudId))
  room.on('changed', fn)
  return () => room.leave()
}

// ---------- the GM's side ----------

/**
 * What players' apps are told in Each their own about the map shown (ownMessage, src/ownView.ts), from
 * `sent`, exactly the pins they get now (pinsForPlayers), who plays each character (`players`: page id
 * → the approved players' user ids, as for the tokens' movers), the GM's loans (gmScreen.tokenLoans: a
 * token lent to a player is that player's eye too), and the sight kept on this device; undefined for a
 * map not in it. If the sight can't be worked out, no foe is said to be seen by anyone.
 */
export async function ownForPlayers(map: WorldMap | null | undefined, sent: readonly LivePin[], players?: ReadonlyMap<string, readonly string[]>): Promise<OwnOut | undefined> {
  if (!map || map.visibility !== 'players' || !ownView(map)) return undefined
  const sight = await sightNow(map).catch(() => undefined)
  const loans = (await db.worlds.get(map.worldId))?.gmScreen?.tokenLoans
  const mine = await db.pins.where({ mapId: map.id }).toArray()
  // (each token's page, from the GM's own pins: the live link sends it only for a page players can see)
  const pages = new Map(mine.map((p) => [p.id, p.entityId] as const))
  const lent = new Map(mine.flatMap((p) => (p.token ? [[p.id, lentTo(loans, p.id)] as const] : [])).filter(([, l]) => l.length > 0))
  return ownMessage(map.fog, sight?.L ?? latticeOf(map), sent, sight ? { each: sight.each, spots: sight.spots } : undefined, { players: players ?? new Map(), pages, lent })
}

/** What the GM's app says about the map it's showing: see the top of this file. Only ever cut from the players' copy. */
export interface MapMessage {
  asset: string
  v: number
  prev?: number
  box?: [number, number, number, number]
  img?: string
  whole?: boolean
  soft?: boolean
  pins: LivePin[]
  /** The GM's rules for moving tokens, as players need them (src/tokenMoves.ts rulesOut). */
  rules?: LiveRules
  /** Badges for the doors the GM opened or shut where players can see them (doorsForPlayers in src/cloud/livePins.ts): a spot and a yes or no each. */
  doors?: LiveDoor[]
}

/**
 * The GM's side of a shown map: `send` says something to every player, `onAsk` is called when a
 * player's app says which version of a picture it has, and `onMove` with each player's try at moving
 * a token (read field by field, and at most a few a second from one sender: see listenLimit), which
 * `no` turns down. A try from someone `who.member` doesn't know is dropped before it is counted (so
 * made-up ids can't use up what everyone together may send) and goes to `who.stranger` instead, with
 * no answer. Returns a function that closes it.
 */
export function hostLiveMap(
  cloudId: string,
  onAsk: (asset: string, have: number) => void,
  onMove?: (move: TokenMove) => void,
  who?: { member: (uid: string) => boolean; stranger: (uid: string) => void },
) {
  const table = joinRoom(tableRoom(cloudId))
  const members = joinRoom(membersRoom(cloudId))
  // Only GMs may listen in the inbox (a server without it just doesn't let anyone in).
  const inbox = onMove ? joinRoom(inboxRoom(cloudId)) : undefined
  members.on('map-ask', (p) => {
    const asset = text(p.asset, 80)
    if (asset) onAsk(asset, num(p.have) ?? 0)
  })
  const hear = listenLimit()
  inbox?.on('token-move', (p) => {
    const move = readMove(p)
    if (!move) return
    if (who && !who.member(move.uid)) return who.stranger(move.uid)
    if (hear(move.uid)) onMove!(move)
  })
  return {
    send: (m: MapMessage) => table.send('map', m),
    /** Turns a try down: its id and why, by one of the fixed words (never anything from the try). */
    no: (n: string, why: MoveWhy) => table.send('token-no', { n: n.slice(0, 40), why }),
    /** Says a try went only part of the way: its id and what stopped it, by one of the two fixed words. */
    stopped: (n: string, why: StopWhy) => table.send('token-stop', { n: n.slice(0, 40), why }),
    /** One part of what each character has seen (Each their own, src/ownView.ts ownParts). */
    own: (part: OwnPart) => table.send('own', part),
    close: () => {
      table.leave()
      members.leave()
      inbox?.leave()
    },
  }
}
