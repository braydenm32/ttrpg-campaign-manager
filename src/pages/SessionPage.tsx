import { ReadAloud } from '../ai/ReadAloud'
import { NothingHere } from '../NothingHere'
import { DeleteSessionButton } from '../deleteAsk'
import { useLiveQuery } from 'dexie-react-hooks'
import { Help, useTips } from '../help'
import { HeldPicturesBar } from '../heldPicturesBar'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { PrepHelper } from '../ai/PrepHelper'
import { RecapPanel } from '../ai/RecapPanel'
import { Highlights } from '../highlights'
import { WrapBoxHere } from '../wrapBox'
import { NewStartingPoint } from '../oneShotPanel'
import { SpotlightPanel } from '../ai/Spotlight'
import { TranscriptPanel } from '../ai/TranscriptPanel'
import { DraftText, Empty, Skeleton } from '../components'
import { PagePicker } from '../PagePicker'
import { db, ENTITY_LABELS, QUEST_STAGE, stageOf, type Campaign, type Entity, type Recording, type Session, type World } from '../db'
import { formatBytes, useAssetUrl, useFromAddress, useVisibleEntities, useWorld } from '../hooks'
import { Markdown } from '../Markdown'
import { TextEditor } from '../TextEditor'
import { SecretNamesWarning } from '../SecretNamesWarning'
import { formatTime, recordingSupported, systemAudioSupported, type RecordSource } from '../recorder'
import { RecordingSaveWarning, RecordingTroubleNote } from '../RecordingBar'
import { onTouch } from '../onPhone'
import { addBookmark, beginRecording, discardRecording, endRecording, recordedFor, recoverRecording, unsavedRecordings, useLiveRecording } from '../recordingStore'
import { canSeeSession, newQuest } from '../threads'
import { useViewMode } from '../viewMode'
import { PrepSheet } from '../prep'
import { LastTime } from '../lastTime'
import { PrintButton } from '../printButton'
import { SessionCardButton } from '../sessionCardButton'
import { CalDateInput, formatDate } from '../calendar'
import { DiscordButton, forDiscord } from '../discord'
import { ShowToPlayers, useFinish, useNextSession, WrapProgress, WrapUpChecklist } from '../EndSession'
import { Ico, TypeIcon } from '../icons'
import { BookBookmark, BookmarkSimple, CheckCircle, Eye, FlagCheckered, ImageSquare, ListChecks, Lock, Microphone, PencilSimple, Play, Compass, UsersThree, Warning, X } from '@phosphor-icons/react'
import { pagePath, typePath, worldPath } from '../paths'
import { asPlayersRead, localDate, notStarted, sessionFirstTab, type SessionStage } from '../sessions'
import { datePlayersSee, setPlayDate } from '../playDate'
import { showDate } from '../players/Schedule'
import { StartPlayingButton } from '../startPlaying'
import { prepCounts } from '../counts'
import { StageChip, useSessionStage } from '../stage'
import { glide, JumpRow, jumpTo, useKeepScroll } from '../jump'
import { removeWithUndo, SavedMark, saving, toast } from '../undo'
import { showDay, titleOf } from '../text'
import { PresentLine } from '../attendance'
import { MySessionNote } from '../players/SessionNote'
import { liveSessionOf, setLiveSession } from '../cloud/table'
import { errorText } from '../errorWords'
import { sure } from '../review'
import { BroughtCard } from '../carryOver'
import { onePress } from '../onePress'

/**
 * A session. For the GM it's two of the Session area's three stages (the third, Play, is the
 * Lectern): Prepare (?tab=prep), the plan first; and Wrap up (?tab=notes, ?tab=recap, ?end=1; with
 * ?tab=recap&show=1 the recap's "Players will see" review starts open), the
 * after-session tools in order, ending with "Mark as played". A strip across the top shows the
 * stage, the number and title (edited in place) and the one thing to do next. Players get the
 * recap, read-only.
 */
