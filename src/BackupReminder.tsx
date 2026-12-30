import { useLiveQuery } from 'dexie-react-hooks'
import { Ico } from './icons'
import { DownloadSimple } from '@phosphor-icons/react'
import { useState } from 'react'
import { backupStore, exportWorld, recordingsOnlyHere, recordingsSize } from './backup'
import { db, type World } from './db'
import { formatBytes } from './hooks'
import { Help } from './help'
import { toast } from './undo'
import { inApp } from './saveFile'
import { useSyncSignedOut } from './cloud/auth'
import { ownWords } from './errorWords'

/**
 * A nudge on the Desk to download a backup now and then. A world kept only on this device is
 * one lost phone or cleared browser away from gone, so it asks every two weeks; with cloud sync on,
 * once a month. "Later" waits a week.
 */

const DAY = 24 * 60 * 60_000

/** True the first time a backup is downloaded on this device (then remembered). */
function firstBackup() {
  try {
    if (localStorage.getItem('codex.backup.told')) return false
    localStorage.setItem('codex.backup.told', '1')
  } catch {
    // Storage blocked: say it every time.
  }
  return true
}

/**
 * Whether a backup is due, the words for it, and Later (which waits a week). The Desk shows it as a
 * line in "Needs you"; nothing is due for a world of fewer than five pages or a player's copy.
 */
export function useBackupDue(world: World) {
  const pages = useLiveQuery(() => db.entities.where({ worldId: world.id }).count(), [world.id]) ?? 0
  const [now] = useState(() => Date.now())
  const [hidden, setHidden] = useState(false)
  const signedOut = useSyncSignedOut(world)
  const last = backupStore.read(world.id, 'last')
  const every = (world.cloud?.enabled ? 30 : 14) * DAY
  const since = last || world.createdAt
  const due = !hidden && !world.shared && pages >= 5 && now - since >= every && now >= backupStore.read(world.id, 'snooze')
  return {
    due,
    text: last ? `Your last backup was ${Math.round((now - last) / DAY)} days ago` : 'Nothing backed up from this device yet',
    why: signedOut
      ? 'Sync is on for this world, but you’re signed out on this device, so nothing new is reaching the cloud. Keep a file of your own.'
      : world.cloud?.enabled
        ? 'Sync keeps a copy in the cloud, but a file of your own is the safest.'
        : 'It only lives on this device, so keep a copy somewhere safe.',
    done: () => setHidden(true),
    later: () => {
      backupStore.write(world.id, 'snooze', Date.now() + 7 * DAY)
      setHidden(true)
    },
  }
}

/**
 * Whether session recordings exist only on this device (in no backup from here, not in the cloud),
 * for a line in the Desk's "Needs you". Recordings stay on the device that made them, so losing
 * that device loses the audio. "Later" waits a week.
 */
export function useRecordingsOnlyHere(world: World) {
  const found = useLiveQuery(() => recordingsOnlyHere(world.id), [world.id])
  const [hidden, setHidden] = useState(false)
  const [now] = useState(() => Date.now())
  const show = !!found && found.count > 0 && !hidden && !world.shared && now >= backupStore.read(world.id, 'audioSnooze')
  return {
    show,
    count: found?.count ?? 0,
    bytes: found?.bytes ?? 0,
    done: () => setHidden(true),
    later: () => {
      backupStore.write(world.id, 'audioSnooze', Date.now() + 7 * DAY)
      setHidden(true)
    },
  }
}

/**
 * Downloads a backup of the world, saying how far it has got (a world with recordings can take a while) and what went wrong if it fails.
 * Recording audio is left out unless ticked, since it can be many times bigger than everything else.
 */
export function BackupButton({
  worldId,
  className,
  label = 'Download backup',
  onDone,
  recordings = false,
}: {
  worldId: string
  className?: string
  label?: string
  onDone?: () => void
  /** Start with "Include session recordings" ticked. */
  recordings?: boolean
}) {
  const [progress, setProgress] = useState<string>()
  const [error, setError] = useState('')
  const [withAudio, setWithAudio] = useState(recordings)
  const audioBytes = useLiveQuery(() => recordingsSize(worldId), [worldId]) ?? 0
  const run = async () => {
    setError('')
    setProgress('Preparing…')
    try {
      const saved = await exportWorld(worldId, (done, total) => setProgress(total > 1 ? `Preparing… ${done} of ${total} files` : 'Preparing…'), { recordings: withAudio })
      // Closed the desktop or phone app's save box without saving.
      if (!saved) return
      // The browser can't tell the app whether the file really landed (a cancelled save, a phone
      // that ignores downloads), so the first time it asks the GM to look. The app saved it where the GM chose.
      toast(inApp() ? 'Backup saved.' : firstBackup() ? 'Backup downloaded. Check it’s in your Downloads (or Files) folder.' : 'Backup downloaded.')
      onDone?.()
    } catch (e) {
      console.warn('The backup failed', e)
      setError(ownWords(e) ? e.message : 'The backup couldn’t be made. If this device is short of space, free some up, then try again.')
    } finally {
      setProgress(undefined)
    }
  }
  return (
    <>
      {/* Never a form's own button: Enter in “type its name to delete” must not download a backup (FIRSTRUN-20). */}
      <button type="button" className={className} disabled={!!progress} onClick={run}>
        {progress ?? (
          <>
            <Ico as={DownloadSimple} /> {label}
          </>
        )}
      </button>
      {audioBytes > 0 && (
        <label className="row small">
          <input type="checkbox" checked={withAudio} disabled={!!progress} onChange={(e) => setWithAudio(e.target.checked)} />
          Include session recordings ({formatBytes(audioBytes)}) <Help topic="backupRecordings" />
        </label>
      )}
      {error && <span className="error small" role="alert">{error}</span>}
    </>
  )
}
