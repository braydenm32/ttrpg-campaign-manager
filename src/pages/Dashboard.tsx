import { BOX } from '../wrapBox'
import { ForNextTime } from '../forNextTime'
import { Help, useTips } from '../help'
import { useFirstGame } from '../firstGame/useFirstGame'
import { CampaignFilter, useCampaignFilter } from '../campaignPages'
import { WorldCover } from '../WorldCover'
import { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { Modal, useMenu } from '../components'
import { blankEntity, BUILDING_TYPES, db, GAME_SYSTEMS, newId, PICKER_TYPES, typeLabel, type Campaign, type Entity, type Session, type World } from '../db'
import { useCreatePage } from '../NewPage'
import { formatBytes, stillReading, useAssetUrl, useTemplates, useVisibleEntities, useWorld } from '../hooks'
import { initials, showDay, titleOf } from '../text'
import { useFinish } from '../EndSession'
import { campaignsOnDesk, isRunning, nextSessions, useCampaigns, useWorldSessions } from '../threads'
import { WantedPages, wantedPages } from '../wanted'
import { useViewMode } from '../viewMode'
import { BackupButton, useBackupDue, useRecordingsOnlyHere } from '../BackupReminder'
import WikiHome from './WikiHome'
import CommonRoom, { ago } from './CommonRoom'
import { BestDateSoFar, showDate, upcoming } from '../players/Schedule'
import { dayOf, stillAhead } from '../players/datePlanner'
import { ClockFace, clockReach } from '../clocks'
import { approveClaimLater } from '../players/inboxActions'
import { ClaimNameClash, ReviewCharacter } from '../players/NewCharacters'
import type { CharacterRequest, PageSuggestion } from '../cloud/players'
import { ReviewSuggestion } from '../players/Suggestions'
import { syncProblem, useFrameContext, useInbox } from '../Sidebar'
import { KindLine, MoreKinds } from '../sidebarParts'
import { syncNow, syncStore } from '../cloud/sync'
import { clockSize, isOpenQuest, prepCounts, tickingClocks } from '../counts'
import { Ico, TypeIcon } from '../icons'
import {
  CalendarBlank,
  ChatCircleDots,
  CheckCircle,
  CloudWarning,
  Eye,
  FloppyDisk,
  Flame,
  Hourglass,
  ListChecks,
  LockSimple,
  MaskHappy,
  NotePencil,
  FilePlus,
  Play,
  Plus,
  UserCirclePlus,
  UsersThree,
  FlagCheckered,
  ArrowCounterClockwise,
  type Icon,
} from '@phosphor-icons/react'
import { pagePath, worldPath } from '../paths'
import { createNextSession, isOverdue, isPlayed, localDate, partyOf, sessionStage, type SessionStage } from '../sessions'
import { datePlayersSee, setPlayDate } from '../playDate'
import { StartPlayingButton } from '../startPlaying'
import { StageChip, usePlayingNow } from '../stage'
import { detailOf } from '../partyGlance'
import { useSoftWords } from '../softWords'
import { toast } from '../undo'
import { RecentlyOpenedRow } from '../RecentlyOpened'
import { ExampleStartHere } from '../firstSteps'
import { GettingStarted } from '../gettingStarted'
import { KitCard } from '../kit/KitCard'
import { suggestedCampaignName } from '../firstRun'
import { asListed, GamePicker } from '../gamePicker'
import { KeepItSafe } from '../keepSafe'
import { RestoredNote } from '../restoreOver'
import { useBuilding, useReading } from '../building'
import { openNewPage } from '../pendingPages'
import { typePath } from '../paths'
import { gameSystemOf } from '../gameSystem'
import { PausedCampaigns } from '../pausedCampaigns'
import { OneShotDesk } from '../oneShotPanel'
import { exampleOf } from '../example/load'
import { hasHappened, StillSaysLines, type StillSaysLine } from '../happenedLater'
import '../desk.css'
import { firstName } from '../firstName'

/**
 * The GM's Desk, Today tab (`/w/<world>`): what's next and what needs you, laptop first. One strip
 * with the session in hand and the one button for its stage; "Needs you before #N" with everything
 * waiting (the Inbox's items first, the same count as its badge); then clocks, the party, the
 * sessions coming up and what changed lately, each kept short. Players get the Common Room here,
 * and a public wiki link its front page.
 */
/** Your first game's walk and its one page (src/firstGame/FirstGame.tsx): loaded only while it is showing. */
const FirstGame = lazy(() => import('../firstGame/FirstGame').then((m) => ({ default: m.FirstGame })))

export default function Dashboard() {
  const { world } = useWorld()
  const { isGM } = useViewMode()
  const building = useBuilding(world)
  const reading = useReading(world)
  // Your first game (src/firstGame/): the walk or its one page, in place of the Desk while it is on.
  const firstGame = useFirstGame(isGM ? world : null)
  if (!world) return null
  // Opened from a public wiki link: a tidy front page for readers instead of the GM's overview.
  // So does the owner of a worldbuilding world looking as “A reader”: exactly what the link gives.
  if (reading) return <WikiHome world={world} />
  // Players (and the GM previewing as one) get the Common Room.
  if (!isGM) return <CommonRoom world={world} />
  // Waiting as one page, it is drawn on the Desk, under the Desk's own top, so nothing waiting on the GM is hidden (F8).
  if (firstGame.showing) {
    const page = firstGame.showing.state === 'page'
    const desk = page ? <WalkDeskTop world={world} /> : undefined
    return (
      <Suspense fallback={page ? <div className="page fg-page">{desk}</div> : <DeskFrame world={world} />}>
        <FirstGame world={world} walk={firstGame.showing} desk={desk} />
      </Suspense>
    )
  }
  // While the walk is still being looked at, the Desk's frame rather than nothing (F13).
  if (firstGame.loading) return <DeskFrame world={world} />
  return building ? <BuildingDesk world={world} /> : <Today world={world} />
}

/** The Desk's header alone, drawn for the moment the walk is being looked at or loaded. */
function DeskFrame({ world }: { world: World }) {
  return (
    <div className="page home-page desk-today">
      <WorldCover world={world} compact />
    </div>
  )
}

/**
 * The Desk's top above Your first game's one page: its header with New, the note of a world put back
 * over, Needs you when anything waits (players' requests, suggestions, sync problems, the backup
 * reminder, Still says…), and Keep it safe. The rest of the Desk is behind “See the ordinary Desk”.
 */
function WalkDeskTop({ world }: { world: World }) {
  const every = useVisibleEntities(world.id)
  const sessions = useWorldSessions(world.id)
  return (
    <>
      <WorldCover world={world} compact>
        <NewPageMenu world={world} />
      </WorldCover>
      <RestoredNote world={world} />
      <NeedsYou world={world} entities={every} sessions={sessions} onlyWhenAny />
      <KeepItSafe world={world} />
    </>
  )
}

/**
 * Whether the Desk has what its cards are drawn from: its pages, campaigns and sessions, and the
 * menus' own reading. Until then it is laid out unseen (`data-settling`), so its cards don't jump
 * down as the lists above them arrive and “Start playing” doesn't move under the pointer (POLISH-7).
 */
function useDeskSettled(worldId: string, every: Entity[]) {
  const read = useLiveQuery(() => Promise.all([db.campaigns.where({ worldId }).count(), db.sessions.where({ worldId }).count()]).then(() => true), [worldId])
  const frame = useFrameContext()
  return !!read && !stillReading(every) && frame?.ready !== false
}

/** The session in hand and its campaign, as the Desk and the Session area pick it (see nextSessions). */
type InHand = ReturnType<typeof nextSessions>[number]

function Today({ world }: { world: World }) {
  const worldId = world.id
  const navigate = useNavigate()
  const every = useVisibleEntities(worldId)
  const allCampaigns = useCampaigns(worldId)
  const allSessions = useWorldSessions(worldId)
  // The GM narrowed to one campaign (the Campaign box): its pages, sessions and next session, and the shared world's pages.
  const camp = useCampaignFilter(worldId)
  const entities = stillReading(every) ? every : camp.pick(every)
  const playing = usePlayingNow(worldId)
  // A session being played now stays on the Desk whatever the box says, with its campaign.
  const live = new Set(allSessions.filter((x) => playing.includes(x.id)).map((x) => x.campaignId))
  const campaigns = camp.campaignId ? allCampaigns.filter((c) => c.id === camp.campaignId || live.has(c.id)) : allCampaigns
  const sessions = camp.campaignId ? allSessions.filter((x) => x.campaignId === camp.campaignId || playing.includes(x.id)) : allSessions
  const [newCampaign, setNewCampaign] = useState(false)
  const cards = nextSessions(campaigns, sessions, playing)
  const inHand = cards[0]
  const stage = inHand && sessionStage(inHand.session, playing.includes(inHand.session.id))
  const settled = useDeskSettled(worldId, every)

  return (
    <div className="page home-page desk-today" data-settling={settled ? undefined : ''}>
      {/* The game named on the cover is the one being played: the campaign in hand's, else the world's. */}
      <WorldCover world={world} compact system={gameSystemOf(world, campaigns, sessions, playing)}>
        <NewPageMenu world={world} />
      </WorldCover>
      <ExampleStartHere world={world} entities={entities} />
      <RestoredNote world={world} />
      {/* A world made from a starter kit: “Make it yours”, until it is used or put away (src/kit/). */}
      <KitCard world={world} />
      <CampaignFilter worldId={worldId} />
      <SessionStrip world={world} inHand={inHand} stage={stage} campaigns={campaigns} onNewCampaign={() => setNewCampaign(true)} />
      {inHand && (stage === 'planned' || stage === 'preparing') && sessions.some((s) => s.campaignId === inHand.campaign.id && !!s.playedAt) && <ForNextTime key={inHand.session.id} session={inHand.session} />}
      {/* With nothing on the Desk, the finished ones are offered too, so there's always a way back. */}
      <PausedCampaigns world={world} campaigns={campaigns} finishedToo={!inHand && !campaigns.some(isRunning)} />
      <OneShotDesk world={world} />
      <RecentlyOpenedRow world={world} entities={entities} />
      {/* Each column stacks on its own, so a long list on one side leaves no hole on the other (FRAME-41). A
          phone reads them as one column, in the order src/desk.css gives. */}
      <div className="desk-cols desk-stacks">
        <div className="desk-stack">
          {/* What waits for you (claims, questions…) is about every campaign. */}
          <NeedsYou world={world} entities={every} sessions={sessions} inHand={inHand} stage={stage} />
          {/* Kept only here, with no backup yet: said from the first day (SAFETY-3). */}
          <KeepItSafe world={world} />
          {/* After what's waiting: a new world can already have players writing in. */}
          <GettingStarted world={world} entities={entities} campaigns={campaigns} onNewCampaign={() => setNewCampaign(true)} />
          <DeskParty world={world} entities={entities} campaignId={inHand?.campaign.id ?? campaigns[0]?.id} />
        </div>
        <div className="desk-stack">
          <DeskClocks world={world} entities={entities} />
          <ComingUp world={world} campaigns={campaigns} sessions={sessions} playing={playing} inHand={inHand} onNewCampaign={() => setNewCampaign(true)} />
        </div>
      </div>
      <RecentlyChanged world={world} entities={entities} />
      <StatLine world={world} entities={entities} sessions={sessions} />
      {newCampaign && (
        <NewCampaign worldId={worldId} defaultSystem={world.system} onClose={() => setNewCampaign(false)} onCreated={(id) => navigate(`${worldPath(worldId)}/c/${id}`)} />
      )}
    </div>
  )
}

/** Questions about the world as a whole, one a day on a worldbuilding Desk. Each answer becomes a page of its own. */
const WORLD_QUESTIONS = [
  'Who here is owed a debt they can never collect?',
  'What do children in this world fear at night?',
  'Which border is in the wrong place, and who says so?',
  'What was lost that everyone still talks about?',
  'Who keeps the roads safe, and what does it cost?',
  'What do people swear by when they mean it?',
  'Which old enemy is now an ally, and who hates that?',
  'What can be bought here that can be bought nowhere else?',
  'What does the oldest building remember?',
  'Who would be missed most if they vanished tomorrow?',
  'What law does everyone break?',
  'What does a feast day look like, and who is left out?',
]

/**
 * Whether the "New campaign" box was cancelled in this world, kept on this device only (never on the
 * world): a world made for a game whose campaign was put off asks for one with a full-size button near
 * the top of its Desk, while one made "Just building it for now" keeps the quiet line at its foot.
 */
const campaignPutOffKey = (worldId: string) => `atlas.campaignPutOff.${worldId}`
function readPutOff(worldId: string) {
  try {
    return localStorage.getItem(campaignPutOffKey(worldId)) === '1'
  } catch {
    return false
  }
}
function notePutOff(worldId: string) {
  try {
    localStorage.setItem(campaignPutOffKey(worldId), '1')
  } catch {
    // Not remembered: the quiet line at the foot is still there.
  }
}

/**
 * The Desk of a worldbuilding world (no campaign yet, or game tools hidden): where you left off,
 * names mentioned but not written, the world by kind, one question to write to, and the first
 * steps. Nothing here is about sessions or players; "Start a campaign" at the foot brings the
 * game tools in.
 */
function BuildingDesk({ world }: { world: World }) {
  const worldId = world.id
  const navigate = useNavigate()
  const entities = useVisibleEntities(worldId)
  const campaigns = useCampaigns(worldId)
  const sessions = useWorldSessions(worldId)
  // "Running a game in it" on the new-world form arrives here with ?campaign=1: the first campaign is asked for straight away.
  const [params, setParams] = useSearchParams()
  const inbox = useInbox()
  // (?campaign=start, from World settings' “Start a campaign”, opens it too, without counting as put off when cancelled.)
  const [newCampaign, setNewCampaign] = useState(params.get('campaign') === '1' || params.get('campaign') === 'start')
  // Asked for from search while the Desk is already open: the address changes and the box opens (FRAME-14).
  const askedStart = params.get('campaign') === 'start'
  useEffect(() => {
    if (askedStart) setNewCampaign(true)
  }, [askedStart])
  const [putOff, setPutOff] = useState(() => readPutOff(worldId))
  // Only the box “Running a game in it” opened counts as put off: one opened from the quiet line
  // in a world made “Just building it for now” and cancelled leaves that world as it was.
  const askedOnCreate = useRef(params.get('campaign') === '1')
  // Cancel: the box stays shut on a reload (the address loses ?campaign=1), and the Desk asks with a button instead.
  const cancelCampaign = () => {
    setNewCampaign(false)
    if (askedOnCreate.current) {
      notePutOff(worldId)
      setPutOff(true)
    }
    if (params.has('campaign')) {
      const next = new URLSearchParams(params)
      next.delete('campaign')
      setParams(next, { replace: true })
    }
  }
  const askForCampaign = putOff && !world.hideGame
  // A different question each day, and "Another" steps on from there.
  const [step, setStep] = useState(0)
  const question = WORLD_QUESTIONS[(Math.floor(Date.now() / 86_400_000) + step) % WORLD_QUESTIONS.length]
  const maps = useLiveQuery(() => db.maps.where({ worldId }).count(), [worldId]) ?? 0
  const pages = entities.filter((e) => !e.template)
  const kinds = BUILDING_TYPES.map((t) => ({ type: t, n: pages.filter((e) => e.type === t).length }))
  const others = pages.filter((e) => !BUILDING_TYPES.includes(e.type)).length
  const thin = pages.filter((e) => BUILDING_TYPES.includes(e.type) && !e.body.trim() && !e.summary.trim()).length
  const answer = () => openNewPage(navigate, { ...blankEntity(worldId, 'lore', question.replace(/\?$/, '')), body: `### ${question}\n` })
  return (
    <div className="page home-page desk-today desk-building">
      <WorldCover world={world} compact>
        <NewPageMenu world={world} building />
      </WorldCover>
      {askForCampaign && (
        <section className="card start-campaign" aria-label="Start a campaign">
          <p>
            Sessions, players and the table tools come in with this world’s first campaign. <Help topic="building" />
          </p>
          <button className="primary" onClick={() => setNewCampaign(true)}>
            Start a campaign
          </button>
        </section>
      )}
      <ExampleStartHere world={world} entities={entities} />
      <RestoredNote world={world} />
      <RecentlyOpenedRow world={world} entities={entities} />
      <KeepItSafe world={world} />
      {/* People who joined a world with no campaign can still write in: what they sent is never out of sight. */}
      {inbox.total > 0 && <NeedsYou world={world} entities={entities} sessions={sessions} />}
      <GettingStarted world={world} entities={entities} campaigns={campaigns} onNewCampaign={() => setNewCampaign(true)} building />
      <div className="desk-cols">
        <section className="card world-so-far">
          <div className="card-head">
            <h2>
              Your world so far <Help topic="worldSoFar" />
            </h2>
          </div>
          <p className="statline">
            {kinds.map((k) => (
              <Link key={k.type} to={typePath(worldId, k.type)}>
                <b>{k.n}</b> {(k.n === 1 ? typeLabel({ type: k.type }, world).one : typeLabel({ type: k.type }, world).many).toLowerCase()}
              </Link>
            ))}
            <Link to={`${worldPath(worldId)}/maps`}>
              <b>{maps}</b> map{maps === 1 ? '' : 's'}
            </Link>
            {others > 0 && (
              <Link to={`${worldPath(worldId)}/everything`}>
                <b>{others}</b> other page{others === 1 ? '' : 's'}
              </Link>
            )}
          </p>
          {thin > 0 && (
            <p className="muted small">
              {thin} page{thin === 1 ? ' is' : 's are'} only a name so far. <Link to={`${worldPath(worldId)}/everything`}>Everything</Link> lists them all.
            </p>
          )}
        </section>
        <section className="card world-question">
          <div className="card-head">
            <h2>
              A question to write to <Help topic="worldQuestion" />
            </h2>
          </div>
          <p className="world-question-text">{question}</p>
          <div className="row">
            <button className="small" onClick={answer}>Answer on a new page</button>
            <button className="small ghost" onClick={() => setStep(step + 1)}>Another</button>
          </div>
        </section>
      </div>
      <WantedPages worldId={worldId} entities={entities} sessions={sessions} />
      <RecentlyChanged world={world} entities={entities} />
      {/* Asked for up top instead once the campaign box was put off. */}
      {!askForCampaign && <p className="building-foot small muted">
        {world.hideGame ? (
          <>
            <span>{exampleOf(world) === 'vael-ardith' ? 'This example also holds a whole campaign (sessions, quests, players), tucked away for now.' : 'Game tools are hidden in this world.'}</span>
            <button className="small ghost" onClick={() => db.worlds.update(worldId, { hideGame: undefined, updatedAt: Date.now() })}>Show game tools</button>
          </>
        ) : (
          <>
            <span>
              Sessions, players and the table tools are tucked away because this world has no campaign yet. <Help topic="building" />
            </span>
            <button className="small ghost" onClick={() => setNewCampaign(true)}>Start a campaign in this world</button>
          </>
        )}
      </p>}
      {/* Made with "Start from an export…" (?import=1): once the campaign is made, the Desk opens again with the importer. */}
      {newCampaign && (
        <NewCampaign
          worldId={worldId}
          defaultSystem={world.system}
          onClose={cancelCampaign}
          onCreated={(id) => navigate(params.get('import') === '1' ? `${worldPath(worldId)}?import=1` : `${worldPath(worldId)}/c/${id}`)}
        />
      )}
    </div>
  )
}

/** "New page": one button with every page type (in a worldbuilding world, the kinds for building one), instead of a row of quick-add buttons. */
function NewPageMenu({ world, building }: { world: World; building?: boolean }) {
  const { HELP, BUILDING_HELP } = useTips()
  const create = useCreatePage(world)
  const menu = useMenu()
  const navigate = useNavigate()
  // A kind with a template offers it here too, as the sidebar's New does: a phone has only this one (WORLDBUILDING-9).
  const templates = useTemplates(world.id)
  return (
    <span className="menu-wrap new-page-menu" {...menu.wrapProps}>
      <button className="primary" {...menu.buttonProps} title={(building && BUILDING_HELP.quickAdd) || HELP.quickAdd}>
        <Ico as={Plus} /> New page
      </button>
      {menu.open && (
        <span className="menu" {...menu.menuProps}>
          {(building ? BUILDING_TYPES : PICKER_TYPES).map((t) => (
            <KindLine key={t} templates={templates.filter((x) => x.type === t)} close={() => menu.setOpen(false)} create={(from) => create(t, undefined, from)}>
              <TypeIcon type={t} /> {typeLabel({ type: t }, world).one}
            </KindLine>
          ))}
          {world.customTypes?.map((c) => (
            <KindLine key={c.id} templates={templates.filter((x) => x.type === 'custom' && x.customType === c.id)} close={() => menu.setOpen(false)} create={(from) => create('custom', c.id, from)}>
              <TypeIcon type="custom" custom={c} /> {c.one}
            </KindLine>
          ))}
          {/* The same foot as the sidebar's New (the owner's 8a): a phone has only this one. */}
          <MoreKinds world={world} close={() => menu.setOpen(false)} go={(to) => (menu.setOpen(false), navigate(to))} />
        </span>
      )}
    </span>
  )
}

/** A session's date in words: the booked time if there is one, else its day, else nothing. */
function whenOf(campaign: Campaign, session: Session) {
  const booked = upcoming(campaign)
  if (booked && (!session.date || dayOf(booked) === session.date)) return showDate(booked)
  if (!session.date) return ''
  const d = new Date(`${session.date}T12:00`)
  return isNaN(d.getTime()) ? session.date : d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
}

/** The one thing to do next for a session at each stage: what the strip's main button does. */
const NEXT: Record<SessionStage, { id: string; label: string }> = {
  planned: { id: 'prep', label: 'Start prep' },
  preparing: { id: 'play', label: 'Start playing' },
  playing: { id: 'continue', label: 'Continue' },
  played: { id: 'plan', label: 'Plan the next session' },
}

/**
 * The summary strip: the session in hand with its stage, title and date, and one main button for
 * what comes next (prep it, start playing, wrap it up, or plan the one after). The quieter button
 * beside it is the step before.
 */
function SessionStrip({
  world,
  inHand,
  stage,
  campaigns,
  onNewCampaign,
}: {
  world: World
  inHand?: InHand
  stage?: SessionStage
  campaigns: Campaign[]
  onNewCampaign: () => void
}) {
  const { HELP } = useTips()
  const navigate = useNavigate()
  const w = worldPath(world.id)
  if (!inHand || !stage) {
    // No session yet: a campaign to make, or a first session to plan.
    const first = campaigns.find(isRunning)
    return (
      <section className="desk-strip next-sessions" aria-label="Next session">
        <div className="strip-title">
          <span className="desk-strip-name">{first ? 'No session planned yet' : campaigns.length ? 'No campaign being run' : 'No campaign yet'}</span>
          <Help topic="nextSession" />
        </div>
        <span className="muted small">
          {first
            ? `${first.name} has no sessions.`
            : campaigns.length
              ? 'Your campaigns are paused or finished. Pick one up again below, or make a new one.'
              : 'A campaign is one group’s story in this world. Make one, then plan its first session.'}
        </span>
        <span className="grow" />
        {first ? (
          <button
            className="primary"
            data-next="plan"
            onClick={async () => {
              const n = await createNextSession(world.id, first.id)
              navigate(`${w}/s/${n.id}?tab=prep`)
            }}
          >
            <Ico as={ListChecks} /> Plan the first session
          </button>
        ) : (
          <button className="primary" data-next="campaign" onClick={onNewCampaign}>
            <Ico as={Plus} /> Start a campaign
          </button>
        )}
      </section>
    )
  }
  const { campaign: c, session: s } = inHand
  const prep = prepCounts(s.prep)
  const when = whenOf(c, s)
  const planned = prep.scenes.total || prep.clues.total ? `${prep.scenes.total} scene${prep.scenes.total === 1 ? '' : 's'} and ${prep.clues.total} clue${prep.clues.total === 1 ? '' : 's'} written` : ''
  const facts = [c.name, stage === 'played' ? 'last played' : when || 'no play date set', stage === 'played' ? '' : planned].filter(Boolean)
  const next = NEXT[stage]
  const main: Record<SessionStage, ReactNode> = {
    planned: (
      <Link className="button primary" data-next={next.id} to={`${w}/s/${s.id}?tab=prep`}>
        <Ico as={ListChecks} /> {next.label}
      </Link>
    ),
    // One "Start playing" everywhere: a small box with "Go live to players" and "Record" (src/startPlaying.tsx).
    preparing: <StartPlayingButton session={s} dataNext={next.id} />,
    // In the middle of a game the likely press is back to the game, here as on the campaign's page (SESSION-43).
    playing: (
      <Link className="button primary" data-next={next.id} to={`${w}/s/${s.id}/lectern`} title={HELP.continuePlaying}>
        <Ico as={Play} weight="fill" /> {next.label}
      </Link>
    ),
    played: (
      <button
        className="primary"
        data-next={next.id}
        title="Start the next session, carrying over the clues and scenes you didn’t reach"
        onClick={async () => {
          const n = await createNextSession(world.id, c.id, '')
          navigate(`${w}/s/${n.id}?tab=prep`)
        }}
      >
        <Ico as={ListChecks} /> Plan session #{s.number + 1}
      </button>
    ),
  }
  const quiet: Record<SessionStage, ReactNode> = {
    planned: null,
    preparing: (
      <Link className="button" to={`${w}/s/${s.id}?tab=prep`}>
        <Ico as={NotePencil} /> Continue prep
      </Link>
    ),
    playing: (
      // The two-minute box, like every "Wrap up" while a game runs, over the whole checklist (JOURNEYS-8). Nothing ends until Finish.
      <Link className="button" data-next="wrap" to={`${w}/s/${s.id}?end=1&${BOX}`} title="The two-minute box: a line, the awards, what’s next, and Finish the night. Nothing changes until you finish.">
        <Ico as={FlagCheckered} /> Wrap up
      </Link>
    ),
    played: (
      <Link className="button" to={`${w}/s/${s.id}/lectern`} title={HELP.lectern}>
        <Ico as={ArrowCounterClockwise} /> Re-open #{s.number}
      </Link>
    ),
  }
  return (
    <section className="desk-strip next-sessions" aria-label={stage === 'playing' ? 'Playing now' : 'Next session'} data-session={s.id}>
      <div className="strip-title">
        <StageChip stage={stage} />
        <Link className="desk-strip-name" to={`${w}/s/${s.id}`}>
          #{s.number} {titleOf(s)}
        </Link>
        <Help topic="nextSession" />
      </div>
      <span className="muted small desk-strip-facts">{facts.join(' · ')}</span>
      <span className="grow" />
      <span className="desk-strip-actions">
        {quiet[stage]}
        {main[stage]}
      </span>
    </section>
  )
}

/** One line of "Needs you": a chip saying what kind of thing, the thing itself, and its one action. */
interface Need {
  key: string
  chip: string
  icon: Icon
  tone?: 'warn' | 'bad' | 'quiet'
  text: ReactNode
  action?: ReactNode
  /** One of the Inbox's items (what the badge counts). */
  inbox?: boolean
  /** A reminder rather than a question: listed, but not in the red number. */
  reminder?: boolean
}

/** How many of the Inbox's items "Needs you" lists before "…and N more in the Inbox". */
const INBOX_ROWS = 5

/** How many pressing threads "Needs you" lists before "…and N more". */
const PRESSING_ROWS = 3

const clip = (text: string, n = 90) => (text.length > n ? `${text.slice(0, n)}…` : text)

/**
 * Everything waiting on the GM before the next session, each with one action: what players sent
 * (the Inbox's items, oldest first), a session with no date or no plan, pressing threads, a backup
 * that's due, characters nobody plays, players not invited yet, and pages linked but not written.
 */
function NeedsYou({ world, entities, sessions, inHand, stage, onlyWhenAny }: { world: World; entities: Entity[]; sessions: Session[]; inHand?: InHand; stage?: SessionStage; onlyWhenAny?: boolean }) {
  const inbox = useInbox()
  const soft = useSoftWords()
  const backup = useBackupDue(world)
  const audio = useRecordingsOnlyHere(world)
  // Still says… lines come from a piece loaded only in a world with something that happened (src/happenedLater.tsx).
  const [stillSaysFed, setStillSays] = useState<StillSaysLine[]>([])
  const stillSays = hasHappened(world) ? stillSaysFed : []
  const sync = useSyncExternalStore(syncStore.subscribe, syncStore.get)
  const [reading, setReading] = useState<CharacterRequest>()
  const [suggested, setSuggested] = useState<PageSuggestion>()
  const [wantedOpen, setWantedOpen] = useState(false)
  const [, bump] = useState(0)
  const skipRecap = (id: string) => {
    try {
      localStorage.setItem(recapSkipKey(id), '1')
    } catch {
      /* the row just stays */
    }
    bump((n) => n + 1)
  }
  const w = worldPath(world.id)
  const nameOf = (id: string) => entities.find((e) => e.id === id)?.name ?? 'a character'
  const ask = (id: string) => `${w}/questions?item=${id}`
  const s = inHand?.session
  const upcomingStage = stage === 'planned' || stage === 'preparing'

  const fromPlayers: (Need & { at: string })[] = [
    ...inbox.questions.map((q) => ({
      key: q.id,
      at: q.createdAt,
      chip: 'Question',
      icon: ChatCircleDots,
      text: (
        <>
          <b>{inbox.nameOf(q.userId)}:</b> {soft(clip(q.body))}
        </>
      ),
      action: (
        <Link className="button small" to={ask(q.id)}>
          Answer
        </Link>
      ),
    })),
    ...inbox.downtime.map((d) => ({
      key: d.id,
      at: d.createdAt,
      chip: 'Downtime',
      icon: Hourglass,
      text: (
        <>
          <b>{soft(d.character) || inbox.nameOf(d.userId)}:</b> {soft(clip(d.body))}
        </>
      ),
      action: (
        <Link className="button small" to={ask(d.id)}>
          Answer
        </Link>
      ),
    })),
    ...inbox.claims.map((c) => ({
      key: `claim:${c.entityId}`,
      at: c.createdAt,
      chip: 'Claim',
      icon: MaskHappy,
      text: (
        <>
          <b>{c.who}</b> asked to play <Link to={pagePath(world.id, c.entityId)}>{nameOf(c.entityId)}</Link> <ClaimNameClash worldId={world.id} entityId={c.entityId} player={c.who} inline />
        </>
      ),
      action: (
        <button className="small" onClick={() => approveClaimLater(world.id, c, inbox.reload)}>
          Approve
        </button>
      ),
    })),
    ...inbox.requests.map((r) => ({
      key: r.id,
      at: r.createdAt,
      chip: 'New character',
      icon: UserCirclePlus,
      text: (
        <>
          <b>{inbox.nameOf(r.userId)}</b> sent you {soft(r.sheet.name)}
        </>
      ),
      action: (
        <button className="small" onClick={() => setReading(r)}>
          Read it
        </button>
      ),
    })),
    ...inbox.suggestions.map((x) => ({
      key: x.id,
      at: x.createdAt,
      chip: x.suggestion.base ? 'Suggested edit' : 'Suggested page',
      icon: x.suggestion.base ? NotePencil : FilePlus,
      text: (
        <>
          <b>{inbox.nameOf(x.userId)}</b> {x.suggestion.base ? `suggested an edit to ${entities.find((e) => e.id === x.entityId)?.name ?? x.suggestion.base.name}` : `suggested a new page: ${soft(x.suggestion.name)}`}
        </>
      ),
      action: (
        <button className="small" onClick={() => setSuggested(x)}>
          Read it
        </button>
      ),
    })),
  ]
    .sort((a, b) => (a.at || '0').localeCompare(b.at || '0'))
    .map((n) => ({ ...n, inbox: true }))

  const needs: Need[] = fromPlayers.slice(0, INBOX_ROWS)
  // Its date went by and it was never started: ask, don't guess that it was played.
  if (s && isOverdue(s))
    needs.push({
      key: 'overdue',
      chip: 'Overdue',
      icon: CalendarBlank,
      tone: 'warn',
      text: (
        <>
          #{s.number} {titleOf(s)} was due on {showDay(s.date)}. Did you play it?
        </>
      ),
      action: <Overdue session={s} />,
    })
  if (s && upcomingStage && !s.date && inHand && !upcoming(inHand.campaign))
    needs.push({ key: 'date', chip: 'No play date', icon: CalendarBlank, tone: 'warn', text: <>#{s.number} {titleOf(s)} has no play date yet</>, action: <SetDate session={s} /> })
  if (s && stage === 'planned')
    needs.push({
      key: 'prep',
      chip: 'Prepare',
      icon: NotePencil,
      tone: 'warn',
      text: <>Nothing planned for #{s.number} yet</>,
      action: (
        <Link className="button small" to={`${w}/s/${s.id}?tab=prep`}>
          Prepare
        </Link>
      ),
    })
  const recapNeed = recapRow(world, sessions, inHand, skipRecap)
  if (recapNeed) needs.push(recapNeed)
  const pressing = entities.filter((e) => isOpenQuest(e) && e.threadUrgency === 'high')
  for (const t of pressing.slice(0, PRESSING_ROWS))
    needs.push({
      key: t.id,
      chip: 'Pressing',
      icon: Flame,
      tone: 'bad',
      reminder: true,
      text: <span className="clip">{t.name}</span>,
      action: (
        <Link className="button small" to={pagePath(world.id, t.id)}>
          Open
        </Link>
      ),
    })
  if (pressing.length > PRESSING_ROWS)
    needs.push({
      key: 'pressing-more',
      chip: 'Pressing',
      icon: Flame,
      tone: 'quiet',
      text: <span className="muted">…and {pressing.length - PRESSING_ROWS} more pressing</span>,
      action: (
        <Link className="button small ghost" to={`${w}/quests`}>
          Quests
        </Link>
      ),
    })
  if (world.cloud?.enabled && syncProblem(sync))
    needs.push({
      key: 'sync',
      chip: 'Sync',
      icon: CloudWarning,
      tone: sync.status === 'error' ? 'bad' : 'warn',
      text: (
        <>
          {sync.status === 'error' ? 'Your changes aren’t reaching the cloud, so players and your other devices don’t get them.' : 'Synced, with a note.'}{' '}
          {sync.message && <span className="muted">{clip(sync.message, 140)}</span>} <Help topic="syncProblem" />
        </>
      ),
      action: (
        <button className="small" onClick={() => syncNow()}>
          Try again
        </button>
      ),
    })
  if (backup.due)
    needs.push({
      key: 'backup',
      chip: 'Backup',
      icon: FloppyDisk,
      text: (
        <>
          {backup.text}. <span className="muted">{backup.why}</span> <Help topic="backupReminder" />
        </>
      ),
      action: (
        <span className="row">
          <BackupButton worldId={world.id} className="small" label="Back up now" onDone={backup.done} />
          <button className="small ghost" onClick={backup.later}>
            Later
          </button>
        </span>
      ),
    })
  if (audio.show)
    needs.push({
      key: 'audio',
      chip: 'Recordings',
      icon: FloppyDisk,
      text: (
        <>
          {audio.count} recording{audio.count === 1 ? ' is' : 's are'} only on this device ({formatBytes(audio.bytes)}). 
          <Help topic="backupRecordings" />
        </>
      ),
      action: (
        <span className="row">
          <BackupButton worldId={world.id} className="small" label="Back up" recordings onDone={audio.done} />
          <button className="small ghost" onClick={audio.later}>
            Later
          </button>
        </span>
      ),
    })
  const party = partyOf(entities, inHand?.campaign.id, { activeOnly: true })
  const players = `${w}/settings?tab=players`
  if (inbox.available && inbox.loaded && inbox.members.length) {
    const nobody = party.filter((pc) => !inbox.claimed.has(pc.id))
    if (nobody.length)
      needs.push({
        key: 'unclaimed',
        chip: 'Players',
        icon: UsersThree,
        text: <>Nobody plays {nobody.map((e) => firstName(e.name)).join(', ')} yet</>,
        action: (
          <Link className="button small" to={players}>
            Invite
          </Link>
        ),
      })
  } else if (!world.cloud?.enabled || (inbox.loaded && !inbox.members.length))
    needs.push({
      key: 'invite',
      chip: 'Players',
      icon: UsersThree,
      tone: 'quiet',
      text: <span className="muted">Nobody invited yet, so nobody’s waiting on you</span>,
      action: (
        <Link className="button small ghost" to={players}>
          Invite
        </Link>
      ),
    })
  for (const n of stillSays) needs.push({ key: n.key, chip: 'Still says', icon: n.icon, tone: 'quiet', text: n.text, action: <Link className="button small ghost" to={n.to}>Open</Link> })
  const wanted = wantedPages(entities, sessions).length
  if (wanted)
    needs.push({
      key: 'wanted',
      chip: 'Pages',
      icon: NotePencil,
      tone: 'quiet',
      text: (
        <>
          {wanted} name{wanted === 1 ? '' : 's'} linked with [[ ]] but no page yet
        </>
      ),
      action: (
        <button className="small ghost" aria-expanded={wantedOpen} onClick={() => setWantedOpen(!wantedOpen)}>
          {wantedOpen ? 'Hide' : 'See them'}
        </button>
      ),
    })
  const more = fromPlayers.length - INBOX_ROWS
  // What's waiting on the GM (the red number), and the reminders listed apart beneath it.
  // Above Your first game's page the “Nobody invited yet” reminder is left out: the walk has its own players' step.
  const listed = onlyWhenAny ? needs.filter((n) => n.key !== 'invite') : needs
  const asks = listed.filter((n) => n.tone !== 'quiet' && !n.reminder)
  const mind = listed.filter((n) => n.tone === 'quiet' || n.reminder)
  const waiting = asks.length + Math.max(0, more)
  const row = (n: Need) => (
    <li key={n.key} className={`need ${n.tone ?? ''}`} {...(n.inbox ? { 'data-inbox-item': '' } : {})}>
      <span className={`chip need-chip ${n.tone ?? ''}`}>
        <Ico as={n.icon} /> {n.chip}
      </span>
      <span className="need-text">{n.text}</span>
      {n.action && <span className="need-action">{n.action}</span>}
    </li>
  )

  const feed = <StillSaysLines world={world} pages={entities} onLines={setStillSays} />
  // On Your first game's page: only when something waits, so an empty card doesn't push the walk down.
  if (onlyWhenAny && !asks.length && !mind.length && more <= 0) return feed
  return (
    <section className="card needs-you" data-inbox-total={inbox.total}>
      {feed}
      <div className="card-head">
        <h2>
          Needs you{s && stage !== 'played' ? ` before #${s.number}` : ''} {waiting > 0 && <span className="count alert">{waiting}</span>} <Help topic="needsYou" />
        </h2>
        <Link className="small" to={`${w}/questions`}>
          Inbox{inbox.total ? ` · ${inbox.total}` : ''}
        </Link>
      </div>
      {waiting === 0 && (
        <p className="muted small all-caught-up">
          <Ico as={CheckCircle} /> {mind.length ? 'Nothing is waiting on you.' : 'All caught up.'}
        </p>
      )}
      {(asks.length > 0 || more > 0) && (
        <ul className="needs">
          {asks.map(row)}
          {more > 0 && (
            <li className="need" data-inbox-more={more}>
              <Link to={`${w}/questions`}>…and {more} more in the Inbox</Link>
            </li>
          )}
        </ul>
      )}
      {mind.length > 0 && (
        <>
          <p className="muted small keep-in-mind">Keep in mind (not counted above)</p>
          <ul className="needs">{mind.map(row)}</ul>
        </>
      )}
      {wantedOpen && <WantedPages worldId={world.id} entities={entities} sessions={sessions} />}
      {reading && <ReviewCharacter world={world} request={reading} player={inbox.nameOf(reading.userId)} onClose={() => setReading(undefined)} onDone={inbox.reload} />}
      {suggested && <ReviewSuggestion world={world} suggestion={suggested} player={inbox.nameOf(suggested.userId)} onClose={() => setSuggested(undefined)} onDone={inbox.reload} />}
    </section>
  )
}

const recapSkipKey = (sessionId: string) => `atlas-recap-skip:${sessionId}`
const recapSkipped = (sessionId: string) => {
  try {
    return localStorage.getItem(recapSkipKey(sessionId)) === '1'
  } catch {
    return false
  }
}

/**
 * The session just played, when players have no recap for it yet: none written ("Write it"), or one
 * written but still GM only ("Reveal to players", with Undo). "Skip" quiets it on this device.
 */
function recapRow(world: World, sessions: Session[], inHand: InHand | undefined, skip: (id: string) => void): Need | undefined {
  if (!inHand) return undefined
  const last = sessions
    .filter((x) => x.campaignId === inHand.campaign.id && x.playedAt && x.id !== inHand.session.id)
    .sort((a, b) => b.number - a.number)[0]
  if (!last || recapSkipped(last.id)) return undefined
  const written = !!last.recap.trim()
  if (written && last.visibility === 'players') return undefined
  const skipButton = (
    <button className="small ghost" onClick={() => skip(last.id)} title="Don’t remind me about this one on this device">
      Skip
    </button>
  )
  if (!written)
    return {
      key: 'recap',
      chip: 'Recap',
      icon: Eye,
      tone: 'warn',
      text: <>Players have no recap of #{last.number} {last.title} yet</>,
      action: (
        <span className="row">
          <Link className="button small" to={`${worldPath(world.id)}/s/${last.id}?tab=recap`}>
            Write it
          </Link>
          {skipButton}
        </span>
      ),
    }
  return {
    key: 'recap',
    chip: 'Recap',
    icon: Eye,
    tone: 'warn',
    text: <>The recap of #{last.number} {last.title} is still GM only</>,
    action: (
      <span className="row">
        {/* The same "Players will see" review as on the session, opened there, before anything is shown. */}
        <Link className="button small" to={`${worldPath(world.id)}/s/${last.id}?tab=recap&show=1`}>
          Reveal to players…
        </Link>
        {skipButton}
      </span>
    ),
  }
}

/** "Set the play date": a date box in place; the session takes the day you pick (today or later) as the day you play. */
function SetDate({ session, label = 'Set the play date' }: { session: Session; label?: string }) {
  const [open, setOpen] = useState(false)
  const [min] = useState(() => localDate())
  const campaign = useLiveQuery(() => db.campaigns.get(session.campaignId), [session.campaignId])
  if (!open)
    return (
      <button className="small" onClick={() => setOpen(true)}>
        {label}
      </button>
    )
  return (
    <span className="set-date">
      <input
        type="date"
        autoFocus
        min={min}
        aria-label={`Date of #${session.number}`}
        aria-describedby={`set-date-${session.id}`}
        onChange={async (e) => {
          const date = e.target.value
          if (!date || date < min) return
          const undo = await setPlayDate(session, date)
          // Said from what is there now: another game sooner than this one is what players read first.
          const [now, c] = await Promise.all([db.sessions.get(session.id), db.campaigns.get(session.campaignId)])
          const seen = now && c && datePlayersSee(now, c) === 'yes'
          toast(`#${session.number} is on ${new Date(`${date}T12:00`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}.${seen ? ' Players see this date.' : ''}`, undo)
        }}
      />
      <small className="muted" id={`set-date-${session.id}`}>
        {campaign?.visibility === 'gm' ? 'Players can’t see this campaign yet, so they won’t see the date.' : 'Players see this date.'}
      </small>
    </span>
  )
}

/** The answers to "Did you play it?" for a session whose date went by: yes (mark it played), or a new date. */
function Overdue({ session }: { session: Session }) {
  const { finish, busy, blocked } = useFinish(session)
  return (
    <span className="row">
      <button className="small" disabled={busy || !!blocked} title={blocked} onClick={() => finish({ sure: true })}>
        Yes, mark as played
      </button>
      <SetDate session={session} label="Pick a new date" />
    </span>
  )
}

/** The clocks still ticking, most of them at a glance; the Clocks tab has them all. */
function DeskClocks({ world, entities }: { world: World; entities: Entity[] }) {
  const clocks = tickingClocks(entities)
  if (!clocks.length) return null
  return (
    <section className="card desk-clocks">
      <div className="card-head">
        <h2>
          Progress clocks <Help topic="clocks" />
        </h2>
        <Link className="small" to={`${worldPath(world.id)}/clocks`}>
          All {clocks.length}
        </Link>
      </div>
      <ul className="desk-clock-list">
        {clocks.slice(0, 4).map(({ clock, owner }) => (
          <li key={clock.id}>
            <Link className="desk-clock" to={pagePath(world.id, owner.id)} title={owner.name}>
              <ClockFace clock={clock} size={28} />
              <span className="desk-clock-name">{clock.name}</span>
              <span className="muted small">
                {clock.filled} of {clockSize(clock)}
              </span>
              {clockReach(clock, owner) ? (
                <span className="chip need-chip good">
                  <Ico as={Eye} /> {clockReach(clock, owner) === 'some' ? 'Some players know' : 'Players know'}
                </span>
              ) : (
                <span className="chip need-chip" title={clock.known ? `GM only until “${owner.name}” is revealed` : undefined}>
                  <Ico as={LockSimple} /> GM only
                </span>
              )}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** The party at a glance: portraits, armour and hit points. */
function DeskParty({ world, entities, campaignId }: { world: World; entities: Entity[]; campaignId?: string }) {
  const party = partyOf(entities, campaignId, { activeOnly: true })
  if (!party.length) return null
  return (
    <section className="card desk-party">
      <div className="card-head">
        <h2>
          The party <Help topic="deskParty" />
        </h2>
        {campaignId && (
          <Link className="small" to={`${worldPath(world.id)}/c/${campaignId}`}>
            Campaign
          </Link>
        )}
      </div>
      <ul className="desk-party-list">
        {party.map((pc) => (
          <PartyMember key={pc.id} world={world} pc={pc} />
        ))}
      </ul>
    </section>
  )
}

function PartyMember({ world, pc }: { world: World; pc: Entity }) {
  const image = useAssetUrl(pc.imageId)
  const ac = detailOf(pc, 'AC')
  const hp = detailOf(pc, 'HP')
  return (
    <li>
      <Link className="desk-pc" to={pagePath(world.id, pc.id)}>
        <span className="desk-pc-picture">{image ? <img src={image} alt="" /> : <span aria-hidden="true">{initials(pc.name)}</span>}</span>
        <span className="desk-pc-text">
          <b>{firstName(pc.name)}</b>
          <small className="muted">{[ac && `AC ${ac}`, hp && `HP ${hp}`].filter(Boolean).join(' · ') || typeLabel(pc, world).one}</small>
        </span>
      </Link>
    </li>
  )
}

/**
 * The next few sessions of each running campaign, with their stage, and the campaigns themselves.
 * “+ New session” plans the next one of the campaign in hand. Before a campaign has a session the
 * strip above already says so with its one button, so this card waits until there is one.
 */
function ComingUp({
  world,
  campaigns,
  sessions,
  playing,
  inHand,
  onNewCampaign,
}: {
  world: World
  campaigns: Campaign[]
  sessions: Session[]
  playing: string[]
  inHand?: InHand
  onNewCampaign: () => void
}) {
  const w = worldPath(world.id)
  const navigate = useNavigate()
  // The running campaigns, and a paused or finished one while a session of it is still being played.
  const running = campaignsOnDesk(campaigns, sessions, playing)
  const next = sessions
    .filter((s) => running.some((c) => c.id === s.campaignId) && (!isPlayed(s) || playing.includes(s.id)))
    .sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999') || a.number - b.number)
    .slice(0, 4)
  const booked = running.filter((c) => upcoming(c) && !next.some((s) => s.campaignId === c.id))
  // Campaigns still finding a date (dates on offer, none booked): the planner's best date so far (3b).
  const finding = running.filter((c) => !upcoming(c) && c.schedule?.some((o) => stillAhead(o)))
  if (!inHand && !booked.length && !finding.length) return null
  const campaign = inHand?.campaign
  return (
    <section className="card coming-up">
      <div className="card-head">
        <h2>
          Next sessions <Help topic="comingUp" />
        </h2>
        {campaign && (
          <button
            className="small"
            title={`Plan the next session of ${campaign.name}`}
            onClick={async () => {
              const s = await createNextSession(world.id, campaign.id)
              navigate(`${w}/s/${s.id}?tab=prep`)
            }}
          >
            <Ico as={Plus} /> New session
          </button>
        )}
      </div>
      {!next.length && !booked.length && !finding.length && <p className="muted small">No sessions planned.</p>}
      <ul className="coming-list">
        {next.map((s) => (
          <li key={s.id}>
            <Link to={`${w}/s/${s.id}`}>
              <span className="coming-name">
                #{s.number} {titleOf(s)}
              </span>
              {running.length > 1 && <small className="muted">{running.find((c) => c.id === s.campaignId)?.name}</small>}
            </Link>
            <StageChip stage={sessionStage(s, playing.includes(s.id))} />
          </li>
        ))}
        {booked.map((c) => (
          <li key={c.id}>
            <Link to={`${w}/c/${c.id}`}>
              <span className="coming-name">{c.name}</span>
              <small className="muted">{showDate(upcoming(c)!)}</small>
            </Link>
          </li>
        ))}
        {finding.map((c) => (
          <BestDateSoFar key={`find-${c.id}`} world={world} campaign={c} to={`${w}/c/${c.id}`} />
        ))}
      </ul>
      {campaigns.length > 0 && (
        <p className="small coming-campaigns">
          {campaigns.map((c, i) => (
            <span key={c.id}>
              {i > 0 && ' · '}
              <Link to={`${w}/c/${c.id}`}>{c.name}</Link>
              {c.status !== 'active' && <span className="muted"> ({c.status})</span>}
            </span>
          ))}
          {' · '}
          <button className="link small" onClick={onNewCampaign}>
            + Another campaign
          </button>
        </p>
      )}
    </section>
  )
}

/** The pages changed most lately, one line each. */
function RecentlyChanged({ world, entities }: { world: World; entities: Entity[] }) {
  // Only what was changed since the world came to this device: a freshly opened example world would
  // otherwise list pages that all carry the same time, in no real order.
  const recent = [...entities]
    .filter((e) => !e.template && e.updatedAt > world.createdAt + 5_000)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, 6)
  if (!recent.length) return null
  return (
    <section className="card recently-changed">
      <h2>Recently changed <Help topic="recentChanges" /></h2>
      <ul className="recent-list">
        {recent.map((e) => (
          <li key={e.id}>
            <Link to={pagePath(world.id, e.id)}>
              <TypeIcon type={e.type} custom={world.customTypes?.find((c) => c.id === e.customType)} size="1em" /> {e.name}
            </Link>
            <span className="muted small">
              {typeLabel(e, world).one} · {ago(e.updatedAt)}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** The world in numbers, each one a way into its list. */
function StatLine({ world, entities, sessions }: { world: World; entities: Entity[]; sessions: Session[] }) {
  const w = worldPath(world.id)
  const maps = useLiveQuery(() => db.maps.where({ worldId: world.id }).count(), [world.id]) ?? 0
  const quests = entities.filter(isOpenQuest).length
  const planned = sessions.filter((s) => !isPlayed(s)).length
  const pages = entities.filter((e) => !e.template).length
  return (
    <p className="statline desk-statline">
      <Link to={`${w}/everything`}>
        <b>{pages}</b> page{pages === 1 ? '' : 's'}
      </Link>
      <Link to={`${w}/maps`}>
        <b>{maps}</b> map{maps === 1 ? '' : 's'}
      </Link>
      <Link to={`${w}/quests`}>
        <b>{quests}</b> open quest{quests === 1 ? '' : 's'}
      </Link>
      <Link to={`${w}/session`}>
        <b>{planned}</b> session{planned === 1 ? '' : 's'} to play
      </Link>
    </p>
  )
}

export function NewCampaign({
  worldId,
  defaultSystem,
  onClose,
  onCreated,
}: {
  worldId: string
  defaultSystem: string
  onClose: () => void
  onCreated: (id: string) => void
}) {
  // A name to start from, picked when the box opens so typing replaces it (FIRSTRUN-10).
  const count = useLiveQuery(() => db.campaigns.where({ worldId }).count(), [worldId])
  // The campaign players already see, if any: a second one starts GM only (see the note where it is made).
  const seen = useLiveQuery(async () => (await db.campaigns.where({ worldId }).toArray()).find((c) => c.visibility !== 'gm')?.name ?? '', [worldId])
  const [typed, setName] = useState<string>()
  const name = typed ?? (count === undefined ? '' : suggestedCampaignName(count))
  // A world nobody has picked a game for yet asks which one, with none picked; leaving it means no rules in particular.
  const [system, setSystem] = useState(defaultSystem === GAME_SYSTEMS[0] ? '' : defaultSystem)
  return (
    <Modal title="New campaign" onClose={onClose}>
      <form
        className="form"
        onSubmit={async (e) => {
          e.preventDefault()
          if (!name.trim()) return
          const id = newId()
          const game = system ? asListed(system) : GAME_SYSTEMS[0]
          const othersSee = (await db.campaigns.where({ worldId }).toArray()).some((c) => c.visibility !== 'gm')
          await db.campaigns.add({
            id,
            worldId,
            name: name.trim(),
            system: game,
            description: '',
            status: 'planning',
            // A world's first campaign players can see starts visible (the owner's answer 12b): its sessions
            // and pages still start GM only and are revealed one by one. With one already visible a new
            // campaign starts GM only: two visible campaigns split the world by campaign (src/campaignRule.ts),
            // and a player with no character in either would lose the first one's sessions without a word.
            visibility: othersSee ? 'gm' : 'players',
            createdAt: Date.now(),
          })
          // The game system is asked here, once: the world's first campaign sets the world's too (New world doesn't ask).
          if ((await db.campaigns.where({ worldId }).count()) === 1) await db.worlds.update(worldId, { system: game, updatedAt: Date.now() })
          onCreated(id)
        }}
      >
        <p className="muted small">A campaign is one group’s story in this world: its sessions, its party and its quests. The world can hold more than one.</p>
        {seen && <p className="muted small">Players already see “{seen}”, so this one starts GM only. Reveal it from its own page when it’s ready: from then on each player gets the campaign their character plays in.</p>}
        <label>
          Name
          <input autoFocus key={count === undefined ? 'wait' : 'ready'} value={name} onFocus={(e) => e.target.select()} onChange={(e) => setName(e.target.value)} placeholder="e.g. The Lantern Gutters" />
        </label>
        {/* The world's own words for its game keep a line, when they aren’t on the list: what is shown is what is made (WORLDBUILDING-2, CAMPAIGN-22). */}
        <GamePicker title="Which game?" value={system} onChange={setSystem} own={[defaultSystem]} unpicked="Not picked yet (no rules in particular)" />
        {/* A second campaign is GM only, name and all: the line above says so (LIVE-10, CAMPAIGN-22). */}
        <p className="muted small">{seen ? 'Its sessions and pages start GM only too.' : 'Players can see the campaign’s name straight away. Its sessions and pages start GM only, so nothing more reaches them until you reveal it.'}</p>
        <div className="row end">
          <button type="button" onClick={onClose}>Cancel</button>
          <button className="primary" disabled={!name.trim()}>Create</button>
        </div>
      </form>
    </Modal>
  )
}

