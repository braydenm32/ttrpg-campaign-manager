import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type KeyboardEvent, type ReactNode } from 'react'
import { useScreenOpen } from './screenSeen'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, ArrowsOutSimple, Check, CornersOut, Eye, EyeSlash, FloppyDisk, Monitor, X } from '@phosphor-icons/react'
import { db, newId, type ScreenLayout, type ScreenPiece, type Spot, type TableScreen, type World } from './db'
import { useAssetUrl, useVisibleEntities } from './hooks'
import { ForcePlayerView } from './viewMode'
import { schedule } from './cloud/sync'
import { useRecordingOnThisDevice, useTable, gmIdOf } from './cloud/table'
import { ScreenClock } from './gameClock'
import { JourneyLine, TimerList } from './atTheTable'
import { ScreenRolls, ScreenTable, ScreenTurns, useScreenInfo, type ScreenInfo } from './screenTable'
import { BeingRecorded, closeCurtain, heldInWords, openCurtain, ShowingView, SpreadView, useSpreadItems } from './showing'
import { formatDate } from './calendar'
import { SceneBackdrop, sceneArtOf } from './sceneArt'
import { SpeakerCard } from './speaking'
import { partyOf } from './sessions'
import { HP_KEY } from './players/sheetGlance'
import { Help } from './help'
import { forDevice } from './onPhone'
import { useBuilding } from './building'
import { Ico } from './icons'
import { Logo } from './logo'
import { toast } from './undo'
import { worldPath } from './paths'
import './tvScreen.css'
import { firstName } from './firstName'

/**
 * The table screen (the TV at the table, or a player's own laptop) and the GM's control of it.
 *
 * It's made of pieces: what the GM shows, the turn order, timers, the in-game clock, and (switched
 * on by the GM) a title line, the party, the date and weather, and the dice the table shares. Each
 * can be switched on or off. Left alone the screen lays itself out; once the GM arranges the pieces
 * by hand on the live copy at the Lectern, each sits where it was put, on a 16:9 screen, and the
 * arrangement can be saved as a layout and put up again with one tap (or by a scene card).
 *
 * The curtain covers it all with the title card while the GM sets up; what the GM shows meanwhile
 * waits behind it (src/showing.tsx, gmScreen.held), and so do the fight and the timers on phones.
 *
 * Arranging is the GM's own until "Use this layout": the pieces, switches and layouts picked meanwhile
 * are a draft in memory on this screen (`draft` in TvControls), drawn on the copy as the screen would
 * look with the curtain open and what waits behind it up (`behindCurtain`), and nothing reaches
 * World.screen, players or the TV before then. With the curtain down the layout then waits with it.
 *
 * World.screen holds the switches, spots and curtain: players get it (only switches and numbers), so
 * their own table screens look the same. The saved layouts' names stay in gmScreen.
 */

export const SCREEN_PIECES: { id: ScreenPiece; label: string; on: boolean; spot: Spot; hint: string }[] = [
  { id: 'show', label: 'What you show', on: true, spot: { x: 2, y: 12, w: 70, h: 72 }, hint: 'pictures, pages, maps and spreads' },
  { id: 'turns', label: 'Turn order', on: true, spot: { x: 74, y: 26, w: 24, h: 42 }, hint: 'once a fight starts' },
  { id: 'timers', label: 'Timers', on: true, spot: { x: 74, y: 70, w: 24, h: 13 }, hint: 'ones you haven’t hidden' },
  { id: 'clock', label: 'Time of day', on: true, spot: { x: 74, y: 2, w: 24, h: 22 }, hint: 'when you show it from its panel' },
  { id: 'title', label: 'Title', on: false, spot: { x: 2, y: 2, w: 40, h: 8 }, hint: 'the session and scene, as players may know them' },
  { id: 'weather', label: 'Date and weather', on: false, spot: { x: 43, y: 2, w: 29, h: 8 }, hint: 'today in the world' },
  { id: 'party', label: 'The party', on: false, spot: { x: 2, y: 86, w: 70, h: 12 }, hint: 'faces and names' },
  { id: 'dice', label: 'Dice', on: false, spot: { x: 74, y: 85, w: 24, h: 13 }, hint: 'rolls the table shares, never secret ones' },
]

const PIECE = new Map(SCREEN_PIECES.map((p) => [p.id, p]))

