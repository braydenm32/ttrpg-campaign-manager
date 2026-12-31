import { MusicNotes, Stop } from '@phosphor-icons/react'
import { Ico } from '../icons'
import { errorText } from '../errorWords'
import { warnUntilClosed } from '../undo'
import { soundsOf, stopPlaying, usePlaying } from './player'

/**
 * “♪ The river · Stop” (SESSION-26, MAPSPLAY-18): one press for quiet, wherever the GM is while music plays.
 * On the playing bar, and at the head of Tonight and Every panel beside Record. Nothing when it is quiet.
 * It stops everything playing, one shot sounds too. (Loaded on demand by the playing bar: the player isn't in the first page.)
 */
export default function MusicStop({ className = '' }: { className?: string }) {
  const sounds = soundsOf(usePlaying())
  if (!sounds.length) return null
  const names = sounds.map((s) => s.name).join(', ')
  return (
    <button
      type="button"
      className={`music-stop ${className}`}
      title={`Playing: ${names}. Press to stop.`}
      aria-label={`Stop the music: ${names}`}
      onClick={() => void stopPlaying().catch((e: Error) => warnUntilClosed(errorText('The music couldn’t be stopped from here. Stop it in Syrinscape’s own player.', e)))}
    >
      <Ico as={MusicNotes} className="music-stop-note" />
      <span className="music-stop-name">{sounds.length > 1 ? `${sounds.length} sounds` : sounds[0].name}</span>
      <span className="music-stop-word">
        <Ico as={Stop} /> Stop
      </span>
    </button>
  )
}
