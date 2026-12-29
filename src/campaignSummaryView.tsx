import { Children, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ChartPieSlice, Compass, Lightbulb, PencilSimple, Shield } from '@phosphor-icons/react'
import { db, type Campaign, type Entity, type Session, type World } from './db'
import { DraftText } from './components'
import { formatDate } from './calendar'
import { systemOf } from './gameSystem'
import { Help } from './help'
import { Ico } from './icons'
import { Markdown } from './Markdown'
import { pagePath, worldPath } from './paths'
import { showDay } from './text'
import { toast } from './undo'
import { ClaudeJob } from './ai/ClaudeJob'
import { ShapeChoice, StorySoFar } from './highlights'
import { gmSummaryAsk, inWords, latestPlayed, spanWords, STATUS_WORD, writtenOf, type SummaryFacts, type SummaryPart, type SummaryShape } from './campaignSummary'

/**
 * The parts of a campaign's summary (src/campaignSummary.ts), drawn for the Summary screen and its
 * print. `gm` is the version (the GM's own, or the players'); `owner` says the GM is the one looking,
 * so the players' written part (the story so far) can still be written from here. `still` draws it
 * for paper: no buttons, no boxes, links that don't open.
 */
export function SummaryBody({
  world,
  campaign,
  sessions,
  entities,
  facts,
  has,
  gm,
  owner,
  still,
}: {
  world: World
  campaign: Campaign
  sessions: Session[]
  entities: Entity[]
  facts: SummaryFacts
  has: (p: SummaryPart) => boolean
  gm: boolean
  owner: boolean
  still?: boolean
}) {
  const w = worldPath(world.id)
  const cal = world.calendar
  const g = facts.glance
  const { real, world: inWorld } = spanWords(g, cal)
  const l = facts.loose
  const looseCount = l.quests.length + l.clocks.length + (l.waiting ? l.waiting.clues.length + l.waiting.scenes.length : 0)
  const b = facts.best
  const page = (id: string, name: string) => (still ? <span>{name}</span> : <Link to={pagePath(world.id, id)}>{name}</Link>)
  return (
    <div className="summary-body">
      {has('written') &&
        (gm ? (
          <GmWritten world={world} campaign={campaign} facts={facts} entities={entities} still={still} />
        ) : still ? (
          campaign.storySoFar?.trim() && (
            <section className="summary-part">
              <h2>The story so far</h2>
              <Markdown text={campaign.storySoFar} entities={entities} worldId={world.id} showSecrets={false} stillLinks />
            </section>
          )
        ) : (
          <div className="summary-part">
            <StorySoFar world={world} campaign={campaign} sessions={sessions} entities={entities} isGM={owner} withRecaps={false} />
          </div>
        ))}

      {has('glance') && (
        <section className="summary-part summary-glance">
          <h2>At a glance</h2>
          <dl>
            <div>
              <dt>{g.sessions}</dt>
              <dd>
                {g.sessions === 1 ? 'session played' : 'sessions played'}
                {real && <span className="muted">, {real}</span>}
              </dd>
            </div>
            <div>
              <dt>{g.people}</dt>
              <dd>{g.people === 1 ? 'person met' : 'people met'}</dd>
            </div>
            <div>
              <dt>{g.places}</dt>
              <dd>{g.places === 1 ? 'place visited' : 'places visited'}</dd>
            </div>
            <div>
              <dt>{g.questsDone}</dt>
              <dd>
                {gm ? (g.questsDone === 1 ? 'quest done' : 'quests done') : g.questsDone === 1 ? 'lead done' : 'leads done'}
                <span className="muted">
                  , {g.questsOpen} still open{g.questsFailed ? `, ${g.questsFailed} failed` : ''}
                </span>
              </dd>
            </div>
            {inWorld && (
              <div className="summary-fact">
                <dt>In the world</dt>
                <dd>{inWorld}</dd>
              </div>
            )}
            {g.party.length > 0 && (
              <div className="summary-fact">
                <dt>The party</dt>
                <dd>
                  {g.party.map((p, i) => (
                    <span key={p.id}>
                      {i > 0 && (i === g.party.length - 1 ? ' and ' : ', ')}
                      {page(p.id, p.name)}
                      {p.status && p.status !== 'alive' && <span className="muted"> ({STATUS_WORD[p.status]})</span>}
                    </span>
                  ))}
                </dd>
              </div>
            )}
          </dl>
        </section>
      )}

      {has('sessions') && (
        <section className="summary-part summary-sessions">
          <h2>Session by session</h2>
          {facts.sessions.length === 0 ? (
            <p className="muted">{gm ? 'No session has been played yet.' : 'No sessions to read yet.'}</p>
          ) : (
            <ol>
              {facts.sessions.map((s) => {
                const when = [s.date ? showDay(s.date) : '', formatDate(cal, s.worldDate, false)].filter(Boolean).join(' · ')
                const title = (
                  <>
                    <span className="session-num">#{s.number}</span>{' '}
                    {s.title}
                  </>
                )
                return (
                  <li key={s.id}>
                    <div className="summary-session-head">
                      {still ? <strong>{title}</strong> : <Link to={`${w}/s/${s.id}${gm ? '?tab=notes' : ''}`}>{title}</Link>}
                      {when && <span className="muted small"> {when}</span>}
                    </div>
                    {s.line ? <p>{s.line}</p> : <p className="muted small">{gm ? 'Nothing written yet: an “In short” line in Wrap up, or a recap, shows here.' : 'No recap yet.'}</p>}
                  </li>
                )
              })}
            </ol>
          )}
        </section>
      )}

      {has('loose') && (
        <section className="summary-part summary-loose">
          <h2>{gm ? 'Loose ends' : 'Still open'}</h2>
          {looseCount === 0 ? (
            <p className="muted">Nothing left hanging.</p>
          ) : (
            <>
              {l.quests.length > 0 && (
                <>
                  <h3>{gm ? 'Quests still open' : 'Leads still open'}</h3>
                  <Capped still={still} count={l.quests.length}>
                    {l.quests.map((q) => (
                      <li key={q.id}>
                        <Ico as={Compass} /> {page(q.id, q.name)}
                        {q.active && <span className="muted"> · in play</span>}
                        {q.progress && <span className="muted"> · {q.progress}</span>}
                      </li>
                    ))}
                  </Capped>
                </>
              )}
              {l.clocks.length > 0 && (
                <>
                  <h3>Clocks still ticking</h3>
                  <Capped still={still} count={l.clocks.length}>
                    {l.clocks.map((c) => (
                      <li key={c.id}>
                        <Ico as={ChartPieSlice} /> {c.name} <span className="muted">({page(c.ownerId, c.owner)})</span> · {c.filled} of {c.segments}
                      </li>
                    ))}
                  </Capped>
                </>
              )}
              {l.waiting && (
                <>
                  <h3>Still waiting in session #{l.waiting.session}’s plan</h3>
                  <Capped still={still} count={l.waiting.clues.length + l.waiting.scenes.length}>
                    {l.waiting.clues.map((t, i) => (
                      <li key={`c${i}`}>
                        <Ico as={Lightbulb} /> Clue not found yet: {t}
                      </li>
                    ))}
                    {l.waiting.scenes.map((t, i) => (
                      <li key={`s${i}`}>Scene not played yet: {t}</li>
                    ))}
                  </Capped>
                </>
              )}
            </>
          )}
        </section>
      )}

      {has('cast') && (
        <section className="summary-part summary-cast">
          <h2>The cast</h2>
          {facts.cast.most.length === 0 && facts.cast.fates.length === 0 ? (
            <p className="muted">Nobody yet. The people and factions linked in played sessions show here.</p>
          ) : (
            <>
              {facts.cast.most.length > 0 && (
                <>
                  <h3>Seen most often</h3>
                  <ul>
                    {facts.cast.most.map((c) => (
                      <li key={c.id}>
                        {page(c.id, c.name)} <span className="muted small">· {c.sessions === 1 ? 'one session' : `${c.sessions} sessions`}</span>
                        {c.status && c.status !== 'alive' && <span className="muted small"> · {STATUS_WORD[c.status]}</span>}
                      </li>
                    ))}
                  </ul>
                </>
              )}
              {facts.cast.fates.length > 0 && (
                <>
                  <h3>Fallen, missing or captured</h3>
                  <ul>
                    {facts.cast.fates.map((f) => (
                      <li key={f.id}>
                        {page(f.id, f.name)} {STATUS_WORD[f.status]}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </>
          )}
        </section>
      )}

      {has('best') && (
        <section className="summary-part summary-best">
          <h2>The best bits</h2>
          {b.quotes.length + b.moments.length + b.awards.length === 0 ? (
            <p className="muted">No highlights yet. Moments, quotes and awards from each session’s Wrap up gather here.</p>
          ) : (
            <>
              {b.quotes.length > 0 && (
                <>
                  <h3>Quotes</h3>
                  <Capped still={still} count={b.quotes.length}>
                    {b.quotes.map((q, i) => (
                      <li key={i}>
                        “{q.text}”{q.who && <span className="muted"> {q.who}</span>} <span className="muted small">(session {q.session})</span>
                      </li>
                    ))}
                  </Capped>
                </>
              )}
              {b.moments.length > 0 && (
                <>
                  <h3>Moments</h3>
                  <Capped still={still} count={b.moments.length}>
                    {b.moments.map((m, i) => (
                      <li key={i}>
                        {m.text} <span className="muted small">(session {m.session})</span>
                      </li>
                    ))}
                  </Capped>
                </>
              )}
              {b.awards.length > 0 && (
                <>
                  <h3>Awards</h3>
                  <ul>
                    {b.awards.map(([who, list]) => (
                      <li key={who}>
                        <Ico as={Shield} /> <strong>{who}</strong>: {inWords(list.map((a) => `${a.text} (session ${a.session})`))}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </>
          )}
        </section>
      )}
    </div>
  )
}

const CAP = 8

/** A long list shows its first eight with “Show all”; on paper, all of it. */
function Capped({ count, still, children }: { count: number; still?: boolean; children: ReactNode }) {
  const [all, setAll] = useState(false)
  const items = Children.toArray(children).flat()
  const cut = !still && !all && items.length > CAP + 2
  return (
    <>
      <ul>{cut ? items.slice(0, CAP) : items}</ul>
      {cut && (
        <button type="button" className="link small" onClick={() => setAll(true)}>
          Show all {count}
        </button>
      )}
    </>
  )
}

/** Saves the GM's written summary of a campaign onto the world (GM only, never sent). */
async function saveWritten(worldId: string, campaignId: string, text: string, upTo: number | undefined) {
  await db.worlds
    .where('id')
    .equals(worldId)
    .modify((w) => {
      const all = { ...w.gmScreen?.campaignSummaries }
      if (text.trim()) all[campaignId] = { text: text.trim(), ...(upTo ? { upTo } : {}) }
      else delete all[campaignId]
      w.gmScreen = { pages: [], rolls: [], ...w.gmScreen, campaignSummaries: all }
      w.updatedAt = Date.now()
    })
}

/**
 * The GM's own written summary: read as text, Edit to change it, or have Claude write it from every
 * session played (the recaps, What happened and highlights, secrets included), whole or arc by arc.
 */
function GmWritten({ world, campaign, facts, entities, still }: { world: World; campaign: Campaign; facts: SummaryFacts; entities: Entity[]; still?: boolean }) {
  const written = writtenOf(world, campaign.id)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState<string>()
  const [shape, setShape] = useState<SummaryShape>('whole')
  const latest = latestPlayed(facts)
  const behind = !!written && !!latest && (written.upTo ?? 0) < latest
  if (still)
    return written?.text ? (
      <section className="summary-part">
        <h2>The summary</h2>
        <Markdown text={written.text} entities={entities} worldId={world.id} showSecrets stillLinks />
      </section>
    ) : null
  const save = (text: string) => saveWritten(world.id, campaign.id, text, latest)
  return (
    <section className="summary-part summary-written">
      <div className="plan-head">
        <h2>
          The summary <Help topic="summaryWritten" />
        </h2>
        {written?.text && !editing && (
          <button type="button" className="ghost small" onClick={() => setEditing(true)}>
            <Ico as={PencilSimple} /> Edit
          </button>
        )}
      </div>
      {written?.text && !editing ? (
        <Markdown text={written.text} entities={entities} worldId={world.id} showSecrets />
      ) : (
        <>
          <DraftText
            multiline
            rows={8}
            aria-label="Your summary of the campaign"
            value={written?.text ?? ''}
            placeholder="The whole campaign in your words: what happened, who mattered, what’s still hidden. Only you see this. Write it yourself, or have Claude write it from every session."
            // Typing saves at once, so the first letter must not swap the box for the text being read.
            onCommit={(v) => {
              setEditing(true)
              return save(v)
            }}
          />
          {editing && (
            <div className="row">
              <button type="button" className="small" onClick={() => setEditing(false)}>
                Done
              </button>
            </div>
          )}
        </>
      )}
      {behind && <p className="muted small">Written up to session {written?.upTo ?? '?'}; sessions have been played since.</p>}
      {facts.played.length > 0 ? (
        <ClaudeJob
          worldId={world.id}
          jobId={`summary:${campaign.id}`}
          jobTitle={`Summary of ${campaign.name}`}
          label={written?.text ? 'Rewrite it with Claude' : 'Write it with Claude'}
          build={() => gmSummaryAsk({ campaign, facts, entities, system: systemOf(world, campaign), shape })}
          priceKey={shape + facts.played.map((s) => s.id + s.recap.length + (s.happened?.length ?? 0)).join()}
          onResult={setDraft}
          extra={<ShapeChoice value={shape} onChange={setShape} />}
        />
      ) : (
        <p className="muted small">Once a session has been played, Claude can write this from your notes and recaps.</p>
      )}
      {draft !== undefined && (
        <div className="card story-draft">
          <Markdown text={draft} entities={entities} worldId={world.id} showSecrets />
          <div className="row">
            <button
              className="primary"
              onClick={async () => {
                const was = written?.text ?? ''
                await save(draft)
                setDraft(undefined)
                setEditing(false)
                if (was) toast('Your summary is the new one now.', () => saveWritten(world.id, campaign.id, was, written?.upTo))
              }}
            >
              Use this
            </button>
            <button
              className="ghost"
              onClick={() => {
                const was = draft
                setDraft(undefined)
                toast('Draft thrown away.', () => setDraft(was))
              }}
            >
              Throw away
            </button>
          </div>
        </div>
      )}
    </section>
  )
}
