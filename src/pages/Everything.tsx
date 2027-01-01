import { SquaresFour } from '@phosphor-icons/react'
import { Link, useSearchParams } from 'react-router-dom'
import { CampaignFilter, useCampaignFilter } from '../campaignPages'
import { BUILDING_TYPES, ENTITY_LABELS, kindLabel, ENTITY_TYPES, LEAD_LABEL, PERSON_LABEL, readerLabel, type EntityType } from '../db'
import { ToolAsked } from '../toolAsked'
import { Help } from '../help'
import { stillReading, useVisibleEntities, useWorld } from '../hooks'
import { Ico, TypeIcon } from '../icons'
import { countByType, pagesIn } from '../counts'
import { useViewMode } from '../viewMode'
import { useWords } from '../building'
import { pagePath, typePath } from '../paths'
import { SeenMark } from '../reveal'
import { Empty, Skeleton } from '../components'
import { hasTag } from '../tagLinks'
import { NewPages } from '../newPages'

/**
 * Everything: every kind of page in the world, with how many there are, including the GM's own
 * types. It's the last tab of the Atlas (players: The World), for the kinds without a tab of their
 * own (items, events, your own types…). Players see only kinds they have pages of. The search box
 * finds pages of any kind by name (it's kept in the address, so Back comes back to it).
 */
export default function Everything() {
  const { worldId, world } = useWorld()
  const { isGM } = useViewMode()
  const words = useWords()
  const every = useVisibleEntities(worldId)
  // A reader of a world with no game reads People, as on their list and their front page (WORLDBUILDING-28).
  // Whoever isn't the GM reads People, as their menu says, never NPCs (WORLDBUILDING-28, PLAYERS-17).
  // The GM narrowed to one campaign (the Campaign box): its pages and the shared world's.
  const camp = useCampaignFilter(worldId)
  const entities = stillReading(every) ? every : camp.pick(every)
  const [params, setParams] = useSearchParams()
  const query = params.get('q') ?? ''
  // A tag clicked anywhere opens here with every page of any kind that has it (PAGES-5).
  const tag = params.get('tag')?.trim() ?? ''
  // What the last import brought in, together (the owner's own world only: src/newPages.tsx).
  const fresh = params.get('new') === '1' && isGM && !!world && !world.shared
  const counts = countByType(entities, world)
  const n = (key: string) => counts.get(key) ?? 0
  // How many of each kind players can read, for the GM.
  const seen = (key: string) => pagesIn(entities, world, key).filter((e) => e.visibility === 'players').length
  const kinds = [
    ...ENTITY_TYPES.filter((t) => t !== 'custom').map((t) => ({ key: t, to: typePath(worldId, t), label: !isGM && t === 'quest' ? LEAD_LABEL.many : !isGM && t === 'npc' ? PERSON_LABEL.many : kindLabel(t, worldId).many, icon: <TypeIcon type={t} size="1.4em" /> })),
    ...(world?.customTypes ?? []).map((c) => ({ key: `custom:${c.id}`, to: typePath(worldId, 'custom', c.id), label: c.many, icon: <TypeIcon type="custom" custom={c} size="1.4em" /> })),
    { key: 'other', to: typePath(worldId, 'custom'), label: ENTITY_LABELS.custom.many, icon: <TypeIcon type="custom" size="1.4em" /> },
  ]
    // A world with no game shows the game's kinds (player characters, quests, shops, random tables: the
    // kinds its New doesn't offer) only once it has some (the owner's 6a; PAGES-22 d: “Random tables 0”).
    .filter((k) => n(k.key) > 0 || (isGM && k.key !== 'other' && !(words.building && (ENTITY_TYPES as readonly string[]).includes(k.key) && !BUILDING_TYPES.includes(k.key as EntityType))))
  const q = query.trim().toLowerCase()
  const found =
    q || tag
      ? entities
          .filter((e) => !e.template && (!tag || hasTag(e, tag, isGM)) && (!q || e.name.toLowerCase().includes(q) || e.aliases?.some((a) => a.toLowerCase().includes(q)) || e.summary.toLowerCase().includes(q)))
          .sort((a, b) => Number(!a.name.toLowerCase().startsWith(q)) - Number(!b.name.toLowerCase().startsWith(q)) || a.name.localeCompare(b.name))
          .slice(0, tag ? 500 : 60)
      : []
  const without = (key: string) => {
    const next = new URLSearchParams(params)
    next.delete(key)
    setParams(next, { replace: true })
  }
  return (
    <div className="page everything-page">
      <header className="page-header">
        <div>
          <h1>
            <Ico as={SquaresFour} /> Everything <Help topic="everything" />
          </h1>
          {/* Counted once the pages are read, so it never says "0 pages" for a moment. */}
          <p className="lead">{stillReading(entities) ? '\u00a0' : `${entities.length} pages, by kind.`}</p>
          <p className="muted small">
            Quick links: <Link to={typePath(worldId, 'item')}>Items</Link> · <Link to={typePath(worldId, 'event')}>Events</Link>
          </p>
          <CampaignFilter worldId={worldId} />
        </div>
      </header>
      <ToolAsked />
      {fresh && (stillReading(every) ? <Skeleton /> : <NewPages worldId={worldId} world={world} all={every} />)}
      {!fresh && <input
        className="search everything-search"
        type="search"
        placeholder="Find a page of any kind…"
        aria-label="Find a page of any kind"
        value={query}
        onChange={(e) => {
          const next = new URLSearchParams(params)
          if (e.target.value) next.set('q', e.target.value)
          else next.delete('q')
          setParams(next, { replace: true })
        }}
      />}
      {!fresh && tag && (
        <p className="everything-tag">
          Pages tagged <span className="tag">{tag}</span>{' '}
          <span className="muted small">{stillReading(entities) ? '' : `${found.length} ${found.length === 1 ? 'page' : 'pages'} of every kind`}</span>{' '}
          <button type="button" className="link small" onClick={() => without('tag')}>
            Show every kind
          </button>
        </p>
      )}
      {fresh ? null : q || tag ? (
        found.length ? (
          <ul className="entity-list everything-found">
            {found.map((e) => (
              <li key={e.id}>
                <Link to={pagePath(worldId, e.id)}>
                  <TypeIcon type={e.type} custom={world?.customTypes?.find((c) => c.id === e.customType)} /> {e.name}
                </Link>{' '}
                {isGM && <SeenMark entity={e} />} <span className="muted small">· {(!isGM && e.type === 'npc' ? PERSON_LABEL : readerLabel(e, world, isGM)).one}</span>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>{q ? `No page’s name has “${query.trim()}” in it${tag ? ' among the pages with this tag' : ''}.` : `No page you can see has the tag “${tag}”.`}</Empty>
        )
      ) : stillReading(entities) ? (
        <Skeleton />
      ) : (
        <ul className="everything-grid">
          {kinds.map((k) => (
            <li key={k.key}>
              <Link className={`card everything-card ${n(k.key) ? '' : 'empty-kind'}`} to={k.to}>
                {k.icon}
                <b>{k.label}</b>
                <span className="count">{n(k.key)}</span>
                {isGM && n(k.key) > 0 && (
                  <small className="muted everything-seen">
                    <SeenMark entity={{ visibility: 'players' }} /> {words.building
                      ? seen(k.key) === n(k.key)
                        ? 'all public'
                        : seen(k.key)
                          ? `public ${seen(k.key)}`
                          : 'all private'
                      : seen(k.key) === n(k.key)
                        ? 'players see all'
                        : seen(k.key)
                          ? `players see ${seen(k.key)}`
                          : 'all GM only'}
                  </small>
                )}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
