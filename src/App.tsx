import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import { BrowserRouter, HashRouter, Link, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { useBuilding } from './building'
import { useWorld } from './hooks'
import { AreaSidebar, AreaTabs, BottomBar, FrameProvider, frameLinks, isDeep, phoneTabIds, useFrame, useRouteFocus, useScreenTitle, WhereYouAre, WorldDate, WorldTile } from './Sidebar'
import { inApp } from './saveFile'
import { inTableWindow } from './appKind'
import { ToastHost } from './undo'
import { AskHost } from './review'
import { LookOfThePlace } from './theme'
import { WorldLookNote } from './lookPicker'
import { useTuckingTopBar } from './phoneFrame'
import { TipsSwitch, useHelpTextSoon } from './help'
import type { AreaId } from './nav'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from './db'
import { ForcePlayerView, useViewMode, ViewModeProvider, WorldViewMode } from './viewMode'
import { finishSignInRedirect, useAuthSession, verifyEmailLink } from './cloud/auth'
import { startAccountKeys, stopAccountKeys } from './ai/accountKeys'
import { cloudErrorMessage, PASSWORD_MIN, PASSWORD_RULE, passwordProblem, supabase } from './cloud/client'
import { goneWords } from './cloud/gone'
import { watchPlayerCopy } from './cloud/share'
import { startSync, stopSync } from './cloud/sync'
import { Modal, Skeleton } from './components'
import { UpdateBanner } from './appUpdate'
import { SiteNoticeBanner } from './siteNotice'
import { ErrorBoundary } from './ErrorBoundary'
import { RecordingBar } from './RecordingBar'
import { PlayingBar } from './playingBar'
import { SearchButton } from './search'
import { ShortcutsHost } from './shortcutsHost'
import SharedWorld from './pages/SharedWorld'
import JoinWorld from './pages/JoinWorld'
import { ChooseCharacterBanner } from './players/Characters'
import { ClaimRequestsBanner } from './players/ClaimRequests'
import { PreviewAsPicker } from './players/Secrets'
import Home from './pages/Home'
import Dashboard from './pages/Dashboard'
import EntityList from './pages/EntityList'
import OldThreads from './pages/QuestBoard'
import EntityPage from './pages/EntityPage'
import MapList from './pages/MapList'
const MapView = lazy(() => import('./pages/MapView'))
const MapBuilder = lazy(() => import('./pages/MapBuilder'))
const Timeline = lazy(() => import('./pages/Timeline'))
const CampaignSummary = lazy(() => import('./pages/CampaignSummary'))
const Stories = lazy(() => import('./pages/Stories'))
const StoryScreen = lazy(() => import('./pages/StoryWriter'))
const Chronicle = lazy(() => import('./pages/Chronicle'))
import CampaignPage from './pages/CampaignPage'
import SessionPage from './pages/SessionPage'
const Lectern = lazy(() => import('./pages/Lectern'))
import Scratchpad from './pages/Scratchpad'
import Assets from './pages/Assets'
const Generators = lazy(() => import('./pages/Generators'))
const Lookup = lazy(() => import('./pages/Lookup'))
const Archivist = lazy(() => import('./ai/Archivist'))
import PartyLoot from './pages/PartyLoot'
import ReputationPage from './reputation'
const WorldSettings = lazy(() => import('./pages/WorldSettings'))
const PrintPage = lazy(() => import('./print'))
// The master screen is loaded with the app, as the table screen is, and never with lazy(): it shares so
// much with the first screens (Show players, the table, the clock) that a lazy one makes the builder cut
// those out of the first file into files of their own, whose styles then load BEFORE index.css. Rules
// that count on coming after it (.arrange-modal over .modal, say) then lose. tests/style-order.spec.ts
// fails when the order styles load in changes.
import MasterScreen from './masterScreen'
import Boards from './pages/Boards'
const BoardView = lazy(() => import('./pages/BoardView'))
const Sounds = lazy(() => import('./pages/Sounds'))
const MapPacks = lazy(() => import('./pages/MapPacks'))
import Questions from './pages/Questions'
const RelationWeb = lazy(() => import('./pages/RelationWeb'))
import ClocksPage from './clocks'
import DateTime from './pages/DateTime'
import SafetyPage, { XCardAlert } from './pages/Safety'
import { ShowingBanner, ShowingPopup } from './showing'
import { LeaveTableScreen, PlayersScreen } from './tvScreen'
import { LiveMapHost } from './liveMap'
import { PartySightHost } from './partySightHost'
import { PictureLayersHost } from './pictureLayersHost'
import { GameClockWatcher } from './gameClock'
import { LiveBadge, PlayerTableLink, TableHost, TableSignals, TimerWatcher } from './atTheTable'
// (after Safety and the table's own parts, whose styles they bring: tests/style-order.spec.ts)
import { LiveBar, NewsOnTop } from './players/liveNow'
import { RedHand } from './players/redHand'
import { DowntimeToast } from './players/Downtime'
import { NewCharacterRequestsBanner } from './players/NewCharacters'
import Handouts from './pages/Handouts'
import More from './pages/More'
import Everything from './pages/Everything'
import SessionLanding from './pages/SessionLanding'
import { finishExampleWorld } from './example/load'
import { WorldLoadingNote } from './WorldLoadingNote'
import { NothingHere } from './NothingHere'
import { PasswordInput } from './passwordInput'
import './small.css'
import { hashRouting, setPages, tidyPath, usePathsVersion } from './paths'
import { ClaudeJobChips, LeaveGuard } from './ai/LeaveGuard'
import { useGuardedNavigate } from './ai/leave'
import { rememberLastWorld } from './install'
import { useTimedReveals } from './timedReveal'
import { keepPlayerSheetsSoon } from './sheetSetup'
import { GroupPostOffer } from './groupPost'

const Router = hashRouting ? HashRouter : BrowserRouter

export default function App() {
  return (
    <ErrorBoundary whole>
    <ViewModeProvider>
      <CloudBoot />
      <UpdateBanner />
      <Router>
        {/* Where a question asked by askFirst() shows, over every screen (src/review.tsx). Inside the router: a reveal's
            question draws the page's words as the page does, links and all (src/revealWords.tsx), and outside it the
            whole app fell to “Something went wrong” the moment those words came. */}
        <AskHost />
        <LookOfThePlace />
        <SiteNoticeBanner />
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/shared/:token" element={<SharedWorld />} />
          <Route path="/join/:token" element={<JoinWorld />} />
          <Route
            path="/w/:worldId/print/:kind/:id"
            element={
              <Suspense fallback={<Skeleton />}>
                <PrintPage />
              </Suspense>
            }
          />
          <Route path="/screen/:worldId" element={<ScreenRoute />} />
          {/* The master screen: the map shown, for a touchscreen in the middle of the table (src/masterScreen.tsx). */}
          <Route
            path="/master/:worldId"
            element={
              <Suspense fallback={<Skeleton />}>
                <MasterScreen />
              </Suspense>
            }
          />
          <Route path="/w/:worldId" element={<WorldLayout />}>
            <Route index element={<Dashboard />} />
            <Route path=":section" element={<EntityList />} />
            <Route path="other/:kind" element={<EntityList />} />
            <Route path="type/:type" element={<EntityList />} />
            <Route path="type/:type/:kind" element={<EntityList />} />
            <Route path="loot" element={<PartyLoot />} />
            <Route path="reputation" element={<ReputationPage />} />
            <Route path="p/:entityId" element={<EntityPage />} />
            <Route path="e/:entityId" element={<EntityPage />} />
            <Route path="maps" element={<MapList />} />
            <Route path="maps/:mapId" element={<MapView />} />
            <Route path="maps/:mapId/draw" element={<MapBuilder />} />
            <Route path="timeline" element={<Timeline />} />
            <Route path="summary" element={<CampaignSummary />} />
            <Route path="stories" element={<Stories />} />
            <Route path="stories/:storyId" element={<StoryScreen />} />
            <Route path="chronicle" element={<Chronicle />} />
            <Route path="threads" element={<OldThreads />} />
            <Route path="scratchpad" element={<Scratchpad />} />
            <Route path="c/:campaignId" element={<CampaignPage />} />
            <Route path="s/:sessionId" element={<SessionPage />} />
            <Route path="s/:sessionId/lectern" element={<Lectern />} />
            <Route path="assets" element={<Assets />} />
            <Route path="generators" element={<Generators />} />
            <Route path="lookup" element={<Lookup />} />
            <Route path="archivist" element={<Archivist />} />
            <Route path="settings" element={<WorldSettings />} />
            <Route path="boards" element={<Boards />} />
            <Route path="boards/:boardId" element={<BoardView />} />
            <Route path="sounds" element={<Sounds />} />
            <Route path="packs" element={<MapPacks />} />
            <Route path="questions" element={<Questions />} />
            <Route path="web" element={<RelationWeb />} />
            <Route path="clocks" element={<ClocksPage />} />
            <Route path="date" element={<DateTime />} />
            <Route path="safety" element={<SafetyPage />} />
            <Route path="handouts" element={<Handouts />} />
            <Route path="more" element={<More />} />
            <Route path="everything" element={<Everything />} />
            <Route path="session" element={<SessionLanding />} />
            <Route path="*" element={<NothingHere />} />
          </Route>
          <Route path="*" element={<Home lost />} />
        </Routes>
      </Router>
    </ViewModeProvider>
    </ErrorBoundary>
  )
}

/** Starts background sync while signed in, and handles the "set a new password" step after a reset email. */
function CloudBoot() {
  const { user } = useAuthSession()
  const [recovering, setRecovering] = useState(false)
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [linkNotice, setLinkNotice] = useState('')
  useEffect(() => {
    if (user) startSync()
    else stopSync()
  }, [user])
  const userId = user?.id
  useEffect(() => {
    if (userId) startAccountKeys(userId)
  }, [userId])
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY') setRecovering(true)
      if (event === 'SIGNED_IN') finishSignInRedirect()
      if (event === 'SIGNED_OUT') stopAccountKeys()
    })
    verifyEmailLink().then((r) => {
      if (!r) return
      if (r.error) setLinkNotice(r.error)
      else if (r.type === 'recovery') setRecovering(true)
      else if (r.type === 'signup' || r.type === 'email') setLinkNotice('Your email is confirmed and you’re signed in. Welcome to the Warded Atlas!')
      else if (r.type === 'email_change') setLinkNotice('Your email address has been updated.')
      else if (r.type === 'magiclink') setLinkNotice(`You’re signed in${r.email ? ` as ${r.email}` : ''}.`)
    })
    return () => data.subscription.unsubscribe()
  }, [])
  if (linkNotice && !recovering)
    return (
      <Modal title="The Warded Atlas account" onClose={() => setLinkNotice('')}>
        <div className="form">
          <p>{linkNotice}</p>
          <div className="row end">
            <button className="primary" onClick={() => setLinkNotice('')}>
              OK
            </button>
          </div>
        </div>
      </Modal>
    )
  if (!recovering) return null
  return (
    <Modal title="Choose a new password" onClose={() => setRecovering(false)}>
      <form
        className="form"
        onSubmit={async (e) => {
          e.preventDefault()
          const problem = passwordProblem(password)
          if (problem) return setError(problem)
          const { error } = await supabase.auth.updateUser({ password })
          if (error) setError(cloudErrorMessage(error, { reader: 'anyone', doing: 'opening' }))
          else setRecovering(false)
        }}
      >
        <label>
          New password
          <PasswordInput label="New password" autoComplete="new-password" minLength={PASSWORD_MIN} required value={password} onChange={(e) => setPassword(e.target.value)} />
          <small>{PASSWORD_RULE}</small>
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="row end">
          <button className="primary">Save password</button>
        </div>
      </form>
    </Modal>
  )
}

