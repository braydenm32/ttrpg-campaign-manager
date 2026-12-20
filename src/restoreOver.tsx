import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useNavigate } from 'react-router-dom'
import { db, deleteWorld, type World } from './db'
import { type BackupOf, type RestoreAs } from './backup'
import { askFirst } from './review'
import { Help } from './help'
import { worldPath } from './paths'
import { toast, warnUntilClosed } from './undo'

/**
 * Putting a backup back (SAFETY-12, the owner's answer 20a). A backup of a world still on the shelf
 * asks first: put it back over that world, or keep both. "Over" is the ordinary import (new ids, as
 * every restore makes) that takes the world's name, while the world as it was is renamed
 * “Name (before restoring)” and kept, never deleted, until the GM says so on the restored world's
 * Desk (the card below): delete the old one, or go back to it. A world that is shared with players or
 * synced is never put back over (its players, invite links and cloud copy belong to the old ids), so
 * for those the question only offers a second world and says why.
 *
 * What the Desk's card needs is remembered on this device only (localStorage `atlas.restored.<new world id>`).
 */

interface Restored {
  /** over: it took the place of a world, kept as `keptAs`; copy: it came in beside a world of the same name. */
  kind: 'over' | 'copy'
  /** The world as it was (over), and its name before. */
  old?: string
  oldName?: string
  keptAs?: string
  /** When the backup was made (ISO), and the name of the world it stood beside (copy). */
  from?: string
  copyOf?: string
}

const restoredKey = (worldId: string) => `atlas.restored.${worldId}`

export function noteRestored(worldId: string, r: Restored) {
  try {
    localStorage.setItem(restoredKey(worldId), JSON.stringify(r))
  } catch {
    // Not remembered: the shelf still shows both, with their dates.
  }
}

function readRestored(worldId: string): Restored | undefined {
  try {
    const r = JSON.parse(localStorage.getItem(restoredKey(worldId)) ?? 'null')
    return r && (r.kind === 'over' || r.kind === 'copy') ? r : undefined
  } catch {
    return undefined
  }
}

function forget(worldId: string) {
  try {
    localStorage.removeItem(restoredKey(worldId))
  } catch {
    // Nothing to forget.
  }
}

/** A day in words: “20 Dec 2026”. */
export const dayOf = (at: string | number) => {
  const d = new Date(at)
  return isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
}

/**
 * The question before a backup comes in (`decide` for importWorld). A backup of a world that isn't on
 * this device comes in as a new world without a word.
 */
export async function askHowToRestore(of: BackupOf): Promise<RestoreAs | null> {
  const here = of.worldId ? await db.worlds.get(of.worldId) : undefined
  if (!here) return 'both'
  const name = `“${here.name}”`
  const made = dayOf(of.exportedAt)
  const canOver = !here.shared && !here.cloud?.enabled
  const answer = await askFirst({
    title: canOver ? `Put it back over ${name}, or keep both?` : `Keep both copies of ${name}?`,
    note: canOver ? (
      <>
        This backup{made ? ` from ${made}` : ''} is of {name}, which is still on this device.
        <br />
        <strong>Put it back over</strong>: the backup takes the name {name}, and the world as it is now is kept beside it, renamed “{here.name} (before restoring)”, until you
          delete it or go back to it from the Desk. <strong>Keep both</strong>: the backup comes in as a second world.
      </>
    ) : (
      <>
        This backup{made ? ` from ${made}` : ''} is of {name}, which is still on this device.
        <br />
        {here.shared ? 'It is a world you joined, so' : 'It is synced to your account, so its players, invite links and cloud copy belong to it, and'} a backup can’t be
          put back over it. The backup comes in as a second world beside it.
      </>
    ),
    confirm: canOver ? 'Put it back over' : 'Keep both',
    others: canOver ? [{ label: 'Keep both', value: 'both' }] : undefined,
  })
  if (answer === 'ok') return canOver ? 'over' : 'both'
  return answer === 'both' ? 'both' : null
}

/**
 * On a world that came from a backup: once, what happened. Put back over a world: the world as it was
 * is still on the shelf, with “Delete the old one” and “Go back to the old one”.
 */
export function RestoredNote({ world }: { world: World }) {
  const navigate = useNavigate()
  const [r, setR] = useState(() => readRestored(world.id))
  const old = useLiveQuery(async () => (r?.old ? ((await db.worlds.get(r.old)) ?? null) : null), [r?.old])
  if (!r || old === undefined) return null
  const done = () => {
    forget(world.id)
    setR(undefined)
  }
  const from = r.from ? ` from ${dayOf(r.from)}` : ''
  if (r.kind === 'copy' || !old)
    return (
      <section className="card restored-note" aria-label="From a backup">
        <p>
          {r.kind === 'copy' ? (
            <>
              Brought in from a backup{from} as a new world. {r.copyOf ? <>Your “{r.copyOf}” is on the shelf too, unchanged.</> : null}
            </>
          ) : (
            <>Put back from a backup{from}.</>
          )}{' '}
          <Help topic="restoreBackup" />
        </p>
        <button className="small" onClick={done}>
          Got it
        </button>
      </section>
    )
  return (
    <section className="card restored-note" aria-label="Put back from a backup">
      <p>
        Put back from a backup{from}. The world as it was is still on your shelf as “{old.name}”, until you’re sure. <Help topic="restoreBackup" />
      </p>
      <span className="row wrap">
        <button
          className="small"
          onClick={async () => {
            const ok = await askFirst({
              title: `Delete “${old.name}”?`,
              note: 'The world as it was before the backup goes for good, with everything in it. This one stays as it is.',
              confirm: 'Delete it',
              danger: true,
            })
            if (ok !== 'ok') return
            // Read again: it may have changed (or gone) while the question was up.
            const now = await db.worlds.get(old.id)
            if (now && !now.shared && !now.cloud?.enabled) await deleteWorld(old.id)
            done()
            toast(`Deleted “${old.name}”. “${world.name}” is the one you keep.`)
          }}
        >
          Delete the old one
        </button>
        <button
          className="small ghost"
          onClick={async () => {
            const ok = await askFirst({
              title: 'Go back to the world as it was?',
              note: `This world, put back from the backup, is deleted, and “${old.name}” takes its name “${world.name}” again.`,
              confirm: 'Go back to it',
              danger: true,
            })
            if (ok !== 'ok') return
            const now = await db.worlds.get(old.id)
            if (!now) return done()
            // Read again: the world put back may have been shared or synced while the question was up, and players may be in it by now.
            const mine = await db.worlds.get(world.id)
            if (mine && (mine.shared || mine.cloud?.enabled)) {
              warnUntilClosed(`“${mine.name}” is shared or synced now, so it can’t be deleted from here. Stop sharing it first (World settings), or keep both worlds.`)
              return
            }
            const name = world.name
            await deleteWorld(world.id)
            await db.worlds.update(old.id, { name })
            done()
            navigate(worldPath(old.id))
            toast(`Back to “${name}” as it was before the backup.`)
          }}
        >
          Go back to the old one
        </button>
        <button className="small ghost" onClick={done} title="Keep both on the shelf and stop saying so">
          Keep both
        </button>
      </span>
    </section>
  )
}