/** Whether a piece is on the table screen. */
export const pieceOn = (screen: TableScreen | undefined, id: ScreenPiece) => screen?.on?.[id] ?? PIECE.get(id)!.on

/** The GM arranged the pieces by hand (else the screen lays itself out). */
export const isArranged = (screen: TableScreen | undefined) => !!screen?.spots && Object.keys(screen.spots).length > 0

/** Only what a layout is made of (not the curtain), every key there even when unset, so spread over a screen it takes off what the layout hasn't. */
const layoutOf = (s: TableScreen): TableScreen => ({ on: s.on, partyHp: s.partyHp, spots: s.spots, layoutId: s.layoutId })

const sameLayout = (a: TableScreen, b: TableScreen) => JSON.stringify(layoutOf(a)) === JSON.stringify(layoutOf(b))

/**
 * The world as the table screen will look with this layout and the curtain open: what waits behind
 * the curtain up, as openCurtain puts it up. Only for the GM's copy while arranging; never saved.
 * (A page waiting to be revealed isn't revealed yet, so the copy draws it as players would now.)
 */
function behindCurtain(world: World, layout: TableScreen): World {
  const screen: TableScreen = { ...world.screen, ...layoutOf(layout), curtain: undefined }
  const h = world.screen?.curtain ? world.gmScreen?.held : undefined
  if (!h) return { ...world, screen }
  return {
    ...world,
    screen,
    ...(h.showing || h.spread ? { showing: h.showing ?? null, spread: h.spread ?? null } : {}),
    ...(h.sceneArt !== undefined ? { sceneArt: h.sceneArt } : {}),
    handouts: [...h.handouts, ...(world.handouts ?? []).filter((x) => !h.handouts.some((y) => y.id === x.id))],
  }
}

/** Changes how the table screen is laid out (and tells players' table screens soon after). */
export async function editScreen(worldId: string, fn: (s: TableScreen) => TableScreen) {
  await db.worlds
    .where('id')
    .equals(worldId)
    .modify((w) => void (w.screen = fn(w.screen ?? {})))
  schedule(200)
}

/** Puts a saved layout up on the table screen. */
export async function putUpLayout(worldId: string, layout: ScreenLayout) {
  await editScreen(worldId, (s) => ({ ...s, on: layout.on, partyHp: layout.partyHp, spots: layout.spots, layoutId: layout.id }))
}

/** The GM's saved layouts. */
export const layoutsOf = (world: Pick<World, 'gmScreen'> | undefined) => world?.gmScreen?.screenLayouts ?? []

async function editLayouts(worldId: string, fn: (l: ScreenLayout[]) => ScreenLayout[]) {
  await db.worlds
    .where('id')
    .equals(worldId)
    .modify((w) => {
      w.gmScreen = { pages: [], rolls: [], ...w.gmScreen, screenLayouts: fn(w.gmScreen?.screenLayouts ?? []) }
    })
}

// ——— The screen itself ———

/**
 * The way back from the table screen in the desktop and phone apps, where it opens in the app's own
 * window (a web view has no tabs or back button: src/appShell.ts). It shows for a few seconds when the
 * screen opens, is touched or the mouse moves, so it never sits over what the table is looking at;
 * Escape does the same. In a browser the screen has a tab of its own and needs none of this.
 */
export function LeaveTableScreen({ worldId }: { worldId: string }) {
  const navigate = useNavigate()
  const [shown, setShown] = useState(true)
  useEffect(() => {
    let hide: ReturnType<typeof setTimeout>
    const show = () => {
      setShown(true)
      clearTimeout(hide)
      hide = setTimeout(() => setShown(false), 4000)
    }
    const key = (e: globalThis.KeyboardEvent) => (e.key === 'Escape' ? navigate(worldPath(worldId)) : show())
    show()
    window.addEventListener('pointermove', show)
    window.addEventListener('pointerdown', show)
    window.addEventListener('keydown', key)
    return () => {
      clearTimeout(hide)
      window.removeEventListener('pointermove', show)
      window.removeEventListener('pointerdown', show)
      window.removeEventListener('keydown', key)
    }
  }, [navigate, worldId])
  return (
    <button type="button" className={`leave-table-screen ${shown ? '' : 'away'}`} onClick={() => navigate(worldPath(worldId))}>
      <Ico as={ArrowLeft} /> Leave the table screen
    </button>
  )
}

