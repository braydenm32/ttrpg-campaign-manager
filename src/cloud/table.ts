import { liveQuery } from 'dexie'
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { blankLectern, db, newId, type Campaign, type Entity, type LecternState, type RollCall, type Session, type Sound } from '../db'
import { initiativeOrder, sayableConditions } from '../encounters'
import { foesWinTies } from '../initiativeRules'
import { paceIn } from '../travel'
import { recordingStore } from '../recordingStore'
import {
  inParts,
  keepRuler,
  keepStroke,
  markBy,
  MOST_LINES,
  personOf,
  readRuler,
  readStroke,
  readWipe,
  reqIn,
  roundPoints,
  rulerPoints,
  rulersUp,
  SEND_EVERY,
  stillUp,
  uidIn,
  wipe,
  type LineCaps,
  type MarkBy,
  type MarkPeople,
  type Point,
  type Ruler,
  type Stroke,
  type Wipe,
} from '../tableMarks'
import { listenLimit } from '../tokenMoves'
import { supabase } from './client'
import { joinRoom, JOINED, postOnce, sendOnce, type LiveRoom } from './live'
import { noteGone, WORLD_GONE, type Gone } from './gone'
import { listPlayers, loadMemberWorld, memberWorldId, soundsLikeGM } from './players'
import { firstName } from '../firstName'

/**
 * The live link between the GM's Lectern and the players' Common Room. Nothing here is saved
 * anywhere: it's what's happening at the table right now. Three rooms per world:
 *  - "members:<world>", where anyone in the world can send, so nothing from it counts as the GM's:
 *    - "hello" (player → GM): a player just opened the app; the GM's app answers with "table".
 *    - "dice" (players): a roll the whole table sees.
 *    - "ping" (players): "look here", a spot on a map everyone looking at that map sees for a moment.
 *    - "downtime" (player → GM): a player sent downtime, so the GM's list reloads.
 *    - "signal" and "call-answer", but only from a server without the GM's inbox yet (see below).
 *    A roll or a ping carries its sender's user id, and shows under that member's name from the
 *    world's member list (their characters' first names, or the name they joined with); the name
 *    it's signed with counts only for an older app that sends no id. Realtime doesn't say who really
 *    sent a message, so the id is only what the sender's app says: a player's app could put another
 *    player's on. Never a GM's: a GM's app doesn't send here, so one that says it's from a GM, or
 *    goes by a GM's name (or one like "GM"), shows as "(a player)".
 *  - "table:<world>", where only a GM can send (public.channel_allowed), so players can trust it:
 *    - "table" (GM → players): the session being played, the scene, whose turn it is, the music.
 *      Only the app that's running the session says it ("off" once it stops), so another of the
 *      GM's apps with the world open never takes it off players' screens.
 *    - "recording" (GM → players): the GM's app that records says so every minute while it does,
 *      and once more when it stops (players see "This session is being recorded"). Each app says
 *      it under its own made-up id, so one app stopping doesn't hide another that's still recording.
 *    - "dice" and "ping" (GM): the GM's own rolls and pings.
 *    - "downtime" (GM → players): the GM answered downtime.
 *    - "signal-seen" (GM → players): the GM saw a signal.
 *    - "drawings" (GM → players): the marker lines on the map being shown, with whose each is, for an
 *      app that just opened or woke (it answers "hello", which carries a made-up request id; the answer
 *      names the ids it answers, and comes at most once every two seconds, in parts of about 150 KB).
 *      Only an app that asked takes it as the whole truth (keeping lines it heard itself in the last
 *      ten seconds); every other app only adds the lines it didn't have.
 *  Drawing on the map being shown and the ruler everyone sees (src/tableMarks.ts) go both ways, as
 *  pings and shapes do: a player's in the members' room with their user id, a GM's in the GM's room
 *  with that GM's own user id (only GMs can send there).
 *    - "draw": a line, growing (the whole line so far under one id, at most eight times a second) and
 *      once more when it is finished. Its colour is never sent: each device works it out.
 *    - "draw-wipe": lines taken off: by id (Undo), all of the sender's own ("Wipe mine"), and only from
 *      the GM's room everyone's on a map ("Wipe drawings").
 *    - "ruler": someone's ruler, its points alone (each device works out what it says), or "off" when
 *      they let go or leave the tool; one not heard of for ten seconds goes anyway.
 *    A mark from someone who isn't a member of the world (or from a GM, in the members' room) shows
 *    nowhere, nor one for a map that isn't the one being shown (held a few seconds, in case this app
 *    learns of a new showing late), and one player is heard at most a dozen times a second (the GM's
 *    room has a limit of its own, so players can't crowd out the GM's marks). Realtime can't prove who sent a
 *    message, so a player's app could draw or wipe as another player: that is accepted (nothing worse
 *    can happen: src/tableMarks.ts reads every field with care and keeps a few lines a person). When the
 *    GM stops showing the map, or shows another, every device lets the drawings go (forShowing).
 *  - "gm:<world>", the GM's inbox: anyone in the world can post, only a GM can listen, so a secret
 *    roll's result isn't in a room every player's app hears:
 *    - "signal" (player → GM): "I'd like to do something", "I need a break" or "I'll use inspiration".
 *    - "call-answer" (player → GM): a player's result for the roll the GM called for.
 *    - "secret-roll" (player → GM): a roll a player made "Just to my GM".
 *    If the post fails, nothing goes anywhere else: the player is told it didn't reach the GM.
 * The GM's messages go only to the GM's room (every server has it since 20261029010000_review_fixes.sql),
 * and players' apps only believe GM messages from there: one in the members' room is a player's.
 * Only what the GM's own filters let through is ever sent: never scene notes, a condition the GM
 * typed in, a foe's conditions or a page players can't see. Hit points never go with the turn order:
 * only a shown live map's pins carry any (src/cloud/livePins.ts), in the fight players are told about,
 * and only as a foe token's rough word (Unhurt, Hurt, Bloodied, Down; a foe's numbers never leave the
 * GM's device) and a player character's own numbers on its token, which go with the live map to every
 * player's device in the room and are drawn only on the devices of the players who play it.
 */

export interface TableTurn {
  id: string
  name: string
  side: 'pc' | 'ally' | 'foe'
  /** The GM's id of a player character's page, so its player gets "your turn". */
  entityId?: string
  /**
   * A player character's ready-made conditions ("Poisoned", "Frightened 2"), so its player sees
   * them on their phone. Never a foe's or ally's, never one the GM typed in, and none at all
   * with the Lectern's "Players see their characters' conditions" off.
   */
  conditions?: string[]
  /**
   * The tokens that stand for this combatant on a map (src/mapTokens.ts), by the GM's pin ids, so
   * players' screens ring whoever's turn it is: only tokens players get anyway (marked for them, on a
   * map they can see, outside the fog), never one they can't see.
   */
  tokens?: string[]
}

export interface TableState {
  session: { id: string; number: number; title: string; campaignId: string }
  scene?: { name: string; entityId?: string }
  music?: string[]
  combat?: { round: number; turnId?: string; order: TableTurn[] }
  /** A roll the GM has called for: who should roll (the GM's ids of their characters; empty for everyone) and what. */
  call?: { id: string; label: string; dice: string; dc?: number; /** How the dice are read (RollCall.way): on its own it says nothing of the number. */ way?: RollCall['way']; secret?: boolean; to: string[]; /** "Ask for initiative": the answer goes into the turn order. */ initiative?: boolean }
  /** Running or paused countdowns. endsAt is on the sender's clock until it arrives, then on this device's. */
  timers?: { id: string; label: string; endsAt?: number; left?: number }[]
  /**
   * The journey, when the GM ticks "Players see how it's going": the day, how far along (0 to 1),
   * about how many days are left, and where to only when the place's page is one everyone can see.
   * Never the encounter table, the encounters or the rations.
   */
  journey?: { day: number; progress: number; daysLeft?: number; to?: string }
  /**
   * Who's speaking (src/speaking.tsx): their name, a line they say, and, only for a page everyone can
   * see (or a character a player has claimed), that page's id for its portrait. Anyone else is a
   * shadow under the name the GM typed: their page's id and name are never sent.
   */
  speaker?: TableSpeaker
}

export interface TableSpeaker {
  /** For telling one turn of speaking from the next. */
  id: string
  name: string
  line?: string
  /** The GM's id of their page, only when players may see it (its picture is the portrait). */
  entityId?: string
}

export interface TableRoll {
  id: string
  who: string
  expr: string
  total: number
  detail: string
  crit?: 'high' | 'low'
  /** What it means in words ("3 successes", "with Hope"). An older app sends none: its detail says it. */
  outcome?: string
  /** Typed in from real dice, not rolled by the app. */
  typed?: boolean
  /** A player's roll sent to the GM alone ("Just to my GM"): only ever in the GM's own list. */
  secret?: boolean
  at: number
  /** A player's roll, from the members' room: who sent it, so its name can be looked up again. */
  from?: Sender
}

/** Who a message in the members' room came from: their user id (an older app sends none) and the name it was signed with. */
interface Sender {
  uid?: string
  said: string
}

/** `want`: "I'd like this" in a shop (the item is entityId, the GM's own id for it). */
export type SignalKind = 'act' | 'break' | 'inspiration' | 'want' | 'bought'

export interface TableSignal {
  id: string
  kind: SignalKind
  who: string
  /** The GM's id of the character (for inspiration), or of the item a player would like (want). */
  entityId?: string
  at: number
}

/** A player's result for a called roll, as the GM hears it. */
export interface CallAnswer {
  id: string
  callId: string
  entityId?: string
  who: string
  expr: string
  total: number
  detail: string
  crit?: 'high' | 'low'
  outcome?: string
  /** Typed in from real dice. */
  typed?: boolean
}

/** "Look here": a spot on a map (the GM's map id, image coordinates [y, x]). */
export interface MapPing {
  id: string
  mapId: string
  at: [number, number]
  who: string
  /** From the GM (drawn in the GM's colour). */
  gm?: boolean
  /** From the master screen in the middle of the table (the GM's room, src/masterScreen.tsx): drawn in the table's grey. */
  table?: boolean
  /** When it arrived, on this device's clock. */
  time: number
  /** A player's ping: who sent it, so its name can be looked up again. */
  from?: Sender
  /** Only on this screen (a GM's ping on a map players can't see). */
  local?: boolean
}

/** A spell shape on a map ("my fireball goes here"), kept until whoever placed it (or the GM) clears it. */
export type ShapeKind = 'circle' | 'cone' | 'line' | 'square'
export interface MapShape {
  id: string
  /** The GM's map id. */
  mapId: string
  kind: ShapeKind
  /** In map points [y, x]: a circle's or square's middle, a cone's or line's starting point. */
  at: [number, number]
  /** A cone or line: a point it points towards. */
  to?: [number, number]
  /** In map pixels: a circle's radius, a cone's or line's length, a square's side. */
  size: number
  /** A line's width, in map pixels. */
  width?: number
  /** Its size as chosen ("20 ft"), to say in the list. */
  label: string
  who: string
  /** Placed by the GM (drawn in the GM's colour). */
  gm?: boolean
  /** Placed at the master screen in the middle of the table (src/masterScreen.tsx): drawn in the table's grey, under "Table". */
  table?: boolean
  /** Only on this device: a GM's shape on a map players can't see, or a world that isn't synced. */
  local?: boolean
  /** A player's shape: who placed it, so its name can be looked up again and only they (or the GM) can clear it. */
  from?: Sender
  /** When it was placed, on this device's clock. */
  time: number
}

interface TableStore {
  table: TableState | null
  pings: MapPing[]
  /** Spell shapes on maps, until cleared. */
  shapes: MapShape[]
  /** For the GM: players' results for called rolls. */
  answers: CallAnswer[]
  /** For a player: the calls answered from here, and the result. */
  answered: Record<string, number>
  /** When the last "table" message arrived (this device's clock). */
  heard: number
  /** For a player: each of the GM's apps that says it's recording (by its made-up id), and when it last said so. */
  recorders: Record<string, number>
  /** When someone last said downtime changed (a player sent one, or the GM answered), so lists reload at once. */
  downtime: number
  rolls: TableRoll[]
  /** For the GM: signals players sent that haven't been answered. */
  signals: TableSignal[]
  /** For a player: signals sent from here, and whether the GM saw them. */
  sent: Record<string, 'sent' | 'seen'>
}

