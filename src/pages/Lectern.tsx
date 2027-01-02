import { PreviouslyOn } from '../ai/ReadAloud'
import { titleOf } from '../text'
import { HappenedChip } from '../happened/HappenedChip'
import { NotForPlayers } from '../NotForPlayers'
import { NothingHere } from '../NothingHere'
import { useGameSystem, useSessionSystem } from '../gameSystem'
import { useLiveQuery } from 'dexie-react-hooks'
import { Help } from '../help'
import { PartyGlance } from '../partyGlance'
import { BookmarksPanel, useWorldRolls } from '../gmScreen'
import { askForInitiative, CallForRoll, useTakeAnswers } from '../rollCallPanel'
import { JourneyBody } from '../journey'
import { FoldingProvider, LAYOUTS, LECTERN_PANELS, LecternPanel, PANEL_NAMES, useFolding, useLayout, type LayoutId } from '../lecternPanel'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { isPlayed, partyOf } from '../sessions'
import { StartPlayingButton } from '../startPlaying'
import { DraftText, Skeleton } from '../components'
import { mergeLines } from '../cloud/mergeLines'
import { PagePicker } from '../PagePicker'
import { LIFE_STATUS, blankLectern, db, newId, type Combatant, type Entity, type LecternState, type Session, type World } from '../db'
import { naturalWord, roll } from '../dice'
import { addCombatants, fighterLineWords, foeCount, fromEntity, initiativeOrder, numberFrom, parseFighters } from '../encounters'
import { useVisibleEntities, useWorld } from '../hooks'
import { Markdown } from '../Markdown'
import { GeneratorsPanel } from '../lecternGenerators'
import { QuestCard } from '../QuestCard'
import { newQuest, questLinks, useCampaigns, useWorldSessions } from '../threads'
import { LootGive, LootGlance } from '../lootGive'
import { openQuests } from '../counts'
import { useViewMode } from '../viewMode'
import { LecternPrep, runEncounter } from '../prep'
import { Soundboard } from '../sound/Soundboard'
import MusicStop from '../sound/MusicStop'
import { noteInPlay } from '../inPlay'
import { WrapUpBox } from '../tonight/WrapUpBox'
import { keepFocus } from '../keepFocus'
import { Said } from '../said'
import { StatusBadge } from '../status'
import { ShowPanel } from '../showing'
import { TvControls } from '../tvScreen'
import { ClocksPanel } from '../clocks'
import { DateTimePanel } from '../gameClock'
import { Ico, TypeIcon } from '../icons'
import { Armchair, CastleTurret, CloudFog, Coins, DeviceMobile, Lock, DiceFive, FlagCheckered, Keyboard, MapTrifold, Microphone, NotePencil, Eye, EyeSlash, Prohibit, Shield, ListNumbers, SkipForward, Sparkle, Compass, Sword, Timer, User } from '@phosphor-icons/react'
import { pagePath, typePath, worldPath } from '../paths'
import { clockText, GoLive, timeLeft, useNow } from '../atTheTable'
import { DiceRoller, RollLog } from '../diceRoller'
import { useLiveSession, useTable } from '../cloud/table'
import { StageChip, useSessionStage } from '../stage'
import { glide, JumpRow, jumpTo, useKeepScroll } from '../jump'
import { useKeyboardLift } from '../lecternPhone'
import { forDevice, onPhone } from '../onPhone'
import { changePlace, clearSceneToast, goToScene, plannedScenes } from '../sceneCards'
import { SceneFaces, SpeakingBox, SpeakingFace } from '../speaking'
import { useReview } from '../reveal'
import { useLecternKeys, useNotesStay } from '../deviceChoices'
import { LecternKeysTick } from '../easierToUse'
import { showShortcuts, useKeepsQuestionMark } from '../shortcuts'
import { markSaved, readFor, removeWithUndo, SavedMark, toast } from '../undo'
import { fightForPlayers, unseenWords } from '../mapTokens.ts'
import { changeCoin } from '../purse'
import { takeCoin } from '../takeCoin'
import { Recorder } from './SessionPage'
import { presentCharacters, WhoWasThere } from '../attendance'
import { useLiveRecording } from '../recordingStore'
import { changeInspiration } from '../inspiration'
import { foesExample, hasInspiration } from '../gameWords'
import { pageHp, useOneHp } from '../oneHp'
import { GiveHp } from '../giveHp'
import { DownList, Fighter, hitSeveral, HitSeveralBar } from '../fighters'
import { endFight, useSteadyRows } from '../lecternFight'
import { NoNumberLine } from '../noNumber'
import { fightRule, foesWinTies, gameRule, initFor, initFrom, INIT_RULES, numbered, rollWords } from '../initiativeRules'
import { AddFromRules, StatBlock } from '../statBlocks'
import { countsOf } from '../conditions'
import { conditionsFor, gameOf, isField, sheetFor, sheetKindOf, sheetValue, thresholdsOf } from '../sheetSetup'
import { pagesLike, pagesNamed } from '../finder'
import { addNoteLine, editLectern, noteDraftKey, passSpotlight, rollOnLectern, stepTurn, type Edit } from '../playing'
import { Tonight } from '../tonight/Tonight'
import { useLecternView } from '../tonight/panels'
import { firstName } from '../firstName'

/**
 * The Lectern (Session › Play): one screen for running a session at the table. A strip across the
 * top with the stage, the scene and "Wrap up"; a quick note always in reach; then, on a computer,
 * three columns: the scene and its read-aloud text, the fight and the party, and tools (show players,
 * loot, dice, sounds…). On a phone the same panels stack, with a row of buttons that jumps to each.
 * Everything here is GM-only and saved on the session as you go.
 */
