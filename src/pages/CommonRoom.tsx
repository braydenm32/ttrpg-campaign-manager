import { ReadAloud } from '../ai/ReadAloud'
import { useEffect, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { type Campaign, type Entity, type World } from '../db'
import { useBuilding } from '../building'
import { Help, type HelpTopic } from '../help'
import { useAssetUrl, useVisibleEntities } from '../hooks'
import { Markdown, splitSecrets, stripSecrets } from '../Markdown'
import { useCharacterOwners } from '../players/owners'
import { addToPartyNotes, MyNote, NotesText, PlayerNotesBox } from '../players/Notes'
import { ApprovedCharacterNotes, MyNewCharacters } from '../players/NewCharacters'
import { hooksOf } from '../wants'
import { ChooseCharacter, EditMyCharacter } from '../players/Characters'
import { SessionScheduler, showDate } from '../players/Schedule'
import { MySuggestions, SuggestNewPageButton } from '../players/Suggestions'
import { AskForm, pageLink, QuestionList } from '../players/Questions'
import { LeadRow, LeadsView } from '../players/Leads'
import { lastTime, liveSeenAt, markLiveSeen, nextSession, roomStage, type NextSession, type RoomStage } from '../players/roomStage'
import { plainLinks, initials } from '../text'
import { HP_KEY, keyNumbers, NumberTiles } from '../players/sheetGlance'
import { phoneSheet } from '../sheetSetup'
import { isRunning, useCampaigns, useWorldSessions } from '../threads'
import { partyOf } from '../sessions'
import { Said } from '../said'
import { StatusBadge } from '../status'
import { TodayInWorld } from '../calendar'
import { hasSafety, openLeads, partyLoot, quantityLabel, useVisibleHandouts } from '../counts'
import { GameTimeBar } from '../gameClock'
import { BeingRecorded, ShowingView, spreadTitle, SpreadView, useSpreadItems } from '../showing'
import { SceneBackdrop, sceneArtOf } from '../sceneArt'
import { SpeakerCard } from '../speaking'
import { XCardButton } from './Safety'
import { JourneyLine, RollableFacts, SharedTableRoller, SignalButtons, TableDice, TimerList, TurnOrder, useMe } from '../atTheTable'
import { gmIdOf, localIdOf, sendSignal, useTable, type TableState } from '../cloud/table'
import { characterNames, useViewMode } from '../viewMode'
import { systemOf } from '../gameSystem'
import { hasInspiration } from '../gameWords'
import { AskArchivistCard } from '../ai/playersAsk'
import { Ico } from '../icons'
import {
  Article,
  Backpack,
  BookOpenText,
  CalendarBlank,
  CastleTurret,
  ChatCircleDots,
  Coins,
  HandPalm,
  Heart,
  Hourglass,
  Lock,
  MegaphoneSimple,
  MusicNotes,
  Newspaper,
  Notepad,
  NotePencil,
  ProjectorScreen,
  Question,
  Scroll,
  Shield,
  Sparkle,
  Spiral,
  Sword,
  Target,
  Television,
  UsersThree,
} from '@phosphor-icons/react'
import { useNarrow } from '../narrow'
import { askGmPath, pagePath, screenPath, worldPath } from '../paths'
import { JumpRow, useKeepScroll } from '../jump'
import { PlayerDowntime } from '../players/Downtime'
import { SignedOutCard } from '../players/SignedOut'
import { Highlights, StorySoFar } from '../highlights'
import { InstallCard } from '../install'
import { AddToCalendar } from '../addToCalendar'
import { appLink } from '../cloud/client'
import { setMyField } from '../cloud/players'
import { MyTableName } from '../players/Rename'
import { StarsAndWishesCard } from '../players/StarsWishes'
import { MySessionNote } from '../players/SessionNote'
import { PartyReputationCard, useCharacterFame } from '../reputation'
import { MyStory } from '../players/myStory'
import { journalPart, JournalTabs, usePhoneLayout } from '../players/journalTabs'
import { RoomWelcome, useWelcomeOpen, WelcomeAgain } from '../players/roomWelcome'
import { oursTable } from '../players/liveNow'
import { isDayOnly } from '../players/datePlanner'
import { NewsBanner } from '../players/News'
import { BringBackHand } from '../players/redHand'
import { LeaveWorld } from '../players/leaveWorld'
import { OwnLook } from '../lookPicker'
import { tableScreenOpens } from '../appKind'
import { firstName } from '../firstName'

/**
 * The Common Room: the players' home in a world, made for a phone in one hand. Its tabs (Now, Me,
 * Party, Journal) are in the world's frame (src/nav.ts); on a phone they're the bottom bar.
 *
 * Now answers what every player asks first, in this order: when do we play next, what happened last
 * time, what are we doing. It changes with the stage (src/players/roomStage.ts): while the GM runs
 * a session live, the scene, whose turn it is, dice and the X-card come first; just after a game
 * night, the recap does.
 */

const TABS = ['now', 'me', 'party', 'journal'] as const
type Tab = (typeof TABS)[number]
/** The tabs the Journal took the place of: their addresses open it, at their part. */
const OLD_TABS: Record<string, { tab: Tab; at: string }> = { leads: { tab: 'journal', at: 'leads' }, notes: { tab: 'journal', at: 'notes' } }

export default function CommonRoom({ world }: { world: World }) {
  const worldId = world.id
  const memberOf = world.shared?.memberOf
  // The GM previewing their own synced world sees the live table their Lectern is sending.
  const cloudId = memberOf ?? (!world.shared && world.cloud?.enabled ? world.id : undefined)
  const { previewAs } = useViewMode()
  const { table: anyTable, recording } = useTable(cloudId)
  const entities = useVisibleEntities(worldId)
  const sessions = useWorldSessions(worldId)
  const allCampaigns = useCampaigns(worldId)
  // False for a joined player's copy (`world.shared`): only the owner's own device knows.
  const building = useBuilding(world)
  const { owners } = useCharacterOwners(world)
  const me = useMe(world)
  const [params, setParams] = useSearchParams()
  // Old addresses: the overview and the scene are both Now; Leads and Notes are parts of the Journal.
  const asked = params.get('tab') ?? ''
  const tab: Tab = TABS.find((t) => t === asked) ?? OLD_TABS[asked]?.tab ?? 'now'
  // An old Leads or Notes address becomes the Journal's, at that part (Leads is at the top anyway).
  const old = OLD_TABS[asked]
  useEffect(() => {
    if (!old) return
    const next = new URLSearchParams(params)
    next.set('tab', old.tab)
    if (old.at !== 'leads' && !next.get('at')) next.set('at', old.at)
    setParams(next, { replace: true })
  }, [old, params, setParams])

  // Your characters: the ones you play, or (previewing as a player) theirs.
  const mine = memberOf
    ? me.characters.map((c) => entities.find((e) => e.id === c.id) ?? c)
    : entities.filter((e) => e.type === 'pc' && previewAs?.characterNames.some((n) => n.toLowerCase() === e.name.toLowerCase()))
  const mineIds = new Set(mine.map((c) => gmIdOf(c.id)))
  const who = memberOf ? me.who : mine.length ? mine.map((c) => firstName(c.name)).join(' & ') : 'You'
  // A world with several groups: another campaign's session isn't yours to see as "playing now".
  const table = oursTable(anyTable, mine, allCampaigns)

  // The campaigns that matter to this player: the one being played, else their characters', else all they can see.
  const liveCampaign = table ? allCampaigns.find((c) => gmIdOf(c.id) === table.session.campaignId) : undefined
  const theirs = allCampaigns.filter((c) => mine.some((m) => m.campaignId === c.id))
  const campaigns = liveCampaign ? [liveCampaign] : theirs.length ? theirs : allCampaigns
  // A Paused or Finished campaign has no "next session" (unless the GM is playing it live right now).
  const running = liveCampaign ? campaigns : campaigns.filter(isRunning)
  const next: NextSession = campaigns.length && !running.length ? { kind: 'unset' } : nextSession(running, sessions)
  const ids = new Set(campaigns.map((c) => c.id))
  const last = lastTime(sessions.filter((s) => !ids.size || ids.has(s.campaignId)))
  const campaign = liveCampaign ?? (next.kind === 'booked' || next.kind === 'poll' ? next.campaign : undefined) ?? campaigns.find((c) => c.id === last?.campaignId) ?? campaigns[0]

  // "Just played": remembered on this device from the live link, for the day and a half after.
  const live = !!table
  useEffect(() => {
    if (live) markLiveSeen(worldId)
  }, [live, worldId, table])
  const stage = roomStage({ live, next, last, liveSeenAt: liveSeenAt(worldId) })
  // Back to a tab comes back to where you'd scrolled.
  useKeepScroll(entities.length > 0)

  const party = partyOf(entities, campaign?.id)
  // A world with no game: the owner's own preview of their worldbuilding world (as the rest of their
  // app decides it), with nothing being played live (the owner's 7b: the Common Room stays, without the
  // cards that can only be empty then). A joined player can't tell: a campaign the GM keeps hidden, or
  // one none of their characters plays in, never reaches them, so their room stays whole.
  const noGame = building && !table
  const ctx: RoomContext = { world, worldId, memberOf, cloudId, table, entities, mine, mineIds, who, party, owners, campaign, campaigns, sessions, next, last, stage, noGame, previewNames: memberOf ? [] : (previewAs?.characterNames ?? []) }

  return (
    <div className={`page common-room stage-${stage}`}>
      {/* The GM's app is recording (not shown for another group's session being played). */}
      {memberOf && recording && (!anyTable || table) && <BeingRecorded help />}
      {tab === 'now' && <NowTab ctx={ctx} />}
      {tab === 'me' && <MeTab ctx={ctx} />}
      {tab === 'party' && <PartyTab ctx={ctx} />}
      {tab === 'journal' && <JournalTab ctx={ctx} />}
    </div>
  )
}

interface RoomContext {
  world: World
  worldId: string
  memberOf?: string
  cloudId?: string
  table: TableState | null
  entities: Entity[]
  mine: Entity[]
  /** The GM's ids of your characters. */
  mineIds: Set<string>
  /** The name your rolls and notes are signed with. */
  who: string
  party: Entity[]
  owners: Map<string, { name: string; mine: boolean; pending?: boolean }>
  campaign?: Campaign
  campaigns: Campaign[]
  sessions: ReturnType<typeof useWorldSessions>
  next: NextSession
  last?: ReturnType<typeof useWorldSessions>[number]
  stage: RoomStage
  /**
   * The owner previewing their own worldbuilding world (`useBuilding`), with nothing live: a world with
   * no game. Now then leaves out the cards that can only be empty (next session and recap, what we're
   * doing with no leads, you with no character to be) and is headed Now; Dice stays. Never on a joined
   * player's device, which can't know a world has no campaign. The same pages arrive either way.
   */
  noGame: boolean
  /** Previewing as one player: their characters' names. */
  previewNames: string[]
}

/** The player character sheet's phone details for this player's game (src/sheetSetup.ts). */
const roomSheet = (ctx: RoomContext) => phoneSheet(ctx.world, systemOf(ctx.world, ctx.campaign))
/** A detail by its exact name, for setMyField. */
const exactly = (key: string) => new RegExp(`^${key.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i')

const roomLink = (worldId: string, tab: Tab, at?: string) => (tab === 'now' ? worldPath(worldId) : `${worldPath(worldId)}?tab=${tab}${at ? `&at=${at}` : ''}`)

/** "in 2 hours", "tomorrow", "in 3 days" (counted in days on the calendar, so Saturday evening is "in 3 days" all Wednesday). */
function until(t: number, wholeDay = false) {
  if (wholeDay && t <= Date.now()) return 'today'
  const ms = t - Date.now()
  if (ms <= 15 * 60_000) return 'starting now'
  const h = ms / 3_600_000
  if (h < 1) return `in ${Math.round(ms / 60_000)} minutes`
  const days = Math.round((new Date(t).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86_400_000)
  if (days < 1) return `in ${Math.round(h)} hour${Math.round(h) === 1 ? '' : 's'}`
  return days === 1 ? 'tomorrow' : `in ${days} days`
}

/** "just now", "5 minutes ago"… */
export function ago(t: number) {
  const m = Math.round((Date.now() - t) / 60_000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m} minute${m === 1 ? '' : 's'} ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} hour${h === 1 ? '' : 's'} ago`
  return new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}

/** A session's name as players know it: "Session 3: The Ford", without saying "Session 3" twice. */
const sessionName = (s: { number: number; title: string }) => (/^session \d+$/i.test(s.title.trim()) ? s.title : `Session ${s.number}: ${s.title}`)

/** A tab's heading, with its help tip and anything that goes on the right. */
function TabHead({ title, help, children }: { title: ReactNode; help: HelpTopic; children?: ReactNode }) {
  return (
    <header className="room-head">
      <h1>
        {title} <Help topic={help} />
      </h1>
      {children}
    </header>
  )
}

function Card({ title, icon, to, more, className = '', children, help }: { title: string; icon?: Parameters<typeof Ico>[0]['as']; to?: string; more?: string; className?: string; children: ReactNode; help?: HelpTopic }) {
  return (
    <section className={`card room-card ${className}`}>
      <div className="room-card-head">
        <h2>
          {icon && <Ico as={icon} />} {title} {help && <Help topic={help} />}
        </h2>
        {to && (
          <Link className="room-more" to={to}>
            {more ?? 'Open'}
          </Link>
        )}
      </div>
      {children}
    </section>
  )
}

// ——— Now ———

function NowTab({ ctx }: { ctx: RoomContext }) {
  const { world, worldId, stage, campaign, memberOf } = ctx
  // Just after joining (JoinWorld adds ?joined=1) the "keep this on your phone" card comes first.
  const [params] = useSearchParams()
  const joined = params.get('joined') === '1'
  // A paused or finished campaign isn't looking for a date (unless it's the one being played live right now).
  const voting = ctx.campaigns.filter((c) => c.schedule?.length && (!!ctx.table || isRunning(c)))
  const scheduler = voting.length > 0 && (
    <div id="when" className="room-when">
      {voting.map((c) => (
        <SessionScheduler key={c.id} world={world} campaign={c} isGM={false} heading={voting.length > 1 ? `Next session: ${c.name}` : 'When can you play?'} />
      ))}
    </div>
  )
  // When the dates are still being voted on, the poll sits inside the Next session row instead of a card of its own.
  const polled = ctx.next.kind === 'poll' && !!scheduler
  // The GM's "Send to your players" link (?at=when) opens right at the date planner.
  const toWhen = params.get('at') === 'when' && !!scheduler
  useEffect(() => {
    if (toWhen) document.getElementById('when')?.scrollIntoView({ block: 'start' })
  }, [toWhen])
  const showing = world.showing || world.spread ? <OnTheTable world={world} entities={ctx.entities} big={stage === 'during'} /> : null
  // Someone new here (JOURNEYS-30): no game seen on this device yet, and no character of their own or the
  // welcome still up. Their Now is headed Welcome, then their character, then the dates. It stays so until
  // they leave the page, so closing the welcome never shuffles what's under it.
  const welcomeUp = useWelcomeOpen(worldId)
  const [cameNew] = useState(welcomeUp)
  const neverPlayed = !!memberOf && !liveSeenAt(worldId)
  const newHere = neverPlayed && stage !== 'during' && (welcomeUp || cameNew || !ctx.mine.length)
  const xcard = !!memberOf && !!world.safety?.xcard && stage !== 'during' && (
    <span className="room-head-xcard">
      <XCardButton cloudId={memberOf} small />
      <BringBackHand world={world} />
    </span>
  )
  const you = (!ctx.noGame || ctx.mine.length > 0 || ctx.party.length > 0) && <YouCard ctx={ctx} />
  const welcome = memberOf && <RoomWelcome worldId={worldId} worldName={world.name} />
  const clocks = (
    <>
      <ApprovedCharacterNotes world={world} />
      <TodayInWorld world={world} />
      <GameTimeBar world={world} />
    </>
  )

  return (
    <>
      <TabHead title={newHere ? 'Welcome' : ctx.noGame ? 'Now' : stage === 'during' ? 'Playing now' : stage === 'after' ? 'After the game' : 'Before next session'} help="roomNow">
        <span className="room-sub muted small">
          {campaign?.name}
        </span>
        {/* On a phone between sessions the X-card is at the top of Now (18e), under the welcome before a first game (JOURNEYS-30); live, it is in Tell your GM and the red hand; a laptop's sidebar has one. */}
        {!neverPlayed && xcard}
      </TabHead>
      <Said
        at={world.spread ? `spread ${world.spread.at}` : world.showing ? `${world.showing.id} ${world.showing.at}` : ''}
        text={world.spread ? `On the table now: ${world.spread.title?.trim() || 'several handouts'}` : world.showing ? `On the table now: ${world.showing.title}` : ''}
      />
      <SignedOutCard world={world} />
      {/* A first word on what the room and its tabs are, once per world on this device (18d). During a game the table comes first (LIVE-15). */}
      {stage !== 'during' && (
        <>
          {welcome}
          {neverPlayed && xcard}
          {!newHere && clocks}
          {joined && !newHere && <InstallCard place="joined" />}
        </>
      )}
      {stage === 'during' && (
        <>
          <LiveTable ctx={ctx} />
          {showing}
          {/* Your numbers are what you look at mid-fight, so they sit right under the live card. */}
          <YouCard ctx={ctx} />
          {clocks}
          {welcome}
          {memberOf && <NewsBanner world={world} />}
          {joined && <InstallCard place="joined" />}
        </>
      )}
      <div className={`room-now ${stage === 'during' ? 'one' : ''}`}>
        <div className="room-main">
          {newHere && (
            <>
              {you}
              {!ctx.noGame && <Answers ctx={ctx} poll={polled ? scheduler : undefined} />}
              {!polled && scheduler}
              {clocks}
              {joined && <InstallCard place="joined" />}
            </>
          )}
          {stage === 'after' && <LastTimeFull ctx={ctx} />}
          {stage !== 'during' && showing}
          {!newHere && !ctx.noGame && <Answers ctx={ctx} poll={polled ? scheduler : undefined} />}
          {stage !== 'during' && ctx.last && <StarsAndWishesCard world={world} session={ctx.last} mine={ctx.mine} stage={stage} />}
          {stage !== 'during' && !newHere && !polled && scheduler}
          {(!ctx.noGame || openLeads(ctx.entities).length > 0) && <DoingCard ctx={ctx} />}
          {stage === 'after' && <AfterLoot ctx={ctx} />}
          {stage === 'after' && memberOf && (
            <Card title="Group notes" icon={Notepad} to={roomLink(worldId, 'journal', 'notes')} more="All notes">
              <PartyNotesPeek ctx={ctx} />
            </Card>
          )}
        </div>
        {stage !== 'during' && (
          <aside className="room-side">
            {!newHere && you}
            {memberOf && <TellYourGm ctx={ctx} />}
          </aside>
        )}
      </div>
      {stage === 'during' && !polled && scheduler}
      {ctx.party.length > 0 && <PartyStrip ctx={ctx} />}
      {campaign && stage === 'before' && <StoryCard ctx={ctx} campaign={campaign} />}
      {!joined && stage !== 'during' && <InstallCard />}
      {/* While the GM is live the big dice are at the top; the rest of the time a small card keeps them in reach. */}
      {stage !== 'during' && (
        <Card title="Dice" icon={Sparkle} className="room-dice-foot">
          <TableDice worldId={worldId} cloudId={undefined} who={ctx.who} system={systemOf(world, campaign)} />
        </Card>
      )}
      <RoomFoot ctx={ctx} />
    </>
  )
}

/** The three answers: when we play next, what happened last time (and, with no recap yet, saying so). */
function Answers({ ctx, poll }: { ctx: RoomContext; poll?: ReactNode }) {
  const { next, last, worldId, stage } = ctx
  return (
    <section className="card room-answers" aria-label="Next session and last time">
      <div className="answer-row">
        <span className={`stage-chip ${next.kind === 'unset' ? 'warn' : ''}`}>
          <Ico as={CalendarBlank} /> Next session
        </span>
        <div className="answer-text">
          {next.kind === 'booked' ? (
            <>
              <b>{showDate(next.at)}</b> <span className="muted small">· {until(next.time, isDayOnly(next.at))}</span>
              {next.at.note && <div className="muted small">{next.at.note}</div>}
              <div>
                <AddToCalendar title={next.campaign.name} at={next.at} details={next.at.note} link={appLink(worldPath(worldId))} />
              </div>
            </>
          ) : next.kind === 'dated' ? (
            <>
              <b>{new Date(next.time).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}</b>{' '}
              <span className="muted small">· {sessionName(next.session)}</span>
            </>
          ) : next.kind === 'poll' ? (
            <>
              <b>Not booked yet</b>{' '}
              <span className="muted small">
                · your GM suggested {next.count === 1 ? 'a date' : `${next.count} dates`}
              </span>
              {poll}
            </>
          ) : (
            <>
              <b>Not set yet</b> <span className="muted small">· your GM hasn’t picked a date</span>
            </>
          )}
        </div>
      </div>
      {stage !== 'after' && (
        <div className="answer-row">
          <span className="stage-chip">
            <Ico as={Scroll} /> Recap
          </span>
          <div className="answer-text">
            {last ? (
              <>
                <b>{sessionName(last)}</b>
                <div className="recap-short">
                  <Markdown text={last.recap} entities={ctx.entities} worldId={worldId} showSecrets={false} />
                </div>
                <Link className="answer-link" to={`${worldPath(worldId)}/s/${last.id}`}>
                  Read it all
                </Link>
                <MySessionNote world={ctx.world} sessionId={last.id} />
              </>
            ) : (
              <span className="muted">Nothing yet. Your GM’s recap of each session lands here.</span>
            )}
          </div>
        </div>
      )}
    </section>
  )
}

/** Just after a game night: the recap, in full, first. */
function LastTimeFull({ ctx }: { ctx: RoomContext }) {
  const { last, worldId, entities, sessions, table } = ctx
  // A session played after the newest recap: the write-up isn't in yet.
  const newer = !last || (!!table && table.session.number > last.number)
  return (
    <section className="card room-card room-recap">
      <div className="room-card-head">
        <h2>
          <Ico as={Scroll} /> Recap
        </h2>
        {last && <ReadAloud text={last.recap} id={`room-${last.id}`} />}
      </div>
      {last && !newer ? (
        <>
          <div className="muted small">{sessionName(last)}</div>
          <div className="recap-peek">
            <Markdown text={last.recap} entities={entities} worldId={worldId} showSecrets={false} />
          </div>
          <Link className="answer-link" to={`${worldPath(worldId)}/s/${last.id}`}>
            Read it all
          </Link>
          <MySessionNote world={ctx.world} sessionId={last.id} />
          <Highlights session={sessions.find((s) => s.id === last.id)!} entities={entities} worldId={worldId} isGM={false} />
        </>
      ) : (
        <p className="muted">Your GM hasn’t written up the last session yet. Their recap lands here.</p>
      )}
    </section>
  )
}

/** Leads (once “What we're doing”, the owner's 5a): the leads under way first, three of them, and how many more there are. */
function DoingCard({ ctx }: { ctx: RoomContext }) {
  const { entities, worldId } = ctx
  const leads = openLeads(entities)
  return (
    <Card title="Leads" icon={Spiral} to={leads.length ? roomLink(worldId, 'journal') : undefined} more={leads.length > 3 ? `All ${leads.length} leads` : 'All leads'} className="room-doing">
      {leads.length ? (
        <ul className="lead-list">
          {leads.slice(0, 3).map((e) => (
            <LeadRow key={e.id} e={e} worldId={worldId} />
          ))}
        </ul>
      ) : (
        <p className="muted small">No open leads yet. When your GM shares a quest or a rumour, it shows here.</p>
      )}
    </Card>
  )
}

/** After a game night: what the party carries now (the purse is on the Party tab). */
function AfterLoot({ ctx }: { ctx: RoomContext }) {
  const { items } = partyLoot(ctx.entities, ctx.world, true)
  if (!items.length) return null
  const newest = [...items].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 3)
  return (
    <Card title="Party loot" icon={Backpack} to={`${worldPath(ctx.worldId)}/loot`} more="All of it">
      <p className="small">
        The party carries {items.length} thing{items.length === 1 ? '' : 's'}. Lately:{' '}
        {newest.map((i, n) => (
          <span key={i.id}>
            {n > 0 && ', '}
            <Link to={pagePath(ctx.worldId, i.id)}>{i.name}</Link>
          </span>
        ))}
        .
      </p>
    </Card>
  )
}