/** The table screen: a full window of only what players may see. `copy`: the GM's small live copy at the Lectern. */
export function PlayersScreen({ world, copy }: { world: World; copy?: boolean }) {
  const info = useScreenInfo(world)
  // (what the GM's app reads to know that somebody can see this: SESSION-28)
  useScreenOpen(copy ? undefined : world.id)
  const showing = world.showing
  const entities = useVisibleEntities(world.id)
  const screen = world.screen
  const on = (p: ScreenPiece) => pieceOn(screen, p)
  // Everyone at the table may see it (a player can open it on their own laptop and cast it), so a page or passage for one player stays off it.
  const items = useSpreadItems(world, true)
  // A page hidden again since it was shown keeps its name to itself too, and so does one revealed to this player alone.
  const hiddenPage = showing?.kind === 'page' && !entities.some((e) => e.id === showing.entityId && e.visibility === 'players' && !e.secretForYou)
  // The table is told while the GM's app records the session: this device's own (the GM's windows don't say it), or, on a player's device, what the GM's app says.
  const here = useRecordingOnThisDevice(world.id)
  const { recording: heard } = useTable(world.shared?.memberOf)
  const recording = here || (!!world.shared?.memberOf && heard)
  // Keep the screen awake while it's up, where the browser allows it (not the GM's copy of it).
  useEffect(() => {
    if (copy) return
    let lock: { release: () => Promise<void> } | undefined
    const nav = navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } }
    nav.wakeLock?.request('screen').then((l) => (lock = l), () => {})
    return () => void lock?.release()
  }, [copy])

  // What's shown, faded in each time it changes.
  const shown = items.length ? (
    <div className="screen-show" key={world.spread?.id}>
      {world.spread?.title && <h1>{world.spread.title}</h1>}
      <SpreadView items={items} worldId={world.id} big shared />
    </div>
  ) : showing ? (
    <div className="screen-show" key={showing.id}>
      {!hiddenPage && <h1>{showing.title}</h1>}
      <ShowingView showing={showing} worldId={world.id} big fixed shared />
    </div>
  ) : null

  const art = !!sceneArtOf(world)
  // Who's speaking, low across the screen over everything else (as players may know them).
  const speaker = info.speaker ? <SpeakerCard speaker={info.speaker} worldId={world.id} memberOf={world.shared?.memberOf} big /> : null

  if (screen?.curtain)
    return (
      <div className="players-screen world-bare curtain">
        {recording && <BeingRecorded />}
        <TitleCard world={world} info={info} />
      </div>
    )

  if (isArranged(screen)) {
    const spots = screen!.spots!
    const body = (p: ScreenPiece): ReactNode => {
      switch (p) {
        case 'show':
          // Scene art up and nothing shown: the art is the screen.
          return shown ?? (!art && (!world.gameTime || !on('clock')) ? <TitleCard world={world} info={info} small /> : null)
        case 'turns':
          return info.combat ? <div className="screen-box"><ScreenTurns combat={info.combat} /></div> : null
        case 'timers':
          return info.timers ? <div className="screen-box"><TimerList timers={info.timers} /></div> : null
        case 'clock':
          return <ScreenClock world={world} alone={false} piece />
        case 'title':
          return <ScreenTitle info={info} />
        case 'weather':
          return <ScreenWeather world={world} info={info} />
        case 'party':
          return <ScreenParty world={world} info={info} hp={!!screen?.partyHp} />
        case 'dice':
          return info.rolls.length ? <div className="screen-box"><ScreenRolls rolls={info.rolls} /></div> : null
      }
    }
    return (
      <div className="players-screen world-bare arranged">
        <SceneBackdrop world={world} />
        {recording && <BeingRecorded />}
        {speaker}
        <div className="tv-stage">
          {SCREEN_PIECES.filter((p) => on(p.id) && spots[p.id]).map((p) => {
            const s = spots[p.id]!
            return (
              <div key={p.id} className={`tv-piece piece-${p.id}`} style={{ left: `${s.x}%`, top: `${s.y}%`, width: `${s.w}%`, height: `${s.h}%` }}>
                {body(p.id)}
              </div>
            )
          })}
        </div>
      </div>
    )
  }

  // Left to lay itself out: as it always was, with the new pieces where they fit.
  const clock = on('clock') && !!world.gameTime
  // The in-game clock fills the screen when asked to, or when it's the only thing up.
  const clockOnly = clock && (world.gameTime!.place === 'full' || !shown)
  const top = on('title') || on('weather') || !!info.journey
  // Turn order and the timers players may see sit beside what's shown, or in the middle when nothing else is up.
  // (someone speaking counts: in the middle the list lay over their name, MAPSPLAY-6)
  const nothingElse = !shown && !clock && !top && !on('party') && !info.speaker
  return (
    <div className={`players-screen world-bare ${items.length ? 'with-spread' : ''}`}>
      <SceneBackdrop world={world} />
      {recording && <BeingRecorded />}
      {speaker}
      <ScreenTable info={info} alone={nothingElse} turns={on('turns')} timers={on('timers')} dice={on('dice')} />
      {/* The in-game clock: in a corner over what's shown, or the whole screen when nothing else is up. */}
      {clock && <ScreenClock world={world} alone={clockOnly} />}
      {top && (
        <div className="screen-top">
          {on('title') && <ScreenTitle info={info} />}
          {(on('weather') || info.journey) && <ScreenWeather world={world} info={info} only={!on('weather')} />}
        </div>
      )}
      {clockOnly ? null : (shown ?? (art ? null : <TitleCard world={world} info={info} waiting />))}
      {on('party') && <ScreenParty world={world} info={info} hp={!!screen?.partyHp} />}
    </div>
  )
}

