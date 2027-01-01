import { useLiveQuery } from 'dexie-react-hooks'
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { cloudErrorMessage } from '../cloud/client'
import {
  answerCharacterRequest,
  listMyApprovalNotes,
  listMyCharacterRequests,
  requestCharacter,
  requestPortrait,
  uploadPortrait,
  withdrawCharacterRequest,
  type CharacterRequest,
  type CharacterSheet,
} from '../cloud/players'
import { schedule } from '../cloud/sync'
import { Modal } from '../components'
import { toast } from '../undo'
import { useInbox } from '../Sidebar'
import { turnDownCharacterLater } from './inboxActions'
import { blankEntity, db, type Entity, type World } from '../db'
import { Help } from '../help'
import { useVisibleEntities } from '../hooks'
import { useCampaigns } from '../threads'
import { Ico } from '../icons'
import { MaskHappy, Plus, UserCirclePlus, UserSquare } from '@phosphor-icons/react'
import { pagePath } from '../paths'
import { TextArea } from '../stretch'
import { useSoftWords } from '../softWords'
import { SoftWordsNote } from '../softWordsUi'

/**
 * Players making their own characters. A player writes one up and sends it; the GM reads it,
 * then approves it (the app makes the character's page, revealed and already theirs) or turns it
 * down with a note.
 */

const STARTER_FIELDS = ['Ancestry', 'Class', 'Level']
const EXAMPLES: Record<string, string> = { Ancestry: 'e.g. Half-elf', Class: 'e.g. Ranger', Level: 'e.g. 1' }

/** ":::for" secrets match a character's full name or first name (public.viewer_names): the words a name answers to. */
const nameKeys = (n: string) => [n.trim().toLowerCase(), n.trim().split(/\s+/)[0].toLowerCase()].filter(Boolean)

/**
 * The world's other player characters sharing a full name or first name with this name: secret
 * passages written for them would reach this character's player too (and the other way round).
 */
export function nameClashes(name: string, pages: Entity[], self?: string) {
  const mine = nameKeys(name)
  return pages.filter((e) => e.type === 'pc' && !e.template && e.id !== self && nameKeys(e.name).some((k) => mine.includes(k)))
}

/** The warning, wherever a character gets a player or a new name: a new character, a claim to approve, a rename. */
export function NameClashNotice({ clashes, player, inline }: { clashes: Pick<Entity, 'id' | 'name'>[]; player?: string; inline?: boolean }) {
  if (!clashes.length) return null
  const Tag = inline ? 'span' : 'p'
  return (
    <Tag className="notice small name-clash">
      Shares a name with {clashes.map((e) => e.name).join(', ')}. Secret passages written for {clashes.length > 1 ? 'those characters' : 'that character'} would reach{' '}
      {player ?? 'this character’s player'} too, so you may want to give one of them a different name. <Help topic="newCharacterName" />
    </Tag>
  )
}

/** For the GM, by a player's request to play a character: the same warning, against the world's other player characters. */
export function ClaimNameClash({ worldId, entityId, player, inline }: { worldId: string; entityId: string; player: string; inline?: boolean }) {
  const clashes =
    useLiveQuery(async () => {
      const pcs = await db.entities.where({ worldId }).filter((e) => e.type === 'pc' && !e.template).toArray()
      const me = pcs.find((e) => e.id === entityId)
      return me ? nameClashes(me.name, pcs, me.id) : []
    }, [worldId, entityId]) ?? []
  return <NameClashNotice clashes={clashes} player={player} inline={inline} />
}

/** A link the page can show a picture by, for as long as the picture is in use. */
function useObjectUrl(blob: Blob | undefined) {
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!blob) return setUrl(undefined)
    const u = URL.createObjectURL(blob)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [blob])
  return url
}

/** For the GM: the picture that came with a player's new character, fetched from the world's files. */
function RequestPicture({ worldId, file, name }: { worldId: string; file: string; name: string }) {
  const [blob, setBlob] = useState<Blob>()
  useEffect(() => {
    let live = true
    requestPortrait(worldId, file).then((b) => live && setBlob(b))
    return () => {
      live = false
    }
  }, [worldId, file])
  const url = useObjectUrl(blob)
  return url ? <img src={url} alt={`Picture of ${name}`} className="portrait-preview" /> : null
}

