import { useLiveQuery } from 'dexie-react-hooks'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { db, type Entity, type World } from './db'
import { useAssetUrl, useVisibleEntities } from './hooks'
import { Markdown, stripForTable } from './Markdown'
import { linkWordsOnly } from './links'
import { worldPath } from './paths'
import { asPlayersRead, partyOf } from './sessions'
import { showDay, titleOf } from './text'
import { awardsByWinner, bookSessions, givenWords, howManyNumbers, keepsakeNumbers } from './keepsake'
import { useViewMode } from './viewMode'
import './keepsake.css'

/** A highlight's or a summary's words as the whole table may read them: no GM-only passage, and a link's own words, never the page behind them. */
const plain = (text = '') => linkWordsOnly(stripForTable(text)).trim()

/**
 * The campaign keepsake as a book (/print/k/<campaign>, always as players read it): see
 * src/keepsake.ts. The GM sees their draft words as players will get them; a player sees the words
 * the GM gave, and nothing until then.
 */
export function PrintKeepsake({ world, id }: { world: World; id: string }) {
  const { isGM } = useViewMode()
  const campaign = useLiveQuery(async () => (await db.campaigns.get(id)) ?? null, [id])
  const all = useLiveQuery(() => db.sessions.where({ campaignId: id }).toArray(), [id])
  const entities = useVisibleEntities(world.id)
  if (campaign === undefined || all === undefined) return null
  if (!campaign || campaign.worldId !== world.id) return <Missing world={world}>Campaign not found. It may have been deleted.</Missing>
  if (campaign.visibility === 'gm') return <Missing world={world}>This campaign is GM only, so a keepsake for players would be empty.</Missing>
  // On a player's own copy only the words the GM gave; on the GM's, the draft as players will get it.
  const mine = !world.shared
  if (!mine && !campaign.keepsake) return <Missing world={world}>Your GM hasn’t given you the keepsake of this campaign yet.</Missing>
  const words = mine ? givenWords(world.gmScreen?.keepsakes?.[id] ?? campaign.keepsake ?? { epilogues: {} }) : campaign.keepsake!
  const sessions = bookSessions(all).map((s) => asPlayersRead(s, !mine))
  const party = partyOf(entities, id)
  const numbers = keepsakeNumbers(sessions, entities, party)
  const awards = awardsByWinner(sessions)
  const counted = howManyNumbers(numbers)
  return (
    <article className="print-book keepsake">
      <section className="print-book-title keepsake-title">
        <WorldCoverPicture world={world} />
        <p className="keepsake-kicker">A keepsake of</p>
        <h1>{campaign.name}</h1>
        <p className="print-book-author">{world.name}</p>
        {numbers.firstDay && (
          <p className="muted">
            {numbers.firstDay === numbers.lastDay ? showDay(numbers.firstDay) : `${showDay(numbers.firstDay)} to ${showDay(numbers.lastDay!)}`}
          </p>
        )}
        {party.length > 0 && <p className="keepsake-party-line">With {inWords(party.map((p) => p.name))}</p>}
        {isGM && mine && <p className="muted small no-print">This is how players will read it. {campaign.keepsake ? 'They have it.' : 'They can’t open it until you give it to them on the campaign’s page.'}</p>}
      </section>

      {/* Nothing to say leaves a part out, and one with only a few words shares the page before it (the owner's question 29, PAINT-9). */}
      {counted > 0 && (
      <section className={`print-book-chapter keepsake-numbers${counted < 4 ? ' keepsake-short' : ''}`}>
        <h2>By the numbers</h2>
        <dl>
          <Num n={numbers.sessions} one="session played" many="sessions played" />
          <Num n={numbers.people} one="person met" many="people met" />
          <Num n={numbers.places} one="place visited" many="places visited" />
          <Num n={numbers.questsDone.length} one="quest done" many="quests done" detail={inWords(numbers.questsDone)} />
          <Num n={numbers.moments} one="moment remembered" many="moments remembered" />
          <Num n={numbers.quotes} one="line quoted" many="lines quoted" />
          <Num n={numbers.awards} one="award given" many="awards given" />
          {numbers.mostSeen && <Fact label="Seen most often">{`${numbers.mostSeen.name}, in ${numbers.mostSeen.sessions} sessions`}</Fact>}
          {numbers.mostAwarded && <Fact label="Most awards">{`${plain(numbers.mostAwarded.name)}, with ${numbers.mostAwarded.awards}`}</Fact>}
          {numbers.fallen.length > 0 && <Fact label="In memory of">{inWords(numbers.fallen)}</Fact>}
        </dl>
      </section>
      )}

      {campaign.storySoFar?.trim() && (
        <section className="print-book-chapter">
          <h2>The story so far</h2>
          <Markdown text={stripForTable(campaign.storySoFar)} entities={entities} worldId={world.id} showSecrets={false} stillLinks />
        </section>
      )}

      {sessions.length > 0 && (
      <section className="print-book-chapter keepsake-sessions">
        <h2>Session by session</h2>
        {sessions.map((s) => (
          <div key={s.id} className="keepsake-session">
            <h3>
              #{s.number} {titleOf(s)}
            </h3>
            {s.date && <p className="muted small">{showDay(s.date)}</p>}
            {s.recap.trim() ? <Markdown text={stripForTable(s.recap)} entities={entities} worldId={world.id} showSecrets={false} stillLinks /> : <p className="muted">No recap.</p>}
            {!!s.highlights?.filter((h) => h.kind !== 'award').length && (
              <ul className="keepsake-highlights">
                {s.highlights
                  .filter((h) => h.kind !== 'award')
                  .map((h) => (
                    <li key={h.id} className={h.kind}>
                      {h.kind === 'quote' ? `“${plain(h.text)}”${h.who ? ` — ${plain(h.who)}` : ''}` : plain(h.text)}
                    </li>
                  ))}
              </ul>
            )}
          </div>
        ))}
      </section>
      )}

      {awards.length > 0 && (
        <section className={`print-book-chapter keepsake-awards${awards.length < 3 ? ' keepsake-short' : ''}`}>
          <h2>The awards</h2>
          {awards.map(([who, list]) => (
            <div key={who}>
              <h3>{plain(who)}</h3>
              <ul>
                {list.map((a, i) => (
                  <li key={i}>
                    {plain(a.text)} <span className="muted small">(session {a.session})</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      )}

      {party.length > 0 && (
        <section className="print-book-chapter keepsake-party">
          <h2>The party</h2>
          {party.map((pc) => (
            <PartyMember key={pc.id} pc={pc} epilogue={words.epilogues[pc.id]} entities={entities} world={world} />
          ))}
        </section>
      )}

      {words.closing && (
        <section className={`print-book-chapter keepsake-closing${words.closing.length < 300 ? ' keepsake-short' : ''}`}>
          <h2>From your GM</h2>
          <Markdown text={words.closing} entities={entities} worldId={world.id} showSecrets={false} stillLinks />
        </section>
      )}
    </article>
  )
}

function WorldCoverPicture({ world }: { world: World }) {
  const cover = useAssetUrl(world.coverId)
  return cover ? <img className="keepsake-cover" src={cover} alt="" /> : null
}

function PartyMember({ pc, epilogue, entities, world }: { pc: Entity; epilogue?: string; entities: Entity[]; world: World }) {
  const picture = useAssetUrl(pc.imageId)
  return (
    <div className="keepsake-pc">
      {picture && <img src={picture} alt={pc.name} />}
      <div>
        <h3>
          {pc.name}
          {pc.status === 'dead' && <span className="muted small"> · fallen</span>}
        </h3>
        {plain(pc.summary) && <p className="lead">{plain(pc.summary)}</p>}
        {epilogue && (
          <>
            <h4>Epilogue</h4>
            <Markdown text={epilogue} entities={entities} worldId={world.id} showSecrets={false} stillLinks />
          </>
        )}
      </div>
    </div>
  )
}

function Num({ n, one, many, detail }: { n: number; one: string; many: string; detail?: string }) {
  if (!n) return null
  return (
    <div>
      <dt>{n}</dt>
      <dd>
        {n === 1 ? one : many}
        {detail && <span className="muted">: {detail}</span>}
      </dd>
    </div>
  )
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="keepsake-fact">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  )
}

const inWords = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : (names[0] ?? ''))

function Missing({ world, children }: { world: World; children: ReactNode }) {
  return (
    <div className="print-missing">
      <p>{children}</p>
      <Link className="button" to={worldPath(world.id)}>
        Back to the world
      </Link>
    </div>
  )
}
