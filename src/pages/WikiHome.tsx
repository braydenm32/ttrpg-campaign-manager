import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Link } from 'react-router-dom'
import { Empty } from '../components'
import { db, ENTITY_LABELS, ENTITY_TYPES, type World } from '../db'
import { WorldCover } from '../WorldCover'
import { useStoryPages, useVisibleEntities } from '../hooks'
import { Markdown } from '../Markdown'
import { searchWorld, useSearchable } from '../search'
import { plainLinks, showDay, titleOf } from '../text'
import { useCampaigns, useWorldSessions } from '../threads'
import { Ico, TypeIcon } from '../icons'
import { Graph, Hourglass, MapTrifold, PenNib, Signpost } from '@phosphor-icons/react'
import { pagePath, typePath, worldPath } from '../paths'
import { countByType, useVisibleMaps } from '../counts'
import { HelpTipsToggle } from '../help'
import { OwnLook } from '../lookPicker'
import { startPage } from '../startHere'
import { isStory } from '../story'
import { RoomWelcome, WelcomeAgain } from '../players/roomWelcome'
import { ReportButton } from '../report'

/**
 * The front page of a world opened from a public wiki link: a tidy read-only wiki of everything the
 * GM has revealed to the whole table, for people outside the group. Secrets never reach it: the
 * server sends only what every player may see.
 */
