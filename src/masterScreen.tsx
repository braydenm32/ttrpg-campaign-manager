import { ArrowCounterClockwise, ArrowsIn, ArrowsOut, FrameCorners, Minus, Plus, UserCircle } from '@phosphor-icons/react'
import { useScreenOpen } from './screenSeen'
import { useLiveQuery } from 'dexie-react-hooks'
import type L from 'leaflet'
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { Circle, CircleMarker, useMap } from 'react-leaflet'
import { Link, useNavigate } from 'react-router-dom'
import { TableHost } from './atTheTable'
import { useAuthSession } from './cloud/auth'
import { pinsForPlayers, sayLiveHost, type LivePin } from './cloud/liveMap'
import { doorsForPlayers } from './cloud/livePins'
import { claimedCharacters } from './cloud/players'
import { onPulled, pulledAt, schedule, syncStore } from './cloud/sync'
import { clearShapes, marksKey, ownTableSession, sendPing, sendShape, useLiveSession, useMarksFromOtherWindows, useTable, windowsKey, wipeStrokes, type MapPing, type MapShape, type ShapeKind, type TableState } from './cloud/table'
import { Skeleton } from './components'
import { db, newId, type Showing, type World, type WorldMap } from './db'
import { isBuilding } from './building'
import { ErrorBoundary } from './ErrorBoundary'
import { fogChangedElsewhere, fogChangedHere, fogHereSince, playersCopyId, thisDevice } from './fog'
import { takeFogShapes } from './fogAt'
import { useGameSystem } from './gameSystem'
import { fogHere, GmCorner, REVEAL_ANSWER_AFTER, revealNear, revealWords, useMasterToast, type CornerTool } from './gmCorner'
import { Help } from './help'
import { useWorld } from './hooks'
import { Ico } from './icons'
import { isLiveMap, LiveMapHost, useLoadedPicture, useShownMap } from './liveMap'
import { LIVE_PIN_TABLES, useWritesTo } from './deviceWrites'
import type { TokenPlay } from './liveMapView'
import { underlayOf } from './mapDrawing'
import { useLineCounts, useRulerDrag, useStrokeDrag, type CatchDrag, type DrawnOn, type DrawPlace } from './mapDrawings'
import { feetToPixels, SHAPE_KINDS, snapShape } from './mapShapes'
import { isTurnOf } from './mapTokens.tsx'
import { feetOf, feetThisTurn, NO_TALLY, speedOf, tallyMove, tokenGround, turnKey, untallyMove, viaOf, type TurnTally } from './mapTokens.ts'
import { setTokenRules } from './mapTokensPanel'
import { closeTableWindow, inTableWindow } from './appKind'
import { cardCorner, lockCorner, MasterDock, useDockEdge, type DockEdge, type DockTool } from './masterDock'
import { PartySightHost } from './partySightHost'
import { worldPath } from './paths'
import { editLectern, stepTurn } from './playing'
import { useOwnTable } from './screenTable'
import { insidePicture, rulerWords, TABLE_COLOUR, TABLE_NAME, type DrawWay, type MarkBy, type MarkToken, type Pen, type Point } from './tableMarks'
import { fightFor, judgeTry, moveToken } from './tableReferee'
import { fightPlayersSee, sameSpot, STOP_WORDS, WHY_WORDS } from './tokenMoves'
import { PlayersScreen } from './tvScreen'
import { dismissToast, onToastChange } from './undo'
import { ForcePlayerView } from './viewMode'
import { showWholeMap, WHOLE_MAP } from './wholeMap'
import './liveMap.css'
import './masterScreen.css'

/** The map itself (Leaflet), only loaded when a map is on screen. */
const LiveMapView = lazy(() => import('./liveMapView'))
/** The wavering edge of lights that flicker, on the GM's own table screen (it draws on the map, so it loads with it). */
const Flames = lazy(() => import('./flames').then((m) => ({ default: m.Flames })))

/**
 * The master screen: a touchscreen or TV in the middle of the table that everyone can reach (its own
 * window, /master/<world>). To the GM it is the one table screen with touch on (13c: "Table screen" with
 * "Usable with a touchscreen" ticked beside it, src/tableTouch.ts), and its words say so. It is the GM's
 * own app in a locked-down page: it reads the GM's own world on this device and draws only what players
 * get (the shown map's players' picture, pinsForPlayers, the doors players see, the turn order as the table screen has it), never a cover ("Each their own" shows
 * all the party has seen), and it writes as the GM does. Anyone may drag any token players can see; while
 * the GM corner (src/gmCorner.tsx) is locked each drag is judged as a player's try is (src/tableReferee.ts:
 * walls, the fog, the picture's edge, Hold still, the turn rule; no "whose is it"), and with it open a drag
 * goes anywhere, like the GM's own. Its ruler, lines, pings and spell shapes go out in the GM's room as
 * the table's own ("Table", in stone grey: src/tableMarks.ts). It keeps the map live itself (LiveMapHost,
 * PartySightHost, TableHost, as the GM's app does) and, on a device of its own, takes over keeping the map
 * live when it opens on a shown map and with each move or corner action made on it (sayLiveHost); the
 * GM's own device takes it back when the GM changes the fog there. With no map shown live it is the
 * ordinary table screen (PlayersScreen), with only the GM button added.
 */