/** While the GM runs a session live: where we are, the music, timers, whose turn, then dice and a word to the GM. */
function LiveTable({ ctx }: { ctx: RoomContext }) {
  const { table, world, memberOf, cloudId, entities } = ctx
  const t = table!
  const sceneId = t.scene?.entityId && localIdOf(memberOf, t.scene.entityId)
  const scenePage = sceneId ? entities.find((e) => e.id === sceneId) : undefined
  const turn = t.combat?.order.find((x) => x.id === t.combat?.turnId)
  const yours = !!turn?.entityId && ctx.mineIds.has(turn.entityId)
  return (
    <>
      <section className={`card room-card room-live ${yours ? 'yours' : ''} ${sceneArtOf(world) ? 'with-art' : ''}`}>
        <SceneBackdrop world={world} className="in-card" />
        <div className="room-card-head">
          <span className="stage-chip good">
            <span className="live-dot" /> Playing now
          </span>
          <span className="muted small">{sessionName(t.session)}</span>
          <TableScreenLink worldId={world.id} />
        </div>
        <YouAtTheTable ctx={ctx} />
        <h2 className="room-scene">
          <Ico as={CastleTurret} /> {scenePage ? <Link to={pagePath(world.id, scenePage.id)}>{scenePage.name}</Link> : (t.scene?.name ?? 'Your GM is setting the scene')}
        </h2>
        {scenePage?.summary && <p>{plainLinks(scenePage.summary)}</p>}
        {t.speaker && <SpeakerCard speaker={t.speaker} worldId={world.id} memberOf={memberOf} />}
        {t.music && (
          <p className="small">
            <Ico as={MusicNotes} /> {t.music.join(', ')}
          </p>
        )}
        {t.journey && <JourneyLine journey={t.journey} />}
        {t.timers && <TimerList timers={t.timers} />}
        {turn && (
          <p className={`room-turn ${yours ? 'yours' : ''}`}>
            <Ico as={Sword} /> {yours ? <b>Your turn!</b> : <>{turn.name}’s turn</>} <span className="muted small">· round {t.combat!.round}</span>
          </p>
        )}
        {t.combat ? <TurnOrder combat={t.combat} mine={ctx.mineIds} /> : <p className="muted small">No fight on right now.</p>}
      </section>
      <div className="room-live-tools">
        <Card title="Dice" icon={Sparkle} help="tableDice">
          <TableDice worldId={world.id} cloudId={memberOf ? cloudId : undefined} who={ctx.who} system={systemOf(world, ctx.campaign)} />
          <PlayerTables ctx={ctx} />
        </Card>
        <Card title="Tell your GM" icon={ChatCircleDots} help="tableSignals">
          <SignalButtons cloudId={memberOf ? cloudId : undefined} who={ctx.who} />
          {memberOf && world.safety?.xcard && <XCardButton cloudId={memberOf} />}
          {memberOf && world.safety?.xcard && <BringBackHand world={world} />}
          {memberOf && (
            <Link className="room-more" to={askGmPath(world.id)}>
              Ask your GM something privately
            </Link>
          )}
        </Card>
      </div>
    </>
  )
}

