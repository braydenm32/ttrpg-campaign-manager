import type { RealtimeChannel } from '@supabase/supabase-js'
import { supabase } from './client'

/**
 * Live rooms: one private realtime channel per topic ("members:<world>", "safety:<world>",
 * "share:<link>"), shared by every part of the app that uses it. The realtime client hands back the
 * same channel for the same topic, so if each part opened and closed its own, one closing would cut
 * the others off. Here each user joins, listens to the events it cares about and leaves; the channel
 * closes a little after the last one leaves.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Handler = (payload: any) => void

interface Room {
  ch?: RealtimeChannel
  refs: number
  handlers: Map<string, Set<Handler>>
  joined: boolean
  waiters: Set<(ok: boolean) => void>
  closeTimer?: ReturnType<typeof setTimeout>
  /** Asks the server for the room (again). */
  start: () => void
  /** When the server last said this person may not listen here, until it lets them in. */
  refused?: number
  /** Whether they were in it before that: then something changed, rather than it never having been theirs. */
  was?: boolean
  /** How often it has been asked for again by itself since it was refused, and the wait before the next. */
  tries: number
  tryTimer?: ReturnType<typeof setTimeout>
}

const rooms = new Map<string, Room>()
/** Channels still closing, so a new one for the same topic waits rather than getting the dying one. */
const closing = new Map<string, Promise<unknown>>()

/** Fired here (never sent) each time the room connects, including after a dropped connection. */
export const JOINED = 'joined'

/** Fired here (never sent) when the server says this person may not listen here, with `was`: whether they could before. */
export const REFUSED = 'refused'

/**
 * The app's own news of a room, which no message may bring: players can speak in some rooms, and a made-up
 * “refused” had every player's app fetch the whole world at once, over and over. A new event fired here
 * goes in this list too.
 */
const OWN_NEWS: ReadonlySet<unknown> = new Set([JOINED, REFUSED])

/** The server's own words for a room this person may not enter. Anything else (a lost connection, a busy server) is tried again by the realtime client. */
const NOT_ALLOWED = /PrivateOnly|private channels|Unauthorized/i
/** A room that was refused is asked for again no sooner than this, however many reasons there are to. */
const ASK_AGAIN_AFTER = 60_000
/** What a refused room gets by itself: three more tries, further and further apart (someone who joined a moment ago, a server catching its breath), and then none. */
const TRY_AGAIN = [10_000, 60_000, 300_000]

/** How long an empty room stays open, so quick leave-and-rejoin (changing pages) doesn't reconnect. */
const LINGER = 20_000

function open(topic: string): Room {
  const had = rooms.get(topic)
  if (had) {
    clearTimeout(had.closeTimer)
    had.closeTimer = undefined
    return had
  }
  const room: Room = { refs: 0, handlers: new Map(), joined: false, waiters: new Set(), start: () => start(), tries: 0 }
  rooms.set(topic, room)
  askAgainOnSignIn()
  const start = () => {
    if (rooms.get(topic) !== room || room.ch) return
    const ch = supabase.channel(topic, { config: { private: true } })
    room.ch = ch
    ch.on('broadcast', { event: '*' }, (msg) => !OWN_NEWS.has(msg.event) && fire(room, msg.event, msg.payload ?? {}))
    ch.subscribe((status, err) => {
      if (room.ch !== ch) return
      room.joined = status === 'SUBSCRIBED'
      if (status === 'SUBSCRIBED' || status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        for (const w of room.waiters) w(room.joined)
        room.waiters.clear()
      }
      if (room.joined) {
        room.refused = undefined
        room.was = true
        room.tries = 0
        fire(room, JOINED, {})
      }
      // The answer is no, not "not now": left alone, the realtime client asks again every few seconds for
      // as long as the app is open (a player taken out of the world did, all evening). It gets a few more
      // tries, and after those is asked again only when the answer may have changed: see askAgain.
      if (status === 'CHANNEL_ERROR' && NOT_ALLOWED.test(err?.message ?? '')) {
        const was = !!room.was
        room.refused = Date.now()
        room.was = false
        room.ch = undefined
        const done = supabase.removeChannel(ch).catch(() => undefined)
        closing.set(topic, done)
        void done.finally(() => closing.get(topic) === done && closing.delete(topic))
        clearTimeout(room.tryTimer)
        const next = TRY_AGAIN[room.tries++]
        if (next) room.tryTimer = setTimeout(() => room.refused !== undefined && room.start(), next)
        fire(room, REFUSED, { was })
      }
    })
  }
  const wait = closing.get(topic)
  if (wait) wait.finally(start)
  else start()
  return room
}

/** Asks again for the rooms that were refused (all of them, or one world's), where that was long enough ago. */
function askAgain(which: (topic: string) => boolean, after: number) {
  for (const [topic, room] of rooms) {
    if (room.refused === undefined || room.ch || !which(topic) || Date.now() - room.refused < after) continue
    room.refused = Date.now()
    const wait = closing.get(topic)
    if (wait) void wait.finally(room.start)
    else room.start()
  }
}

