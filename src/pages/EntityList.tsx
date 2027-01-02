import { ArmsBadge } from '../arms/ArmsPicture'
import { DrawnInParts } from '../drawMore'
import { armsBearers, type Borne } from '../arms/bearer'
import { useNoCampaign, useWords } from '../building'
import { CampaignFilter, useCampaignFilter } from '../campaignPages'
import { ToolAsked } from '../toolAsked'
import { Help } from '../help'
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom'
import { Empty, Skeleton } from '../components'
import { NothingHere } from '../NothingHere'
import { SeenMark } from '../reveal'
import { StatusBadge } from '../status'
import { ENTITY_TYPES, isOver, PERSON_LABEL, QUEST_STAGE, readerLabel, stageOf, typeLabel, type Entity, type EntityType, type World } from '../db'
import { stillReading, useVisibleEntities, useWorld } from '../hooks'
import { PageTree, PartOfLine } from '../nestingUi'
import { hasNesting } from '../nesting'
import { NewPageButton } from '../NewPage'
import { ImportSheetButton } from '../sheets/ImportSheetButton'
import { EmptyList } from '../emptyList'
import { listedEntries } from '../tables'
import { TableRoller } from '../tableRoller'
import { pagesIn } from '../counts'
import { useViewMode } from '../viewMode'
import { pagePath, resolveCustom, sectionType, typePath, usePathsVersion, worldPath } from '../paths'
import { fold } from '../text'
import { PageTable } from '../pageTable'
import { PickedPages } from '../pageTablePicks'
import { choicesFor, keepAsTable } from '../tableChoices'
import { TagManagerButton } from '../tagManager'
import { sheetFor } from '../sheetSetup'
import { useGameSystem } from '../gameSystem'
import { QuestBoard } from './QuestBoard'
import { useKeepScroll } from '../jump'
import { PageIcon } from '../icons'
import { useState } from 'react'

/**
 * Kinds that share one tab, with the switch between them. The heading is the tab's name; the kind sits above it in small type.
 * `readers` are kinds that join the tab for players and wiki readers only: their People tab holds factions too
 * (src/nav.ts), where the GM has a Factions tab of its own.
 */
const GROUPS: { title: string; types: readonly EntityType[]; readers?: readonly EntityType[]; always: boolean }[] = [
  { title: 'People', types: ['npc', 'pc'], readers: ['faction'], always: true },
  { title: 'Places', types: ['location', 'shop'], always: false },
  { title: 'Legends', types: ['lore', 'deity'], always: false },
]