/** For a player: the form to write up a new character. */
export function NewCharacterForm({ cloudId, onClose, onSent }: { cloudId: string; onClose: () => void; onSent: () => void }) {
  const [sheet, setSheet] = useState<CharacterSheet>({ name: '', summary: '', fields: STARTER_FIELDS.map((key) => ({ key, value: '' })), playerBody: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [picture, setPicture] = useState<File>()
  // The picture once it is up, so sending again (after a refusal) doesn't upload it again.
  const [uploaded, setUploaded] = useState<{ file: File; name: string }>()
  const preview = useObjectUrl(picture)
  const set = (patch: Partial<CharacterSheet>) => setSheet((s) => ({ ...s, ...patch }))
  const setField = (i: number, patch: Partial<CharacterSheet['fields'][number]>) => set({ fields: sheet.fields.map((f, j) => (j === i ? { ...f, ...patch } : f)) })
  return (
    <Modal title="A new character" onClose={onClose}>
      <form
        className="form new-character"
        onSubmit={async (e) => {
          e.preventDefault()
          setBusy(true)
          setError('')
          try {
            // The picture goes up first, under a name only this player can use; the request then names it.
            let portrait = picture && uploaded?.file === picture ? uploaded.name : undefined
            if (picture && !portrait) {
              portrait = await uploadPortrait(cloudId, picture)
              setUploaded({ file: picture, name: portrait })
            }
            await requestCharacter(cloudId, { ...sheet, fields: sheet.fields.filter((f) => f.key.trim() || f.value.trim()), ...(portrait ? { portrait } : {}) })
            onSent()
            onClose()
          } catch (err) {
            setError(cloudErrorMessage(err))
          } finally {
            setBusy(false)
          }
        }}
      >
        <p className="muted small">
          Write up who you’d like to play. Your GM reads it and either makes it your character or gets back to you. <Help topic="newCharacter" />
        </p>
        <label>
          Name
          <input value={sheet.name} onChange={(e) => set({ name: e.target.value })} maxLength={120} required autoFocus />
        </label>
        <label>
          In one line
          <input value={sheet.summary} onChange={(e) => set({ summary: e.target.value })} maxLength={300} placeholder="e.g. A disgraced temple guard looking for her brother" />
        </label>
        <div className="label">Details</div>
        {sheet.fields.map((f, i) => (
          <div key={i} className="row field-row">
            <input value={f.key} onChange={(e) => setField(i, { key: e.target.value })} placeholder="e.g. Class" maxLength={60} aria-label="Detail" />
            <input value={f.value} onChange={(e) => setField(i, { value: e.target.value })} placeholder={EXAMPLES[f.key] ?? ''} maxLength={300} aria-label="Value" />
            <button type="button" className="ghost small" aria-label="Remove" onClick={() => set({ fields: sheet.fields.filter((_, j) => j !== i) })}>
              ✕
            </button>
          </div>
        ))}
        <button type="button" className="ghost small" onClick={() => set({ fields: [...sheet.fields, { key: '', value: '' }] })} disabled={sheet.fields.length >= 30}>
          <Ico as={Plus} /> Add a detail
        </button>
        <div className="portrait-pick new-character-picture">
          {preview && <img src={preview} alt={`Picture of ${sheet.name || 'your character'}`} className="portrait-preview" />}
          <label className="button small">
            <Ico as={UserSquare} /> {picture ? 'Another picture' : 'Add a picture'}
            <input type="file" className="sr-only" accept="image/png,image/jpeg,image/webp,image/gif" aria-label="Picture of your new character" onChange={(e) => (setPicture(e.target.files?.[0] ?? picture), (e.target.value = ''))} />
          </label>
          {picture && (
            <button type="button" className="ghost small" onClick={() => setPicture(undefined)}>
              No picture
            </button>
          )}
          <Help topic="newCharacterPicture" />
        </div>
        <label>
          About them
          <TextArea rows={6} value={sheet.playerBody} onChange={(e) => set({ playerBody: e.target.value })} maxLength={20000} placeholder="Where they come from, what they want, who they’ve left behind…" />
        </label>
        {error && <p className="error small" role="alert">{error}</p>}
        <div className="row">
          <button className="primary" disabled={busy || !sheet.name.trim()}>
            {busy ? 'Sending…' : 'Send to my GM'}
          </button>
          <button type="button" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Modal>
  )
}

/** For a player: "make a new character", plus any they've sent that are waiting or were turned down. */
export function MyNewCharacters({ world, compact }: { world: World; compact?: boolean }) {
  const cloudId = world.shared?.memberOf
  const [requests, setRequests] = useState<CharacterRequest[]>([])
  const [open, setOpen] = useState(false)
  const load = useCallback(async () => {
    if (!cloudId) return
    try {
      setRequests(await listMyCharacterRequests(cloudId))
    } catch {
      // Offline: nothing to show for now.
    }
  }, [cloudId])
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load()
    // A request answered elsewhere shows when the world next refreshes.
  }, [load, world.shared?.fetchedAt])
  if (!cloudId) return null
  return (
    <div className="my-new-characters">
      {requests.map((r) => (
        <div key={r.id} className={`small new-character-status ${r.status}`}>
          {r.status === 'pending' ? (
            <>
              <Ico as={MaskHappy} /> <b>{r.sheet.name}</b> is waiting for your GM.
            </>
          ) : (
            <>
              Your GM turned down <b>{r.sheet.name}</b>
              {r.gmNote ? `: “${r.gmNote}”` : '.'}
            </>
          )}{' '}
          <button
            className="link small"
            onClick={async () => {
              const gone = await withdrawCharacterRequest(r.id).then(
                () => true,
                () => false,
              )
              load()
              // A waiting one can be sent again with Undo; a turned-down one is only being cleared away.
              if (gone && r.status === 'pending')
                toast(`${r.sheet.name} taken back.`, () =>
                  requestCharacter(cloudId, r.sheet).then(load, () => toast('Couldn’t send it again. Check your connection.')),
                )
            }}
          >
            {r.status === 'pending' ? 'Take it back' : 'Clear'}
          </button>
        </div>
      ))}
      <button className={compact ? 'link small' : 'small'} onClick={() => setOpen(true)}>
        <Ico as={UserCirclePlus} /> Make a new character
      </button>
      {open && <NewCharacterForm cloudId={cloudId} onClose={() => setOpen(false)} onSent={load} />}
    </div>
  )
}