/** "Session 7: The Drowned Bell", as players may know it. */
const sessionLine = (s: ScreenInfo['session']) => (!s ? '' : /^session \d+$/i.test(s.title.trim()) || !s.title.trim() ? `Session ${s.number}` : `Session ${s.number}: ${s.title}`)

/**
 * The title card, when nothing is on screen or the curtain is down: the world's cover, its name,
 * and the campaign and session as players may know them (a GM-only session is just "Session 12").
 */
/** `waiting`: nothing is up (not the curtain), so it says what will appear. */
function TitleCard({ world, info, small, waiting }: { world: World; info: ScreenInfo; small?: boolean; waiting?: boolean }) {
  const cover = useAssetUrl(world.coverId)
  const building = useBuilding(world)
  return (
    <div className={`players-screen-idle title-card ${small ? 'small' : ''}`} role="status">
      {cover ? <img className="title-cover" src={cover} alt="" /> : <Logo />}
      <h1>{world.name}</h1>
      {info.campaign && <p className="title-campaign">{info.campaign}</p>}
      {info.session && <p className="title-session">{sessionLine(info.session)}</p>}
      {info.scene && <p className="muted">{info.scene.name}</p>}
      {waiting && !info.speaker && <p className="muted">Nothing on screen yet. {building ? 'What you show appears here.' : 'What your GM shows the table appears here.'}</p>}
    </div>
  )
}

/** The title line: the session and the scene. */
function ScreenTitle({ info }: { info: ScreenInfo }) {
  if (!info.session) return null
  return (
    <div className="screen-title">
      <span>{sessionLine(info.session)}</span>
      {info.scene && <span className="muted">{info.scene.name}</span>}
    </div>
  )
}

/** Today in the world and its weather, as players see them in Date and time. */
/** With the journey under it when the GM shows how it's going (`only`: the journey without the date). */
function ScreenWeather({ world, info, only }: { world: World; info: ScreenInfo; only?: boolean }) {
  const today = !only && world.calendar?.today ? formatDate(world.calendar, world.calendar.today) : ''
  const weather = only ? '' : world.weather?.text?.trim()
  if (!today && !weather && !info.journey) return null
  return (
    <div className="screen-weather">
      {today && <span>{today}</span>}
      {weather && <span className="muted">{weather}</span>}
      {info.journey && <JourneyLine journey={info.journey} big />}
    </div>
  )
}

/** The party: faces and first names (and hit points from their sheets, only if the GM ticked it). */
function ScreenParty({ world, info, hp }: { world: World; info: ScreenInfo; hp: boolean }) {
  const entities = useVisibleEntities(world.id)
  // Pages everyone may see: not one revealed to this player alone.
  const forAll = entities.filter((e) => e.visibility === 'players' && !e.secretForYou)
  const campaignId = info.session?.campaignId
  const party = partyOf(forAll, campaignId ? forAll.find((e) => e.campaignId && gmIdOf(e.campaignId) === campaignId)?.campaignId : undefined, { activeOnly: true })
  if (!party.length) return null
  return (
    <ul className="screen-party">
      {party.map((e) => {
        const points = hp ? e.fields.find((f) => !f.gm && HP_KEY.test(f.key.trim()) && f.value.trim())?.value : undefined
        return (
          <li key={e.id}>
            <Face imageId={e.imageId} name={e.name} />
            <span>{firstName(e.name)}</span>
            {points && <span className="screen-party-hp">{points}</span>}
          </li>
        )
      })}
    </ul>
  )
}