const empty: TableStore = { table: null, pings: [], shapes: [], heard: 0, recorders: {}, downtime: 0, rolls: [], signals: [], sent: {}, answers: [], answered: {} }
const stores = new Map<string, TableStore>()
const listeners = new Map<string, Set<() => void>>()
const links = new Map<string, { members: LiveRoom; table: LiveRoom; host: boolean }>()

/** Where a player's device keeps the roll calls it answered, so a reload doesn't ask (and let them roll) again. */
const answeredKey = (cloudId: string) => `answeredCalls.${cloudId}`
const ANSWERS_KEPT = 20

function storedAnswers(cloudId: string): Record<string, number> {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(answeredKey(cloudId)) ?? '{}')
    if (!v || typeof v !== 'object') return {}
    return Object.fromEntries(Object.entries(v).filter(([, n]) => typeof n === 'number' && Number.isFinite(n)))
  } catch {
    return {}
  }
}

function keepAnswers(cloudId: string, answered: Record<string, number>) {
  try {
    // The latest few are plenty: an old call never comes back.
    localStorage.setItem(answeredKey(cloudId), JSON.stringify(Object.fromEntries(Object.entries(answered).slice(-ANSWERS_KEPT))))
  } catch {
    // Storage blocked: it's remembered until the page reloads.
  }
}

/** A world's live table as this device knows it; a player's answered roll calls and the shapes on maps come back from storage. */
function get(cloudId: string) {
  let s = stores.get(cloudId)
  if (!s) {
    s = { ...empty, answered: storedAnswers(cloudId), shapes: storedShapes(cloudId) }
    stores.set(cloudId, s)
  }
  return s
}
function update(cloudId: string, fn: (s: TableStore) => TableStore) {
  const before = get(cloudId)
  const after = fn(before)
  stores.set(cloudId, after)
  if (after.shapes !== before.shapes) keepShapes(cloudId, after.shapes)
  if (after.shapes !== before.shapes || after.pings !== before.pings) tellTableScreen(cloudId, after, before)
  listeners.get(cloudId)?.forEach((l) => l())
}

// ---------- drawings and rulers: a small store of their own ----------

/**
 * Lines drawn and rulers on the map being shown, and who's who for their colours: kept apart from the
 * rest of the live table, so a line being drawn (several times a second) only redraws what draws it
 * (src/mapDrawings.tsx) and the few buttons that count lines, never a whole screen.
 */
export interface MarkStore {
  /**
   * Lines drawn on the map being shown, until wiped (a pointer's until it fades), each filed under its
   * map's id here and nowhere else (src/tableMarks.ts): never saved, and let go when the showing changes.
   */
  drawings: Stroke[]
  /** Everyone's ruler on the map being shown: one a person. */
  rulers: Ruler[]
  /** Who's who, for the colour and name of a player's marks (from the member list): never from a message. */
  people?: MarkPeople
}
const noMarks: MarkStore = { drawings: [], rulers: [] }
const markStores = new Map<string, MarkStore>()
const markListeners = new Map<string, Set<() => void>>()
const marksOf = (key: string) => markStores.get(key) ?? noMarks
function updateMarks(key: string, fn: (m: MarkStore) => MarkStore) {
  const before = marksOf(key)
  const after = fn(before)
  if (after === before) return
  markStores.set(key, after)
  // (a line being drawn changes several times a second: the table screen hears it no more often than the link does)
  tellTableScreenSoon(key)
  markListeners.get(key)?.forEach((l) => l())
}

/**
 * One thing from the drawings and rulers under a key (marksKey, or windowsKey on the table screen):
 * `pick` must give back something that only changes when it should (a list as kept, a count, an id),
 * since the component is drawn again whenever it does.
 */
export function useMarks<T>(key: string | undefined, pick: (m: MarkStore) => T): T {
  const subscribe = useCallback(
    (l: () => void) => {
      if (!key) return () => {}
      const set = markListeners.get(key) ?? new Set()
      markListeners.set(key, set)
      set.add(l)
      return () => set.delete(l)
    },
    [key],
  )
  return useSyncExternalStore(subscribe, () => pick(key ? marksOf(key) : noMarks))
}

/** Lets go of faded pointer lines, lines whose sender went quiet, and quiet rulers (the drawings layer's timer, as it sees them). */
export function tidyMarks(key: string) {
  updateMarks(key, (m) => {
    const now = Date.now()
    const drawings = stillUp(m.drawings, now)
    const rulers = rulersUp(m.rulers, now)
    return drawings === m.drawings && rulers.length === m.rulers.length ? m : { ...m, drawings, rulers }
  })
}

// ---------- shapes kept through a reload (this tab only) ----------

const shapesKey = (key: string) => `mapShapes.${key}`
const SHAPES_KEPT = 60

function storedShapes(key: string): MapShape[] {
  try {
    const v: unknown = JSON.parse(sessionStorage.getItem(shapesKey(key)) ?? '[]')
    // Kept by this tab itself, so each is read back as it was (still checked: storage is only a cache).
    return Array.isArray(v) ? v.flatMap((x: Record<string, unknown>) => {
      const from = x?.from as Record<string, unknown> | undefined
      const shape = readShape(key, x, !from, from ? { uid: text(from.uid, 64) || undefined, said: text(from.said, 40) } : undefined)
      return shape ? [{ ...shape, ...(x.local === true ? { local: true } : {}) }] : []
    }) : []
  } catch {
    return []
  }
}
function keepShapes(key: string, shapes: MapShape[]) {
  try {
    if (shapes.length) sessionStorage.setItem(shapesKey(key), JSON.stringify(shapes))
    else sessionStorage.removeItem(shapesKey(key))
  } catch {
    // Storage blocked: they last until the page reloads.
  }
}

/**
 * The key a world's map marks live under: its cloud id when it's synced or joined, else (a GM's world
 * that isn't synced) one for this device alone, so shapes still work at the GM's own screen and TV.
 */
export const marksKey = (worldId: string, cloudId: string | undefined) => cloudId ?? `local:${worldId}`

// ---------- the table screen (a window of its own on the GM's device) hears the marks ----------

/** Shapes and pings, passed between the windows of the GM's device (for the table screen's live map). */
const MARKS_CHANNEL = 'codex.mapMarks'
const marksOut = typeof BroadcastChannel === 'function' ? new BroadcastChannel(MARKS_CHANNEL) : undefined
/**
 * This window, as the windows that hear it tell it apart: two of the GM's windows keep a world's marks
 * under the same key (the GM's map and the master screen in a world with no cloud), and each one's own
 * must not take the place of the other's.
 */
const marksWindow = newId()
/** The world a marks key is for, when this device is its GM's (only then does a TV window here need telling). */
const gmWorldOf = (key: string) => (key.startsWith('local:') ? key.slice(6) : links.get(key)?.host ? key : undefined)

function tellTableScreen(key: string, s: TableStore, before?: TableStore) {
  const worldId = gmWorldOf(key)
  if (!worldId || !marksOut) return
  clearTimeout(soon.get(key))
  soon.delete(key)
  // Nothing kept on this screen alone (a GM-only map) goes even to the TV: the TV is for players' eyes.
  const shapes = s.shapes.filter((x) => !x.local || key.startsWith('local:'))
  const pings = s.pings.filter((p) => !before?.pings.some((b) => b.id === p.id) && !p.local)
  // Drawings and rulers go with who made each, and who's who as this window knows it, so the table
  // screen works out each one's colour and name itself, as every device does (src/tableMarks.ts).
  const m = marksOf(key)
  const people = m.people ? { names: [...m.people.names], plays: [...m.people.plays] } : undefined
  marksOut.postMessage({ worldId, key, from: marksWindow, shapes, pings, drawings: m.drawings, rulers: rulersUp(m.rulers), people })
}
const soon = new Map<string, ReturnType<typeof setTimeout>>()
/** The table screen hears drawings and rulers at most eight times a second, as often as a line being drawn goes on the link. */
function tellTableScreenSoon(key: string) {
  if (soon.has(key) || !gmWorldOf(key) || !marksOut) return
  soon.set(
    key,
    setTimeout(() => {
      soon.delete(key)
      tellTableScreen(key, get(key), get(key))
    }, SEND_EVERY),
  )
}

/** Who made a mark, as the GM's windows (their own device) or the GM's catch-up pass it on: the master screen or a GM (and the GM's user id), or a player's user id. */
const byIn = (x: Record<string, unknown>): MarkBy => (x.table === true ? markBy({ table: true, uid: uidIn(x.uid) }) : x.gm === true ? markBy({ gm: true, uid: uidIn(x.uid) }) : { uid: uidIn(x.uid) })

/** Where the table screen keeps the drawings and rulers the GM's other windows on this device have (useMarks). */
export const windowsKey = (worldId: string) => `windows:${worldId}`

/** Who's who, as the GM's windows pass it on: names and the characters each plays, read with care all the same. */
function peopleIn(x: unknown): MarkPeople | undefined {
  const o = x as { names?: unknown; plays?: unknown } | null
  if (!o || typeof o !== 'object') return undefined
  const pairs = (v: unknown) => (Array.isArray(v) ? v.slice(0, 200).filter((p): p is [string, unknown] => Array.isArray(p) && p.length === 2 && !!uidIn(p[0])) : [])
  return {
    names: new Map(pairs(o.names).flatMap(([k, v]) => (typeof v === 'string' ? [[k, v.slice(0, 40)] as const] : []))),
    plays: new Map(pairs(o.plays).map(([k, v]) => [k, Array.isArray(v) ? v.slice(0, 20).map((e) => text(e, 80)).filter(Boolean) : []] as const)),
  }
}
if (marksOut)
  // A table screen that just opened asks: each of the GM's windows says what it has.
  marksOut.onmessage = (e) => {
    const asked = (e.data as { ask?: unknown } | null)?.ask
    if (typeof asked !== 'string') return
    for (const key of [asked, `local:${asked}`]) {
      const s = stores.get(key)
      if (s && gmWorldOf(key)) tellTableScreen(key, s)
    }
  }

/**
 * For the table screen (a window of its own): the shapes and pings the GM's other windows on this device
 * have. Their drawings and rulers go into the marks store under windowsKey(worldId), read by the
 * drawings layer alone (useMarks), so a line being drawn doesn't redraw the whole map.
 */
