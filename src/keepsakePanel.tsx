import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { BookBookmark, Eye } from '@phosphor-icons/react'
import { db, type Campaign, type Entity, type World } from './db'
import { ShowToPlayers } from './EndSession'
import { isPlayed } from './sessions'
import { Help } from './help'
import { Ico } from './icons'
import { worldPath } from './paths'
import { SecretNamesWarning } from './SecretNamesWarning'
import { TextArea } from './stretch'
import { saving, SavedMark } from './undo'
import { giveKeepsake, givenIsCurrent, saveKeepsakeDraft, takeKeepsakeBack } from './keepsake'

/**
 * The keepsake on a finished campaign's page (src/keepsake.ts). The GM writes an epilogue for each
 * character and some closing words, opens the book to look at or print, and gives it to players.
 * Players get a link once it's given.
 */
export function KeepsakePanel({ world, campaign, party, isGM }: { world: World; campaign: Campaign; party: Entity[]; isGM: boolean }) {
  const draft = world.gmScreen?.keepsakes?.[campaign.id]
  const book = `${worldPath(world.id)}/print/k/${campaign.id}`
  if (!isGM) {
    if (!campaign.keepsake) return null
    return (
      <section className="card keepsake-card">
        <h2>
          <Ico as={BookBookmark} /> The keepsake <Help topic="keepsake" />
        </h2>
        <p>Your GM made a book of the whole campaign: every session, the best lines, the awards and how each character’s story ends.</p>
        <Link className="button primary" to={book}>
          <Ico as={BookBookmark} /> Open the keepsake
        </Link>
      </section>
    )
  }
  if (campaign.status !== 'finished' && !campaign.keepsake && !draft) return null
  const current = givenIsCurrent(campaign.keepsake, draft)
  return (
    <section className="card keepsake-card" id="keepsake">
      <div className="plan-head">
        <h2>
          <Ico as={BookBookmark} /> The keepsake <Help topic="keepsake" />
        </h2>
        <SavedMark />
      </div>
      <p className="muted small">
        A book of the whole campaign for everyone who played, to read in the app or print and save as a PDF: the campaign by the numbers, the story so far, every session’s recap and highlights, the awards, and the party, each with an epilogue you write here.
      </p>
      {party.length > 0 && (
        <div className="keepsake-epilogues">
          <h3>Epilogues</h3>
          {party.map((pc) => (
            <Words
              key={pc.id}
              label={pc.name}
              value={draft?.epilogues[pc.id] ?? campaign.keepsake?.epilogues[pc.id] ?? ''}
              placeholder={`What became of ${pc.name}`}
              onSave={(v) => saveKeepsakeDraft(world.id, campaign.id, (w) => ({ ...w, epilogues: { ...w.epilogues, [pc.id]: v } }))}
            />
          ))}
        </div>
      )}
      <Words
        label="Closing words"
        value={draft?.closing ?? campaign.keepsake?.closing ?? ''}
        placeholder="A few words from you to the table, at the end of the book"
        onSave={(v) => saveKeepsakeDraft(world.id, campaign.id, (w) => ({ ...w, closing: v }))}
      />
      <SecretNamesWarning worldId={world.id} texts={[...Object.values(draft?.epilogues ?? {}), draft?.closing]} />
      {campaign.visibility !== 'gm' && <LeftOut world={world} campaign={campaign} />}
      <div className="row wrap">
        <Link className="button" to={book}>
          <Ico as={BookBookmark} /> Open the keepsake
        </Link>
        {campaign.visibility === 'gm' ? (
          <span className="muted small">This campaign is GM only, so players can’t have its keepsake.</span>
        ) : !campaign.keepsake ? (
          <button className="primary" onClick={() => void giveKeepsake(campaign, draft)}>
            Give it to players
          </button>
        ) : (
          <>
            {!current && (
              <button className="primary" onClick={() => void giveKeepsake(campaign, draft)}>
                Give players your new words
              </button>
            )}
            <button className="ghost small" onClick={() => void takeKeepsakeBack(campaign)}>
              Take it back
            </button>
          </>
        )}
      </div>
      {campaign.keepsake && (
        <p className="muted small">
          Players have it since {new Date(campaign.keepsake.at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}
          {current ? '.' : ', without the words you changed since.'}
        </p>
      )}
    </section>
  )
}

/**
 * Played sessions still GM only: the book leaves them out, so it says so here, with the same reveal as on
 * the session's own page (CAMPAIGN-17). Names in the recap that players don't have are named first.
 */
function LeftOut({ world, campaign }: { world: World; campaign: Campaign }) {
  const [openId, setOpenId] = useState('')
  const sessions = useLiveQuery(() => db.sessions.where({ campaignId: campaign.id }).toArray(), [campaign.id])
  const entities = useLiveQuery(() => db.entities.where({ worldId: world.id }).toArray(), [world.id])
  const out = (sessions ?? []).filter((s) => s.visibility !== 'players' && isPlayed(s)).sort((a, b) => a.number - b.number)
  if (!out.length || !entities) return null
  return (
    <ul className="keepsake-left-out">
      {out.map((s) => (
        <li key={s.id}>
          <span>
            <Link to={`${worldPath(world.id)}/s/${s.id}`}>Session {s.number}</Link> is still GM only, so it isn’t in the book.
          </span>
          {openId === s.id ? (
            <>
              <SecretNamesWarning worldId={world.id} texts={[s.title, s.recap, ...(s.highlights ?? []).flatMap((h) => [h.text, h.who])]} />
              <ShowToPlayers session={s} campaign={campaign} entities={entities} startOpen onNotYet={() => setOpenId('')} />
            </>
          ) : (
            <button type="button" className="small" onClick={() => setOpenId(s.id)}>
              <Ico as={Eye} /> Reveal it…
            </button>
          )}
        </li>
      ))}
    </ul>
  )
}

/** One box of the GM's words: saved as you type, GM only until given. */
function Words({ label, value, placeholder, onSave }: { label: string; value: string; placeholder: string; onSave: (v: string) => Promise<unknown> }) {
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <div className="keepsake-words">
      <span className="small" aria-hidden="true">
        {label}
      </span>
      <TextArea
        box={`keepsake-${label}`}
        aria-label={label === 'Closing words' ? label : `Epilogue: ${label}`}
        rows={3}
        value={draft ?? value}
        placeholder={placeholder}
        onFocus={() => setDraft((d) => d ?? value)}
        onBlur={() => setDraft(null)}
        onChange={(e) => {
          const v = e.target.value
          setDraft(v)
          saving(onSave(v), () => setDraft((d) => d ?? v))
        }}
      />
    </div>
  )
}