function Face({ imageId, name }: { imageId?: string; name: string }) {
  const url = useAssetUrl(imageId)
  return url ? <img className="screen-face" src={url} alt="" /> : <span className="screen-face initials">{name.trim().charAt(0).toUpperCase()}</span>
}

// ——— The GM's control of it, at the top of the Lectern's Show players panel ———

/** Where the copy is drawn before it's scaled down: a laptop-sized TV. */
const COPY_W = 1280
const COPY_H = 720
const COPY_KEY = 'tv.copy.open'
const MIN = 6
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))
const round = (n: number) => Math.round(n * 2) / 2

function copyOpenAtFirst() {
  try {
    const v = localStorage.getItem(COPY_KEY)
    if (v) return v === '1'
  } catch {
    // Storage blocked: decide by the screen.
  }
  // A phone runs a second copy of everything for it, so there it waits for a tap.
  return typeof window !== 'undefined' && window.matchMedia('(min-width: 900px)').matches
}

/**
 * The live copy of the table screen, the curtain, the switches and the saved layouts: one place to
 * see and steer the TV. Drag and resize pieces on the copy with Arrange. `show` (Show players'
 * “Show something…” and what's up) sits right under the curtain, and the set-up (layouts, what's on
 * the TV) folds under one line, the owner's 15b; the curtain and the copy stay unfolded.
 */
