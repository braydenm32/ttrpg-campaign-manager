import { useLiveQuery } from 'dexie-react-hooks'
import { ClaimNameClash, MyNewCharacters } from './NewCharacters'
import { cloudErrorMessage } from '../cloud/client'
import { Help } from '../help'
import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { approveClaim, CharacterClash, claimCharacter, editMyCharacter, releaseCharacter, savePlayerNotes, setMyPortrait, sheetFields, type Sheet } from '../cloud/players'
import { Modal } from '../components'
import { db, type Entity, type World } from '../db'
import { useCharacterOwners } from './owners'
import { Ico } from '../icons'
import { FileArrowUp, MaskHappy, PencilSimple, UserSquare } from '@phosphor-icons/react'
import { ImportSheet } from '../sheets/ImportSheet'
import { playerSheet } from '../sheets/apply'
import { pagePath, resolvePage, worldPath } from '../paths'
import { TextArea } from '../stretch'

/** On a player character's page: who plays them, their player's notes, and claim / let go buttons. */
export function CharacterOwnerBox({ entity, world }: { entity: Entity; world: World }) {
  const { owners, memberOf, reload } = useCharacterOwners(world)
  const owner = owners.get(entity.id)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const iHaveOne = [...owners.values()].some((o) => o.mine)

  // Nothing to show in a world that isn't shared with players.
  if (!memberOf && !world.cloud?.enabled) return null

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    setError('')
    try {
      await fn()
      await reload()
    } catch (e) {
      setError(cloudErrorMessage(e, { reader: memberOf ? 'player' : 'gm' }))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="side-box owner-box">
      <h3>
        <Ico as={MaskHappy} /> Player <Help topic="character" />
      </h3>
      {owner?.pending ? (
        <p>
          {owner.mine ? (
            <>
              <strong>You asked to play this character.</strong> Your GM will approve it soon.
            </>
          ) : (
            <>
              <strong>{owner.name}</strong> asked to play this character.
            </>
          )}
        </p>
      ) : owner ? (
        <p>
          {owner.mine ? <strong>This is your character.</strong> : <>Played by <strong>{owner.name}</strong>.</>}
        </p>
      ) : (
        <p className="muted small">{memberOf ? 'Nobody has claimed this character yet.' : 'No player has claimed this character yet.'}</p>
      )}

      {memberOf && !owner && (
        <button className="primary" disabled={busy} onClick={() => run(() => claimCharacter(memberOf, entity.id))}>
          {iHaveOne ? 'Play this character too' : 'This is my character'}
        </button>
      )}

      {owner?.pending && !memberOf && (
        <>
          <ClaimNameClash worldId={world.id} entityId={entity.id} player={owner.name} />
          <button className="primary" disabled={busy} onClick={() => run(() => approveClaim(world.id, entity.id))}>
            ✓ Approve
          </button>
        </>
      )}

      {owner?.mine && !owner.pending && memberOf && <EditMyCharacter entity={entity} cloudId={memberOf} system={world.system} />}
      {owner?.mine ? (
        // Their notes on the character wait for the GM's yes, like the sheet.
        !owner.pending && <PlayerNotes key={entity.id} worldId={entity.worldId} initial={owner.notes} onSave={(notes) => savePlayerNotes(memberOf!, entity.id, notes)} />
      ) : (
        owner?.notes && (
          <div className="player-notes">
            <div className="muted small">{owner.name}’s notes</div>
            <p className="pre-wrap">{owner.notes}</p>
          </div>
        )
      )}

      {owner && (owner.mine || !memberOf) && (
        <button
          className="ghost small"
          disabled={busy}
          onClick={() =>
            confirm(owner.mine ? 'Let go of this character? Your notes on them will be removed.' : `Release ${entity.name} from ${owner.name}? Their notes will be removed.`) &&
            run(() => releaseCharacter(memberOf ?? world.id, entity.id, !!memberOf))
          }
        >
          {owner.mine ? (owner.pending ? 'Take back my request' : 'Let go of this character') : owner.pending ? 'Decline' : 'Release from this player'}
        </button>
      )}
      {error && <p className="error small">{error}</p>}
      <MyNewCharacters world={world} compact />
    </div>
  )
}

