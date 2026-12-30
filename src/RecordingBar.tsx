import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { formatTime } from './recorder'
import { addBookmark, endRecording, recordedFor, saveAndRecordAgain, useLiveRecording, type LiveRecording } from './recordingStore'
import { Ico } from './icons'
import { BookmarkSimple } from '@phosphor-icons/react'
import { worldPath } from './paths'

/** While a session is being recorded, a slim bar on every other screen: how long, Mark this moment, and Stop. */
export function RecordingBar() {
  const live = useLiveRecording()
  const { pathname } = useLocation()
  const [now, setNow] = useState(() => Date.now())
  const [error, setError] = useState('')
  // The bookmark box, open right in the bar (not a pop-up).
  const [marking, setMarking] = useState<string>()
  useEffect(() => {
    if (!live) return
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [live])
  const sessionPath = live && `${worldPath(live.worldId)}/s/${live.sessionId}`
  if (error)
    return (
      <div className="recording-bar" role="alert">
        <span className="error small" role="alert">{error}</span>
        <button className="small" onClick={() => setError('')}>
          OK
        </button>
      </div>
    )
  if (!live || pathname === sessionPath) return null
  return (
    <div className="recording-bar" role="status">
      <span className="rec-dot" /> Recording <Link to={sessionPath!}>session #{live.sessionNumber}</Link> · {formatTime(recordedFor(live, now))}
      {marking === undefined ? (
        <button className="small" onClick={() => setMarking('')}>
          <Ico as={BookmarkSimple} /> Mark this moment
        </button>
      ) : (
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault()
            addBookmark(marking)
            setMarking(undefined)
          }}
        >
          <input autoFocus value={marking} onChange={(e) => setMarking(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setMarking(undefined)} placeholder="What happened? (a moment to come back to)" aria-label="Mark this moment" />
          <button className="small">Save</button>
          <button type="button" className="small ghost" onClick={() => setMarking(undefined)}>
            Cancel
          </button>
        </form>
      )}
      <button className="small danger" onClick={() => endRecording().catch((e) => setError((e as Error).message))}>
        ■ Stop & save
      </button>
      <RecordingSaveWarning live={live} />
      <RecordingTroubleNote live={live} onError={setError} />
    </div>
  )
}

/**
 * Said loudly the moment the sound stops or goes quiet, so a dead headset never goes unnoticed
 * for the rest of the session. What was recorded up to then is kept.
 */
export function RecordingTroubleNote({ live, onError }: { live: LiveRecording; onError: (message: string) => void }) {
  const t = live.trouble
  if (!t) return null
  const at = formatTime((t.at - live.rec.startedAt) / 1000)
  const text = {
    stopped: `The microphone stopped at ${at}, so nothing since then is recorded. Check it’s plugged in and charged, then save what was recorded and start again.`,
    mic: `The microphone stopped at ${at}: only the shared audio is being recorded now.`,
    sharing: `Sharing stopped at ${at}: only the microphone is being recorded now.`,
    muted: `The microphone went quiet at ${at} (another app may be using it, or the screen locked). Recording carries on when it’s back.`,
  }[t.kind]
  return (
    <span className="recording-trouble error small" role="alert">
      ⚠️ {text}
      {t.kind !== 'muted' && (
        <button className="small primary" onClick={() => saveAndRecordAgain().catch((e) => onError((e as Error).message || 'The recording couldn’t start again. Check the microphone, then press Record.'))}>
          Save and record again
        </button>
      )}
    </span>
  )
}

/** Shown while pieces of the recording can't be saved as it goes, so the GM knows a crash would lose them. */
export function RecordingSaveWarning({ live }: { live: LiveRecording }) {
  if (!live.unsaved) return null
  return (
    <span className="error small" role="alert">
      Not saving as it goes: this device is nearly full, so a crash now would lose the recording. Free up some space, or stop and save soon.
    </span>
  )
}
