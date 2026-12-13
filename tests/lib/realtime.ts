import type { Page, WebSocketRoute } from '@playwright/test'

/**
 * A pretend realtime server for one page (the same as the one in table-trust.spec.ts): lets the app
 * into any room, answers its heartbeats, keeps what the app broadcasts (topic, event and payload)
 * and passes on what the test says. Set it up before the page opens the app.
 */
export async function fakeRealtime(page: Page) {
  const joined = new Set<string>()
  const sent: { topic: string; event: string; payload: Record<string, unknown> }[] = []
  let socket: WebSocketRoute | undefined
  await page.routeWebSocket(/supabase\.co\/realtime/, (ws) => {
    socket = ws
    ws.onMessage((m) => {
      if (typeof m !== 'string') return void sent.push(readPush(m))
      const [joinRef, ref, topic, event] = JSON.parse(m) as [string | null, string | null, string, string]
      if (event === 'phx_join') joined.add(topic)
      if (ref !== null) ws.send(JSON.stringify([joinRef, ref, topic, 'phx_reply', { status: 'ok', response: {} }]))
    })
  })
  /** Says something in a room ("table:<world>"), as the server passes on a broadcast. */
  const say = (topic: string, event: string, payload: object) => socket!.send(JSON.stringify([null, null, `realtime:${topic}`, 'broadcast', { type: 'broadcast', event, payload }]))
  return { joined, sent, say }
}

type Heard = { topic: string; event: string; payload: Record<string, unknown> }

/**
 * A pretend realtime server shared by several pages, in one browser or several (the GM's own window and
 * the master screen's on one device, a phone of its own), as the real one is: a broadcast one page sends
 * is passed on to every OTHER page joined to that room, never back to the page that sent it (each page
 * is a socket of its own, as each window is). `say` speaks in a room as another device would: every
 * page joined to it hears it, so a player's try in the GM's inbox reaches every GM window. Set each page
 * up with `join` before it opens the app.
 */
export function realtimeHub() {
  type Member = { name: string; joined: Set<string>; sent: Heard[]; socket?: WebSocketRoute }
  const members: Member[] = []
  const tell = (m: Member, topic: string, event: string, payload: object) => m.socket?.send(JSON.stringify([null, null, topic, 'broadcast', { type: 'broadcast', event, payload }]))
  async function join(page: Page, name = `page ${members.length + 1}`) {
    const me: Member = { name, joined: new Set(), sent: [] }
    members.push(me)
    // (a closed page is in no room: its socket goes with it)
    page.on('close', () => {
      me.joined.clear()
      me.socket = undefined
    })
    await page.routeWebSocket(/supabase\.co\/realtime/, (ws) => {
      me.socket = ws
      me.joined.clear()
      ws.onMessage((m) => {
        if (typeof m !== 'string') {
          const push = readPush(m)
          me.sent.push(push)
          for (const o of members) if (o !== me && o.joined.has(push.topic)) tell(o, push.topic, push.event, push.payload)
          return
        }
        const [joinRef, ref, topic, event] = JSON.parse(m) as [string | null, string | null, string, string]
        if (event === 'phx_join') me.joined.add(topic)
        if (event === 'phx_leave') me.joined.delete(topic)
        if (ref !== null) ws.send(JSON.stringify([joinRef, ref, topic, 'phx_reply', { status: 'ok', response: {} }]))
      })
      ws.onClose(() => {
        if (me.socket === ws) me.joined.clear()
      })
    })
    return {
      joined: me.joined,
      sent: me.sent,
      /** Says something to this page alone, in a room ("table:<world>"). */
      say: (topic: string, event: string, payload: object) => tell(me, `realtime:${topic}`, event, payload),
    }
  }
  /** Says something in a room as another device would: every page joined to it hears it. Returns how many did. */
  const say = (topic: string, event: string, payload: object) => {
    const to = members.filter((m) => m.joined.has(`realtime:${topic}`))
    for (const m of to) tell(m, `realtime:${topic}`, event, payload)
    return to.length
  }
  /** Everything every page sent, in the order each sent it (page by page). */
  const everything = () => members.flatMap((m) => m.sent.map((x) => ({ ...x, from: m.name })))
  /** How many pages are in a room now. */
  const inRoom = (topic: string) => members.filter((m) => m.joined.has(`realtime:${topic}`)).length
  return { join, say, everything, inRoom }
}

/** One broadcast the app sent, in realtime's binary form: kind, then the lengths of what follows, then the JSON payload. */
function readPush(b: Buffer): Heard {
  const [, joinRef, ref, topicLength, eventLength, metaLength] = b
  let at = 7 + joinRef + ref
  const take = (n: number) => b.subarray(at, (at += n)).toString('utf8')
  const topic = take(topicLength)
  const event = take(eventLength)
  at += metaLength
  return { topic, event, payload: JSON.parse(b.subarray(at).toString('utf8') || '{}') as Record<string, unknown> }
}