export default function WikiHome({ world }: { world: World }) {
  const worldId = world.id
  const entities = useVisibleEntities(worldId)
  const sessions = useWorldSessions(worldId)
  const campaigns = useCampaigns(worldId)
  const maps = useVisibleMaps(worldId)
  const [query, setQuery] = useState('')
  const searchable = useSearchable(worldId)
  const results = searchWorld(query, { worldId, world, ...searchable })
  const recaps = [...sessions].filter((s) => s.recap.trim()).sort((a, b) => b.date.localeCompare(a.date) || b.number - a.number)
  const counts = countByType(entities, world)
  // Custom pages with no custom type of their own are "Other pages", after the built-in types.
  const types = [...ENTITY_TYPES.filter((t) => t !== 'custom'), 'custom' as const].map((t) => [t, counts.get(t === 'custom' ? 'other' : t) ?? 0] as const).filter(([, n]) => n)
  const custom = (world.customTypes ?? []).map((c) => [c, counts.get(`custom:${c.id}`) ?? 0] as const).filter(([, n]) => n)
  // The owner's pick for readers to open first (src/startHere.tsx): a page this reader has, or there is none.
  const start = startPage(entities)
  // Stories, and who is tied to whom (the owner's 3.2b), once there is one to read.
  const stories = (useStoryPages(worldId) ?? []).filter(isStory).length
  const ids = new Set(entities.map((e) => e.id))
  const ties = entities.reduce((n, e) => n + (e.relations ?? []).filter((r) => ids.has(r.to)).length, 0)
  const recent = [...entities].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 6)
  // A world with no game in it (no campaign, or its game tools hidden) is read as a setting: no sessions, no GM, no players.
  // (Until the campaigns have been counted it goes by the switch alone, so a game's wiki never flashes the other face.)
  const campaignCount = useLiveQuery(() => db.campaigns.where({ worldId }).count(), [worldId])
  const setting = !!world.hideGame || (campaignCount === 0 && sessions.length === 0)

  return (
    <div className="page wiki-home more-screen">
      <WorldCover world={world} help={setting ? 'wikiSetting' : 'wiki'}>
        <span className="world-cover-meta">Public wiki · read only</span>
      </WorldCover>
      {/* A first word for a reader, once per world on this device (18d). */}
      <RoomWelcome worldId={worldId} worldName={world.name} reader />

      <input className="search" type="search" aria-label="Search this world" placeholder="Search this world…" value={query} onChange={(e) => setQuery(e.target.value)} />
      {query.trim() && (
        <ul className="entity-list">
          {results.map((h) => (
            <li key={h.key}>
              <Link to={h.to}>
                {h.icon} {h.title}
              </Link>
              {h.snippet && <span className="muted"> · {h.snippet}</span>}
            </li>
          ))}
          {results.length === 0 && <li className="muted">Nothing matches.</li>}
        </ul>
      )}

      {start && !query.trim() && (
        <Link className="wiki-card wiki-start" to={pagePath(worldId, start.id)}>
          <span className="wiki-card-icon"><Ico as={Signpost} /></span>
          <span>
            <span className="muted small">Start reading here</span>
            <strong>{start.name}</strong>
            {start.summary && <span className="small">{plainLinks(start.summary)}</span>}
          </span>
        </Link>
      )}

      <section>
        <h2>Browse</h2>
        {types.length + custom.length + stories === 0 ? (
          <Empty>{setting ? 'Nothing here is public yet. Check back later.' : 'Nothing has been revealed yet. Check back after the next session.'}</Empty>
        ) : (
          <div className="wiki-cards">
            {types.map(([t, n]) => (
              <Link key={t} className="wiki-card" to={`${typePath(worldId, t)}`}>
                <span className="wiki-card-icon"><TypeIcon type={t} /></span>
                <strong>{setting && t === 'npc' ? 'People' : ENTITY_LABELS[t].many}</strong>
                <span className="muted small">{n}</span>
              </Link>
            ))}
            {custom.map(([c, n]) => (
              <Link key={c.id} className="wiki-card" to={`${typePath(worldId, 'custom', c.id)}`}>
                <span className="wiki-card-icon"><TypeIcon type="custom" custom={c} /></span>
                <strong>{c.many}</strong>
                <span className="muted small">{n}</span>
              </Link>
            ))}
            {maps.length > 0 && (
              <Link className="wiki-card" to={`${worldPath(worldId)}/maps`}>
                <span className="wiki-card-icon"><Ico as={MapTrifold} /></span>
                <strong>Maps</strong>
                <span className="muted small">{maps.length}</span>
              </Link>
            )}
            <Link className="wiki-card" to={`${worldPath(worldId)}/timeline`}>
              <span className="wiki-card-icon"><Ico as={Hourglass} /></span>
              <strong>Timeline</strong>
            </Link>
            {ties > 0 && (
              <Link className="wiki-card" to={`${worldPath(worldId)}/web`}>
                <span className="wiki-card-icon"><Ico as={Graph} /></span>
                <strong>Relationships</strong>
                <span className="muted small">{ties}</span>
              </Link>
            )}
            {stories > 0 && (
              <Link className="wiki-card" to={`${worldPath(worldId)}/stories`}>
                <span className="wiki-card-icon"><Ico as={PenNib} /></span>
                <strong>Stories</strong>
                <span className="muted small">{stories}</span>
              </Link>
            )}
          </div>
        )}
      </section>

      <div className={setting ? undefined : 'two-col'}>
        {!setting && (
        <section>
          <h2>The story so far</h2>
          {recaps.length === 0 ? (
            <Empty>No session recaps yet.</Empty>
          ) : (
            recaps.slice(0, 3).map((s) => (
              <article key={s.id} className="wiki-recap">
                <h3>
                  <Link to={`${worldPath(worldId)}/s/${s.id}`}>
                    #{s.number} {titleOf(s)}
                  </Link>{' '}
                  <span className="muted small">
                    {campaigns.find((c) => c.id === s.campaignId)?.name}
                    {s.date && ` · ${showDay(s.date)}`}
                  </span>
                </h3>
                <Markdown text={s.recap.length > 600 ? `${s.recap.slice(0, 600)}…` : s.recap} entities={entities} worldId={worldId} showSecrets={false} />
              </article>
            ))
          )}
        </section>
        )}
        <section>
          <h2>Recently added</h2>
          {recent.length === 0 && <Empty>{setting ? 'Nothing here yet. Pages appear as they are made public.' : 'Nothing here yet. Pages appear as the GM reveals them.'}</Empty>}
          <ul className="entity-list">
            {recent.map((e) => (
              <li key={e.id}>
                <Link to={`${pagePath(worldId, e.id)}`}>
                  <TypeIcon type={e.type} /> {e.name}
                </Link>
                {e.summary && <span className="muted"> · {plainLinks(e.summary)}</span>}
              </li>
            ))}
          </ul>
        </section>
      </div>
      <OwnLook world={world} />
      <p className="muted small wiki-footer">
        Made with the Warded Atlas. <WelcomeAgain worldId={worldId} label="How to read this world" />
      </p>
      {/* (not for the owner looking as a reader: there is nobody to report their own world to) */}
      {world.shared && <p className="small wiki-footer report-links">
        <ReportButton className="link" about={{ kind: 'world', world }}>
          Report this world
        </ReportButton>
        <ReportButton className="link" about={{ kind: 'problem' }}>
          Report a problem
        </ReportButton>
      </p>}
      {/* A phone's reader has no More tab when there's nothing else to open (18h): the tips switch lives here. */}
      <div className="phone-only more-tips">
        <HelpTipsToggle />
      </div>
    </div>
  )
}
