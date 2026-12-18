import { useState } from 'react'
import { ChatCircleText, User } from '@phosphor-icons/react'
import { type Entity, type LecternState } from './db'
import { useAssetUrl, useVisibleEntities } from './hooks'
import { localIdOf, type TableSpeaker } from './cloud/table'
import { claimedCharacters } from './cloud/players'
import type { Edit } from './playing'
import { DraftText } from './components'
import { Help } from './help'
import { Ico } from './icons'
import './speaking.css'

/**
 * Who's speaking: the GM taps a face in the Lectern's "In this scene" (or the same faces in a row in
 * Show players, `SceneFaces`), and that person's portrait and name go on the table screen and players' phones, with a line they say if the GM types one.
 *
 * It lives on the Lectern (LecternState.speaking, GM-only) and reaches players only through the live
 * link, filtered by tableStateFor (speakerFor in src/cloud/table.ts): someone whose page players can
 * see goes by that page's name and picture; anyone else is a shadow under the name the GM types
 * ("the hooded woman"), so a page players haven't met is never named, linked or pictured. The name
 * typed is kept per page (LecternState.calledAs) for the next tap.
 */

/** Whether players may know this page by its own name and face: revealed to everyone, or a character a player has claimed. */
export const knownToPlayers = (e: Entity, claimed: Set<string>) => (e.visibility === 'players' && !e.template) || (e.type === 'pc' && claimed.has(e.id))

/** The face to tap in "In this scene", and the box under the row while they're speaking or being named. */
export function SpeakingFace({ e, lectern, edit, worldId, naming, onName }: { e: Entity; lectern: LecternState; edit: Edit; worldId: string; naming: boolean; /** Someone players haven't met: ask what they're called first. */ onName: () => void }) {
  const url = useAssetUrl(e.imageId)
  const speaking = lectern.speaking?.entityId === e.id
  const known = knownToPlayers(e, claimedCharacters(worldId))
  return (
    <button
      type="button"
      className={`speaking-face ${speaking ? 'on' : ''}`}
      aria-pressed={speaking || naming}
      title={speaking ? `Stop showing ${e.name} speaking` : known ? `Show ${e.name} speaking on the table screen and phones` : `Show ${e.name} speaking, as a shadow under a name you choose`}
      onClick={() => {
        if (speaking) return void edit((l) => void (l.speaking = undefined))
        if (known) return void edit((l) => void (l.speaking = { entityId: e.id, at: Date.now() }))
        onName()
      }}
    >
      {url ? <img src={url} alt="" /> : <Ico as={User} />}
      {!known && <span className="speaking-shadow-mark" aria-hidden="true" />}
    </button>
  )
}

/**
 * Under a row in "In this scene": naming someone players haven't met before they speak, or, while
 * they speak, what players see and a line for them to say.
 */
export function SpeakingBox({ e, lectern, edit, worldId, naming, onDone }: { e: Entity; lectern: LecternState; edit: Edit; worldId: string; naming: boolean; onDone: () => void }) {
  const speaking = lectern.speaking?.entityId === e.id ? lectern.speaking : undefined
  const known = knownToPlayers(e, claimedCharacters(worldId))
  const [called, setCalled] = useState(lectern.calledAs?.[e.id] ?? '')
  if (naming && !speaking)
    return (
      <form
        className="speaking-box"
        onSubmit={(ev) => {
          ev.preventDefault()
          const calledAs = called.trim().slice(0, 80)
          void edit((l) => {
            l.speaking = { entityId: e.id, at: Date.now(), calledAs }
            l.calledAs = { ...l.calledAs, [e.id]: calledAs }
          })
          onDone()
        }}
      >
        <span className="small muted">
          Players haven’t met {e.name}: they see a shadow and the name you give. <Help topic="whoSpeaking" />
        </span>
        <div className="row">
          <input autoFocus value={called} maxLength={80} onChange={(ev) => setCalled(ev.target.value)} placeholder="Someone" aria-label={`What players call ${e.name}`} />
          <button className="primary">Show</button>
          <button type="button" className="ghost" onClick={onDone}>
            Cancel
          </button>
        </div>
      </form>
    )
  if (!speaking) return null
  return (
    <div className="speaking-box on" role="status">
      <span className="small">
        <Ico as={ChatCircleText} /> On screens as <b>{known ? e.name : speaking.calledAs?.trim() || 'Someone'}</b>
        {!known && <span className="muted"> (a shadow)</span>} <Help topic="whoSpeaking" />
      </span>
      <DraftText
        value={speaking.line ?? ''}
        maxLength={400}
        placeholder="A line they say (optional, Enter to show it)"
        aria-label={`A line ${e.name} says`}
        onCommit={(v) => edit((l) => void (l.speaking && l.speaking.entityId === e.id && (l.speaking.line = v.trim() || undefined)))}
      />
      <button type="button" className="ghost small" onClick={() => edit((l) => void (l.speaking = undefined))}>
        Stop
      </button>
    </div>
  )
}

