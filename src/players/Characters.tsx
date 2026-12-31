import { useLiveQuery } from 'dexie-react-hooks'
import { ClaimNameClash, MyNewCharacters } from './NewCharacters'
import { onNowTab } from './onNowTab'
import { cloudErrorMessage } from '../cloud/client'
import { Help } from '../help'
import { lazy, Suspense, useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { approveClaim, CharacterClash, claimCharacter, editMyCharacter, isMyPortrait, releaseCharacter, savePlayerNotes, setMyPortrait, sheetFields, takeOffMyPortrait, type Sheet } from '../cloud/players'
import { Modal } from '../components'
import { db, type Entity, type World } from '../db'
import { useCharacterOwners } from './owners'
import { Ico } from '../icons'
import { FileArrowUp, MaskHappy, PencilSimple, Shield, UserSquare } from '@phosphor-icons/react'
import { playerSheet } from '../sheets/apply'
import { pagePath, resolvePage, worldPath } from '../paths'
import { TextArea } from '../stretch'
import { sure } from '../review'
import { onePress } from '../onePress'

// The sheet importer (the readers for every kind of sheet) is fetched when a player opens it.
const ImportSheet = lazy(() => import('../sheets/ImportSheet').then((m) => ({ default: m.ImportSheet })))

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
      {owner?.mine && !owner.pending && memberOf && (
        <p className="muted small">
          What everyone may read goes in “About {firstName(entity.name)}” under Edit my character. Plans you’d rather keep to yourself go in{' '}
          <Link to={`${worldPath(world.id)}?tab=me`}>My notes on the Me tab</Link>.
        </p>
      )}
      {/* The box players used to write in beside "Edit my character". Its words are still shown (and a
          player can move them into their write-up), but there's no second box to write in any more. */}
      {owner?.notes?.trim() &&
        (owner.mine && memberOf && !owner.pending ? (
          <OlderNotes key={entity.id} entity={entity} cloudId={memberOf} notes={owner.notes} onMoved={reload} />
        ) : (
          <div className="player-notes">
            <div className="muted small">{owner.mine ? 'Your notes' : `${owner.name}’s notes`}</div>
            <p className="pre-wrap">{owner.notes}</p>
          </div>
        ))}

      {owner && (owner.mine || !memberOf) && (
        <button
          className="ghost small"
          disabled={busy}
          onClick={async () =>
            (await sure(
              owner.mine
                ? { title: 'Let go of this character?', note: 'Your notes on them will be removed for good.', confirm: 'Let go', danger: true }
                : { title: `Release ${entity.name} from ${owner.name}?`, note: 'Their notes will be removed for good.', confirm: 'Release', danger: true },
            )) && run(() => releaseCharacter(memberOf ?? world.id, entity.id, !!memberOf))
          }
        >
          {owner.mine ? (owner.pending ? 'Take back my request' : 'Let go of this character') : owner.pending ? 'Decline' : 'Release from this player'}
        </button>
      )}
      {error && <p className="error small" role="alert">{error}</p>}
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
                <input value={f.key} placeholder="Detail" aria-label={`Detail ${i + 1} name`} onChange={(e) => setFields(fields.map((x, j) => (j === i ? { ...x, key: e.target.value } : x)))} />
                <input value={f.value} placeholder="Value" aria-label={`Detail ${i + 1} value`} onChange={(e) => setFields(fields.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} />
                <button type="button" className="ghost" aria-label={`Remove ${f.key || `detail ${i + 1}`}`} onClick={() => setFields(fields.filter((_, j) => j !== i))}>
                  ×
                </button>
              </div>
            ))}
            <button type="button" onClick={() => setFields([...fields, { key: '', value: '' }])}>
              + Detail
            </button>
            <label>
              About {firstName(entity.name)} (your GM and the whole table read this, and so does anyone with the world’s public link, if your GM makes one)
              <TextArea rows={8} value={playerBody} onChange={(e) => setPlayerBody(e.target.value)} placeholder="Appearance, personality, backstory, what they’re after. Links like [[Page name]] work." />
            </label>
            <p className="muted small">Anything you’d rather keep to yourself goes in My notes on the Me tab: only you see those.</p>
            {error && <p className="error small" role="alert">{error}</p>}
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
        <Suspense fallback={null}>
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
        </Suspense>
      )}
    </>
  )
}

const firstName = (name: string) => name.trim().split(/\s+/)[0] || name

/**
 * Notes a player wrote in the old second box on their character ("Your notes"), which the GM and
 * the table read. A character now has one box everyone reads, “About …” in Edit my character, so
 * these words wait here until the player moves them in there (added at the end) or clears them.
 */