/** The player's own editor for their character: summary, details and a write-up in their words. */
export function EditMyCharacter({ entity, cloudId, system }: { entity: Entity; cloudId: string; system: string }) {
  const [open, setOpen] = useState(false)
  const [summary, setSummary] = useState(entity.summary)
  const [fields, setFields] = useState(entity.fields)
  const [playerBody, setPlayerBody] = useState(entity.playerBody ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [importing, setImporting] = useState(false)
  // The sheet as the form opened, so only what the player changes is saved, never over the GM's change (PLAYER-3).
  const [seen, setSeen] = useState<Sheet | undefined>()
  const start = () => {
    setSeen({ summary: entity.summary, fields: entity.fields, playerBody: entity.playerBody ?? '' })
    setSummary(entity.summary)
    setFields(entity.fields.length ? entity.fields : [{ key: '', value: '' }])
    setPlayerBody(entity.playerBody ?? '')
    setError('')
    setOpen(true)
  }
  return (
    <>
      <button className="block" onClick={start}>
        <Ico as={PencilSimple} /> Edit my character
      </button>
      {open && (
        <Modal title={`Edit ${entity.name}`} onClose={() => setOpen(false)}>
          <form
            className="form"
            onSubmit={async (e) => {
              e.preventDefault()
              setBusy(true)
              setError('')
              try {
                await editMyCharacter(cloudId, entity.id, { summary, fields, playerBody }, seen)
                setOpen(false)
              } catch (err) {
                // Saving again keeps the player's version of what they changed, now they know.
                if (err instanceof CharacterClash) {
                  // What the player left alone shows the GM's version now, so saving again can't put the old one back.
                  const same = (a: Sheet['fields'], b: Sheet['fields']) => JSON.stringify(sheetFields(a)) === JSON.stringify(sheetFields(b))
                  if (seen && summary === seen.summary) setSummary(err.now.summary)
                  if (seen && playerBody === seen.playerBody) setPlayerBody(err.now.playerBody)
                  if (seen && same(fields, seen.fields)) setFields(err.now.fields.length ? err.now.fields : [{ key: '', value: '' }])
                  setSeen(err.now)
                  setError(err.message)
                } else setError(cloudErrorMessage(err))
              } finally {
                setBusy(false)
              }
            }}
          >
            <p className="muted small">
              <Help topic="editCharacter" /> Your GM sees these changes. Their own description and secrets stay as they are.
            </p>
            <button type="button" onClick={() => setImporting(true)}>
              <Ico as={FileArrowUp} /> Fill in from a character sheet
            </button>
            <PortraitPicker entity={entity} cloudId={cloudId} />
            <label>
              One-line summary
              <input value={summary} onChange={(e) => setSummary(e.target.value)} maxLength={500} placeholder="e.g. Half-elf bard with a stolen lute" />
            </label>
            <div className="label">Details (stats, class, level…)</div>
            {fields.map((f, i) => (
              <div key={i} className="row field-row">
                <input value={f.key} placeholder="Field" aria-label={`Detail ${i + 1} name`} onChange={(e) => setFields(fields.map((x, j) => (j === i ? { ...x, key: e.target.value } : x)))} />
                <input value={f.value} placeholder="Value" aria-label={`Detail ${i + 1} value`} onChange={(e) => setFields(fields.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} />
                <button type="button" className="ghost" aria-label={`Remove ${f.key || `detail ${i + 1}`}`} onClick={() => setFields(fields.filter((_, j) => j !== i))}>
                  ×
                </button>
              </div>
            ))}
            <button type="button" onClick={() => setFields([...fields, { key: '', value: '' }])}>
              + Field
            </button>
            <label>
              In your own words
              <TextArea rows={8} value={playerBody} onChange={(e) => setPlayerBody(e.target.value)} placeholder="Appearance, personality, backstory. Links like [[Page name]] work." />
            </label>
            {error && <p className="error small">{error}</p>}
            <div className="row end">
              <button type="button" onClick={() => setOpen(false)}>
                Cancel
              </button>
              <button className="primary" disabled={busy}>
                {busy ? 'Saving…' : 'Save'}
              </button>
            </div>
          </form>
        </Modal>
      )}
      {importing && (
        <ImportSheet
          worldId={entity.worldId}
          system={system}
          into={entity}
          onSheet={(sheet) => {
            const next = playerSheet({ ...entity, summary, fields, playerBody }, sheet)
            setSummary(next.summary)
            setFields(next.fields)
            setPlayerBody(next.playerBody)
          }}
          onClose={() => setImporting(false)}
        />
      )}
    </>
  )
}

function PlayerNotes({ worldId, initial, onSave }: { worldId: string; initial: string; onSave: (notes: string) => Promise<void> }) {
  const [text, setText] = useState(initial)
  const [state, setState] = useState<'' | 'saving' | 'saved' | 'error'>('')
  const save = async () => {
    if (text === initial) return
    setState('saving')
    try {
      await onSave(text)
      setState('saved')
    } catch {
      setState('error')
    }
  }
  return (
    <div>
      <label className="player-notes">
        <span className="small">Your notes (your GM and the table can read these)</span>
        <TextArea rows={6} value={text} onChange={(e) => setText(e.target.value)} onBlur={save} placeholder="Backstory, goals, what the party knows about you…" />
        <span className="muted small">
          {state === 'saving' ? 'Saving…' : state === 'saved' ? '✓ Saved' : state === 'error' ? 'Couldn’t save. Check your connection.' : 'Saves when you click away.'}
        </span>
      </label>
      <p className="muted small">
        Anything secret goes in <Link to={`${worldPath(worldId)}?tab=me`}>My notes on the Me tab</Link>: only you see those.
      </p>
    </div>
  )
}

const laterKey = (worldId: string) => `atlas-choose-later:${worldId}`
const choseLater = (worldId: string) => {
  try {
    return localStorage.getItem(laterKey(worldId)) === '1'
  } catch {
    return false
  }
}

/**
 * In a world you've joined: a one-line nudge along the top to pick your character until you have
 * one. “Later” is remembered on this device, and it stays away from a character's own page (its
 * Player box has the same button) and from the Me tab (which has the full list).
 */
export function ChooseCharacterBanner({ world }: { world: World }) {
  const [hidden, setHidden] = useState(() => choseLater(world.id))
  const { search, pathname } = useLocation()
  // The Common Room's Me tab has the same choice in the page itself.
  const onMe = pathname === worldPath(world.id) && new URLSearchParams(search).get('tab') === 'me'
  const slug = pathname.match(/\/p\/([^/]+)/)?.[1]
  const pageId = slug ? resolvePage(world.id, decodeURIComponent(slug)) : undefined
  const onCharacterPage = useLiveQuery(async () => (pageId ? (await db.entities.get(pageId))?.type === 'pc' : false), [pageId])
  if (hidden || onMe || onCharacterPage) return null
  return (
    <ChooseCharacter
      world={world}
      banner
      onLater={() => {
        try {
          localStorage.setItem(laterKey(world.id), '1')
        } catch {
          // Only until the next reload, then.
        }
        setHidden(true)
      }}
    />
  )
}

/**
 * Which character are you playing? The characters nobody has claimed yet, each a button; your GM
 * approves the claim. Shown along the top until you have one (with "Later"), and on your Me tab.
 * While a claim waits for the GM it says so instead, naming the character (also for a second
 * character asked for by someone who already plays one).
 */
export function ChooseCharacter({ world, banner, onLater }: { world: World; banner?: boolean; onLater?: () => void }) {
  const { owners, memberOf } = useCharacterOwners(world)
  const pcs = useLiveQuery(() => db.entities.where({ worldId: world.id }).filter((e) => e.type === 'pc' && !e.template).toArray(), [world.id])
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  if (!memberOf || !pcs) return null
  const mine = [...owners.values()].filter((o) => o.mine)
  const waiting = pcs.filter((e) => owners.get(e.id)?.mine && owners.get(e.id)?.pending).map((e) => e.name)
  if (mine.some((o) => o.pending))
    return (
      <div className={banner ? 'choose-character' : 'choose-character inline'}>
        <strong><Ico as={MaskHappy} /> Waiting for your GM</strong>
        <p className="muted small">
          You’ve asked to play {waiting.join(' and ') || 'a character'}. Your GM approves it, and then {waiting.length > 1 ? 'they’re' : 'it’s'} yours.
        </p>
      </div>
    )
  if (mine.length) return null
  const free = pcs.filter((e) => !owners.has(e.id))

  if (banner && free.length > 0)
    return (
      <div className="choose-character one-line">
        <strong>
          <Ico as={MaskHappy} /> Which character are you playing?
        </strong>
        <span className="row">
          <Link className="button primary small" to={`${worldPath(world.id)}?tab=me`}>
            Choose
          </Link>
          {onLater && (
            <button className="ghost small" onClick={onLater}>
              Later
            </button>
          )}
        </span>
      </div>
    )

  return (
    <div className={banner ? 'choose-character' : 'choose-character inline'}>
      <div className="row spread">
        <strong><Ico as={MaskHappy} /> Which character are you playing?</strong>
        {onLater && (
          <button className="ghost small" onClick={onLater}>
            Later
          </button>
        )}
      </div>
      {free.length === 0 ? (
        <p className="muted small">
          {pcs.length ? 'Every character here already has a player.' : 'Your GM hasn’t revealed any player characters yet.'} Ask them to add or reveal
          yours, or make a new one and send it to them.
        </p>
      ) : (
        <>
          {!banner && <p className="muted small">Pick yours. Your GM approves it, then its secrets and its sheet are yours. You can let go of it later.</p>}
          <div className="row wrap">
            {free.map((e) => (
              <span key={e.id} className="row">
                <button
                  className="primary"
                  disabled={!!busy}
                  onClick={async () => {
                    setBusy(e.id)
                    setError('')
                    try {
                      await claimCharacter(memberOf, e.id)
                    } catch (err) {
                      setError(cloudErrorMessage(err))
                    } finally {
                      setBusy('')
                    }
                  }}
                >
                  {busy === e.id ? 'Claiming…' : `🛡️ ${e.name}`}
                </button>
                <Link className="small" to={`${pagePath(world.id, e.id)}`}>
                  read
                </Link>
              </span>
            ))}
          </div>
        </>
      )}
      {!banner && <MyNewCharacters world={world} compact />}
      {error && <p className="error small">{error}</p>}
    </div>
  )
}

/**
 * In "Edit my character": a new portrait for the character, from the player's own photos. It's
 * saved straight away (shrunk on the device first), apart from the rest of the form.
 */
function PortraitPicker({ entity, cloudId }: { entity: Entity; cloudId: string }) {
  const [state, setState] = useState<'' | 'sending' | 'done'>('')
  const [error, setError] = useState('')
  const pick = async (f: File | undefined) => {
    if (!f) return
    setState('sending')
    setError('')
    try {
      await setMyPortrait(cloudId, entity.id, f)
      setState('done')
    } catch (err) {
      setState('')
      setError(cloudErrorMessage(err))
    }
  }
  return (
    <div className="portrait-pick">
      <label className="button">
        <Ico as={UserSquare} /> {entity.imageId ? 'A new picture' : 'Add a picture'}
        <input type="file" hidden accept="image/png,image/jpeg,image/webp,image/gif" aria-label={`Picture of ${entity.name}`} onChange={(e) => (void pick(e.target.files?.[0]), (e.target.value = ''))} />
      </label>
      <Help topic="myPortrait" keep />
      {state === 'sending' && <span className="muted small"> Sending…</span>}
      {state === 'done' && <span className="small"> ✓ Your GM and the table see it now.</span>}
      {error && <p className="error small">{error}</p>}
    </div>
  )
}
