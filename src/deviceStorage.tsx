import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { HardDrives } from '@phosphor-icons/react'
import { dataIsKept } from './appUpdate'
import { Help } from './help'
import { formatBytes } from './hooks'
import { Ico } from './icons'
import { worldPath } from './paths'

interface Room {
  used?: number
  quota?: number
  kept?: boolean
}

async function readRoom(): Promise<Room> {
  let used: number | undefined
  let quota: number | undefined
  try {
    const e = await navigator.storage?.estimate?.()
    used = e?.usage
    quota = e?.quota
  } catch {
    // Not available here.
  }
  return { used, quota, kept: await dataIsKept() }
}

/**
 * "This device": how much room the app uses here and whether the browser has promised to keep it.
 * Without that promise the browser may clear it when space runs short (Safari on an iPhone after a
 * week unused), so it points to a backup.
 */
export function DeviceStorage({ worldId, backupHere = false }: { worldId: string; backupHere?: boolean }) {
  const [room, setRoom] = useState<Room>()
  // Asked again and refused: said, so the button never looks dead (FRAME-19).
  const [refused, setRefused] = useState(false)
  useEffect(() => {
    let live = true
    void readRoom().then((r) => live && setRoom(r))
    return () => {
      live = false
    }
  }, [])
  if (!room) return null
  const size = room.used !== undefined ? `Using ${formatBytes(room.used)}${room.quota ? ` of about ${formatBytes(room.quota)}` : ''}` : 'This browser doesn’t say how much room it uses'
  return (
    <div className={`device-storage ${room.kept === false ? 'notice' : ''}`}>
      <p className="small">
        <Ico as={HardDrives} /> <b>This device:</b> {size}
        {room.kept === true && ' · the browser has promised to keep it.'}
        {room.kept === false && ' · the browser hasn’t promised to keep it.'}
        {room.kept === undefined && '.'} <Help topic="deviceStorage" />
      </p>
      {room.kept === false && !backupHere && (
        // The warning itself is on Data and backups, beside the Download button, so it's said once.
        <p className="small">
          It may clear this app’s data. <Link to={`${worldPath(worldId)}/settings?tab=data`}>Data and backups</Link> says what to do.
        </p>
      )}
      {room.kept === false && backupHere && (
        <p className="small">
          It may clear this app’s data if the device runs short of space (Safari on an iPhone can after a week unused). Download a backup above to be safe
          {navigator.storage?.persist && (
            <>
              , or{' '}
              <button
                className="link"
                onClick={async () => {
                  try {
                    await navigator.storage.persist()
                  } catch {
                    // Refused or not supported: the line below says so.
                  }
                  const now = await readRoom()
                  setRoom(now)
                  setRefused(now.kept === false)
                }}
              >
                ask the browser again
              </button>
            </>
          )}
          .
          {refused && <span role="status"> The browser said no again. Installing the app usually helps; until then, a backup is what keeps your work safe.</span>}
        </p>
      )}
    </div>
  )
}
