import { db, type Session } from './db'
import { addHappened, timedLine } from './sessions'
import { nextSessions } from './threads'

/**
 * What happens while a game runs leaves its own line in that session's What happened (JOURNEYS-20): loot given,
 * coins in or out of the purse, a new day, and “Something happened…” (src/happened/keep.ts). Only the GM ever reads What
 * happened. With no session being played nothing is written.
 */

/** The session being played in a world, by the playing bar's own rule (`usePlayingSession`), read once. */
export async function sessionInPlay(worldId: string): Promise<Session | undefined> {
  const [campaigns, sessions] = await Promise.all([db.campaigns.where({ worldId }).toArray(), db.sessions.where({ worldId }).toArray()])
  // (only asked for here: this file is reached from plain sums, which must not bring the cloud with them)
  const { liveSessionOf } = await import('./cloud/table')
  const live = liveSessionOf(worldId)
  const first = nextSessions(campaigns, sessions, live ? [live] : [])[0]
  return first?.underWay ? first.session : undefined
}

/** Takes the last copy of exactly this line out of a session's What happened (an Undo): nothing else written since is touched. */
export const takeLine = (sessionId: string, line: string, instead?: string) =>
  db.sessions
    .where('id')
    .equals(sessionId)
    .modify((s) => {
      const lines = (s.happened ?? '').split('\n')
      const at = lines.lastIndexOf(line)
      if (at < 0) return
      lines.splice(at, 1, ...(instead === undefined ? [] : [instead]))
      s.happened = lines.join('\n')
    })

/**
 * Adds a line, with the time, to the session being played; gives back how to take it out again. `over`: the last line,
 * when it says the same kind of thing (“It’s now…” three days running), is replaced rather than followed.
 */
export async function noteInPlay(worldId: string, words: string, over?: RegExp): Promise<() => Promise<unknown>> {
  const session = await sessionInPlay(worldId)
  if (!session) return async () => {}
  const line = timedLine(words)
  let was: string | undefined
  await db.sessions
    .where('id')
    .equals(session.id)
    .modify((s) => {
      was = undefined
      const lines = (s.happened ?? '').trimEnd().split('\n')
      if (over?.test(lines.at(-1) ?? '')) {
        was = lines.pop()
        s.happened = lines.join('\n')
      }
      addHappened(s, line)
    })
  return () => takeLine(session.id, line, was)
}