/** The tables the GM lets players roll ("Players can roll this"), under the dice while the GM plays live. */
function PlayerTables({ ctx }: { ctx: RoomContext }) {
  const tables = ctx.entities.filter((e) => e.type === 'table' && !e.template)
  const marked = tables.filter((t) => t.playersRoll)
  if (!marked.length) return null
  return (
    <div className="player-tables">
      <h3 className="small">
        Roll on a table <Help topic="playersRoll" />
      </h3>
      <SharedTableRoller world={ctx.world} tables={tables} choices={marked} entities={ctx.entities} />
    </div>
  )
}

/** The table screen on this device, in a tab of its own (for a laptop or a TV; not on a phone, the owner's question 29). */
function TableScreenLink({ worldId }: { worldId: string }) {
  if (useNarrow()) return null
  return (
    <span className="row table-screen-link">
      <Link className="button small" to={screenPath(worldId)} target="_blank" title={`Opens what your GM shows the table, full size, ${tableScreenOpens()}: for a laptop or TV of your own`}>
        <Ico as={ProjectorScreen} /> Table screen
      </Link>
      <Help topic="playersScreen" />
    </span>
  )
}

/**
 * The game-night strip: each of your characters with their hit points (from their page, which you
 * can change under You) and, in a fight, the conditions your GM has put on them ("Poisoned", "Prone").
 */