export function useMarksFromOtherWindows(worldId: string, on: boolean) {
  // Shapes by the key they're kept under in the GM's windows (a synced world's and an unsynced one's are apart).
  const [heard, setHeard] = useState<{ shapes: Record<string, MapShape[]>; pings: MapPing[] }>({ shapes: {}, pings: [] })
  useEffect(() => {
    if (!on || typeof BroadcastChannel !== 'function') return
    const ch = new BroadcastChannel(MARKS_CHANNEL)
    // Drawings, rulers and who's who by the key they're kept under in the GM's windows, put together under windowsKey.
    const byKey: Record<string, MarkStore> = {}
    // (each window's shapes as last heard, without the time this window stamps on them)
    const heardShapes: Record<string, string> = {}
    const shapesKey = (l: MapShape[]) => JSON.stringify(l.map(({ time: _t, ...x }) => x))
    ch.onmessage = (e) => {
      const d = e.data as { worldId?: unknown; key?: unknown; from?: unknown; shapes?: unknown; pings?: unknown } | null
      if (d?.worldId !== worldId) return
      // Kept by the key and the window that sent it: two windows with the same key each keep their own.
      const key = text(d.key)
      const slot = `${key}\n${text(d.from, 64)}`
      // A player's shape keeps its own colour and name here (not the GM's gold).
      const shapes = Array.isArray(d.shapes)
        ? d.shapes.flatMap((x: Record<string, unknown>) => {
            const s = readShape(worldId, x, true)
            if (!s) return []
            const from = x.from as Record<string, unknown> | undefined
            const uid = text(from?.uid, 64)
            return [{ ...s, gm: x.gm === true || undefined, table: x.table === true || undefined, who: text(x.who, 40) || s.who, ...(uid ? { from: { uid, said: text(from?.said, 40) } } : {}) }]
          })
        : []
      const pings = Array.isArray(d.pings) ? d.pings.flatMap((x) => readPing(worldId, x as Record<string, unknown>, true) ?? []).map((p, i) => ({ ...p, gm: (d.pings as MapPing[])[i]?.gm, table: (d.pings as MapPing[])[i]?.table === true || undefined, who: text((d.pings as MapPing[])[i]?.who, 40) || p.who })) : []
      // Drawings and rulers, read as anything arriving is (each keeps who made it, its time is this window's).
      const more = d as { drawings?: unknown; rulers?: unknown; people?: unknown }
      const now = Date.now()
      const drawings = Array.isArray(more.drawings)
        ? more.drawings.slice(-MOST_LINES).flatMap((x: Record<string, unknown>) => {
            const s = readStroke(x)
            if (!s) return []
            const by = byIn(x)
            if (!by.gm && !by.table && !by.uid) return []
            const doneAt = typeof x.doneAt === 'number' && Number.isFinite(x.doneAt) ? Math.min(now, x.doneAt) : undefined
            return [{ ...s, ...by, time: now, ...(s.done ? { doneAt: doneAt ?? now } : {}) }]
          })
        : []
      const rulers = Array.isArray(more.rulers)
        ? more.rulers.slice(0, 40).flatMap((x: Record<string, unknown>) => {
            const r = readRuler(x)
            const by = byIn(x)
            return r && r !== 'off' && (by.gm || by.table || by.uid) ? [{ ...r, ...by, time: now }] : []
          })
        : []
      // (only when shapes or pings change: drawings alone, the most frequent, don't redraw the map)
      const shapesNow = shapesKey(shapes)
      const shapesChanged = heardShapes[slot] !== shapesNow
      heardShapes[slot] = shapesNow
      if (pings.length || shapesChanged)
        setHeard((h) => ({
          shapes: { ...h.shapes, [slot]: shapes },
          pings: [...h.pings.filter((p) => Date.now() - p.time < 10_000), ...pings].slice(-20),
        }))
      byKey[slot] = { drawings, rulers, people: peopleIn(more.people) }
      const all = Object.values(byKey)
      // (a line or a ruler two windows both have, as the GM's windows of a synced world do, once: a
      // finished line before one still growing, else the longer)
      const lines = new Map<string, Stroke>()
      for (const x of all.flatMap((k) => k.drawings)) {
        const had = lines.get(x.id)
        if (!had || (!!x.done && !had.done) || (!!x.done === !!had.done && x.points.length > had.points.length)) lines.set(x.id, x)
      }
      const up = new Map(all.flatMap((k) => k.rulers).map((r) => [personOf(r), r] as const))
      updateMarks(windowsKey(worldId), () => ({
        drawings: [...lines.values()],
        rulers: [...up.values()],
        // (one world's: the synced key's when there is one)
        people: Object.entries(byKey).find(([k]) => k.split('\n')[0] === worldId)?.[1].people ?? all.map((x) => x.people).find(Boolean),
      }))
    }
    ch.postMessage({ ask: worldId })
    windowsHeard.set(worldId, (windowsHeard.get(worldId) ?? 0) + 1)
    return () => {
      ch.close()
      // (the last screen hearing them gone: they go too, as each screen's own list once did)
      const n = (windowsHeard.get(worldId) ?? 1) - 1
      if (n > 0) return void windowsHeard.set(worldId, n)
      windowsHeard.delete(worldId)
      updateMarks(windowsKey(worldId), () => noMarks)
    }
  }, [worldId, on])
  // (a shape two windows both have, once)
  return useMemo(() => ({ shapes: [...new Map(Object.values(heard.shapes).flat().map((x) => [x.id, x] as const)).values()], pings: heard.pings }), [heard])
}
/** How many screens on this device hear the GM's other windows for each world (useMarksFromOtherWindows). */
const windowsHeard = new Map<string, number>()

/** The live table for a synced or joined world (its cloud id). */
export function useTable(cloudId: string | undefined) {
  const store = useSyncExternalStore(
    (l) => {
      if (!cloudId) return () => {}
      const set = listeners.get(cloudId) ?? new Set()
      listeners.set(cloudId, set)
      set.add(l)
      return () => set.delete(l)
    },
    () => (cloudId ? get(cloudId) : empty),
  )
  // "Playing now" fades if the GM's app goes quiet (it repeats itself every minute while open).
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(t)
  }, [])
  const fresh = now - store.heard < STALE_AFTER
  // "Being recorded" fades the same way, so a GM's app that closed mid-recording doesn't leave it up.
  const recording = Object.values(store.recorders).some((at) => now - at < STALE_AFTER)
  return { ...store, table: fresh && store.table ? store.table : null, recording }
}

const HEARTBEAT = 60_000
const STALE_AFTER = 3 * HEARTBEAT

const room = (cloudId: string) => `members:${cloudId}`
const gmRoom = (cloudId: string) => `table:${cloudId}`
const inbox = (cloudId: string) => `gm:${cloudId}`

/**
 * A player's message for the GM's eyes only (a secret roll, "I need a break"): to the GM's inbox, where
 * only GMs listen, tried twice. It never falls back to the members' room, which every player's app
 * hears: if the inbox can't be reached, it isn't sent at all and the player is told. (It once fell back
 * on any failed send, for a server without the inbox; every server has had it since 20261102000000_review_round5.sql.)
 */
async function sendToGM(cloudId: string, event: string, payload: object) {
  return (await postOnce(inbox(cloudId), event, payload)) || postOnce(inbox(cloudId), event, payload)
}

/** A player's message: to the members' room, where everyone listens. */
const send = (cloudId: string, event: string, payload: object) => {
  const link = links.get(cloudId)
  return link ? link.members.send(event, payload) : sendOnce(room(cloudId), event, payload)
}

/**
 * The GM's message: to the GM's room only, where nobody else can send. (It once went to the members'
 * room too, for a server without the GM's room; players can post there, so they could pass for the GM.)
 */
function sendAsGM(cloudId: string, event: string, payload: object) {
  const link = links.get(cloudId)
  return link ? link.table.send(event, payload) : sendOnce(gmRoom(cloudId), event, payload)
}

/** Who's signed in here: rolls and pings carry it, so other apps show them under that member's name. */
async function myUserId() {
  try {
    return (await supabase.auth.getSession()).data.session?.user.id
  } catch {
    return undefined
  }
}

// ---------- reading what arrives (nothing is taken on trust, not even from the GM's room) ----------

const text = (x: unknown, max = 80) => (typeof x === 'string' ? x.slice(0, max) : '')
const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : 0)
const SIDES = ['pc', 'ally', 'foe'] as const
const KINDS: SignalKind[] = ['act', 'break', 'inspiration', 'want', 'bought']

// ---------- who's who: names come from the world's member list, not from what a message says ----------

/** Per world: each member's user id and the name their rolls and pings go by, and who the GMs are. */
interface Roster {
  names: Map<string, string>
  /** The GMs' user ids: the co-GMs, and in a GM's own app that GM. (Players' member list leaves the owner out.) */
  gms: Set<string>
  /** The GMs' names, in small letters. */
  gmNames: Set<string>
  /** The characters each member plays (approved claims), by user id: for the colour and name of their drawings and ruler. */
  plays: Map<string, string[]>
}
const rosters = new Map<string, Roster>()

/** A member's name at the table: their characters' first names ("Wren & Bram"), else the name they joined with. Like useMe's. */
const tableName = (joinedAs: string, characters: string[]) =>
  characters.map(firstName).filter(Boolean).join(' & ') || joinedAs.trim() || 'A player'

const isGM = (role: string | undefined) => role === 'owner' || role === 'gm'

function rosterOf(
  members: { userId: string; name: string; role?: string }[],
  claims: { entityId: string; userId: string; approved?: boolean }[],
  pages: (Entity | undefined)[],
  me?: { id?: string; gm: boolean },
): Roster {
  const pageNames = new Map(pages.flatMap((e) => (e ? [[e.id, e.name] as const] : [])))
  const names = new Map(
    members.map((m) => [m.userId, tableName(m.name, claims.filter((c) => c.userId === m.userId && c.approved !== false).map((c) => pageNames.get(c.entityId) ?? ''))]),
  )
  const gms = new Set(members.filter((m) => isGM(m.role)).map((m) => m.userId))
  // The GM's own app: the owner isn't always on the member list.
  if (me?.gm && me.id) gms.add(me.id)
  const gmNames = new Set(members.filter((m) => gms.has(m.userId)).map((m) => m.name.trim().toLowerCase()).filter(Boolean))
  const plays = new Map<string, string[]>()
  for (const c of claims) if (c.approved !== false) plays.set(c.userId, [...(plays.get(c.userId) ?? []), c.entityId])
  return { names, gms, gmNames, plays }
}

/** A player of the world, as this device's member list says (a GM's id, or one it doesn't know, isn't). */
const isPlayer = (cloudId: string, uid: string | undefined) => {
  const r = rosters.get(cloudId)
  return !!uid && !!r?.names.has(uid) && !r.gms.has(uid)
}

/**
 * The name a player's roll or ping shows: theirs from the member list, else (an older app) what it
 * was signed with. Never as a GM's: nothing in the members' room is (a GM's app doesn't send there).
 */
function senderName(cloudId: string, { uid, said }: Sender) {
  const r = rosters.get(cloudId)
  const saysGM = !!uid && !!r?.gms.has(uid)
  const name = (!saysGM && uid && r?.names.get(uid)) || said.trim()
  if (!name) return 'A player'
  return saysGM || posingAsGM(name) || r?.gmNames.has(name.toLowerCase()) ? `${name} (a player)` : name
}

function setRoster(cloudId: string, roster: Roster) {
  rosters.set(cloudId, roster)
  // Whatever arrived before the list did gets its proper name now.
  const named = <T extends { who: string; from?: Sender }>(x: T) => (x.from ? { ...x, who: senderName(cloudId, x.from) } : x)
  // Players' names and characters, for their drawings and rulers (a GM is never one of them).
  const players = [...roster.names.keys()].filter((uid) => !roster.gms.has(uid))
  const people: MarkPeople = { names: new Map(players.map((uid) => [uid, senderName(cloudId, { uid, said: '' })])), plays: new Map(players.map((uid) => [uid, roster.plays.get(uid) ?? []])) }
  update(cloudId, (s) => ({ ...s, rolls: s.rolls.map(named), pings: s.pings.map(named), shapes: s.shapes.some((x) => x.from) ? s.shapes.map(named) : s.shapes }))
  updateMarks(cloudId, (m) => ({ ...m, people }))
}

/** A player's app: the member list and who plays whom come with the joined world, so the names follow it. */
function watchRoster(cloudId: string) {
  const sub = liveQuery(async () => {
    const s = (await db.worlds.get(memberWorldId(cloudId)))?.shared
    const claims = s?.claims ?? []
    return rosterOf(s?.members ?? [], claims, await db.entities.bulkGet(claims.map((c) => c.entityId)))
  }).subscribe({ next: (r) => setRoster(cloudId, r), error: () => {} })
  return () => sub.unsubscribe()
}

/** The GM's app: asks the cloud who has joined, and asks again (at most once a minute) when someone it doesn't know turns up. */
function rosterFetcher(cloudId: string) {
  let asked = 0
  return (uid?: string) => {
    if (uid !== undefined && (!uid || rosters.get(cloudId)?.names.has(uid) || Date.now() - asked < 60_000)) return
    asked = Date.now()
    listPlayers(cloudId).then(
      async ({ members, claims }) =>
        setRoster(cloudId, rosterOf(members, claims, await db.entities.bulkGet(claims.map((c) => c.entityId)), { id: await myUserId(), gm: true })),
      () => {
        // Offline: names stay as they came for now.
      },
    )
  }
}