/**
 * The scene's faces in a row inside Show players (the owner's 14a), beside everything else that goes
 * on players' screens: the very same faces and box as "In this scene" (which stays as it is), so a tap
 * goes through the same code and players get exactly the same. Nothing while nobody is in the scene.
 */
export function SceneFaces({ people, lectern, edit, worldId }: { people: Entity[]; lectern: LecternState; edit: Edit; worldId: string }) {
  // Someone players haven't met, being named before they speak.
  const [naming, setNaming] = useState<string>()
  if (!people.length) return null
  // Under the row: the one being named, else the one speaking now.
  const boxed = people.find((e) => e.id === naming) ?? people.find((e) => e.id === lectern.speaking?.entityId)
  return (
    <div className="scene-faces" role="group" aria-label="Who’s speaking">
      <span className="small muted">
        Who’s speaking: tap a face <Help topic="whoSpeaking" />
      </span>
      <div className="scene-faces-row">
        {people.map((e) => (
          <span key={e.id} className="scene-face">
            <SpeakingFace e={e} lectern={lectern} edit={edit} worldId={worldId} naming={naming === e.id} onName={() => setNaming((n) => (n === e.id ? undefined : e.id))} />
            <span className="scene-face-name small" aria-hidden="true">
              {e.name}
            </span>
          </span>
        ))}
      </div>
      {boxed && <SpeakingBox key={`${boxed.id}:${naming === boxed.id ? 'naming' : 'shown'}`} e={boxed} lectern={lectern} edit={edit} worldId={worldId} naming={naming === boxed.id} onDone={() => setNaming(undefined)} />}
    </div>
  )
}

/**
 * The speaker as players see them, on the table screen (big) and above the live card in the Common
 * Room. Their portrait only when the GM's app sent a page this device has (one players may see);
 * otherwise a shadow.
 */
export function SpeakerCard({ speaker, worldId, memberOf, big }: { speaker: TableSpeaker; worldId: string; memberOf?: string; big?: boolean }) {
  const entities = useVisibleEntities(worldId)
  const localId = speaker.entityId ? localIdOf(memberOf, speaker.entityId) : undefined
  // On the table screen, a page revealed to this player alone stays a shadow (the whole table sees it).
  const page = localId ? entities.find((x) => x.id === localId && x.visibility === 'players' && !x.secretForYou) : undefined
  const url = useAssetUrl(page?.imageId)
  return (
    <div key={speaker.id} className={`speaker-card ${big ? 'big' : ''} ${url ? '' : 'shadow'}`} role="status" aria-live="polite">
      <span className="speaker-face" aria-hidden="true">
        {url ? <img src={url} alt="" /> : <Ico as={User} />}
      </span>
      <span className="speaker-words">
        <span className="speaker-name">{speaker.name}</span>
        {speaker.line && <span className="speaker-line">“{speaker.line}”</span>}
      </span>
    </div>
  )
}