export default function MasterRoute() {
  const { world } = useWorld()
  // Only the GM's own copy of a world (the owner's, a co-GM's, or one with no cloud on the GM's device).
  const mine = !!world && !world.shared
  // ... and never a worldbuilding world (src/building.tsx: no campaign, or "Hide game tools"), where the
  // screen isn't offered: its address gives one line, as a player's device gets. (Waits for the count,
  // so a world with no campaign never shows the screen on the way in.)
  const worldId = world?.id
  const campaigns = useLiveQuery(async () => (worldId ? await db.campaigns.where({ worldId }).count() : undefined), [worldId])
  const building = mine && isBuilding(world, campaigns)
  const name = mine && !building ? world.name : undefined
  useScreenOpen(mine && !building ? world.id : undefined)
  useEffect(() => {
    if (!name) return
    const before = document.title
    document.title = `Table screen · usable with a touchscreen · ${name}`
    return () => {
      document.title = before
    }
  }, [name])
  if (world === undefined || (mine && campaigns === undefined)) return <Skeleton />
  if (!mine || building)
    return (
      <div className="master-away">
        <div>
          <p role="status">{world === null ? 'This world isn’t on this device. Open the table screen from the GM’s own copy of the world.' : building ? 'The table screen with touch on is for a world with a game in it.' : 'The table screen with touch on opens from your GM’s own app.'}</p>
          {world === null && (
            <Link className="button" to="/">
              Go to your worlds
            </Link>
          )}
        </div>
      </div>
    )
  return (
    <ForcePlayerView>
      <MasterScreen world={world} />
    </ForcePlayerView>
  )
}

/** A part of the page that, if it breaks, breaks quietly (as the GM's app keeps its hosts). */
const Quiet = ({ children }: { children: ReactNode }) => <ErrorBoundary quiet>{children}</ErrorBoundary>

/** "Wren’s turn · then Enemy 1", and "Now Wren, then Enemy 1" for Next turn: names as players are told them. */
function turnNames(combat: TableState['combat'] | undefined) {
  const order = combat?.order ?? []
  const i = combat?.turnId ? order.findIndex((t) => t.id === combat.turnId) : -1
  if (i < 0) return undefined
  return { now: order[i].name, next: order.length > 1 ? order[(i + 1) % order.length].name : undefined }
}

/** Away (hidden) longer than this, the master screen claims the map again when it is back in front. */
const AWAY_FOR = 20_000
/** How long it waits for a pull while this device can't sync (offline, signed out, or sync in trouble). */
const OFFLINE_WAIT = 5000

/**
 * Resolves once this world's changes have been pulled on this device (in any tab) at or after `since`,
 * or once this device has been unable to sync for OFFLINE_WAIT, or at once for a world with no cloud.
 */
function afterPull(worldId: string, cloud: boolean, since: number, ask: { over: boolean }) {
  return new Promise<void>((resolve) => {
    if (!cloud) return resolve()
    let cant = 0
    let left = false
    const done = () => {
      if (left) return
      left = true
      stop()
      clearInterval(every)
      resolve()
    }
    const look = () => {
      if (ask.over || pulledAt(worldId) >= since) return done()
      const s = syncStore.get().status
      const stuck = (typeof navigator !== 'undefined' && navigator.onLine === false) || s === 'offline' || s === 'error' || s === 'off'
      cant = stuck ? cant || Date.now() : 0
      if (cant && Date.now() - cant >= OFFLINE_WAIT) done()
    }
    const stop = onPulled(look)
    const every = setInterval(look, 500)
    look()
  })
}