export default function SessionPage() {
  const { worldId, world } = useWorld()
  const { sessionId = '' } = useParams()
  const { isGM } = useViewMode()
  // The GM's link to a session opens in a player's copy too, and a player's link for the GM.
  const session = useFromAddress('sessions', sessionId)
  const campaign = useLiveQuery(async () => (session ? ((await db.campaigns.get(session.campaignId)) ?? null) : undefined), [session?.campaignId])
  const entities = useVisibleEntities(worldId)
  const [params] = useSearchParams()
  const stage = useSessionStage(session)
  // Wrap up's own part to arrive at (the checklist for ?end=1), so arriving doesn't put the window back at the top after it.
  useKeepScroll(!!session && !!world, isGM ? (params.get('end') === '1' ? 'finish' : params.get('tab') === 'recap' ? 'recap' : undefined) : undefined)

  if (session === undefined || (session && campaign === undefined)) return <Skeleton />
  // Players get a session only once it's revealed, and never from a campaign the GM keeps hidden.
  if (session === null || !canSeeSession(session, campaign, isGM) || (campaign && campaign.worldId !== worldId))
    return <NothingHere what="session" />

  if (!isGM) {
    // Who and what came up in play, never the rest of the plan (SESSION-31).
    const cameUp = new Set(asPlayersRead(session, !!world?.shared).entityIds)
    const featured = entities.filter((e) => cameUp.has(e.id))
    return (
      <div className="page">
        {campaign && <Link to={`${worldPath(worldId)}/c/${campaign.id}`}>← {campaign.name}</Link>}
        <h1>
          #{session.number} {titleOf(session)}
        </h1>
        <div className="row spread wrap">
          <div className="muted">
            {[showDay(session.date), session.worldDate && world?.calendar && `in the world: ${formatDate(world.calendar, session.worldDate)}`].filter(Boolean).join(' · ')}
          </div>
          <div className="row wrap">
            <ReadAloud text={session.recap} id={`recap-${session.id}`} className="small" />
            {world && <SessionCardButton world={world} campaign={campaign} session={session} entities={entities} isGM={false} />}
            <PrintButton to={`${worldPath(worldId)}/print/s/${session.id}`} />
          </div>
        </div>
        <PresentLine session={session} entities={entities} />
        {session.recap ? (
          <Markdown text={session.recap} entities={entities} worldId={worldId} showSecrets={false} />
        ) : (
          <Empty>No recap yet.</Empty>
        )}
        {world && <MySessionNote world={world} sessionId={session.id} />}
        <Highlights session={session} entities={entities} worldId={worldId} isGM={false} />
        {featured.length > 0 && (
          <section className="came-up">
            <h2>Who and where</h2>
            <FeaturedList worldId={worldId} entities={featured} />
          </section>
        )}
      </div>
    )
  }

  if (!world || !stage) return null
  const tab = params.get('tab')
  // Wrap up for its own addresses; Prepare for ?tab=prep; with no tab named, where the session is.
  const view = params.get('end') === '1' || tab === 'notes' || tab === 'recap' ? 'wrap' : tab === 'prep' ? 'prep' : sessionFirstTab(session) === 'prep' ? 'prep' : 'wrap'
  const props = { session, campaign, world, entities, stage }
  return (
    <div className={`page session-page ${view}`}>
      <SessionStrip {...props} view={view} />
      <WrapBoxHere key={`box-${session.id}`} session={session} world={world} entities={entities} playing={stage === 'playing'} />
      {view === 'prep' ? <PrepareView {...props} /> : <WrapUpView key={session.id} {...props} focus={params.get('end') === '1' ? 'finish' : tab === 'recap' ? 'recap' : undefined} review={tab === 'recap' && params.get('show') === '1'} />}
    </div>
  )
}

interface ViewProps {
  session: Session
  campaign: Campaign | null | undefined
  world: World
  entities: Entity[]
  stage: SessionStage
}

/**
 * The strip across the top of Prepare and Wrap up: the stage, "#1 Payday" (click to change; it
 * saves as you type), what's planned at a glance, and one button for what comes next.
 */
function SessionStrip({ session, campaign, stage, world, view }: ViewProps & { view: 'prep' | 'wrap' }) {
  const { HELP } = useTips()
  const w = worldPath(world.id)
  const update = (patch: Partial<Session>) => db.sessions.update(session.id, patch)
  const counts = prepCounts(session.prep)
  const fights = session.prep?.encounters.length ?? 0
  const next = useNextSession(session)
  const { finish, busy, blocked } = useFinish(session)
  const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
  const stats = [
    counts.scenes.total ? plural(counts.scenes.total, 'scene') : '',
    counts.clues.total ? plural(counts.clues.total, 'clue') : '',
    fights ? plural(fights, 'fight') : '',
    session.date ? `${stage === 'played' ? 'played' : session.date === localDate() ? 'today,' : 'on'} ${showDay(session.date)}` : 'no play date set',
  ].filter(Boolean)
  const lectern = `${w}/s/${session.id}/lectern`

  let action
  if (view === 'prep' && (stage === 'planned' || stage === 'preparing'))
    action = <StartPlayingButton session={session} />
  else if (stage === 'playing' && view === 'prep')
    action = (
      <Link className="button primary" to={lectern} title={HELP.continuePlaying}>
        <Ico as={Play} weight="fill" /> Continue
      </Link>
    )
  else if (stage !== 'played')
    action = (
      <button className="primary" onClick={() => finish()} disabled={busy || !!blocked} title={blocked ?? HELP.markPlayed}>
        <Ico as={CheckCircle} /> Mark as played
      </button>
    )
  else
    action = next ? (
      <Link className="button primary" to={`${w}/s/${next.id}?tab=prep`}>
        <Ico as={ListChecks} /> Prepare #{next.number}
      </Link>
    ) : view === 'prep' ? (
      <Link className="button" to={`${w}/s/${session.id}?tab=notes`}>
        <Ico as={FlagCheckered} /> Wrap up
      </Link>
    ) : null

  return (
    <section className="session-strip" aria-label="This session">
      <div className="strip-title">
        <StageChip stage={stage} help />
        <h1 className="session-title">
          <span className="session-hash" aria-hidden>
            #
          </span>
          <DraftText className="session-num" inputMode="numeric" aria-label="Session number" title={HELP.sessionTitle} saveOn="leave" value={String(session.number)} onCommit={(v) => update({ number: Number(v) || 0 })} />
          <DraftText className="session-name" aria-label="Session title" placeholder="Untitled session" title={HELP.sessionTitle} value={session.title} onCommit={(title) => update({ title })} />
        </h1>
        <Help topic="session" keep />
        <SavedMark />
      </div>
      <div className="strip-facts">
        <span className="statline">
          {stats.map((s) => (
            <span key={s}>{s}</span>
          ))}
          <span>
            {session.visibility !== 'players' ? (
              <><Ico as={Lock} /> GM only</>
            ) : campaign?.visibility === 'gm' ? (
              // Revealed, but players still get nothing while its campaign is GM only (JOURNEYS-1).
              <><Ico as={Lock} /> players can see this once the campaign is revealed</>
            ) : (
              <><Ico as={Eye} /> players can see this</>
            )}
          </span>
        </span>
        <span className="grow" />
        {action}
      </div>
    </section>
  )
}

