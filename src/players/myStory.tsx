import type { ReactNode } from 'react'
import { showDayOf } from '../text'
import { Link } from 'react-router-dom'
import { BookBookmark } from '@phosphor-icons/react'
import type { Entity, Session } from '../db'
import { Help } from '../help'
import { Ico } from '../icons'
import { worldPath } from '../paths'
import { isPlayed } from '../sessions'
import { firstName } from '../firstName'

/** Whether a highlight's "who" ("Wren", "Wren and Ash", "Wren Halloway") names this character. */
function names(who: string | undefined, c: Pick<Entity, 'name'>) {
  if (!who) return false
  const full = c.name.trim().toLowerCase()
  const first = [full.split(/\s+/)[0], firstName(full)]
  return who
    .toLowerCase()
    .split(/,|&|\band\b/)
    .map((w) => w.trim())
    .some((w) => w === full || first.includes(w))
}

/**
 * "My story" on Me: a character's story so far, from what players already get. The sessions they
 * were at (played sessions; a session with nobody marked counts the whole party), the awards and
 * lines that name them, and what people say of them (fame). Folded, so Me stays short.
 */
export function MyStory({ c, sessions, worldId, fame }: { c: Entity; sessions: Session[]; worldId: string; fame?: ReactNode }) {
  // Players' copies don't say when a session was marked played: a recap, a date gone by, or a moment
  // noted from it says so there (the same rule the server uses for the date, P0-6).
  const played = sessions.filter((s) => (isPlayed(s) || !!s.highlights?.length) && (!s.present?.length || s.present.includes(c.id)))
  const awards = played.flatMap((s) => (s.highlights ?? []).filter((h) => h.kind === 'award' && names(h.who, c)).map((h) => ({ s, h })))
  const quotes = played.flatMap((s) => (s.highlights ?? []).filter((h) => h.kind === 'quote' && names(h.who, c)).map((h) => ({ s, h })))
  if (!played.length && !fame) return null
  const first = firstName(c.name)
  return (
    <details className="my-story">
      <summary>
        <Ico as={BookBookmark} /> {first}’s story{played.length ? `: ${played.length} session${played.length === 1 ? '' : 's'}` : ''}
        {awards.length ? `, ${awards.length} award${awards.length === 1 ? '' : 's'}` : ''} <Help topic="myStory" />
      </summary>
      {fame && <div className="small my-story-fame">{fame}</div>}
      {awards.length > 0 && (
        <ul className="room-list small my-story-awards">
          {awards.map(({ s, h }) => (
            <li key={h.id}>
              🏆 {h.text} <span className="muted">(#{s.number})</span>
            </li>
          ))}
        </ul>
      )}
      {quotes.length > 0 && (
        <ul className="room-list small my-story-quotes">
          {quotes.map(({ s, h }) => (
            <li key={h.id}>
              “{h.text}” <span className="muted">(#{s.number})</span>
            </li>
          ))}
        </ul>
      )}
      {played.length > 0 && (
        <ol className="room-list small my-story-sessions" reversed>
          {[...played].reverse().map((s) => (
            <li key={s.id}>
              <Link to={`${worldPath(worldId)}/s/${s.id}`}>
                #{s.number} {s.title}
              </Link>
              {s.playedAt && <span className="muted"> · {showDayOf(s.playedAt)}</span>}
            </li>
          ))}
        </ol>
      )}
    </details>
  )
}