function MasterScreen({ world }: { world: World }) {
  const navigate = useNavigate()
  const cloud = !!world.cloud?.enabled
  // A live map players can see, with the curtain up: the map. Anything else: the ordinary table screen.
  const showing = isLiveMap(world.showing) && !world.spread && !world.screen?.curtain ? world.showing! : undefined
  const shown = useShownMap(world.id, showing)
  const map = showing && shown && shown.visibility === 'players' ? shown : undefined
  const [open, setOpen] = useState(false)
  const [cornerTool, setCornerTool] = useState<CornerTool>()
  const [folded, setFolded] = useState(false)
  const [edge, setEdge] = useDockEdge()
  const { note, say, clear, tapped } = useMasterToast()
  // The app's own note (src/undo.tsx), raised by shared code the corner calls (Next turn's "… has run out"
  // names a foe as the GM knows it): never drawn on this page, and dropped as it is raised, so none waits
  // to show on the Desk after Leave.
  useEffect(() => {
    dismissToast()
    const stop = onToastChange(() => dismissToast())
    return () => {
      stop()
      dismissToast()
    }
  }, [])
  // No browser menu on a long press or a right click anywhere on the page (src/masterScreen.css does the
  // rest: no callout, no words picked, no pinch of the page).
  useEffect(() => {
    const no = (e: Event) => e.preventDefault()
    document.addEventListener('contextmenu', no, true)
    return () => document.removeEventListener('contextmenu', no, true)
  }, [])

  // This device keeps the map live from now on (src/fog.ts): the window of this device doing that work
  // says so in the GM's room and the GM's other devices step down (src/liveHost.ts, src/liveMap.tsx).
  const claim = useCallback((mapId: string) => fogChangedHere(mapId), [])
  const mapId = map?.id
  // On opening on a shown map, once this world's changes have been pulled on this device since the page
  // opened (the sync the app starts with, in this tab or another; or after a few seconds when it can't
  // sync), so a copy that is behind never sends players an older fog.
  useEffect(() => {
    if (!mapId) return
    const ask = { over: false }
    void afterPull(world.id, cloud, Math.floor(performance.timeOrigin), ask).then(() => !ask.over && claim(mapId))
    return () => {
      ask.over = true
    }
  }, [mapId, cloud, world.id, claim])
  // Back in front after a while away (the screen slept, or the window was hidden): claimed again, as on
  // opening, once the changes made meanwhile have been pulled (sync reads the world when the app comes back).
  useEffect(() => {
    if (!mapId) return
    let hiddenAt = document.visibilityState === 'hidden' ? Date.now() : 0
    const ask = { over: false }
    const seen = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAt = hiddenAt || Date.now()
        return
      }
      const away = hiddenAt ? Date.now() - hiddenAt : 0
      hiddenAt = 0
      if (away > AWAY_FOR) void afterPull(world.id, cloud, Date.now(), ask).then(() => !ask.over && claim(mapId))
    }
    document.addEventListener('visibilitychange', seen)
    return () => {
      ask.over = true
      document.removeEventListener('visibilitychange', seen)
    }
  }, [mapId, cloud, world.id, claim])
  // Closed for good while this device keeps the map live and no other window of it has the world open
  // (none holds or waits for the Web Lock atlas-live): the GM's other devices hear that it lets the map
  // go, and one takes it over (src/liveHost.ts). Best effort: a closing page may not get it out, and then
  // the next try or change on another device takes it over (HOST_QUIET).
  useEffect(() => {
    if (!cloud || !mapId || typeof navigator === 'undefined' || !navigator.locks) return
    const name = `atlas-live:${mapId}`
    let others = true
    const look = () =>
      void navigator.locks
        .query()
        .then((q) => {
          others = [...(q.held ?? []), ...(q.pending ?? [])].filter((l) => l.name === name).length > 1
        })
        .catch(() => {})
    look()
    const every = setInterval(look, 5000)
    const gone = (e: PageTransitionEvent) => {
      if (e.persisted || others || !((fogHereSince(mapId) ?? 0) > 0)) return
      sayLiveHost(world.id, { mapId, device: thisDevice(), released: true })
      // (and this device no longer keeps it: a window opened here later doesn't take it back on its own)
      fogChangedElsewhere(mapId)
    }
    window.addEventListener('pagehide', gone)
    return () => {
      clearInterval(every)
      window.removeEventListener('pagehide', gone)
    }
  }, [cloud, mapId, world.id])

  // Keep the screen awake while it's up, where the browser allows it: asked again each time the page
  // comes back in front (the browser lets it go while the page is hidden), and let go on leaving.
  useEffect(() => {
    let lock: { release: () => Promise<void>; addEventListener?: (t: 'release', f: () => void) => void } | undefined
    let over = false
    const nav = navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<NonNullable<typeof lock>> } }
    const ask = () => {
      if (over || lock || document.visibilityState !== 'visible' || !nav.wakeLock) return
      nav.wakeLock.request('screen').then(
        (l) => {
          if (over) return void l.release().catch(() => {})
          lock = l
          l.addEventListener?.('release', () => {
            if (lock === l) lock = undefined
          })
        },
        () => {},
      )
    }
    ask()
    document.addEventListener('visibilitychange', ask)
    return () => {
      over = true
      document.removeEventListener('visibilitychange', ask)
      void lock?.release().catch(() => {})
    }
  }, [])

  // The fight players are told about (the session the table screen follows), for the card and Next turn.
  const liveId = useLiveSession(world.id)
  // (looked at again after any write on this device: one made in the GM's own window is never missed)
  const wrote = useWritesTo(LIVE_PIN_TABLES)
  const fight = useLiveQuery(async () => {
    const s = await ownTableSession(world.id, liveId)
    return s && fightPlayersSee(s, await db.worlds.get(world.id)) ? { id: s.id, campaignId: s.campaignId } : null
  }, [world.id, liveId, wrote])
  const system = useGameSystem(world, fight?.campaignId)
  const table = useOwnTable(world)
  const combat = fight ? table?.combat : undefined
  const names = turnNames(combat)
  const nextTurn = names ? `Now ${names.now}${names.next ? `, then ${names.next}` : ''}` : undefined

  const hold = !!world.gmScreen?.tokenRules?.hold
  const lock = () => {
    // (a reveal's Undo isn't left for the table to press)
    tapped()
    setOpen(false)
    setCornerTool(undefined)
    setFolded(false)
  }
  return (
    <div className={`master-screen dock-${edge} ${map ? 'on-map' : ''} ${open ? 'corner-open' : ''}`}>
      {cloud && (
        <Quiet>
          <TableHost world={world} />
        </Quiet>
      )}
      <Quiet>
        <LiveMapHost world={world} table />
      </Quiet>
      <Quiet>
        <PartySightHost world={world} />
      </Quiet>
      {map && showing ? (
        <MasterMap
          key={map.id}
          world={world}
          map={map}
          showing={showing}
          edge={edge}
          setEdge={setEdge}
          open={open}
          cornerTool={open ? cornerTool : undefined}
          panelShown={open && !cornerTool && !folded}
          say={say}
          onMapTap={tapped}
          claim={claim}
          combat={combat}
          turnLine={names ? `${names.now}’s turn${names.next ? ` · then ${names.next}` : ''}` : undefined}
        />
      ) : showing && shown === undefined ? (
        <div className="master-table" />
      ) : (
        <div className="master-table tv-frame">
          <PlayersScreen world={world} />
        </div>
      )}
      <GmCorner
        world={world}
        spot={map ? lockCorner(edge) : 'bottom-right'}
        open={open}
        onOpen={() => setOpen(true)}
        onLock={lock}
        tool={cornerTool}
        setTool={setCornerTool}
        map={map}
        fight={!!fight}
        turn={fight ? nextTurn : undefined}
        onNext={async () => {
          if (!fight) return
          await stepTurn(editLectern(fight.id), 1, system)
          schedule(200)
        }}
        hold={hold}
        onHold={async (on) => {
          await setTokenRules(world.id, { hold: on })
          schedule(200)
          say(on ? 'Hold still is on: the players’ tokens stay where they are.' : 'Hold still is off: tokens can move again.')
        }}
        onLeave={() => (inTableWindow() ? void closeTableWindow() : navigate(worldPath(world.id)))}
        more={map ? undefined : <FullScreenButton />}
        folded={folded}
        setFolded={setFolded}
        note={note}
        clearNote={clear}
      />
    </div>
  )
}