/** Prepare: last time's recap and awards to read, the plan (as readable cards), who's in it, ideas from Claude, then the session's details. */
function PrepareView({ session, campaign, world, entities }: ViewProps) {
  return (
    <>
      <JumpRow
        label="Parts of the plan"
        className="phone-only"
        targets={[
          { id: 'last-time', label: 'Last time' },
          { id: 'plan', label: 'Start' },
          { id: 'scenes', label: 'Scenes' },
          { id: 'fights', label: 'Fights' },
          { id: 'clues', label: 'Clues' },
          { id: 'gm-notes', label: 'Plan' },
          { id: 'people', label: 'People' },
          { id: 'details', label: 'Details' },
        ]}
      />
      {/* What this session brought from the last one, to keep or take off (the owner's 14a). */}
      <BroughtCard key={session.id} session={session} world={world} />
      <HeldPicturesBar world={world} session={session} />
      <LastTime session={session} entities={entities} worldId={world.id} />
      <NewStartingPoint world={world} session={session} />
      <PrepSheet session={session} entities={entities} worldId={world.id} />
      <NotesCard session={session} entities={entities} worldId={world.id} id="gm-notes" box="plan" />
      <FeaturedSection session={session} entities={entities} worldId={world.id} />
      <PrepHelper world={world} session={session} entities={entities} />
      <SessionDetails session={session} campaign={campaign} world={world} entities={entities} />
    </>
  )
}

/**
 * Wrap up: notes, the recording and its transcript, the write-up from Claude (with changes to your
 * pages), the players' recap, highlights, spotlight, threads and who featured, then the checklist
 * that ends with "Mark as played".
 */
