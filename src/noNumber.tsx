import type { LecternState } from './db'
import { noNumberYet } from './playing'

/** How many are named before the rest are counted ("and 3 more"), so the line stays one line. */
const NAMED = 3

/**
 * A fight may start before everyone has rolled (8.1a): one line says who has no number yet, in the
 * Lectern's Initiative and in the map's Tokens panel. `loose`: the fight isn't told to players (the
 * session isn't live), so “only on their own turn” doesn't hold on the map yet; the line says that too.
 * For the GM's own screens only: it names every combatant, hidden ones as well.
 */
export function NoNumberLine({ combat, system, loose }: { combat: LecternState['combat'] | undefined; system?: string; loose?: boolean }) {
  const names = combat ? noNumberYet(combat, system) : []
  if (!names.length && !loose) return null
  const more = names.length > NAMED + 1 ? names.length - NAMED : 0
  const said = more ? names.slice(0, NAMED) : names
  return (
    <p className="small no-number-line" role="status">
      {names.length > 0 && (
        <>
          <b>No number yet:</b> {more ? `${said.join(', ')} and ${more} more` : said.length > 1 ? `${said.slice(0, -1).join(', ')} and ${said[said.length - 1]}` : said[0]}.{' '}
          <span className="muted">
            {combat?.opening ? 'The turn moves to whoever is highest as numbers come in, until you press Next.' : names.length === 1 ? 'They go last.' : 'They go last, in the order they were added.'}
          </span>
        </>
      )}
      {loose && <> Players aren’t told about this fight until you go live, so they can still move out of turn.</>}
    </p>
  )
}
