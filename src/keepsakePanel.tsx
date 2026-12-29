import { useState } from 'react'
import { Link } from 'react-router-dom'
import { BookBookmark } from '@phosphor-icons/react'
import type { Campaign, Entity, World } from './db'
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