function WrapUpView({ session, campaign, world, entities, stage, focus, review }: ViewProps & { focus?: 'finish' | 'recap'; review?: boolean }) {
  const worldId = world.id
  const update = (patch: Partial<Session>) => saving(db.sessions.update(session.id, patch))
  // The Plan shows under What happened when there is one; cleared while it's open, it stays, so it can be typed again.
  const [hadPlan] = useState(() => !!session.notes.trim())
  // Arriving from "End session" or a recap link: go straight to that part.
  const jumped = useRef(false)
  useEffect(() => {
    if (!focus || jumped.current) return
    jumped.current = true
    requestAnimationFrame(() => jumpTo(focus))
  }, [focus])
  return (
    <>
      <JumpRow
        label="Parts of the wrap-up"
        className="phone-only"
        targets={[
          { id: 'notes', label: 'What happened' },
          { id: 'recording', label: 'Recording' },
          { id: 'writeup', label: 'Write-up' },
          ...(session.ledger?.length ? [{ id: 'changed', label: 'What changed' }] : []),
          { id: 'recap', label: 'Recap' },
          { id: 'highlights', label: 'Highlights' },
          { id: 'finish', label: 'Finish' },
        ]}
      />
      <p className="muted small wrap-intro">
        After the game, top to bottom: your notes, the recording, the write-up{stage === 'played' ? ' and the players’ recap' : ', the players’ recap, then mark it played'}. <Help topic="wrapUp" />
      </p>
      {stage !== 'preparing' && stage !== 'planned' && <WrapProgress world={world} session={session} campaign={campaign} entities={entities} />}
      <HeldPicturesBar world={world} session={session} />
      <NotesCard session={session} entities={entities} worldId={worldId} id="notes" box="happened" />
      {(hadPlan || !!session.notes.trim()) && <NotesCard session={session} entities={entities} worldId={worldId} id="plan-notes" box="plan" />}
      <div id="recording">
        <Recorder session={session} />
      </div>
      <div id="writeup">
        <RecapPanel world={world} session={session} entities={entities} />
      </div>
      <WhatChanged session={session} entities={entities} worldId={worldId} />
      <section className="card wrap-card" id="recap">
        <div className="plan-head">
          <h2>
            <Ico as={Eye} /> The players’ recap <Help topic="revealRecap" />
          </h2>
          <SavedMark />
        </div>
        <TextEditor
          worldId={worldId}
          label="The players’ recap"
          rows={10}
          value={session.recap}
          placeholder="What the players get to read, once you show this session to them."
          onChange={(v) => update({ recap: v })}
          preview={entities.filter((e) => e.visibility === 'players' && !e.template)}
        />
        <SecretNamesWarning worldId={worldId} texts={[session.recap]} />
        <PresentLine session={session} entities={entities} />
        {(session.recap.trim() || !!session.highlights?.length) && (
          <div className="row wrap">
            {session.recap.trim() && (
              <>
                <ReadAloud text={session.recap} id={`recap-${session.id}`} className="small" />
                <DiscordButton
                  worldId={worldId}
                  label="💬 Post recap to Discord"
                  title={`Session ${session.number}: ${session.title}`}
                  text={() => forDiscord(session.recap)}
                  confirmText={session.visibility === 'players' ? undefined : 'This session is still GM only. Post the player recap to Discord anyway? GM-only passages are left out.'}
                />
              </>
            )}
            <SessionCardButton world={world} campaign={campaign} session={session} entities={entities} isGM />
          </div>
        )}
        {/* The card can't be made from nothing: it says so before there is anything to make it from (the owner's 18a). */}
        {!session.recap.trim() && !session.highlights?.length && (
          <p className="muted small session-card-later">
            <Ico as={ImageSquare} /> Session card: a picture of this session for the group chat, once it has a recap or a highlight. <Help topic="sessionCard" />
          </p>
        )}
        {/* From the Desk's "Reveal to players…" (?tab=recap&show=1): the review is already open. */}
        <ShowToPlayers session={session} campaign={campaign} entities={entities} startOpen={review} />
      </section>
      <div id="highlights">
        <Highlights session={session} entities={entities} worldId={worldId} isGM />
      </div>
      {/* Who talked and who got the spotlight only means something once it's been played. */}
      {(stage === 'playing' || stage === 'played') && <SpotlightPanel session={session} entities={entities} />}
      <SessionThreads session={session} entities={entities} worldId={worldId} />
      <FeaturedSection session={session} entities={entities} worldId={worldId} />
      <WrapUpChecklist world={world} session={session} campaign={campaign} entities={entities} played={stage === 'played'} />
    </>
  )
}

/**
 * What changed: every change this session's write-up made to the world (pages made, lines added,
 * quests and fates moved), each linking to its page. It used to be the Chronicle, a screen of its
 * own; it lives here now, on the session it belongs to. Only shown once there's something in it.
 */