export function TvControls({ world, show }: { world: World; show?: ReactNode }) {
  const [open, setOpenState] = useState(copyOpenAtFirst)
  // The set-up, folded until it's wanted (Arrange opens it: its layouts go with arranging).
  const [setUp, setSetUp] = useState(false)
  // While arranging: the layout being made, on this screen only. Nothing reaches players until "Use this layout".
  const [draft, setDraft] = useState<TableScreen>()
  const arranging = !!draft
  const [naming, setNaming] = useState<string>()
  const live = world.screen ?? {}
  // What the buttons and boxes below show: the draft while arranging, else the table screen as it is.
  const screen: TableScreen = draft ? { ...draft, curtain: live.curtain } : live
  const arranged = isArranged(screen)
  // A change to the pieces: into the draft while arranging, else straight onto the table screen.
  const change = (fn: (s: TableScreen) => TableScreen) => (draft ? setDraft((d) => d && layoutOf(fn(d))) : editScreen(world.id, fn))
  const layouts = layoutsOf(world)
  const held = heldInWords(world)
  const setOpen = (v: boolean) => {
    setOpenState(v)
    try {
      localStorage.setItem(COPY_KEY, v ? '1' : '0')
    } catch {
      // Not remembered this time.
    }
  }
  const arrange = () => {
    setOpen(true)
    setSetUp(true)
    // From the screen laying itself out: every piece starts where the screen would put it.
    setDraft(layoutOf(isArranged(live) ? live : { ...live, spots: Object.fromEntries(SCREEN_PIECES.map((p) => [p.id, p.spot])), layoutId: undefined }))
  }
  // Puts the draft up (or, with the curtain down, gets it ready behind it), with Undo.
  const putUp = async () => {
    if (!draft) return
    const before = layoutOf(live)
    setDraft(undefined)
    if (sameLayout(before, draft)) return
    await editScreen(world.id, (s) => ({ ...s, ...layoutOf(draft) }))
    const undo = () => editScreen(world.id, (s) => ({ ...s, ...layoutOf(before) }))
    if ((await db.worlds.get(world.id))?.screen?.curtain) toast('The new layout is ready behind the curtain. Players see it when you open the curtain.', undo)
    else toast('The table screen has the new layout.', undo)
  }
  const curtain = async () => {
    if (live.curtain) {
      await openCurtain(world.id)
      return toast(held ? `The curtain is open: “${held}” is up.` : 'The curtain is open.')
    }
    await closeCurtain(world.id)
    toast('The curtain is down: the table screen shows the title card. What you show now waits behind it.', () => openCurtain(world.id))
  }
  const saveLayout = async (name: string) => {
    const layout: ScreenLayout = { id: newId(), name, on: screen.on, partyHp: screen.partyHp, spots: screen.spots }
    await editLayouts(world.id, (l) => [...l, layout])
    await change((s) => ({ ...s, layoutId: layout.id }))
    setNaming(undefined)
    toast(arranging ? `Saved as “${name}”. Players see it when you press “Use this layout”, or tap it any time to put it up.` : `Saved as “${name}”. Tap it to put this layout up again.`)
  }
  // A saved layout: into the draft while arranging, else straight up.
  const pickLayout = (l: ScreenLayout) => (draft ? setDraft(layoutOf({ on: l.on, partyHp: l.partyHp, spots: l.spots, layoutId: l.id })) : putUpLayout(world.id, l))
  const removeLayout = async (layout: ScreenLayout) => {
    await editLayouts(world.id, (l) => l.filter((x) => x.id !== layout.id))
    toast(`“${layout.name}” is deleted.`, () => editLayouts(world.id, (l) => [...l, layout]))
  }
  const auto = () => editScreen(world.id, (s) => ({ ...s, spots: undefined, layoutId: undefined }))
  const behind = live.curtain && !!heldInWords(world)

  return (
    <div className="tv-controls">
      <div className="tv-head">
        <span className="tv-label">
          Table screen <Help topic="tvScreen" keep />
        </span>
      </div>
      <div className="tv-buttons">
        {/* Arranging behind the curtain, it can't be opened from here by a slip: Use this layout or Cancel first. */}
        {!(arranging && live.curtain) && (
          <button type="button" className={`tv-curtain-button ${live.curtain ? 'primary' : ''}`} onClick={curtain} aria-pressed={!!live.curtain} title={live.curtain ? 'Open the curtain: what waited behind it goes up' : 'Cover the table screen with the title card while you set up. What you show waits behind it.'}>
            <Ico as={live.curtain ? Eye : EyeSlash} /> {live.curtain ? 'Open the curtain' : 'Curtain'}
          </button>
        )}
        {!arranging && (
          <button type="button" className={open ? 'on' : ''} onClick={() => setOpen(!open)} aria-pressed={open} title={forDevice(open ? 'Click to put away the small copy of the table screen' : 'Click for a small copy of the table screen, as it looks right now')}>
            <Ico as={Monitor} /> Peek
          </button>
        )}
        {arranging ? (
          <>
            <button type="button" className="primary" onClick={putUp} title={live.curtain ? 'Keep this layout: it goes up when you open the curtain' : 'Put this layout up on the table screen and players’ own'}>
              <Ico as={Check} /> Use this layout
            </button>
            <button type="button" className="ghost" onClick={() => setDraft(undefined)} title="Leave the table screen as it is">
              Cancel
            </button>
          </>
        ) : (
          <button type="button" onClick={arrange} title="Drag and resize the pieces of the table screen on its copy. Only you see it until you press “Use this layout”.">
            <Ico as={CornersOut} /> Arrange
          </button>
        )}
      </div>
      {live.curtain && !arranging && (
        <p className="small tv-curtain-note" role="status">
          The curtain is down: the table screen and players’ own table screens show the title card, and phones get no fight or timers yet.
          {held ? ` Waiting behind it: “${held}”.` : ' Anything you show now waits behind it.'}
        </p>
      )}
      {arranging && (
        <p className="small tv-arrange-note" role="status">
          <Ico as={EyeSlash} /> Only you see this.{' '}
          {live.curtain
            ? `The curtain stays down, and the copy shows the screen as it will look when it opens${behind ? `, with “${heldInWords(world)}” up` : ''}.`
            : 'The table screen and players’ own stay as they are until you press “Use this layout”.'}
        </p>
      )}
      {show && <div className="tv-show">{show}</div>}
      {open && <TvCopy world={world} draft={draft} onMove={(id, spot) => setDraft((d) => d && { ...d, spots: { ...d.spots, [id]: spot }, layoutId: undefined })} />}
      {arranging && <p className="muted small">Drag a piece to move it, drag its corner to resize it. Pieces with nothing in them right now still have a box here.</p>}
      <details className="tv-setup" open={setUp} onToggle={(e) => setSetUp(e.currentTarget.open)}>
        <summary>Layouts and what’s on the table screen</summary>
        <div className="row wrap tv-layouts" role="group" aria-label="Layouts">
          <span className="muted small">Layout:</span>
          <button type="button" className={`chip ${!arranged ? 'on' : ''}`} aria-pressed={!arranged} onClick={auto} disabled={arranging} title={arranging ? 'Use this layout or cancel first' : 'The table screen lays itself out around what’s up'}>
            By itself
          </button>
          {layouts.map((l) => (
            <span key={l.id} className="row tv-layout">
              <button type="button" className={`chip ${screen.layoutId === l.id ? 'on' : ''}`} aria-pressed={screen.layoutId === l.id} onClick={() => pickLayout(l)} title={arranging ? `Arrange from “${l.name}”` : `Put “${l.name}” up on the table screen`}>
                {l.name}
              </button>
              <button type="button" className="ghost small" aria-label={`Delete the layout “${l.name}”`} onClick={() => removeLayout(l)}>
                <Ico as={X} />
              </button>
            </span>
          ))}
          {naming === undefined ? (
            <button type="button" className="ghost small" onClick={() => setNaming('')} title="Keep the pieces as they are now, to put up again with one tap">
              <Ico as={FloppyDisk} /> Save this layout
            </button>
          ) : (
            <form
              className="row"
              onSubmit={(e) => {
                e.preventDefault()
                if (naming.trim()) void saveLayout(naming.trim())
              }}
            >
              <input autoFocus value={naming} maxLength={40} onChange={(e) => setNaming(e.target.value)} placeholder="Name it, e.g. Big map" aria-label="Name of the layout" onKeyDown={(e) => e.key === 'Escape' && setNaming(undefined)} />
              <button className="primary" disabled={!naming.trim()}>Save</button>
              <button type="button" className="ghost" onClick={() => setNaming(undefined)}>Cancel</button>
            </form>
          )}
        </div>
        <div className="tv-pieces" role="group" aria-label="What’s on the table screen">
          <span className="muted small">What’s on the table screen:</span>
          <ul>
            {SCREEN_PIECES.filter((p) => p.id !== 'show').map((p) => (
              <li key={p.id}>
                <label className="row small">
                  <input type="checkbox" checked={pieceOn(screen, p.id)} onChange={(e) => {
                      // Read now: React puts a controlled box back before the change is saved.
                      const v = e.target.checked
                      void change((s) => ({ ...s, on: { ...s.on, [p.id]: v }, layoutId: undefined }))
                    }} />
                  <span>
                    {p.label} <span className="muted">({p.hint})</span>
                  </span>
                </label>
                {p.id === 'party' && pieceOn(screen, 'party') && (
                  <label className="row small tv-sub">
                    <input type="checkbox" checked={!!screen.partyHp} onChange={(e) => {
                        const v = e.target.checked
                        void change((s) => ({ ...s, partyHp: v || undefined, layoutId: undefined }))
                      }} />
                    <span>
                      With their hit points <span className="muted">(from their sheets: the whole room sees the table screen)</span>
                    </span>
                  </label>
                )}
              </li>
            ))}
          </ul>
        </div>
        {/* (its own switch, not part of a layout: it goes up at once, also while arranging) */}
        <label className="row small tv-fill">
          <input
            type="checkbox"
            checked={!!live.fillMap}
            onChange={(e) => {
              const v = e.target.checked
              void editScreen(world.id, (s) => ({ ...s, fillMap: v || undefined }))
            }}
          />
          <span>
            Fill the screen with what’s uncovered <span className="muted">(a covered map comes in close on the part players can see, and moves out as they see more)</span>
          </span>
        </label>
      </details>
    </div>
  )
}

