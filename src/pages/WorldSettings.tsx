import { ArmsSettings } from '../arms/ArmsSettings'
import { useLiveQuery } from 'dexie-react-hooks'
import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Help, HelpTipsToggle, readHelpTips, type HelpTopic } from '../help'
import '../more.css'
import { DeviceLook, WorldsLookSetting } from '../lookPicker'
import { LecternKeysTick, NotesStayTick, TextSizePicker } from '../easierToUse'
import { RecentlyDeleted } from '../History'
import { AiSettingsSection } from '../ai/AiSettingsSection'
import { aiHidden } from '../ai/hidden'
import { useBuilding } from '../building'
import { GamePicker } from '../gamePicker'
import { BackupButton } from '../BackupReminder'
import { DeviceStorage } from '../deviceStorage'
import { backupStore, recordingsSize } from '../backup'
import { saveFailed, toast, warnUntilClosed } from '../undo'
import { db, ENTITY_TYPES, kindLabel, lowerKind, newId, typeLabel, WORLD_COLORS, worldColor, type Asset, type CustomType, type World } from '../db'
import { isLiftPicture } from '../liftPins'
import { beastKind } from '../beasts'
import { BeastKindButton } from '../beastKind'
import { familyKind } from '../families'
import { FamilyKindButton } from '../familyKind'
import { saveFileAsAsset, useBlobUrl, useTemplates, useWorld } from '../hooks'
import CloudSettings from './CloudSettings'
import { DiscordSettings } from '../discord'
import { ImportPages } from '../ImportPages'
import { Ico, PageIcon } from '../icons'
import { InstallHere } from '../install'
import { showShortcuts } from '../shortcuts'
import { sameLetters } from '../text'
import {
  Blueprint,
  CalendarBlank,
  DownloadSimple,
  FileArrowUp,
  GearSix,
  GlobeHemisphereWest,
  Info,
  Keyboard,
  MagnifyingGlass,
  Monitor,
  Notebook,
  PuzzlePiece,
  ToggleRight,
  Trash,
  type Icon as PhosphorIcon,
  UserCircle,
  UsersThree,
  SlidersHorizontal,
} from '@phosphor-icons/react'
import { pagePath, typePath, worldPath } from '../paths'
import { exampleOf, exampleUpdated, resetExampleWorld } from '../example/load'
import { DraftText, Skeleton } from '../components'
import { useViewMode } from '../viewMode'
import { starterTemplates } from '../prompts'
import { ErrorBoundary } from '../ErrorBoundary'
import { OneShotSettings } from '../oneShotPanel'
import { OneFilePanel } from '../export/OneFilePanel'
import { MakeKitSection } from '../kit/MakeKit'
import { oneShotOf } from '../oneShot'
import { DeleteWorldButton } from '../worldDelete'
import { ConditionsEditor, SheetSetupEditor } from '../kindsOfPage'
import { useAuthSession } from '../cloud/auth'
import { FeaturesSettings } from '../settingsFeatures'
import { AboutSettings, AccountSettings } from '../settingsAccount'
import { AT_TAB, findSettings, sectionAs, sectionMatches, SETTINGS_GROUPS, SETTINGS_SECTIONS, type SettingsTab } from '../settingsIndex'
import { sure } from '../review'
import { errorText } from '../errorWords'
import { NotForPlayers } from '../NotForPlayers'
import { CoarseWordsSetting } from '../softWordsUi'

// Map pieces brings the map builder's art (680 KB) with it, which isn't kept for offline until it is first used:
// loaded only when Advanced is opened, so the rest of World settings opens with no internet.
const WorldPacks = lazy(() => import('../packs/WorldPacks').then((m) => ({ default: m.WorldPacks })))

/**
 * World settings. On a laptop: the list of sections down the left, with "Find a setting" at its
 * top, and the open section beside it; with no section asked for, Features opens. On a phone (up
 * to 800 px, where the app has no sidebar) it opens on cards, and each opens one short screen of
 * its own (?tab=…), a step in Back. The sections and the settings in them are listed in
 * src/settingsIndex.ts. Old addresses keep working: ?at=templates (and the other parts) opens the
 * section that has that part, and ?at=calendar goes to Date and time, where the calendar is set up now.
 */