function readTable(p: Record<string, unknown>): TableState | null {
  const s = p.session as Record<string, unknown> | undefined
  if (p.off || !s || typeof s !== 'object') return null
  const scene = p.scene as Record<string, unknown> | undefined
  const combat = p.combat as Record<string, unknown> | undefined
  // Timers are sent with the sender's clock; shift them onto this device's clock.
  const shift = Date.now() - num(p.sentAt)
  const timers = Array.isArray(p.timers)
    ? (p.timers as Record<string, unknown>[]).slice(0, 10).map((t) => ({
        id: text(t?.id),
        label: text(t?.label, 120),
        endsAt: typeof t?.endsAt === 'number' && p.sentAt ? num(t.endsAt) + shift : undefined,
        left: typeof t?.left === 'number' ? Math.max(0, num(t.left)) : undefined,
      }))
    : undefined
  const call = p.call as Record<string, unknown> | undefined
  const jr = p.journey as Record<string, unknown> | undefined
  const sp = p.speaker as Record<string, unknown> | undefined
  return {
    speaker:
      sp && typeof sp === 'object' && text(sp.name, 80)
        ? { id: text(sp.id) || 'speaker', name: text(sp.name, 80), line: text(sp.line, 400) || undefined, entityId: text(sp.entityId) || undefined }
        : undefined,
    journey:
      jr && typeof jr === 'object'
        ? {
            day: num(jr.day),
            progress: Math.max(0, Math.min(1, num(jr.progress))),
            daysLeft: typeof jr.daysLeft === 'number' && Number.isFinite(jr.daysLeft) ? Math.max(0, jr.daysLeft) : undefined,
            to: text(jr.to, 200) || undefined,
          }
        : undefined,
    call:
      call && typeof call === 'object' && text(call.id)
        ? {
            id: text(call.id),
            label: text(call.label, 80) || 'Roll',
            dice: text(call.dice, 30) || 'd20',
            dc: typeof call.dc === 'number' && Number.isFinite(call.dc) ? call.dc : undefined,
            way: call.way === 'under' || call.way === 'asIs' ? call.way : undefined,
            secret: call.secret === true || undefined,
            to: Array.isArray(call.to) ? call.to.slice(0, 20).map((x) => text(x)).filter(Boolean) : [],
            initiative: call.initiative === true || undefined,
          }
        : undefined,
    timers: timers?.length ? timers : undefined,
    session: { id: text(s.id), number: num(s.number), title: text(s.title, 200), campaignId: text(s.campaignId) },
    scene: scene && typeof scene === 'object' ? { name: text(scene.name, 200), entityId: text(scene.entityId) || undefined } : undefined,
    music: Array.isArray(p.music) ? p.music.slice(0, 6).map((m) => text(m, 120)).filter(Boolean) : undefined,
    combat:
      combat && typeof combat === 'object' && Array.isArray(combat.order)
        ? {
            round: num(combat.round),
            turnId: text(combat.turnId) || undefined,
            order: (combat.order as Record<string, unknown>[]).slice(0, 60).map((t) => ({
              id: text(t?.id),
              name: text(t?.name),
              side: SIDES.includes(t?.side as 'pc') ? (t.side as TableTurn['side']) : 'foe',
              entityId: text(t?.entityId) || undefined,
              conditions: Array.isArray(t?.conditions) ? (t.conditions as unknown[]).slice(0, 12).map((k) => text(k, 40)).filter(Boolean) : undefined,
              tokens: Array.isArray(t?.tokens) ? (t.tokens as unknown[]).slice(0, 8).map((k) => text(k, 80)).filter(Boolean) : undefined,
            })),
          }
        : undefined,
  }
}

/** Who sent something to the members' room, as it says (only the user id is looked up). */
const senderOf = (p: Record<string, unknown>): Sender => ({ uid: text(p.uid, 64) || undefined, said: text(p.who, 40) })

/** A roll as it arrived: from the GM's room it's the GM's (or a co-GM's), from the members' room a player's. */
function readRoll(cloudId: string, p: Record<string, unknown>, fromGM: boolean): TableRoll | null {
  if (!text(p.id) || !text(p.expr)) return null
  const from = fromGM ? undefined : senderOf(p)
  return {
    id: text(p.id),
    who: from ? senderName(cloudId, from) : text(p.who) || 'GM',
    expr: text(p.expr, 60),
    total: num(p.total),
    detail: text(p.detail, 300),
    crit: p.crit === 'high' || p.crit === 'low' ? p.crit : undefined,
    outcome: text(p.outcome, 60) || undefined,
    typed: p.typed === true || undefined,
    at: Date.now(),
    from,
  }
}

/** A name that reads as the GM's ("GM", "DM", "Game Master (Sam)"). From a player, it gets "(a player)" after it. */
const posingAsGM = soundsLikeGM

function readPing(cloudId: string, p: Record<string, unknown>, fromGM: boolean): MapPing | null {
  const at = p.at as unknown[]
  if (!text(p.id) || !text(p.mapId) || !Array.isArray(at) || at.length !== 2) return null
  const from = fromGM ? undefined : senderOf(p)
  // (only the GM's room can say a ping is the master screen's)
  return { id: text(p.id), mapId: text(p.mapId), at: [num(at[0]), num(at[1])], who: from ? senderName(cloudId, from) : text(p.who, 40) || 'GM', gm: fromGM, ...(fromGM && p.table === true ? { table: true } : {}), time: Date.now(), from }
}

const SHAPE_KINDS: ShapeKind[] = ['circle', 'cone', 'line', 'square']
const spot = (x: unknown): [number, number] | undefined =>
  Array.isArray(x) && x.length === 2 && x.every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) < 1e6) ? [x[0], x[1]] : undefined

/**
 * A shape as it arrived. From the GM's room it's the GM's, unless the GM's app passed on a player's
 * (it says whose); from the members' room, the player's who sent it.
 */
function readShape(cloudId: string, p: Record<string, unknown>, fromGM: boolean, from?: Sender): MapShape | null {
  const kind = p?.kind as ShapeKind
  const at = spot(p?.at)
  const size = num(p?.size)
  if (!text(p?.id) || !text(p?.mapId) || !SHAPE_KINDS.includes(kind) || !at || !(size > 0 && size < 1e6)) return null
  const to = spot(p.to)
  const width = num(p.width)
  const sender = from ?? (fromGM ? undefined : senderOf(p))
  return {
    id: text(p.id),
    mapId: text(p.mapId),
    kind,
    at,
    ...(to ? { to } : {}),
    size,
    ...(width > 0 && width < 1e6 ? { width } : {}),
    label: text(p.label, 30),
    who: sender ? senderName(cloudId, sender) : text(p.who, 40) || 'GM',
    gm: !sender || undefined,
    // (only the GM's room can say a shape is the master screen's)
    ...(!sender && p.table === true ? { table: true } : {}),
    ...(sender ? { from: sender } : {}),
    time: Date.now(),
  }
}

/** Keeps a shape once; a newer copy of one already here (passed on by the GM's app) changes nothing. */
const addShapes = (cloudId: string, shapes: MapShape[]) =>
  update(cloudId, (s) => {
    const fresh = shapes.filter((x) => !s.shapes.some((y) => y.id === x.id))
    return fresh.length ? { ...s, shapes: [...s.shapes, ...fresh].slice(-SHAPES_KEPT) } : s
  })

/** Takes shapes off: the GM's word takes any, a player's only their own (as far as anyone can tell who sent it). */
function dropShapes(cloudId: string, p: Record<string, unknown>, fromGM: boolean) {
  const ids = Array.isArray(p.ids) ? p.ids.slice(0, SHAPES_KEPT).map((x) => text(x)).filter(Boolean) : []
  const mapId = fromGM ? text(p.mapId) : ''
  const uid = fromGM ? undefined : text(p.uid, 64)
  update(cloudId, (s) => {
    const shapes = s.shapes.filter((x) => {
      if (!(ids.includes(x.id) || (mapId && x.mapId === mapId && !x.local))) return true
      return !fromGM && (!uid || x.from?.uid !== uid)
    })
    return shapes.length === s.shapes.length ? s : { ...s, shapes }
  })
}

/**
 * Puts a spell shape on a map for everyone looking at it, until it's cleared. With `onlyHere` (a GM's
 * shape on a map players can't see, or a world that isn't synced) it stays on this device, and on the
 * table screen of an unsynced world, and goes nowhere else.
 */
export async function sendShape(key: string, shape: Omit<MapShape, 'id' | 'time' | 'gm' | 'from' | 'local'>, onlyHere = false) {
  const link = links.get(key)
  const gm = !!link?.host || key.startsWith('local:')
  // (the master screen's: only from the GM's own app, src/masterScreen.tsx)
  const own = { ...shape, id: newId(), gm: gm || undefined, table: (gm && shape.table) || undefined }
  const uid = link && !link.host ? await myUserId() : undefined
  update(key, (s) => ({ ...s, shapes: [...s.shapes, { ...own, time: Date.now(), ...(onlyHere ? { local: true } : {}), ...(uid ? { from: { uid, said: shape.who } } : {}) }].slice(-SHAPES_KEPT) }))
  if (onlyHere || !link) return true
  return link.host ? sendAsGM(key, 'shape', own) : send(key, 'shape', { ...own, uid })
}

/** Clears shapes: by id (a player's own), or every shape on a map (the GM's "Clear all"). */
export async function clearShapes(key: string, ids: string[], mapId?: string) {
  const link = links.get(key)
  const host = !link || !!link.host
  update(key, (s) => ({ ...s, shapes: s.shapes.filter((x) => !(ids.includes(x.id) || (host && mapId && x.mapId === mapId))) }))
  if (!link) return true
  return link.host ? sendAsGM(key, 'shape-clear', { ids, ...(mapId ? { mapId } : {}) }) : send(key, 'shape-clear', { ids, uid: await myUserId() })
}

/** The shapes on a map, as this device knows them (key from marksKey). */
export function useShapes(key: string | undefined, mapId: string) {
  const { shapes } = useTable(key)
  return shapes.filter((x) => x.mapId === mapId)
}

// ---------- drawing on the map being shown, and the ruler everyone sees (src/tableMarks.ts) ----------

/** The showing each key's marks belong to, and the GM's id of the map it shows (forShowing). */
const showings = new Map<string, { id?: string; mapId?: string }>()

/**
 * Lines heard for a map that isn't the one being shown, as this device knows it: a phone learns of a
 * new showing a moment after the GM's app does, so lines on the new map can arrive first. They are held
 * here a few seconds, never drawn, a few a person and a few in all, and taken in only if that map
 * becomes the one shown (forShowing). Anything else (made-up map ids) is let go unseen.
 */
const held = new Map<string, Stroke[]>()
const HOLD_FOR = 10_000
const HELD_CAPS: LineCaps = { each: 10, person: 10, all: 50 }
const heldNow = (key: string, now = Date.now()) => (held.get(key) ?? []).filter((x) => now - x.time < HOLD_FOR)
function hold(key: string, s: Stroke) {
  const now = Date.now()
  const had = heldNow(key, now)
  held.set(key, keepStroke(had, s, now, HELD_CAPS))
}

/** Whether a line or ruler on this map may be kept here: it is the map being shown, or this device doesn't know yet what is (then as it always was). */
const onShownMap = (key: string, mapId: string) => {
  const shown = showings.get(key)
  return !shown || shown.mapId === mapId
}

/**
 * What is being shown now, as this device knows it (the GM's app from its world, a player's from their
 * copy, the GM's map id): when that changes, the GM stopped showing the map or showed another, so every
 * drawing and ruler here goes, but for those on the new map heard in the last ten seconds (sent before
 * this device heard of the new showing). (Filed by map id, so lines could one day stay with a map: not built.)
 */
export function forShowing(key: string, showingId: string | undefined, mapId: string | undefined) {
  const was = showings.get(key)
  showings.set(key, { id: showingId, mapId })
  if (was?.id === showingId) return
  // This window's own lines are complete for the new showing if it knew what was shown before (it saw
  // this one begin); else (it opened on a shown map) it asks for the catch-up first (askCatchUp).
  caught.set(key, { show: showingId, done: !!was || !showingId })
  askCatchUp(key)
  const now = Date.now()
  // (heard first, before this device knew of any showing: all of the shown map's; else those of the last ten seconds)
  const keep = <T extends { mapId: string; time: number }>(l: T[]) => (mapId ? l.filter((x) => x.mapId === mapId && (!was || now - x.time < HOLD_FOR)) : [])
  const early = keep(heldNow(key, now))
  held.set(
    key,
    heldNow(key, now).filter((x) => x.mapId !== mapId),
  )
  if (was) wipedLines.delete(key)
  updateMarks(key, (m) => {
    const drawings = early.reduce((l, s) => keepStroke(l, s, now), keep(m.drawings))
    const rulers = keep(m.rulers)
    return drawings.length === m.drawings.length && drawings.every((x, i) => x === m.drawings[i]) && rulers.length === m.rulers.length ? m : { ...m, drawings, rulers }
  })
}

/**
 * The lines wiped here lately, by id: a message still on its way for one (the rest of a line being drawn
 * as it was wiped, or a catch-up) never brings it back. A few hundred a key, the oldest let go.
 */
const wipedLines = new Map<string, string[]>()
const WIPED_KEPT = 400
const isWiped = (key: string, id: string) => !!wipedLines.get(key)?.includes(id)

const withStroke = (key: string, s: Stroke) => {
  if (isWiped(key, s.id)) return
  updateMarks(key, (m) => {
    const drawings = keepStroke(m.drawings, s)
    return drawings === m.drawings ? m : { ...m, drawings }
  })
}