/** Approval notes this player has read ("Got it"), by request id, kept on this device. */
const READ_NOTES_KEY = 'atlas.readApprovalNotes'
function readNotes(): string[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(READ_NOTES_KEY) ?? '[]')
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

/**
 * For a player: the note their GM wrote when approving a character they sent ("Welcome aboard!").
 * It stays at the top of Now and Me until they tap "Got it" (remembered on this device).
 */
export function ApprovedCharacterNotes({ world }: { world: World }) {
  const cloudId = world.shared?.memberOf
  const me = world.shared?.me
  const [notes, setNotes] = useState<CharacterRequest[]>([])
  const [read, setRead] = useState(readNotes)
  useEffect(() => {
    if (!cloudId || !me) return
    let live = true
    listMyApprovalNotes(cloudId, me).then(
      (list) => live && setNotes(list),
      () => {
        // Offline or signed out: nothing to show for now.
      },
    )
    return () => {
      live = false
    }
    // An approval arrives with the world's next refresh.
  }, [cloudId, me, world.shared?.fetchedAt])
  const unread = notes.filter((r) => r.gmNote.trim() && !read.includes(r.id))
  if (!cloudId || !unread.length) return null
  const gotIt = (id: string) => {
    const next = [...readNotes().filter((x) => x !== id), id].slice(-200)
    setRead(next)
    try {
      localStorage.setItem(READ_NOTES_KEY, JSON.stringify(next))
    } catch {
      // Storage blocked: the note comes back next time the app opens.
    }
  }
  return (
    <>
      {unread.map((r) => (
        <section key={r.id} className="card room-card approved-note" role="status">
          <p>
            <Ico as={MaskHappy} /> Your GM approved <b>{r.sheet.name}</b>: “{r.gmNote.trim()}”
          </p>
          <div className="row">
            <button className="small" onClick={() => gotIt(r.id)}>
              Got it
            </button>
          </div>
        </section>
      ))}
    </>
  )
}