function WorldLayout() {
  const { worldId, world } = useWorld()
  // The world's page names, so links and the address can use them (see paths.ts).
  const named = useLiveQuery(async () => {
    setPages(worldId, await db.entities.where({ worldId }).toArray())
    // Players get each sheet's headings with the world, cut down to what the pages they can read
    // have: kept in step as pages are revealed or change (only ever on the owner's device).
    keepPlayerSheetsSoon(worldId)
    return true
  }, [worldId])
  // An old-style or renamed address is swapped for the tidy one, without a new step in Back.
  const version = usePathsVersion()
  const { pathname, search } = useLocation()
  const navigate = useNavigate()
  useEffect(() => {
    const tidy = named && tidyPath(pathname)
    if (tidy) navigate(tidy + search, { replace: true })
  }, [named, version, pathname, search, navigate])
  // The home-screen icon's shortcuts (Common Room, Lectern) open the world used last.
  useEffect(() => rememberLastWorld(world?.id), [world?.id])
  // Pages whose "reveal on" date has come turn "Players can see this" (the server already shows them).
  useTimedReveals(world?.id, !!world && !world.shared)
  if (!named) return <Skeleton />
  if (world?.shared) return (
    <ForcePlayerView>
      <WorldShell />
    </ForcePlayerView>
  )
  // Keyed, so each world starts from its own remembered view and no previewed player.
  return (
    <WorldViewMode key={worldId} worldId={worldId}>
      <WorldShell />
    </WorldViewMode>
  )
}