function YouAtTheTable({ ctx }: { ctx: RoomContext }) {
  const order = ctx.table?.combat?.order ?? []
  if (!ctx.mine.length) return null
  return (
    <div className="you-strip">
      <ul aria-label="You at the table">
      {ctx.mine.map((c) => {
        const hp = c.fields.find((f) => !f.gm && HP_KEY.test(f.key.trim()) && f.value.trim())
        const turn = order.find((x) => x.entityId === gmIdOf(c.id))
        return (
          <li key={c.id}>
            <b>{firstName(c.name)}</b>
            {hp && (
              <span className="you-hp" title={hp.key}>
                <Ico as={Heart} /> {hp.value}
              </span>
            )}
            {turn?.conditions?.map((k) => (
              <span key={k} className="tag">
                {k}
              </span>
            ))}
            {turn && !turn.conditions?.length && <span className="muted small">no conditions</span>}
          </li>
        )
      })}
      </ul>
      <Help topic="youAtTheTable" />
    </div>
  )
}

/** What the GM is showing now, and a way to the handouts from before. Only there when something is shown. */
function OnTheTable({ world, entities, big }: { world: World; entities: Entity[]; big?: boolean }) {
  const items = useSpreadItems(world)
  const up = new Set(items.map((i) => i.handoutId))
  const earlier = useVisibleHandouts(world, entities).filter((h) => h.id !== world.showing?.id && !up.has(h.id)).length
  if (world.spread)
    return items.length ? (
      <section className="card room-card on-the-table">
        <div className="room-card-head">
          <h2>
            <Ico as={Television} /> On the table now: {spreadTitle(world.spread, items.length)}
          </h2>
          <span className="muted small">Shown {ago(world.spread.at)}</span>
        </div>
        <SpreadView items={items} worldId={world.id} />
        {earlier > 0 && (
          <Link className="small" to={`${worldPath(world.id)}/handouts`}>
            Earlier handouts ({earlier})
          </Link>
        )}
      </section>
    ) : null
  const showing = world.showing!
  return (
    <section className="card room-card on-the-table">
      <div className="room-card-head">
        <h2>
          <Ico as={Television} /> On the table now
        </h2>
        <span className="muted small">Shown {ago(showing.at)}</span>
      </div>
      <div className="handout-paper">
        <div className="handout-title">{showing.title}</div>
        <ShowingView showing={showing} worldId={world.id} big={big} />
      </div>
      {earlier > 0 && (
        <Link className="small" to={`${worldPath(world.id)}/handouts`}>
          Earlier handouts ({earlier})
        </Link>
      )}
    </section>
  )
}