export default function EntityList() {
  const { worldId, world } = useWorld()
  const params = useParams()
  usePathsVersion()
  const type = sectionType(params.type ?? params.section ?? (params.kind ? 'custom' : '')) ?? ''
  const kind = params.kind && resolveCustom(worldId, params.kind)
  const { isGM } = useViewMode()
  const words = useWords()
  // A player or reader of a world with no campaign reads it as a wiki (PLAYERS-8): people, with no player characters beside them. (Every player reads People, never NPCs: PLAYERS-17.)
  const noCampaign = useNoCampaign()
  const system = useGameSystem(world)
  const all = useVisibleEntities(worldId)
  const camp = useCampaignFilter(worldId)
  // The filter and tag live in the address, so Back from a page comes back to the same list.
  const [search, setSearch] = useSearchParams()
  const query = search.get('q') ?? ''
  const tag = search.get('tag') ?? ''
  const setParam = (k: string, v: string) => {
    const next = new URLSearchParams(search)
    if (v) next.set(k, v)
    else next.delete(k)
    setSearch(next, { replace: true })
  }
  // Arriving by a link starts at the top (FRAME-5: from the Toolbox it opened as far down as the Toolbox was); Back comes back to the place.
  useKeepScroll(!stillReading(all))
  const [toolsOpen, setToolsOpen] = useState(false)

  if (!ENTITY_TYPES.includes(type as EntityType))
    return <NothingHere />
  if (type === 'custom' && kind && world && !world.customTypes?.some((c) => c.id === kind)) return <Empty>This kind of page has been removed.</Empty>
  const t = type as EntityType
  // The GM's tables live on Generators and tables (one place, not two); players keep this list.
  if (t === 'table' && isGM) return <Navigate to={`${worldPath(worldId)}/generators${search.size ? `?${search}` : ''}#tables`} replace />
  const wiki = !isGM && noCampaign === true
  const labelOf = (x: { type: EntityType; customType?: string }) => (!isGM && x.type === 'npc' ? PERSON_LABEL : typeLabel(x, world))
  const label = labelOf({ type: t, customType: kind })
  // With no custom type named, the custom section is "Other pages": custom pages with no type of their own.
  // Narrowed to one campaign (the Campaign box), its pages and the shared world's, in every view.
  const ofKind = pagesIn(all, world, t !== 'custom' ? t : kind ? `custom:${kind}` : 'other')
  const ofType = stillReading(all) ? ofKind : camp.pick(ofKind)
  const tags = [...new Set(ofType.flatMap((e) => e.tags))].sort()
  const q = fold(query.trim())
  // Cards (or the tree), or a table with a column for each detail. The switch is remembered on this device for each kind.
  const sheetKind = t !== 'custom' ? t : kind ? `custom:${kind}` : 'other'
  // The GM's quests are a board, a column for each stage, unless the table is chosen.
  const boardKind = t === 'quest' && isGM
  const canTable = t !== 'table' && ofType.length > 0
  const ownPages = isGM && !!world && !world.shared
  // The owner's choices go with the world (so they follow them to another device); a player's stay on theirs.
  const choices = choicesFor(ownPages ? world : undefined, worldId, sheetKind)
  const asTable = canTable && (search.get('view') ? search.get('view') === 'table' : !!choices.on)
  const asBoard = boardKind && !asTable
  const rememberTable = (on: boolean) => void keepAsTable(worldId, sheetKind, on, ownPages)
  const viewLink = (table: boolean) => {
    const next = new URLSearchParams(search)
    next.set('view', table ? 'table' : boardKind ? 'board' : 'cards')
    return `?${next}`
  }
  const filtered = ofType.filter(
    (e) =>
      (!q || fold(e.name).includes(q) || fold(e.summary).includes(q)) &&
      (!tag || e.tags.includes(tag)),
  )

  const group = GROUPS.find((g) => g.types.includes(t) || (!isGM && g.readers?.includes(t)))
  // The GM always gets the switch; players only when the other kind has something they can read. In a
  // world with no game, player characters only once there are some (the owner's 6a).
  const switchTypes = [
    ...(group?.types.filter((x) => x === t || all.some((e) => e.type === x) || (x === 'pc' && (words.building || wiki) ? false : group.always || isGM)) ?? []),
    ...((!isGM && group?.readers?.filter((x) => x === t || all.some((e) => e.type === x))) || []),
  ]

  // Locations read best as a tree (region > city > district > building), and so does any list with
  // pages under others of the same kind (a faction's smaller factions). A filter shows plain cards.
  const treeKind = t !== 'quest' && (t === 'location' || hasNesting(ofType))
  const showTree = !q && !tag && t !== 'quest' && (t === 'location' || hasNesting(filtered))
  // An inn or a shop is a place to stand in too: it hangs in the tree of places, under the town it is in (JOURNEYS-36).
  const inTree = t === 'location' ? [...filtered, ...camp.pick(pagesIn(all, world, 'shop'))] : filtered
  const byId = new Map(all.map((e) => [e.id, e]))
  // A person with no arms of their own shows their family's or faction's, from the pages this reader has.
  const bearer = armsBearers(all, world, !isGM)

  return (
    <div className="page">
      <header className="page-header">
        <div>
          {/* The kind's name over the area's, unless the switch below already names it (FIRSTRUN-11). */}
          {group && label.many !== group.title && switchTypes.length < 2 && <div className="kicker">{label.many}</div>}
          <h1>
            <PageIcon page={{ type: t, customType: kind }} world={world} /> {group ? group.title : t === 'quest' && !isGM ? readerLabel({ type: t }, world, false).many : label.many} <Help topic={t === 'table' ? 'randomTables' : t === 'quest' ? 'questList' : t === 'custom' && kind ? 'customTypes' : group?.title === 'People' ? 'people' : group?.title === 'Places' ? 'places' : group?.title === 'Legends' ? 'lore' : 'codex'} />
          </h1>
          {isGM && t === 'quest' && !words.building && <p className="muted small">Players see this under Leads, once you reveal a quest.</p>}
        </div>
        {/* An empty list offers its first page inside the box instead (FIRSTRUN-11). */}
        {isGM && world && (t !== 'custom' || kind) && (stillReading(all) || ofKind.length > 0) && (
          <span className="row wrap list-makes">
            {/* A character with a sheet somewhere else comes in here, not only from the Import and export page (PLAYERS-14). */}
            {t === 'pc' && <ImportSheetButton worldId={worldId} system={world.system} label="Import a character sheet" />}
            <NewPageButton world={world} type={t} customType={kind} />
          </span>
        )}
      </header>
      <ToolAsked />
      {isGM && ofType.length > 0 && (
        <p className="muted small list-seen">
          {ofType.length} {ofType.length === 1 ? 'page' : 'pages'} · <SeenMark entity={{ visibility: 'players' }} /> {words.building ? 'public' : 'players can see'} {ofType.filter((e) => e.visibility === 'players').length}
          {' · '}
          <SeenMark entity={{ visibility: 'gm' }} /> {words.building ? 'private' : 'GM only'} {ofType.filter((e) => e.visibility !== 'players').length} <Help topic="seenMarks" />
        </p>
      )}
      {group && switchTypes.length > 1 && (
        // People, Places and Lore each hold two kinds: a switch between them.
        <nav className="segmented people-switch" aria-label={`Which ${group.title.toLowerCase()}`}>
          {switchTypes.map((p) => (
            <Link key={p} to={typePath(worldId, p)} className={p === t ? 'on' : ''} aria-current={p === t ? 'page' : undefined}>
              {labelOf({ type: p }).many}
            </Link>
          ))}
        </nav>
      )}
      {(group?.title === 'Places' || group?.title === 'Legends') && (
        <p className="muted small">
          Also: <Link to={typePath(worldId, 'item')}>Items</Link> · <Link to={typePath(worldId, 'event')}>Events</Link> · <Link to={`${worldPath(worldId)}/everything`}>Everything</Link>
        </p>
      )}
      {/* Readers' Relationships (who knows whom) is here, not on a More tab of its own (18h). */}
      {!isGM && group?.title === 'People' && all.some((e) => e.relations?.some((r) => all.some((x) => x.id === r.to))) && (
        <p className="muted small people-also">
          Also: <Link to={`${worldPath(worldId)}/web`}>Relationships</Link>
        </p>
      )}
      {t === 'table' && ofType.length > 0 && (
        <div className="card">
          <TableRoller tables={ofType} worldId={worldId} entities={all} showSecrets={isGM} />
        </div>
      )}
      <div className={`row wrap list-tools ${toolsOpen || tag ? 'open' : ''}`}>
        <input className="search" type="search" placeholder="Filter…" aria-label={`Filter ${label.many.toLowerCase()}`} value={query} onChange={(e) => setParam('q', e.target.value)} />
        {/* On a phone the rest folds behind one button, so the first screen is the list (PAGES-9). */}
        {(tags.length > 0 || canTable) && (
          <button type="button" className="list-tools-toggle" aria-expanded={toolsOpen || !!tag} onClick={() => setToolsOpen(!toolsOpen)}>
            {tags.length > 0 ? 'Tags and view' : 'View'}
          </button>
        )}
        {tags.length > 0 && (
          <select value={tag} onChange={(e) => setParam('tag', e.target.value)} aria-label="Tag">
            <option value="">All tags</option>
            {tags.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        )}
        {ownPages && tags.length > 0 && <TagManagerButton worldId={worldId} />}
        <CampaignFilter worldId={worldId} />
        {canTable && (
          <nav className="segmented list-view" aria-label="How the list is shown">
            <Link to={viewLink(false)} replace className={asTable ? '' : 'on'} aria-current={asTable ? undefined : 'page'} onClick={() => rememberTable(false)}>
              {boardKind ? 'Board' : treeKind ? 'Tree' : 'Cards'}
            </Link>
            <Link to={viewLink(true)} replace className={asTable ? 'on' : ''} aria-current={asTable ? 'page' : undefined} onClick={() => rememberTable(true)}>
              Table
            </Link>
          </nav>
        )}
      </div>
      {stillReading(all) ? (
        <Skeleton />
      ) : asTable ? (
        <PageTable
          // Each kind's table starts from its own choices.
          key={sheetKind}
          kept={choices}
          picks={ownPages ? (ticked, clear) => <PickedPages worldId={worldId} picked={ticked} all={all} clear={clear} /> : undefined}
          worldId={worldId}
          kind={sheetKind}
          many={label.many}
          pages={ofType.filter((e) => !tag || e.tags.includes(tag))}
          all={all}
          sheet={ownPages && sheetKind !== 'other' ? sheetFor(world!, sheetKind, system) : []}
          calendar={world?.calendar}
          isGM={isGM}
          ownPages={ownPages}
          filter={(text) => !q || fold(text).includes(q)}
        />
      ) : asBoard ? (
        // The board does its own filtering, so "Filter…" also finds the pages a quest involves.
        <QuestBoard worldId={worldId} quests={ofType.filter((e) => !tag || e.tags.includes(tag))} query={q} entities={all} />
      ) : filtered.length === 0 ? (
        ofKind.length === 0 ? <EmptyList world={world ?? undefined} type={t} customType={kind} isGM={isGM} building={words.building} /> : <Empty>Nothing matches.</Empty>
      ) : showTree ? (
        <PageTree worldId={worldId} entities={inTree} isGM={isGM} />
      ) : t === 'quest' ? (
        <QuestGroups worldId={worldId} entities={filtered} isGM={isGM} tree={!q && !tag} byId={byId} />
      ) : (
        // A long list draws as it is scrolled (SPEED-6): the filter and the counts above still cover every page.
        <DrawnInParts key={`${q}|${tag}|${t}|${kind ?? ''}`} items={filtered} className="card-grid entity-cards">
          {(e) => <EntityCard key={e.id} worldId={worldId} world={world} entity={e} isGM={isGM} byId={byId} borne={bearer(e)} />}
        </DrawnInParts>
      )}
    </div>
  )
}

function EntityCard({ worldId, world, entity: e, isGM, byId, borne }: { worldId: string; world: Pick<World, 'armsLook'> | null | undefined; entity: Entity; isGM: boolean; byId: Map<string, Entity>; borne?: Borne }) {
  return (
    <Link className="card" to={`${pagePath(worldId, e.id)}`}>
      <h2 className="card-title">
        <ArmsBadge value={borne?.arms} world={world} name={e.name} px={24} still of={borne?.from?.name} />
        {e.name} {isGM && <SeenMark entity={e} />}
      </h2>
      <PartOfLine entity={e} byId={byId} />
      {e.summary && <p>{e.summary}</p>}
      <div className="tags">
        {e.type === 'quest' && (isGM || stageOf(e) !== 'open') && <span className={`tag status-${stageOf(e)}`}>{QUEST_STAGE[stageOf(e)].label}</span>}
        <StatusBadge entity={e} />
        {e.type === 'table' && <span className="tag">{listedEntries(e, isGM).length} entries</span>}
        {e.tags.map((t) => (
          <span key={t} className="tag">
            {t}
          </span>
        ))}
      </div>
    </Link>
  )
}

/** Quests by where they stand (as players see the list): what the party is on now, then the hooks, then what's over. */
const QUEST_GROUPS: { title: string; blurb: string; has: (e: Entity) => boolean }[] = [
  { title: 'In play', blurb: 'The party is on these now.', has: (e) => stageOf(e) === 'active' },
  { title: 'Hooks', blurb: 'Waiting to be taken up.', has: (e) => stageOf(e) === 'open' },
  { title: 'Over', blurb: 'Done, failed or dropped.', has: (e) => isOver(e) },
]

/** Each group is a tree when quests sit under others in it; a side quest whose main quest is in another group starts its own branch, saying what it's part of. */
function QuestGroups({ worldId, entities, isGM, tree, byId }: { worldId: string; entities: Entity[]; isGM: boolean; tree: boolean; byId: Map<string, Entity> }) {
  return (
    <>
      {QUEST_GROUPS.map((g) => {
        const list = entities.filter(g.has)
        if (!list.length) return null
        return (
          <section key={g.title} className="quest-group" aria-label={`${g.title} quests`}>
            <h2>
              {g.title} <span className="muted small">· {list.length} · {g.blurb}</span>
            </h2>
            {tree && hasNesting(list) ? (
              <PageTree worldId={worldId} entities={list} isGM={isGM} />
            ) : (
              <div className="card-grid">
                {list.map((e) => (
                  <EntityCard key={e.id} worldId={worldId} world={null} entity={e} isGM={isGM} byId={byId} />
                ))}
              </div>
            )}
          </section>
        )
      })}
    </>
  )
}