/** The players' screen for a TV: always the player view, whoever opens it. */
function ScreenRoute() {
  const { world } = useWorld()
  // The browser tab names the screen, not the app's slogan (it's what the GM picks when casting to a TV).
  const name = world?.name
  useEffect(() => {
    if (!name) return
    const before = document.title
    document.title = `Table screen · ${name}`
    return () => {
      document.title = before
    }
  }, [name])
  if (!world)
    return world === null ? (
      <div className="players-screen world-bare">
        <div className="players-screen-idle" role="status">
          <h1>World not found.</h1>
          <p className="muted">This world isn’t on this device. Open the table screen from the GM’s own copy of the world.</p>
          <Link className="button" to="/">
            Go to your worlds
          </Link>
        </div>
      </div>
    ) : (
      <Skeleton />
    )
  return (
    <ForcePlayerView>
      <div className="tv-frame">
        <PlayersScreen world={world} />
        {/* (in a window of its own, closing the window is the way out) */}
        {inApp() && !inTableWindow() && <LeaveTableScreen worldId={world.id} />}
      </div>
    </ForcePlayerView>
  )
}

/** Hidden until it gets the focus: the first Tab stop, so the keyboard can jump past the menus. */
function SkipLink() {
  return (
    <a
      className="skip-link"
      href="#main-content"
      onClick={(e) => {
        e.preventDefault()
        document.getElementById('main-content')?.focus()
      }}
    >
      Skip to content
    </a>
  )
}

