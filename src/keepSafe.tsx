import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { ShieldWarning } from '@phosphor-icons/react'
import { backupStore } from './backup'
import { BackupButton, useBackupDue } from './BackupReminder'
import { db, type World } from './db'
import { exampleOf } from './example/load'
import { Help } from './help'
import { Ico } from './icons'
import { worldPath } from './paths'
import { inApp } from './saveFile'
import { useSyncSignedOut } from './cloud/auth'

/**
 * Keeping work safe from the first day (SAFETY-3, the owner's answer 20a). A world kept only on this
 * device, with no backup downloaded from here and no cloud sync, says so on its Desk from the start:
 * where it lives, that a browser can clear it (an iPhone's Safari after a week unused), and the two
 * ways to keep it (a backup file, or an account). “Later” puts it off until the world has grown by
 * ten pages or three days have gone by, once; after that the Desk's ordinary backup reminder takes
 * over. Nothing is said once a backup has been downloaded on this device or the world syncs, and
 * nothing in the examples (they can be opened again as new). Remembered on this device only
 * (localStorage `atlas.keepSafe.<world id>`).
 */

const DAY = 24 * 60 * 60_000

interface Later {
  /** When Later was pressed, how many pages the world had then, and how many times. */
  at: number
  pages: number
  times: number
}

const laterKey = (worldId: string) => `atlas.keepSafe.${worldId}`

function readLater(worldId: string): Later | undefined {
  try {
    const v = JSON.parse(localStorage.getItem(laterKey(worldId)) ?? 'null')
    return v && typeof v.at === 'number' ? v : undefined
  } catch {
    return undefined
  }
}

/** An iPhone or iPad's browser (not the app from the store), which can clear a site's data after a week unused. */
export function isIPhone() {
  if (typeof navigator === 'undefined' || inApp()) return false
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
}

/** Safari on a Mac, as a website (not added to the Dock): it follows the same one-week rule (DATASAFE-10). */
export function isMacSafari() {
  if (typeof navigator === 'undefined' || inApp() || isIPhone()) return false
  const ua = navigator.userAgent
  if (!/Macintosh/.test(ua) || !/Safari\//.test(ua) || /Chrome|Chromium|CriOS|Edg|OPR|Firefox|FxiOS/.test(ua)) return false
  return !window.matchMedia?.('(display-mode: standalone)').matches
}

/** Whether to say it now: never put off, or put off once and since then ten pages more or three days on. */
export function keepSafeDue(later: Later | undefined, pages: number, now: number) {
  if (!later) return true
  if (later.times >= 2) return false
  return now - later.at >= 3 * DAY || pages >= later.pages + 10
}

export function KeepItSafe({ world }: { world: World }) {
  const pages = useLiveQuery(() => db.entities.where({ worldId: world.id }).filter((e) => !e.template).count(), [world.id])
  const [later, setLater] = useState(() => readLater(world.id))
  const [backedUp, setBackedUp] = useState(() => backupStore.read(world.id, 'last') > 0)
  const [now] = useState(() => Date.now())
  // The Desk's own reminder, when it is due, says the same: one of the two is enough.
  const ordinary = useBackupDue(world)
  // Sync is on, and nobody is signed in on this device (DATASAFE-2): the card that otherwise stays away for a synced world says so.
  const signedOut = useSyncSignedOut(world)
  const example = !!exampleOf(world) || !!world.sample
  if (signedOut)
    return (
      <section className="card keep-safe" aria-label="This world isn’t syncing">
        <p>
          <Ico as={ShieldWarning} /> <strong>This world isn’t syncing.</strong> Sync is on for it, but you’re signed out on this device, so your changes stay
          here and aren’t reaching the cloud. They go up once you sign in.
        </p>
        <span className="row wrap">
          <Link className="button small" to={`${worldPath(world.id)}/settings?tab=players`}>
            Sign in
          </Link>
        </span>
      </section>
    )
  if (pages === undefined || backedUp || world.shared || world.cloud?.enabled || example || ordinary.due) return null
  if (!keepSafeDue(later, pages, now)) return null
  const putOff = () => {
    const next = { at: Date.now(), pages, times: (later?.times ?? 0) + 1 }
    try {
      localStorage.setItem(laterKey(world.id), JSON.stringify(next))
    } catch {
      // Not remembered: it asks again next time.
    }
    setLater(next)
  }
  const where = inApp() ? 'in this app, on this device' : 'in this browser, on this device'
  return (
    <section className="card keep-safe" aria-label="Keep this world safe">
      <p>
        <Ico as={ShieldWarning} />{' '}
        <strong>{later && pages >= 10 ? `${pages} pages so far, kept only ${where}.` : `This world is kept only ${where}.`}</strong>{' '}
        {isIPhone()
          ? 'Safari on an iPhone or iPad can clear a site’s data after about a week without a visit, and a lost or reset device takes it too.'
          : isMacSafari()
            ? 'Safari can clear a site’s data after about a week without a visit, and a lost or reset computer takes it too.'
            : 'If the browser’s data is cleared, or the device is lost, it goes with it.'}{' '}
        Keep it safe with a backup file now and then, or sign in and turn on cloud sync. <Help topic="keepSafe" />
      </p>
      <span className="row wrap">
        <BackupButton worldId={world.id} className="primary small" label="Download a backup" onDone={() => setBackedUp(true)} />
        <Link className="button small" to={`${worldPath(world.id)}/settings?tab=players`}>
          Cloud sync
        </Link>
        <button className="small ghost" onClick={putOff}>
          Later
        </button>
      </span>
    </section>
  )
}

/** A world's book on the shelf: when it was made and last changed (its own record or its newest page). */
export function useLastChanged(world: World) {
  return useLiveQuery(async () => {
    let last = world.updatedAt
    await db.entities.where({ worldId: world.id }).each((e) => {
      if (e.updatedAt > last) last = e.updatedAt
    })
    return last
  }, [world.id, world.updatedAt])
}

const shortDay = (at: number, now = Date.now()) => {
  const d = new Date(at)
  const today = new Date(now)
  if (d.toDateString() === today.toDateString()) return 'today'
  if (d.toDateString() === new Date(now - DAY).toDateString()) return 'yesterday'
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(d.getFullYear() === today.getFullYear() ? {} : { year: 'numeric' }) })
}

/** “Made 3 Dec · changed today”. */
export function bookDates(made: number, changed?: number) {
  return `Made ${shortDay(made)}${changed && shortDay(changed) !== shortDay(made) ? ` · changed ${shortDay(changed)}` : ''}`
}