/**
 * The live copy: the real table screen, drawn at a laptop's size and scaled down to fit, so it
 * looks exactly like the TV. Arranging, each piece gets a box to drag and a corner to resize.
 */
function TvCopy({ world, draft, onMove }: { world: World; draft?: TableScreen; onMove: (id: ScreenPiece, spot: Spot) => void }) {
  const box = useRef<HTMLDivElement>(null)
  // Arranging, the copy is the draft, curtain or not.
  const shown = useMemo(() => (draft ? behindCurtain(world, draft) : world), [world, draft])
  const [width, setWidth] = useState(0)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(() => setWidth(el.clientWidth))
    ro.observe(el)
    setWidth(el.clientWidth)
    return () => ro.disconnect()
  }, [])
  const scale = width / COPY_W
  return (
    <div className="tv-copy" ref={box} style={{ height: width ? (width * COPY_H) / COPY_W : undefined }} aria-label="A live copy of the table screen" role="img">
      {width > 0 && (
        <div className="tv-copy-inner" style={{ width: COPY_W, height: COPY_H, transform: `scale(${scale})` }} aria-hidden="true" inert>
          <ForcePlayerView>
            <PlayersScreen world={shown} copy />
          </ForcePlayerView>
        </div>
      )}
      {draft && <ArrangePieces screen={draft} onMove={onMove} />}
    </div>
  )
}