export default function Lectern() {
  const { worldId, world } = useWorld()
  const { sessionId = '' } = useParams()
  const { isGM } = useViewMode()
  const navigate = useNavigate()
  const session = useLiveQuery(async () => (await db.sessions.get(sessionId)) ?? null, [sessionId])
  const entities = useVisibleEntities(worldId)
  // The campaign's game: how a fight's turn order works (src/initiativeRules.ts).
  const system = useGameSystem(world, session?.campaignId)
  // Opening the Lectern sends nothing: players see this session only once the GM goes live with it.
  const live = useLiveSession(worldId) === sessionId
  const stage = useSessionStage(session)
  // Tonight (the owner's 23a, src/tonight/) is what the Lectern opens on; Every panel is the four layouts as they were. Kept on this device.
  const view = useLecternView()
  // The find box keeps what is typed itself (so no key is lost to a slow redraw), and the address
  // follows a moment later, so Back from a page you opened finds it as you left it.
  const [params, setParams] = useSearchParams()
  const [wrapping, setWrapping] = useState(false)
  const [stripMore, setStripMore] = useState(false)
  const [query, setQuery] = useState(() => params.get('find') ?? '')
  const inAddress = params.get('find') ?? ''
  useEffect(() => {
    if (inAddress === query) return
    const t = setTimeout(
      () =>
        setParams(
          (now) => {
            const next = new URLSearchParams(now)
            if (query) next.set('find', query)
            else next.delete('find')
            return next
          },
          { replace: true },
        ),
      300,
    )
    return () => clearTimeout(t)
  }, [query, inAddress, setParams])
  const folding = useFolding(query)
  // Talk, Fight or Travel: which panels show (the rest are under "More panels" at the foot).
  const layout = useLayout(sessionId)
  // Arriving at one panel (`?at=lectern-timers`, from search's "Go to"): bring it out if the layout
  // leaves it out, open it if it's folded, then go to it.
  const arriveAt = params.get('at')
  const { reveal } = layout
  const unfoldPanel = folding.unfold
  const openPanel = useCallback(
    (id: string) => {
      reveal(id)
      unfoldPanel(id)
    },
    [reveal, unfoldPanel],
  )
  useEffect(() => {
    // A panel that was merged into another (old links and bookmarks): to the one it's in now.
    const moved = arriveAt && MOVED_PANELS[arriveAt]
    if (moved) {
      const next = new URLSearchParams(params)
      next.set('at', moved)
      return setParams(next, { replace: true })
    }
    // Tonight opens the panel in its drawer itself.
    if (view.view !== 'panels') return
    // The in-game time and the journey are parts of Date and time now (the journey its Travel fold).
    if (arriveAt === 'lectern-journey') openPanel('datetime')
    else if (arriveAt?.startsWith('lectern-')) openPanel(arriveAt.slice('lectern-'.length))
    // Only when the address's panel changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [arriveAt, openPanel])
  useKeepScroll(!!session && !!world)
  // Leaving the Lectern (to Wrap up, say) takes its “Scene 2: …” note with it.
  useEffect(() => clearSceneToast, [])
  // On a phone the quick note is fixed at the foot: it rides above the on-screen keyboard.
  useKeyboardLift()

  if (session === undefined) return <Skeleton />
  if (!isGM) return <NotForPlayers what="The Lectern is" />
  if (session === null || session.worldId !== worldId) return <NothingHere what="session" />

  const lectern: LecternState = { ...blankLectern(), ...session.lectern }
  const edit = editLectern(session.id)

  const shareTo = live && world?.cloud?.enabled && lectern.share?.rolls && !lectern.share.off ? worldId : undefined
  const w = worldPath(worldId)
  const { scenes, at, current } = plannedScenes(session)
  // Bringing a panel out (and opening it if it's folded) before jumping to it.
  const unfold = (id: string) => () => openPanel(id)
  // "At the table tonight": the characters ticked in the strip (everyone playing, until the GM unticks someone).
  const party = presentCharacters(session, entities)
  // "Wrap up" ends nothing by itself: while a game runs it is the two-minute box (Tonight's own), else the whole checklist.
  const wholeChecklist = () => navigate(`${w}/s/${session.id}?end=1`)
  const wrapUp = () => (stage === 'playing' ? setWrapping(true) : wholeChecklist())
  // The Record chip: open the Recording panel (with its consent note) and go to it.
  const openRecording = () => {
    unfold('recording')()
    requestAnimationFrame(() => jumpTo('lectern-recording'))
  }

  if (view.view === 'tonight' && world)
    return (
      <Tonight
        kit={LECTERN_KIT}
        session={session}
        world={world}
        lectern={lectern}
        edit={edit}
        entities={entities}
        system={system}
        live={live}
        shareTo={shareTo}
        party={party}
        stage={stage}
        wholeChecklist={wholeChecklist}
        everyPanel={() => {
          // During a fight Every panel opens on Fight, as a fight starting there switches to it (FightSwitch, which isn't on Tonight).
          if (lectern.combat.combatants.length && layout.auto && (layout.id === 'talk' || layout.id === 'travel')) layout.switchFor('fight', layout.id)
          view.choose('panels')
        }}
        arriveAt={arriveAt}
      />
    )

  // In a fight the heading is one line, so the turn order is nearer the top (SESSION-24).
  const fighting = lectern.combat.combatants.length > 0

  // The jump buttons in the order the parts stand on a phone (in a fight, Initiative before the scene).
  const sceneJump = { id: 'lectern-scene', label: 'Scene', open: unfold('scene') }
  const initiativeJump = { id: 'lectern-initiative', label: 'Initiative', open: unfold('initiative') }

  return (
    <div className={`page wide lectern-page lectern-layout-${layout.id}`}>
      {/* On a phone the turn bar and the jump row are one bar stuck at the top (the owner's 10b). */}
      <div className="lectern-stick">
        <FightBar lectern={lectern} edit={edit} system={system} />
        <JumpRow
          label="Parts of the Lectern"
          className="lectern-jump phone-only"
          help="lecternJump"
          targets={[
            ...(layout.id === 'fight' ? [initiativeJump, sceneJump] : [sceneJump, initiativeJump]),
            { id: 'lectern-present', label: 'People', open: unfold('present') },
            { id: 'lectern-clocks', label: 'Progress clocks', open: unfold('clocks') },
            { id: 'lectern-show', label: 'Show', open: unfold('show') },
            { id: 'lectern-dice', label: 'Dice', open: unfold('dice') },
            { id: 'lectern-notes', label: 'Notes', open: unfold('notes') },
          ]}
        />
      </div>
      <TakeAnswers lectern={lectern} edit={edit} cloudId={world?.cloud?.enabled ? worldId : undefined} />
      <OneHp sessionId={session.id} lectern={lectern} entities={entities} />
      <LecternKeys lectern={lectern} edit={edit} shareTo={shareTo} system={system} />
      <section className={`session-strip lectern-strip ${fighting ? 'in-fight' : ''} ${stripMore ? 'opened' : ''}`} aria-label="This session">
        <div className="strip-title">
          {stage && <StageChip stage={stage} help />}
          <h1 className="lectern-title">
            Play: the Lectern <Help topic="lectern" /> <span className="muted">· #{session.number} {titleOf(session)}</span>
          </h1>
        </div>
        <div className="strip-facts">
          <span className="statline">
            {scenes.length > 0 && <span>{current ? `Scene ${at + 1} of ${scenes.length}` : `${scenes.length} scene${scenes.length === 1 ? '' : 's'} planned`}</span>}
            {lectern.sceneId && <span>{entities.find((e) => e.id === lectern.sceneId)?.name}</span>}
            {lectern.combat.round > 0 && <span>Fight · round {lectern.combat.round}</span>}
          </span>
          <span className="grow" />
          {/* What's running, in one place: live to players (the one Go live) and recording. */}
          <span className="row play-status" role="group" aria-label="What’s running">
            {world && <GoLive world={world} session={session} />}
            {world?.cloud?.enabled && <Help topic="goLive" />}
            <RecordChip onOpen={openRecording} />
            <MusicStop />
          </span>
          {stage !== 'playing' && stage !== 'played' ? (
            // Already here, so nothing to open: with Record ticked, the recording panel (and its consent note) comes up.
            <StartPlayingButton session={session} onStarted={(c) => c.record && openRecording()} />
          ) : (
            // On a phone this button moves to the foot of the page, out of the way of a thumb in mid-game.
            <button className={`wrap-up-top ${stage === 'playing' ? 'primary' : ''}`} title={WRAP_UP_TITLE} onClick={wrapUp}>
              <Ico as={FlagCheckered} /> Wrap up
            </button>
          )}
          {fighting && (
            <button className="ghost small" aria-expanded={stripMore} onClick={() => setStripMore(!stripMore)} title="Who is at the table tonight, and the table rules">
              {stripMore ? 'Less' : 'More'}
            </button>
          )}
        </div>
        {(!fighting || stripMore) && <div className="row wrap lectern-extras">
          <WhoWasThere session={session} entities={entities} compact />
          <PreviouslyOn session={session} />
          {!!(world?.safety?.lines.length || world?.safety?.veils.length) && (
            <details className="small safety-reminder">
              <summary><Ico as={Shield} /> Table rules</summary>
              {world!.safety!.lines.length > 0 && <div><Ico as={Prohibit} /> Lines: {world!.safety!.lines.join(' · ')}</div>}
              {world!.safety!.veils.length > 0 && <div><Ico as={CloudFog} /> Veils: {world!.safety!.veils.join(' · ')}</div>}
            </details>
          )}
        </div>}
      </section>
      <FightSwitch fighters={lectern.combat.combatants.length} layout={layout} />
      <FoldingProvider value={{ ...folding.value, shown: layout.shown }}>
        <div className="lectern">
          {/* Inside the columns' grid so a phone can put the scene before these. */}
          {/* One bar: the layouts, the quick note, the find box and a ⋯ for folding (on a phone the layouts come before the scene, the find box after the session's strip, and the note is a bar fixed at the foot). */}
          <div className={`lectern-top ${query.trim() ? 'searching' : ''}`}>
            <LayoutChips current={layout.id} choose={layout.choose} tonight={() => view.choose('tonight')} />
            <QuickNote session={session} />
            <div className="lectern-tools row">
              <input
                type="search"
                className="lectern-search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => e.key === 'Escape' && setQuery('')}
                placeholder="Find a panel or page…"
                aria-label="Find a panel or a page"
                title="Find a panel or a page: initiative, loot, a name…"
              />
              <FoldMenu foldAll={() => folding.foldAll(LECTERN_PANELS)} openAll={folding.openAll} />
            </div>
            {query.trim() && <FoundPages query={query} entities={entities} worldId={worldId} lectern={lectern} edit={edit} />}
          </div>
          <div className="lectern-col">
            {world && <Scene session={session} world={world} lectern={lectern} edit={edit} entities={entities} worldId={worldId} />}
            <Present lectern={lectern} edit={edit} entities={entities} worldId={worldId} />
            {world && <LecternPrep session={session} world={world} entities={entities} />}
            <SessionNotes session={session} entities={entities} worldId={worldId} />
            <LecternThreads lectern={lectern} entities={entities} worldId={worldId} sessionId={session.id} />
          </div>
          <div className="lectern-col">
            <Initiative lectern={lectern} edit={edit} entities={entities} tonight={party} live={live && !!world?.cloud?.enabled} world={world} campaignId={session.campaignId} session={session} />
            {world && <Party world={world} entities={entities} campaignId={session.campaignId} tonight={party} />}
            <CallForRoll lectern={lectern} edit={edit} party={party} live={live} system={system} />
            {world && (
              <DateTimePanel
                world={world}
                travelOpen={arriveAt === 'lectern-journey' || !!lectern.journey}
                travel={<JourneyBody world={world} session={session} lectern={lectern} edit={edit} entities={entities} partySize={party.length} />}
              />
            )}
            <ClocksPanel worldId={worldId} entities={entities} />
            <Timers lectern={lectern} edit={edit} shared={!!world?.cloud?.enabled} />
          </div>
          <div className="lectern-col">
            {world && (
              <ShowPanel
                world={world}
                sceneText={lectern.sceneText}
                sceneIds={[...(lectern.sceneId ? [lectern.sceneId] : []), ...lectern.presentIds]}
                tv={(show) => <TvControls world={world} show={show} />}
                faces={<SceneFaces people={lectern.presentIds.map((id) => entities.find((e) => e.id === id)).filter((e): e is Entity => !!e)} lectern={lectern} edit={edit} worldId={worldId} />}
              />
            )}
            {world && <LootPanel world={world} sessionId={session.id} entities={entities} campaignId={session.campaignId} />}
            {world && <Dice lectern={lectern} edit={edit} shareTo={shareTo} world={world} campaignId={session.campaignId} />}
            <Soundboard worldId={worldId} compact />
            {world?.cloud?.enabled && <CommonRoomPanel world={world} lectern={lectern} edit={edit} live={live} />}
            <LecternPanel id="recording" sectionId="lectern-recording" name="Recording" keywords="record microphone audio transcript" title={<><Ico as={Microphone} /> Recording <Help topic="recording" /></>}>
              <Recorder session={session} inPanel />
            </LecternPanel>
            {world && (
              <BookmarksPanel world={world} entities={entities} />
            )}
            {world && <GeneratorsPanel edit={edit} world={world} entities={entities} parentId={lectern.sceneId} sessionId={session.id} />}
          </div>
        </div>
        {stage !== 'played' && stage !== 'planned' && stage !== 'preparing' && (
          <div className="wrap-up-foot">
            <button className={stage === 'playing' ? 'primary' : ''} title={WRAP_UP_TITLE} onClick={wrapUp}>
              <Ico as={FlagCheckered} /> Wrap up
            </button>
            <span className="muted small">When the night is over.</span>
          </div>
        )}
        {!query.trim() && layout.layout.panels && (
          <MorePanels
            hidden={HIDDEN_ORDER.filter((id) => !layout.shown(id) && (id !== 'commonroom' || !!world?.cloud?.enabled))}
            open={(id) => {
              openPanel(id)
              requestAnimationFrame(() => jumpTo(`lectern-${id}`))
            }}
            auto={layout.auto}
            setAuto={layout.setAuto}
          />
        )}
        {query.trim() && <p className="muted small lectern-search-note">Showing the panels that match “{query.trim()}”. Clear the search to see them all.</p>}
      </FoldingProvider>
      {wrapping && world && <WrapUpBox session={session} world={world} party={party} onClose={() => setWrapping(false)} wholeChecklist={wholeChecklist} />}
    </div>
  )
}

/** The panels "More panels" offers, in the order they stand on the Lectern. */
const HIDDEN_ORDER = ['scene', 'present', 'prep', 'notes', 'threads', 'initiative', 'party', 'callroll', 'datetime', 'clocks', 'timers', 'show', 'loot', 'dice', 'sound', 'commonroom', 'recording', 'gmscreen', 'tables']

/** The ⋯ at the end of the Lectern's bar: fold every panel, or open every one. */
function FoldMenu({ foldAll, openAll }: { foldAll: () => void; openAll: () => void }) {
  const menu = useRef<HTMLDetailsElement>(null)
  const pick = (act: () => void) => () => {
    act()
    if (menu.current) menu.current.open = false
  }
  return (
    <details ref={menu} className="lectern-fold-menu">
      <summary className="button ghost small" aria-label="Fold or open all panels" title="Fold or open all panels">
        ⋯
      </summary>
      <div className="lectern-fold-list" role="group" aria-label="Fold or open all panels">
        <button className="ghost small" onClick={pick(foldAll)}>
          Fold all
        </button>
        <button className="ghost small" onClick={pick(openAll)}>
          Open all
        </button>
      </div>
    </details>
  )
}

/** Talk, Fight, Travel, All: the Lectern's layouts, as a row of chips. The one in use is kept on this device. Every panel's way back to Tonight is beside them. */
function LayoutChips({ current, choose, tonight }: { current: LayoutId; choose: (id: LayoutId) => void; tonight: () => void }) {
  return (
    <div className="lectern-layouts row" role="group" aria-label="Lectern layout">
      <div className="segmented small">
        {LAYOUTS.map((l) => (
          <button key={l.id} className={current === l.id ? 'on' : ''} aria-pressed={current === l.id} onClick={() => choose(l.id)}>
            {l.label}
          </button>
        ))}
      </div>
      <Help topic="lecternLayouts" keep />
      <button className="small lectern-to-tonight" onClick={tonight} title="Back to Tonight, one screen for the night">
        Back to Tonight
      </button>
    </div>
  )
}

/** Under a layout: the panels it leaves out, one tap to bring each out, and whether a fight switches to Fight by itself. */
function MorePanels({ hidden, open, auto, setAuto }: { hidden: string[]; open: (id: string) => void; auto: boolean; setAuto: (on: boolean) => void }) {
  return (
    <section className="more-panels" aria-label="More panels">
      {hidden.length > 0 && (
        <div className="row wrap">
          <span className="muted small">More panels:</span>
          {hidden.map((id) => (
            <button key={id} className="small" onClick={() => open(id)}>
              + {PANEL_NAMES[id] ?? id}
            </button>
          ))}
        </div>
      )}
      <label className="row small more-panels-auto">
        <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> Switch to Fight when a fight starts, and back when it ends
      </label>
    </section>
  )
}

/**
 * Switches to the Fight layout when fighters arrive (from Talk or Travel, if the GM leaves that on),
 * and back to the layout before once the fight is cleared. "All" is never switched.
 */
function FightSwitch({ fighters, layout }: { fighters: number; layout: ReturnType<typeof useLayout> }) {
  const last = useRef<number | undefined>(undefined)
  const { id, switchFor, before, auto } = layout
  useEffect(() => {
    // On first look (the Lectern opened again, or reloaded), a fight that switched to Fight and has
    // ended meanwhile still switches back; otherwise only a change from now on counts.
    const was = last.current ?? (before ? 1 : fighters)
    last.current = fighters
    if (!auto) return
    if (!was && fighters && (id === 'talk' || id === 'travel')) {
      switchFor('fight', id)
    } else if (was && !fighters && id === 'fight' && before) {
      switchFor(before)
    }
  }, [fighters, id, switchFor, before, auto])
  return null
}

/** Player characters' hit points: the tracker and their pages agree (src/oneHp.tsx). Draws nothing. */
function OneHp({ sessionId, lectern, entities }: { sessionId: string; lectern: LecternState; entities: Entity[] }) {
  useOneHp(sessionId, lectern, entities)
  return null
}

/** Players' roll-call answers (and asked-for initiative) taken in, whichever panels are open. Draws nothing. */
function TakeAnswers({ lectern, edit, cloudId }: PanelProps & { cloudId?: string }) {
  useTakeAnswers(lectern, edit, cloudId)
  return null
}

/** Panels that became part of another: Improvise is in Generators and tables. */
const MOVED_PANELS: Record<string, string> = { 'lectern-improvise': 'lectern-tables', 'lectern-gametime': 'lectern-datetime' }

const WRAP_UP_TITLE = 'The two-minute box while you play, the whole checklist after. Nothing changes until you finish.'

/** A small “Record” chip in the strip: opens the Recording panel, where the consent note and Start are. */
function RecordChip({ onOpen }: { onOpen: () => void }) {
  const live = useLiveRecording()
  return (
    <button className="ghost small record-chip" onClick={onOpen} title="Recording: ask everyone first, then start it here" aria-label={live ? 'Recording now: open the recording panel' : 'Record this session'}>
      {live ? <span className="rec-dot" /> : <Ico as={Microphone} />} {live ? 'Recording' : 'Record'}
    </button>
  )
}

/** A line for “What happened”, always in reach near the top. What's typed is kept if you leave and come back. */
function QuickNote({ session }: { session: Session }) {
  const key = noteDraftKey(session.id)
  const [text, setTextState] = useState(() => {
    try {
      return sessionStorage.getItem(key) ?? ''
    } catch {
      return ''
    }
  })
  const setText = (v: string) => {
    setTextState(v)
    try {
      if (v) sessionStorage.setItem(key, v)
      else sessionStorage.removeItem(key)
    } catch {
      // Not kept this time.
    }
  }
  // The line just added, for the chip when it reads like something happened (src/happened/HappenedChip.tsx).
  const [added, setAdded] = useState('')
  // Once the night is finished, what the last line offered goes with it.
  const over = isPlayed(session)
  return (
    <form
      className="quick-note"
      onSubmit={async (e) => {
        e.preventDefault()
        const line = text.trim()
        if (!line) return
        await addNoteLine(session.id, line)
        setText('')
        setAdded(line)
        markSaved()
      }}
    >
      <Ico as={NotePencil} />
      <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Quick note…" title="Enter adds it to What happened, with the time" aria-label="Quick note" />
      <SavedMark />
      <HappenedChip text={text || (over ? '' : added)} added={!text} worldId={session.worldId} sessionId={session.id} campaignId={session.campaignId} onRecorded={() => (setText(''), setAdded(''))} onDismiss={() => setAdded('')} />
      <button disabled={!text.trim()}>Add</button>
      <Help topic="quickNote" keep />
    </form>
  )
}

/**
 * What the party found, as it happens: coins into the purse, or an item handed to the party or one
 * character (src/lootGive.tsx, the same form as on the Party loot page), and one line of what the
 * party has now.
 */
function LootPanel({ world, sessionId, entities, campaignId }: { world: World; sessionId: string; entities: Entity[]; campaignId: string }) {
  const coins = (world.partyCoin ?? []).map((c) => c.name)
  const names = coins.length ? coins : ['gp']
  const [amount, setAmount] = useState('')
  const [coin, setCoin] = useState(names[0])
  // A new item follows this session's campaign, as other new pages do, where there's more than one.
  const several = useCampaigns(world.id).length > 1
  const w = worldPath(world.id)
  const addCoin = async () => {
    const n = Math.round(Number(amount))
    if (!n) return
    const name = names.includes(coin) ? coin : names[0]
    if (n < 0 ? !(await takeCoin(world.id, name, -n)) : !(await changeCoin(world.id, name, n))) return
    setAmount('')
    const said = `${n > 0 ? '+' : ''}${n} ${name} ${n > 0 ? 'into' : 'out of'} the party’s purse.`
    const unline = await noteInPlay(world.id, said)
    toast(said, async () => {
      await changeCoin(world.id, name, -n)
      await unline()
    })
  }
  return (
    <LecternPanel
      id="loot"
      sectionId="lectern-loot"
      name="Party loot"
      keywords="loot treasure coin gold money item purse found give party found"
      title={<><Ico as={Coins} /> Party loot <Help topic="partyFound" /></>}
      extra={
        <Link className="small" to={`${w}/loot?from=${sessionId}`}>
          All of it
        </Link>
      }
    >
      <LootGlance world={world} entities={entities} />
      <form
        className="row loot-coin"
        onSubmit={(e) => {
          e.preventDefault()
          void addCoin()
        }}
      >
        <input className="hp-input" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="+5" aria-label="How many coins (a minus takes them out)" />
        <select value={coin} onChange={(e) => setCoin(e.target.value)} aria-label="Which coin">
          {names.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <button disabled={!Math.round(Number(amount))}>Add coins</button>
      </form>
      <LootGive world={world} entities={entities} campaignId={several ? campaignId : undefined} />
    </LecternPanel>
  )
}

interface PanelProps {
  lectern: LecternState
  edit: Edit
}

/** Pages matching the Lectern's search: their notes at a glance, and quick ways to bring them into the scene. */
function FoundPages({ query, entities, worldId, lectern, edit, found: given, said: saidBy }: PanelProps & { query: string; entities: Entity[]; worldId: string; /** Already found (Tonight's bar finds them its own quicker way). */ found?: Entity[]; /** For a page found by what it is: the passage that says so, by its id. */ said?: Map<string, string> }) {
  // The app's one matcher (src/finder.ts): the page named so first, then names that start with it, a slip forgiven.
  const named = given ?? pagesNamed(query, entities.filter((e) => !e.template)).slice(0, 6)
  // Nobody of that name: whoever is it (“headman”, “glass cutter”).
  const like = given || named.length ? [] : pagesLike(query, entities)
  const found = named.length ? named : like.map((x) => x.p)
  const said = saidBy ?? new Map(like.flatMap((x) => (x.said ? [[x.p.id, x.said] as const] : [])))
  if (!found.length) return null
  const isPlace = (e: Entity) => e.type === 'location' || e.type === 'shop'
  return (
    <section className="card lectern-found">
      <h2 className="small muted">Pages</h2>
      <div className="lectern-found-list">
        {found.map((e) => (
          <div key={e.id} className="present">
            <div className="row spread">
              <Link to={pagePath(worldId, e.id)}>
                <strong>
                  <TypeIcon type={e.type} /> {e.name}
                </strong>
              </Link>
              <StatusBadge entity={e} />
            </div>
            {e.summary && <div className="muted small">{e.summary}</div>}
            {said.get(e.id) && <div className="small found-said">{said.get(e.id)}</div>}
            {e.fields.length > 0 && (
              <div className="small">
                {e.fields.slice(0, 6).map((f, i) => (
                  <span key={i} className="field-chip">
                    <b>{f.key}</b> {f.value}
                  </span>
                ))}
              </div>
            )}
            {e.gmNotes && (
              <details className="present-notes small">
                <summary><Ico as={Lock} /> GM notes</summary>
                <div className="secret small">
                  <Markdown text={e.gmNotes} entities={entities} worldId={worldId} showSecrets />
                </div>
              </details>
            )}
            <div className="row wrap small">
              {isPlace(e) ? (
                <button className="ghost small" disabled={lectern.sceneId === e.id} onClick={() => edit((l) => void (l.sceneId = e.id))}>
                  {lectern.sceneId === e.id ? '✓ The scene' : 'Set as the scene'}
                </button>
              ) : (
                <button className="ghost small" disabled={lectern.presentIds.includes(e.id)} onClick={() => edit((l) => void l.presentIds.push(e.id))}>
                  {lectern.presentIds.includes(e.id) ? '✓ In the scene' : '+ In this scene'}
                </button>
              )}
              {(e.type === 'npc' || e.type === 'pc') && (
                <button className="ghost small" title="Add to initiative" onClick={() => edit((l) => addCombatants(l, [fromEntity(e)]))}>
                  <Ico as={Sword} /> Fight
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}

/**
 * The scene: where the party is, the read-aloud text and the planned scenes in order. "Next scene"
 * (or tapping a planned one) starts it: its place, text and who's there replace the last scene's.
 * Picking a place by hand is a new scene too, so the old text never lingers.
 */
function Scene({ session, world, lectern, edit, entities, worldId }: PanelProps & { session: Session; world: World; entities: Entity[]; worldId: string }) {
  const place = entities.find((e) => e.id === lectern.sceneId)
  const map = useLiveQuery(
    () => (place ? db.maps.where({ locationId: place.id }).first() : undefined),
    [place?.id],
  )
  const here = place ? entities.filter((e) => e.parentId === place.id && !lectern.presentIds.includes(e.id) && e.type !== 'location') : []
  const { scenes, current, at, next } = plannedScenes(session)
  const strong = session.prep?.strongStart?.trim()
  // Starting a scene that reveals pages asks first, with the same review as the page itself.
  const { ask, dialog } = useReview()
  return (
    <LecternPanel
      id="scene"
      sectionId="lectern-scene"
      name="Scene"
      keywords="where place location read-aloud room next scene planned strong start"
      title={<><Ico as={CastleTurret} /> {current ? `Scene ${at + 1} of ${scenes.length}` : 'Scene'} <Help topic="sceneChange" /></>}
      extra={
        next && (
          <button className="primary" onClick={() => goToScene(world, session, next, ask)}>
            <Ico as={SkipForward} /> {current ? 'Next scene' : 'First scene'}
          </button>
        )
      }
    >
      {current && <p className="scene-now"><strong>{current.text}</strong></p>}
      {next && (
        <p className="small muted next-scene">
          {current ? 'Next' : 'First'}: {shorten(next.text, 90)} <Help topic="nextScene" keep />
        </p>
      )}
      {strong && strong !== lectern.sceneText.trim() &&
        (!current ? (
          <div className="strong-start">
            <span className="muted small">Strong start</span>
            <div className="read-text">{strong}</div>
          </div>
        ) : (
          // Still reachable through the first scene (and gone once you reach scene 2).
          at === 0 && (
            <details className="strong-start">
              <summary className="small muted">Strong start</summary>
              <div className="read-text">{strong}</div>
            </details>
          )
        ))}
      <label className="small muted scene-where">
        Where is the party?
        <select
          value={lectern.sceneId ?? ''}
          onChange={(e) => {
            const v = e.target.value || undefined
            void changePlace(session, v, entities.find((x) => x.id === v)?.name)
          }}
        >
          <option value="">Nowhere set</option>
          {entities
            .filter((e) => e.type === 'location' || e.type === 'shop')
            .map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
              </option>
            ))}
        </select>
      </label>
      {place && (
        <>
          <div className="row wrap small">
            <Link to={`${pagePath(worldId, place.id)}`}>Open page</Link>
            {map && <Link to={`${worldPath(worldId)}/maps/${map.id}`}><Ico as={MapTrifold} /> Open map</Link>}
          </div>
          {place.summary && <p className="muted">{place.summary}</p>}
          <details>
            <summary>Page text</summary>
            <Markdown text={place.body} entities={entities} worldId={worldId} showSecrets />
            {place.gmNotes && <div className="secret"><Ico as={Lock} /> {place.gmNotes}</div>}
          </details>
          {here.length > 0 && (
            <details className="small found-here">
              <summary>Found here ({here.length})</summary>
              <span className="tags">
                {here.map((e) => (
                  <button key={e.id} className="tag" title="Add to In this scene" onClick={() => edit((l) => void l.presentIds.push(e.id))}>
                    + <TypeIcon type={e.type} /> {e.name}
                  </button>
                ))}
              </span>
            </details>
          )}
        </>
      )}
      <DraftText
        key={`${lectern.planSceneId ?? ''}/${lectern.sceneId ?? ''}`}
        multiline
        grow
        className="read-text scene-text"
        aria-label="Read-aloud text"
        value={lectern.sceneText}
        placeholder="Read-aloud text, what’s in the room, what happens next…"
        onCommit={(v) => edit((l) => void (l.sceneText = v))}
      />
      {scenes.length > 0 && (
        <details className="planned-scenes" open={scenes.length <= 10}>
          <summary className="small">Planned scenes ({scenes.filter((x) => x.done).length} of {scenes.length} played)</summary>
          <ol>
            {scenes.map((x) => (
              <li key={x.id} className={x.id === current?.id ? 'now' : x.done ? 'done' : ''}>
                <button className="ghost" aria-current={x.id === current?.id ? 'step' : undefined} onClick={() => goToScene(world, session, x, ask)} title="Start this scene">
                  <span className="plan-num" aria-hidden>{x.id === current?.id ? '▶' : x.done ? '✓' : '○'}</span> {shorten(x.text, 90)}
                </button>
              </li>
            ))}
          </ol>
        </details>
      )}
      {dialog}
    </LecternPanel>
  )
}

const shorten = (text: string, n: number) => (text.length > n ? `${text.slice(0, n).trimEnd()}…` : text)

function Present({ lectern, edit, entities, worldId }: PanelProps & { entities: Entity[]; worldId: string }) {
  const present = lectern.presentIds.map((id) => entities.find((e) => e.id === id)).filter((e): e is Entity => !!e)
  // Someone players haven't met, being named before they speak.
  const [naming, setNaming] = useState<string>()
  return (
    <LecternPanel id="present" sectionId="lectern-present" name="In this scene" keywords="who's here whos here npcs present people characters speaking talking portrait" title={<><Ico as={User} /> In this scene <Help topic="pagePicker" /></>}>
      {present.length === 0 && <p className="muted small">Add the NPCs and others in this scene to keep their notes in reach.</p>}
      {present.length > 0 && (
        <p className="muted small present-tip">
          Tap a face to show who’s speaking on the table screen and phones. <Help topic="whoSpeaking" />
        </p>
      )}
      {present.map((e) => (
        <div key={e.id} className={`present ${lectern.speaking?.entityId === e.id ? 'speaking' : ''}`}>
          <div className="row spread">
            <SpeakingFace e={e} lectern={lectern} edit={edit} worldId={worldId} naming={naming === e.id} onName={() => setNaming((n) => (n === e.id ? undefined : e.id))} />
            <Link className="grow" to={`${pagePath(worldId, e.id)}`}>
              <strong>
                <TypeIcon type={e.type} /> {e.name}
              </strong>
            </Link>
            <StatusBadge entity={e} />
            <div className="row">
              <button className="ghost" title="Add to initiative" onClick={() => edit((l) => addCombatants(l, [fromEntity(e)]))}>
                <Ico as={Sword} />
              </button>
              <button
                className="ghost"
                title="Remove from scene"
                aria-label={`Remove ${e.name} from the scene`}
                onClick={() => {
                  const wasSpeaking = lectern.speaking?.entityId === e.id ? lectern.speaking : undefined
                  removeWithUndo(
                    `${e.name} left the scene.`,
                    () =>
                      edit((l) => {
                        l.presentIds = l.presentIds.filter((x) => x !== e.id)
                        // Someone who leaves stops speaking.
                        if (l.speaking?.entityId === e.id) l.speaking = undefined
                      }),
                    () =>
                      edit((l) => {
                        if (!l.presentIds.includes(e.id)) l.presentIds.push(e.id)
                        if (wasSpeaking && !l.speaking) l.speaking = wasSpeaking
                      }),
                  )
                }}
              >
                ✕
              </button>
            </div>
          </div>
          <SpeakingBox key={naming === e.id ? 'naming' : 'shown'} e={e} lectern={lectern} edit={edit} worldId={worldId} naming={naming === e.id} onDone={() => setNaming(undefined)} />
          {e.summary && <div className="muted small">{e.summary}</div>}
          {e.fields.length > 0 && (
            <div className="small">
              {e.fields.slice(0, 6).map((f, i) => (
                <span key={i} className="field-chip">
                  <b>{f.key}</b> {f.value}
                </span>
              ))}
            </div>
          )}
          {e.gmNotes && (
            <details className="present-notes small">
              <summary><Ico as={Lock} /> GM notes</summary>
              <div className="secret small">
                <Markdown text={e.gmNotes} entities={entities} worldId={worldId} showSecrets />
              </div>
            </details>
          )}
        </div>
      ))}
      <PagePicker
        entities={entities.filter((e) => ['npc', 'pc', 'faction', 'deity'].includes(e.type) && !lectern.presentIds.includes(e.id))}
        placeholder="+ Add someone… (type a name)"
        suggested={entities.filter((e) => lectern.sceneId && e.parentId === lectern.sceneId).map((e) => e.id)}
        onPick={(id) => id && edit((l) => void l.presentIds.push(id))}
      />
    </LecternPanel>
  )
}

/** Open quests, with the ones touching this scene first, and a quick way to note a new hook. */
function LecternThreads({ lectern, entities, worldId, sessionId }: { lectern: LecternState; entities: Entity[]; worldId: string; sessionId: string }) {
  const [name, setName] = useState('')
  return (
    <LecternPanel
      id="threads"
      name="Quests"
      keywords="loose threads hooks mysteries leads quests"
      title={<><Ico as={Compass} /> Quests</>}
      extra={
        <Link className="small" to={typePath(worldId, 'quest')}>
          All quests
        </Link>
      }
    >
      <form
        className="row"
        onSubmit={async (e) => {
          e.preventDefault()
          if (!name.trim()) return
          await db.entities.add(newQuest(worldId, name.trim(), sessionId))
          setName('')
        }}
      >
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Something left hanging… (Enter to add)" />
        <button disabled={!name.trim()}>Add</button>
      </form>
      {/* Worked out only while the panel is open and shown (SPEED-1): a folded or hidden panel costs nothing on a turn or a hit. */}
      <LecternQuestList lectern={lectern} entities={entities} worldId={worldId} sessionId={sessionId} />
    </LecternPanel>
  )
}

function LecternQuestList({ lectern, entities, worldId, sessionId }: { lectern: LecternState; entities: Entity[]; worldId: string; sessionId: string }) {
  const sessions = useWorldSessions(worldId)
  const inScene = new Set([lectern.sceneId, ...lectern.presentIds].filter(Boolean))
  const open = openQuests(entities)
  const touching = new Map(open.map((t) => [t.id, questLinks(t, entities, true).filter((e) => inScene.has(e.id))]))
  const here = open.filter((t) => touching.get(t.id)!.length > 0)
  const rest = open.filter((t) => touching.get(t.id)!.length === 0)
  const card = (t: Entity, highlight?: string) => (
    <QuestCard key={t.id} quest={t} entities={entities} sessions={sessions} worldId={worldId} currentSessionId={sessionId} highlight={highlight} />
  )
  return (
    <>
      {here.map((t) => card(t, `Here: ${touching.get(t.id)!.map((e) => e.name).join(', ')}`))}
      {open.length === 0 && <p className="muted small">No open quests. Add a hook when the players leave something unresolved.</p>}
      {rest.length > 0 && (
        <details open={here.length === 0}>
          <summary className="small">
            {here.length ? 'Other open quests' : 'Open quests'} ({rest.length})
          </summary>
          {rest.map((t) => card(t))}
        </details>
      )}
    </>
  )
}


/** Dice for a fighter's hit points, rolled; nothing if they can't be read. */
const safeRoll = (dice: string) => {
  try {
    return Math.max(1, roll(dice).total)
  } catch {
    return null
  }
}

const ordered = initiativeOrder

function Initiative({
  lectern,
  edit,
  entities,
  tonight,
  live,
  world,
  campaignId,
  session,
}: PanelProps & { entities: Entity[]; tonight: Entity[]; /** Players follow live, so they can be asked to roll. */ live: boolean; world?: World | null; campaignId: string; session?: Session }) {
  // The game's conditions (or the GM's own list), and what the sheet puts on each fighter's line.
  const system = useGameSystem(world, campaignId)
  const conditions = conditionsFor(world, system)
  // Every page by its id, made once when the pages change, so a turn or a hit costs nothing that grows with the world (SPEED-1).
  const byId = useMemo(() => new Map(entities.map((e) => [e.id, e])), [entities])
  const lineOf = (c: Combatant) => {
    const e = c.entityId ? byId.get(c.entityId) : undefined
    if (!e || !world) return []
    return sheetFor(world, sheetKindOf(e), system)
      .filter((x) => x.turn && !isField(x, 'AC') && !isField(x, 'HP'))
      .flatMap((x) => {
        const v = sheetValue(e, x).trim()
        return v && v.length <= 24 ? [{ name: x.name, value: v }] : []
      })
  }
  const thresholdsFor = (c?: Combatant) => (gameOf(system) === 'daggerheart' && c?.entityId ? thresholdsOf(byId.get(c.entityId)) : undefined)
  const { round, activeId } = lectern.combat
  // How this fight's turn order works: the game's own way, or the one the GM switched it to.
  const rule = fightRule(lectern.combat, system)
  const list = ordered(lectern.combat.combatants, foesWinTies(lectern.combat, system))
  // The foes and allies left out of the turn order players get, because players can't see their tokens
  // (the same sum the phones and the table screen are sent by): each row says so. Looked at again when
  // who is in the fight (or what one of them is called) changes or a token or map does, never for a turn or a hit.
  const fightKey = lectern.combat.combatants.map((c) => `${c.id}:${c.entityId ?? ''}:${c.side}:${c.name}:${c.anyway ? 1 : 0}`).join(',')
  const worldId = world?.id
  const seenNow = useLiveQuery(
    async () => (worldId && fightKey ? await fightForPlayers({ worldId, lectern }) : undefined),
    // (the fight's own list is in the key)
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [worldId, fightKey],
  )
  const unseen = seenNow?.unseen
  const up = list.filter((c) => !c.defeated)
  // Why each is left out, in words under the list (a tablet shows no hover text): the map by name and
  // the true reason, those with the same reason on one line.
  const unseenLines = [
    ...up.reduce((lines, c) => {
      const u = unseen?.get(c.id)
      return u ? lines.set(unseenWords(u), [...(lines.get(unseenWords(u)) ?? []), c.name]) : lines
    }, new Map<string, string[]>()),
  ]
  const withNumbers = numbered(rule)

  // On a laptop a foe just brought down keeps its row while the GM works in the list (SESSION-9).
  const steady = useSteadyRows(list, activeId)
  const down = list.filter((c) => c.defeated && !steady.held.has(c.id))
  // Which fighters have their details open; the rest stay on one line.
  const [opened, setOpened] = useState<Set<string>>(new Set())
  // "Hit several": who's ticked (null while it's off).
  const [ticked, setTicked] = useState<Set<string> | null>(null)
  const listRef = useRef<HTMLOListElement>(null)
  // When the turn passes, bring whoever's up into view (if you're looking at the fight at all).
  const lastTurn = useRef(activeId)
  useEffect(() => {
    if (lastTurn.current === activeId) return
    lastTurn.current = activeId
    // On a laptop the page holds still (SESSION-1): the turn bar at the top says whose turn it is, and its name brings them into view.
    if (!onPhone()) return
    const row = listRef.current?.querySelector<HTMLElement>('.combatant.active')
    const panel = listRef.current?.closest('section')?.getBoundingClientRect()
    if (!row || !panel || panel.bottom < 0 || panel.top > window.innerHeight) return
    row.scrollIntoView({ block: 'nearest', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }, [activeId])
  // End fight takes the long list away: if that leaves the window below the Lectern's panels, back to its top.
  const ending = useRef(false)
  useEffect(() => {
    if (!ending.current || list.length) return
    ending.current = false
    const panel = listRef.current?.closest('section')?.getBoundingClientRect()
    if (panel && panel.top < 0) window.scrollTo({ top: 0, behavior: 'auto' })
  }, [list.length])
  // Conditions typed in for this fight (any game's: “Burning 2”, “Marked”, “ends round 5”) are offered again for the others.
  const customConditions = [...new Set(list.flatMap((c) => c.conditions))].filter((k) => !conditions.includes(k))
  const [line, setLine] = useState('')
  const parsed = parseFighters(line)
  // Tonight's party (the "At the table tonight" ticks), not yet in the fight.
  const pcs = tonight.filter((e) => !lectern.combat.combatants.some((c) => c.entityId === e.id))
  const pageOf = (c: Combatant) => (c.entityId ? byId.get(c.entityId) : undefined)
  // Player characters whose page has no HP detail both sides can use (none, or GM only): theirs stay with this fight (src/oneHp.tsx).
  const pcPages = list.flatMap((c) => (c.side === 'pc' && pageOf(c) ? [pageOf(c)!] : []))
  const hpHere = pcPages.filter((e) => e.type !== 'pc' || !pageHp(e))
  const initMod = (c: Combatant) => (rule.how === 'roll' ? initFrom(rule, pageOf(c)) ?? 0 : 0)
  // Starting the fight keeps its way on it, so the players' phones and the battle map order it the same.
  const step = (dir: 1 | -1) => stepTurn(edit, dir, system)
  // "Ask for initiative": who has answered so far.
  const asking = lectern.rollCall?.initiative ? lectern.rollCall : undefined
  const waiting = asking ? tonight.filter((e) => asking.to.includes(e.id) && !asking.answers.some((a) => a.entityId === e.id)) : []
  const change = (id: string, fn: (c: Combatant) => void) =>
    edit((l) => {
      const c = l.combat.combatants.find((x) => x.id === id)
      if (c) fn(c)
    })

  return (
    <LecternPanel
      id="initiative"
      sectionId="lectern-initiative"
      name="Initiative"
      keywords="combat fight turn order hp conditions round"
      title={<><Ico as={Sword} /> Initiative <Help topic="initiative" /></>}
      extra={
        <>
          <span className="muted">{round > 0 ? `Round ${round}` : 'Not started'}</span>
          <button className="ghost small lectern-keys-button" title="Keyboard shortcuts (press ?)" aria-label="Keyboard shortcuts" onClick={() => window.dispatchEvent(new Event(SHOW_KEYS))}>
            <Ico as={Keyboard} />
          </button>
        </>
      }
    >
      <div className="row wrap">
        <button onClick={() => step(-1)} disabled={!activeId}>◀ Back</button>
        <button className="primary" onClick={() => step(1)} disabled={!up.length}>
          {activeId ? 'Next turn ▶' : 'Start the fight ▶'}
        </button>
        {live && tonight.length > 0 && !activeId && !asking && rule.how === 'roll' && (
          <button
            title="Players at the table tonight get a Roll initiative button on their phone (or type in what their real dice showed). Their numbers land here."
            onClick={() => edit((l) => askForInitiative(l, tonight, fromEntity, addCombatants, { label: rule.fromWord ?? 'Initiative', dice: `d${rule.die ?? 20}` }))}
          >
            <Ico as={DeviceMobile} /> Ask for initiative
          </button>
        )}
        {rule.how === 'roll' && (
          <button
            title={`Roll ${rollWords(rule, 0)} + ${rule.fromWord} for everyone without a number yet (not player characters)`}
            onClick={() =>
              edit((l) => {
                for (const c of l.combat.combatants) if (c.init === null && c.side !== 'pc') c.init = initFor(rule, pageOf(c))
              })
            }
          >
            <Ico as={DiceFive} /> Roll for NPCs
          </button>
        )}
        {rule.how === 'stat' && (
          <button
            title={`Everyone without a number yet gets their ${rule.fromWord} from their page`}
            onClick={() =>
              edit((l) => {
                for (const c of l.combat.combatants) if (c.init === null) c.init = initFor(rule, pageOf(c))
              })
            }
          >
            <Ico as={ListNumbers} /> Order by {rule.fromWord}
          </button>
        )}
        {rule.how === 'spotlight' && activeId && up.some((c) => c.side === 'foe') && (
          <button
            title="The foes act: the spotlight goes to the next foe still up"
            onClick={() => void passSpotlight(edit, 'foes', system)}
          >
            <Ico as={Sword} /> GM’s turn
          </button>
        )}
      </div>
      <div className="row wrap small init-rule">
        <label className="row muted">
          Turn order
          <select
            value={rule.id}
            aria-label="How initiative works in this fight"
            onChange={(e) => {
              const id = e.target.value
              void edit((l) => void (l.combat.rule = id))
            }}
          >
            {INIT_RULES.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label}
                {r.id === gameRule(system).id ? ' (this game’s)' : ''}
              </option>
            ))}
          </select>
        </label>
        <Help topic="initiativeRule" keep />
        {round === 0 && <span className="muted init-rule-note">{rule.note}</span>}
      </div>
      <NoNumberLine combat={lectern.combat} system={system} />

      {asking && (
        <p className="small ask-initiative" role="status">
          <Ico as={DeviceMobile} />{' '}
          {waiting.length ? (
            <>
              Asked for initiative: waiting for {waiting.map((e) => firstName(e.name)).join(', ')}. <span className="muted">Type a number here for anyone without a phone.</span>
            </>
          ) : (
            <>Everyone has rolled initiative.</>
          )}{' '}
          <button className="link" onClick={() => edit((l) => void (l.rollCall?.initiative && (l.rollCall = undefined)))} title="Phones stop offering the roll">
            {waiting.length ? 'Stop asking' : 'Done'}
          </button>
          <Help topic="askInitiative" />
        </p>
      )}
      {list.length === 0 && (
        <p className="muted small">
          {withNumbers ? 'Add the party and the opposition, type or roll initiative, then start.' : 'Add the party and the opposition, then start: hand the turn to whoever acts.'}
        </p>
      )}
      {/* The fights planned on Prepare, right here when the list is empty: the Fight layout leaves "Clues and fights" out (UX-1). */}
      {list.length === 0 && session && (session.prep?.encounters ?? []).some((enc) => enc.foes.length) && (
        <div className="row wrap small planned-fights">
          <span className="muted">
            <Ico as={Sword} /> Planned fights:
          </span>
          {(session.prep?.encounters ?? [])
            .filter((enc) => enc.foes.length)
            .map((enc) => (
              <button key={enc.id} className="encounter-button" title={enc.notes || 'Add to initiative'} onClick={() => void runEncounter(session.id, enc)}>
                {enc.name} ({foeCount(enc)})
              </button>
            ))}
        </div>
      )}
      {up.length > 1 &&
        (ticked ? (
          <HitSeveralBar count={ticked.size} onHit={(n, how) => void hitSeveral(edit, [...ticked], n, how, (id) => thresholdsFor(list.find((c) => c.id === id))).then(() => setTicked(new Set()))} onDone={() => setTicked(null)} />
        ) : (
          <div className="row">
            <button className="ghost small" onClick={() => setTicked(new Set())} title="Tick several combatants and hit them all with one number (an area spell, a trap)">
              Hit several
            </button>
            <Help topic="damageHelper" keep />
          </div>
        ))}
      <ol className="initiative" ref={listRef} {...steady.listProps}>
        {steady.rows.map((c) => (
          <Fighter
            key={c.id}
            c={c}
            heldDown={steady.held.has(c.id)}
            unseen={c.defeated || !unseen?.has(c.id) ? undefined : unseenWords(unseen.get(c.id)!)}
            shownAnyway={c.defeated || !seenNow?.anyway.has(c.id) ? undefined : unseenWords(seenNow.anyway.get(c.id)!)}
            active={c.id === activeId}
            open={opened.has(c.id)}
            onToggle={() => setOpened((o) => (o.has(c.id) ? new Set([...o].filter((x) => x !== c.id)) : new Set([...o, c.id])))}
            change={change}
            edit={edit}
            initMod={initMod(c)}
            initDie={rule.how === 'roll' ? rule.die ?? 20 : 0}
            numbered={withNumbers}
            onSpotlight={withNumbers ? undefined : () => void passSpotlight(edit, c.id, system)}
            statBlock={world && <StatBlock page={pageOf(c)} entities={entities} worldId={world.id} />}
            conditionOptions={[...conditions, ...customConditions]}
            counts={{ system, counts: countsOf(world) }}
            worldId={world?.id}
            line={lineOf(c)}
            thresholds={thresholdsFor(c)}
            pick={ticked ? { on: ticked.has(c.id), toggle: () => setTicked((t) => (t?.has(c.id) ? new Set([...t].filter((x) => x !== c.id)) : new Set([...(t ?? []), c.id]))) } : undefined}
          />
        ))}
      </ol>
      {unseenLines.length > 0 && (
        <div className="muted small unseen-note">
          <p>
            <Ico as={EyeSlash} /> Marked “Players don’t see”: players can’t see its token, so it is left out of the turn order they get until they can. While it is its turn their screens mark nobody as “now” or “next”, so they can
            tell a turn is passing but not whose. For one the table knows is there, tick “Show in players’ order anyway” on its row.
          </p>
          <ul>
            {unseenLines.map(([words, names]) => (
              <li key={words}>
                <strong>{names.join(', ')}</strong>: {words}.
              </li>
            ))}
          </ul>
          {up.some((c) => unseen?.get(c.id)?.loose) && (
            <p>
              A token and a combatant made apart are matched by page or by name. To tie them for sure, make one from the other: “Add a token” on the map puts down tonight’s combatants, and “Put the tokens here into the fight” in the
              map’s Tokens panel makes combatants of the tokens.
            </p>
          )}
        </div>
      )}
      <DownList down={down} change={change} edit={edit} />

      {list.length > 0 && (
        <div className="row end-fight">
          <button
            className="danger"
            onClick={() => {
              const before = lectern.combat
              ending.current = true
              // A fight that ran writes one line about itself into What happened (JOURNEYS-4); Undo takes both back.
              if (session) return void endFight(session.id)
              removeWithUndo(
                `Fight ended (${list.length} cleared).`,
                () => edit((l) => void (l.combat = { round: 0, combatants: [] })),
                () => edit((l) => void (l.combat = before)),
              )
            }}
          >
            End fight
          </button>
        </div>
      )}
      <form
        className="add-combatant smart-add"
        onSubmit={(e) => {
          e.preventDefault()
          if (!parsed) return
          const f = parsed
          edit((l) =>
            addCombatants(
              l,
              Array.from({ length: f.count }, () => {
                // Dice for HP ("2d6+2") are rolled for each one.
                const hp = f.hp === undefined ? null : /d/i.test(f.hp) ? safeRoll(f.hp) : numberFrom(f.hp)
                return { name: f.name, init: f.init ?? null, hp, maxHp: hp, ac: f.ac, side: f.side, conditions: [] }
              }),
            ),
          )
          setLine('')
        }}
      >
        <input value={line} onChange={(e) => setLine(e.target.value)} placeholder={`Add combatants, e.g. ${foesExample(system)}`} aria-label="Add combatants: a name, and how many, hp, ac and init if you like" />
        <button disabled={!parsed}>Add</button>
        <Help topic="smartAdd" keep />
      </form>
      {parsed && <p className="muted small smart-add-preview">Adds {fighterLineWords(parsed)}.</p>}
      {world && <AddFromRules worldId={world.id} system={system} edit={edit} />}
      {pcs.length > 0 && (
        <button
          onClick={() => {
            keepFocus(() => document.querySelector<HTMLElement>('#lectern-initiative .fighter-name'))
            void edit((l) => addCombatants(l, pcs.map(fromEntity)))
          }}
        >
          <Ico as={Shield} /> Add the party ({pcs.length})
        </button>
      )}
      {pcPages.length > hpHere.length && (
        <label className="row small muted one-hp">
          <input type="checkbox" checked={!lectern.scratchHp} onChange={(e) => {
            const on = e.target.checked
            void edit((l) => void (l.scratchHp = on ? undefined : true))
          }} />
          Player characters’ HP is the same number as on their page (and their phone)
          <Help topic="oneHp" />
        </label>
      )}
      {hpHere.length > 0 && !lectern.scratchHp && (
        <p className="small muted hp-here">
          {hpHere.length === pcPages.length ? 'Player characters’ hit points are' : `${hpHere.map((e) => e.name).join(', ')}: hit points are`} kept in this fight only, because {hpHere.length === 1 ? 'the page has' : 'their pages have'} no “HP” detail
          that players can see. {hpHere.length === pcPages.length && <Help topic="oneHp" />}
        </p>
      )}
      {!lectern.scratchHp && <GiveHp pages={hpHere} combatants={list} />}
    </LecternPanel>
  )
}

/** The GM's dice: the one roller, with the GM's saved rolls as "My rolls" (kept with the world, on every GM device). */
function Dice({ lectern, edit, shareTo, world, campaignId }: PanelProps & { shareTo?: string; world: World; campaignId: string }) {
  const mine = useWorldRolls(world)
  const system = useSessionSystem(world, { campaignId })
  return (
    <LecternPanel id="dice" sectionId="lectern-dice" name="Dice" keywords="roll d20 advantage saved rolls my rolls macros real dice typed hope fear pool" title={<><Ico as={DiceFive} /> Dice <Help topic="dice" /></>}>
      <DiceRoller
        system={system}
        log={lectern.rolls}
        mine={mine}
        onRoll={(r) => void rollOnLectern(edit, r, shareTo)}
        note={shareTo ? 'Players see your rolls (you chose that in Players’ Common Room). Saved rolls go out as their dice, without your name for them.' : undefined}
      />
      {lectern.rolls.length > 1 && (
        <button
          className="ghost small"
          onClick={() => {
            const before = lectern.rolls
            removeWithUndo('Rolls cleared.', () => edit((l) => void (l.rolls = [])), () => edit((l) => void (l.rolls = before)))
          }}
        >
          Clear rolls
        </button>
      )}
    </LecternPanel>
  )
}

/**
 * The session's "What happened" notes, in reach without leaving the Lectern: read them (the newest
 * lines at the bottom, in view) or edit them. Quick lines are added from the note box at the top.
 * The plan written before the game is folded underneath, to look at.
 */
function SessionNotes({ session, entities, worldId }: { session: Session; entities: Entity[]; worldId: string }) {
  const [editing, setEditing] = useState(false)
  // On a phone the notes show their newest lines, with the rest one tap away (no box to scroll inside the page).
  const [all, setAll] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  // Keep the newest lines in view as they're added.
  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight
  }, [session.happened, editing])
  const happened = session.happened ?? ''
  // Each key saves the box, onto what is saved now: a line that came from elsewhere since the last key (a quick
  // note, another device) stays, and comes into the box (`follow`).
  const setNotes = (typed: string, before: string) =>
    db.sessions
      .where('id')
      .equals(session.id)
      .modify((s) => {
        const saved = s.happened ?? ''
        s.happened = saved === before ? typed : (mergeLines(before, typed, saved) ?? typed)
      })
  return (
    <LecternPanel
      id="notes"
      sectionId="lectern-notes"
      name="What happened"
      keywords="gm notes session notes what happened quick note jot remember plan"
      title={<><Ico as={NotePencil} /> What happened <Help topic="lecternNotes" /></>}
      extra={
        <button className="ghost small" onClick={() => setEditing(!editing)}>
          {editing ? 'Done' : 'Edit'}
        </button>
      }
    >
      {editing ? (
        <DraftText multiline grow follow value={happened} onCommit={setNotes} placeholder="What happened in play…" aria-label="What happened" />
      ) : happened.trim() ? (
        <>
          <div className={`lectern-notes ${all ? 'all' : ''} ${happened.split('\n').length > 8 ? 'long' : ''}`} ref={box}>
            <Markdown text={happened} entities={entities} worldId={worldId} showSecrets />
          </div>
          {happened.split('\n').length > 8 && (
            <button className="link small phone-only notes-all" onClick={() => setAll(!all)}>
              {all ? 'Show only the newest' : 'Show all the notes'}
            </button>
          )}
        </>
      ) : (
        <p className="muted small">{forDevice('Nothing written yet. Lines from the quick note at the top land here, and on Wrap up.')}</p>
      )}
      {session.notes.trim() && (
        <details className="lectern-plan-notes">
          <summary>Plan (written before the game)</summary>
          <div>
            <Markdown text={session.notes} entities={entities} worldId={worldId} showSecrets />
          </div>
        </details>
      )}
    </LecternPanel>
  )
}

/** What players' Common Room shows of this session, and what they're rolling. */
function CommonRoomPanel({ world, lectern, edit, live }: PanelProps & { world: World; live: boolean }) {
  const { rolls } = useTable(world.id)
  const share = lectern.share ?? {}
  const set = (key: keyof NonNullable<LecternState['share']>, on: boolean) =>
    edit((l) => void (l.share = { ...l.share, [key]: on || undefined }))
  const theirs = rolls.filter((r) => r.who !== 'GM')
  const secret = theirs.filter((r) => r.secret).length
  return (
    <LecternPanel id="commonroom" name="Players’ Common Room" keywords="live players go live share rolls" title={<><Ico as={Armchair} /> Players’ Common Room <Help topic="tableLink" /></>}>
      <p className="muted small">
        {live
          ? 'You’re live: they see the scene’s name (once its page is revealed), the music, your timers, and whose turn it is once you start the fight. Never HP, foes’ conditions or your notes.'
          : 'Players see nothing of this session until you go live (Go live, at the top of the Lectern). Their dice and signals still reach you.'}
      </p>
      <label className="row small">
        <input type="checkbox" checked={!share.hideNames} onChange={(e) => set('hideNames', !e.target.checked)} />
        <span>
          Show names of foes and allies in the turn order <span className="muted">(anyone from a page players haven’t seen still shows as “Enemy 1”)</span>
        </span>
      </label>
      <label className="row small">
        <input type="checkbox" checked={!share.noMusic} onChange={(e) => set('noMusic', !e.target.checked)} />
        Show what music is playing
      </label>
      <label className="row small">
        <input type="checkbox" checked={!share.noConditions} onChange={(e) => set('noConditions', !e.target.checked)} />
        <span>
          Players see their own character’s conditions <span className="muted">(the usual ones, like Poisoned; never ones you typed in your own words)</span>
        </span>
      </label>
      <label className="row small">
        <input type="checkbox" checked={!!share.rolls} onChange={(e) => set('rolls', e.target.checked)} />
        Players see my dice rolls
      </label>
      {theirs.length > 0 ? (
        <>
          <h3 className="small">Players’ rolls{secret > 0 && <span className="muted"> ({secret} just to you)</span>}</h3>
          <RollLog rolls={theirs} limit={6} />
        </>
      ) : (
        <p className="muted small">Players’ rolls show up here as they make them.</p>
      )}
    </LecternPanel>
  )
}

/** The party at a glance (the details the GM picked), with inspiration to hand out. */
function Party({ world, entities, campaignId, tonight }: { world: World; entities: Entity[]; campaignId: string; tonight: Entity[] }) {
  const system = useGameSystem(world, campaignId)
  const everyone = partyOf(entities, campaignId)
  // Characters who aren't here tonight (unticked in "At the table tonight", or dead, missing, captured)
  // fold away here, as in "Add the party"; their pages, and the Atlas, are unchanged.
  const playing = everyone.filter((e) => tonight.includes(e))
  const out = everyone.filter((e) => !playing.includes(e))
  const [showOut, setShowOut] = useState(false)
  const party = showOut ? everyone : playing
  if (!everyone.length)
    return (
      <LecternPanel id="party" sectionId="lectern-party" name="The party" keywords="characters pcs inspiration players ac perception glance" title={<><Ico as={Shield} /> The party</>}>
        <p className="muted small">
          No player characters yet. Add them on <Link to={`${worldPath(world.id)}/c/${campaignId}`}>the campaign’s page</Link>.
        </p>
      </LecternPanel>
    )
  const give = (e: Entity, n: number) => changeInspiration(e.id, n)
  return (
    <LecternPanel id="party" sectionId="lectern-party" name="The party" keywords="characters pcs inspiration players ac perception glance" title={<><Ico as={Shield} /> The party {hasInspiration(system) && <Help topic="inspiration" />}</>}>
      <PartyGlance
        world={world}
        party={party}
        extra={(e) => (hasInspiration(system) || !!e.inspiration) && (
          <span className="row inspiration-control" title="Inspiration (players can see it)">
            <button className="ghost small" aria-label={`Take inspiration from ${e.name}`} disabled={!e.inspiration} onClick={() => give(e, -1)}>
              −
            </button>
            <span className={e.inspiration ? 'inspired' : 'muted'}>
              <Ico as={Sparkle} /> {e.inspiration ?? 0}
            </span>
            <button className="ghost small" aria-label={`Give ${e.name} inspiration`} onClick={() => give(e, 1)}>
              +
            </button>
          </span>
        )}
        footer={
          out.length > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <button className="link" aria-expanded={showOut} onClick={() => setShowOut(!showOut)}>
                {showOut ? `Hide the ${out.length} not playing` : `Show ${out.length} not playing (${notPlaying(out)})`}
              </button>
              <Help topic="partyNotPlaying" />
            </>
          )
        }
      />
    </LecternPanel>
  )
}

/** "Bombus, dead" or "2 dead, 1 not here tonight": who's folded away from the Lectern's party. */
function notPlaying(out: Entity[]) {
  const word = (e: Entity) => (!e.status || e.status === 'alive' ? 'not here tonight' : LIFE_STATUS[e.status].label.toLowerCase())
  if (out.length === 1) return `${out[0].name}, ${word(out[0])}`
  const n = new Map<string, number>()
  for (const e of out) n.set(word(e), (n.get(word(e)) ?? 0) + 1)
  return [...n].map(([k, v]) => `${v} ${k}`).join(', ')
}

const TIMER_MINUTES = [1, 3, 5, 10, 30]

/** Countdowns for the table: a ritual finishing, a fuse burning, a time limit on a puzzle. */
function Timers({ lectern, edit, shared }: PanelProps & { shared: boolean }) {
  const timers = lectern.timers ?? []
  const running = timers.some((t) => t.endsAt !== undefined)
  const now = useNow(500, running)
  const [label, setLabel] = useState('')
  const [custom, setCustom] = useState('')
  // The beep and the note when one runs out come from TimerWatcher, wherever the GM is in the app.
  const change = (id: string, fn: (t: NonNullable<LecternState['timers']>[number]) => void) =>
    edit((l) => {
      const t = l.timers?.find((x) => x.id === id)
      if (t) fn(t)
    })
  const start = (minutes: number) => {
    if (!(minutes > 0)) return
    const name = label.trim() || `${minutes} minute${minutes === 1 ? '' : 's'}`
    edit((l) => void (l.timers = [...(l.timers ?? []), { id: newId(), label: name, endsAt: Date.now() + minutes * 60_000 }]))
    setLabel('')
    setCustom('')
  }
  return (
    <LecternPanel id="timers" name="Timers" keywords="countdown clock minutes" title={<><Ico as={Timer} /> Timers <Help topic="timers" /></>}>
      <ul className="timer-list">
        {timers.map((t) => {
          const left = timeLeft(t, now)
          const paused = t.endsAt === undefined
          return (
            <li key={t.id} className={left === 0 ? 'done' : paused ? 'paused' : ''}>
              <span>{t.label}</span>
              <b className="timer-time">{left === 0 ? 'Time’s up' : clockText(left)}</b>
              {left > 0 && (
                <button
                  className="ghost small"
                  onClick={() =>
                    change(t.id, (x) => {
                      if (x.endsAt !== undefined) {
                        x.left = Math.max(0, x.endsAt - Date.now())
                        delete x.endsAt
                      } else {
                        x.endsAt = Date.now() + (x.left ?? 0)
                        delete x.left
                      }
                    })
                  }
                >
                  {paused ? 'Resume' : 'Pause'}
                </button>
              )}
              <button
                className="ghost small"
                title="One more minute"
                onClick={() =>
                  change(t.id, (x) => {
                    if (x.endsAt !== undefined) x.endsAt = Math.max(x.endsAt, Date.now()) + 60_000
                    else x.left = (x.left ?? 0) + 60_000
                  })
                }
              >
                +1 min
              </button>
              {/* The players' screen (a TV) shows timers with or without cloud sync, so the eye is always there. */}
              <button
                className="ghost small"
                title={forDevice(t.hidden ? 'GM only. Click so players see it too' : 'Players see this one. Click to make it GM only')}
                aria-label={t.hidden ? `Show ${t.label || 'this timer'} to players` : `Hide ${t.label || 'this timer'} from players`}
                onClick={() => change(t.id, (x) => void (x.hidden = !x.hidden || undefined))}
              >
                <Ico as={t.hidden ? EyeSlash : Eye} />
              </button>
              <button
                className="ghost small"
                title="Remove"
                aria-label={`Remove the timer ${t.label}`}
                onClick={() =>
                  removeWithUndo(
                    `Timer “${t.label}” removed.`,
                    () => edit((l) => void (l.timers = l.timers?.filter((x) => x.id !== t.id))),
                    () => edit((l) => void (l.timers?.some((x) => x.id === t.id) || (l.timers = [...(l.timers ?? []), t]))),
                  )
                }
              >
                ✕
              </button>
            </li>
          )
        })}
      </ul>
      <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="What’s it for? (optional)" aria-label="Timer name" />
      <div className="row wrap">
        {TIMER_MINUTES.map((m) => (
          <button key={m} onClick={() => start(m)}>
            {m} min
          </button>
        ))}
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault()
            start(Number(custom))
          }}
        >
          <input className="hp-input" type="number" min={1} value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="min" aria-label="Minutes" />
          <button disabled={!(Number(custom) > 0)}>Start</button>
        </form>
      </div>
      {/* Said whether or not a timer is running yet: a new one is shown to players unless it's hidden. */}
      <p className="muted small timers-shown-note">
        Players see each timer you start on the table screen{shared ? ' and, while you’re live, in their Common Room' : ''}. To keep one to yourself, press its eye.
      </p>
    </LecternPanel>
  )
}

/** Asks the shortcut list to open (from the keyboard button). */
const SHOW_KEYS = 'lectern-show-keys'

/**
 * The turn bar while a fight is on: the round, whose turn, and the buttons, always in reach. On a phone
 * it sticks at the top with the jump row (10b); on a laptop it sticks under the top bar from the first
 * combatant on, so Next stays in one place under the pointer through the whole fight (SESSION-1).
 */
function FightBar(props: PanelProps & { system: string }) {
  const { round, activeId, combatants } = props.lectern.combat
  const turn = combatants.find((c) => c.id === activeId)
  // (the words are said from outside the bar, which is made again when the fight starts: the first turn is said too)
  return (
    <>
      <Said at={turn ? `${round} ${turn.id}` : ''} text={turn ? `${turn.name}’s turn, round ${round}` : ''} />
      <FightBarRow {...props} />
    </>
  )
}

function FightBarRow({ lectern, edit, system }: PanelProps & { system: string }) {
  const { round, activeId } = lectern.combat
  const turn = lectern.combat.combatants.find((c) => c.id === activeId)
  const fighters = lectern.combat.combatants
  // Not started yet: on a laptop only (a phone's bar waits for the first turn, as before), so the bar
  // is already there when Start the fight is pressed and nothing moves down under the pointer then.
  if (!turn && fighters.length)
    return (
      <div key="waiting" className="fight-bar fight-bar-waiting" role="toolbar" aria-label="Combat">
        <span className="fight-bar-turn">
          <span className="muted">Fight · </span>
          {fighters.length} in it, not started
        </span>
        <button
          className="primary"
          onClick={() => {
            // (this bar is swapped for the one with Next)
            keepFocus(() => document.querySelector<HTMLElement>('.fight-bar .primary'))
            void stepTurn(edit, 1, system)
          }}
          disabled={!fighters.some((c) => !c.defeated)}
        >
          Start the fight ▶
        </button>
      </div>
    )
  if (!turn) return null
  const jump = () => {
    const row = document.querySelector('#lectern-initiative .combatant.active') ?? document.getElementById('lectern-initiative')
    row?.scrollIntoView({ behavior: glide(), block: 'center' })
  }
  return (
    <div key="on" className="fight-bar" role="toolbar" aria-label="Combat">
      <button className="ghost" onClick={() => stepTurn(edit, -1, system)} aria-label="Back a turn" title="Back a turn">
        ◀
      </button>
      <button className="link fight-bar-turn" onClick={jump} title="Show them in the initiative list">
        <span>
          <span className="muted">Round {round} · </span>
          <b>{turn.name}</b>’s turn
        </span>
      </button>
      <Help topic="fightBar" />
      <button className="primary" onClick={() => stepTurn(edit, 1, system)} title="Next turn (N)">
        Next ▶
      </button>
    </div>
  )
}

const KEYS: [string, string][] = [
  ['N or →', 'Next turn'],
  ['B or ←', 'Back a turn'],
  ['D', 'Roll a d20'],
  ['?', 'Show or hide this list'],
]

/**
 * Keyboard shortcuts for running a fight, ignored while typing in a box or with Ctrl, Alt or ⌘
 * held. Next and Back only work once combat has started, so a stray key can't start a fight
 * (and show it to players). Rolls made from the keyboard pop up briefly, since the dice may be
 * off screen.
 */
function LecternKeys({ lectern, edit, shareTo, system }: PanelProps & { shareTo?: string; system: string }) {
  const [sheet, setSheet] = useState(false)
  const [toast, setToast] = useState<{ text: string; crit?: string; at: number }>()
  const latest = useRef({ lectern, edit, shareTo, system })
  const stay = useNotesStay()
  const keys = useLecternKeys()
  // (“?” opens this list here, not the whole app's: that one is a press away at its foot)
  useKeepsQuestionMark()
  useEffect(() => {
    latest.current = { lectern, edit, shareTo, system }
  })
  useEffect(() => {
    const show = (text: string, crit?: string) => setToast({ text, crit, at: Date.now() })
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || e.defaultPrevented) return
      const el = e.target as HTMLElement | null
      // (from the list's own tick too, and with the letters switched off)
      if (e.key === 'Escape' && el?.closest?.('.lectern-keys')) return setSheet(false)
      if (el?.closest?.('input, textarea, select, [contenteditable]:not([contenteditable="false"])')) return
      if (e.key === 'Escape') return setSheet(false)
      if (!keys) return
      const { lectern: l, edit: change, shareTo: to, system: game } = latest.current
      const key = e.key
      if (key === '?') {
        e.preventDefault()
        return setSheet((x) => !x)
      }
      if (e.shiftKey) return
      const next = key === 'n' || key === 'N' || key === 'ArrowRight'
      if (next || key === 'b' || key === 'B' || key === 'ArrowLeft') {
        e.preventDefault()
        if (!l.combat.activeId) return show('No fight running yet. Press “Start the fight” first.')
        void stepTurn(change, next ? 1 : -1, game)
      } else if (key === 'd' || key === 'D') {
        e.preventDefault()
        const r = rollOnLectern(change, 'd20', to)
        show(`d20: ${r.total}${naturalWord(r) ? `, ${naturalWord(r)!.toLowerCase()}` : ''}`, r.crit)
      }
    }
    const open = () => setSheet(true)
    // (switched off on this device: the button beside Initiative still opens the list, where they are switched on again)
    window.addEventListener('keydown', onKey)
    window.addEventListener(SHOW_KEYS, open)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener(SHOW_KEYS, open)
    }
  }, [keys])
  useEffect(() => {
    if (!toast) return
    if (stay) return
    const t = setTimeout(() => setToast(undefined), readFor(toast.text))
    return () => clearTimeout(t)
  }, [toast, stay])
  return (
    <>
      {toast && (
        <div key={toast.at} className={`lectern-toast ${toast.crit ?? ''}`} role="status">
          {toast.text}
          {stay && (
            <button className="ghost" aria-label="Close" onClick={() => setToast(undefined)}>
              ✕
            </button>
          )}
        </div>
      )}
      {sheet && (
        <div className="lectern-keys card" role="dialog" aria-label="Keyboard shortcuts">
          <div className="row spread">
            <h3>
              <Ico as={Keyboard} /> Keyboard shortcuts
            </h3>
            <button className="ghost small" onClick={() => setSheet(false)} aria-label="Close">
              ✕
            </button>
          </div>
          <dl className={keys ? undefined : 'off'}>
            {KEYS.map(([k, what]) => (
              <div key={k}>
                <dt>
                  <kbd>{k}</kbd>
                </dt>
                <dd>{what}</dd>
              </div>
            ))}
          </dl>
          <p className="muted small">Not while you’re typing in a box. Next and Back work once combat has started.</p>
          <LecternKeysTick />
          <button
            className="link small"
            onClick={() => {
              setSheet(false)
              showShortcuts()
            }}
          >
            All the app’s shortcuts
          </button>
        </div>
      )}
    </>
  )
}

/** The Lectern's own parts, handed to Tonight (src/tonight/Tonight.tsx) so it draws the very same panels: a fix to one fixes both. */
const LECTERN_KIT = { FoundPages, Initiative, Party, LootPanel, Dice, QuickNote, FightBar, RecordChip, Timers, LecternThreads, Present, SessionNotes, CommonRoomPanel, LecternKeys, TakeAnswers, OneHp }
export type LecternKit = typeof LECTERN_KIT
