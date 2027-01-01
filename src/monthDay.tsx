import { Link } from 'react-router-dom'
import { Confetti, DiceFive, X } from '@phosphor-icons/react'
import type { Entity, Session } from './db'
import { Ico } from './icons'
import { pagePath, worldPath } from './paths'
import { useWords } from './building'

/**
 * Under the Month's grid: everything on the day tapped, written out whole (the owner's answer 16f), so
 * a phone that cuts names to "The P…" in the grid can still read and open them. It lists only what the
 * grid was given, so players get exactly the events and sessions they can already see.
 */
export function DayList({ worldId, title, runs, evs, ses, named, spanOf, onClose, onAdd }: { worldId: string; title: string; runs: { e: Entity }[]; evs: Entity[]; ses: Session[]; named: string[]; spanOf: (e: Entity) => string; onClose: () => void; /** Makes a new event on this day (the owner only). */ onAdd?: () => void }) {
  const words = useWords()
  const none = !runs.length && !evs.length && !ses.length && !named.length
  return (
    <section className="month-day-list card" aria-label={`What’s on ${title}`}>
      <div className="row spread">
        <strong>{title}</strong>
        <button type="button" className="ghost small" onClick={onClose} aria-label="Close the day">
          <Ico as={X} />
        </button>
      </div>
      {none ? (
        <p className="muted small">Nothing on this day.</p>
      ) : (
        <ul>
          {named.map((h) => (
            <li key={`h-${h}`}>
              <Ico as={Confetti} /> {h}
            </li>
          ))}
          {ses.map((s) => (
            <li key={s.id}>
              <Link to={`${worldPath(worldId)}/s/${s.id}`}>
                <Ico as={DiceFive} /> #{s.number} {s.title}
              </Link>
            </li>
          ))}
          {evs.map((e) => (
            <li key={e.id}>
              <Link to={pagePath(worldId, e.id)}>{e.name}</Link>
              {e.visibility === 'gm' && <span className="muted small"> ({words.hidden})</span>}
            </li>
          ))}
          {runs.map(({ e }) => (
            <li key={e.id}>
              <Link to={pagePath(worldId, e.id)}>{e.name}</Link> <span className="muted small">{spanOf(e)}</span>
              {e.visibility === 'gm' && <span className="muted small"> ({words.hidden})</span>}
            </li>
          ))}
        </ul>
      )}
      {onAdd && (
        <button type="button" className="small" onClick={onAdd}>
          + New event on this day
        </button>
      )}
    </section>
  )
}