/** A line heard from another app: kept when it is on the map being shown, else held a few seconds (hold). */
function hearStroke(key: string, s: Stroke) {
  if (isWiped(key, s.id)) return
  if (onShownMap(key, s.mapId)) withStroke(key, s)
  else hold(key, s)
}

/** Lines taken off by a wipe (as `wipe` in src/tableMarks.ts says who may), held ones too, remembered as wiped. */
function wipeHere(key: string, w: Wipe, by: MarkBy) {
  const h = held.get(key)
  if (h) {
    const left = wipe(h, w, by)
    if (left !== h) {
      const kept = new Set(left.map((x) => x.id))
      wipedLines.set(key, [...(wipedLines.get(key) ?? []), ...h.filter((x) => !kept.has(x.id)).map((x) => x.id)].slice(-WIPED_KEPT))
      held.set(key, left)
    }
  }
  updateMarks(key, (m) => {
    const drawings = wipe(m.drawings, w, by)
    if (drawings === m.drawings) return m
    const kept = new Set(drawings.map((x) => x.id))
    const gone = m.drawings.filter((x) => !kept.has(x.id)).map((x) => x.id)
    wipedLines.set(key, [...(wipedLines.get(key) ?? []), ...gone].slice(-WIPED_KEPT))
    return { ...m, drawings }
  })
}

/**
 * Listens for drawings and rulers in one room: from the GM's room they're a GM's (by the user id their
 * app says: only GMs can send there); from the members' room a player's, only when the user id it says
 * is a player of the world (anyone else's shows nowhere; the GM's app asks who has joined again,
 * `learn`). Each room has its own limit (`hear`): a player is heard at most a dozen times a second, and
 * the GM's room is counted apart, so players can't crowd out the GM's marks.
 */
function hearMarks(cloudId: string, r: LiveRoom, fromGM: boolean, hear: ReturnType<typeof listenLimit>, learn?: (uid: string) => void) {
  const sender = (p: Record<string, unknown>): MarkBy | undefined => {
    const uid = uidIn(p?.uid)
    // (the master screen's marks come in the GM's room too, as a person of their own: src/masterScreen.tsx)
    if (fromGM) return hear(`gm:${uid}`) ? markBy({ gm: true, uid, table: p?.table === true }) : undefined
    if (!isPlayer(cloudId, uid)) {
      learn?.(uid)
      return undefined
    }
    return hear(uid) ? { uid } : undefined
  }
  r.on('draw', (p) => {
    const by = sender(p)
    const s = by && readStroke(p)
    if (s) hearStroke(cloudId, { ...s, ...by, time: Date.now() })
  })
  r.on('draw-wipe', (p) => {
    const by = sender(p)
    const w = by && readWipe(p)
    if (w) wipeHere(cloudId, w, by)
  })
  r.on('ruler', (p) => {
    const by = sender(p)
    const ruler = by && readRuler(p)
    // (a ruler on a map that isn't shown is dropped: it is said again every few seconds anyway)
    if (ruler && (ruler === 'off' || onShownMap(cloudId, ruler.mapId))) updateMarks(cloudId, (m) => ({ ...m, rulers: keepRuler(m.rulers, by, ruler) }))
  })
}

/**
 * A line drawn here: kept here, and sent to everyone looking at the map (a player's to the members'
 * room with their user id, a GM's to the GM's room with theirs), its points rounded to a tenth. In a
 * world that isn't synced it goes only to this device's table screen. Its colour is never sent. While it
 * is being drawn this is called at most eight times a second (the line between is drawn by the drag
 * catcher alone, src/mapDrawings.tsx).
 */
export async function sendStroke(key: string, by: MarkBy, s: Pick<Stroke, 'id' | 'mapId' | 'pen' | 'way' | 'points' | 'done'>) {
  // (wiped while it was being drawn: the rest of it goes nowhere)
  if (isWiped(key, s.id)) return true
  const points = roundPoints(s.points)
  withStroke(key, { ...s, points, ...markBy(by), time: Date.now() })
  const link = links.get(key)
  if (!link) return true
  const out = { id: s.id, mapId: s.mapId, pen: s.pen, way: s.way, points, ...(s.done ? { done: true } : {}), ...(by.uid ? { uid: by.uid } : {}) }
  return link.host ? sendAsGM(key, 'draw', { ...out, ...(by.table ? { table: true } : {}) }) : send(key, 'draw', out)
}

/** Takes lines off here and everywhere: by id (Undo), all of this person's own ("Wipe mine"), or for a GM everyone's on the map ("Wipe drawings"). */
export async function wipeStrokes(key: string, by: MarkBy, w: Wipe) {
  wipeHere(key, w, by)
  const link = links.get(key)
  if (!link) return true
  const uid = by.uid ? { uid: by.uid } : {}
  const { all: _all, ...mine } = w
  // (the master screen's own: never everyone's)
  if (link.host) return sendAsGM(key, 'draw-wipe', by.table ? { ...mine, ...uid, table: true } : { ...w, ...uid })
  return send(key, 'draw-wipe', { ...mine, ...uid })
}

/**
 * This person's ruler on a map, or 'off' (they let go, or left the tool): kept here, and with `share`
 * ("Everyone sees it") sent to everyone looking at the map, its points rounded to a tenth (at most 60:
 * rulerPoints). What it says is never sent: each device works it out.
 */
export async function sendRuler(key: string, by: MarkBy, ruler: { mapId: string; points: Point[] } | 'off', share = true) {
  const r = ruler === 'off' ? ruler : { mapId: ruler.mapId, points: roundPoints(rulerPoints(ruler.points)) }
  updateMarks(key, (m) => ({ ...m, rulers: keepRuler(m.rulers, by, r) }))
  const link = links.get(key)
  if (!share || !link) return true
  const out = { ...(r === 'off' ? { off: true } : r), ...(by.uid ? { uid: by.uid } : {}) }
  return link.host ? sendAsGM(key, 'ruler', { ...out, ...(by.table ? { table: true } : {}) }) : send(key, 'ruler', out)
}

// ---------- the catch-up: an app that opens or wakes asks the GM's app for the marker lines ----------

/** How long this app's "hello" waits for an answer it takes as the whole truth, and the most request ids an answer names. */
const ASK_FOR = 10_000
const MOST_REQS = 20
/** This app's own requests that haven't been answered yet, by key: their ids, and when the last was made. */
const asking = new Map<string, { ids: string[]; at: number }>()

/** A new request id for this app's "hello", remembered until an answer names it (or a burst's answer names none). */
function askNow(key: string) {
  const req = newId()
  const was = asking.get(key)
  asking.set(key, { ids: [...(was && Date.now() - was.at < ASK_FOR ? was.ids : []), req].slice(-4), at: Date.now() })
  return req
}

/**
 * A part of the GM's catch-up: the marker lines on the map being shown. The app that asked (its request
 * id is among those the answer names, or the answer names none and it asked a moment ago) takes the
 * first part it hears as the whole truth for that map, keeping lines it heard itself in the last ten
 * seconds; every other part, and every other app, only adds the lines it doesn't have and never takes
 * one away (the GM's app may lack some: it reloaded, slept, or didn't know a new player yet). A wiped
 * line never comes back. A part that is lost on the way just leaves the asker with fewer lines; the
 * next catch-up or the lines themselves bring them back.
 */
function hearDrawingsList(cloudId: string, p: Record<string, unknown>) {
  const mapId = text(p.mapId)
  if (!mapId || !Array.isArray(p.lines)) return
  const now = Date.now()
  const listed = p.lines.slice(0, MOST_LINES).flatMap((x: Record<string, unknown>) => {
    const s = readStroke(x)
    const by = x && typeof x === 'object' ? byIn(x) : {}
    return s && s.mapId === mapId && (by.gm || by.uid) && !isWiped(cloudId, s.id) ? [{ ...s, ...by, time: now }] : []
  })
  // (a map that isn't the one shown here: held, as any line for it would be)
  if (!onShownMap(cloudId, mapId)) return listed.forEach((s) => hold(cloudId, s))
  const reqs = Array.isArray(p.reqs) ? p.reqs.slice(0, MOST_REQS).map(reqIn).filter(Boolean) : undefined
  const mine = asking.get(cloudId)
  const forMe = !!mine && now - mine.at < ASK_FOR && (reqs ? reqs.some((r) => mine.ids.includes(r)) : true)
  if (forMe) asking.delete(cloudId)
  // (a GM's window that asked: its own lines are complete once this is in, so it may answer others)
  if (forMe) queueMicrotask(() => caughtNow(cloudId))
  updateMarks(cloudId, (m) => {
    if (!forMe) {
      const fresh = listed.filter((s) => !m.drawings.some((x) => x.id === s.id))
      return fresh.length ? { ...m, drawings: fresh.reduce((l, s) => keepStroke(l, s, now), m.drawings) } : m
    }
    // (a line drawn here or heard a moment ago, that the GM's app may not have had yet, stays)
    const kept = m.drawings.filter((x) => x.mapId !== mapId || (!listed.some((y) => y.id === x.id) && now - x.time < QUIET_KEEP))
    return { ...m, drawings: stillUp(listed.reduce((l, s) => keepStroke(l, s, now), kept), now) }
  })
}
const QUIET_KEEP = 10_000

/** The GM's app answers "hello" at most this often, and gathers a burst of them this long before the first answer. */
const ANSWER_EVERY = 2000
const GATHER = 250

/**
 * The GM's app's answer to "hello": the marker lines on the map being shown, with whose each is, in
 * parts of about 150 KB of JSON (inParts), each naming the request ids it answers. At most once every two
 * seconds: hellos that come meanwhile are gathered into one answer that names every one of them (or, past
 * twenty, none: then every app that asked a moment ago takes it as its own), so hello can't make the
 * GM's app send the list again and again.
 */
function drawingsAnswerer(cloudId: string) {
  let last = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  let reqs: string[] = []
  let anyone = false
  const answer = () => {
    timer = undefined
    last = Date.now()
    const names = anyone ? undefined : reqs
    reqs = []
    anyone = false
    const mapId = showings.get(cloudId)?.mapId
    if (!mapId) return
    const lines = marksOf(cloudId).drawings.filter((x) => x.mapId === mapId && x.pen === 'marker')
    const parts = inParts(lines.map(({ time: _t, doneAt: _d, ...x }) => x))
    const answerId = newId()
    parts.forEach((part, i) => void sendAsGM(cloudId, 'drawings', { mapId, answer: answerId, part: i, of: parts.length, lines: part, ...(names ? { reqs: names } : {}) }))
  }
  const hello = (req: string) => {
    if (req && reqs.length < MOST_REQS) reqs = [...reqs, req]
    else anyone = true
    if (timer) return
    timer = setTimeout(answer, Math.max(GATHER, last + ANSWER_EVERY - Date.now()))
  }
  return { hello, stop: () => clearTimeout(timer) }
}

// ---------- which of the GM's windows answers a catch-up ----------
//
// Each window of the GM's device has its own lines and shapes as it heard them. Only the window that
// keeps the shown map live (LiveMapHost's Web Lock atlas-live, holdLiveMap) answers an app's "hello",
// and only once its own are complete: it has been open since the showing began, or its own catch-up
// has been answered (or CATCH_UP_WAIT has passed with no answer). So the master screen opened late
// never answers a phone with a partial list.

/** The map each key's window does the live work for (src/liveMap.tsx), if any. */
const liveHolder = new Map<string, string>()
/** This window's own catch-up for each key's showing: the showing, whether its lines are complete, and when it asked. */
const caught = new Map<string, { show?: string; done: boolean; asked?: number }>()
/** Shapes asked for and not yet heard (the GM's room's "shapes" is taken in only then). */
const wantShapes = new Map<string, number>()
/** Each key's host link's way to answer the hellos waiting, once this window may. */
const flushers = new Map<string, () => void>()
/** How long a window that asked for the catch-up waits for an answer before its own lines count as complete. */
const CATCH_UP_WAIT = 3000

/** Whether this window's lines and shapes are complete for what is shown now. */
const caughtUp = (key: string) => {
  const c = caught.get(key)
  return !c || c.show !== showings.get(key)?.id || c.done
}

/** Whether this window answers a catch-up now: it keeps the shown map live, and its own lines are complete. */
const answersCatchUp = (key: string) => {
  const mapId = showings.get(key)?.mapId
  return !!mapId && liveHolder.get(key) === mapId && caughtUp(key)
}