/** For the GM: new characters players have sent, with a look at each and Approve or Turn down. (On the Desk and in the Inbox they're listed already.) */
export function NewCharacterRequestsBanner({ world }: { world: World }) {
  const inbox = useInbox()
  const [open, setOpen] = useState<CharacterRequest>()
  if (!inbox.requests.length && !open) return null
  return (
    <div className="player-banner claim-requests">
      {inbox.requests.map((r, i) => (
        <div key={r.id} className="row wrap">
          <span>
            <Ico as={UserCirclePlus} /> <strong>{inbox.nameOf(r.userId)}</strong> sent you a new character: <b>{r.sheet.name}</b>. {i === 0 && <Help topic="newCharacterGm" />}
          </span>
          <button className="primary small" onClick={() => setOpen(r)}>
            Read it
          </button>
        </div>
      ))}
      {open && <ReviewCharacter world={world} request={open} player={inbox.nameOf(open.userId)} onClose={() => setOpen(undefined)} onDone={inbox.reload} />}
    </div>
  )
}

/** A player's new character, to read and then approve (the app makes the page) or turn down with a note. */
export function ReviewCharacter({ world, request, player, onClose, onDone }: { world: World; request: CharacterRequest; player: string; onClose: () => void; onDone: () => Promise<unknown> | void }) {
  const campaigns = useCampaigns(world.id)
  const [campaignId, setCampaignId] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [made, setMade] = useState<string>()
  const s = request.sheet
  const soft = useSoftWords()
  const [name, setName] = useState(s.name.trim())
  // A new character sharing a full name or first name with another would get the passages written for them.
  const clashes = nameClashes(name, useVisibleEntities(world.id))
  const run = async (approve: boolean) => {
    setBusy(true)
    setError('')
    try {
      if (approve) {
        // A picture sent with it becomes one of the world's files on the yes (the server does that), and the page's picture.
        const page = { ...blankEntity(world.id, 'pc', name.trim() || s.name.trim()), summary: s.summary, fields: s.fields, playerBody: s.playerBody, visibility: 'players' as const, campaignId: campaignId || undefined, imageId: s.portrait || undefined }
        // The player gets the page first (an approved claim), then the page itself syncs to them.
        await answerCharacterRequest(world.id, request.id, true, note, page.id)
        await db.entities.add(page)
        schedule(200)
        setMade(page.id)
        onDone()
      } else {
        // Turning down tells the player, so it waits out its Undo.
        turnDownCharacterLater(world.id, request, note, async () => void (await onDone()))
        onClose()
      }
    } catch (e) {
      setError(cloudErrorMessage(e, { reader: 'gm' }))
    } finally {
      setBusy(false)
    }
  }
  if (made)
    return (
      <Modal title={`${name.trim() || s.name} is in`} onClose={onClose}>
        <p>
          {name.trim() || s.name} now has a page, revealed to players, and it’s {player}’s character. Add a picture, secrets or anything else on <Link to={pagePath(world.id, made)} onClick={onClose}>their page</Link>.
        </p>
        <button className="primary" onClick={onClose}>
          Done
        </button>
      </Modal>
    )
  return (
    <Modal title={`${player}’s new character`} onClose={onClose}>
      <div className="review-character">
        {s.portrait && <RequestPicture worldId={world.id} file={s.portrait} name={s.name} />}
        <h3>{soft(s.name)}</h3>
        {s.summary && <p className="lead">{soft(s.summary)}</p>}
        {s.fields.length > 0 && (
          <dl className="room-facts">
            {s.fields.map((f, i) => (
              <div key={i}>
                <dt>{soft(f.key)}</dt>
                <dd>{soft(f.value)}</dd>
              </div>
            ))}
          </dl>
        )}
        {s.playerBody && <p className="pre-wrap">{soft(s.playerBody)}</p>}
        <SoftWordsNote texts={[s.name, s.summary, s.playerBody, ...s.fields.map((f) => `${f.key} ${f.value}`)]} />
        <label className="form">
          Name on their page
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
        </label>
        <NameClashNotice clashes={clashes} player={player} />
        {campaigns.length > 1 && (
          <label className="form">
            Plays in
            <select value={campaignId} onChange={(e) => setCampaignId(e.target.value)}>
              <option value="">Any campaign</option>
              {campaigns.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="form">
          A note for {player} (optional)
          <TextArea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Welcome aboard! Or: could they be from the coast instead?" />
        </label>
        {error && <p className="error small" role="alert">{error}</p>}
        <div className="row wrap">
          <button className="primary" disabled={busy} onClick={() => run(true)}>
            ✓ Approve and make the page
          </button>
          <button disabled={busy} onClick={() => run(false)}>
            Turn down
          </button>
        </div>
      </div>
    </Modal>
  )
}
