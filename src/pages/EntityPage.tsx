import { ArmsBadge } from '../arms/ArmsPicture'
import { GmMark } from '../gmMark'
import { NothingHere } from '../NothingHere'
import { armsBearers } from '../arms/bearer'
import { ArmsPortrait } from '../armsPortrait'
import { readArms } from '../arms/model'
import { PagePicker } from '../PagePicker'
import { CampaignOfPage } from '../campaignPages'
import { above, isPartOf, isPlace, placeAbove, sameKind, withBelow, afterKindChange } from '../nesting'
import { ParentFields, UnderIt } from '../nestingUi'
import { ImagePicker } from '../ImagePicker'
import { PinOnMapButton } from '../pinOnMap'
import { StockTable } from '../shopStock'
import { NpcLines } from '../ai/Flavour'
import { useNarrow } from '../narrow'
import { nameIndex, renameLinks, renamePins } from '../links'
import { useLiveQuery } from 'dexie-react-hooks'
import { Help } from '../help'
import { Fragment, Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Skeleton, TagInput } from '../components'
import { playersPin } from '../mapTime'
import { changeEntity, db, isStoryPage, type CalDate, kindLabel, lowerKind, readerLabel, ENTITY_TYPES, HAS_STATUS, LIFE_STATUS, PERSON_LABEL, PICKER_TYPES, saveEntity, templateOf, QUEST_STAGE, QUEST_STAGES, stageOf, typeLabel, type Entity, type EntityType, type LifeStatus, type SheetField, type QuestStage, type World, type Detail } from '../db'
import { HistoryButton } from '../History'
import { numberedLines } from '../tables'
import { TableRoller } from '../tableRoller'
import { SharedTableRoller } from '../atTheTable'
import { URGENCY, useCampaigns, useWorldSessions } from '../threads'
import { asPlayerSees, saveFileAsAsset, useAssetUrl, useFromAddress, useVisibleEntities, useWorld } from '../hooks'
import { CANT_KEEP_PICTURES, useCantKeepPictures } from '../pictures'
import { findBacklinks, Markdown } from '../Markdown'
import { TextEditor } from '../TextEditor'
import { SecretNamesWarning } from '../SecretNamesWarning'
import { CharacterOwnerBox, EditMyCharacter } from '../players/Characters'
import { NameClashNotice, nameClashes } from '../players/NewCharacters'
import { PlayerNotesBox } from '../players/Notes'
import { CopyPlayerLink } from '../players/copyLink'
import { ReportButton } from '../report'
import { useSoftWords } from '../softWords'
import { WantsBox } from '../wantsBox'
import { RevealedToBadge, RevealToPicker } from '../players/Secrets'
import { useViewMode } from '../viewMode'
import { kindsFor, useWords } from '../building'
import { asPlayersRead } from '../sessions'
import { lastSeenIn } from '../status'
import { PrintButton } from '../printButton'
import { MySuggestions, SuggestEditButton } from '../players/Suggestions'
import { AskGmBox } from '../players/Questions'
import { ShowToSome, ShowButton } from '../showing'
import { CalDateInput, cleanCalendar, formatDate, formatSpan, toDays } from '../calendar'
import { ageOfDate, justAYear } from '../timelineScale'
import { GrowBox, ValueBox } from '../growBox'
import { summaryHint } from '../summaryPrompt'
import { linksOf, RelationsBox } from '../relations'
import { SessionMentions } from '../sessionMentions'
import { ClocksBox } from '../clocks'
import { CharacterFame } from '../reputation'
import { QuestBox, questProgress } from '../quests'
import { Ico, PageIcon, TypeIcon } from '../icons'
import { dropHeldPage, heldPage } from '../pendingPages'
import { markSaved, SavedMark, saveFailed, toast, warnUntilClosed } from '../undo'
import { DeletePageButton } from '../pageDelete'
import { Bank, Blueprint, BookOpen, Check, DotsThreeOutline, Eye, Flag, Hourglass, Images, Lock, MapPin, MapTrifold, PenNib, PencilSimple, ShieldChevron, Sparkle, UploadSimple, UserCircle } from '@phosphor-icons/react'
import { isExampleGuide } from '../firstRun'
import { initials, titleOf } from '../text'
import { ImportSheetButton } from '../sheets/ImportSheetButton'
import { pagePath, resolvePage, storyPath, typePath, usePathsVersion, worldPath } from '../paths'
import { isChapter } from '../story'
import { canSeeMap, quantityLabel } from '../counts'
import { pinRevealed } from '../fog'
import { JumpRow, jumpTo, useKeepScroll } from '../jump'
import { DuplicateButton, NewPageLines } from '../NewPage'
import { BookmarkButton } from '../sidebarParts'
import { CopyToWorldButton } from '../copyPagesDialog'
import { useNoteOpened } from '../recent'
import { PagePrompts } from '../prompts'
import { PageVisibility, pageReveal, SeenMark, useReview } from '../reveal'
import { RevealOnChip, RevealOnField, revealDay, sameDay } from '../timedReveal'
import { setRevealOnDay } from '../worldDate'
import { namesRevealed } from '../SecretNamesWarning'
import { handMarked } from '../revealWords'
import { useCharacterOwners } from '../players/owners'
import { keyNumbers, NumberTiles } from '../players/sheetGlance'
import { useGameSystem } from '../gameSystem'
import { hasInspiration } from '../gameWords'
import { canBeCrew, crewBoxes, fieldFor, phoneSheet, playersSheetFor, sheetFor, sheetKindOf, ticksOf, withHeadings } from '../sheetSetup'
import { detailsUnderHeadings, SheetSlots, sheetMatches, TickBoxes } from '../sheetSlots'
import { adoptLinks, isTicked, linkedPage, pickColour, playersDetails, withValue } from '../details'
import { sheetKinds } from '../kindsOfPage'
import { dressLink, dressOf, isDressKey } from '../fashion'
import { DressIdeas, DressOut } from '../dress'
import { isSourceKey, sourceLink, withSource } from '../realObjects'
import { SourceOut } from '../realObjectLink'
import { bearsArms } from '../families'
import { TextArea } from '../stretch'
import { TagLink } from '../tagLinks'
import { FamilyMembers } from '../familyMembers'
import { MergeButton } from '../mergePage'
import { HeldPicturesBar } from '../heldPicturesBar'
import { HappenedMenuLine, StatusOrNotTold, StillSaysLater } from '../happenedLater'
import { forDevice } from '../onPhone'
import { useTemplateChoice } from '../templateChoice'

// The maker and every charge's drawing come only when a coat of arms is made (its styles are in index.css, so nothing else is split off).
// “Find a real object” (the museums' finder and its shelf of props) is fetched when it is opened.
const RealObjectPicker = lazy(() => import('../realObjectPicker').then((m) => ({ default: m.RealObjectPicker })))
const ArmsMaker = lazy(() => import('../arms/ArmsMaker').then((m) => ({ default: m.ArmsMaker })))

export default function EntityPage() {
  const { worldId } = useWorld()
  const { entityId: param = '' } = useParams()
  usePathsVersion()
  const entityId = resolvePage(worldId, param)
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  const navigate = useNavigate()
  const { isGM, canSeeEntity } = useViewMode()
  // null once we know the page isn't there (undefined means still loading). An old long-id link from
  // the GM opens in a player's copy too, and a player's for the GM.
  const stored = useFromAddress('entities', entityId)
  const editing = isGM && params.get('edit') === '1'
  /**
   * Save or Cancel. An editor opened with Edit steps back to the page already in the history, so
   * Back afterwards goes where you were before the page, not into the editor again. An editor
   * opened straight from a link (a new page) swaps itself for the page.
   */
  const done = () => ((location.state as { fromPage?: boolean } | null)?.fromPage ? navigate(-1) : setParams({}, { replace: true }))
  // A new page just saved gets its own address (its name) at once, in place of the long code it was written
  // under (PAGES-44), and keeps whatever the screen is doing (Ctrl+S goes on writing).
  const [justMade, setJustMade] = useState<string>()
  const proper = justMade === entityId && param === entityId ? pagePath(worldId, entityId) : undefined
  useEffect(() => {
    if (!proper || proper.endsWith(`/${entityId}`)) return
    const rest = new URLSearchParams(location.search)
    rest.delete('new')
    navigate(`${proper}${rest.size ? `?${rest}` : ''}`, { replace: true, state: location.state })
  }, [proper, entityId, location, navigate])
  // A new page that isn't saved yet (see pendingPages.ts) opens straight in the editor.
  const held = editing && stored === null ? heldPage(entityId) : undefined

  if (stored === undefined) return <Skeleton />
  if (held && held.worldId === worldId) return <EntityEditor key={held.id} entity={held} fresh held onDone={done} onMade={setJustMade} />
  if (stored === null || stored.worldId !== worldId || stored.template && !isGM || !canSeeEntity(stored))
    return <NothingHere what="page" />
  // A story or a chapter is a page too, but it opens where stories are written and read.
  if (isStoryPage(stored)) return <Navigate to={isChapter(stored) && stored.parentId ? storyPath(worldId, stored.parentId, stored.id) : storyPath(worldId, isChapter(stored) ? undefined : stored.id)} replace />
  const entity = isGM ? stored : asPlayerSees(stored)

  return editing ? (
    <EntityEditor key={entity.id} entity={entity} fresh={params.get('new') === '1' && entity.createdAt === entity.updatedAt} onDone={done} onMade={setJustMade} />
  ) : (
    <EntityView entity={entity} onEdit={(at) => setParams({ edit: '1', ...(at ? { at } : {}) }, { state: { fromPage: true } })} />
  )
}

/** A coat of arms made or changed from the page itself (More, or its shield): saved at once, with Undo. */
async function saveArms(page: Entity, arms: Entity['arms']) {
  const was = (await db.entities.get(page.id))?.arms
  try {
    await changeEntity(page.id, (now) => ({ ...now, arms }))
  } catch (err) {
    return saveFailed(`the arms of “${page.name}”`, err)
  }
  toast(arms ? `“${page.name}” bears its new arms.` : `“${page.name}” has no arms now.`, () => changeEntity(page.id, (now) => ({ ...now, arms: was })))
}