/** Boxes over the copy, one for each piece that's on: drag to move, the corner to resize, arrows too. */
function ArrangePieces({ screen, onMove }: { screen: TableScreen; onMove: (id: ScreenPiece, spot: Spot) => void }) {
  const stage = useRef<HTMLDivElement>(null)
  const saved = screen.spots ?? {}
  const [spots, setSpots] = useState(saved)
  const key = JSON.stringify(saved)
  // A layout picked meanwhile comes in, unless a piece is being dragged.
  const drag = useRef<{ id: ScreenPiece; mode: 'move' | 'size'; sx: number; sy: number; from: Spot; rect: DOMRect; to?: Spot }>(undefined)
  useEffect(() => {
    if (!drag.current) setSpots(JSON.parse(key))
  }, [key])
  const save = useRef(onMove)
  useEffect(() => {
    save.current = onMove
  })
  useEffect(() => {
    const move = (e: PointerEvent) => {
      const d = drag.current
      if (!d) return
      const dx = ((e.clientX - d.sx) / d.rect.width) * 100
      const dy = ((e.clientY - d.sy) / d.rect.height) * 100
      const f = d.from
      const to = d.mode === 'move' ? { ...f, x: round(clamp(f.x + dx, 0, 100 - f.w)), y: round(clamp(f.y + dy, 0, 100 - f.h)) } : { ...f, w: round(clamp(f.w + dx, MIN, 100 - f.x)), h: round(clamp(f.h + dy, MIN, 100 - f.y)) }
      d.to = to
      setSpots((s) => ({ ...s, [d.id]: to }))
    }
    const up = () => {
      const d = drag.current
      drag.current = undefined
      if (d?.to) save.current(d.id, d.to)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
    }
  }, [])
  const start = (id: ScreenPiece, spot: Spot, mode: 'move' | 'size') => (e: ReactPointerEvent) => {
    if (e.button !== 0 || !stage.current) return
    e.preventDefault()
    e.stopPropagation()
    drag.current = { id, mode, sx: e.clientX, sy: e.clientY, from: spot, rect: stage.current.getBoundingClientRect() }
  }
  const onKey = (id: ScreenPiece, s: Spot) => (e: KeyboardEvent) => {
    const step = e.shiftKey ? 5 : 1
    const arrows: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }
    let to: Spot | undefined
    if (arrows[e.key]) {
      const [dx, dy] = arrows[e.key]
      to = { ...s, x: clamp(s.x + dx, 0, 100 - s.w), y: clamp(s.y + dy, 0, 100 - s.h) }
    } else if (e.key === '+' || e.key === '=' || e.key === '-') {
      const by = e.key === '-' ? -step : step
      to = { ...s, w: clamp(s.w + by, MIN, 100 - s.x), h: clamp(s.h + by, MIN, 100 - s.y) }
    }
    if (!to) return
    e.preventDefault()
    setSpots((x) => ({ ...x, [id]: to }))
    save.current(id, to)
  }
  return (
    <div className="tv-arrange" ref={stage}>
      {SCREEN_PIECES.filter((p) => pieceOn(screen, p.id)).map((p) => {
        const s = spots[p.id] ?? p.spot
        return (
          <div
            key={p.id}
            className={`tv-arrange-piece piece-${p.id}`}
            style={{ left: `${s.x}%`, top: `${s.y}%`, width: `${s.w}%`, height: `${s.h}%` }}
            role="button"
            tabIndex={0}
            aria-label={`${p.label}. Drag to move it, or use the arrow keys; + and − resize it.`}
            onPointerDown={start(p.id, s, 'move')}
            onKeyDown={onKey(p.id, s)}
          >
            <span className="tv-arrange-name">{p.label}</span>
            <span className="spread-resize" onPointerDown={start(p.id, s, 'size')} title="Drag to resize" aria-hidden="true">
              <Ico as={ArrowsOutSimple} />
            </span>
          </div>
        )
      })}
    </div>
  )
}