/**
 * A part of the world's frame (the top bar's pieces, the sidebar, a banner): if it crashes on something
 * odd in the world's data it's left out until the next screen, so the rest of the world still opens.
 */
function Part({ children, fallback }: { children: ReactNode; fallback?: ReactNode }) {
  const { pathname } = useLocation()
  return (
    <ErrorBoundary quiet fallback={fallback} resetKey={pathname}>
      {children}
    </ErrorBoundary>
  )
}

function WorldShell() {
  const { worldId, world } = useWorld()
  const { isGM, setMode, previewAs } = useViewMode()
  // A world with no game previews as “A reader” (the owner's 7b): the banner says so in its words.
  const building = useBuilding(world)
  const shared = world?.shared
  const [shareError, setShareError] = useState('')
  const token = shared?.token
  const memberOf = shared?.memberOf
  useEffect(
    () =>
      token || memberOf
        ? watchPlayerCopy(
            { token, memberOf, fetchedAt: 0 },
            (e) => setShareError(cloudErrorMessage(e, { doing: 'refreshing' })),
            () => setShareError(''),
          )
        : undefined,
    [token, memberOf],
  )
  // Asks first when Claude is writing on this page (see LeaveGuard).
  const navigate = useGuardedNavigate()
  const { pathname, search } = useLocation()
  const frame = useFrame(world)
  const { facts, spot } = frame
  useScreenTitle(world, frame)
  useHelpTextSoon()
  useRouteFocus()
  const shell = useRef<HTMLDivElement>(null)
  useTuckingTopBar(shell, !!world)
  // Each area goes back to the address you last had open in it (forgotten when you switch GM / Player view).
  const here = pathname + search
  const [memory, setMemory] = useState<{ viewer: string; paths: Partial<Record<AreaId, string>> }>({ viewer: facts.viewer, paths: {} })
  const paths = memory.viewer === facts.viewer ? memory.paths : {}
  if (spot && paths[spot.area.id] !== here) setMemory({ viewer: facts.viewer, paths: { ...paths, [spot.area.id]: here } })
  const links = frameLinks(frame, paths)
  // An example world closed before its pictures and maps were all drawn carries on drawing them.
  const example = !!world?.example
  useEffect(() => {
    if (example) void finishExampleWorld(worldId)
  }, [example, worldId])

  if (world === undefined) return <Skeleton />
  if (world === null)
    return worldId.startsWith('member-') || worldId.startsWith('shared-') ? (
      <div className="loading">
        <p>{goneWords(worldId)}</p>
        <button onClick={() => navigate('/')}>Go to your worlds</button>
      </div>
    ) : (
      <NothingHere what="world" />
    )

  const ownWorld = !shared
  const phoneTabs = phoneTabIds(frame)
  const deep = isDeep(frame, pathname)

  return (
    <FrameProvider value={frame}>
    <div ref={shell} className={`layout app-shell viewer-${facts.viewer} ${isGM ? '' : 'player-mode'} ${phoneTabs.size > 1 ? 'with-phone-tabs' : ''} ${facts.viewer === 'wiki' ? '' : 'with-bottom-bar'}`}>
      <SkipLink />
      <LeaveGuard />
      <WorldLookNote world={world} />
      <header className="topbar">
        <Part>
          <WorldTile world={world} frame={frame} deep={deep} />
        </Part>
        <Part>
          <AreaTabs frame={frame} phoneTabs={phoneTabs} />
          <WhereYouAre frame={frame} />
        </Part>
        <Part>
          <WorldDate world={world} />
        </Part>
        <Part>
          <WorldLoadingNote worldId={worldId} />
        </Part>
        <Part>
          <TipsSwitch />
        </Part>
        <Part>
          <SearchButton worldId={worldId} world={world} />
        </Part>
        <ShortcutsHost />
        {ownWorld && world.cloud?.enabled && (
          <Part>
            <LiveBadge world={world} />
          </Part>
        )}
        {memberOf && (
          <Part>
            <RedHand world={world} />
          </Part>
        )}
        {isGM && ownWorld && (
          <Part>
            <ClaudeJobChips worldId={worldId} />
          </Part>
        )}
      </header>
      <div className="layout-body">
        <Part>
          <AreaSidebar world={world} frame={frame} links={links} />
        </Part>
        <main className="content" id="main-content" tabIndex={-1}>
          {shareError && <div className="player-banner">Couldn’t refresh: {shareError}</div>}
          {isGM && !shared && (
            <Part>
              <RecordingBar />
            </Part>
          )}
          {memberOf && (
            <Part>
              <LiveBar world={world} />
            </Part>
          )}
          {memberOf && (
            <Part>
              <ChooseCharacterBanner world={world} />
            </Part>
          )}
          {shared && (
            <Part>
              <NewsOnTop world={world} />
            </Part>
          )}
          {/* What the GM shows is for the table; a public wiki link never pops it up. */}
          {memberOf && (
            <Part>
              <ShowingPopup world={world} />
            </Part>
          )}
          {isGM && !shared && (
            <Part>
              <ShowingBanner world={world} />
            </Part>
          )}
          {/* The in-game clock's midnight, "reach this time" and alarm, and the Lectern's timers running out, wherever the GM is (and in player preview too). */}
          {!shared && (
            <Part>
              <GameClockWatcher world={world} />
              <TimerWatcher worldId={world.id} />
            </Part>
          )}
          {/* The Desk lists claims and new characters itself (Needs you, Inbox). */}
          {isGM && !shared && world.cloud?.enabled && spot?.area.id !== 'desk' && (
            <Part>
              <ClaimRequestsBanner world={world} />
            </Part>
          )}
          {isGM && !shared && world.cloud?.enabled && spot?.area.id !== 'desk' && (
            <Part>
              <NewCharacterRequestsBanner world={world} />
            </Part>
          )}
          {!shared && (
            // A table's safety signal mustn't vanish unnoticed: if it ever breaks, say so.
            <Part
              fallback={
                <div className="xcard-alert" role="alert">
                  The X-card alert stopped working. Reload the page to bring it back, and ask the table to tap it again if they need to.
                </div>
              }
            >
              <XCardAlert world={world} />
            </Part>
          )}
          {!shared && world.cloud?.enabled && (
            <Part>
              <TableHost world={world} />
            </Part>
          )}
          {/* A map on players' screens follows its fog and pins while it's up (the TV here; joined players too, with cloud sync). */}
          {!shared && (
            <Part>
              <LiveMapHost world={world} />
            </Part>
          )}
          {/* Party's view: what the characters' tokens see uncovers the map, worked out on the GM's device (src/partySight.ts). */}
          {!shared && (
            <Part>
              <PartySightHost world={world} />
            </Part>
          )}
          {/* The picture players get of a map with layers, kept in step with the GM's list whatever screen is open (src/pictureSettle.ts). */}
          {!shared && (
            <Part>
              <PictureLayersHost world={world} say={isGM} />
            </Part>
          )}
          {isGM && !shared && world.cloud?.enabled && (
            <Part>
              <TableSignals world={world} />
            </Part>
          )}
          {isGM && !shared && world.cloud?.enabled && (
            <Part>
              <DowntimeToast world={world} />
            </Part>
          )}
          {memberOf && (
            <Part>
              <PlayerTableLink world={world} />
            </Part>
          )}
          {!isGM && !shared && (
            <div className="player-banner preview-bar">
              <span className="not-phone">
                {previewAs
                  ? `Player view as ${previewAs.name}: what’s revealed to everyone, plus what’s just for ${previewAs.characterNames.join(' and ') || previewAs.name}.`
                  : building
                    ? "Reader view: you’re seeing only what’s public."
                    : "Player view: you’re seeing only what’s been revealed to players."}
              </span>
              <span className="phone-only preview-words">{building ? 'Reader view' : 'Player view'}</span>
              <Part>
                <PreviewAsPicker world={world} />
              </Part>
              <button onClick={() => setMode('gm')}>{building ? 'Back to your view' : 'Back to GM view'}</button>
            </div>
          )}
          {/* Bigger screens (maps, the Lectern, settings…) load the first time they're opened. */}
          <ErrorBoundary resetKey={pathname}>
            <Suspense fallback={<Skeleton />}>
              <Outlet />
            </Suspense>
          </ErrorBoundary>
        </main>
      </div>
      {/* While a session is being played: whose turn, Next, a quick note and the table kit, on every GM screen. */}
      {isGM && !shared && (
        <Part>
          <PlayingBar world={world} />
        </Part>
      )}
      <Part>
        <BottomBar frame={frame} links={links} />
      </Part>
      <ToastHost />
      {isGM && !shared && (
        <Part>
          <GroupPostOffer />
        </Part>
      )}
    </div>
    </FrameProvider>
  )
}