/** You: your character at a glance, or how to get one. */
function YouCard({ ctx }: { ctx: RoomContext }) {
  const { mine, worldId, entities } = ctx
  const c = mine[0]
  if (!c)
    return (
      <Card title="You" icon={Shield} to={roomLink(worldId, 'me')} more="Me">
        {ctx.memberOf ? <ChooseCharacter world={ctx.world} /> : <NoCharacter ctx={ctx} />}
      </Card>
    )
  const secrets = onlyYouKnow(entities, ctx.previewNames).length + entities.filter((e) => e.secretForYou).length
  return (
    <Card title="You" icon={Shield} to={roomLink(worldId, 'me')} more="Your character">
      <CharacterHead ctx={ctx} c={c} />
      <NumberTiles
        c={c}
        sheet={roomSheet(ctx)}
        onChangeHp={ctx.memberOf && ctx.cloudId ? (value) => setMyField(ctx.cloudId!, c, HP_KEY, value) : undefined}
        onSet={ctx.memberOf && ctx.cloudId ? (f, value) => setMyField(ctx.cloudId!, c, exactly(f.key), value) : undefined}
      />
      {secrets > 0 && (
        <Link className="secret-chip small" to={roomLink(worldId, 'me')}>
          <Ico as={Lock} /> {secrets === 1 ? '1 secret just for you' : `${secrets} secrets just for you`}
        </Link>
      )}
      {mine.length > 1 && <p className="small muted">Also playing: {mine.slice(1).map((x) => x.name).join(', ')}</p>}
    </Card>
  )
}

/** Ask a question or say what you do between sessions: both read only by your GM (and any co-GM). */
function TellYourGm({ ctx }: { ctx: RoomContext }) {
  return (
    <Card title="Tell your GM" icon={ChatCircleDots}>
      <div className="row two-buttons">
        <Link className="button" to={askGmPath(ctx.worldId)}>
          <Ico as={Question} /> Ask a question
        </Link>
        {ctx.mine.length > 0 && (
          <Link className="button" to={roomLink(ctx.worldId, 'journal', 'downtime')}>
            <Ico as={Hourglass} /> Downtime
          </Link>
        )}
      </div>
    </Card>
  )
}