/** This window's own catch-up is done (answered, or waited for long enough): hellos waiting are answered. */
function caughtNow(key: string) {
  const c = caught.get(key)
  if (!c || c.done) return
  c.done = true
  flushers.get(key)?.()
}

/**
 * A GM's window that opened on a shown map asks for the catch-up once, as a late phone does ("hello" in
 * the members' room with a made-up request id), and takes the answer in as a phone does
 * (hearDrawingsList, and the shapes list once). Nothing while its link isn't up: asked when it joins.
 */
function askCatchUp(key: string) {
  const link = links.get(key)
  const c = caught.get(key)
  if (!link?.host || !c || c.done || c.asked || !link.members.connected()) return
  c.asked = Date.now()
  wantShapes.set(key, c.asked)
  void myUserId().then((uid) => link.members.send('hello', { uid, req: askNow(key) }))
  setTimeout(() => caught.get(key) === c && caughtNow(key), CATCH_UP_WAIT)
}

/**
 * The window keeping a map live says so here (LiveMapHost, while it holds the Web Lock), so this
 * window answers the catch-up for it. Returns a function that takes it back.
 */
export function holdLiveMap(key: string, mapId: string) {
  liveHolder.set(key, mapId)
  flushers.get(key)?.()
  return () => {
    if (liveHolder.get(key) === mapId) liveHolder.delete(key)
  }
}

/**
 * The shapes still up, as the GM's app that answered a hello has them: taken in by a player's app, and
 * by a GM's window only while it waits for its own catch-up. The list is the GM's app's, so one
 * cleared meanwhile goes; a shape placed here a moment ago stays.
 */
function hearShapesList(cloudId: string, p: { shapes?: unknown }) {
  if (!Array.isArray(p.shapes)) return
  const listed = p.shapes.slice(0, SHAPES_KEPT).flatMap((x: Record<string, unknown>) => {
    const by = x?.by as Record<string, unknown> | undefined
    return readShape(cloudId, x, true, by && typeof by === 'object' ? { uid: text(by.uid, 64) || undefined, said: text(by.said, 40) } : undefined) ?? []
  })
  update(cloudId, (s) => ({ ...s, shapes: [...listed, ...s.shapes.filter((x) => !listed.some((y) => y.id === x.id) && (x.local || Date.now() - x.time < 10_000))].slice(-SHAPES_KEPT) }))
}

/**
 * Keeps a roll or ping once (each has its own id). The GM's room's copy wins over a members' room
 * one: an older GM app still sends its own to both rooms, and the members' room copy reads as a player's.
 */
function withOne<T extends { id: string; from?: Sender }>(list: T[], x: T, add: (list: T[]) => T[]) {
  const had = list.find((y) => y.id === x.id)
  if (!had) return add(list)
  return had.from && !x.from ? list.map((y) => (y.id === x.id ? x : y)) : list
}

const addPing = (cloudId: string, ping: MapPing) =>
  update(cloudId, (s) => {
    const pings = withOne(s.pings, ping, (l) => [...l.filter((x) => Date.now() - x.time < 10_000), ping].slice(-20))
    return pings === s.pings ? s : { ...s, pings }
  })

/**
 * Points at a spot on a map for everyone looking at it. With `onlyHere` (a GM's ping on a map players
 * can't see) it shows on this screen and goes nowhere, so players are never sent that map's id.
 */
export async function sendPing(cloudId: string, mapId: string, at: [number, number], who: string, onlyHere = false, table = false) {
  const link = links.get(cloudId)
  // (`table`: the master screen's, src/masterScreen.tsx; only the GM's own app may say so)
  const ping = { id: newId(), mapId, at, who, gm: !!link?.host, ...(table && (!!link?.host || cloudId.startsWith('local:')) ? { table: true } : {}) }
  addPing(cloudId, { ...ping, time: Date.now(), ...(onlyHere ? { local: true } : {}) })
  if (onlyHere) return true
  const out = { ...ping, uid: await myUserId() }
  return link?.host ? sendAsGM(cloudId, 'ping', out) : send(cloudId, 'ping', out)
}

const addRoll = (cloudId: string, r: TableRoll) => {
  update(cloudId, (s) => {
    const rolls = withOne(s.rolls, r, (l) => [r, ...l].slice(0, 30))
    return rolls === s.rolls ? s : { ...s, rolls }
  })
  // The table screen in another window of the GM's device hears the rolls the table shares (never a secret one).
  if (links.get(cloudId)?.host && !r.secret) rollsOut?.postMessage({ worldId: cloudId, roll: { id: r.id, who: r.who, expr: r.expr, total: r.total, detail: r.detail, crit: r.crit, outcome: r.outcome, typed: r.typed, at: r.at } })
}

/** Rolls shared at the table, passed between the windows of the GM's device (for the table screen's dice). */
const ROLLS_CHANNEL = 'codex.tableRolls'
const rollsOut = typeof BroadcastChannel === 'function' ? new BroadcastChannel(ROLLS_CHANNEL) : undefined

/**
 * The rolls the whole table sees, newest first: on a player's device from the live table, on the
 * GM's from this window's link or from another window's (the table screen is a window of its own).
 * Never a roll sent "just to the GM".
 */
export function useSharedRolls(worldId: string, cloudId: string | undefined, own: boolean) {
  const { rolls } = useTable(cloudId)
  const [heard, setHeard] = useState<TableRoll[]>([])
  useEffect(() => {
    if (!own || typeof BroadcastChannel !== 'function') return
    const ch = new BroadcastChannel(ROLLS_CHANNEL)
    ch.onmessage = (e) => {
      const d = e.data as { worldId?: unknown; roll?: Record<string, unknown> } | null
      if (d?.worldId !== worldId || !d.roll) return
      const r = readRoll(worldId, d.roll, true)
      if (r) setHeard((l) => (l.some((x) => x.id === r.id) ? l : [{ ...r, who: text(d.roll!.who, 40) || r.who }, ...l].slice(0, 30)))
    }
    return () => ch.close()
  }, [worldId, own])
  const all = [...rolls, ...heard.filter((h) => !rolls.some((r) => r.id === h.id))].filter((r) => !r.secret)
  return all.sort((a, b) => b.at - a.at)
}

// ---------- players ----------

/** A player's side of the link, kept open while their world is on screen. */
export function linkAsPlayer(cloudId: string) {
  const members = joinRoom(room(cloudId))
  const table = joinRoom(gmRoom(cloudId))
  const link = { members, table, host: false }
  links.set(cloudId, link)
  const stopRoster = watchRoster(cloudId)
  // (with a made-up request id: the GM's app's catch-up of the lines on the map names it, so only this app takes it as the whole truth)
  const hello = async () => void members.send('hello', { uid: await myUserId(), req: askNow(cloudId) })
  members.on(JOINED, hello)
  // The GM answers in the GM's room, so say hello again once we're in it too.
  table.on(JOINED, hello)
  if (members.connected()) void hello()
  // What the GM says counts only from the GM's room, where nobody else can send. The same thing
  // in the members' room is a player passing for the GM (or an older GM app), and is ignored.
  table.on('table', (p) => update(cloudId, (s) => ({ ...s, table: readTable(p), heard: Date.now() })))
  // Each of the GM's apps that records says so under its own id, so one stopping leaves another's word standing.
  table.on('recording', (p) => {
    if (typeof p.recording !== 'boolean') return
    const by = text(p.by, 40)
    update(cloudId, (s) => {
      const { [by]: _was, ...others } = s.recorders
      const recorders = p.recording ? Object.fromEntries([...Object.entries(others).slice(-9), [by, Date.now()]]) : others
      return { ...s, recorders }
    })
  })
  table.on('downtime', () => update(cloudId, (s) => ({ ...s, downtime: Date.now() })))
  // The GM took someone out of the world. If it's this person, the server says so to this fetch, and the
  // copy and the live table go at once, in a hidden tab too (tellRemoved, loadMemberWorld).
  // Either word is only a reason to ask: a world the server still sends stays, and the note of why goes again.
  const askWhether = (why: Gone) => {
    noteGone(memberWorldId(cloudId), why)
    void loadMemberWorld(cloudId).catch(() => undefined)
  }
  table.on('left', (p) => void myUserId().then((me) => me && p.uid === me && askWhether('removed')))
  table.on(WORLD_GONE, () => askWhether('cloud'))
  table.on<{ id?: unknown }>('signal-seen', (p) => {
    const id = text(p.id)
    update(cloudId, (s) => (s.sent[id] ? { ...s, sent: { ...s.sent, [id]: 'seen' } } : s))
  })
  // Rolls and pings: the GM's from the GM's room, the other players' from the members' room.
  // (drawings and rulers: players a dozen a second each; the GM's room counted apart, more generously)
  const hearMark = listenLimit(12, 80)
  const hearGM = listenLimit(40, 160)
  for (const [r, fromGM] of [
    [table, true],
    [members, false],
  ] as const) {
    r.on('dice', (p) => {
      const roll = readRoll(cloudId, p, fromGM)
      if (roll) addRoll(cloudId, roll)
    })
    r.on('ping', (p) => {
      const ping = readPing(cloudId, p, fromGM)
      if (ping) addPing(cloudId, ping)
    })
    r.on('shape', (p) => {
      const shape = readShape(cloudId, p, fromGM)
      if (shape) addShapes(cloudId, [shape])
    })
    r.on('shape-clear', (p) => dropShapes(cloudId, p, fromGM))
    hearMarks(cloudId, r, fromGM, fromGM ? hearGM : hearMark)
  }
  // A phone that opens or wakes hears the marker lines on the map being shown from the GM's app.
  table.on('drawings', (p) => hearDrawingsList(cloudId, p))
  // A phone that opens or wakes hears every shape still up from the GM's app (players' ones with whose they are).
  // That list is the GM's app's, so one cleared meanwhile goes; a shape placed here a moment ago stays.
  table.on<{ shapes?: unknown }>('shapes', (p) => hearShapesList(cloudId, p))
  return () => {
    if (links.get(cloudId) === link) links.delete(cloudId)
    stopRoster()
    members.leave()
    table.leave()
  }
}

/** Says downtime changed, so the other side's list reloads now rather than at its next check. */
export function tellDowntime(cloudId: string) {
  return links.get(cloudId)?.host ? sendAsGM(cloudId, 'downtime', {}) : send(cloudId, 'downtime', {})
}

/** Sends a signal to the GM. Returns its id, or '' if it couldn't be sent. */
export async function sendSignal(cloudId: string, kind: SignalKind, who: string, entityId?: string) {
  const sig: TableSignal = { id: newId(), kind, who, entityId, at: Date.now() }
  update(cloudId, (s) => ({ ...s, sent: { ...s.sent, [sig.id]: 'sent' } }))
  const ok = await sendToGM(cloudId, 'signal', sig)
  if (!ok)
    update(cloudId, (s) => {
      const { [sig.id]: _gone, ...sent } = s.sent
      return { ...s, sent }
    })
  return ok ? sig.id : ''
}

/** A player's result for the roll the GM called for: to the GM (and, unless it's secret, the table's dice). */
export async function answerCall(cloudId: string, a: Omit<CallAnswer, 'id'>, secret: boolean) {
  const answer = { ...a, id: newId() }
  update(cloudId, (s) => ({ ...s, answered: { ...s.answered, [a.callId]: a.total } }))
  keepAnswers(cloudId, get(cloudId).answered)
  const ok = await sendToGM(cloudId, 'call-answer', answer)
  if (!secret) await shareRoll(cloudId, { who: a.who, expr: a.expr, total: a.total, detail: a.detail, crit: a.crit, outcome: a.outcome, typed: a.typed })
  return ok
}

/**
 * A player's roll "Just to my GM": to the GM's inbox only, where no other player's app listens. Kept
 * in this player's own list too. False when it couldn't be sent (then it went nowhere).
 */
export async function sendSecretRoll(cloudId: string, r: Omit<TableRoll, 'id' | 'at' | 'from' | 'secret'>) {
  const roll = { ...r, id: newId(), at: Date.now() }
  const ok = await sendToGM(cloudId, 'secret-roll', { ...roll, uid: await myUserId() })
  if (ok) addRoll(cloudId, { ...roll, secret: true })
  return ok
}