/** The whole screen for the master screen (as a TV's browser would), and back. */
function FullScreenButton() {
  const [full, setFull] = useState(() => typeof document !== 'undefined' && !!document.fullscreenElement)
  useEffect(() => {
    const heard = () => setFull(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', heard)
    return () => document.removeEventListener('fullscreenchange', heard)
  }, [])
  if (typeof document === 'undefined' || !document.fullscreenEnabled) return null
  return (
    <button
      type="button"
      className="master-full"
      aria-label={full ? 'Leave full screen' : 'Full screen'}
      title={full ? 'Leave full screen' : 'Fill the whole screen with the table screen'}
      onClick={() => void (full ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {})}
    >
      <Ico as={full ? ArrowsIn : ArrowsOut} />
    </button>
  )
}

/** How near a finger has to stay to count as a tap, and the reveal tools' reach, in screen pixels. */
const TAP_PX = 12
const REVEAL_PX = 40
/** How long a note beside the dock stays up. */
const NOTE_FOR = 4500
/** A move that never shows up on the map lets go of its token after this long. */
const WAIT_AT_MOST = 6000
/** Undo takes back the moves made at this screen, the latest first: at most this many. */
const UNDO_MOST = 10

/** A circle being dragged for Uncover or Cover again, kept apart so only it is drawn again at each step. */
function circleStore() {
  let now: { at: Point; r: number } | undefined
  const heard = new Set<() => void>()
  return {
    get: () => now,
    set: (v: typeof now) => {
      now = v
      heard.forEach((l) => l())
    },
    listen: (l: () => void) => {
      heard.add(l)
      return () => void heard.delete(l)
    },
  }
}

function CirclePreview({ store }: { store: ReturnType<typeof circleStore> }) {
  const c = useSyncExternalStore(store.listen, store.get)
  return c ? <Circle center={c.at} radius={c.r} interactive={false} pathOptions={{ color: 'var(--glass-accent)', weight: 3, dashArray: '6 8', fillOpacity: 0.12 }} /> : null
}

/** Hands the Leaflet map out (for the zoom, which says how far a screen pixel is on the map). */
function GrabMap({ onMap }: { onMap: (m: L.Map) => void }) {
  const map = useMap()
  useEffect(() => onMap(map), [map, onMap])
  return null
}

/**
 * While a finger holds a token, a second finger doesn't pinch the map (Leaflet drags one marker at a time;
 * a pinch under a dragged token would move both), and lifting it doesn't put the held token down (Leaflet
 * ends a drag at any finger's lift): the token goes on with the first finger. Let go, and two fingers zoom again.
 */
function OneTokenAtATime() {
  const map = useMap()
  useEffect(() => {
    const box = map.getContainer()
    let holder: number | undefined
    // The finger holding a token (a touch's own number, which the touch events carry).
    let finger: number | undefined
    const down = (e: PointerEvent) => {
      if (holder !== undefined || !(e.target as Element | null)?.closest?.('.map-token-icon')) return
      if (!map.touchZoom.enabled()) return
      holder = e.pointerId
      map.touchZoom.disable()
    }
    const up = (e: PointerEvent) => {
      if (e.pointerId !== holder) return
      holder = undefined
      map.touchZoom.enable()
    }
    const touchDown = (e: TouchEvent) => {
      // (a first finger starts afresh, whatever was missed before)
      if (e.touches.length === 1) finger = (e.target as Element | null)?.closest?.('.map-token-icon') ? e.changedTouches[0]?.identifier : undefined
    }
    // Heard before Leaflet's own (on the document): another finger's lift goes no further while one holds a token.
    const touchUp = (e: TouchEvent) => {
      if (finger === undefined) return
      if ([...e.changedTouches].some((t) => t.identifier === finger)) finger = undefined
      else e.stopPropagation()
    }
    box.addEventListener('pointerdown', down, true)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    box.addEventListener('touchstart', touchDown, { capture: true, passive: true })
    window.addEventListener('touchend', touchUp, true)
    window.addEventListener('touchcancel', touchUp, true)
    return () => {
      box.removeEventListener('pointerdown', down, true)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      box.removeEventListener('touchstart', touchDown, { capture: true })
      window.removeEventListener('touchend', touchUp, true)
      window.removeEventListener('touchcancel', touchUp, true)
      if (holder !== undefined) map.touchZoom.enable()
    }
  }, [map])
  return null
}

/** One move made here, for Undo: the token, where it stood, the way it went (as far as it got), and its id in the turn's tally. */
interface Moved {
  n: string
  pin: string
  from: Point
  path: Point[]
}
/** A reveal made in the GM corner, for the dock's Undo (only while the corner is open). */
interface Revealed {
  n: string
  back: () => Promise<unknown>
}
type Done = Moved | Revealed
const isMove = (d: Done): d is Moved => 'pin' in d

const NO_WAIT: ReadonlyMap<string, Point> = new Map()
const DRAW_OFF = 'Your GM has switched drawing off.'
const PENS: { pen: Pen; label: string; note: string }[] = [
  { pen: 'pointer', label: 'Pointer', note: 'fades' },
  { pen: 'marker', label: 'Marker', note: 'stays' },
]
const WAYS: { way: DrawWay; label: string }[] = [
  { way: 'free', label: 'Free' },
  { way: 'line', label: 'Line' },
  { way: 'arrow', label: 'Arrow' },
]

/** The spots of a way up to the one nearest where the token got to (all of it when it got there). */
function wayUpTo(path: Point[], at: Point, near: number) {
  if (sameSpot(path[path.length - 1], at, near)) return path
  const d = path.map((p) => Math.hypot(p[0] - at[0], p[1] - at[1]))
  return [...path.slice(0, d.indexOf(Math.min(...d))), at]
}

const byId = <T extends { id: string }>(lists: T[][]) => [...new Map(lists.flat().map((x) => [x.id, x])).values()]

function MasterMap({
  world,
  map,
  showing,
  edge,
  setEdge,
  open,
  cornerTool,
  panelShown,
  say,
  onMapTap,
  claim,
  combat,
  turnLine,
}: {
  world: World
  map: WorldMap
  showing: Showing
  edge: DockEdge
  setEdge: (e: DockEdge) => void
  open: boolean
  cornerTool: CornerTool | undefined
  panelShown: boolean
  say: (text: string, undo?: () => unknown, stay?: boolean) => void
  /** A finger or a click on the map itself (a reveal's note goes then). */
  onMapTap: () => void
  claim: (mapId: string) => void
  combat: TableState['combat'] | undefined
  turnLine: string | undefined
}) {
  const cloud = !!world.cloud?.enabled
  // The marks' store: the synced world's own (heard in the GM's room and the members' room), else this device's.
  const key = marksKey(world.id, cloud ? world.id : undefined)
  const uid = useAuthSession().user?.id
  const by = useMemo<MarkBy>(() => ({ table: true, ...(uid ? { uid } : {}) }), [uid])
  const ground = useMemo(() => tokenGround(map), [map])
  const size = useMemo<Point>(() => [map.height, map.width], [map.height, map.width])
  const near = ground.width > 0 ? ground.width / 2 : 1

  // The players' picture, as the map stands now (the fog and the dark painted on, GM-only pieces left out).
  const assetId = playersCopyId(map)
  const asset = useLiveQuery(async () => (assetId ? ((await db.assets.get(assetId)) ?? null) : null), [assetId])
  const picture = useLoadedPicture(asset && asset.id === assetId ? asset : undefined)
  // The pins players get, as the table screen gets them (a claimed character named, a foe's health word
  // in the fight players are told about), each token with the speed of a page players can see.
  // (worked out again after any write on this device, so a move judged in the GM's own window is drawn
  // here at once; kept as text, so a write that changes nothing here redraws nothing)
  const liveId = useLiveSession(world.id)
  const wrote = useWritesTo(LIVE_PIN_TABLES)
  const pinsText = useLiveQuery(async () => {
    const { fight, showNames } = await fightFor(world.id, 'table')
    const out = await pinsForPlayers(map, undefined, claimedCharacters(world.id), { fight, showNames })
    const ids = [...new Set(out.flatMap((p) => (p.token && p.entityId ? [p.entityId] : [])))]
    const pages = new Map((await db.entities.bulkGet(ids)).flatMap((e) => (e ? [[e.id, e] as const] : [])))
    return JSON.stringify(
      out.map((p): LivePin => {
        const feet = p.token && p.entityId ? speedOf(pages.get(p.entityId), true) : undefined
        return feet === undefined || !p.token ? p : { ...p, token: { ...p.token, speed: feet } }
      }),
    )
  }, [map, world.id, liveId, wrote])
  const pins = useMemo(() => (pinsText ? (JSON.parse(pinsText) as LivePin[]) : undefined), [pinsText])
  const doorsText = useLiveQuery(async () => JSON.stringify(await doorsForPlayers(map)), [map, wrote])
  const doors = useMemo(() => (doorsText ? (JSON.parse(doorsText) as Awaited<ReturnType<typeof doorsForPlayers>>) : undefined), [doorsText])

  // Spell shapes and pings: this device's own (and, synced, what the rooms bring); unsynced, the GM's other windows' too.
  const room = useTable(key)
  const windows = useMarksFromOtherWindows(world.id, !cloud)
  const shapes = useMemo<MapShape[]>(() => byId([room.shapes, cloud ? [] : windows.shapes]).filter((s) => s.mapId === map.id), [room.shapes, windows.shapes, cloud, map.id])
  const pings = useMemo<MapPing[]>(() => byId([room.pings, cloud ? [] : windows.pings]).filter((s) => s.mapId === map.id), [room.pings, windows.pings, cloud, map.id])
  const noDraw = !!world.gmScreen?.tokenRules?.noDraw
  const markTokens = useMemo<MarkToken[]>(() => (pins ?? []).flatMap((p) => (p.token ? [{ side: p.token.side, color: p.color, label: p.label, entityId: p.entityId }] : [])), [pins])
  // Lines and rulers: the synced world's store, else what this device's windows pass round (this one's own included).
  const drawn = useMemo<DrawnOn>(
    () => ({ source: cloud ? world.id : windowsKey(world.id), mapId: map.id, noDraw, tokens: markTokens, words: (points: readonly Point[]) => rulerWords(map, points) }),
    [cloud, world.id, map, noDraw, markTokens],
  )

  // ---------- the dock's tools ----------
  const [tool, setTool] = useState<DockTool>('move')
  const [pen, setPen] = useState<Pen>('pointer')
  const [way, setWay] = useState<DrawWay>('free')
  const place: DrawPlace = { key, by, mapId: map.id, size }
  const strokeDrag = useStrokeDrag(place, pen, way)
  const rulerDrag = useRulerDrag(place, true)
  const { lastMarker, mine: anyMine } = useLineCounts(key, map.id, by)
  // Drawing switched off while it was in use: back to Move.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (noDraw) setTool((t) => (t === 'draw' || t === 'ruler' ? 'move' : t))
  }, [noDraw])
  const [shapeKind, setShapeKind] = useState<ShapeKind>('circle')
  const [shapeFeet, setShapeFeet] = useState<Partial<Record<ShapeKind, number>>>({})
  const feet = shapeFeet[shapeKind] ?? SHAPE_KINDS.find((k) => k.kind === shapeKind)!.feet
  const shapeSize = feetToPixels(map, feet)
  const lineWidth = feetToPixels(map, 5)
  const [shapeStart, setShapeStart] = useState<Point>()
  const placeShape = (pos: Point) => {
    if (!shapeSize) return
    const at = snapShape(map, shapeKind, pos, shapeSize)
    if ((shapeKind === 'cone' || shapeKind === 'line') && !shapeStart) return setShapeStart(at)
    const shape = { mapId: map.id, kind: shapeKind, size: shapeSize, label: `${feet} ft`, who: TABLE_NAME, table: true }
    const placed = shapeStart ? { ...shape, at: shapeStart, to: pos, ...(shapeKind === 'line' && lineWidth ? { width: lineWidth } : {}) } : { ...shape, at }
    setShapeStart(undefined)
    void sendShape(key, placed)
  }
  const ours = shapes.filter((s) => s.table)
  const off: Partial<Record<DockTool, string>> = {
    ...(noDraw ? { draw: DRAW_OFF, ruler: DRAW_OFF } : {}),
    ...(lineWidth ? {} : { shapes: 'Spell shapes need a map measured in feet or metres.' }),
  }

  // ---------- the GM corner's taps and drags ----------
  // (the screen's own moves and the corner's reveals, for the dock's Undo)
  const [undos, setUndos] = useState<Done[]>([])
  const leaflet = useRef<L.Map>(undefined)
  const grab = useCallback((m: L.Map) => {
    leaflet.current = m
  }, [])
  const perPx = () => 1 / 2 ** (leaflet.current?.getZoom() ?? 0)
  const [circle] = useState(circleStore)
  const gesture = useRef<{ from: Point; to: Point }>(undefined)
  const act = async (from: Point, to: Point) => {
    const t = cornerTool
    if (!t) return
    claim(map.id)
    if (t === 'reveal' || t === 'pins') {
      const r = Math.max(ground.width || 0, REVEAL_PX * perPx())
      const asked = Date.now()
      const { appeared, names, undo } = await revealNear(map.id, from, r, t === 'pins' ? 'pins' : 'tokens')
      if (appeared) schedule(200)
      // (the same wait whatever was there: see REVEAL_ANSWER_AFTER)
      await new Promise((done) => setTimeout(done, Math.max(0, asked + REVEAL_ANSWER_AFTER - Date.now())))
      if (!appeared) return say(revealWords(names))
      // Its Undo: in the note until the next tap on the map, and on the dock while the corner is open.
      const n = newId()
      let undone = false
      const back = async () => {
        if (undone) return
        undone = true
        setUndos((u) => u.filter((x) => x.n !== n))
        claim(map.id)
        await undo()
        schedule(200)
      }
      setUndos((u) => [...u, { n, back }].slice(-UNDO_MOST))
      say(revealWords(names), back, true)
      return
    }
    const fresh = await db.maps.get(map.id)
    if (!fresh?.fog?.on) return say('The fog is off on this map.')
    const r = Math.hypot(to[0] - from[0], to[1] - from[1])
    const drag = r > TAP_PX * perPx()
    const done = await fogHere(fresh, t === 'uncover' ? 'reveal' : 'hide', from, drag ? r : undefined)
    if ('note' in done) return say(done.note)
    schedule(200)
    say(`${drag ? 'The circle' : 'The room'} is ${t === 'uncover' ? 'uncovered' : 'covered again'}.`, async () => {
      claim(map.id)
      await takeFogShapes(map.id, done.ids)
      schedule(200)
    })
  }
  const actNow = useRef(act)
  const cornerToolNow = useRef(cornerTool)
  useLayoutEffect(() => {
    actNow.current = act
    cornerToolNow.current = cornerTool
  })
  const cornerDrag = useMemo<CatchDrag>(
    () => ({
      start: (at) => {
        gesture.current = { from: at, to: at }
      },
      move: (at) => {
        const g = gesture.current
        if (!g) return
        g.to = at
        const r = Math.hypot(at[0] - g.from[0], at[1] - g.from[1])
        circle.set((cornerToolNow.current === 'uncover' || cornerToolNow.current === 'cover') && r > TAP_PX * perPx() ? { at: g.from, r } : undefined)
      },
      end: () => {
        const g = gesture.current
        gesture.current = undefined
        circle.set(undefined)
        if (g) void actNow.current(g.from, g.to)
      },
      cancel: () => {
        gesture.current = undefined
        circle.set(undefined)
      },
    }),
    [circle],
  )
  // ---------- moving tokens ----------
  const [waiting, setWaiting] = useState<ReadonlyMap<string, Point>>(NO_WAIT)
  const [tally, setTally] = useState<TurnTally>(NO_TALLY)
  const [moveNote, setMoveNote] = useState<{ text: string; at: number }>()
  const tell = useCallback((text: string) => setMoveNote({ text, at: Date.now() }), [])
  useEffect(() => {
    if (!moveNote) return
    const t = setTimeout(() => setMoveNote((n) => (n === moveNote ? undefined : n)), NOTE_FOR)
    return () => clearTimeout(t)
  }, [moveNote])
  const thisTurn = turnKey({ round: combat?.round, turn: combat?.turnId })
  // What a move reads at the moment it is made (kept fresh without making the map's tokens again).
  const now = useRef({ pins, open, map, rules: world.gmScreen?.tokenRules, combat, thisTurn })
  useLayoutEffect(() => {
    now.current = { pins, open, map, rules: world.gmScreen?.tokenRules, combat, thisTurn }
  })
  const unwait = useCallback((id: string) => setWaiting((w) => (w.has(id) ? new Map([...w].filter(([k]) => k !== id)) : w)), [])
  const waitAt = useCallback((id: string, at: Point) => setWaiting((w) => new Map(w).set(id, at)), [])
  // A token stands where the pins now say it was put: it waits no more (or it is gone from what players get).
  useEffect(() => {
    if (!pins || !waiting.size) return
    const done = [...waiting].filter(([id, at]) => {
      const p = pins.find((x) => x.id === id)
      return !p?.position || sameSpot(p.position, at, near)
    })
    // eslint-disable-next-line react-hooks/set-state-in-effect
    for (const [id] of done) unwait(id)
  }, [pins, waiting, near, unwait])

  /**
   * A token put down at `to` (already in the middle of its square), the way it went (`via`), or Undo's
   * way back (`undoes`: the move it takes back). Locked, judged as a player's try is; open, anywhere.
   */
  const moveAt = useCallback(
    async (id: string, to: Point, via: Point[], undoes?: string) => {
      const r = now.current
      const from = r.pins?.find((p) => p.id === id)?.position
      if (!from) return
      if (sameSpot(from, to, 1e-6)) {
        if (undoes) setUndos((u) => u.filter((x) => x.n !== undoes))
        return
      }
      const n = newId()
      const lp = r.pins!.find((p) => p.id === id)!
      const turn = !undoes && r.thisTurn && isTurnOf(lp, r.combat) ? r.thisTurn : undefined
      waitAt(id, to)
      setTimeout(() => setWaiting((w) => (w.get(id) === to ? new Map([...w].filter(([k]) => k !== id)) : w)), WAIT_AT_MOST)
      claim(map.id)
      // An Undo that can't be done (turned down, or the token gone) leaves the list, so the moves before it
      // can still be taken back; the note says why, as for any move.
      const dropUndo = () => undoes && setUndos((u) => u.filter((x) => x.n !== undoes))
      let at = to
      try {
        if (r.open) {
          const pin = await db.pins.get(id)
          if (!pin?.token || pin.mapId !== map.id || !pin.position) {
            dropUndo()
            return unwait(id)
          }
          await moveToken(map.id, pin, to)
        } else {
          const { verdict, pin } = await judgeTry({ worldId: world.id, mapId: map.id, move: { pin: id, to, via }, rules: r.rules, fightFrom: 'table', held: r.map, table: true })
          if (!verdict.ok) {
            unwait(id)
            dropUndo()
            return tell(WHY_WORDS[verdict.why])
          }
          at = verdict.at
          if (!sameSpot(at, to, 1e-6)) waitAt(id, at)
          if (!sameSpot(pin!.position, at, 1e-6)) await moveToken(map.id, pin!, at)
          if (verdict.stopped) tell(STOP_WORDS[verdict.stopped])
        }
      } catch {
        unwait(id)
        dropUndo()
        return tell(WHY_WORDS.other)
      }
      schedule(200)
      const got = wayUpTo([from, ...via, to], at, near)
      if (undoes) {
        setTally((t) => untallyMove(t, undoes))
        setUndos((u) => u.filter((x) => x.n !== undoes))
        return
      }
      if (turn) setTally((t) => tallyMove(t, turn, { id: n, pin: id, feet: feetOf(ground, got, lp.token?.size) }))
      setUndos((u) => [...u, { n, pin: id, from, path: got }].slice(-UNDO_MOST))
    },
    [claim, map.id, world.id, ground, near, tell, unwait, waitAt],
  )
  // (a reveal is the GM's: taken back from the dock only while the corner is open, and let go at Lock)
  const undoable = open ? undos : undos.filter(isMove)
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!open) setUndos((u) => (u.every(isMove) ? u : u.filter(isMove)))
  }, [open])
  const undo = () => {
    const last = undoable[undoable.length - 1]
    if (!last || waiting.size) return
    if (!isMove(last)) return void last.back()
    const at = pins?.find((p) => p.id === last.pin)?.position
    if (!at) return setUndos((u) => u.filter((x) => x.n !== last.n))
    // Back the way it came (a wall it went round mustn't stop it): the spots before where it got to, last first.
    const k = last.path.findLastIndex((p) => sameSpot(p, at, near))
    const back = k > 0 ? viaOf([at, ...last.path.slice(1, k).reverse(), last.from]) : []
    void moveAt(last.pin, last.from, back, last.n)
  }

  const busyCorner = open && !!cornerTool
  const play = useMemo<TokenPlay>(
    () => ({
      mine: () => false,
      anyToken: true,
      canMove: (id) => tool === 'move' && !busyCorner && !waiting.has(id),
      onTap: () => {},
      waiting,
      turnFeet: (id) => {
        const p = pins?.find((x) => x.id === id)
        return thisTurn && p && isTurnOf(p, combat) ? feetThisTurn(tally, thisTurn, id) : undefined
      },
      onMove: (id, at, via) => void moveAt(id, at, via),
    }),
    [tool, busyCorner, waiting, pins, thisTurn, combat, tally, moveAt],
  )

  const catcher = busyCorner
    ? { on: true, drag: cornerDrag }
    : tool === 'draw' && !noDraw
      ? { on: true, drag: strokeDrag, colour: TABLE_COLOUR }
      : tool === 'ruler' && !noDraw
        ? { on: true, drag: rulerDrag }
        : undefined
  const ping = (at: Point) => void sendPing(key, map.id, insidePicture([at], size)[0], TABLE_NAME, !cloud, true)
  const onTapMap = busyCorner ? undefined : tool === 'ping' ? ping : tool === 'shapes' && shapeSize ? placeShape : undefined

  const options =
    panelShown || tool === 'move' ? undefined : tool === 'draw' ? (
      <>
        <strong className="master-option-name">
          Draw <Help topic="mapDrawing" />
        </strong>
        <span className="segmented" role="group" aria-label="Pen">
          {PENS.map((x) => (
            <button key={x.pen} type="button" className={pen === x.pen ? 'on' : ''} aria-pressed={pen === x.pen} onClick={() => setPen(x.pen)}>
              {x.label} <small>{x.note}</small>
            </button>
          ))}
        </span>
        <span className="segmented" role="group" aria-label="How it draws">
          {WAYS.map((x) => (
            <button key={x.way} type="button" className={way === x.way ? 'on' : ''} aria-pressed={way === x.way} onClick={() => setWay(x.way)}>
              {x.label}
            </button>
          ))}
        </span>
        <button type="button" onClick={() => lastMarker && void wipeStrokes(key, by, { ids: [lastMarker], mapId: map.id })} disabled={!lastMarker} title="Take off the table’s last marker line">
          <Ico as={ArrowCounterClockwise} /> Last line
        </button>
        <button type="button" onClick={() => void wipeStrokes(key, by, { mine: true, mapId: map.id })} disabled={!anyMine} title="Take off every line drawn at this screen on this map">
          Wipe mine
        </button>
      </>
    ) : tool === 'ruler' ? (
      <span className="master-option-hint">
        Press and drag from one spot to another: everyone looking at the map sees it. <Help topic="sharedRuler" />
      </span>
    ) : tool === 'ping' ? (
      <span className="master-option-hint">Tap the map to point at a spot for everyone.</span>
    ) : (
      <>
        <span className="segmented" role="group" aria-label="Shape">
          {SHAPE_KINDS.map((k) => (
            <button
              key={k.kind}
              type="button"
              className={shapeKind === k.kind ? 'on' : ''}
              aria-pressed={shapeKind === k.kind}
              onClick={() => {
                setShapeKind(k.kind)
                setShapeStart(undefined)
              }}
            >
              {k.icon} {k.label}
            </button>
          ))}
        </span>
        <span className="master-feet" role="group" aria-label="Size">
          <button type="button" aria-label="Smaller" disabled={feet <= 5} onClick={() => setShapeFeet((f) => ({ ...f, [shapeKind]: Math.max(5, feet - 5) }))}>
            <Ico as={Minus} />
          </button>
          <span>{feet} ft</span>
          <button type="button" aria-label="Bigger" disabled={feet >= 120} onClick={() => setShapeFeet((f) => ({ ...f, [shapeKind]: Math.min(120, feet + 5) }))}>
            <Ico as={Plus} />
          </button>
        </span>
        <button type="button" disabled={!ours.length} onClick={() => void clearShapes(key, ours.map((s) => s.id))} title="Take off the shapes put down at this screen">
          Clear the table’s shapes
        </button>
        <span className="master-option-hint">{shapeKind === 'cone' || shapeKind === 'line' ? (shapeStart ? 'Now tap where it points.' : 'Tap where it starts, then where it points.') : 'Tap where it goes.'}</span>
      </>
    )

  const ready = !!picture && pins !== undefined && doors !== undefined
  return (
    <div className={`master-map tool-${busyCorner ? 'corner' : tool}`} onPointerDownCapture={(e) => (e.target as Element).closest?.('.leaflet-container') && onMapTap()}>
      {ready ? (
        <Suspense fallback={<p className="muted master-loading">Loading the map…</p>}>
          <LiveMapView
            url={picture.url}
            file={picture.file}
            size={size}
            patches={[]}
            pins={pins}
            doors={doors}
            big={false}
            fill
            zoomButtons={false}
            title={showing.title}
            grid={map.grid?.lines && (!map.drawing || !!underlayOf(map)) ? map.grid : undefined}
            shapes={shapes}
            pings={pings}
            combat={combat}
            ground={ground}
            hexMap={map.hexes ? map : undefined}
            drawn={drawn}
            play={play}
            catcher={catcher}
            onTapMap={onTapMap}
            extra={
              <>
                <GrabMap onMap={grab} />
                <Suspense fallback={null}>
                  <Flames map={map} forTable />
                </Suspense>
                <OneTokenAtATime />
                <CirclePreview store={circle} />
                {tool === 'shapes' && shapeStart && <CircleMarker center={shapeStart} radius={7} interactive={false} pathOptions={{ color: TABLE_COLOUR, weight: 3, fillOpacity: 0.6 }} />}
              </>
            }
          />
        </Suspense>
      ) : (
        <p className="muted master-loading">Loading the map…</p>
      )}
      <div className={`master-card at-${cardCorner(edge)}`}>
        <span className="master-card-words">
          <strong>{showing.title}</strong>
          {turnLine && (
            <span className="master-card-turn">
              <Ico as={UserCircle} /> <span>{turnLine}</span>
            </span>
          )}
        </span>
        <button type="button" className="master-full" aria-label={WHOLE_MAP} title="Bring all of the map into view" onClick={() => leaflet.current && showWholeMap(leaflet.current, [[0, 0], size])}>
          <Ico as={FrameCorners} />
        </button>
        <FullScreenButton />
      </div>
      <MasterDock
        edge={edge}
        setEdge={setEdge}
        tool={tool}
        setTool={(t) => {
          setTool(t)
          setShapeStart(undefined)
        }}
        off={off}
        canUndo={undoable.length > 0 && waiting.size === 0}
        onUndo={undo}
        undoTitle={!undoable.length ? 'No move made at this screen to take back' : isMove(undoable[undoable.length - 1]) ? 'Take back the last move made at this screen' : 'Take back the last reveal'}
        options={options}
        onOff={tell}
        note={
          moveNote && (
            <p className="master-note" role="status">
              {moveNote.text}
            </p>
          )
        }
      />
    </div>
  )
}
