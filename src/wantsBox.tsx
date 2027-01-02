import { useState } from 'react'
import { Target } from '@phosphor-icons/react'
import type { Entity, Hook, Session, World } from './db'
import { Help } from './help'
import { Ico } from './icons'
import { SecretNamesWarning } from './SecretNamesWarning'
import { toast } from './undo'
import { hooksOf, newHook, putBackHook, changeHooks, sessionsSince, type PlacedHook } from './wants'
import { setMyHooks } from './cloud/players'
import { useCharacterOwners } from './players/owners'
import { errorText } from './errorWords'
import { firstName } from './firstName'

/**
 * “Wants and hooks” on a player character's page (sums in src/wants.ts). The GM writes what the
 * character is after, afraid of or tied to, ticks one off when it comes to a head, and ticks
 * “Players know” for the ones the table may read (those go out with the page; the rest stay in the
 * GM's own gmScreen). Players read the ones they know.
 */
export function WantsBox({ entity, world, isGM, sessions }: { entity: Entity; world: World; isGM: boolean; sessions: Session[] }) {
  const list = hooksOf(entity, world, { secrets: isGM })
  const [text, setText] = useState('')
  const [known, setKnown] = useState(false)
  if (entity.template) return null
  if (!isGM) return <PlayerWants entity={entity} world={world} />
  const change = (next: (now: PlacedHook[]) => PlacedHook[]) => changeHooks(entity, next)
  const edit = (id: string, patch: Partial<PlacedHook>) => change((now) => now.map((h) => (h.id === id ? { ...h, ...patch } : h)))
  const add = async () => {
    if (!text.trim()) return
    const made = newHook(text, known)
    setText('')
    await change((now) => [...now, made])
  }
  return (
    <div className="side-box wants-box">
      <h3>
        <Ico as={Target} /> Wants and hooks <Help topic="wants" />
      </h3>
      {list.length === 0 && <p className="muted small">What is {firstName(entity.name)} after, afraid of or tied to? The prep helper builds sessions around these.</p>}
      <ul className="wants-list">
        {list.map((h) => {
          const waited = h.done ? 0 : sessionsSince(h, sessions, entity.campaignId)
          return (
            <li key={h.id} className={h.done ? 'done' : ''}>
              <label className="inline-check" title="It came to a head in play">
                <input type="checkbox" checked={!!h.done} onChange={(e) => void edit(h.id, { done: e.target.checked || undefined })} aria-label={`Done: ${h.text}`} />
              </label>
              <span className="wants-text">
                {h.text}
                {waited >= 2 && <span className="muted small"> · untouched for {waited} sessions</span>}
              </span>
              <span className="row wants-tools">
                <label className="small inline-check" title="Players can read this one on the character’s page">
                  <input type="checkbox" checked={h.known} onChange={(e) => void edit(h.id, { known: e.target.checked })} /> Players know
                </label>
                <button
                  className="ghost small"
                  aria-label={`Remove “${h.text}”`}
                  title="Remove"
                  onClick={async () => {
                    await change((now) => now.filter((x) => x.id !== h.id))
                    toast(`Removed “${h.text}”.`, () => putBackHook(entity.id, h))
                  }}
                >
                  ×
                </button>
              </span>
            </li>
          )
        })}
      </ul>
      <SecretNamesWarning worldId={entity.worldId} texts={list.filter((h) => h.known).map((h) => h.text)} show={entity.visibility === 'players' || !!entity.revealedTo?.length} />
      <form
        className="row wrap wants-add"
        onSubmit={(e) => {
          e.preventDefault()
          void add()
        }}
      >
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. Find her brother before the cult does" aria-label="A new want or hook" maxLength={300} />
        <label className="small inline-check" title="Players can read this one on the character’s page">
          <input type="checkbox" checked={known} onChange={(e) => setKnown(e.target.checked)} /> Players know
        </label>
        <button className="small" disabled={!text.trim()}>
          Add
        </button>
      </form>
    </div>
  )
}

/**
 * A player's view: the wants and hooks they know. The player of this character can also tick one off,
 * take one away or add their own (set_my_hooks on the server; the GM's private ones are never touched).
 */
function PlayerWants({ entity, world }: { entity: Entity; world: World }) {
  const { owners, memberOf } = useCharacterOwners(world)
  const owner = owners.get(entity.id)
  const mine = !!memberOf && !!owner?.mine && !owner.pending
  const list = entity.hooks ?? []
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  if (!list.length && !mine) return null
  const change = async (next: Hook[]) => {
    if (!memberOf) return false
    setBusy(true)
    setError('')
    try {
      await setMyHooks(memberOf, entity, next)
      return true
    } catch (e) {
      setError(errorText('Couldn’t save that. Try again in a moment.', e, 'No connection, so that wasn’t saved. Try again in a moment.'))
      return false
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="side-box wants-box">
      <h3>
        <Ico as={Target} /> Wants and hooks <Help topic={mine ? 'wantsMine' : 'wantsPlayer'} />
      </h3>
      {!list.length && <p className="muted small">What is {firstName(entity.name)} after, afraid of or tied to? Write it here and your GM can build sessions around it.</p>}
      <ul className="wants-list">
        {list.map((h) => (
          <li key={h.id} className={h.done ? 'done' : ''}>
            {mine ? (
              <label className="inline-check" title="It came to a head in play">
                <input
                  type="checkbox"
                  disabled={busy}
                  checked={!!h.done}
                  onChange={(e) => void change(list.map((x) => (x.id === h.id ? { ...x, done: e.target.checked || undefined } : x)))}
                  aria-label={`Done: ${h.text}`}
                />
              </label>
            ) : (
              h.done && <span className="muted small">Done: </span>
            )}
            <span className="wants-text">{h.text}</span>
            {mine && (
              <button className="ghost small" disabled={busy} aria-label={`Remove “${h.text}”`} title="Remove" onClick={() => void change(list.filter((x) => x.id !== h.id))}>
                ×
              </button>
            )}
          </li>
        ))}
      </ul>
      {mine && (
        <form
          className="row wrap wants-add"
          onSubmit={async (e) => {
            e.preventDefault()
            const line = text.trim()
            if (!line) return
            const { known: _k, ...h } = newHook(line, true)
            if (await change([...list, h])) setText('')
          }}
        >
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. Pay back the smuggler who saved me" aria-label="A new want or hook" maxLength={300} />
          <button className="small" disabled={busy || !text.trim()}>
            Add
          </button>
        </form>
      )}
      {error && <p className="error small" role="alert">{error}</p>}
    </div>
  )
}
