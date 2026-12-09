import { useState } from 'react'
import { Target } from '@phosphor-icons/react'
import type { Entity, Session, World } from './db'
import { Help } from './help'
import { Ico } from './icons'
import { SecretNamesWarning } from './SecretNamesWarning'
import { toast } from './undo'
import { hooksOf, newHook, putBackHook, saveHooks, sessionsSince, type PlacedHook } from './wants'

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
  if (!isGM) {
    // Players read the ones they know (a GM-only one never reaches their copy).
    if (!list.length) return null
    return (
      <div className="side-box wants-box">
        <h3>
          <Ico as={Target} /> Wants and hooks <Help topic="wantsPlayer" />
        </h3>
        <ul className="wants-list">
          {list.map((h) => (
            <li key={h.id} className={h.done ? 'done' : ''}>
              {h.done && <span className="muted small">Done: </span>}
              {h.text}
            </li>
          ))}
        </ul>
      </div>
    )
  }
  const change = (next: PlacedHook[]) => saveHooks(entity, next)
  const edit = (id: string, patch: Partial<PlacedHook>) => change(list.map((h) => (h.id === id ? { ...h, ...patch } : h)))
  const add = async () => {
    if (!text.trim()) return
    const next = [...list, newHook(text, known)]
    setText('')
    await change(next)
  }
  return (
    <div className="side-box wants-box">
      <h3>
        <Ico as={Target} /> Wants and hooks <Help topic="wants" />
      </h3>
      {list.length === 0 && <p className="muted small">What is {entity.name.split(/\s+/)[0]} after, afraid of or tied to? The prep helper builds sessions around these.</p>}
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
                <label className="small inline-check" title="Players can read this one on the character's page">
                  <input type="checkbox" checked={h.known} onChange={(e) => void edit(h.id, { known: e.target.checked })} /> Players know
                </label>
                <button
                  className="ghost small"
                  aria-label={`Remove “${h.text}”`}
                  title="Remove"
                  onClick={async () => {
                    await change(list.filter((x) => x.id !== h.id))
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
        <label className="small inline-check" title="Players can read this one on the character's page">
          <input type="checkbox" checked={known} onChange={(e) => setKnown(e.target.checked)} /> Players know
        </label>
        <button className="small" disabled={!text.trim()}>
          Add
        </button>
      </form>
    </div>
  )
}