/** Shows a roll to everyone at the table (and here). */
export async function shareRoll(cloudId: string, r: Omit<TableRoll, 'id' | 'at' | 'from'>) {
  const link = links.get(cloudId)
  // A player whose name happens to be "GM" still reads as a player.
  const who = link && !link.host && posingAsGM(r.who) ? `${r.who.trim()} (a player)` : r.who
  const roll = { ...r, who, id: newId(), at: Date.now() }
  addRoll(cloudId, roll)
  const out = { ...roll, uid: await myUserId() }
  return link?.host ? sendAsGM(cloudId, 'dice', out) : send(cloudId, 'dice', out)
}

// ---------- the GM ----------

/** The GM's side: answers players who arrive, and collects their rolls and signals. */
export function linkAsHost(cloudId: string, current: () => TableState | null) {
  const members = joinRoom(room(cloudId))
  const table = joinRoom(gmRoom(cloudId))
  // Only GMs may listen here (a server without the room yet just doesn't let anyone in).
  const gmInbox = joinRoom(inbox(cloudId))
  const link = { members, table, host: true }
  links.set(cloudId, link)
  // Who's who, for players' rolls and pings: asked now, and again when someone new turns up.
  const learn = rosterFetcher(cloudId)
  learn()
  // Players start from nothing, so an app that isn't running a session or recording one says
  // nothing (an "off" from it would take another of the GM's apps' live session off their screens).
  const remind = () => {
    const now = current()
    if (now) void sendAsGM(cloudId, 'table', wire(now))
    if (recordingHere(cloudId)) sayRecording(cloudId, true)
  }
  // The shapes still up (never one kept on this screen alone), for a phone that just opened or woke.
  const shapesUp = () => {
    const shapes = get(cloudId).shapes.filter((x) => !x.local)
    if (shapes.length) void sendAsGM(cloudId, 'shapes', { shapes: shapes.map(({ from, time: _t, local: _l, gm: _g, ...x }) => (from ? { ...x, by: from } : x)) })
  }
  const drawingsCatchUp = drawingsAnswerer(cloudId)
  // While a map is shown live, the lines and shapes go only from the window that keeps it live, once its
  // own are complete (answersCatchUp): hellos heard meanwhile wait (a few seconds at most), then are answered together.
  let waiting: string[] = []
  let shapesToo = false
  let given: ReturnType<typeof setTimeout> | undefined
  const flush = () => {
    if (!answersCatchUp(cloudId) || (!waiting.length && !shapesToo)) return
    clearTimeout(given)
    given = undefined
    if (shapesToo) shapesUp()
    shapesToo = false
    for (const req of waiting.splice(0)) drawingsCatchUp.hello(req)
  }
  flushers.set(cloudId, flush)
  members.on('hello', (p) => {
    remind()
    learn(text(p.uid, 64))
    // (no map shown live: the shapes, from every GM window, as ever; else only from a window that may
    // answer, now or in a moment: one standing by drops it)
    const mapId = showings.get(cloudId)?.mapId
    if (!mapId) return shapesUp()
    if (liveHolder.get(cloudId) !== mapId) return
    waiting = [...waiting, reqIn(p.req)].slice(-MOST_REQS - 1)
    shapesToo = true
    flush()
    if (waiting.length && !given)
      given = setTimeout(() => {
        given = undefined
        waiting = []
        shapesToo = false
      }, CATCH_UP_WAIT + 2000)
  })
  table.on(JOINED, remind)
  // This window opened on a shown map: it asks for the lines and shapes once its link is up, and takes the answer in.
  members.on(JOINED, () => askCatchUp(cloudId))
  table.on(JOINED, () => askCatchUp(cloudId))
  table.on('drawings', (p) => hearDrawingsList(cloudId, p))
  table.on<{ shapes?: unknown }>('shapes', (p) => {
    const asked = wantShapes.get(cloudId)
    if (asked === undefined || Date.now() - asked > ASK_FOR) return
    wantShapes.delete(cloudId)
    hearShapesList(cloudId, p)
  })
  // Players hear at once when a recording starts or stops.
  let recording = recordingHere(cloudId)
  const unwatch = recordingStore.subscribe(() => {
    if (recordingHere(cloudId) === recording) return
    recording = !recording
    sayRecording(cloudId, recording)
  })
  // Players' rolls and pings from the members' room, and a co-GM's from the GM's room.
  // (drawings and rulers: players a dozen a second each; the GM's room counted apart, more generously)
  const hearMark = listenLimit(12, 80)
  const hearGM = listenLimit(40, 160)
  for (const [r, fromGM] of [
    [table, true],
    [members, false],
  ] as const) {
    r.on('dice', (p) => {
      const roll = readRoll(cloudId, p, fromGM)
      if (!roll) return
      addRoll(cloudId, roll)
      learn(roll.from?.uid ?? '')
    })
    r.on('ping', (p) => {
      const ping = readPing(cloudId, p, fromGM)
      if (!ping) return
      addPing(cloudId, ping)
      learn(ping.from?.uid ?? '')
    })
    r.on('shape', (p) => {
      const shape = readShape(cloudId, p, fromGM)
      if (!shape) return
      addShapes(cloudId, [shape])
      learn(shape.from?.uid ?? '')
    })
    r.on('shape-clear', (p) => dropShapes(cloudId, p, fromGM))
    hearMarks(cloudId, r, fromGM, fromGM ? hearGM : hearMark, learn)
  }
  members.on('downtime', () => update(cloudId, (s) => ({ ...s, downtime: Date.now() })))
  const onAnswer = (p: Record<string, unknown>) => {
    const callId = text(p.callId)
    const call = current()?.call
    if (!call || call.id !== callId || !text(p.id)) return
    const entityId = text(p.entityId) || undefined
    if (call.to.length && (!entityId || !call.to.includes(entityId))) return
    const a: CallAnswer = { id: text(p.id), callId, entityId, who: text(p.who) || 'A player', expr: text(p.expr, 60), total: num(p.total), detail: text(p.detail, 300), crit: p.crit === 'high' || p.crit === 'low' ? p.crit : undefined, outcome: text(p.outcome, 60) || undefined, typed: p.typed === true || undefined }
    update(cloudId, (s) => (s.answers.some((x) => x.id === a.id) ? s : { ...s, answers: [...s.answers, a].slice(-60) }))
  }
  const onSignal = (p: Record<string, unknown>) => {
    const kind = p.kind as SignalKind
    if (!KINDS.includes(kind) || !text(p.id)) return
    const sig: TableSignal = { id: text(p.id), kind, who: text(p.who) || 'A player', entityId: text(p.entityId) || undefined, at: Date.now() }
    update(cloudId, (s) => (s.signals.some((x) => x.id === sig.id) ? s : { ...s, signals: [...s.signals, sig].slice(-20) }))
  }
  // From the GM's inbox, and from the members' room (older player apps, or a server without the inbox).
  for (const r of [gmInbox, members]) {
    r.on('call-answer', onAnswer)
    r.on('signal', onSignal)
  }
  // A player's roll just for the GM: only from the inbox (one in the members' room isn't secret, so it's ignored).
  gmInbox.on('secret-roll', (p) => {
    const roll = readRoll(cloudId, p, false)
    if (!roll) return
    addRoll(cloudId, { ...roll, secret: true })
    learn(roll.from?.uid ?? '')
  })
  // Players stop showing "playing now" (and "being recorded") if they hear nothing for a few minutes, so say it again now and then (only while live or recording).
  const beat = setInterval(remind, HEARTBEAT)
  askCatchUp(cloudId)
  return () => {
    clearInterval(beat)
    clearTimeout(given)
    if (flushers.get(cloudId) === flush) flushers.delete(cloudId)
    drawingsCatchUp.stop()
    unwatch()
    if (links.get(cloudId) === link) links.delete(cloudId)
    members.leave()
    table.leave()
    gmInbox.leave()
  }
}

/** The GM's app sends what players should see now (null: nothing is being played). */
export function publishTable(cloudId: string, state: TableState | null) {
  const before = get(cloudId).table
  if (JSON.stringify(before) === JSON.stringify(state)) return
  // The GM's own copy, so previewing the Common Room shows it too.
  update(cloudId, (s) => ({ ...s, table: state, heard: Date.now() }))
  void sendAsGM(cloudId, 'table', wire(state))
}

/** A table state as sent, with the sender's clock (so timers can be shifted onto each player's). */
const wire = (state: TableState | null) => (state ? { ...state, sentAt: Date.now() } : { off: true })

// ---------- "This session is being recorded" ----------

/** Whether this device's app is recording a session of this world right now. */
const recordingHere = (worldId: string) => recordingStore.get()?.worldId === worldId

/** This app's made-up id for "recording" messages (a new one each time the app opens). */
const thisApp = newId()

/** Tells players whether this app is recording the world (with no session live too). */
const sayRecording = (worldId: string, on: boolean) => void sendAsGM(worldId, 'recording', { recording: on, by: thisApp })

/**
 * A recording carries on while the GM looks at another world or the list of worlds, where the
 * world's own link (linkAsHost) isn't open to say so: then this does, once a minute, and once more
 * when it stops, so players are never recorded without being told.
 */
let recordingWorld: string | undefined
let unlinkedBeat: ReturnType<typeof setInterval> | undefined
recordingStore.subscribe(() => {
  const now = recordingStore.get()?.worldId
  if (now === recordingWorld) return
  const was = recordingWorld
  recordingWorld = now
  clearInterval(unlinkedBeat)
  unlinkedBeat = now ? setInterval(() => void sayUnlinked(now, false), HEARTBEAT) : undefined
  if (was) void sayUnlinked(was, true)
})
async function sayUnlinked(worldId: string, stopped: boolean) {
  if (links.get(worldId)?.host) return
  const w = await db.worlds.get(worldId)
  if (w?.cloud?.enabled && !w.shared) sayRecording(worldId, !stopped)
}

/**
 * The players' screen is a window of its own (for a TV), so it can't see a recording another window
 * on the device is making. The window that records says so on a channel between the device's windows,
 * when it starts and stops and every few seconds in between (so a closed window's word runs out).
 */
const RECORDING_CHANNEL = 'codex.recording'
const RECORDING_BEAT = 5_000
if (typeof BroadcastChannel === 'function') {
  const out = new BroadcastChannel(RECORDING_CHANNEL)
  const say = () => out.postMessage({ recording: recordingStore.get()?.worldId ?? null })
  // A players' screen that just opened asks straight away.
  out.onmessage = (e) => e.data === 'ask' && recordingStore.get() && say()
  let beat: ReturnType<typeof setInterval> | undefined
  recordingStore.subscribe(() => {
    const on = !!recordingStore.get()
    if (on === !!beat) return
    clearInterval(beat)
    beat = on ? setInterval(say, RECORDING_BEAT) : undefined
    say()
  })
}

/** For the players' screen: whether this device is recording a session of this world, in this window or another. */
export function useRecordingOnThisDevice(worldId: string) {
  const here = useSyncExternalStore(recordingStore.subscribe, () => recordingHere(worldId))
  const [heard, setHeard] = useState(0)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (typeof BroadcastChannel !== 'function') return
    const ch = new BroadcastChannel(RECORDING_CHANNEL)
    ch.onmessage = (e) => {
      const said = (e.data as { recording?: unknown } | null)?.recording
      if (said !== undefined) setHeard(said === worldId ? Date.now() : 0)
    }
    ch.postMessage('ask')
    const t = setInterval(() => setNow(Date.now()), RECORDING_BEAT)
    return () => {
      ch.close()
      clearInterval(t)
    }
  }, [worldId])
  return here || (heard > 0 && now - heard < 3 * RECORDING_BEAT)
}

/** The GM has dealt with a signal: it goes away, and the player sees that it was seen. */
export function answerSignal(cloudId: string, id: string) {
  update(cloudId, (s) => ({ ...s, signals: s.signals.filter((x) => x.id !== id) }))
  void sendAsGM(cloudId, 'signal-seen', { id })
}

/** What players get of a journey (see TableState.journey). */
function journeyFor(j: NonNullable<LecternState['journey']>, to: string | undefined): TableState['journey'] {
  const progress = Math.max(0, Math.min(1, j.travelled / j.distance))
  const left = j.distance - j.travelled
  return { day: j.days.length, progress: Math.round(progress * 100) / 100, daysLeft: left > 1e-6 ? Math.max(1, Math.round(left / paceIn(j.pace, j.unit))) : undefined, ...(to ? { to } : {}) }
}