function OlderNotes({ entity, cloudId, notes, onMoved }: { entity: Entity; cloudId: string; notes: string; onMoved: () => unknown }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const run = async (move: boolean) => {
    setBusy(true)
    setError('')
    try {
      if (move) {
        const was: Sheet = { summary: entity.summary, fields: entity.fields, playerBody: entity.playerBody ?? '' }
        const body = [was.playerBody.trim(), notes.trim()].filter(Boolean).join('\n\n')
        await editMyCharacter(cloudId, entity.id, { ...was, playerBody: body }, was)
      }
      await savePlayerNotes(cloudId, entity.id, '')
      await onMoved()
    } catch (err) {
      setError(cloudErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="player-notes older-notes">
      <div className="muted small">
        Your notes from the old second box (your GM and the table read these) <Help topic="oneWritingBox" />
      </div>
      <p className="pre-wrap">{notes}</p>
      <div className="row wrap">
        <button className="small" disabled={busy} onClick={() => void run(true)}>
          Move into “About {firstName(entity.name)}”
        </button>
        <button className="small ghost" disabled={busy} onClick={async () => (await sure({ title: 'Clear these notes?', note: 'Nobody will see them any more, and they can’t be brought back.', confirm: 'Clear them', danger: true })) && void run(false)}>
          Clear them
        </button>
      </div>
      {error && <p className="error small" role="alert">{error}</p>}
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
 * Player box has the same button) and from the Now and Me tabs (which have the full list).
 */
export function ChooseCharacterBanner({ world }: { world: World }) {
  const [hidden, setHidden] = useState(() => choseLater(world.id))
  const { search, pathname } = useLocation()
  // The Common Room's Now and Me tabs have the same choice in the page itself, so it is said once there (JOURNEYS-30, PLAYERS-14).
  const inPage = onNowTab(world.id, pathname, search) || (pathname === worldPath(world.id) && new URLSearchParams(search).get('tab') === 'me')
  const slug = pathname.match(/\/p\/([^/]+)/)?.[1]
  const pageId = slug ? resolvePage(world.id, decodeURIComponent(slug)) : undefined
  const onCharacterPage = useLiveQuery(async () => (pageId ? (await db.entities.get(pageId))?.type === 'pc' : false), [pageId])
  if (hidden || inPage || onCharacterPage) return null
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
  const { owners, memberOf, reload } = useCharacterOwners(world)
  const pcs = useLiveQuery(() => db.entities.where({ worldId: world.id }).filter((e) => e.type === 'pc' && !e.template).toArray(), [world.id])
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  if (!memberOf || !pcs) return null
  const mine = [...owners.values()].filter((o) => o.mine)
  const asked = pcs.filter((e) => owners.get(e.id)?.mine && owners.get(e.id)?.pending)
  const waiting = asked.map((e) => e.name)
  // Picked the wrong one: the request can be taken back here, as on the character's own page.
  const takeBack = async (e: Entity) => {
    setBusy(e.id)
    setError('')
    try {
      await releaseCharacter(memberOf, e.id, true)
      await reload()
    } catch (err) {
      setError(cloudErrorMessage(err))
    } finally {
      setBusy('')
    }
  }
  if (mine.some((o) => o.pending))
    return (
      <div className={banner ? 'choose-character' : 'choose-character inline'}>
        <strong><Ico as={MaskHappy} /> Waiting for your GM</strong>
        <p className="muted small">
          You’ve asked to play {waiting.join(' and ') || 'a character'}. Your GM approves it, and then {waiting.length > 1 ? 'they’re' : 'it’s'} yours.
        </p>
        <div className="row wrap">
          {asked.map((e) => (
            <button key={e.id} className="ghost small" disabled={!!busy} onClick={() => void takeBack(e)}>
              {busy === e.id ? 'Taking it back…' : asked.length > 1 ? `Take back my request for ${e.name}` : 'Take back my request'}
            </button>
          ))}
        </div>
        {error && <p className="error small" role="alert">{error}</p>}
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
                    // Asked once, so a stray tap on a phone doesn't claim someone else's character (PLAYERS-14).
                    if (!(await sure({ title: `Play ${e.name}?`, note: 'Your GM is asked to approve it. Until they do, you can take the request back here.', confirm: `Play ${e.name.split(' ')[0]}`, cancel: 'Not this one' }))) return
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
                  {busy === e.id ? 'Claiming…' : <><Ico as={Shield} /> {e.name}</>}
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
      {error && <p className="error small" role="alert">{error}</p>}
    </div>
  )
}

/**
 * In "Edit my character": a new portrait for the character, from the player's own photos. It's
 * saved straight away (shrunk on the device first), apart from the rest of the form.
 */
function PortraitPicker({ entity, cloudId }: { entity: Entity; cloudId: string }) {
  const me = useLiveQuery(() => db.worlds.get(entity.worldId), [entity.worldId])?.shared?.me
  const [mine, setMine] = useState<string>()
  useEffect(() => {
    let live = true
    void isMyPortrait(entity.imageId, me).then((yes) => live && setMine(yes ? entity.imageId : undefined))
    return () => {
      live = false
    }
  }, [entity.imageId, me])
  const [state, setState] = useState<'' | 'sending' | 'done' | 'taking' | 'off'>('')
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
  const takeOff = () =>
    onePress(`portrait-off:${entity.id}`, async () => {
      setState('taking')
      setError('')
      try {
        await takeOffMyPortrait(cloudId, entity.id)
        setState('off')
      } catch (err) {
        setState('')
        setError(cloudErrorMessage(err))
      }
    })
  return (
    <div className="portrait-pick">
      <label className="button">
        <Ico as={UserSquare} /> {entity.imageId ? 'A new picture' : 'Add a picture'}
        <input type="file" className="sr-only" accept="image/png,image/jpeg,image/webp,image/gif" aria-label={`Picture of ${entity.name}`} onChange={(e) => (void pick(e.target.files?.[0]), (e.target.value = ''))} />
      </label>
      {mine && mine === entity.imageId && (
        <button type="button" className="ghost" disabled={state === 'taking' || state === 'sending'} onClick={() => void takeOff()}>
          {state === 'taking' ? 'Taking it off…' : 'Take it off'}
        </button>
      )}
      <Help topic="myPortrait" keep />
      {state === 'sending' && <span className="muted small"> Sending…</span>}
      {state === 'done' && <span className="small"> ✓ Your GM and the table see it now.</span>}
      {state === 'off' && <span className="small"> ✓ Taken off, and deleted from the cloud.</span>}
      {error && <p className="error small" role="alert">{error}</p>}
    </div>
  )
}