/** The party in one line: faces and first names, to the Party tab. */
function PartyStrip({ ctx }: { ctx: RoomContext }) {
  return (
    <section className="card room-card party-strip">
      <div className="room-card-head">
        <h2>
          <Ico as={UsersThree} /> The party
        </h2>
        <Link className="room-more" to={roomLink(ctx.worldId, 'party')}>
          Who carries what
        </Link>
      </div>
      <ul className="party-faces">
        {ctx.party.map((e) => (
          <li key={e.id}>
            <Link to={pagePath(ctx.worldId, e.id)}>
              <Avatar e={e} size={36} />
              <span>
                {firstName(e.name)}
                {ctx.mineIds.has(gmIdOf(e.id)) && <small className="muted"> (you)</small>}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

function StoryCard({ ctx, campaign }: { ctx: RoomContext; campaign: Campaign }) {
  const { world, sessions, entities } = ctx
  if (!campaign.storySoFar?.trim() && sessions.filter((s) => s.campaignId === campaign.id && s.recap.trim()).length < 2) return null
  return (
    <Card title="The story so far" icon={BookOpenText} help="storySoFar" className="room-story">
      <StorySoFar world={world} campaign={campaign} sessions={sessions} entities={entities} isGM={false} compact />
    </Card>
  )
}

/** On Me: the rules and wikis for the game (Look it up), for a spell or a monster mid-session. */
function LookItUpLink({ worldId, noGame }: { worldId: string; noGame?: boolean }) {
  return (
    <p className="room-lookup small">
      <Link to={`${worldPath(worldId)}/lookup`}>
        <Ico as={Article} /> Look it up
      </Link>
      <span className="muted">{noGame ? ': search Wikipedia, Beast lore and the other worldbuilding references.' : ': search the rules and wikis for your game (spells, monsters, conditions, lore).'}</span>
    </p>
  )
}

/** The foot of Now: table rules, the table screen, handouts, past sessions. */
function RoomFoot({ ctx }: { ctx: RoomContext }) {
  const { world, worldId, campaign } = ctx
  const handouts = useVisibleHandouts(world, ctx.entities).length
  return (
    <nav className="room-foot" aria-label="More in the Common Room">
      {hasSafety(world) && !world.shared?.token && (
        <Link to={`${worldPath(worldId)}/safety`}>
          <Ico as={HandPalm} /> Table rules
        </Link>
      )}
      {/* Live, the table screen is in the session's own card. */}
      {ctx.memberOf && ctx.stage !== 'during' && (
        <Link to={screenPath(worldId)} target="_blank" title={`Opens what your GM shows the table, full size, ${tableScreenOpens()}: for a laptop or TV of your own`}>
          <Ico as={ProjectorScreen} /> Table screen
        </Link>
      )}
      {handouts > 0 && (
        <Link to={`${worldPath(worldId)}/handouts`}>
          <Ico as={Newspaper} /> Handouts ({handouts})
        </Link>
      )}
      {campaign && (
        <Link to={`${worldPath(worldId)}/c/${campaign.id}`}>
          <Ico as={Scroll} /> All sessions
        </Link>
      )}
      {ctx.memberOf && <WelcomeAgain worldId={worldId} label="What’s in the Common Room?" />}
    </nav>
  )
}

function Avatar({ e, size = 40 }: { e: Entity; size?: number }) {
  const image = useAssetUrl(e.imageId)
  return image ? (
    <img className="avatar" src={image} alt="" style={{ width: size, height: size }} />
  ) : (
    <span className="avatar" aria-hidden="true" style={{ width: size, height: size }}>
      {initials(e.name)}
    </span>
  )
}

/**
 * Passages written just for this player (":::for" their character), wherever they are. A player's
 * copy has them already picked out by the server; the GM previewing as a player matches them here.
 * Only the GM's own text counts: a player's words on their character's page can't make one.
 */
function onlyYouKnow(entities: Entity[], previewNames: string[] = []) {
  const names = new Set(characterNames(previewNames))
  return entities.flatMap((e) =>
    splitSecrets(e.body)
      .filter((seg) => (seg.kind === 'foryou' || (seg.kind === 'for' && seg.names.some((n) => names.has(n.toLowerCase())))) && seg.body.trim())
      .map((seg) => ({ page: e, text: stripSecrets(seg.body).trim() }))
      .filter((x) => x.text),
  )
}

/** A character's picture, name, one-line summary and inspiration. */
function CharacterHead({ ctx, c, big }: { ctx: RoomContext; c: Entity; big?: boolean }) {
  const { worldId, memberOf, cloudId } = ctx
  const { isGM } = useViewMode()
  const [asked, setAsked] = useState('')
  const system = systemOf(ctx.world, ctx.campaign)
  return (
    <div className="room-character">
      <div className="row">
        <Avatar e={c} size={big ? 88 : 56} />
        <div>
          <Link className="room-name" to={pagePath(worldId, c.id)}>
            {c.name}
          </Link>
          <div className="muted small">
            {plainLinks(c.summary)} <StatusBadge entity={c} showAlive />
          </div>
        </div>
      </div>
      {(!!c.inspiration || (big && hasInspiration(system))) && (
        <div className="row wrap inspiration-row">
          <span className={c.inspiration ? 'inspired' : 'muted'} title="Inspiration from your GM">
            <Ico as={Sparkle} /> {c.inspiration ? `Inspiration: ${c.inspiration}` : 'No inspiration'}
          </span>
          {memberOf && cloudId && !!c.inspiration && (
            <button
              className="small"
              disabled={!!asked}
              onClick={async () => setAsked((await sendSignal(cloudId, 'inspiration', firstName(c.name), gmIdOf(c.id))) ? 'Asked your GM.' : 'Couldn’t reach your GM.')}
            >
              Use one
            </button>
          )}
          {asked && <span className="small">{asked}</span>}
          <Help topic={isGM ? 'inspiration' : 'inspirationPlayer'} />
        </div>
      )}
    </div>
  )
}

/** The GM previewing with no character picked: why there is no “you”. (A joined player gets ChooseCharacter.) */
function NoCharacter({ ctx }: { ctx: RoomContext }) {
  // A world with no game (the owner's preview as a reader): readers have no character to be (WORLDBUILDING-1).
  if (ctx.noGame && !ctx.party.length)
    return <p className="muted small">Previewing as a reader. A world with no game has no characters to play, so there’s no “you” here: readers read the world itself, under The World.</p>
  if (!ctx.party.length)
    return (
      <p className="muted small">
        Previewing as every player, so there’s no “you” here, and no player characters to preview as yet. Make a player character page and reveal it to the players, and this becomes their seat.
      </p>
    )
  return <p className="muted small">Previewing as every player, so there’s no “you” here. Choose a character in the Player view bar above to see the Common Room as them.</p>
}

// ——— Me ———

function MeTab({ ctx }: { ctx: RoomContext }) {
  const { world, worldId, memberOf, mine, entities } = ctx
  const fame = useCharacterFame(worldId, entities)
  if (!mine.length)
    return (
      <>
        <TabHead title="Me" help="roomMe" />
        <SignedOutCard world={world} />
        <ApprovedCharacterNotes world={world} />
        {memberOf ? (
          <section className="card room-card">
            <ChooseCharacter world={world} />
          </section>
        ) : (
          <section className="card room-card">
            <NoCharacter ctx={ctx} />
          </section>
        )}
        {memberOf && (
          <section className="card room-card">
            <h2 className="room-card-title">My notes</h2>
            <MyNote world={world} entityId="" placeholder="Anything you want to remember." />
          </section>
        )}
        <MyTableName world={world} />
        <OwnLook world={world} />
        <LeaveWorld world={world} />
        <LookItUpLink worldId={worldId} noGame={ctx.noGame} />
      </>
    )
  const revealed = entities.filter((e) => e.secretForYou)
  const secrets = onlyYouKnow(entities, ctx.previewNames)
  const fameOf = fame
  return (
    <>
      <TabHead title="Me" help="roomMe" />
      <SignedOutCard world={world} />
      <ApprovedCharacterNotes world={world} />
      {/* Another character asked for, still waiting for the GM. */}
      {memberOf && [...ctx.owners.values()].some((o) => o.mine && o.pending) && (
        <section className="card room-card">
          <ChooseCharacter world={world} />
        </section>
      )}
      {mine.map((c) => {
        // The rest of the sheet, without the numbers already in the tiles.
        const tiles = keyNumbers(c, roomSheet(ctx))
        const facts = c.fields.filter((f) => !f.gm && f.value.trim() && !tiles.includes(f))
        const items = entities.filter((e) => e.type === 'item' && e.heldBy === c.id)
        const owned = ctx.owners.get(c.id)
        return (
          <section key={c.id} className="card room-card room-me">
            <CharacterHead ctx={ctx} c={c} big />
            <NumberTiles
              c={c}
              sheet={roomSheet(ctx)}
              onChangeHp={memberOf && owned?.mine && !owned.pending && ctx.cloudId ? (value) => setMyField(ctx.cloudId!, c, HP_KEY, value) : undefined}
              onSet={memberOf && ctx.owners.get(c.id)?.mine && ctx.cloudId ? (f, value) => setMyField(ctx.cloudId!, c, exactly(f.key), value) : undefined}
            />
            <div className="row wrap me-actions">
              {memberOf && owned?.mine && !owned.pending && <EditMyCharacter entity={c} cloudId={memberOf} system={world.system} />}
              <Link className="button" to={pagePath(worldId, c.id)}>
                <Ico as={BookOpenText} /> {memberOf ? 'My character’s page' : 'Their page'}
              </Link>
            </div>
            {facts.length > 0 && (
              <RollableFacts facts={facts} system={systemOf(world, ctx.campaign)} cloudId={memberOf && ctx.table ? ctx.cloudId : undefined} who={ctx.who} name={firstName(c.name)} />
            )}
            {items.length > 0 && (
              <div className="small">
                <span className="muted">Carrying: </span>
                {items.map((e, i) => (
                  <span key={e.id}>
                    {i > 0 && ', '}
                    <Link to={pagePath(worldId, e.id)}>{e.name}</Link>
                    {quantityLabel(e) && ` ${quantityLabel(e)}`}
                  </span>
                ))}
              </div>
            )}
            <MyWants c={c} world={world} />
            <MyStory c={c} sessions={ctx.sessions} worldId={worldId} fame={fameOf(c.id)} />
            {memberOf && (
              <>
                <h3 className="small">My notes on {firstName(c.name)}</h3>
                <MyNote world={world} entityId={c.id} placeholder="Plans, goals, things to bring up…" />
              </>
            )}
          </section>
        )
      })}
      {secrets.length > 0 && (
        <section className="card room-card">
          <h2 className="room-card-title">
            <Ico as={Lock} /> Just for you
          </h2>
          {secrets.map((s, i) => (
            <div key={i} className="secret for-you small">
              <Link to={pagePath(worldId, s.page.id)}>{s.page.name}</Link>
              <Markdown text={s.text} entities={entities} worldId={worldId} showSecrets={false} />
            </div>
          ))}
        </section>
      )}
      {revealed.length > 0 && (
        <section className="card room-card">
          <h2 className="room-card-title">Revealed to you (not the whole table)</h2>
          <ul className="room-list">
            {revealed.map((e) => (
              <li key={e.id}>
                <Link to={pagePath(worldId, e.id)}>{e.name}</Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      {memberOf && (
        <section className="card room-card">
          <p className="muted small">Your character died, retired or left? Write up the next one for your GM.</p>
          <MyNewCharacters world={world} />
        </section>
      )}
      <MyTableName world={world} />
      <OwnLook world={world} />
      <LeaveWorld world={world} />
      <LookItUpLink worldId={worldId} noGame={ctx.noGame} />
      <p className="room-foot-note muted small">
        My notes, Group notes, questions for your GM and downtime are in the <Link to={roomLink(worldId, 'journal', 'notes')}>Journal</Link>.
      </p>
    </>
  )
}

/** The wants and hooks the GM wrote on a player's character that players know (src/wants.ts). */
function MyWants({ c, world }: { c: Entity; world: World }) {
  const list = hooksOf(c, world, { secrets: false })
  if (!list.length) return null
  return (
    <div className="room-wants small">
      <h3 className="small">
        <Ico as={Target} /> Wants and hooks <Help topic="wantsPlayer" />
      </h3>
      <ul className="wants-list">
        {list.map((h) => (
          <li key={h.id} className={h.done ? 'done' : ''}>
            {h.done && <span className="muted">Done: </span>}
            {h.text}
          </li>
        ))}
      </ul>
    </div>
  )
}

// ——— Party ———

function PartyTab({ ctx }: { ctx: RoomContext }) {
  const { world, worldId, entities } = ctx
  const loot = partyLoot(entities, world, true)
  const carried = new Map(loot.members.map((m) => [m.holder.id, m.items]))
  const fameOf = useCharacterFame(worldId, entities)
  return (
    <>
      <TabHead title="The party" help="roomParty">
        {loot.any && (
          <Link className="room-more" to={`${worldPath(worldId)}/loot`}>
            Party loot
          </Link>
        )}
      </TabHead>
      {(loot.coin.length > 0 || loot.stash.length > 0) && (
        <section className="card room-card party-shared">
          {loot.coin.length > 0 && (
            <div className="purse">
              <Ico as={Coins} /> <span className="muted">Purse</span> <b>{loot.coin.map((c) => `${c.amount} ${c.name}`).join(' · ')}</b>
            </div>
          )}
          {loot.stash.length > 0 && (
            <div className="small">
              <span className="muted">Party stash: </span>
              <ItemLinks items={loot.stash} worldId={worldId} />
            </div>
          )}
          {!loot.items.length && <span className="muted small">Nobody carries anything yet.</span>}
        </section>
      )}
      <PartyReputationCard worldId={worldId} entities={entities} />
      {ctx.party.length ? (
        <ul className="party-list">
          {ctx.party.map((e) => {
            const owner = ctx.owners.get(e.id)
            const items = carried.get(e.id) ?? []
            const you = ctx.mineIds.has(gmIdOf(e.id))
            return (
              <li key={e.id} className={`card room-card ${you ? 'you' : ''}`}>
                <div className="row">
                  <Avatar e={e} size={52} />
                  <div className="grow">
                    <Link className="room-name" to={pagePath(worldId, e.id)}>
                      {e.name}
                    </Link>{' '}
                    <StatusBadge entity={e} />
                    {!!e.inspiration && (
                      <span className="inspired small" title="Inspiration">
                        {' '}
                        <Ico as={Sparkle} /> {e.inspiration}
                      </span>
                    )}
                    <div className="muted small clamp-2">
                      {you ? 'You' : owner && !owner.pending ? `Played by ${owner.name}` : ''}
                      {(you || (owner && !owner.pending)) && e.summary ? ' · ' : ''}
                      {plainLinks(e.summary)}
                    </div>
                  </div>
                </div>
                {items.length > 0 && (
                  <div className="small carries">
                    <Ico as={Backpack} /> <ItemLinks items={items} worldId={worldId} />
                  </div>
                )}
                {fameOf(e.id) && (
                  <div className="small carries">
                    <Ico as={MegaphoneSimple} /> {fameOf(e.id)}
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="muted">{ctx.noGame ? 'A world with no game has no party. Readers meet the people of this world under The World.' : 'Nobody’s in the party yet. Once your GM adds your characters, they show here.'}</p>
      )}
    </>
  )
}

function ItemLinks({ items, worldId }: { items: Entity[]; worldId: string }) {
  return (
    <>
      {items.map((e, i) => (
        <span key={e.id}>
          {i > 0 && ', '}
          <Link to={pagePath(worldId, e.id)}>{e.name}</Link>
          {quantityLabel(e) && ` ${quantityLabel(e)}`}
        </span>
      ))}
    </>
  )
}

// ——— Journal ———

/**
 * The Journal: what a player keeps and asks, in one tab. Leads first, then the notes
 * (My notes and Group notes), the handouts the GM has shown, and Ask your GM (questions and
 * downtime). It took the place of the Leads and Notes tabs; their addresses open it at their part.
 */
function JournalTab({ ctx }: { ctx: RoomContext }) {
  const { world, worldId, memberOf, entities, mine } = ctx
  // Downtime is for the characters who were at the last session, when the GM noted who was there.
  // A player's copy has an empty list when the GM didn't (the server always sends one): then everyone can.
  const wasThere = ctx.last?.present?.length ? mine.filter((c) => ctx.last!.present!.includes(c.id)) : mine
  const questions = world.shared?.questions ?? []
  const handouts = useVisibleHandouts(world, entities)
  const parts = [
    { id: 'leads', label: 'Leads' },
    { id: 'notes', label: 'Notes' },
    ...(handouts.length ? [{ id: 'handouts', label: 'Handouts' }] : []),
    { id: 'ask', label: 'Ask your GM' },
  ]
  // On a phone the parts are tabs, one at a time (18a); on a laptop one page with a row to jump between them.
  const phone = usePhoneLayout()
  const [jparams] = useSearchParams()
  const showing = phone ? journalPart(jparams.get('at'), parts) : undefined
  const shows = (id: string) => !showing || showing === id
  // A world with no game (the owner's preview as a reader): leads, notes and questions are a table's,
  // so the Journal says so once instead of four empty parts in a game's words (WORLDBUILDING-1, 7b).
  if (ctx.noGame)
    return (
      <>
        <TabHead title="Journal" help="journal" />
        <p className="muted">A world with no game has no journal: leads, notes and questions are for players at a table. Readers read this world under The World.</p>
      </>
    )
  return (
    <>
      <TabHead title="Journal" help="journal" />
      {phone ? <JournalTabs parts={parts} current={showing} /> : <JumpRow targets={parts} label="Parts of the Journal" className="journal-jumps" />}
      <SignedOutCard world={world} />
      {shows('leads') && (
      <section className="journal-part" id="leads" aria-labelledby="journal-leads">
        <h2 className="journal-title" id="journal-leads">
          <Ico as={Spiral} /> Leads <Help topic="leads" />
        </h2>
        <p className="muted small room-lead-in">What the party knows about and is working on.</p>
        <LeadsView worldId={worldId} entities={entities} />
      </section>
      )}
      {shows('notes') && (
      <section className="journal-part" id="notes" aria-labelledby="journal-notes">
        <h2 className="journal-title" id="journal-notes">
          <Ico as={Notepad} /> Notes <Help topic="scratchpad" />
        </h2>
        <div className="card room-card">
          {memberOf || world.cloud?.enabled ? (
            <PlayerNotesBox world={world} entityId="" entities={entities} big start="group" />
          ) : (
            <p className="muted">My notes and Group notes are for players who have joined this world: Group notes every player can read and add to.</p>
          )}
        </div>
      </section>
      )}
      {handouts.length > 0 && shows('handouts') && (
        <section className="journal-part" id="handouts" aria-labelledby="journal-handouts">
          <h2 className="journal-title" id="journal-handouts">
            <Ico as={Newspaper} /> Handouts <Help topic="handouts" />
          </h2>
          <div className="card room-card">
            <ul className="journal-handouts">
              {handouts.slice(0, 4).map((h) => (
                <li key={h.id}>
                  <Link to={`${worldPath(worldId)}/handouts`}>{h.title || 'A handout'}</Link>
                </li>
              ))}
            </ul>
            <Link className="small" to={`${worldPath(worldId)}/handouts`}>
              {handouts.length > 4 ? `All ${handouts.length} handouts` : 'Open the handouts'}
            </Link>
          </div>
        </section>
      )}
      {shows('ask') && (
      <section className="journal-part" id="ask" aria-labelledby="journal-ask">
        <h2 className="journal-title" id="journal-ask">
          <Ico as={Question} /> Ask your GM
        </h2>
        <AskArchivistCard world={world} memberOf={memberOf} entities={entities} />
        <section className="card room-card" id="questions">
          <h3 className="room-card-title">
            Questions for your GM <Help topic="questions" />
          </h3>
          {memberOf ? (
            <>
              <AskForm memberOf={memberOf} entityId="" placeholder="Ask your GM anything, like “Would my character know who owns the mill?”" />
              <QuestionList questions={questions} memberOf={memberOf} pageName={(q) => pageLink(worldId, q.entityId, entities.find((e) => e.id === q.entityId)?.name)} />
            </>
          ) : (
            <p className="muted small">Players ask their GM questions here. Only the GM reads them.</p>
          )}
        </section>
        <section className="card room-card" id="suggest">
          <h3 className="room-card-title">
            <Ico as={NotePencil} /> Suggest a change <Help topic="suggestEdit" />
          </h3>
          {memberOf ? (
            <>
              <p className="muted small">See something wrong on a page, or something missing? Use Suggest an edit on the page, or suggest a page the world doesn’t have yet. Nothing changes until your GM takes it.</p>
              <MySuggestions world={world} entities={entities} />
              <SuggestNewPageButton world={world} />
            </>
          ) : (
            <p className="muted small">Players can suggest an edit to a page, or a new page, for their GM to take or turn down.</p>
          )}
        </section>
        <div id="downtime">
          {memberOf && mine.length > 0 && wasThere.length === 0 ? (
            <section className="card room-card">
              <h3 className="room-card-title">
                <Ico as={Hourglass} /> Downtime <Help topic="downtime" />
              </h3>
              <p className="muted small">Your GM noted that {mine.map((c) => firstName(c.name)).join(' and ')} wasn’t at the last session, so there’s no downtime to send this time.</p>
            </section>
          ) : memberOf && mine.length > 0 ? (
            <PlayerDowntime world={world} mine={wasThere} />
          ) : (
            <section className="card room-card">
              <h3 className="room-card-title">
                <Ico as={Hourglass} /> Downtime <Help topic="downtime" />
              </h3>
              <p className="muted small">{memberOf ? 'Once you have a character, tell your GM here what they do between sessions.' : 'Players tell their GM here what their character does between sessions.'}</p>
            </section>
          )}
        </div>
      </section>
      )}
    </>
  )
}

/** The end of the party's shared notes, and a line to add to them. */
function PartyNotesPeek({ ctx }: { ctx: RoomContext }) {
  const { world, entities, who } = ctx
  const [line, setLine] = useState('')
  const [state, setState] = useState('')
  const body = world.shared?.notes?.find((n) => n.entityId === '' && n.shared)?.body ?? ''
  const lines = body.trim() ? body.trimEnd().split('\n').slice(-6).join('\n') : ''
  return (
    <>
      {lines ? (
        <div className="notes-peek small">
          <NotesText text={lines} entities={entities} worldId={world.id} />
        </div>
      ) : (
        <p className="muted small">Nothing yet. Clues, names, plans: anything the party wants to remember.</p>
      )}
      <form
        className="row"
        onSubmit={async (e) => {
          e.preventDefault()
          const text = line.trim()
          if (!text) return
          setState('Saving…')
          try {
            await addToPartyNotes(world, who, text)
            setLine('')
            setState('')
          } catch {
            setState('Couldn’t save. Check your connection.')
          }
        }}
      >
        <input value={line} onChange={(e) => setLine(e.target.value)} placeholder="Add to the group notes" aria-label="Add to the group notes" maxLength={500} />
        <button disabled={!line.trim()}>Add</button>
      </form>
      {state && <span className="small muted">{state}</span>}
    </>
  )
}