/**
 * What players see of a session being run, filtered by the GM's choices on the Lectern. Only
 * pages revealed to everyone are linked, and a fighter made from a page players can't see goes
 * out as "Enemy 2" or "Ally 1" even when names are shown (only names typed in by hand go as they
 * are). Foes appear only once combat has started, and neither the fight nor the timers while
 * the curtain is down on the table screen. A GM-only session, or one in a GM-only
 * campaign, goes out as just "Session 12".
 *
 * A foe or ally whose token players can't see (`unseen`, from fightForPlayers in src/mapTokens.ts:
 * hidden, under the fog, out of sight) is not in the order at all: not its name, not its place, not
 * a number that counts it. While it is its turn no `turnId` is sent: players' screens show the order
 * with nobody marked "now" or "next" until the GM moves the turn on. That is something players can
 * notice (a turn passes with nobody named, so someone they can't see is acting), and it happens
 * nowhere else in ordinary play: marking whoever's turn it is defeated passes the turn on at once
 * (removeFighter in src/fighters.tsx), so there is no blank turn to hide behind. Whether to send a
 * blank turn or keep showing the last one players saw is the owner's to choose; this is the blank turn.
 * One with a token players do see goes by that token's name (`names`: its "Players see" box), so the
 * map and the turn order never tell two stories.
 */
export function tableStateFor(
  session: Session,
  pages: Map<string, Entity>,
  sounds: Sound[],
  playing: string[],
  campaign?: Campaign,
  /**
   * conditions: the world's list for its game (src/sheetSetup.ts conditionsFor), the only ones players are told.
   * tokens: the tokens players get that stand for each combatant (fightForPlayers in src/mapTokens.ts), for the turn ring on their maps.
   * names: what the token players get calls each of those combatants (the same sum): the name they go by here too.
   * unseen: the foes and allies whose tokens players can't see (the same sum): left out altogether.
   */
  opts: {
    curtain?: boolean
    conditions?: string[]
    tokens?: Map<string, string[]>
    names?: ReadonlyMap<string, string>
    unseen?: { has(id: string): boolean }
    /** Characters players have claimed: named even while their pages are GM only. */
    claimed?: Set<string>
    /** The campaign's game, for the turn order's ties (src/initiativeRules.ts). */
    system?: string
  } = {},
): TableState | null {
  const l = { ...blankLectern(), ...session.lectern }
  const share = l.share ?? {}
  if (share.off) return null
  // Behind the curtain (World.screen.curtain) the fight, the timers and who's speaking wait too, as what's shown does.
  if (opts.curtain) l.combat = { round: 0, combatants: [] }
  if (opts.curtain) l.timers = []
  if (opts.curtain) l.speaking = undefined
  const visible = (id?: string) => {
    const e = id ? pages.get(id) : undefined
    return e && e.visibility === 'players' && !e.template ? e : undefined
  }
  const hiddenCampaign = campaign?.visibility === 'gm'
  const place = visible(l.sceneId)
  // (a combatant players can't know of is taken out before anything is counted or numbered)
  const order = initiativeOrder(l.combat.combatants.filter((c) => !c.defeated && !opts.unseen?.has(c.id)), foesWinTies(l.combat, opts.system))
  const counts = { pc: 0, ally: 0, foe: 0 }
  // "Enemy 2" never doubles a name a token already goes by on the map.
  const onTokens = new Set(opts.names?.values())
  const numbered = (as: 'ally' | 'foe') => {
    let name = `${as === 'foe' ? 'Enemy' : 'Ally'} ${counts[as]}`
    while (onTokens.has(name)) name = `${as === 'foe' ? 'Enemy' : 'Ally'} ${++counts[as]}`
    return name
  }
  const music = share.noMusic
    ? []
    : sounds.filter((s) => playing.includes(s.id) && (s.loop || s.syrinscape?.kind === 'mood')).map((s) => s.name)
  return {
    session: {
      id: session.id,
      number: session.number,
      title: session.visibility === 'players' && !hiddenCampaign ? session.title : `Session ${session.number}`,
      campaignId: hiddenCampaign ? '' : session.campaignId,
    },
    scene: place ? { name: place.name, entityId: place.id } : undefined,
    call: l.rollCall
      ? { id: l.rollCall.id, label: l.rollCall.label, dice: l.rollCall.dice, dc: l.rollCall.showDc ? l.rollCall.dc : undefined, way: l.rollCall.way, secret: l.rollCall.secret, to: l.rollCall.to, ...(l.rollCall.initiative ? { initiative: true } : {}) }
      : undefined,
    timers: l.timers?.some((t) => !t.hidden) ? l.timers.filter((t) => !t.hidden).map(({ id, label, endsAt, left }) => ({ id, label, endsAt, left })) : undefined,
    music: music.length ? music : undefined,
    journey: share.journey && l.journey && l.journey.distance > 0 ? journeyFor(l.journey, visible(l.journey.toId)?.name) : undefined,
    speaker: speakerFor(l.speaking, visible, opts.claimed, pages),
    // Nothing about a fight until the GM starts it, so setting one up gives nothing away.
    combat:
      l.combat.activeId && order.length
        ? {
            round: l.combat.round,
            // Whose turn it is only when players have them in the order: in the turn of one they can't
            // see nobody is named (players can tell a turn is passing, not whose), and the id of a hidden
            // combatant never goes. (The same for a turn left on someone marked defeated, which the
            // Lectern itself never leaves: it passes the turn on.)
            ...(order.some((c) => c.id === l.combat.activeId) ? { turnId: l.combat.activeId } : {}),
            order: order.map((c) => {
              // A player character a player has claimed goes by its name: its player knows it, and so
              // does the table (the page itself stays GM only until the GM reveals it).
              const claimed = c.side === 'pc' && !!c.entityId && !!opts.claimed?.has(c.entityId) ? pages.get(c.entityId) : undefined
              const pc = c.side === 'pc' ? (visible(c.entityId) ?? claimed) : undefined
              // Its name came from a page players haven't been shown ("The Masked Duke"): that stays secret,
              // on any side (a hidden page fighting beside the party goes out as "Ally 2").
              const secret = !!c.entityId && !visible(c.entityId) && !claimed
              const unnamed = secret || (share.hideNames && c.side !== 'pc')
              const as = c.side === 'foe' ? 'foe' : unnamed && c.side === 'pc' ? 'ally' : c.side
              counts[as]++
              // What its token is called on a map players have (a disguise typed into "Players see",
              // "Enemy 2" as the map numbered it) is what it is called here, whatever the Lectern's own
              // name for it: players already read that name on the map, and must read no other.
              const name = pc?.name ?? opts.names?.get(c.id) ?? (unnamed ? numbered(as === 'foe' ? 'foe' : 'ally') : c.name)
              // Only a player character's own (ready-made) conditions, for its player's phone.
              const conditions = pc && !share.noConditions ? sayableConditions(c.conditions ?? [], opts.conditions) : []
              const tokens = opts.tokens?.get(c.id)
              return { id: c.id, name, side: c.side, entityId: pc?.id, ...(conditions.length ? { conditions } : {}), ...(tokens?.length ? { tokens } : {}) }
            }),
          }
        : undefined,
  }
}

/**
 * Who's speaking, as players may know them: a page everyone can see (or a character a player has
 * claimed) by its own name and picture; anyone else as a shadow under the name the GM typed
 * ("Someone" if none), so a page players haven't met is never named or pointed at.
 */
export function speakerFor(
  s: LecternState['speaking'],
  visible: (id?: string) => Entity | undefined,
  claimed: Set<string> | undefined,
  pages: Map<string, Entity>,
): TableSpeaker | undefined {
  if (!s || typeof s.entityId !== 'string') return undefined
  const words = (x: unknown, max: number) => (typeof x === 'string' ? x.trim().slice(0, max) : '')
  const known = visible(s.entityId) ?? (claimed?.has(s.entityId) && pages.get(s.entityId)?.type === 'pc' ? pages.get(s.entityId) : undefined)
  const line = words(s.line, 400) || undefined
  const id = `${typeof s.at === 'number' ? s.at : 0}`
  if (known) return { id, name: known.name.slice(0, 80), entityId: known.id, ...(line ? { line } : {}) }
  return { id, name: words(s.calledAs, 80) || 'Someone', ...(line ? { line } : {}) }
}

// ---------- which session the GM is running ----------

const liveKey = (worldId: string) => `codex.liveSession.${worldId}`
const liveListeners = new Set<() => void>()
const memory = new Map<string, string | undefined>()

/**
 * Sessions whose live link ended in this tab (Stop, "End the live session", another session going
 * live). The live link belongs to one tab, so this is how Wrap up tells "ended here" from "live
 * from another device or tab" (Session.liveAt only says it went live somewhere).
 */
const endedHere = new Set<string>()
export const liveEndedHere = (sessionId: string) => endedHere.has(sessionId)

/** The session the GM has gone live with in this world (from its Lectern), kept until they stop or end it. */
export function setLiveSession(worldId: string, sessionId: string | undefined) {
  if (memory.get(worldId) === sessionId && memory.has(worldId)) return
  const was = liveSessionOf(worldId)
  if (was && was !== sessionId) endedHere.add(was)
  if (sessionId) endedHere.delete(sessionId)
  memory.set(worldId, sessionId)
  try {
    // Kept for this tab, so a reload doesn't stop the table link.
    if (sessionId) sessionStorage.setItem(liveKey(worldId), sessionId)
    else sessionStorage.removeItem(liveKey(worldId))
  } catch {
    // Storage blocked: it lasts until the page reloads.
  }
  liveListeners.forEach((l) => l())
}

/**
 * Goes live to players with a session: their Common Room starts showing it as being played (and any
 * other session of the world stops being live). The Lectern's switch and the "Start playing" box both
 * go through here. The session notes when (Session.liveAt).
 */
export function goLiveWith(worldId: string, session: Pick<Session, 'id'>) {
  setLiveSession(worldId, session.id)
  return db.sessions
    .where('id')
    .equals(session.id)
    .modify((s) => {
      // Noted on the session, so Wrap up knows there is a live session to end.
      s.liveAt = Date.now()
      // Older sessions could be set to share nothing; going live means sharing.
      if (s.lectern?.share?.off) s.lectern.share = { ...s.lectern.share, off: undefined }
    })
}

/**
 * The session this device's table screen follows (the GM's own world; src/screenTable.tsx): the one the GM is running live,
 * as players' phones get it, when there is one; else one started and not marked played with a fight or
 * timers up, the one started last; else the last one started and not played (for the title alone).
 * "Go live to players" counts as starting here (Session.liveAt): the live link itself belongs to the tab it was
 * pressed in, and the table screen is another tab, so it would show no fight while the phones had one.
 */
export async function ownTableSession(worldId: string, liveId: string | undefined) {
  const begun = (s: Session) => Math.max(s.startedAt ?? 0, s.liveAt ?? 0)
  const open = (await db.sessions.where({ worldId }).toArray())
    .filter((s) => !s.playedAt && !!s.lectern)
    .sort((a, b) => begun(b) - begun(a) || b.number - a.number)
  // Only a session that has started or gone live: a fight carried on to the next session (marked played with
  // the fight still going) waits for that night, and the TV goes back to its title card meanwhile.
  const busy = open.filter((s) => !!begun(s) && ((!!s.lectern!.combat?.activeId && !!s.lectern!.combat.combatants?.some((c) => !c.defeated)) || !!s.lectern!.timers?.some((t) => !t.hidden)))
  const live = liveId ? await db.sessions.get(liveId) : undefined
  return live && live.worldId === worldId && !live.playedAt && live.lectern ? live : (busy[0] ?? open.find((s) => !!begun(s)))
}

/** The session the GM is live with in this world right now, if any (for code that isn't drawing a screen). */
export function liveSessionOf(worldId: string) {
  if (memory.has(worldId)) return memory.get(worldId)
  try {
    return sessionStorage.getItem(liveKey(worldId)) ?? undefined
  } catch {
    return undefined
  }
}

export function useLiveSession(worldId: string) {
  return useSyncExternalStore(
    (l) => {
      liveListeners.add(l)
      return () => liveListeners.delete(l)
    },
    () => liveSessionOf(worldId),
  )
}

/** A page's GM id, from its id on this device (a joined world's local ids carry a suffix). */
export const gmIdOf = (localId: string) => localId.replace(/@m[0-9a-f]{8}$/, '')

/** A page's id on this device, from the GM's id. */
export const localIdOf = (memberOf: string | undefined, gmId: string) => (memberOf ? `${gmId}@m${memberOf.slice(0, 8)}` : gmId)
