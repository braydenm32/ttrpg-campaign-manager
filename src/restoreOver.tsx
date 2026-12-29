import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useNavigate } from 'react-router-dom'
import { db, deleteWorld, type World } from './db'
import { nameBeforeRestoring, type BackupOf, type RestoreAs } from './backup'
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
 * Every restore makes a world with a new id, so which world here a backup is of is remembered too
 * (`atlas.restores`, a list of what came in and what it stands for): the same file, picked again, asks
 * about the world in use now, never the copy kept “(before restoring)” (FIRSTRUN-3). A backup of a
 * world this device has never seen, made on another one, is matched by its name.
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

/** What came in from a backup: world `to` was made from a backup of `from`, or took the place of `from`. */
interface Came {
  from: string
  to: string
  over?: boolean
}
const CAME = 'atlas.restores'
const CAME_MOST = 300

function cameIn(): Came[] {
  try {
    const list = JSON.parse(localStorage.getItem(CAME) ?? '[]')
    return Array.isArray(list) ? list.filter((c) => typeof c?.from === 'string' && typeof c?.to === 'string') : []
  } catch {
    return []
  }
}

/** Remembers which world a backup became, so the next restore of the same world asks about that one. */
export function rememberRestore(made: { id: string; of?: string; over?: { id: string } }) {
  const more: Came[] = []
  if (made.of) more.push({ from: made.of, to: made.id, ...(made.over ? { over: true } : {}) })
  if (made.over && made.over.id !== made.of) more.push({ from: made.over.id, to: made.id, over: true })
  try {
    localStorage.setItem(CAME, JSON.stringify([...cameIn(), ...more].slice(-CAME_MOST)))
  } catch {
    // Not remembered: the next restore asks by name.
  }
}

/**
 * The world on this device a backup is of: the one that took its place last, else the world itself,
 * else the last copy brought in from it. A copy that has been deleted counts for nothing, so after
 * “Go back to the old one” it is the old one again.
 */
export function worldNow(id: string, here: Set<string>, came: Came[], seen = new Set<string>()): string | undefined {
  if (seen.has(id)) return undefined
  seen.add(id)
  const next = (over: boolean) => {
    for (const c of [...came].reverse()) {
      if (c.from !== id || !!c.over !== over) continue
      const found = worldNow(c.to, here, came, seen)
      if (found) return found
    }
    return undefined
  }
  return next(true) ?? (here.has(id) ? id : next(false))
}

/**
 * The question before a backup comes in (`decide` for importWorld). A backup of a world that isn't on
 * this device (nor one of its name) comes in as a new world without a word.
 */
export async function askHowToRestore(of: BackupOf): Promise<RestoreAs | null> {
  const worlds = await db.worlds.orderBy('updatedAt').reverse().toArray()
  const known = of.worldId ? worldNow(of.worldId, new Set(worlds.map((w) => w.id)), cameIn()) : undefined
  const called = String(of.name ?? '').trim().toLowerCase()
  const here = worlds.find((w) => w.id === known) ?? (called ? worlds.find((w) => !w.shared && !w.example && w.name.trim().toLowerCase() === called) : undefined)
  if (!here) return 'both'
  const name = `“${here.name}”`
  // Only the copy kept from an earlier restore is left: the backup gets the name back, and the copy keeps its own.
  const plain = nameBeforeRestoring(here.name)
  const is = known ? <>is of {name}, which is still on this device.</> : <>is of a world called {name}, and a world of that name is on this device.</>
  const made = dayOf(of.exportedAt)
  const canOver = !here.shared && !here.cloud?.enabled
  const answer = await askFirst({
    title: canOver ? `Put it back over ${name}, or keep both?` : `Keep both copies of ${name}?`,
    note: canOver ? (
      <>
        This backup{made ? ` from ${made}` : ''} {is}
        <br />
        <strong>Put it back over</strong>: the backup takes the name “{plain}”, and the world as it is now is kept beside it, {plain === here.name ? 'renamed ' : ''}“{plain} (before restoring)”, until you
          delete it or go back to it from the Desk. <strong>Keep both</strong>: the backup comes in as a second world.
      </>
    ) : (
      <>
        This backup{made ? ` from ${made}` : ''} {is}
        <br />
        {here.shared ? 'It is a world you joined, so' : 'It is synced to your account, so its players, invite links and cloud copy belong to it, and'} a backup can’t be
          put back over it. The backup comes in as a second world beside it.
      </>
    ),
    confirm: canOver ? 'Put it back over' : 'Keep both',
    others: canOver ? [{ label: 'Keep both', value: 'both' }] : undefined,
  })
  if (answer === 'ok') return canOver ? { over: here.id } : 'both'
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