/** The server has just shown this person may read this world (its copy came): a room of its that was refused is worth asking for again. */
export const askRoomsAgain = (id: string) => askAgain((topic) => topic.endsWith(`:${id}`), ASK_AGAIN_AFTER)

/** Someone else's sign-in, or a fresh one after the device slept, may be let in at once; the app coming back to the front is worth a try. */
let asking = false
function askAgainOnSignIn() {
  if (asking) return
  asking = true
  supabase.auth.onAuthStateChange((event) => {
    // (After this, not in it: the realtime client is handed the new sign-in by the same event.)
    if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') setTimeout(() => askAgain(() => true, event === 'SIGNED_IN' ? 5000 : 0), 0)
  })
  document.addEventListener('visibilitychange', () => !document.hidden && askAgain(() => true, ASK_AGAIN_AFTER))
}

/**
 * Leaves every room of a world at once, without the wait for a quick return: this person was taken out
 * of it. What still holds a room hears nothing more; opening the world anew asks for its rooms afresh.
 */
export function leaveRooms(id: string) {
  for (const [topic, room] of [...rooms]) {
    if (!topic.endsWith(`:${id}`)) continue
    clearTimeout(room.closeTimer)
    room.refs = 0
    room.handlers.clear()
    room.joined = false
    close(topic, room)
  }
}

function fire(room: Room, event: string, payload: unknown) {
  for (const h of [...(room.handlers.get(event) ?? [])]) {
    try {
      h(payload)
    } catch (e) {
      console.error(e)
    }
  }
}

function close(topic: string, room: Room) {
  if (room.refs > 0 || rooms.get(topic) !== room) return
  rooms.delete(topic)
  clearTimeout(room.tryTimer)
  for (const w of room.waiters) w(false)
  room.waiters.clear()
  if (!room.ch) return
  const done = supabase.removeChannel(room.ch).catch(() => undefined)
  closing.set(topic, done)
  void done.finally(() => closing.get(topic) === done && closing.delete(topic))
}

export interface LiveRoom {
  /** Calls fn for each message of this kind. Returns a function that stops listening. */
  on: <T = Record<string, unknown>>(event: string, fn: (payload: T) => void) => () => void
  /** Sends a message to everyone else in the room. False if it couldn't be sent in time. */
  send: (event: string, payload?: object, wait?: number) => Promise<boolean>
  /** Whether the room is connected right now. */
  connected: () => boolean
  /** Stops using the room. Call once. */
  leave: () => void
}

/** Joins a live room (opening it if nobody has yet). */
export function joinRoom(topic: string): LiveRoom {
  const room = open(topic)
  room.refs++
  const mine: [string, Handler][] = []
  let left = false
  return {
    on(event, fn) {
      const set = room.handlers.get(event) ?? new Set()
      room.handlers.set(event, set)
      set.add(fn as Handler)
      mine.push([event, fn as Handler])
      return () => set.delete(fn as Handler)
    },
    async send(event, payload = {}, wait = 5000) {
      if (rooms.get(topic) !== room || (room.refused !== undefined && !room.ch)) return false
      if (!room.joined) {
        const ok = await new Promise<boolean>((resolve) => {
          const t = setTimeout(() => {
            room.waiters.delete(done)
            resolve(false)
          }, wait)
          const done = (ok: boolean) => {
            clearTimeout(t)
            resolve(ok)
          }
          room.waiters.add(done)
        })
        if (!ok) return false
      }
      try {
        return (await room.ch!.send({ type: 'broadcast', event, payload })) === 'ok'
      } catch {
        return false
      }
    },
    connected: () => room.joined && rooms.get(topic) === room,
    leave() {
      if (left) return
      left = true
      for (const [event, fn] of mine) room.handlers.get(event)?.delete(fn)
      if (rooms.get(topic) !== room) return
      room.refs--
      if (room.refs <= 0) {
        clearTimeout(room.closeTimer)
        room.closeTimer = setTimeout(() => close(topic, room), LINGER)
      }
    },
  }
}

/**
 * Posts one message to a room the sender may post to but not listen to (the "gm:<world>" room:
 * players post, only GMs hear). Joining needs permission to listen, so this goes over a plain web
 * request instead. If the room is already open here (a GM), it's sent through that. False if the
 * server refused it (a server without the room yet) or it couldn't be sent.
 */
export async function postOnce(topic: string, event: string, payload: object = {}) {
  const open = rooms.get(topic)
  if (open?.joined) return sendOnce(topic, event, payload)
  const had = supabase.getChannels().some((c) => c.topic === `realtime:${topic}`)
  const ch = supabase.channel(topic, { config: { private: true } })
  try {
    const res = await ch.httpSend(event, payload, { timeout: 5000 })
    return res.success
  } catch {
    return false
  } finally {
    // Only close a channel made just for this (never one a room is using).
    if (!had && !rooms.has(topic)) void supabase.removeChannel(ch).catch(() => undefined)
  }
}

/** Sends one message to a room without staying in it (it reuses the room if it's already open). */
export async function sendOnce(topic: string, event: string, payload: object = {}, wait = 5000) {
  const room = joinRoom(topic)
  try {
    return await room.send(event, payload, wait)
  } finally {
    room.leave()
  }
}