type Tab = SettingsTab
const SCREENS = SETTINGS_SECTIONS
const ICONS: Record<Tab, PhosphorIcon> = {
  features: ToggleRight,
  world: GlobeHemisphereWest,
  sheets: Notebook,
  players: UsersThree,
  account: UserCircle,
  device: Monitor,
  data: DownloadSimple,
  advanced: GearSix,
  about: Info,
}
/** The "?" by each section's heading. */
const HELP_FOR: Partial<Record<Tab, HelpTopic>> = { features: 'features', sheets: 'kindsOfPage' }

/** How long ago, in plain words. */
const ago = (t: number) => {
  const days = Math.floor((Date.now() - t) / 86_400_000)
  return days < 1 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`
}

/** A laptop or a tablet: wide enough for the app's sidebar, and for the list of sections beside the one open. */
const WIDE = '(min-width: 801px)'
function useWide() {
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(WIDE).matches)
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const m = window.matchMedia(WIDE)
    const on = () => setWide(m.matches)
    on()
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [])
  return wide
}

export default function WorldSettings() {
  const { worldId, world } = useWorld()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const { key } = useLocation()
  const { isGM } = useViewMode()
  const wide = useWide()
  const building = useBuilding()
  const { user } = useAuthSession()
  const [find, setFind] = useState('')
  // ?at=templates (or import, deleted, backup) from the More page: scroll to that part.
  const at = params.get('at')
  const asked: Tab | undefined = SCREENS.find((x) => x.id === params.get('tab'))?.id ?? (at ? (AT_TAB[at] ?? 'world') : undefined)
  // No section asked for: the cards on a phone, Features on a laptop.
  const tab: Tab | undefined = asked ?? (wide ? 'features' : undefined)
  // Drawn again after a backup downloads, so "Last backup from this device" says today at once.
  const [, backedUp] = useState(0)
  const recordings = useLiveQuery(() => recordingsSize(worldId), [worldId]) ?? 0
  const ready = !!world
  // The pictures and calendar above it settle a moment later and push it down, so it scrolls again until they have (or you scroll yourself).
  useEffect(() => {
    if (!at || !ready) return
    let moved = false
    const go = () => {
      const part = moved ? null : document.getElementById(`settings-${at}`)
      if (!part) return
      // A part near the top of a short page is in view from the top: a scroll of a few pixels only put the section's title under the bar (FRAME-27).
      if (part.getBoundingClientRect().top + window.scrollY < window.innerHeight / 3) window.scrollTo(0, 0)
      else part.scrollIntoView({ block: 'start' })
    }
    go()
    const stop = () => {
      moved = true
    }
    const events = ['wheel', 'touchstart', 'keydown', 'mousedown'] as const
    events.forEach((ev) => window.addEventListener(ev, stop, { once: true, passive: true }))
    const page = document.querySelector('.more-screen')
    const watcher = page && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(go) : undefined
    if (page) watcher?.observe(page)
    const done = setTimeout(() => watcher?.disconnect(), 2500)
    return () => {
      clearTimeout(done)
      watcher?.disconnect()
      events.forEach((ev) => window.removeEventListener(ev, stop))
    }
    // `key`: a setting picked again from Find a setting scrolls to it again.
  }, [at, tab, ready, key])
  // On a laptop, another section picked from the list opens at its top.
  useEffect(() => {
    if (wide && !at) window.scrollTo(0, 0)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab])
  if (!world) return <Skeleton />
  // A player's copy of someone else's world has no settings to change.
  if (world.shared) return <Navigate to={worldPath(worldId)} replace />
  // Previewing as a player: settings would show GM-only names, so switch back to change them.
  if (!isGM) return <NotForPlayers what="World settings are" />
  const update = (patch: Partial<World>) => db.worlds.update(worldId, { ...patch, updatedAt: Date.now() })

  // The calendar is set up on Date and time now; old links to it go there.
  if (at === 'calendar') return <Navigate to={`${worldPath(worldId)}/date?calendar=edit`} replace />
  const screen = SCREENS.map((x) => sectionAs(x, building)).find((x) => x.id === tab)

  if (!screen)
    return (
      <div className="page more-screen settings-home">
        <header className="page-header">
          <div>
            <h1>
              <Ico as={SlidersHorizontal} /> World settings <Help topic="settings" />
            </h1>
            <p className="lead">Pick what you want to change. Each one opens a short screen of its own.</p>
          </div>
        </header>
        {/* The box the laptop has over its list of sections (FRAME-39): a phone needs it more, each section being a screen of its own. */}
        <FindSetting find={find} setFind={setFind} />
        <SettingsFound worldId={worldId} find={find} building={building} example={!!world.example} />
        <ul className="more-list settings-cards">
          {SCREENS.filter((x) => sectionMatches(x.id, find, { building, example: !!world.example })).map((x) => sectionAs(x, building)).map((x) => (
            <li key={x.id}>
              <Link className="more-item" data-id={x.id} to={`${worldPath(worldId)}/settings?tab=${x.id}`}>
                <Ico as={ICONS[x.id]} size="1.3em" />
                <span className="more-text">
                  <b>{x.label}</b>
                  <small className="muted">{x.blurb}</small>
                  <small className="settings-now">{nowLine(x.id, world, user?.email, building)}</small>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    )

  const heading = (
    <h1>
      <Ico as={ICONS[screen.id]} /> {screen.label} <Help topic={HELP_FOR[screen.id] ?? 'settings'} />
    </h1>
  )
  const body = (
    <>
      {tab === 'features' && <FeaturesSettings world={world} update={update} />}

      {tab === 'world' && (
        <>
          <div className="form" id="settings-name">
            <WorldName world={world} update={update} />
            {/* A system in its own words (an imported or example world) shows as it is, and stays until another is picked (FRAME-22). */}
            <GamePicker
              id="settings-game-system"
              title={
                <span>
                  Default game system <Help topic="gameSystem" />
                </span>
              }
              value={world.system}
              onChange={(system) => update({ system })}
              note={<small className="muted">{building ? 'It sets the starter sheet for people and where Look it up’s rules open. Once you start a campaign, each has its own game system, and this one is used where a campaign doesn’t say.' : 'Used where a campaign doesn’t say its own: each campaign’s game system wins (Campaign settings).'}</small>}
              whenLeft
            />
            <label>
              Description
              <DraftText multiline rows={4} value={world.description} onCommit={(description) => update({ description })} />
              <small className="muted">{building ? 'Anyone you share the world with can see this. Keep secrets in Private notes or a Private passage on a page.' : 'Players can see this. Keep secrets in GM notes or a GM-only passage on a page.'}</small>
            </label>
          </div>

          <WorldLook world={world} update={update} />
          <WorldsLookSetting world={world} update={update} />
          <section className="settings-arms" id="settings-arms">
            <h2>
              Coats of arms <Help topic="armsRules" />
            </h2>
            <div className="row wrap">
              <ArmsSettings world={world} />
            </div>
            <p className="muted small">How every coat of arms in this world is drawn, and whether the maker gives a herald’s advice. Arms are made on the page of a faction, a person, a place or a family: Edit, then “Make a coat of arms” under its picture.</p>
          </section>
          <p className="muted small settings-calendar-note">
            The calendar (months, weekdays, seasons and moons) is set up on {building ? 'the ' : ''}<Link to={`${worldPath(worldId)}/date?calendar=edit`}>{building ? 'Calendar' : 'Date and time'}</Link>.
          </p>
        </>
      )}

      {tab === 'sheets' && (
        <section id="settings-kinds" className="kinds-of-page">
          <p className="muted small">
            {building
              ? 'What a person or one of your own kinds is in this world: its sheet and its templates.'
              : 'What a person, a player character or one of your own kinds is in this world: its sheet, its conditions in a fight, and its templates.'}
          </p>
          <CustomTypes world={world} />
          <div id="settings-sheets">
            <SheetSetupEditor world={world} />
          </div>
          {/* Conditions are for a fight: a world with no game has none (the owner's 6a). */}
          {!building && (
            <div id="settings-conditions">
              <ConditionsEditor world={world} />
            </div>
          )}
          <div id="settings-templates">
            <Templates world={world} building={building} />
          </div>
        </section>
      )}

      {tab === 'advanced' && (
        <>
          <p className="muted small">
            Game tools and AI tools are switched on and off in <Link to={`${worldPath(worldId)}/settings?tab=features`}>Features</Link>.
          </p>
          {/* A one-shot is a game run again for another table: not offered in a world with no game (the owner's 6a),
              but one made a one-shot already keeps its reset here. */}
          {(!building || !!oneShotOf(world)) && <OneShotSettings world={world} />}
          <ErrorBoundary quiet fallback={<p className="muted small">Map pieces couldn’t be loaded. They need the internet the first time you open them on this device.</p>}>
            <Suspense fallback={null}>
              <WorldPacks world={world} />
            </Suspense>
          </ErrorBoundary>
        </>
      )}

      {tab === 'players' && (
        <>
          <CloudSettings world={world} />
          <CoarseWordsSetting world={world} update={update} />
        </>
      )}

      {tab === 'account' && <AccountSettings worldId={worldId} />}

      {tab === 'device' && (
        <>
          <p className="muted">These settings stay on this device: they aren’t synced or put in backups (except AI keys you choose to save to your account).</p>
          <div id="settings-device-space">
            <DeviceStorage worldId={worldId} />
          </div>
          <section id="settings-theme">
            <h2>
              Look, text size and help tips <Help topic="theme" />
            </h2>
            <DeviceLook world={world} />
            <TextSizePicker />
            <HelpTipsToggle />
          </section>
          <section id="settings-notes-keys">
            <h2>Notes and keys</h2>
            <NotesStayTick />
            {/* (the Lectern is for a game) */}
            {!building && <LecternKeysTick />}
            <p>
              <button className="small" onClick={showShortcuts}>
                <Ico as={Keyboard} /> Keyboard shortcuts
              </button>
            </p>
          </section>
          <InstallHere />
          <DiscordSettings worldId={worldId} />
          <AiSettingsSection />
        </>
      )}

      {tab === 'data' && (
        <>
          <section id="settings-backup">
            <h2>
              Backups <Help topic="backup" />
            </h2>
            <p>
              {backupStore.read(worldId, 'last')
                ? `Last backup from this device: ${ago(backupStore.read(worldId, 'last'))}.`
                : 'No backup downloaded from this device yet.'}
            </p>
            <p className="muted">
              A backup is a single file with the whole world in it, including uploaded files.
              {/* (the box is there only once the world has recordings: FRAME-18, FIRSTRUN-27) */}
              {recordings > 0 && ' Session recordings are left out unless you tick “Include session recordings” below (they stay on the device that made them).'} Keep one even if sync is on; “Import backup…” under Your worlds brings it in on any device.
            </p>
            <BackupButton worldId={worldId} onDone={() => backedUp((n) => n + 1)} />
            <DeviceStorage worldId={worldId} backupHere />
          </section>

          <OneFilePanel world={world} />

          {/* A kit file for a new world to start from (src/kit/): the owner's, in a world with a game. */}
          {!building && !world.shared && <MakeKitSection world={world} />}

          <div id="settings-import">
            <ImportPages worldId={worldId} system={world.system} />
          </div>

          <div id="settings-deleted">
            <RecentlyDeleted />
          </div>

          {world.example && (
            <section id="settings-example">
              <h2>
                Example world <Help topic={exampleOf(world) === 'meridew' ? 'settingWorld' : 'exampleWorld'} />
              </h2>
              <p className="muted">
                {exampleUpdated(world)
                  ? 'A newer version of the example world is available. Resetting gives you the new one.'
                  : 'Changed things while exploring? Reset puts the example world back the way it came.'}{' '}
                Your changes to it are lost, so make a backup first if you want to keep them.
              </p>
              <div className="row wrap">
                <BackupButton worldId={worldId} label="Back it up first" />
              </div>
              <button
                className="danger"
                onClick={async () => {
                  const cloud = world.cloud?.enabled ? ' Its cloud copy is deleted too, so players who joined it lose it.' : ''
                  if (
                    !(await sure({
                      title: 'Reset the example world?',
                      note: `Everything you changed in it is lost, and can’t be brought back.${cloud}`,
                      confirm: 'Reset the example world',
                      danger: true,
                    }))
                  )
                    return
                  try {
                    navigate(worldPath(await resetExampleWorld(worldId)))
                    toast('The example world is as it came.')
                  } catch (e) {
                    warnUntilClosed(`The example world couldn’t be reset. Your copy is unchanged. ${errorText('Try again in a moment.', e)}`)
                  }
                }}
              >
                Reset the example world
              </button>
            </section>
          )}

          <section id="settings-delete-world">
            <h2>Danger zone</h2>
            <DeleteWorldButton world={world} />
          </section>
        </>
      )}

      {tab === 'about' && <AboutSettings worldId={worldId} />}
    </>
  )

  // A laptop: the sections down the left, the open one beside them.
  if (wide)
    return (
      <div className="page more-screen settings-split">
        <SettingsList worldId={worldId} tab={screen.id} at={at} find={find} setFind={setFind} building={building} example={!!world.example} />
        <div className="settings-main" data-section={screen.id}>
          <header className="page-header">
            <div>{heading}</div>
          </header>
          {body}
        </div>
      </div>
    )

  return (
    <div className="page more-screen">
      <header className="page-header">
        <div>
          <p className="settings-crumb small">
            <Link to={`${worldPath(worldId)}/settings`}>‹ World settings</Link>
          </p>
          {heading}
        </div>
      </header>
      {body}
    </div>
  )
}

/**
 * The laptop's list of sections, grouped, with "Find a setting" at its top: what is typed narrows the
 * list to the sections that have it, and the settings that match are listed under it, each opening its
 * section at that setting (src/settingsIndex.ts).
 */
function SettingsList({ worldId, tab, at, find, setFind, building, example }: { worldId: string; tab: Tab; at: string | null; find: string; setFind: (q: string) => void; building: boolean; example: boolean }) {
  const w = worldPath(worldId)
  const shows = (id: Tab | 'calendar') => sectionMatches(id, find, { building, example })
  const item = (id: string, label: string, icon: PhosphorIcon, to: string, on: boolean, sub?: boolean) => (
    <li key={id}>
      <Link className={`settings-nav-item${on ? ' on' : ''}${sub ? ' sub' : ''}`} data-id={id} aria-current={on ? 'page' : undefined} to={to}>
        <Ico as={icon} size={sub ? '1em' : '1.15em'} />
        <span>{label}</span>
      </Link>
    </li>
  )
  const dataPart = tab === 'data' && (at === 'import' || at === 'deleted') ? at : undefined
  const rows = (group: (typeof SETTINGS_GROUPS)[number]['id']): ReactNode[] =>
    SCREENS.map((s) => sectionAs(s, building)).filter((s) => s.group === group && shows(s.id)).flatMap((s) => {
      const main = item(s.id, s.label, ICONS[s.id], `${w}/settings?tab=${s.id}`, tab === s.id && (s.id !== 'data' || !dataPart))
      if (s.id === 'world' && shows('calendar')) return [main, item('calendar', 'Calendar', CalendarBlank, `${w}/date?calendar=edit`, false)]
      if (s.id === 'data')
        return [
          main,
          item('import', 'Import', FileArrowUp, `${w}/settings?tab=data&at=import`, dataPart === 'import', true),
          item('deleted', 'Recently deleted', Trash, `${w}/settings?tab=data&at=deleted`, dataPart === 'deleted', true),
        ]
      return [main]
    })
  return (
    <nav className="settings-nav" aria-label="World settings">
      <p className="settings-nav-title">
        World settings <Help topic="settings" />
      </p>
      <FindSetting find={find} setFind={setFind} />
      {SETTINGS_GROUPS.map((g) => {
        const list = rows(g.id)
        if (!list.length) return null
        return (
          <div key={g.id} className="settings-nav-group">
            {g.label && <p className="settings-nav-heading">{g.label}</p>}
            <ul>{list}</ul>
          </div>
        )
      })}
      <SettingsFound worldId={worldId} find={find} building={building} example={example} />
    </nav>
  )
}

/** “Find a setting”: over the laptop's list of sections and over a phone's cards. */
function FindSetting({ find, setFind }: { find: string; setFind: (q: string) => void }) {
  return (
    <div className="settings-find">
      <Ico as={MagnifyingGlass} />
      <input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find a setting" aria-label="Find a setting" />
      <Help topic="findSetting" keep />
    </div>
  )
}

/** The settings that match what was typed, each opening its section at that setting. */
function SettingsFound({ worldId, find, building, example }: { worldId: string; find: string; building: boolean; example: boolean }) {
  if (!find.trim()) return null
  const found = findSettings(find, { building, example })
  const section = (id?: Tab) => SCREENS.map((s) => sectionAs(s, building)).find((s) => s.id === id)?.label ?? 'Date and time'
  return (
    <div className="settings-found">
      <p className="settings-nav-heading">Settings that match</p>
      {found.length ? (
        <ul>
          {found.map((e) => (
            <li key={e.id}>
              <Link className="settings-nav-item found" data-id={e.id} to={`${worldPath(worldId)}/${e.to}`}>
                <span>
                  {e.label}
                  <small>{e.where ?? section(e.tab)}</small>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted small">Nothing matches “{find.trim()}”.</p>
      )}
    </div>
  )
}

/** One line under each card: how that part stands now. */
function nowLine(id: Tab, world: World, email: string | undefined, building: boolean): string {
  switch (id) {
    case 'features':
      return `Game tools ${building ? 'off' : 'on'} · AI tools ${aiHidden(world) ? 'off' : 'on'}`
    case 'world':
      return `${world.name} · ${world.system}`
    case 'sheets': {
      const n = world.customTypes?.length ?? 0
      return n ? `${n} kind${n === 1 ? '' : 's'} of page of your own` : 'The usual kinds of page'
    }
    case 'players':
      return world.cloud?.enabled ? 'Cloud sync on' : 'Cloud sync off'
    case 'account':
      return email ? `Signed in as ${email}` : 'Not signed in'
    case 'device':
      return readHelpTips() ? 'Help tips on' : 'Help tips off'
    case 'data': {
      const last = backupStore.read(world.id, 'last')
      return last ? `Last backup ${ago(last)}` : 'No backup from this device yet'
    }
    case 'advanced':
      return oneShotOf(world) ? 'Run as a one-shot' : 'Not a one-shot'
    case 'about':
      return 'Privacy, terms and getting started'
  }
}

/**
 * The world's name. It saves as it is typed, as the other boxes do, but never as nothing: emptied, the
 * world keeps the name it had when the box was entered, and the line under it says so (FRAME-37).
 */
function WorldName({ world, update }: { world: World; update: (patch: Partial<World>) => unknown }) {
  const [before, setBefore] = useState(world.name)
  const [empty, setEmpty] = useState(false)
  return (
    <>
      <label onFocus={() => setBefore(world.name)} onBlur={() => setEmpty(false)}>
        Name
        <DraftText
          value={world.name}
          onCommit={(name) => {
            const none = !name.trim()
            setEmpty(none)
            return update({ name: none ? before : name })
          }}
        />
      </label>
      {empty && (
        <small className="muted" role="status">
          {before.trim() ? `A world needs a name: it stays “${before.trim()}” until you type another.` : 'A world needs a name.'}
        </small>
      )}
    </>
  )
}

function CustomTypes({ world }: { world: World }) {
  const types = world.customTypes ?? []
  const [draft, setDraft] = useState<Omit<CustomType, 'id'>>({ one: '', many: '', icon: '📄' })
  // Two kinds with one name can't be told apart in a list or a menu (FRAME-44): it says so, and keeps neither.
  const [taken, setTaken] = useState<{ name: string; at: string; n: number }>()
  const has = (name: string, but?: string) => {
    const n = sameLetters(name.trim())
    const own = types.find((c) => c.id !== but && [c.one, c.many].some((x) => sameLetters(x) === n))
    const t = own ? undefined : ENTITY_TYPES.find((x) => x !== 'custom' && [kindLabel(x, world.id).one, kindLabel(x, world.id).many].some((l) => sameLetters(l) === n))
    return own?.one ?? (t && kindLabel(t, world.id).one)
  }
  const counts =
    useLiveQuery(
      () =>
        db.entities
          .where({ worldId: world.id })
          .filter((e) => e.type === 'custom')
          .toArray(),
      [world.id],
    ) ?? []
  // From the kinds saved now, so a name typed in one box and then another are both kept.
  const set = (next: (now: CustomType[]) => CustomType[]) =>
    db.worlds
      .where('id')
      .equals(world.id)
      .modify((w) => {
        w.customTypes = next(w.customTypes ?? [])
        w.updatedAt = Date.now()
      })
  return (
    <div>
      <h3>
        <Ico as={PuzzlePiece} /> Kinds of page <Help topic="customTypes" />
      </h3>
      {types.length > 0 && (
        <ul className="custom-types">
          {types.map((c, i) => {
            // Pages of the kind, never its templates (PAGES-18: a new Family kind said “1 page”); a template still keeps the kind.
            const all = counts.filter((e) => e.customType === c.id)
            const n = all.filter((e) => !e.template).length
            const change = (patch: Partial<CustomType>) => set((now) => now.map((x) => (x.id === c.id ? { ...x, ...patch } : x)))
            return (
              <li key={c.id} className="row">
                <DraftText className="icon-input" value={c.icon} onCommit={(icon) => change({ icon })} aria-label="Icon" />
                <DraftText
                  key={taken?.at === c.id ? taken.n : 'one'}
                  value={c.one}
                  onCommit={(one) => {
                    const same = has(one, c.id)
                    setTaken(same ? { name: same, at: c.id, n: Date.now() } : undefined)
                    if (!same) void change({ one })
                  }}
                  aria-label="Name for one"
                />
                <DraftText value={c.many} onCommit={(many) => change({ many })} aria-label="Name for several" />
                <Link className="small" to={`${typePath(world.id, 'custom', c.id)}`}>
                  {n} page{n === 1 ? '' : 's'}
                </Link>
                <button
                  className="ghost small"
                  title={n ? 'Move or delete its pages first' : all.length ? 'Delete its template first' : 'Remove this kind'}
                  aria-label={`Remove the kind ${c.many}`}
                  disabled={all.length > 0}
                  onClick={async () => {
                    await set((now) => now.filter((x) => x.id !== c.id))
                    toast(`Kind of page “${c.many}” removed`, () =>
                      db.worlds
                        .where('id')
                        .equals(world.id)
                        .modify((w) => {
                          const now = w.customTypes ?? []
                          if (now.some((x) => x.id === c.id)) return
                          w.customTypes = [...now.slice(0, i), c, ...now.slice(i)]
                          w.updatedAt = Date.now()
                        }),
                    )
                  }}
                >
                  ×
                </button>
              </li>
            )
          })}
        </ul>
      )}
      <form
        className="row wrap kind-add"
        onSubmit={(e) => {
          e.preventDefault()
          const one = draft.one.trim()
          if (!one) return
          const same = has(one)
          setTaken(same ? { name: same, at: 'new', n: Date.now() } : undefined)
          if (same) return
          const made = { id: newId(), one, many: draft.many.trim() || `${one}s`, icon: draft.icon.trim() || '📄' }
          void set((now) => [...now, made])
          setDraft({ one: '', many: '', icon: '📄' })
        }}
      >
        <input className="icon-input" value={draft.icon} onChange={(e) => setDraft({ ...draft, icon: e.target.value })} aria-label="Icon" />
        <input value={draft.one} onChange={(e) => (setDraft({ ...draft, one: e.target.value }), setTaken(undefined))} placeholder="Name, e.g. Ship" />
        <input
          value={draft.many}
          onChange={(e) => setDraft({ ...draft, many: e.target.value })}
          placeholder={draft.one ? `${draft.one}s` : 'Plural, e.g. Ships'}
        />
        <button disabled={!draft.one.trim()}>+ New kind</button>
      </form>
      {taken && (
        <p className="error" role="alert">
          You already have {taken.name}.{taken.at === 'new' ? ' Give this kind another name.' : ' The kind keeps the name it had.'}
        </p>
      )}
      {(!beastKind(world) || !familyKind(world)) && (
        <p className="row wrap small ready-kinds">
          <span className="muted">Or a ready-made one:</span>
          <BeastKindButton world={world} quiet />
          <FamilyKindButton world={world} quiet />
        </p>
      )}
    </div>
  )
}

function Templates({ world, building }: { world: World; building: boolean }) {
  const templates = useTemplates(world.id)
  // A world with no game has no quests: it starts from the person and the town (the owner's 6a).
  const starters = (worldId: string) => starterTemplates(worldId).filter((t) => !building || t.type !== 'quest')
  return (
    <div>
      <h3>
        <Ico as={Blueprint} /> Templates <Help topic="templates" />
      </h3>
      {templates.length === 0 ? (
        <>
          <p className="muted">No templates yet. Open any page, edit it, and choose “Save as template”. Or start from {building ? 'two' : 'three'} ready-made ones:</p>
          <p className="row wrap">
            <button onClick={() => db.entities.bulkAdd(starters(world.id))}>{building ? 'Add a person and a town' : 'Add a person, a town and a quest'}</button>
            <Help topic="starterTemplates" />
          </p>
        </>
      ) : (
        <ul className="entity-list">
          {templates.map((t) => (
            <li key={t.id}>
              <Link to={`${pagePath(world.id, t.id)}`}>
                <PageIcon page={t} world={world} /> {t.name}
              </Link>{' '}
              <span className="muted small">· for new {lowerKind(typeLabel(t, world).many)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** The world's cover picture and colour, shown on Home and on its book on the shelf of worlds. */
function WorldLook({ world, update }: { world: World; update: (patch: Partial<World>) => void }) {
  const building = useBuilding(world)
  const pictures = useLiveQuery(() => db.assets.where({ worldId: world.id }).filter((a) => a.mime.startsWith('image/') && !isLiftPicture(a)).toArray(), [world.id]) ?? []
  // The cover is for everyone: players get the picture while it's the cover (the server adds it),
  // and stop getting it if you pick another, unless it's marked for players in Files.
  const choose = (id: string | undefined) => update({ coverId: id })
  // The pictures to pick from stay folded: the cover in use and one button to change it.
  const [picking, setPicking] = useState(false)
  const current = pictures.find((a) => a.id === world.coverId)
  return (
    <section className="world-look" id="settings-cover">
      <h2>
        Cover and colour <Help topic="worldLook" />
      </h2>
      <div className="row wrap swatches world-colors" role="radiogroup" aria-label="World colour">
        {WORLD_COLORS.map((c) => (
          <button
            key={c.value}
            type="button"
            role="radio"
            aria-checked={worldColor(world) === c.value}
            className={`swatch ${worldColor(world) === c.value ? 'on' : ''}`}
            style={{ background: c.value }}
            title={c.name}
            onClick={() => update({ color: c.value })}
          />
        ))}
      </div>
      <p className="muted small">Cover picture ({building ? 'readers of your wiki see it too' : 'players see it too'}):</p>
      <div className="row wrap cover-now">
        {current ? <CoverThumb asset={current} on onPick={() => setPicking(!picking)} /> : <span className="show-thumb no-cover on">None</span>}
        <button type="button" aria-expanded={picking} onClick={() => setPicking(!picking)}>
          {picking ? 'Done' : 'Change picture…'}
        </button>
      </div>
      {picking && (
        <div className="show-thumbs cover-thumbs">
          <button type="button" className={`show-thumb no-cover ${world.coverId ? '' : 'on'}`} onClick={() => choose(undefined)}>
            None
          </button>
          {pictures.map((a) => (
            <CoverThumb key={a.id} asset={a} on={world.coverId === a.id} onPick={() => choose(a.id)} />
          ))}
          <label className="button">
            Upload…
            <input
              type="file"
              accept="image/*"
              className="sr-only"
              onChange={async (e) => {
                const f = e.target.files?.[0]
                if (!f) return
                try {
                  choose(await saveFileAsAsset(world.id, f, f.name, ['cover']))
                } catch (err) {
                  saveFailed(`“${f.name}”`, err)
                }
              }}
            />
          </label>
        </div>
      )}
    </section>
  )
}

function CoverThumb({ asset, on, onPick }: { asset: Asset; on: boolean; onPick: () => void }) {
  const url = useBlobUrl(asset)
  return (
    <button type="button" className={`show-thumb ${on ? 'on' : ''}`} aria-pressed={on} title={asset.name} onClick={onPick}>
      {url && <img src={url} alt={asset.name} />}
    </button>
  )
}