function WhatChanged({ session, entities, worldId }: { session: Session; entities: Entity[]; worldId: string }) {
  if (!session.ledger?.length) return null
  const byId = new Map(entities.map((e) => [e.id, e]))
  return (
    <section className="card wrap-card" id="changed">
      <h2>
        <Ico as={BookBookmark} /> What changed <Help topic="whatChanged" />
      </h2>
      <p className="muted small">What this session’s write-up changed in your world. Each page keeps its old version in its history.</p>
      <ul className="entity-list chronicle">
        {session.ledger.map((l) => {
          const page = l.entityId ? byId.get(l.entityId) : undefined
          return (
            <li key={l.id}>
              {l.made && <span className="badge new">new</span>} {page ? <Link to={pagePath(worldId, page.id)}>{l.text}</Link> : <span>{l.text}</span>}
              {l.entityId && !page && <span className="muted small"> (page since deleted)</span>}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/** Notes longer than this show folded, with "Show all". */
const LONG_NOTES = 900

/** The two notes boxes on a session: what each is called, its help tip and what it asks for. */
const NOTES_BOXES = {
  plan: { field: 'notes', title: 'Plan', help: 'planNotes', placeholder: 'Your plan for the game: what might happen, who they could meet, what to remember… Links like [[Page name]] work. GM only.' },
  happened: { field: 'happened', title: 'What happened', help: 'whatHappened', placeholder: 'What happened, who they met, what’s left hanging… Links like [[Page name]] work. GM only.' },
} as const

/**
 * Holds what is being typed and saves behind it (DATASAFE-5). The saved text comes back a moment
 * after each key, so a box that shows it straight back drops letters and throws the caret to the
 * end (it did, in Markdown writing). A change from elsewhere (a quick note added at the Lectern,
 * another device) is still taken in: anything that isn't one of this box's own saves coming back.
 */
function useTyped(saved: string, save: (v: string) => unknown) {
  const [draft, setDraft] = useState(saved)
  const mine = useRef<string[]>([saved])
  useEffect(() => {
    const i = mine.current.lastIndexOf(saved)
    if (i >= 0) return void (mine.current = mine.current.slice(i))
    mine.current = [saved]
    setDraft(saved)
  }, [saved])
  const type = (v: string) => {
    mine.current.push(v)
    setDraft(v)
    save(v)
  }
  return [draft, type] as const
}

/**
 * One of the session's two notes boxes, "Plan" (written before the game) or "What happened" (during
 * and after it; the Lectern's quick notes add to it): read as a page (long ones folded), or edited in
 * place with Edit. An empty box opens ready to type. Only the GM sees them.
 */
function NotesCard({ session, entities, worldId, id, box }: { session: Session; entities: Entity[]; worldId: string; id: string; box: keyof typeof NOTES_BOXES }) {
  const { field, title, help, placeholder } = NOTES_BOXES[box]
  const text = session[field] ?? ''
  const [typed, type] = useTyped(text, (v) => saving(db.sessions.update(session.id, box === 'plan' ? { notes: v } : { happened: v })))
  const [editing, setEditing] = useState(!text.trim())
  const [all, setAll] = useState(false)
  const long = text.length > LONG_NOTES
  return (
    <section className="card wrap-card" id={id}>
      <div className="plan-head">
        <h2>
          <Ico as={Lock} /> {title} <Help topic={help} />
        </h2>
        <SavedMark />
        {text.trim() && (
          <button type="button" className={editing ? 'primary' : ''} onClick={() => setEditing(!editing)}>
            {editing ? 'Done' : <><Ico as={PencilSimple} /> Edit</>}
          </button>
        )}
      </div>
      {editing ? (
        <TextEditor
          worldId={worldId}
          label={title}
          rows={8}
          value={typed}
          placeholder={placeholder}
          secrets={false}
          onChange={type}
        />
      ) : (
        <>
          <div className={`notes-view ${long && !all ? 'folded' : ''}`}>
            <Markdown text={text} entities={entities} worldId={worldId} showSecrets />
          </div>
          {long && (
            <button type="button" className="link show-all" onClick={() => setAll(!all)}>
              {all ? 'Show less' : 'Show all of the notes'}
            </button>
          )}
        </>
      )}
    </section>
  )
}

/** Under the play date: whether players read it (JOURNEYS-3). A day set before the app told them can be told here. */
function DateSeen({ session, campaign }: { session: Session; campaign: Campaign }) {
  const seen = datePlayersSee(session, campaign)
  return (
    <small className="date-seen" id={`date-seen-${session.id}`}>
      {seen === 'yes' && 'Players see this date.'}
      {seen === 'hidden' && 'Players can’t see this campaign yet, so they won’t see the date.'}
      {seen === 'sooner' && `Players see your next game first: ${showDate(campaign.booked!)}.`}
      {seen === 'no' && (
        <>
          Players don’t see this date yet.{' '}
          <button type="button" className="link" onClick={() => saving(setPlayDate(session, session.date))}>
            Let players see it
          </button>
        </>
      )}
    </small>
  )
}

/** The real date, the date in the world, who can read it, Print and Delete: at the end of Prepare. */
function SessionDetails({ session, campaign, world, entities }: Omit<ViewProps, 'stage'>) {
  const navigate = useNavigate()
  const live = useLiveRecording()
  const w = worldPath(world.id)
  const update = (patch: Partial<Session>) => saving(db.sessions.update(session.id, patch))
  const [typing, setTyping] = useState<string>()
  return (
    <section className="card session-details" id="details">
      <h2>
        Session details <Help topic="sessionDetails" />
      </h2>
      <div className="details-grid">
        <div className="label">
          <span id={`date-${session.id}`}>The date you play</span>
          <span className="row">
            <input
              type="date"
              aria-labelledby={`date-${session.id}`}
              value={typing ?? session.date}
              aria-describedby={`date-seen-${session.id}`}
              onChange={(e) => {
                // Typed on a keyboard, a year arrives a digit at a time (“0002”): kept in the box until it is one.
                const date = e.target.value
                setTyping(date)
                if (date >= '1900') saving(setPlayDate(session, date))
              }}
              onBlur={() => {
                if (typing === '' && session.date) saving(setPlayDate(session, ''))
                setTyping(undefined)
              }}
            />
            {session.date && (
              <button type="button" className="ghost" onClick={() => (setTyping(undefined), saving(setPlayDate(session, '')))} aria-label="Clear the date">
                <Ico as={X} />
              </button>
            )}
          </span>
          {campaign && <DateSeen session={session} campaign={campaign} />}
        </div>
        {world.calendar && (
          <div className="label">
            <span>
              In the world <Help topic="worldToday" />
            </span>
            <CalDateInput calendar={world.calendar} value={session.worldDate} onChange={(worldDate) => update({ worldDate })} />
            {world.calendar.today && (
              <button type="button" className="small" onClick={() => update({ worldDate: world.calendar!.today })}>
                Use today ({formatDate(world.calendar, world.calendar.today, false)})
              </button>
            )}
          </div>
        )}
        <div className="label">
          <span>Players</span>
          <ShowToPlayers session={session} campaign={campaign} entities={entities} />
        </div>
      </div>
      <div className="row wrap details-actions">
        <PrintButton to={`${w}/print/s/${session.id}`} />
        {session.startedAt && !session.playedAt && (
          <button
            type="button"
            title={live?.sessionId === session.id ? 'Stop the recording first' : 'Pressed Start playing by mistake? This puts the session back to being prepared, and stops showing it live to players. Nothing you wrote is lost.'}
            disabled={live?.sessionId === session.id}
            onClick={async () => {
              const { startedAt, playStart, worldDate } = session
              // A session that isn't being played isn't live to players either.
              const wasLive = liveSessionOf(world.id) === session.id
              await notStarted(session.id)
              if (wasLive) setLiveSession(world.id, undefined)
              toast(`#${session.number} is not started any more${wasLive ? ', and no longer live to players' : ''}.`, async () => {
                await db.sessions.update(session.id, { startedAt, playStart, worldDate })
                if (wasLive) setLiveSession(world.id, session.id)
              })
            }}
          >
            Not started after all
          </button>
        )}
        <span className="grow" />
        <DeleteSessionButton session={session} campaign={campaign} recording={live?.sessionId === session.id} onDeleted={() => navigate(campaign ? `${w}/c/${campaign.id}` : w)} />
      </div>
    </section>
  )
}

/** How many featured pages show before "Show all". */
const FEATURED_AT_FIRST = 12

/** The pages this session is about: a dozen at first, the rest a tap away. Taking one off has Undo. */
function FeaturedSection({ session, entities, worldId }: { session: Session; entities: Entity[]; worldId: string }) {
  const [all, setAll] = useState(false)
  const featured = entities.filter((e) => session.entityIds.includes(e.id))
  const shown = all ? featured : featured.slice(0, FEATURED_AT_FIRST)
  const ids = (fn: (list: string[]) => void) =>
    db.sessions
      .where('id')
      .equals(session.id)
      .modify((s) => fn(s.entityIds))
  const remove = (id: string) => {
    const name = entities.find((e) => e.id === id)?.name ?? 'That page'
    let at = -1
    void removeWithUndo(
      `“${name}” taken off this session`,
      () =>
        ids((list) => {
          at = list.indexOf(id)
          if (at >= 0) list.splice(at, 1)
        }),
      () => ids((list) => void (list.includes(id) || list.splice(Math.max(0, at), 0, id))),
    )
  }
  return (
    <section className="card featured-card" id="people">
      <div className="plan-head">
        <h2>
          <Ico as={UsersThree} /> Featured in this session <Help topic="featured" />
        </h2>
        {featured.length > 0 && <span className="muted small">{featured.length}</span>}
      </div>
      {featured.length === 0 && <p className="muted small">Nobody yet. People you put in a scene at the Lectern are added here.</p>}
      <FeaturedList worldId={worldId} entities={shown} onRemove={remove} />
      {featured.length > FEATURED_AT_FIRST && (
        <button type="button" className="link show-all" onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `Show all ${featured.length}`}
        </button>
      )}
      <PagePicker
        entities={entities.filter((e) => !session.entityIds.includes(e.id))}
        placeholder="+ Add an NPC, place, item…"
        onPick={(id) => id && ids((list) => void (list.includes(id) || list.push(id)))}
      />
    </section>
  )
}

function FeaturedList({
  worldId,
  entities,
  onRemove,
}: {
  worldId: string
  entities: { id: string; name: string; type: keyof typeof ENTITY_LABELS }[]
  onRemove?: (id: string) => void
}) {
  if (!entities.length) return null
  return (
    <div className="tags featured-chips">
      {entities.map((e) => (
        <span key={e.id} className="tag">
          <Link to={`${pagePath(worldId, e.id)}`}>
            <TypeIcon type={e.type} /> {e.name}
          </Link>
          {onRemove && (
            <button onClick={() => onRemove(e.id)} aria-label={`Remove ${e.name}`}>
              ×
            </button>
          )}
        </span>
      ))}
    </div>
  )
}

/** Recording the session, its recordings and their transcripts. Also folded into the Lectern. */
export function Recorder({ session, inPanel }: { session: Session; /** Inside a panel that already says Recording: no heading of its own. */ inPanel?: boolean }) {
  const [source, setSource] = useState<RecordSource>('mic')
  const live = useLiveRecording()
  const active = live?.sessionId === session.id ? live : undefined
  const [elapsed, setElapsed] = useState(0)
  const [mark, setMark] = useState('')
  const [error, setError] = useState('')
  /** The cut-off recording being recovered now: one at a time. */
  const [recovering, setRecovering] = useState<string>()
  // Recordings cut off by a crash or a closed tab, waiting to be put back together.
  const cutOff = useLiveQuery(() => unsavedRecordings(session.id), [session.id, live?.recordingId]) ?? []

  useEffect(() => {
    if (!active) return
    const t = setInterval(() => setElapsed(recordedFor(active, Date.now())), 500)
    return () => clearInterval(t)
  }, [active])

  const start = async () => {
    setError('')
    try {
      setElapsed(0)
      await beginRecording(session, source)
    } catch (err) {
      // The browser's own name for “there isn't one”: not a question of permission.
      if ((err as Error)?.name === 'NotFoundError' && source === 'mic') return setError('No microphone found on this device. Plug one in (or turn it on), then try again.')
      setError(errorText('Couldn’t start recording. Check the browser may use the microphone (the lock or camera sign by the address), then try again.', err))
    }
  }
  const stop = () => endRecording().catch((err) => setError(errorText('Couldn’t stop the recording. Try again.', err)))
  const bookmarks = active?.bookmarks ?? []

  return (
    <section className="recorder">
      {!inPanel && (
        <h2>
          <Ico as={Microphone} /> Recording <Help topic="recording" />
        </h2>
      )}
      {cutOff.map((r) => (
        <div key={r.recordingId} className="player-banner recover-recording">
          <span>
            <Ico as={Warning} /> A recording from {new Date(r.startedAt).toLocaleString()} wasn’t finished (the app closed while it was running). About{' '}
            {formatTime(r.seconds)} ({formatBytes(r.bytes)}) was saved as it went.
          </span>
          <button
            className="primary small"
            disabled={!!recovering}
            onClick={async () => {
              setRecovering(r.recordingId)
              setError('')
              try {
                await recoverRecording(session.id, r.recordingId, session.number)
              } catch (err) {
                setError((err as Error).message)
              } finally {
                setRecovering(undefined)
              }
            }}
          >
            {recovering === r.recordingId ? 'Recovering…' : 'Recover it'}
          </button>
          <button className="small ghost" onClick={async () => (await sure({ title: 'Throw this recording away?', note: 'What was recorded is deleted from this device for good.', confirm: 'Discard it', danger: true })) && discardRecording(r.recordingId)}>
            Discard
          </button>
        </div>
      ))}
      {live && !active && (
        <p className="muted small">Session #{live.sessionNumber} is being recorded. Stop it there before starting another.</p>
      )}
      {!recordingSupported() ? (
        <p className="muted">Recording isn’t supported on this device or browser.</p>
      ) : active ? (
        <>
          <div className="row">
            <span className="rec-dot" /> <strong>{formatTime(elapsed)}</strong>
            <span className="muted">{formatBytes(active.bytes)}</span>
            <button className="danger" onClick={stop}>
              ■ Stop & save
            </button>
          </div>
          <RecordingSaveWarning live={active} />
          <RecordingTroubleNote live={active} onError={setError} />
          <form
            className="row"
            onSubmit={(e) => {
              e.preventDefault()
              addBookmark(mark)
              setMark('')
            }}
          >
            <input value={mark} onChange={(e) => setMark(e.target.value)} placeholder="Mark this moment (e.g. “party meets the lich”)" aria-label="Mark this moment" />
            <button><Ico as={BookmarkSimple} /> Mark</button>
          </form>
          {bookmarks.length > 0 && (
            <ul className="bookmarks">
              {bookmarks.map((b) => (
                <li key={b.id}>
                  <code>{formatTime(b.t)}</code> {b.text}
                </li>
              ))}
            </ul>
          )}
        </>
      ) : (
        <div className="row wrap">
          <p className="notice small">
            Ask everyone at the table before you record, and record only if they all agree (anyone under 18 needs a parent’s OK too). Tell them
            where it goes: the audio stays on this device unless you send it to AssemblyAI (a US company) for a transcript; the transcript, with
            who said what, syncs with the world, so any co-GM can read it; and Claude (Anthropic, also in the US) reads it if you ask for a recap.
            In many places it’s an offence to record a private conversation without everyone’s consent.
          </p>
          <span className="muted small">Keeps recording while you use the rest of the app, and saves as it goes.</span>
          <select value={source} onChange={(e) => setSource(e.target.value as RecordSource)} aria-label="What to record">
            <option value="mic">In person: this device’s microphone</option>
            {systemAudioSupported() && <option value="mic+system">Online: microphone + call audio (Discord, Zoom…)</option>}
          </select>
          <button className="primary" onClick={start} disabled={!!live}>
            ● Start recording
          </button>
          {/* (the app keeps the screen on by itself while it records: src/stayAwake.ts) */}
          {onTouch() && <p className="muted small stay-open">Keep this screen open while you record: a locked phone stops recording.</p>}
        </div>
      )}
      {source === 'mic+system' && !active && (
        <p className="muted small">
          You’ll be asked what to share. Pick the browser tab or screen with your call, and turn on “Share audio”.
        </p>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      {session.recordings.map((r) => (
        <Playback key={r.assetId} sessionId={session.id} recording={r} />
      ))}
    </section>
  )
}

function Playback({ sessionId, recording }: { sessionId: string; recording: Recording }) {
  const { worldId } = useWorld()
  const { assetId, bookmarks, startedAt } = recording
  const url = useAssetUrl(assetId)
  const onThisDevice = useLiveQuery(() => db.assets.get(assetId).then((a) => !!a), [assetId])
  const audio = useRef<HTMLAudioElement>(null)
  // "Heard in" on a page links here with ?play=<recording>&t=<seconds>: jump to that moment.
  const [params] = useSearchParams()
  const jumpToTime = params.get('play') === assetId ? Number(params.get('t')) : undefined
  const focus = jumpToTime !== undefined && !Number.isNaN(jumpToTime) ? jumpToTime : undefined
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (focus !== undefined) box.current?.scrollIntoView({ block: 'start', behavior: glide() })
  }, [focus, onThisDevice])
  // Recordings are big, so they stay on the device that made them; the transcript travels.
  if (onThisDevice === false)
    return (
      <div className="playback" ref={box}>
        <div className="muted small">
          Recorded {new Date(startedAt).toLocaleString()} on another device, or left out of a backup. The audio isn’t on this device; its transcript is here.
        </div>
        <TranscriptPanel sessionId={sessionId} recording={recording} worldId={worldId} seek={() => {}} focus={focus} />
      </div>
    )
  if (!url) return null
  const seek = (t: number) => {
    if (!audio.current) return
    audio.current.currentTime = t
    audio.current.play()
  }
  return (
    <div className="playback" ref={box}>
      <div className="muted small">Recorded {new Date(startedAt).toLocaleString()}</div>
      <audio
        ref={audio}
        controls
        src={url}
        preload="metadata"
        onLoadedMetadata={(e) => {
          // Browser-made WebM files have no duration header, which breaks seeking.
          // Jumping to the end forces the browser to work it out.
          const a = e.currentTarget
          const start = () => {
            if (focus === undefined) return
            a.currentTime = focus
            a.play().catch(() => {})
          }
          if (a.duration === Infinity) {
            a.currentTime = 1e101
            a.addEventListener(
              'durationchange',
              () => {
                a.currentTime = 0
                start()
              },
              { once: true },
            )
          } else start()
        }}
      />
      {bookmarks.length > 0 && (
        <ul className="bookmarks">
          {bookmarks.map((b) => (
            <li key={b.id}>
              <button
                className="link"
                onClick={() => seek(b.t)}
              >
                <code>{formatTime(b.t)}</code>
              </button>{' '}
              {b.text}
            </li>
          ))}
        </ul>
      )}
      <TranscriptPanel sessionId={sessionId} recording={recording} worldId={worldId} seek={seek} focus={focus} />
    </div>
  )
}

/** Quests this session raised or ended, one line each, plus a quick way to add a hook. */
function SessionThreads({ session, entities, worldId }: { session: Session; entities: Entity[]; worldId: string }) {
  const [name, setName] = useState('')
  const threads = entities.filter((e) => e.type === 'quest' && (e.raisedIn === session.id || e.tiedOffIn === session.id))
  return (
    <section className="card wrap-card" id="threads">
      <div className="plan-head">
        <h2>
          <Ico as={Compass} /> Quests from this session <Help topic="questsFromSession" />
        </h2>
        <Link className="small" to={typePath(worldId, 'quest')}>
          All quests
        </Link>
      </div>
      {threads.length > 0 ? (
        <ul className="thread-lines">
          {threads.map((t) => (
            <li key={t.id}>
              <Link to={pagePath(worldId, t.id)}>{t.name}</Link>{' '}
              <span className="muted small">
                · {t.tiedOffIn === session.id ? `${QUEST_STAGE[stageOf(t)].label.toLowerCase()} here` : QUEST_STAGE[stageOf(t)].label.toLowerCase()}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted small">None raised or ended in this session yet.</p>
      )}
      <form
        className="row plan-add"
        onSubmit={(e) => {
          e.preventDefault()
          if (!name.trim()) return
          void onePress(`hook:${session.id}`, async () => {
            await db.entities.add(newQuest(worldId, name.trim(), session.id))
            setName('')
          })
        }}
      >
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Add a hook this session left hanging" aria-label="New quest" />
        <button disabled={!name.trim()}>Add</button>
      </form>
    </section>
  )
}