function EntityView({ entity: e, onEdit }: { entity: Entity; onEdit: (at?: string) => void }) {
  const soft = useSoftWords()
  const { worldId, world } = useWorld()
  const { isGM, canSee, previewAs } = useViewMode()
  const words = useWords()
  const entities = useVisibleEntities(worldId)
  const sessions = useWorldSessions(worldId)
  const image = useAssetUrl(e.imageId)
  const cantKeep = useCantKeepPictures()
  useNoteOpened(worldId, e.id)
  // People, places and groups wear their initials where a picture would be; quests, threads, events, lore and tables a type icon ("The Drowned Man" would read as "DM").
  // An example world's own guide (Start Here and the others): read as a guide, not a bare page (FIRSTRUN-8).
  const guide = isExampleGuide(e, world)
  const lettered = ['npc', 'pc', 'faction', 'location', 'shop', 'deity', 'item', 'custom'].includes(e.type)
  const { owners } = useCharacterOwners(e.type === 'pc' ? world : undefined)
  // The sheet for this kind of page: tiles follow its "player's phone" details, and tick boxes show as boxes.
  const system = useGameSystem(world, e.campaignId)
  const tilesSheet = e.type === 'pc' ? phoneSheet(world, system) : []
  const ownSheet = !!world && isGM && !world.shared
  // A player's page keeps the sheet's headings too: the ones the GM hasn't kept Private (playersLayout).
  const pageSheet = world && ownSheet ? (canBeCrew(e, system) ? crewBoxes(withHeadings(sheetFor(world, sheetKindOf(e), system)), e, system) : sheetFor(world, sheetKindOf(e), system)) : playersSheetFor(world, sheetKindOf(e), system)
  const pagesById = useMemo(() => new Map(entities.map((x) => [x.id, x])), [entities])
  const pagesByName = useMemo(() => nameIndex(entities), [entities])
  // As the server sends them: a player never gets a link to a page they can't see (here for "view as player").
  const details = isGM ? e.fields : playersDetails(e.fields, (id) => pagesById.has(id))
  // A person with no Dress of their own wears what their culture, house or home does (src/fashion.ts).
  const dressOfPage = (e.type === 'pc' || e.type === 'npc') && !e.template ? dressOf(e, pagesById, !isGM) : undefined
  const dressFrom = dressOfPage?.from ? { detail: dressOfPage.detail, from: dressOfPage.from } : undefined
  // A person with no arms of their own shows their family's or faction's (src/arms/bearer.ts), from the pages this reader has.
  const borne = useMemo(() => armsBearers(entities, world, !isGM)(e), [entities, world, isGM, e])
  // With no picture the arms fill the picture box instead of a small shield by the name (WORLDBUILDING-7).
  const armsInBox = !!borne && !e.imageId
  const pins =
    useLiveQuery(
      async () => {
        // (a token is someone standing on a map for the table, not where the page is on it)
        const ps = (await db.pins.where({ entityId: e.id }).toArray()).filter((p) => !p.token && canSee(p.visibility))
        const maps = await db.maps.bulkGet(ps.map((p) => p.mapId))
        // Like the map itself: players don't get a pin still under the fog.
        // Nor one that isn't on its map yet (playersPin).
        return ps.flatMap((p, i) => (maps[i] && canSeeMap(maps[i]!, isGM) && (isGM || (pinRevealed(maps[i]!.fog, p) && playersPin(p, world?.calendar))) ? [{ pin: p, map: maps[i]! }] : []))
      },
      [e.id, isGM, world?.calendar],
    ) ?? []
  const ownMaps =
    useLiveQuery(() => db.maps.where({ locationId: e.id }).filter((m) => canSeeMap(m, isGM)).toArray(), [e.id, isGM]) ??
    []

  const byId = new Map(entities.map((x) => [x.id, x]))
  // Top first; stops at a loop two devices made between them (each page once).
  const ancestors: Entity[] = above(e, byId).reverse()
  // A page for the whole world (named like it) is where everything sits; the breadcrumb skips it.
  if (ancestors.length > 1 && world && ancestors[0].name.trim().toLowerCase() === world.name.trim().toLowerCase()) ancestors.shift()
  const inside = entities.filter((x) => x.parentId === e.id)
  // A page that isn't a place has pages of its own kind under it (a sub-faction), listed apart.
  const kin = isPlace(e) ? [] : inside.filter((x) => sameKind(x, e))
  const branch = kin.length ? [...withBelow(e.id, entities)].flatMap((id) => (id !== e.id && byId.get(id) && sameKind(byId.get(id)!, e) ? [byId.get(id)!] : [])) : []
  const placeOf = ancestors.length && !isPlace(ancestors.at(-1)!) && isPartOf(ancestors.at(-1)!, e) ? placeAbove(e, byId) : undefined
  const backlinks = findBacklinks(e, entities, isGM)
  const groups = ENTITY_TYPES.map((t) => [t, inside.filter((x) => x.type === t && !kin.includes(x))] as const).filter(([, xs]) => xs.length)
  const seen = HAS_STATUS.includes(e.type) ? lastSeenIn(e, isGM ? sessions : sessions.map((s) => asPlayersRead(s, !!world?.shared)), isGM) : undefined
  // A player's own character: their numbers first, and a word that it's them.
  const owner = e.type === 'pc' ? owners.get(e.id) : undefined
  const isYou = !isGM && e.type === 'pc' && ((!!owner?.mine && !owner.pending) || !!previewAs?.characterNames.some((n) => n.toLowerCase() === e.name.toLowerCase()))
  // Their character on their own copy of the world: “Edit my character” is the page's button.
  const editsOwn = !isGM && !e.template && owner?.mine && !owner.pending ? world?.shared?.memberOf : undefined
  // Where it is on a map: its own map (a town's map), else the first pin.
  const onMap = ownMaps[0] ? `${worldPath(worldId)}/maps/${ownMaps[0].id}` : pins[0] ? `${worldPath(worldId)}/maps/${pins[0].map.id}?pin=${pins[0].pin.id}` : undefined
  const gmNotes = isGM && !!e.gmNotes.trim()
  // A long page gets a row to jump to its parts.
  const long = (e.body?.length ?? 0) + (e.gmNotes?.length ?? 0) > 1400 || backlinks.length > 8
  const jumps = [
    { id: 'page-top', label: 'Summary' },
    { id: 'page-details', label: 'Details' },
    ...(isGM && !e.template && linksOf(e, entities).length ? [{ id: 'page-relations', label: 'Relationships' }] : []),
    ...(gmNotes ? [{ id: 'page-gm-notes', label: words.notes }] : []),
    ...(backlinks.length ? [{ id: 'page-mentioned', label: 'Mentioned in' }] : []),
    ...(e.type === 'shop' && !e.template && (isGM || entities.some((x) => x.type === 'item' && x.heldBy === e.id)) ? [{ id: 'page-stock', label: 'Stock' }] : []),
  ]
  // A shop players can buy in shows them its stock first, above the description (PLAYERS-4, 18c); on a
  // phone above its picture and details too, so Buy is on the first screen (JOURNEYS-36).
  const narrow = useNarrow()
  const stockFirst = !isGM && e.type === 'shop' && !!e.shopOpen && !!world?.shared?.memberOf && !e.template
  const [allMentions, setAllMentions] = useState(false)
  const [moreOpen, setMoreOpen] = useState(false)
  const [makeArms, setMakeArms] = useState(false)
  // The More menu closes on Escape, or a click away from it (not while one of its own dialogs is up).
  const moreMenu = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!moreOpen) return
    const away = (ev: PointerEvent) => {
      const t = ev.target as Element | null
      if (!t || moreMenu.current?.contains(t) || t.closest('.page-more-toggle, dialog, [role="dialog"], .modal, .toast')) return
      if (document.querySelector('dialog[open], [role="dialog"]')) return
      setMoreOpen(false)
    }
    const esc = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape' || document.querySelector('dialog[open], [role="dialog"]')) return
      // The focus goes back to the button from a line inside, which is about to go.
      if (moreMenu.current?.contains(document.activeElement)) moreMenu.current.parentElement?.querySelector<HTMLElement>('.page-more-toggle')?.focus()
      setMoreOpen(false)
    }
    document.addEventListener('pointerdown', away)
    document.addEventListener('keydown', esc)
    // One of its windows (History, Merge, Delete…) has opened at the top of the page: the menu has done its job.
    const windows = new MutationObserver(() => document.querySelector('body > .modal-backdrop') && setMoreOpen(false))
    windows.observe(document.body, { childList: true })
    return () => {
      windows.disconnect()
      document.removeEventListener('pointerdown', away)
      document.removeEventListener('keydown', esc)
    }
  }, [moreOpen])
  const MENTIONS = 10
  const mentions = allMentions ? backlinks : backlinks.slice(0, MENTIONS)
  // Back from a page you opened from here lands where you were.
  useKeepScroll(entities.length > 0)
  // A player or a reader reads Person, as on the People list (WORLDBUILDING-28, PLAYERS-17).
  const kindName = !isGM && e.type === 'npc' ? PERSON_LABEL : readerLabel(e, world, isGM)

  return (
    <div className="page entity-page" id="page-top">
      {!guide && <nav className={`runhead crumbs ${ancestors.length > 1 ? 'deep' : ''}`} aria-label="Where this page sits">
        {/* (an event is read from the Timeline, and that is the way back: HISTORY-29) */}
        {e.type === 'event' && !e.template ? <Link to={`${worldPath(worldId)}/timeline`}>Timeline</Link> : <Link to={typePath(worldId, e.type, e.customType)}>{kindName.many}</Link>}
        {ancestors.map((a, i) => (
          <span key={a.id} className={i < ancestors.length - 1 ? 'crumb-mid' : 'crumb-last'}>
            {/* On a phone the places in between fold into "…". */}
            {i === ancestors.length - 1 && ancestors.length > 1 && (
              <span aria-hidden="true" className="crumb-dots">
                {' › …'}
              </span>
            )}
            <span aria-hidden="true" className="crumb-sep">
              {' › '}
            </span>
            <Link to={`${pagePath(worldId, a.id)}`}>{a.name}</Link>
          </span>
        ))}
      </nav>}
      <header className="page-header entity-head">
        <div>
          <div className="kicker">
            {guide ? (
              <>
                <Ico as={BookOpen} /> A guide to this example
              </>
            ) : (
              <>
                <TypeIcon type={e.type} custom={world?.customTypes?.find((c) => c.id === e.customType)} /> {kindName.one}
              </>
            )}
            {e.type === 'item' && quantityLabel(e) && ` · ${quantityLabel(e)}`}
            {e.type === 'item' && e.heldBy && ` · carried by ${e.heldBy === 'party' ? 'the party' : (entities.find((x) => x.id === e.heldBy)?.name ?? 'someone')}`}
            {e.type === 'event' &&
              [formatSpan(world?.calendar, e.eventWhen, e.eventEnd, true), sayWhen(e, world)].filter(Boolean).map((x) => ` · ${x}`)}
            {e.type === 'event' &&
              ` · ${eventPart(e, world)}`}
            {/* (“Hook” is the GM's word: a lead nobody has taken up yet just says Lead) */}
            {e.type === 'quest' && (isGM || stageOf(e) !== 'open') && ` · ${QUEST_STAGE[stageOf(e)].label}`}
            {e.type === 'quest' && questProgress(e, isGM) && ` · ${questProgress(e, isGM)}`}
            {e.type === 'quest' && e.threadUrgency && e.threadUrgency !== 'normal' && ` · ${URGENCY[e.threadUrgency].label}`}
          </div>
          <div className="title-row">
            {!armsInBox && <ArmsBadge
              value={borne?.arms}
              world={world}
              name={e.name}
              of={borne?.from?.name}
              onChange={isGM ? () => setMakeArms(true) : undefined}
              note={
                borne?.from && (
                  <>
                    {e.name} has no arms of their own, so these are the arms of <Link to={pagePath(worldId, borne.from.id)}>{borne.from.name}</Link>.
                  </>
                )
              }
            />}
            <h1>
              {e.name} {!isGM && <RevealedToBadge entity={e} world={world} entities={entities} isGM={isGM} />}
              {isGM && <Help topic="entityPage" />}
            </h1>
          </div>
          {/* The GM's alone, as the names themselves are: the server never sends a player a page's other names. */}
          {isGM && !!e.aliases?.length && <p className="muted small also-called">Also called {e.aliases.join(', ')}</p>}
          {e.summary && <p className="lead">{e.summary}</p>}
        </div>
      </header>

      {e.type === 'pc' && !e.template && (keyNumbers(e, tilesSheet).length > 0 || isYou) && (
        <section className={`pc-glance ${isYou ? 'you' : ''}`} aria-label="At a glance">
          {isYou && (
            <p className="pc-you">
              <Ico as={UserCircle} /> This is you{owner?.mine ? '' : previewAs ? ` (as ${previewAs.name})` : ''}
            </p>
          )}
          <NumberTiles c={e} sheet={tilesSheet} />
        </section>
      )}

      <div className="page-strip">
        <div className="page-facts">
          <StatusOrNotTold page={e} world={world} isGM={isGM} />
          {isGM && !e.template && <PageVisibility entity={e} world={world} entities={entities} />}
          {isGM && !e.template && <RevealOnChip entity={e} world={world} />}
          {seen && (
            <Link className="tag strip-chip" to={`${worldPath(worldId)}/s/${seen.id}`} title="The latest session it turned up in">
              In #{seen.number} {titleOf(seen)}
            </Link>
          )}
          {isGM && <span className="muted small strip-edited">Edited {editedAgo(e.updatedAt)}</span>}
        </div>
        <div className="page-actions">
          {isGM && (
            <button className="primary" onClick={() => onEdit()}>
              <Ico as={PencilSimple} /> Edit
            </button>
          )}
          {/* A player changes their own character themselves; asking the GM to is under More (PLAYERS-10). */}
          {editsOwn && world && <EditMyCharacter key={e.id} entity={e} cloudId={editsOwn} system={world.system} className="primary" />}
          {!isGM && world && !e.template && !editsOwn && <SuggestEditButton world={world} entity={e} />}
          {isGM && !words.building && !e.template && e.visibility === 'players' && <ShowButton worldId={worldId} what={{ kind: 'page', title: e.name, entityId: e.id }} />}
          {/* The rarer ones wait behind "More": on the map, pin, print, new, duplicate, delete. */}
          <button type="button" className="page-more-toggle" aria-expanded={moreOpen} aria-haspopup="true" onClick={() => setMoreOpen(!moreOpen)}>
            <Ico as={DotsThreeOutline} /> More
          </button>
          <span className={`page-more ${moreOpen ? 'open' : ''}`} ref={moreMenu}>
            {/* A phone's sheet says whose it is, and has a way out beside a tap on the page behind. */}
            <span className="page-more-head">
              <b>{e.name}</b>
              <button
                type="button"
                className="ghost"
                aria-label="Close"
                onClick={(ev) => {
                  ev.currentTarget.closest('.page-actions')?.querySelector<HTMLElement>('.page-more-toggle')?.focus()
                  setMoreOpen(false)
                }}
              >
                ✕
              </button>
            </span>
            {editsOwn && world && <SuggestEditButton world={world} entity={e} className="ghost" />}
            {isGM && !e.template && world && <HappenedMenuLine entity={e} world={world} menuOpen={moreOpen} onOpen={() => setMoreOpen(false)} />}
            {onMap && (
              <Link className="button" to={onMap}>
                <Ico as={MapPin} /> On the map
              </Link>
            )}
            {e.type === 'event' && !e.template && (
              <Link className="button" to={`${worldPath(worldId)}/timeline?view=line&event=${e.id}`} title="Opens the timeline’s Line on this event">
                <Ico as={Hourglass} /> Show on timeline
              </Link>
            )}
            {/* To some players only: anyone for a revealed page, or just those it's revealed to by name. */}
            {isGM && !e.template && (e.visibility === 'players' || !!e.revealedTo?.length) && (
              <ShowToSome worldId={worldId} what={{ kind: 'page', title: e.name, entityId: e.id }} only={e.visibility === 'players' ? undefined : e.revealedTo} preset={e.visibility === 'players' ? undefined : e.revealedTo} />
            )}
            {isGM && e.type === 'pc' && !e.template && world && <ImportSheetButton worldId={worldId} system={world.system} into={e} label="Update from sheet" />}
            {/* A faction, person, place or family, or any page that has arms: the maker itself, which saves from here (PAGES-26). */}
            {isGM && world && (bearsArms(e, world) || !!readArms(e.arms)) && (
              <button
                type="button"
                className="ghost"
                onClick={() => {
                  setMoreOpen(false)
                  setMakeArms(true)
                }}
              >
                <Ico as={ShieldChevron} /> {readArms(e.arms) ? 'Change the coat of arms…' : 'Coat of arms…'}
              </button>
            )}
            {isGM && <HistoryButton entity={e} />}
            {isGM && !e.template && world && !world.shared && <BookmarkButton world={world} pageId={e.id} />}
            {isGM && !e.template && <PinOnMapButton entity={e} className="ghost" />}
            <PrintButton to={`${worldPath(worldId)}/print/e/${e.id}`} />
            <CopyPlayerLink entity={e} world={world} isGM={isGM} />
            {/* Someone else's world: what is on it can be reported (LAUNCH-4). */}
            {world?.shared && (
              <ReportButton className="ghost" about={{ kind: 'page', world, page: e }}>
                <Ico as={Flag} /> Report this page
              </ReportButton>
            )}
            {isGM && world && !e.template && e.type !== 'custom' && <NewPageLines world={world} type={e.type} />}
            {isGM && !e.template && <DuplicateButton entity={e} />}
            {isGM && !e.template && <MergeButton entity={e} />}
            {ownSheet && !e.template && <CopyToWorldButton entity={e} />}
            {isGM && <DeletePageButton entity={e} className="ghost danger" />}
          </span>
        </div>
      </div>
      {makeArms && isGM && world && (
        <Suspense fallback={null}>
          <ArmsMaker
            world={world}
            name={e.name}
            value={e.arms}
            onSave={(arms) => {
              setMakeArms(false)
              void saveArms(e, arms)
            }}
            onClose={() => setMakeArms(false)}
          />
        </Suspense>
      )}
      {!isGM && world && <MySuggestions world={world} entityId={e.id} entities={entities} />}
      {long && (
        <JumpRow targets={jumps} label="Parts of this page" className="page-jumps" help="pageJumps" />
      )}
      {e.template && (
        <p className="notice">
          <Ico as={Blueprint} /> This is a template <Help topic="templates" />: a starting point for new {lowerKind(typeLabel(e, world).many)}. It’s
          {' '}{words.hidden} and doesn’t show up in lists.
        </p>
      )}

      {isGM && world && <HeldPicturesBar world={world} page={e} />}
      {isGM && !e.template && world && <StillSaysLater page={e} world={world} />}
      {stockFirst && narrow && <StockTable holder={e} entities={entities} world={world} isGM={isGM} />}
      <div className="entity-layout">
        <div className="entity-main">
          {stockFirst && !narrow && <StockTable holder={e} entities={entities} world={world} isGM={isGM} />}
          {e.type === 'table' && (
            <div className="card">
              {!isGM && e.playersRoll && world?.shared?.memberOf ? (
                <SharedTableRoller world={world} tables={[e, ...entities.filter((x) => x.type === 'table' && x.id !== e.id)]} fixed={e} entities={entities} />
              ) : (
                <TableRoller tables={[e, ...entities.filter((x) => x.type === 'table' && x.id !== e.id)]} fixed={e} worldId={worldId} entities={entities} showSecrets={isGM} />
              )}
              {isGM && (e.tableDie || e.tableOnce || (e.playersRoll && !words.building)) && (
                <p className="small muted table-settings">
                  {[e.tableDie && `Roll ${e.tableDie}`, e.tableOnce && 'Each line once', e.playersRoll && !words.building && 'Players can roll this'].filter(Boolean).join(' · ')}
                </p>
              )}
              <ol className="table-entries numbered">
                {numberedLines(e, isGM, entities, isGM && e.tableOnce ? world?.gmScreen?.usedLines?.[e.id] : undefined).map((x, i) => (
                  <li key={i} className={x.used ? 'used' : undefined} title={x.used ? 'Used: comes up again once you start the table over' : undefined}>
                    <span className="table-line-number">{x.label}</span> {x.text}
                  </li>
                ))}
              </ol>
            </div>
          )}
          {e.body ? (
            <div className="entity-prose">
              <Markdown text={e.body} entities={entities} worldId={worldId} showSecrets={isGM} opening />
            </div>
          ) : isGM && !e.template ? (
            <button className="write-description" onClick={() => onEdit()}>
              <Ico as={PencilSimple} /> Write a description
            </button>
          ) : null}
          {e.playerBody && (
            <section className="player-written">
              <h2><Ico as={PenNib} /> In the player’s words</h2>
              <Markdown text={soft(e.playerBody)} entities={entities} worldId={worldId} showSecrets={false} playerWritten />
            </section>
          )}
          {gmNotes && (
            <div className="secret" id="page-gm-notes">
              <strong>
                <Ico as={Lock} /> {words.notes}
              </strong>
              <Markdown text={e.gmNotes} entities={entities} worldId={worldId} showSecrets />
            </div>
          )}
          {/* Lines to read out at the table: a game's (WORLDBUILDING-2). */}
          {isGM && world && !words.building && !e.template && e.type === 'npc' && <NpcLines world={world} entity={e} entities={entities} />}
          {(e.body || gmNotes) && <div className="fleuron" aria-hidden="true">❦</div>}
          {!e.template && e.type === 'quest' && <QuestBox quest={e} entities={entities} isGM={isGM} worldId={worldId} />}
          {e.type === 'pc' && <CharacterFame entity={e} worldId={worldId} />}
          {/* A progress clock is a game tool: a worldbuilding world keeps the ones a page has, and offers no new one. */}
          {!e.template && !(words.building && !e.clocks?.length) && <ClocksBox entity={e} isGM={isGM} worldId={worldId} noNew={words.building} />}
          {e.type !== 'item' && e.type !== 'pc' && e.type !== 'npc' && !e.template && !stockFirst && <StockTable holder={e} entities={entities} world={world} isGM={isGM} />}
          {!e.template && <FamilyMembers family={e} pages={entities} world={world} isGM={isGM} worldId={worldId} />}
          {!e.template && <RelationsBox entity={e} entities={entities} isGM={isGM} worldId={worldId} />}
          {world && <PlayerNotesBox world={world} entityId={e.id} entities={entities} />}
          {world && <AskGmBox world={world} entityId={e.id} />}
          {isGM && e.type === 'location' && <AddInside parent={e} />}
          {!isPlace(e) && <UnderIt page={e} kids={kin} branch={branch} world={world} isGM={isGM} worldId={worldId} />}
          {groups.map(([t, xs]) => (
            <section key={t}>
              <h2>
                <TypeIcon type={t} /> {kindLabel(t, worldId).many} here
              </h2>
              <ul className="entity-list">
                {xs.map((x) => (
                  <li key={x.id}>
                    <Link to={`${pagePath(worldId, x.id)}`}>{x.name}</Link> {isGM && <SeenMark entity={x} />}
                    {x.summary && <span className="muted"> · {x.summary}</span>}
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {backlinks.length > 0 && (
            <section id="page-mentioned">
              <h2>
                Mentioned in <span className="count">{backlinks.length}</span>
              </h2>
              <ul className={`entity-list mentioned ${backlinks.length > 6 ? 'many' : ''}`}>
                {mentions.map((x) => (
                  <li key={x.id}>
                    <Link to={`${pagePath(worldId, x.id)}`}>
                      <TypeIcon type={x.type} /> {x.name}
                    </Link>
                  </li>
                ))}
              </ul>
              {backlinks.length > MENTIONS && (
                <button type="button" className="ghost show-all" aria-expanded={allMentions} onClick={() => setAllMentions(!allMentions)}>
                  {allMentions ? 'Show fewer' : `Show all ${backlinks.length}`}
                </button>
              )}
            </section>
          )}
          {!e.template && <SessionMentions entity={e} sessions={sessions} worldId={worldId} isGM={isGM} />}
        </div>
        <aside className="entity-side" id="page-details">
          {cantKeep && e.imageId && !image && <p className="small muted">{CANT_KEEP_PICTURES}</p>}
          <div className="infobox">
            {image ? (
              <img className="portrait" src={image} alt={e.name} />
            ) : armsInBox ? (
              <ArmsPortrait borne={borne} world={world} worldId={worldId} name={e.name} onAdd={isGM && !e.template ? () => onEdit(EDIT_IMAGE) : undefined} onChange={isGM ? () => setMakeArms(true) : undefined} />
            ) : guide ? null : isGM && !e.template ? (
              <button className="portrait-placeholder" onClick={() => onEdit(EDIT_IMAGE)} title="Add a picture">
                <span aria-hidden="true">{lettered ? initials(e.name) : <PageIcon page={e} world={world} size="1em" />}</span>
                <small>Add a picture</small>
              </button>
            ) : (
              <div className="portrait-placeholder" aria-hidden="true">
                <span>{lettered ? initials(e.name) : <PageIcon page={e} world={world} size="1em" />}</span>
              </div>
            )}
            <dl className="facts">
              {e.type === 'pc' && !!e.inspiration && (
                <div>
                  <dt>Inspiration</dt>
                  <dd className="inspired">
                    <Ico as={Sparkle} /> {e.inspiration}
                  </dd>
                </div>
              )}
              {ancestors.length > 0 && (
                <div>
                  <dt>{e.type === 'location' ? 'Inside' : isPartOf(ancestors.at(-1)!, e) ? 'Part of' : e.type === 'event' ? 'Where' : 'Located in'}</dt>
                  <dd>
                    <Link to={`${pagePath(worldId, ancestors.at(-1)!.id)}`}>{ancestors.at(-1)!.name}</Link>
                  </dd>
                </div>
              )}
              {placeOf && (
                <div>
                  <dt>{e.type === 'event' ? 'Where' : 'Located in'}</dt>
                  <dd>
                    <Link to={pagePath(worldId, placeOf.id)}>{placeOf.name}</Link>
                  </dd>
                </div>
              )}
              {detailsUnderHeadings(details, pageSheet).map((g, n) => (
                <Fragment key={n}>
                  {g.name && (
                    <div className="fact-heading">
                      <dt>{g.name}</dt>
                      <dd />
                    </div>
                  )}
                  {g.details.map((f, i) => (
                    <div key={i} className={f.gm ? 'gm-field' : undefined}>
                      <dt>
                        {f.key}
                        {f.gm && <GmMark />}
                      </dt>
                      <dd>
                        <DetailValue detail={f} field={(!ownSheet && fieldFor(tilesSheet, f.key)) || fieldFor(pageSheet, f.key)} worldId={worldId} byId={pagesById} byName={ownSheet ? pagesByName : undefined} named={pagesByName} self={e.id} />
                      </dd>
                    </div>
                  ))}
                </Fragment>
              ))}
              {dressFrom && (
                <div className="dress-from">
                  <dt>Dress</dt>
                  <dd>
                    <DetailValue detail={{ ...dressFrom.detail, key: 'Dress' }} worldId={worldId} byId={pagesById} />
                    <small className="muted block">
                      as in <Link to={pagePath(worldId, dressFrom.from.id)}>{dressFrom.from.name}</Link>
                    </small>
                  </dd>
                </div>
              )}
              {(e.type === 'pc' || e.type === 'npc') && entities.some((x) => x.type === 'item' && x.heldBy === e.id) && (
                <div>
                  <dt>Carries</dt>
                  <dd>
                    {entities
                      .filter((x) => x.type === 'item' && x.heldBy === e.id)
                      .map((x, i) => (
                        <span key={x.id}>
                          {i > 0 && ', '}
                          <Link to={pagePath(worldId, x.id)}>{x.name}</Link>
                          {(x.quantity ?? 1) > 1 && ` (${x.quantity})`}
                        </span>
                      ))}
                  </dd>
                </div>
              )}
              {(ownMaps.length > 0 || pins.length > 0) && (
                <div>
                  <dt>Maps</dt>
                  <dd>
                    {ownMaps.map((m) => (
                      <Link key={m.id} className="block" to={`${worldPath(worldId)}/maps/${m.id}`}>
                        <Ico as={MapTrifold} /> Open {m.name}
                      </Link>
                    ))}
                    {pins.map(({ pin, map }) => (
                      <Link key={pin.id} className="block" to={`${worldPath(worldId)}/maps/${map.id}?pin=${pin.id}`}>
                        <Ico as={MapPin} /> On {map.name}
                      </Link>
                    ))}
                  </dd>
                </div>
              )}
            </dl>
          </div>
          {e.type === 'pc' && world && <CharacterOwnerBox entity={e} world={world} />}
          {e.type === 'pc' && world && <WantsBox entity={e} world={world} isGM={isGM} sessions={sessions} />}
          {(e.tags.length > 0 || (isGM && !!e.gmTags?.length)) && (
            <div className="tags">
              {e.tags.map((t) => (
                <TagLink key={t} worldId={worldId} tag={t} />
              ))}
              {isGM &&
                e.gmTags?.map((t) => (
                  <TagLink key={`gm-${t}`} worldId={worldId} tag={t} className="tag gm" title={`${words.hidden}. Every page tagged “${t}”`}>
                    <Ico as={Lock} /> <span className="sr-only">{words.hidden}: </span>
                    {t}
                  </TagLink>
                ))}
            </div>
          )}
        </aside>
      </div>
    </div>
  )
}

/** "today", "yesterday", "3 days ago", else the date: when a page last changed. */
/** A tick box detail on the page ("2 / 6"), as boxes. */
function ShownTicks({ value, field }: { value: string; field: SheetField }) {
  const t = ticksOf(value, field.boxes)
  return <TickBoxes n={t.n} max={t.max || field.boxes || 3} label={field.name} />
}

/**
 * What a detail says, as its kind shows it: a link you can follow, one of a list as a chip, a tick,
 * boxes, or just the words. `byName` (the GM's own pages) lets a link typed as plain words find its page.
 * `named` (the pages the reader has, by name) makes words that are exactly a page's name a link to it
 * (PAGES-14: “Faction: The Barge Clans”), never to the page itself; a reader only has pages they may see.
 */
export function DetailValue({
  detail: d,
  field,
  worldId,
  byId,
  byName,
  named,
  self,
}: {
  detail: Detail
  field?: SheetField
  worldId: string
  byId: Map<string, Entity>
  byName?: Map<string, Entity>
  named?: Map<string, Entity>
  self?: string
}) {
  if (field?.kind === 'ticks') return <ShownTicks value={d.value} field={field} />
  if (d.to || field?.kind === 'link') {
    const page = linkedPage(d, byId, field?.kind === 'link' ? byName : undefined)
    if (page) return <Link to={pagePath(worldId, page.id)}>{page.name}</Link>
  }
  // A Dress detail that names a period or a people links to what was worn then (src/fashion.ts).
  const dress = isDressKey(d.key) ? dressLink(d.value) : undefined
  if (field?.kind === 'pick' && d.value.trim()) {
    const c = pickColour(field.options, d.value)
    return (
      <>
        <span className={`tag pick-chip ${c === undefined ? '' : `pick-${c}`}`}>{d.value}</span>
        {dress && <DressOut link={dress} />}
      </>
    )
  }
  if (field?.kind === 'check' && isTicked(d.value))
    return (
      <span className="ticked">
        <Ico as={Check} /> Yes
      </span>
    )
  // A Source detail that names a museum's object links to it there (src/realObjects.ts); its words are shown without the address.
  const source = isSourceKey(d.key) ? sourceLink(d.value) : undefined
  const same = !field || field.kind === 'text' ? named?.get(d.value.trim().toLowerCase()) : undefined
  if (same && same.id !== self && !source && !dress) return <Link to={pagePath(worldId, same.id)}>{d.value}</Link>
  return (
    <>
      {source ? source.words : d.value}
      {dress && <DressOut link={dress} />}
      {source && <SourceOut link={source} />}
    </>
  )
}

function editedAgo(at: number) {
  const day = (t: number) => Math.floor((t - new Date(t).getTimezoneOffset() * 60000) / 86400000)
  const days = day(Date.now()) - day(at)
  if (days <= 0) return 'today'
  if (days === 1) return 'yesterday'
  if (days < 14) return `${days} days ago`
  return `on ${new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: days > 300 ? 'numeric' : undefined })}`
}

/** The kinds of page offered a Dress detail: people, and the peoples, houses and places they take theirs from. */
const DRESSED = new Set<EntityType>(['npc', 'pc', 'faction', 'location', 'custom'])

/** Enter in a single-line box shouldn't save the whole page and close the editor. */
const noEnter = (ev: { key: string; preventDefault: () => void }) => ev.key === 'Enter' && ev.preventDefault()

/** What differs between two copies of a page: only these fields are written when the editor saves. */
function changes(from: Entity, to: Entity): Partial<Entity> {
  const a = from as unknown as Record<string, unknown>
  const b = to as unknown as Record<string, unknown>
  const out: Record<string, unknown> = {}
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)]))
    if (k !== 'updatedAt' && JSON.stringify(a[k]) !== JSON.stringify(b[k])) out[k] = b[k]
  return out as Partial<Entity>
}

/** “ Its map pin now reads “Ford Row”.”, for a rename's note (nothing when no pin changed). */
const pinsNote = (n: number, name: string) => (n ? ` ${n === 1 ? 'Its map pin now reads' : `Its ${n} map pins now read`} “${name.trim()}”.` : '')

/** True when the editor's choice would show a GM-only page to every player (a new page saved as shown counts too). */
const revealsPage = (opened: Entity, d: Entity) => !d.template && d.visibility === 'players' && opened.visibility !== 'players'

/** An unsaved edit is kept on this device while you type, so leaving the page by mistake doesn't lose it. */
const draftKey = (id: string) => `codex.draft.${id}`
function readDraft(id: string): { base: Entity; d: Entity; at: number } | null {
  try {
    const raw = localStorage.getItem(draftKey(id))
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}
function clearDraft(id: string) {
  try {
    localStorage.removeItem(draftKey(id))
  } catch {
    // Storage blocked: nothing was kept anyway.
  }
}

/**
 * Writes what changed in the editor (from `opened` to `d`) on top of the page as it is now, so
 * edits made meanwhile elsewhere survive. Returns the page as it was before, for Undo (null if it's new).
 */
async function writeChanges(opened: Entity, d: Entity, world: World | null | undefined) {
  const before = (await db.entities.get(opened.id)) ?? null
  const current = before ?? opened
  // A detail row added and left blank isn't kept (one with only its name is: a sheet or a template to fill in).
  const blank = (x: Detail) => !x.key.trim() && !x.value.trim() && !x.to && !x.when
  const mine = changes(opened, d.fields.some(blank) ? { ...d, fields: d.fields.filter((x) => !blank(x)) } : d)
  const merged = { ...current, ...mine, updatedAt: Date.now() }
  if ('name' in mine) merged.name = d.name.trim() || 'Untitled'
  // A new calendar date puts the event in its place on the timeline; an unchanged one keeps its order among same-day events.
  if ('eventWhen' in mine && merged.type === 'event' && merged.eventWhen && world?.calendar) merged.eventOrder = toDays(world.calendar, merged.eventWhen)
  // An end only means something after a start: without one, or on or before it, there's no span to keep.
  if (merged.eventEnd && (!merged.eventWhen || !world?.calendar || toDays(world.calendar, merged.eventEnd) <= toDays(world.calendar, merged.eventWhen))) merged.eventEnd = undefined
  // A new kind: a page can only be under a page of its own kind (or in a place), so whatever no
  // longer fits moves up a level (see afterKindChange).
  const moved = ('type' in mine || 'customType' in mine) && !merged.template ? afterKindChange(merged, await db.entities.where({ worldId: merged.worldId }).toArray()) : []
  const self = moved.find((m) => m.id === merged.id)
  if (self) merged.parentId = self.to
  const under = moved.filter((m) => m.id !== merged.id)
  // A detail the sheet says is a link, typed as a page's name, is saved as a link to that page.
  if ('fields' in mine && world && !merged.template) {
    const sheet = sheetFor(world, sheetKindOf(merged), undefined)
    if (sheet.some((x) => x.kind === 'link')) {
      const pages = await db.entities.where({ worldId: merged.worldId }).filter((e) => !e.template && e.id !== merged.id).toArray()
      merged.fields = adoptLinks(merged.fields, (key) => fieldFor(sheet, key)?.kind === 'link', nameIndex(pages))
    }
  }
  await saveEntity(merged)
  await db.transaction('rw', db.entities, async () => {
    for (const m of under) await db.entities.update(m.id, { parentId: m.to, updatedAt: Date.now() })
  })
  clearDraft(opened.id)
  dropHeldPage(opened.id)
  // Renamed: links to the old name (and :::for passages, for a player character) follow it.
  // A page revealed by this same save is renamed as the GM-only page it was: the reveal has an Undo, and
  // sync sends pins and other pages at once, so its new name must not reach a pin or a link players can
  // read before the reveal is past taking back (the old name stays one of its nicknames, so links hold).
  const named = current.visibility === 'gm' && merged.visibility !== 'gm' ? { ...merged, visibility: current.visibility } : merged
  const renamed = merged.template ? '' : await renameLinks(opened.worldId, current, named)
  // Its map pins that still read the old name read the new one (never a token: see renamePins).
  const pins = merged.template ? [] : await renamePins(opened.worldId, current, named)
  return { before, merged, renamed, under, pins }
}

/**
 * Says which pages moved up a level when a page changed kind, with Undo to put them back under it.
 * `unsave` is for an editor left without Save: the one note then says the changes were saved too,
 * and its Undo takes them back as well (the pages under it first, then the page itself).
 */
function sayMoved(merged: Entity, under: { id: string; from?: string }[], world: World | null | undefined, unsave?: () => Promise<unknown>) {
  if (!under.length) return
  const one = typeLabel(merged, world).one
  const kind = /^[A-Z]{2}/.test(one) ? one : one.toLowerCase()
  const now = `is now ${/^([aeiou]|NPC)/i.test(kind) ? 'an' : 'a'} ${kind} page, so the ${under.length === 1 ? 'page' : `${under.length} pages`} under it moved up a level.`
  toast(unsave ? `Saved your changes to “${merged.name}”. It ${now}` : `“${merged.name}” ${now}`, async () => {
    await db.transaction('rw', db.entities, async () => {
      for (const m of under) await db.entities.update(m.id, { parentId: m.from, updatedAt: Date.now() })
    })
    await unsave?.()
  })
}

/** The editor's Image part: “Add a picture” on a page opens the editor there (`?edit=1&at=edit-image`). */
const EDIT_IMAGE = 'edit-image'
/** The editor's parts, for its jump row (the owner's 10a: Text · Details · Picture and arms · Tags) and for opening it at one. */
const EDIT_PARTS = [
  { id: 'edit-text', label: 'Text' },
  { id: 'edit-details', label: 'Details' },
  { id: EDIT_IMAGE, label: 'Picture and arms' },
  { id: 'edit-tags', label: 'Tags' },
]

/**
 * The page editor. Nothing typed here is lost: Save writes it; leaving any other way (a link, Back,
 * another screen) saves it too, with Undo; closing the tab asks first, and the draft is also kept on
 * this device. A new page (`held`) is only added to the world once there's something to keep.
 */
function EntityEditor({ entity, fresh, held = false, onDone, onMade }: { entity: Entity; fresh: boolean; held?: boolean; onDone: () => void; /** A new page has been saved for the first time. */ onMade: (id: string) => void }) {
  const { worldId, world } = useWorld()
  const words = useWords()
  const { ask: askReview, dialog: reviewDialog } = useReview()
  const navigate = useNavigate()
  // Opened at one of its parts (“Add a picture” names the Image part, a long way down the
  // form): go there, and once more when the text boxes above it have settled.
  const [search] = useSearchParams()
  const [arrive] = useState(() => search.get('at'))
  useEffect(() => {
    if (!arrive || !EDIT_PARTS.some((p) => p.id === arrive)) return
    const frame = requestAnimationFrame(() => jumpTo(arrive))
    const later = setTimeout(() => jumpTo(arrive), 250)
    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(later)
    }
  }, [arrive])
  // The page as it was when the editor opened. Saving writes only what you changed from this, on top of
  // the page as it is now, so edits that arrived meanwhile (a player, a co-GM, another device) survive.
  // Ctrl+S saves and stays (PAGES-47): what was saved is then what the rest is measured from.
  const [opened, setOpened] = useState(entity)
  const [d, setD] = useState<Entity>(entity)
  const entities = useVisibleEntities(worldId)
  // "As players see it" knows only the pages players can see: a link to any other is drawn as they get it.
  const playersPages = useMemo(() => entities.filter((e) => e.visibility === 'players' && !e.template), [entities])
  // Whose arms the page would show with none of its own, as it is being written (src/arms/bearer.ts).
  const lent = useMemo(() => (readArms(d.arms) ? undefined : armsBearers(entities, world, false)(d)?.from), [entities, world, d])
  const image = useAssetUrl(d.imageId)
  const set = <K extends keyof Entity>(k: K, v: Entity[K]) => setD((x) => ({ ...x, [k]: v }))
  // The words the date boxes wrote for a year alone, so they can be changed again as the year is typed.
  const yearWords = useRef<string | undefined>(undefined)
  const [holderPick, setHolderPick] = useState(false)
  // The detail row just added, and which of its two boxes is ready to type in.
  const [added, setAdded] = useState<{ i: number; part: 'key' | 'value' }>()
  const [pickImage, setPickImage] = useState(false)
  const [findObject, setFindObject] = useState(false)
  const [makeArms, setMakeArms] = useState(false)
  const campaigns = useCampaigns(worldId)
  // The sheet for this kind of page (World settings › Kinds of page): its details come first, ready to fill in.
  const system = useGameSystem(world, d.campaignId)
  const sheet = world && !d.template ? crewBoxes(withHeadings(sheetFor(world, sheetKindOf(d), system)), d, system) : []
  const onSheet = sheetMatches(d.fields, sheet)
  // The day in the world a GM-only page reveals itself on is kept with the GM's screen, never on the
  // page (players would learn it), so it is a draft of its own here: picked in the editor, written on
  // Save after the reveal review, thrown away by Cancel (PAGES-1). `picked` is null until it is touched.
  const storedDay = world?.gmScreen?.revealOn?.[entity.id]
  const [picked, setPicked] = useState<{ day: CalDate | undefined } | null>(null)
  const day = picked ? picked.day : storedDay
  const dayChanged = !!picked && !sameDay(picked.day, storedDay)
  const pageChanged = JSON.stringify(d) !== JSON.stringify(opened)
  const dirty = pageChanged || dayChanged
  const [saving, setSaving] = useState(false)
  const changedElsewhere = !saving && entity.updatedAt > opened.updatedAt
  const [kept, setKept] = useState(() => {
    const k = readDraft(entity.id)
    return k && Object.keys(changes(k.base, k.d)).length ? k : null
  })

  useEffect(() => {
    if (!dirty) return
    const warn = (ev: BeforeUnloadEvent) => ev.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
  useEffect(() => {
    if (!dirty) return
    const t = setTimeout(() => {
      try {
        localStorage.setItem(draftKey(entity.id), JSON.stringify({ base: opened, d, at: Date.now() }))
      } catch {
        // Storage full or blocked: the edit just isn't kept.
      }
    }, 600)
    return () => clearTimeout(t)
  }, [dirty, d, entity.id, opened])

  // What leaving saves: kept up to date for the moment the editor closes.
  const leaving = useRef({ d, dirty, opened, closed: false, day: undefined as { day: CalDate | undefined; was: CalDate | undefined } | undefined })
  useEffect(() => {
    leaving.current.d = d
    leaving.current.opened = opened
    leaving.current.dirty = pageChanged
    leaving.current.day = dayChanged ? { day: picked!.day, was: storedDay } : undefined
  }, [d, opened, pageChanged, dayChanged, picked, storedDay])
  useEffect(() => {
    const keep = () => {
      if (!leaving.current.dirty) return
      try {
        localStorage.setItem(draftKey(entity.id), JSON.stringify({ base: leaving.current.opened, d: leaving.current.d, at: Date.now() }))
      } catch {
        // As below.
      }
    }
    window.addEventListener('pagehide', keep)
    return () => {
      window.removeEventListener('pagehide', keep)
      const { d: typed, dirty: changed, closed, day: pickedDay, opened } = leaving.current
      if (closed) return
      // A date to reveal it on is never set unasked either (the review comes with Save): a real date
      // newly picked is left as the page had it, a day in the world isn't written, and the note says so.
      // Taking a day off is the safe way round, so that is done, with Undo.
      const undated = (typeof typed.revealAt === 'number' && typed.revealAt !== opened.revealAt) || !!pickedDay?.day
      const dayOff = pickedDay && !pickedDay.day ? pickedDay.was : undefined
      // (both at once when the GM went from a day in the world to a real date: the old day is gone and the new date isn't set)
      const notSet =
        undated && dayOff
          ? ' The day in the world it was to be revealed on was taken off, and the new date wasn’t set: edit the page and press Save to set one.'
          : undated
            ? ` Its reveal date wasn’t set: edit the page and press Save to set it.`
            : dayOff
              ? ' Its reveal date was taken off.'
              : ''
      if (dayOff) void setRevealOnDay(opened.worldId, opened.id, undefined)
      const dayBack = dayOff ? () => setRevealOnDay(opened.worldId, opened.id, dayOff) : undefined
      if (!changed) {
        const name = opened.name.trim() || 'Untitled'
        if (dayOff) toast(`“${name}” has no reveal date now.`, dayBack)
        else if (pickedDay?.day) toast(`“${name}” is as it was.${notSet}`)
        return
      }
      // Left without Save or Cancel (a link, Back, another screen): keep what was typed, with Undo.
      // A page switched to players on the way out is never revealed unasked: there's no review to
      // show once the editor has gone, so it is kept as it was and the note says so.
      const unrevealed = revealsPage(opened, typed)
      const asWas = unrevealed ? { ...typed, visibility: opened.visibility } : typed
      const last = undated ? { ...asWas, revealAt: opened.revealAt } : asWas
      void writeChanges(opened, last, world).then(
        ({ before, merged, under, pins }) => {
          const unsave = async () => {
            await dayBack?.()
            if (!before) return db.entities.delete(merged.id)
            await db.entities.put(before)
            // Renamed on the way out: the links that followed the new name go back to the old one too.
            if (!merged.template && before.name.trim() !== merged.name.trim()) {
              await renameLinks(merged.worldId, merged, before)
              await renamePins(merged.worldId, merged, before)
            }
          }
          // A new kind that moved pages up a level: one note says both, and its Undo takes both back.
          if (under.length) sayMoved(merged, under, world, unsave)
          else
            toast(
              `Saved your changes to “${merged.name}”.${pinsNote(pins.length, merged.name)}${
                unrevealed ? ` It is still ${words.building ? 'private' : 'GM only'}: use ${words.building ? '“Make public…”' : '“Reveal…”'} on the page to show it.` : ''
              }${notSet}`,
              unsave,
            )
        },
        // What was typed is kept on this device (the draft), and offered next time the editor opens.
        (err) => {
          keep()
          saveFailed(`your changes to “${last.name.trim() || 'this page'}” (what you typed is offered again next time you edit it)`, err)
        },
      )
    }
    // Once per editor: `world` is what it opened with, and the page as it was last saved is in `leaving`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const save = async (stay = false) => {
    // Switched from GM only to players: the same review a reveal gets everywhere else (src/reveal.tsx),
    // then a note with Undo. Cancel goes back to the editor with nothing saved.
    let toSave = d
    const reveal = revealsPage(opened, d)
    if (reveal) {
      const now = (await db.entities.get(opened.id)) ?? opened
      // (the world's pages read now: the screen's own list is empty until it has loaded, and an empty list warns of no name)
      const { see, kept, warn } = await pageReveal({ ...now, ...changes(opened, d) }, await db.entities.where({ worldId: opened.worldId }).filter((e) => !e.template).toArray())
      const answer = await askReview({
        title: words.building ? `Make “${d.name.trim() || 'Untitled'}” public?` : `Reveal “${d.name.trim() || 'Untitled'}” to players?`,
        note: opened.revealedTo?.length ? 'It was revealed to some players by name. This lets every player read it.' : undefined,
        see,
        kept,
        warn,
        confirm: words.building ? 'Save and make it public' : 'Save and reveal to players',
        others: [{ label: words.building ? 'Save, but keep it private' : 'Save, but keep it GM only', value: 'keep' }],
      })
      if (!answer) return
      toSave = answer === 'keep' ? { ...d, visibility: opened.visibility } : { ...d, revealAt: undefined }
      if (answer === 'keep') setD(toSave)
    }
    const revealing = reveal && toSave.visibility === 'players'
    // A date to reveal it on (a day in the world, or a real date and time) is a reveal too: setting one,
    // or moving it, opens the same review with the same warning about GM-only names (PAGES-2). A date
    // already there and only kept isn't asked about again on every save, unless this edit names a
    // GM-only page the text didn't name before: the review once said what players would read, and
    // that has changed. (Names that arrive any other way are told on the day: worldDate.ts.)
    // (revealed, by this Save or before it, a day it was waiting for has done its job: it is taken off
    // with the page, so hiding the page again later starts clean; Undo below puts it back)
    let dayToSave: typeof picked = toSave.visibility === 'players' && !toSave.template ? { day: undefined } : picked
    const cal = cleanCalendar(world?.calendar)
    const onDay = dayToSave ? dayToSave.day : storedDay
    if (!revealing && toSave.visibility === 'gm' && !toSave.template && !words.building && (typeof toSave.revealAt === 'number' || (onDay && cal))) {
      const newAt = typeof toSave.revealAt === 'number' && toSave.revealAt !== opened.revealAt
      const newDay = !!onDay && !!cal && !sameDay(onDay, storedDay)
      const now = (await db.entities.get(opened.id)) ?? opened
      const page = { ...now, ...changes(opened, toSave) }
      // (the world's pages read now, not the screen's list, which is empty until it has loaded)
      const all = await db.entities.where({ worldId: opened.worldId }).filter((e) => !e.template).toArray()
      // (everything that goes out with the page, its details and short lines too, as the review itself looks: digest 1 G)
      const named = (e: Entity) => [...namesRevealed([e], all), ...handMarked([e.summary, e.body, ...e.fields.filter((f) => !f.gm).flatMap((f) => [f.key, f.value])])]
      const before = new Set(named(opened).map((n) => n.toLowerCase()))
      const added = newAt || newDay ? [] : named(page).filter((n) => !before.has(n.toLowerCase()))
      if (newAt || newDay || added.length) {
        const byDay = newDay || (!newAt && !!onDay && !!cal)
        const when = byDay ? formatDate(cal!, onDay!, false) : revealDay(toSave.revealAt!)
        // (the world's date may have been taken off since the day was set: then nothing moves, so nothing happens)
        const today = cal?.today
        const how = byDay
          ? !today
            ? 'The world has no date of its own now, so nothing happens until it has one again and you move it onto or past that day.'
            : toDays(cal!, onDay!) > toDays(cal!, today)
              ? 'It happens by itself when you move the world’s date onto or past that day.'
              : 'That day isn’t after today in the world, so it happens the next time you move the date on.'
          : toSave.revealAt! <= Date.now()
            ? 'That time has passed: players get it as soon as you save.'
            : 'Players get it then by themselves, even if your app is closed.'
        const { see, kept: stays, warn } = await pageReveal(page, all)
        const had = typeof opened.revealAt === 'number' || !!storedDay
        const answer = await askReview({
          title: `Reveal “${d.name.trim() || 'Untitled'}” to players on ${when}?`,
          note: added.length ? `This page already reveals itself then. Since that was set, you have written ${added.length === 1 ? 'something' : 'things'} in it that may be meant for you alone (above). ${how}` : how,
          see,
          kept: stays,
          warn,
          confirm: added.length ? 'Save and keep the date' : 'Save and set the date',
          others: [added.length ? { label: 'Save, and take the date off', value: 'off' } : { label: had ? 'Save, but leave the date as it was' : 'Save, with no reveal date', value: 'was' }],
        })
        if (!answer) return
        if (answer === 'was') {
          toSave = { ...toSave, revealAt: opened.revealAt }
          dayToSave = null
        }
        if (answer === 'off') {
          toSave = { ...toSave, revealAt: undefined }
          dayToSave = { day: undefined }
        }
        if (answer !== 'ok') {
          setD(toSave)
          setPicked(dayToSave)
        }
      }
    }
    leaving.current.closed = true
    let renamed: string
    if (stay) setSaving(true)
    try {
      let merged: Entity, under: { id: string; from?: string }[], before: Entity | null, pins: string[]
      ;({ renamed, merged, under, before, pins } = await writeChanges(opened, toSave, world))
      // The day in the world, with the page it belongs to (read again: the world may have changed while the review was up).
      const dayWas = (await db.worlds.get(opened.worldId))?.gmScreen?.revealOn?.[opened.id]
      if (dayToSave && !sameDay(dayToSave.day, dayWas)) await setRevealOnDay(opened.worldId, opened.id, dayToSave.day)
      if (revealing) {
        // One note says both, and its Undo puts the page back as it was before it was revealed, with
        // the date it was waiting for (unless the GM took that off in this very edit).
        const was = before?.visibility ?? 'gm'
        const wasAt = d.revealAt === before?.revealAt ? before?.revealAt : undefined
        const dayBack = !picked || sameDay(picked.day, dayWas) ? dayWas : undefined
        toast(words.building ? `Saved “${merged.name}”. It is public.` : `Saved “${merged.name}” and revealed it to players.`, async () => {
          await db.entities.update(merged.id, { visibility: was, revealAt: wasAt, updatedAt: Date.now() })
          if (was === 'gm' && dayBack) await setRevealOnDay(opened.worldId, opened.id, dayBack)
          if (under.length)
            await db.transaction('rw', db.entities, async () => {
              for (const m of under) await db.entities.update(m.id, { parentId: m.from, updatedAt: Date.now() })
            })
        })
      } else if (pins.length && !under.length) {
        // Renamed: say that its map pins follow, with Undo for them (the page's own name stays as saved).
        const from = opened.name.trim()
        toast(`Saved “${merged.name}”.${pinsNote(pins.length, merged.name)}`, () =>
          db.transaction('rw', db.pins, async () => {
            for (const id of pins) await db.pins.where('id').equals(id).filter((p) => p.label === merged.name.trim()).modify({ label: from })
          }),
          pins.length === 1 ? 'Keep the old label' : 'Keep the old labels',
        )
      } else sayMoved(merged, under, world)
      if (fresh) onMade(merged.id)
      if (stay) {
        // Read again: a rename keeps the old name as a nickname, and a link typed as a name is now a link.
        const saved = (await db.entities.get(merged.id)) ?? merged
        setOpened(saved)
        setD((now) => {
          const mine = changes(d, now)
          // (a row of details still being filled in isn't on the saved page: it stays in its place)
          const rows = now.fields.some((f) => !f.key.trim() && !f.value.trim()) ? { fields: now.fields } : {}
          // A name or a line with a space just typed after it stays as it is in the box.
          const name = now.name.trim() === saved.name ? { name: now.name } : {}
          return { ...saved, ...rows, ...name, ...mine }
        })
        setPicked(null)
        setKept(null)
        leaving.current.closed = false
      }
    } catch (err) {
      // Still open, with what was typed, so Save can be pressed again once there's room.
      leaving.current.closed = false
      saveFailed(`“${d.name.trim() || 'this page'}”`, err)
      return
    } finally {
      if (stay) setSaving(false)
    }
    // Links left as they were: a note that stays until it is closed, above the Undo note rather than in its place.
    if (renamed) warnUntilClosed(renamed)
    markSaved()
    if (!stay) onDone()
  }
  // Ctrl+S (⌘S on a Mac) saves and keeps you writing. One save at a time; a question over the page has the keys to itself.
  const keySave = useRef<{ save: () => Promise<void>; unsaved: boolean; busy: boolean }>({ save: async () => {}, unsaved: false, busy: false })
  useEffect(() => {
    keySave.current.save = () => save(true)
    keySave.current.unsaved = dirty || held
  })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 's') return
      e.preventDefault()
      const k = keySave.current
      if (k.busy || e.repeat || document.querySelector('[role="dialog"]')) return
      if (!k.unsaved) return markSaved()
      k.busy = true
      void k.save().finally(() => (k.busy = false))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const cancel = async () => {
    if (
      dirty &&
      (await askReview({
        title: 'Throw away your changes?',
        note: 'What you changed on this page since you started editing isn’t saved yet. Thrown away, it can’t be brought back.',
        confirm: 'Throw away my changes',
        cancel: 'Keep editing',
        danger: true,
      })) !== 'ok'
    )
      return
    leaving.current.closed = true
    clearDraft(entity.id)
    // A brand-new page goes away again, so Cancel doesn't leave clutter behind.
    if (held) dropHeldPage(entity.id)
    if (fresh) {
      if (!held) await db.entities.delete(entity.id)
      navigate(typePath(worldId, entity.type, entity.customType), { replace: true })
      return
    }
    onDone()
  }
  const saveAsTemplate = async () => {
    const t: Entity = { ...templateOf(d), name: d.name.trim() || 'Untitled', template: true }
    await db.entities.add(t)
    toast(`Saved “${t.name}” as a template. Choose it next time you make a new ${typeLabel(d, world).one.toLowerCase()}. Templates are listed in World settings.`)
  }

  return (
    <div className="page">
      <form
        className="form editor"
        onSubmit={(ev) => {
          ev.preventDefault()
          save()
        }}
      >
        <div className="editor-top">
          {d.template ? (
            <span className="muted small"><Ico as={Blueprint} /> Template <Help topic="templates" /></span>
          ) : (
            <div className="segmented vis-choice" role="group" aria-label="Who can read this page">
              <button type="button" className={d.visibility === 'gm' ? 'on' : ''} aria-pressed={d.visibility === 'gm'} onClick={() => set('visibility', 'gm')}>
                <Ico as={Lock} /> {words.hidden}
              </button>
              <button type="button" className={d.visibility === 'players' ? 'on' : ''} aria-pressed={d.visibility === 'players'} onClick={() => set('visibility', 'players')}>
                <Ico as={Eye} />
                {/* (a phone takes the short words where the long ones would break over two lines: .vis-choice in src/index.css) */}
                {words.shownShort === words.shown ? words.shown : <><span className="words-long">{words.shown}</span><span className="words-short">{words.shownShort}</span></>}
              </button>
            </div>
          )}
          {!d.template && <Help topic="visibility" keep />}
        </div>
        <header className="page-header">
          <div className="title-block">
            <h1 className="sr-only">Editing {d.name || `a new ${lowerKind(typeLabel(d, world).one)}`}</h1>
            <input
              className="title-input"
              aria-label={`Name of this ${lowerKind(typeLabel(d, world).one)}`}
              value={d.name}
              onChange={(ev) => set('name', ev.target.value)}
              placeholder={`Name this ${lowerKind(typeLabel(d, world).one)}`}
              autoFocus={fresh}
              onFocus={fresh ? (ev) => ev.target.select() : undefined}
            />
            <div className="row small aliases">
              <span className="muted">
                Also called <Help topic="aliases" keep />
              </span>
              <TagInput tags={d.aliases ?? []} onChange={(t) => set('aliases', t.length ? t : undefined)} placeholder="Add a nickname…" />
            </div>
            {/* A player character's new name that another's shares: secret passages "for" either would reach both players. */}
            {d.type === 'pc' && !d.template && d.name.trim() !== opened.name.trim() && <NameClashNotice clashes={nameClashes(d.name, entities, d.id)} />}
          </div>
        </header>
        <JumpRow targets={bearsArms(d, world) || readArms(d.arms) ? EDIT_PARTS : EDIT_PARTS.map((p) => (p.id === EDIT_IMAGE ? { ...p, label: 'Picture' } : p))} label="Parts of the editor" className="edit-jumps" help="editJumps" />
        {kept && !dirty && (
          <p className="notice">
            You have unsaved changes to this page from {new Date(kept.at).toLocaleString()}.{' '}
            <button
              type="button"
              onClick={() => {
                setD({ ...entity, ...changes(kept.base, kept.d) })
                setKept(null)
              }}
            >
              Restore them
            </button>{' '}
            <button
              type="button"
              className="ghost"
              onClick={() => {
                const was = kept
                clearDraft(entity.id)
                setKept(null)
                toast('Unsaved changes thrown away.', () => {
                  try {
                    localStorage.setItem(draftKey(entity.id), JSON.stringify(was))
                  } catch {
                    // Storage blocked: they come back on screen only.
                  }
                  setKept(was)
                })
              }}
            >
              Throw them away
            </button>
          </p>
        )}
        {changedElsewhere && (
          <p className="notice">
            This page was changed somewhere else while you were editing (another device, a co-GM or a player). When you save, only what you changed here is written, on top of their changes.
          </p>
        )}
        {d.visibility === 'gm' && !d.template && world && !words.building && (
          <RevealToPicker world={world} entities={entities} value={d.revealedTo ?? []} onChange={(ids) => set('revealedTo', ids.length ? ids : undefined)} />
        )}
        {d.visibility === 'gm' && !d.template && !words.building && <RevealOnField value={d.revealAt} onChange={(t) => set('revealAt', t)} day={day} onDay={(x) => setPicked({ day: x })} world={world} pageId={d.id} />}
        {!d.template && words.building && (
          <p className="muted small secrets-explained">
            <Ico as={d.visibility === 'gm' ? Lock : Eye} />{' '}
            {d.visibility === 'gm'
              ? 'Private: only you see this page. It stays out of any wiki you share.'
              : 'Public: this page is in the wiki if you share this world. Private notes, private passages, and details and tags with the lock stay yours.'}{' '}
            <Help topic="building" />
          </p>
        )}
        {!d.template && !words.building && (
          <details className="secrets-explained">
            <summary>
              <Ico as={Lock} /> What players see of this page {d.visibility === 'gm' ? '(nothing yet: it’s GM only)' : ''}
            </summary>
            <div className="grid-2 small">
              <div>
                <strong>
                  <Ico as={Eye} /> Once it’s revealed
                </strong>
                <ul>
                  <li>The name, summary and description</li>
                  <li>Details and tags, except the ones marked GM only</li>
                  <li>A “Secret for…” passage: only the characters it names</li>
                </ul>
              </div>
              <div>
                <strong>
                  <Ico as={Lock} /> Never
                </strong>
                <ul>
                  <li>GM notes (below the description)</li>
                  <li>GM-only passages in the description (the <Ico as={Lock} /> GM-only passage button)</li>
                  <li>Details with the <Ico as={Lock} /> lock, and GM-only tags</li>
                </ul>
              </div>
            </div>
            <Help topic="secrets" />
          </details>
        )}
        <div className="grid-2">
          <label>
            Kind
            <select
              value={d.type === 'custom' ? `custom:${d.customType}` : d.type}
              onChange={(ev) => {
                const v = ev.target.value
                // A page that becomes a quest starts as a hook, as a new one does.
                setD((x) => {
                  const next: Entity = {
                    ...(v.startsWith('custom:') ? { ...x, type: 'custom', customType: v.slice(7) } : { ...x, type: v as EntityType, customType: undefined }),
                    ...(v === 'quest' && !x.questStatus ? { questStatus: 'open' as const } : {}),
                  }
                  // Part of a page of the old kind: it moves up to the nearest page that can hold it.
                  const self = afterKindChange(next, entities).find((m) => m.id === x.id)
                  return self ? { ...next, parentId: self.to } : next
                })
              }}
            >
              {kindsFor(PICKER_TYPES, words.building, d.type).map((t) => (
                <option key={t} value={t}>
                  {typeLabel({ type: t }, world).one}
                </option>
              ))}
              {world?.customTypes?.map((c) => (
                <option key={c.id} value={`custom:${c.id}`}>
                  {c.icon} {c.one}
                </option>
              ))}
              {d.type === 'custom' && !world?.customTypes?.some((c) => c.id === d.customType) && <option value={`custom:${d.customType}`}>(removed type)</option>}
            </select>
          </label>
          <ParentFields d={d} opened={opened} entities={entities} onPick={(id) => set('parentId', id)} />
          {d.type === 'event' && (
            <>
              {world?.calendar && (
                <label>
                  <span>
                    Date on the calendar <Help topic="calendar" />
                  </span>
                  <CalDateInput
                    calendar={world.calendar}
                    value={d.eventWhen}
                    onChange={(v) =>
                      setD((x) => {
                        if (!v) return { ...x, eventWhen: undefined }
                        // The date picked decides: words that only gave a year give way to it, and it goes in the age it falls in.
                        const words = x.eventDate && (x.eventDate === yearWords.current || justAYear(x.eventDate)) ? undefined : x.eventDate
                        const age = ageOfDate({ eventWhen: v, eventEra: x.eventEra }, world.ages, world.calendar)
                        yearWords.current = undefined
                        return { ...x, eventWhen: v, eventDate: words, ...(age ? { eventAge: age.id, eventEra: 'pre' as const } : {}) }
                      })
                    }
                    // A year alone (or a month and a year) stays as that, in the words below: no day is made up.
                    onPart={(p) =>
                      setD((x) => {
                        const cal = world.calendar!
                        const auto = !x.eventDate || x.eventDate === yearWords.current
                        if (!auto) return x
                        const words = p.year === undefined ? '' : `${p.month !== undefined && p.day === undefined ? `${cal.months[p.month]?.name ?? ''} ` : ''}${p.year}${cal.era ? ` ${cal.era}` : ''}`
                        yearWords.current = words || undefined
                        const age = p.year === undefined ? undefined : ageOfDate({ eventDate: words, eventEra: x.eventEra }, world.ages, cal)
                        return { ...x, eventDate: words || undefined, ...(age ? { eventAge: age.id, eventEra: 'pre' as const } : {}) }
                      })
                    }
                  />
                </label>
              )}
              {world?.calendar && d.eventWhen && (
                <label>
                  <span>
                    Until, if it lasted a while <Help topic="eventEnd" />
                  </span>
                  <CalDateInput calendar={world.calendar} value={d.eventEnd} from={d.eventWhen} onChange={(v) => set('eventEnd', v)} />
                  {d.eventEnd && toDays(world.calendar, d.eventEnd) <= toDays(world.calendar, d.eventWhen) && <span className="muted small">This is on or before the day it started, so it won’t be kept.</span>}
                </label>
              )}
              <label>
                When, in words
                <input
                  value={d.eventDate ?? ''}
                  onChange={(ev) => set('eventDate', ev.target.value)}
                  placeholder={world?.calendar && d.eventWhen ? formatDate(world.calendar, d.eventWhen, false) : words.building ? 'e.g. Year 412, the Year of Three Ships' : 'e.g. 3011 AW, Year of Three Ships'}
                />
              </label>
              {/* A world with no game has one history: the campaign's part only for an event already filed there (WORLDBUILDING-2). */}
              {(!words.building || d.eventEra === 'campaign') && (
              <label>
                Before or during the campaign
                <select value={d.eventEra ?? 'pre'} onChange={(ev) => set('eventEra', ev.target.value as Entity['eventEra'])}>
                  <option value="pre">Before the campaign (history)</option>
                  <option value="campaign">During the campaign</option>
                </select>
              </label>
              )}
              {d.eventEra !== 'campaign' && !!world?.ages?.length && (
                <label>
                  <span>
                    Age of history <Help topic="ages" />
                  </span>
                  <select value={d.eventAge ?? ''} onChange={(ev) => set('eventAge', ev.target.value || undefined)}>
                    <option value="">(no particular age)</option>
                    {world.ages.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </>
          )}
          {d.type === 'quest' && <QuestFields d={d} set={set} />}
          {d.type === 'item' && (
            <>
              <label>
                <span>
                  {words.building ? 'Who has it' : 'Carried by, or sold at'} <Help topic="loot" />
                </span>
                <select
                  value={d.heldBy === 'party' ? 'party' : d.heldBy || holderPick ? 'page' : ''}
                  onChange={(ev) => {
                    const v = ev.target.value
                    setHolderPick(v === 'page')
                    if (v !== 'page') set('heldBy', v || undefined)
                  }}
                >
                  <option value="">{words.building ? '(nobody)' : '(nobody: not in the party’s hands)'}</option>
                  <option value="party">The party stash</option>
                  <option value="page">A character, shop or place…</option>
                </select>
              </label>
              {(holderPick || (d.heldBy && d.heldBy !== 'party')) && (
                <PagePicker
                  entities={entities.filter((x) => x.id !== d.id && x.type !== 'item' && !x.template)}
                  value={d.heldBy && d.heldBy !== 'party' ? d.heldBy : ''}
                  onPick={(id) => set('heldBy', id || undefined)}
                  placeholder="Who has it, or which shop sells it…"
                  label="Carried by or sold at"
                  recent
                />
              )}
              <label>
                How many
                <input type="number" min={0} value={d.quantity ?? 1} onChange={(ev) => set('quantity', ev.target.value === '' ? undefined : Math.max(0, Number(ev.target.value)))} />
              </label>
            </>
          )}
          {HAS_STATUS.includes(d.type) && (
            <label>
              <span>
                Status <Help topic="lifeStatus" />
              </span>
              <select value={d.status ?? ''} onChange={(ev) => set('status', (ev.target.value || undefined) as Entity['status'])}>
                <option value="">(not set)</option>
                {(Object.keys(LIFE_STATUS) as LifeStatus[]).map((k) => (
                  <option key={k} value={k}>
                    {LIFE_STATUS[k].label}
                  </option>
                ))}
              </select>
              {d.status && (
                <span className="row small">
                  <input type="checkbox" checked={!!d.statusKnown} onChange={(ev) => set('statusKnown', ev.target.checked || undefined)} />
                  {words.building ? 'Public' : 'Players know'}
                </span>
              )}
            </label>
          )}
          {canBeCrew(d, system) && !d.template && (
            <label className="inline-check">
              <input type="checkbox" checked={!!d.playersCrew} onChange={(ev) => set('playersCrew', ev.target.checked || undefined)} />
              <span>
                This is the players’ crew <Help topic="playersCrew" />
              </span>
            </label>
          )}
          {d.type === 'pc' && (hasInspiration(system) || !!d.inspiration) && (
            <label>
              <span>
                Inspiration <Help topic="inspiration" />
              </span>
              <input type="number" min={0} value={d.inspiration ?? 0} onChange={(ev) => set('inspiration', Math.max(0, Number(ev.target.value) || 0) || undefined)} />
            </label>
          )}
          <CampaignOfPage page={d} campaigns={campaigns} onChange={(id) => set('campaignId', id)} />
        </div>
        {d.type === 'table' && (
          <label>
            <span>
              Entries, one per line <Help topic="randomTables" />
            </span>
            <TextArea
              rows={10}
              value={(d.entries ?? []).join('\n')}
              onChange={(ev) => set('entries', ev.target.value.split('\n'))}
              placeholder={'A rat the size of a dog\n3x Nothing but the smell\n{1d6} goblins arguing over a boot\nA door to {Dungeon rooms}'}
            />
            <small className="muted">
              “3x” makes an entry three times as likely. {'{2d6}'} rolls dice; {'{Another table}'} rolls on your other table.
              {d.tableDie?.trim() ? ' With a die, “1-3: Rats” gives a line its own numbers.' : ''}
            </small>
          </label>
        )}
        {d.type === 'table' && (
          <div className="row wrap table-options">
            <label className="row">
              <span>
                Roll with <Help topic="tableNumbers" />
              </span>
              <input
                className="die-input"
                value={d.tableDie ?? ''}
                placeholder="one per line"
                aria-label="Roll with"
                onChange={(ev) => set('tableDie', ev.target.value.trim() ? ev.target.value : undefined)}
              />
            </label>
            <label className="row">
              <input type="checkbox" checked={!!d.tableOnce} onChange={(ev) => set('tableOnce', ev.target.checked || undefined)} /> Use each line once <Help topic="tableOnce" />
            </label>
            {/* A world with no game has no players to roll it (WORLDBUILDING-14). */}
            {!words.building && (
              <label className="row">
                <input type="checkbox" checked={!!d.playersRoll} onChange={(ev) => set('playersRoll', ev.target.checked || undefined)} /> Players can roll this <Help topic="playersRoll" />
              </label>
            )}
          </div>
        )}
        <label id="edit-text">
          Summary
          <GrowBox value={d.summary} onText={(t) => set('summary', t)} placeholder={summaryHint(d, world?.customTypes)} />
        </label>
        {/* Not a <label>: a click in the formatted text would count as a click on the first button in it. */}
        <div className="text-field">
          <span>
            Description <Help topic="secrets" />
          </span>
          <TextEditor worldId={worldId} label="Description" rows={10} value={d.body} onChange={(v) => set('body', v)} preview={playersPages} />
          <small className="muted">
            Link pages by typing @ or [[ and a name. {words.building ? 'The Private passage button keeps part of the text to yourself.' : 'The buttons hide a passage from every player, or keep it for some characters only.'} Write roll:1d8+3 for a dice button, or {'{{Table name}}'} to roll on one of your tables. <Help topic="inlineRolls" />
          </small>
        </div>
        <PagePrompts type={d.type} body={d.body} onChange={(v) => set('body', v)} gmNotes={d.gmNotes} onGmNotesChange={(v) => set('gmNotes', v)} revealed={d.visibility === 'players'} />
        <SecretNamesWarning worldId={worldId} texts={[d.summary, d.body, d.playerBody]} show={(d.visibility === 'players' || !!d.revealedTo?.length) && !d.template} />
        <div className="text-field gm-notes-field">
          <span>
            <Ico as={Lock} /> {words.building ? 'Private notes: only you see these' : 'GM notes: GM only, never sent to players'} <Help topic="gmNotes" />
          </span>
          <TextEditor worldId={worldId} label={words.notes} rows={4} value={d.gmNotes} onChange={(v) => set('gmNotes', v)} placeholder={words.building ? 'Loose ends, ideas, the truth behind the legend…' : 'Secrets, plans, stat lines, what they really want…'} secrets={false} />
        </div>
        {d.type === 'pc' && (
          <label>
            <span>
              In the player’s words <Help topic="editCharacter" />
            </span>
            <TextArea rows={4} value={d.playerBody ?? ''} onChange={(ev) => set('playerBody', ev.target.value || undefined)} />
            <small className="muted">The player who claimed this character can write here themselves. Players can read it, so keep secrets out.</small>
          </label>
        )}
        <div className="grid-2">
          <div id="edit-details">
            <div className="label">
              Details <Help topic="fields" />
            </div>
            <SheetSlots details={d.fields} sheet={sheet} onChange={(next) => set('fields', next)} pages={entities} calendar={world?.calendar} building={words.building} />
            {sheet.length > 0 && d.fields.some((_, i) => !onSheet.has(i)) && <div className="label small muted">Other details</div>}
            {d.fields.map((f, i) => onSheet.has(i) ? null : (
              <div key={i} className={`row field-row detail-row ${f.gm ? 'gm-field' : ''}`}>
                <input
                  value={f.key}
                  placeholder="Detail"
                  aria-label="Detail"
                  autoFocus={added?.i === i && added.part === 'key'}
                  onKeyDown={noEnter}
                  onChange={(ev) => set('fields', d.fields.map((x, j) => (j === i ? { ...x, key: ev.target.value } : x)))}
                />
                <ValueBox
                  value={f.value}
                  placeholder="Value"
                  autoFocus={added?.i === i && added.part === 'value'}
                  aria-label={`${f.key || 'Detail'}: value`}
                  dress={isDressKey(f.key)}
                  onText={(t) => set('fields', d.fields.map((x, j) => (j === i ? withValue(x, t) : x)))}
                />
                <button
                  type="button"
                  className={`ghost field-lock ${f.gm ? 'on' : ''}`}
                  title={forDevice(words.building ? (f.gm ? 'Private: only you see this detail. Click to make it public with the page.' : 'Public with the page. Click to keep this detail private.') : f.gm ? 'GM only: players never see this. Click so players know it once the page is revealed.' : 'Players know this once the page is revealed. Click to make it GM only.')}
                  aria-label={f.gm ? words.hidden : words.building ? 'Public' : 'Players know'}
                  aria-pressed={!!f.gm}
                  onClick={() => set('fields', d.fields.map((x, j) => (j === i ? { ...x, gm: !x.gm || undefined } : x)))}
                >
                  <Ico as={f.gm ? Lock : Eye} />
                </button>
                <button type="button" className="ghost" aria-label="Remove this detail" onClick={() => set('fields', d.fields.filter((_, j) => j !== i))}>
                  ×
                </button>
              </div>
            ))}
            <div className="row wrap">
              <button
                type="button"
                onClick={() => {
                  setAdded({ i: d.fields.length, part: 'key' })
                  set('fields', [...d.fields, { key: '', value: '' }])
                }}
              >
                + Detail
              </button>
              {DRESSED.has(d.type) && !d.fields.some((f) => isDressKey(f.key)) && (
                <button
                  type="button"
                  onClick={() => {
                    setAdded({ i: d.fields.length, part: 'value' })
                    set('fields', [...d.fields, { key: 'Dress', value: '' }])
                  }}
                  title="What people wear: name a period or a people and the page links to it"
                >
                  + Dress
                </button>
              )}
            </div>
            {d.fields.some((f) => isDressKey(f.key)) && (
              <small className="muted block dress-note">
                Dress: name a period or a people (“1480s”, “Tudor”, “Byzantine”) and the page links to what was worn then. <Help topic="dress" />
              </small>
            )}
            <DressIdeas />
            {world && !d.template && sheetKinds(world, words.building).some((k) => k.key === sheetKindOf(d)) && (
              <p className="muted small sheet-setup-link">
                <Link to={`${worldPath(worldId)}/settings?at=sheets&kind=${encodeURIComponent(sheetKindOf(d))}`}>
                  {sheet.length ? `Change the details every ${lowerKind(typeLabel(d, world).one)} has` : `Give every ${lowerKind(typeLabel(d, world).one)} the same details`}
                </Link>{' '}
                <Help topic="detailKinds" />
              </p>
            )}
          </div>
          <div id={EDIT_IMAGE}>
            <div className="label">
              Image <Help topic="existingImage" />
            </div>
            {image && <img className="portrait" src={image} alt="" />}
            <div className="row wrap image-actions">
              <label className="button">
                <Ico as={UploadSimple} /> {d.imageId ? 'Upload a new image' : 'Upload image'}
                <input
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={async (ev) => {
                    const f = ev.target.files?.[0]
                    if (!f) return
                    try {
                      set('imageId', await saveFileAsAsset(worldId, f, f.name, [d.name]))
                    } catch (err) {
                      saveFailed(`“${f.name}”`, err)
                    }
                  }}
                />
              </label>
              <button type="button" onClick={() => setPickImage(true)}>
                <Ico as={Images} /> Use an existing image
              </button>
              <button type="button" onClick={() => setFindObject(true)}>
                <Ico as={Bank} /> Find a real object
              </button>
              {d.imageId && (
                <button type="button" onClick={() => set('imageId', undefined)}>
                  Remove
                </button>
              )}
            </div>
            {/* Factions, people, places and families get the maker; a page of another kind that has arms can still change them or take them off. */}
            {(bearsArms(d, world) || readArms(d.arms)) && world && (
              <div className="arms-edit">
                <span className="label">
                  Coat of arms <Help topic="arms" />
                </span>
                <ArmsBadge value={lent ? lent.arms : d.arms} world={world} name={d.name} px={52} still of={lent?.name} />
                <button type="button" onClick={() => setMakeArms(true)}>
                  <Ico as={ShieldChevron} /> {readArms(d.arms) ? 'Change the coat of arms' : 'Make a coat of arms'}
                </button>
                {lent && <span className="muted small arms-lent-note">Shows the arms of {lent.name} until it has its own.</span>}
              </div>
            )}
            {makeArms && world && (
              <Suspense fallback={null}>
                <ArmsMaker
                  world={world}
                  name={d.name}
                  value={d.arms}
                  onSave={(arms) => {
                    set('arms', arms)
                    setMakeArms(false)
                  }}
                  onClose={() => setMakeArms(false)}
                />
              </Suspense>
            )}
            {pickImage && (
              <ImagePicker
                worldId={worldId}
                entities={entities}
                pageName={d.name}
                current={d.imageId}
                onPick={(id) => set('imageId', id)}
                onClose={() => setPickImage(false)}
              />
            )}
            {findObject && (
              <Suspense fallback={null}>
                <RealObjectPicker
                  worldId={worldId}
                  pageName={d.name}
                  onPick={(id, object) => {
                    setD((x) => ({ ...x, imageId: id, fields: withSource(x.fields, object, (key, value) => ({ key, value })) }))
                  }}
                  onClose={() => setFindObject(false)}
                />
              </Suspense>
            )}
          </div>
        </div>
        <div className="grid-2" id="edit-tags">
          <div>
            <div className="label">Tags</div>
            <TagInput tags={d.tags} onChange={(t) => set('tags', t)} />
          </div>
          <div>
            <div className="label">
              <Ico as={Lock} /> {words.building ? 'Private tags' : 'GM-only tags'} <Help topic="gmTags" />
            </div>
            <TagInput tags={d.gmTags ?? []} onChange={(t) => set('gmTags', t.length ? t : undefined)} />
          </div>
        </div>
        <div className="row spread">
          <div className="row">
            <DeletePageButton
              entity={d}
              beforeDelete={() => {
                // Nothing is saved on the way out: the editor closes because the page is gone.
                leaving.current.closed = true
                clearDraft(entity.id)
                dropHeldPage(entity.id)
              }}
            />
            {!d.template && (
              <button type="button" title="Keep a copy of this page as a starting point for new ones" onClick={saveAsTemplate}>
                <Ico as={Blueprint} /> Save as template
              </button>
            )}
          </div>
        </div>
        {/* Save stays in reach at the foot of the screen, however long the page. */}
        <div className="editor-bar">
          <Help topic="pageDrafts" keep />
          <SavedMark />
          <button type="button" onClick={cancel}>
            Cancel
          </button>
          <button className="primary">Save</button>
        </div>
      </form>
      {reviewDialog}
    </div>
  )
}

/** A quest's stage, how pressing it is, and the sessions it was raised and ended in. */
function QuestFields({ d, set }: { d: Entity; set: <K extends keyof Entity>(k: K, v: Entity[K]) => void }) {
  const sessions = useWorldSessions(d.worldId)
  const sessionSelect = (key: 'raisedIn' | 'tiedOffIn', label: string) => (
    <label>
      {label}
      <select value={d[key] ?? ''} onChange={(ev) => set(key, ev.target.value || undefined)}>
        <option value="">(none)</option>
        {sessions.map((s) => (
          <option key={s.id} value={s.id}>
            #{s.number} {titleOf(s)}
          </option>
        ))}
      </select>
    </label>
  )
  return (
    <>
      <label>
        <span>
          Stage <Help topic="questStages" />
        </span>
        <select value={stageOf(d)} onChange={(ev) => set('questStatus', ev.target.value as QuestStage)}>
          {QUEST_STAGES.map((k) => (
            <option key={k} value={k}>
              {QUEST_STAGE[k].label}: {QUEST_STAGE[k].hint.toLowerCase()}
            </option>
          ))}
        </select>
      </label>
      <label>
        Urgency
        <select value={d.threadUrgency ?? 'normal'} onChange={(ev) => set('threadUrgency', ev.target.value as Entity['threadUrgency'])}>
          {(['high', 'normal', 'low'] as const).map((u) => (
            <option key={u} value={u}>
              {URGENCY[u].label}
            </option>
          ))}
        </select>
      </label>
      {sessionSelect('raisedIn', 'Raised in session')}
      {sessionSelect('tiedOffIn', 'Ended in session')}
    </>
  )
}

/** Quick way to make a new place inside this one (a district in a city, a room in a building). */
function AddInside({ parent }: { parent: Entity }) {
  const navigate = useNavigate()
  const [name, setName] = useState('')
  const { choice, blank } = useTemplateChoice(parent.worldId, 'location')
  return (
    <form
      className="row wrap add-inside"
      onSubmit={async (ev) => {
        ev.preventDefault()
        if (!name.trim()) return
        const child = { ...blank(name.trim()), parentId: parent.id }
        await db.entities.add(child)
        setName('')
        navigate(`${pagePath(parent.worldId, child.id)}`)
      }}
    >
      <input value={name} onChange={(ev) => setName(ev.target.value)} placeholder="e.g. a district or building" aria-label={`Add a place inside ${parent.name}`} />
      {choice}
      <button disabled={!name.trim()}>+ New place inside</button>
    </form>
  )
}

/** An event's own words for when it was (“When, in words”), unless they only say its date over again. */
function sayWhen(e: Entity, world: World | null | undefined) {
  const said = e.eventDate?.trim()
  const same = [false, true].some((day) => said?.toLowerCase() === formatSpan(world?.calendar, e.eventWhen, e.eventEnd, day).toLowerCase())
  return same ? undefined : e.eventDate
}

/** Where an event sits on the timeline, as its page's header says it: the age its date falls in first, as the List and the Line file it. */
function eventPart(e: Entity, world: World | null | undefined) {
  const age = ageOfDate(e, world?.ages, world?.calendar)
  if (age) return age.name
  if (e.eventEra === 'campaign') return 'during the campaign'
  return world?.ages?.find((a) => a.id === e.eventAge)?.name ?? 'before the campaign'
}
